const test = require("node:test");
const assert = require("node:assert");
const L = require("../live.js");

// Everything here is simulated: no network, made-up accounts and amounts.
const USDT = "0x55d398326f99059ff775485246999027b3197955";
const F = ["0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607", "0xDe6A308ed57AF26BFf059e6C550BD4908aC1840e"];
const SWAP = "0xd6809e7fee86a353986ddda268d081559b722bcc";
const addr = (n) => "0x" + n.toString(16).padStart(40, "0");
const topic = (a) => "0x" + a.slice(2).padStart(64, "0");
const hex = (n) => "0x" + n.toString(16);
const log = (block, kind, account, amount, { token = USDT, time = 2000 + block, index = 0 } = {}) => ({
  address: F[0].toLowerCase(), blockNumber: hex(block), logIndex: hex(index), transactionHash: "0x" + block + "-" + index,
  topics: [(kind === "in" ? "0xa2012c47" : "0x913c7ddd") + "0".repeat(56), topic(token), topic(account)],
  data: hex(BigInt(Math.round(amount * 100)) * 10n ** 16n), blockTimestamp: hex(time) });
const snapshot = async () => ({ forwarders: F, toBlock: 1000, toTs: 1500, tokens: { [USDT]: ["USDT", 18] },
  accounts: [await L.tag(addr(1))], events: [[1400, 0, "USDT", 10, 0, 900]] });
// A node whose head is `head` and which holds `logs`; `fail(method, from, url)` makes a request fail.
// `held` is what the first forwarder holds of every token (the second holds nothing); without it, no balances.
const node = (head, logs, seen = [], fail = () => false, held) => async (url, init) => {
  const body = JSON.parse(init.body);
  if (Array.isArray(body)) {
    for (const { method, params } of body) seen.push({ url, method, params });
    return { json: async () => held === undefined ? { error: { code: -32000 } } : body.map(({ id, params }) => ({ id,
      result: "0x" + (params[0].data.endsWith(F[0].slice(2).toLowerCase()) ? held : 0n).toString(16).padStart(64, "0") })) };
  }
  const { method, params } = body;
  seen.push({ url, method, params });
  if (fail(method, parseInt(params[0]?.fromBlock, 16), url)) return { json: async () => ({ error: { code: 429 } }) };
  const result = method === "eth_blockNumber" ? hex(head + 40) : method === "eth_getBlockByNumber" ? { timestamp: hex(9000) }
    : logs.filter((l) => +l.blockNumber >= +params[0].fromBlock && +l.blockNumber <= +params[0].toBlock);
  return { json: async () => ({ jsonrpc: "2.0", id: 1, result }) };
};
const quick = { pause: 0, wait: 50 };

test("appends newer events in chain order, matching known accounts and leaving out plumbing", async () => {
  const logs = [log(7000, "out", addr(2), 10), log(1200, "in", addr(1), 10), log(1300, "in", addr(2), 10),
    log(1400, "in", SWAP, 10), log(1500, "out", F[1].toLowerCase(), 10), log(1600, "in", addr(3), 0),
    log(1700, "in", addr(4), 10, { token: addr(99) }), log(1200, "in", addr(1), 10)];
  const r = await L.read(await snapshot(), node(9000, logs), quick);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.events.slice(1), [[3200, 0, "USDT", 10, 0, 1200], [3300, 0, "USDT", 10, 1, 1300], [9000, 1, "USDT", 10, 1, 7000]]);
  assert.deepStrictEqual([r.added, r.toBlock, r.toTs], [3, 9000, 9000]);
});

test("asks for every block once, in 5000-block ranges, about the two forwarders only", async () => {
  const seen = [];
  await L.read(await snapshot(), node(13000, [], seen), quick);
  const ranges = seen.filter((s) => s.method === "eth_getLogs").map((s) => s.params[0]);
  assert.deepStrictEqual(ranges.map((p) => [+p.fromBlock, +p.toBlock]).sort((a, b) => a[0] - b[0]), [[1001, 6000], [6001, 11000], [11001, 13000]]);
  assert.ok(ranges.every((p) => p.address === F || p.address.join() === F.join()));
  assert.deepStrictEqual([...new Set(seen.map((s) => s.method))].sort(), ["eth_blockNumber", "eth_getBlockByNumber", "eth_getLogs"]);
});

test("a request refused many times is sent again until an operator accepts it", async () => {
  const seen = [], tries = {};
  const r = await L.read(await snapshot(), node(40000, [log(1200, "in", addr(5), 3)], seen, (m, from) => m === "eth_getLogs" && (tries[from] = (tries[from] || 0) + 1) < 12), quick);
  assert.deepStrictEqual([r.ok, r.added], [true, 1]);
  assert.ok(seen.every((s) => s.method !== "eth_getLogs" || +s.params[0].fromBlock > 31000 || s.url === L.RPCS[0]), "old ranges go only to the node that serves them");
});

test("a rate limit makes the read wait and carry on, within its time limit", async () => {
  let n = 0;
  const limited = (times) => { const inner = node(9000, [log(1200, "in", addr(5), 3)]); return async (url, init) => /getLogs/.test(init.body) && n++ < times ? { status: 429, json: async () => ({}) } : inner(url, init); };
  const r = await L.read(await snapshot(), limited(40), { ...quick, quiet: 1 });
  assert.deepStrictEqual([r.ok, r.added], [true, 1]);
  n = 0;
  assert.strictEqual((await L.read(await snapshot(), limited(Infinity), { ...quick, quiet: 5, deadline: 60 })).ok, false);
});

test("events must add up to the contracts' balances, or only the snapshot is counted", async () => {
  const unit = 10n ** 18n, data = { ...(await snapshot()), held: { [USDT]: String(100n * unit) } };
  // 10 in, 4 out, a swap that also moved 5 in, and a move between the two forwarders that changes nothing
  const logs = [log(1200, "in", addr(2), 10), log(1300, "out", addr(3), 4), log(1400, "in", SWAP, 5), log(1500, "out", F[0].toLowerCase(), 50)];
  const good = await L.read(data, node(9000, logs, [], undefined, 111n * unit), quick);
  assert.deepStrictEqual([good.ok, good.checked, good.added], [true, true, 2]);
  assert.deepStrictEqual(good.held, { [USDT]: 111n * unit }, "the balances go with the events they were checked against");
  assert.match(L.status(good), /2 newer than the snapshot; they add up to the contracts' balances\)\.$/);
  // the same chain, but the node leaves one log out without saying so
  const short = await L.read(data, node(9000, logs.slice(1), [], undefined, 111n * unit), quick);
  assert.deepStrictEqual([short.ok, short.events], [false, data.events]);
  assert.match(short.reason, /do not add up/);
  const unknown = await L.read(data, node(9000, logs), quick);
  assert.deepStrictEqual([unknown.ok, unknown.checked], [true, false]);
  assert.match(L.status(unknown), /not checked against the contracts' balances/);
});

test("balance requests name only tokens, forwarders and the block", async () => {
  const seen = [], data = { ...(await snapshot()), held: { [USDT]: "0" } };
  await L.read(data, node(9000, [], seen, undefined, 0n), quick);
  const calls = seen.filter((s) => s.method === "eth_call");
  assert.deepStrictEqual(calls.map((c) => c.params), F.map((f) => [{ to: USDT, data: "0x70a08231" + topic(f.toLowerCase()).slice(2) }, hex(9000)]));
});

test("one failed request is retried", async () => {
  let n = 0;
  const r = await L.read(await snapshot(), node(9000, [log(8000, "in", addr(5), 3)], [], (m) => m === "eth_getLogs" && n++ === 0), quick);
  assert.deepStrictEqual([r.ok, r.added], [true, 1]);
});

test("a range nobody answers gives the snapshot alone, never a partial list, and says when it ends", async () => {
  const data = await snapshot();
  const r = await L.read(data, node(20000, [log(1200, "in", addr(2), 10)], [], (m, from) => from === 6001), quick);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.events, data.events);
  assert.strictEqual(r.toTs, 1500);
  assert.match(L.status(r), /^Live read failed \(no node answered\): counting the snapshot only, which ends 1970-01-01 00:25 UTC and is \d+ days old\. Treat a good result with extra care\. You can retry the live read; if it keeps failing, check your connection and try again later\.$/);
  assert.match(L.status({ ...r, toTs: Date.now() / 1000 - 3600 }), /which ends [-0-9: ]+ UTC\. You can retry the live read/);
});

test("too far behind, offline, a stuck node or an old snapshot format also fall back", async () => {
  const hang = (url, { signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))));
  for (const [data, fetcher] of [[await snapshot(), node(400000, [])], [await snapshot(), async () => { throw new Error("offline"); }],
    [await snapshot(), hang], [{ ...(await snapshot()), accounts: undefined }, node(9000, [])]])
    assert.strictEqual((await L.read(data, fetcher, { ...quick, wait: 5 })).ok, false);
});

test("nothing new: the snapshot, counted as current to its own end", async () => {
  const r = await L.read(await snapshot(), node(1000, []), quick);
  assert.deepStrictEqual([r.ok, r.added, r.toTs], [true, 0, 1500]);
});

test("the same-time crowd counts distinct accounts in the last day and week only", () => {
  const to = 1000000;
  const events = [[to - 700000, 0, "USDT", 10, 9], [to - 90000, 0, "USDT", 10, 0], [to - 100, 0, "USDT", 10, 1], [to - 90, 0, "USDT", 10.05, 1], [to - 80, 0, "USDC", 10, 2],
    [to - 70, 0, "USDT", 11, 3], [to - 60, 1, "USDT", 9.95, 4], [to - 50, 1, "USDT", 10, 5]];
  assert.match(L.recent({ events, toTs: to }, "USDT", 10), /, 1 account\(s\) deposited a matching amount of USDT and 2 withdrew a similar one\. In the 7 days up to then: 2 and 2\.$/);
  assert.strictEqual(L.recent({ events, toTs: to }, "USDT", undefined), "");
});
