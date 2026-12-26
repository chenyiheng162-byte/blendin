const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../pool.js");
globalThis.window = globalThis;
require("../data.js");
const F = window.BLENDIN_DATA.forwarders;
const E18 = 10n ** 18n;
const word = (n) => "0x" + (n * E18).toString(16).padStart(64, "0");
// Simulated node: balances in the order USDT x forwarders, then USDC x forwarders.
const node = (values) => ({ json: async () => values.map((v, id) => ({ jsonrpc: "2.0", id, result: word(v) })).reverse() });

test("adds both forwarders per token, and the request holds nothing but fixed contract addresses", async () => {
  const sent = [];
  const got = await P.balances(F, async (url, init) => (sent.push([url, init]), node([1800n, 38n, 1400n, 0n])));
  assert.deepStrictEqual(got, { USDT: 1838, USDC: 1400 });
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0][0], P.RPCS[0]);
  const calls = JSON.parse(sent[0][1].body);
  const expected = Object.values(P.TOKENS).flatMap((to) => F.map((f) => [{ to, data: "0x70a08231" + "0".repeat(24) + f.slice(2).toLowerCase() }, "latest"]));
  assert.deepStrictEqual(calls.map((c) => c.params), expected);
  assert.ok(calls.every((c) => c.method === "eth_call"));
});

test("falls back to the second node, and gives null when neither answers in full", async () => {
  let n = 0;
  const flaky = async () => { if (n++ === 0) throw new Error("offline"); return node([1n, 2n, 3n, 4n]); };
  assert.deepStrictEqual(await P.balances(F, flaky), { USDT: 3, USDC: 7 });
  for (const reply of [[], { error: "rate limited" }, [0, 1, 2, 3].map((id) => ({ id, result: "0x" }))])
    assert.strictEqual(await P.balances(F, async () => ({ json: async () => reply })), null);
  assert.strictEqual(await P.balances(F, async () => { throw new Error("offline"); }), null);
});

test("a node that never answers is given up on, and the next one is asked", async () => {
  const hang = (url, { signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))));
  assert.strictEqual(await P.balances(F, hang, [20, 20]), null);
  const stuckFirst = (url, init) => (url === P.RPCS[0] ? hang(url, init) : Promise.resolve(node([1n, 2n, 3n, 4n])));
  assert.deepStrictEqual(await P.balances(F, stuckFirst, [20, 1000]), { USDT: 3, USDC: 7 });
});

test("the sentence", () => {
  const at = new Date("2026-12-24T11:20:59Z");
  assert.match(P.share(137.42, 1838.6256, "USDT", at), /^This is about 7\.5% of the 1,839 USDT held by AnomaPay's forwarder contracts on BNB Chain \(read live, 2026-12-24 11:20 UTC\)\.$/);
  assert.match(P.share(1000, 1838.6256, "USDT", at), /about 54%/);
  assert.match(P.share(0.5, 1838.6256, "USDT", at), /less than 0\.1%/);
  assert.match(P.share(2000, 1838.6256, "USDT", at), /^This is more than the 1,839 USDT/);
  for (const [amount, held] of [[undefined, 10], [NaN, 10], [-1, 10], [1, 0], [1, undefined]]) assert.strictEqual(P.share(amount, held, "USDT", at), "");
});

test("the sentence can carry the snapshot balance with its date instead of a live read", () => {
  const note = "saved snapshot to 2026-12-26 05:52 UTC; live balance not read";
  assert.match(P.share(1000000, 1826.63, "USDT", null, note),
    /^This is more than the 1,827 USDT held by AnomaPay's forwarder contracts on BNB Chain \(saved snapshot to 2026-12-26 05:52 UTC; live balance not read\)\.$/);
  assert.match(P.share(137.42, 1826.63, "USDT", null, note), /about 7\.5% of the 1,827 USDT/);
});

test("the page is allowed to reach the listed nodes and nothing else", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  assert.strictEqual(/connect-src ([^;"]+)/.exec(html)[1], [...new Set([...require("../live.js").RPCS, ...P.RPCS])].join(" "));
});
