// How big a planned withdrawal is next to what the forwarder contracts hold, read live.
// The request is fixed: token and forwarder contract addresses only, never anything typed into the page.
// It goes to a public BNB Chain RPC node, which sees the visitor's IP address. No storage.
(function (root) {
  "use strict";
  const RPCS = ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org"];
  // Milliseconds to wait for each: move on quickly from a stuck first node, be patient with the last.
  const WAITS = [3000, 8000];
  // Both have 18 decimals on BNB Chain.
  const TOKENS = { USDT: "0x55d398326f99059fF775485246999027B3197955", USDC: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d" };

  // { USDT: number, USDC: number } summed over `forwarders`, or null if no node gave a complete answer.
  async function balances(forwarders, fetcher, waits = WAITS) {
    const calls = Object.values(TOKENS).flatMap((to) => forwarders.map((f) => ({ to, data: "0x70a08231" + f.slice(2).toLowerCase().padStart(64, "0") })));
    const body = JSON.stringify(calls.map((call, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [call, "latest"] })));
    for (const [i, url] of RPCS.entries()) {
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), waits[i]);
      try {
        const reply = await (await fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, body, signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" })).json();
        const raw = calls.map((_, id) => {
          const result = reply.find((r) => r.id === id)?.result;
          if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("incomplete answer");
          return BigInt(result);
        });
        return Object.fromEntries(Object.keys(TOKENS).map((name, i) =>
          [name, Number(raw.slice(i * forwarders.length, (i + 1) * forwarders.length).reduce((a, b) => a + b, 0n)) / 1e18]));
      } catch { /* try the next node */ } finally { clearTimeout(timer); }
    }
    return null;
  }

  // The sentence for the result card, or "" when there is nothing to say. Computed here, in the browser.
  // `at` is when the balances were read: a page left open keeps showing how old they are. `note` says
  // where the balance came from when it is not a live read, for example the saved snapshot with its date.
  function share(amount, held, token, at, note) {
    if (!(amount > 0) || !(held > 0)) return "";
    const total = `${held.toLocaleString("en-US", { maximumFractionDigits: held < 100 ? 2 : 0 })} ${token}`;
    const where = `held by AnomaPay's forwarder contracts on BNB Chain (${note || `read live, ${at.toISOString().slice(0, 16).replace("T", " ")} UTC`})`;
    if (amount > held) return `This is more than the ${total} ${where}.`;
    const pct = (100 * amount) / held;
    const shown = pct < 0.1 ? "less than 0.1%" : `about ${pct.toFixed(pct < 10 ? 1 : 0)}%`;
    return `This is ${shown} of the ${total} ${where}.`;
  }
  const api = { RPCS, TOKENS, balances, share };
  if (typeof module !== "undefined") module.exports = api;
  else root.PoolShare = api;
})(this);
