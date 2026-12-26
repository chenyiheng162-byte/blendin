// Catches the snapshot up with the chain, in the browser: reads the forwarder's Wrapped/Unwrapped logs made
// since data.js was built. Every request is about the two forwarder contracts and a block range; nothing
// typed into the page is ever part of it. The nodes see the visitor's IP address and which site is asking.
(function (root) {
  "use strict";
  // The first node serves older logs. It is a gateway to many operators, and a good part of them refuse a
  // 5000-block range that the others accept, so the same request is simply sent again. The second serves only
  // recent blocks and the third no logs at all; both know the current balances.
  const RPCS = ["https://bsc.api.pocket.network", "https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org"];
  const RECENT = 9000; // blocks behind the head for which the second node is asked first
  const WRAPPED = "0xa2012c47", UNWRAPPED = "0x913c7ddd";
  const SWAP = "0xd6809e7fee86a353986ddda268d081559b722bcc"; // AnomaPay swap forwarder, as in scripts/fetch.py
  const CHUNK = 5000; // blocks per eth_getLogs request
  const MARGIN = 40; // blocks left alone at the head
  const DAY = 86400;
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

  // Eight hex digits of SHA-256 of the lowercase address: enough to match a live event to a snapshot account.
  async function tag(address) {
    const hash = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(address.toLowerCase()));
    return [...new Uint8Array(hash.slice(0, 4))].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // What the forwarders together hold of each token in data.held at block `head`, or null if no node says.
  async function balances(data, head, fetcher, wait) {
    const tokens = Object.keys(data.held || {});
    if (!tokens.length) return null;
    const calls = tokens.flatMap((to) => data.forwarders.map((f) => ({ to, data: "0x70a08231" + f.slice(2).toLowerCase().padStart(64, "0") })));
    const body = JSON.stringify(calls.map((c, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [c, "0x" + head.toString(16)] })));
    for (const url of [RPCS[1], RPCS[2]]) {
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), wait);
      try {
        const reply = await (await fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, body,
          signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" })).json();
        const held = Object.fromEntries(tokens.map((t) => [t, 0n]));
        calls.forEach((c, id) => {
          const result = reply.find((r) => r.id === id)?.result;
          if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("incomplete answer");
          held[c.to] += BigInt(result);
        });
        return held;
      } catch { /* try the next node */ } finally { clearTimeout(timer); }
    }
    return null;
  }

  // Do the logs explain how the balances moved since the snapshot? A log left out by a node shows up here.
  function addsUp(data, logs, held) {
    const forwarders = data.forwarders.map((f) => f.toLowerCase()), seen = new Set();
    const expected = Object.fromEntries(Object.entries(data.held).map(([t, v]) => [t, BigInt(v)]));
    for (const log of logs) {
      const key = `${log.transactionHash}:${log.logIndex}`, kind = log.topics[0].slice(0, 10);
      if (seen.has(key) || (kind !== WRAPPED && kind !== UNWRAPPED)) continue;
      seen.add(key);
      const token = "0x" + log.topics[1].slice(-40).toLowerCase(), account = "0x" + log.topics[2].slice(-40).toLowerCase();
      if (!Object.hasOwn(expected, token) || forwarders.includes(account)) continue; // moved between the two forwarders
      expected[token] += kind === WRAPPED ? BigInt(log.data) : -BigInt(log.data);
    }
    return Object.keys(expected).every((t) => expected[t] === held[t]);
  }

  // All logs in (data.toBlock, head], or an error. Never a partial list.
  async function fetchLogs(data, fetcher, o) {
    const deadline = Date.now() + o.deadline;
    let quietUntil = 0; // set by a "too many requests" answer: every request of this read then waits
    async function rpc(method, params, order = [RPCS[0]]) {
      for (let i = 0; i < o.attempts && Date.now() < deadline; i++) {
        while (Date.now() < quietUntil) await sleep(quietUntil - Date.now());
        const stop = new AbortController(), timer = setTimeout(() => stop.abort(), o.wait);
        try {
          const response = await fetcher(order[i % order.length], { method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" });
          if (response.status === 429) { quietUntil = Date.now() + o.quiet; i--; continue; } // not a refusal of this request
          const reply = await response.json();
          if (reply.result != null) return reply.result;
        } catch { /* try again */ } finally { clearTimeout(timer); }
        await sleep(o.pause * Math.min(i + 1, 4));
      }
      throw new Error("no node answered");
    }
    const head = parseInt(await rpc("eth_blockNumber", [], [RPCS[1], RPCS[0]]), 16) - MARGIN;
    if (!(head > 0)) throw new Error("no block number");
    if (head <= data.toBlock) return { toBlock: data.toBlock, toTs: data.toTs, logs: [], held: null };
    const ranges = [];
    for (let a = data.toBlock + 1; a <= head; a += CHUNK) ranges.push([a, Math.min(a + CHUNK - 1, head)]);
    if (ranges.length > o.maxChunks) throw new Error("snapshot too old to catch up from the browser");
    // Balances first: nodes keep old state for a minute or so only.
    const [block, held] = await Promise.all([
      rpc("eth_getBlockByNumber", ["0x" + head.toString(16), false], [RPCS[1], RPCS[0]]), balances(data, head, fetcher, o.wait)]);
    const logs = [];
    let next = 0, failed = false;
    const worker = async () => {
      while (next < ranges.length && !failed) {
        const [a, b] = ranges[next++];
        try {
          const got = await rpc("eth_getLogs", [{ fromBlock: "0x" + a.toString(16), toBlock: "0x" + b.toString(16), address: data.forwarders }],
            a > head - RECENT ? [RPCS[1], RPCS[0], RPCS[0]] : undefined);
          if (!Array.isArray(got)) throw new Error("incomplete answer");
          logs.push(...got);
        } catch (e) { failed = true; throw e; }
      }
    };
    await Promise.all(Array.from({ length: o.parallel }, worker));
    return { toBlock: head, toTs: parseInt(block.timestamp, 16), logs, held };
  }

  // Logs to rows shaped like data.events, with the same exclusions as scripts/fetch.py.
  async function rows(data, logs) {
    const ids = new Map(data.accounts.map((t, id) => [t, id]));
    const forwarders = data.forwarders.map((f) => f.toLowerCase());
    const number = (x) => parseInt(x, 16);
    const sorted = [...logs].sort((x, y) => number(x.blockNumber) - number(y.blockNumber) || number(x.logIndex) - number(y.logIndex));
    const out = [], seen = new Set();
    for (const log of sorted) {
      const key = `${log.transactionHash}:${log.logIndex}`, kind = log.topics[0].slice(0, 10);
      if (seen.has(key) || (kind !== WRAPPED && kind !== UNWRAPPED)) continue;
      seen.add(key);
      const token = "0x" + log.topics[1].slice(-40).toLowerCase(), account = "0x" + log.topics[2].slice(-40).toLowerCase();
      if (account === SWAP || forwarders.includes(account) || !Object.hasOwn(data.tokens, token)) continue;
      const [symbol, decimals] = data.tokens[token];
      const amount = Number(BigInt(log.data)) / 10 ** decimals;
      if (amount < (symbol === "USDT" || symbol === "USDC" ? 0.01 : 0.00001)) continue;
      const time = number(log.blockTimestamp);
      if (!(time > 0)) throw new Error("log without a time");
      const t = await tag(account);
      if (!ids.has(t)) ids.set(t, ids.size);
      out.push([time, kind === WRAPPED ? 0 : 1, symbol, amount, ids.get(t), number(log.blockNumber)]);
    }
    return out;
  }

  // { ok: true, events, toTs, toBlock, added, checked, at } with the snapshot's events followed by the newer ones,
  // (`checked`: they add up to the contracts' balances; false if the balances could not be read),
  // or { ok: false, events, toTs, toBlock, reason } holding the snapshot alone.
  async function read(data, fetcher, options = {}) {
    const o = { wait: 8000, attempts: 16, parallel: 3, maxChunks: 60, deadline: 90000, pause: 200, quiet: 3000, ...options };
    try {
      if (!data.accounts || !data.tokens) throw new Error("this snapshot cannot be extended");
      const got = await fetchLogs(data, fetcher, o);
      if (got.held && !addsUp(data, got.logs, got.held)) throw new Error("the events read do not add up to the contracts' balances");
      const newer = await rows(data, got.logs);
      return { ok: true, events: data.events.concat(newer), toTs: got.toTs, toBlock: got.toBlock, added: newer.length, checked: !!got.held, held: got.held, at: new Date() };
    } catch (e) {
      return { ok: false, events: data.events, toTs: data.toTs, toBlock: data.toBlock, reason: e.message };
    }
  }

  const utc = (ts) => new Date(ts * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const age = (r) => Math.floor((Date.now() / 1000 - r.toTs) / DAY);
  // One sentence saying how far the counted events go.
  const status = (r) => r.ok
    ? `Counting public events up to ${utc(r.toTs)} (read from the chain: ${r.added} newer than the snapshot${r.checked ? "; they add up to the contracts' balances" : ", not checked against the contracts' balances"}).`
    : `Live read failed (${r.reason}): counting the snapshot only, which ends ${utc(r.toTs)}${age(r) >= 2 ? ` and is ${age(r)} days old. Treat a good result with extra care` : ""}. You can retry the live read; if it keeps failing, check your connection and try again later.`;

  // How much company a withdrawal of `amount` has had in the last day and week up to the end of the data.
  function recent(r, token, amount) {
    const room = (root.BlendIn || require("./core.js")).slack(token, amount, 0.01); // the same allowance for a fee as in the check
    if (!(amount > 0)) return "";
    const accounts = (hit) => new Set(hit.map((e) => e[4])).size;
    const [day, week] = [1, 7].map((days) => {
      const span = r.events.filter((e) => e[2] === token && e[0] > r.toTs - days * DAY && e[0] <= r.toTs);
      return [accounts(span.filter((e) => e[1] === 0 && e[3] >= amount * (1 - 1e-9) && e[3] <= amount + room)),
        accounts(span.filter((e) => e[1] === 1 && Math.abs(e[3] - amount) <= room))];
    });
    return `Same amount, same time: in the 24 hours up to ${utc(r.toTs)}, ${day[0]} account(s) deposited a matching amount of ${token} and ${day[1]} withdrew a similar one. In the 7 days up to then: ${week[0]} and ${week[1]}.`;
  }

  const api = { RPCS, tag, rows, read, status, recent };
  if (typeof module !== "undefined") module.exports = api;
  else root.LiveRead = api;
})(this);
