const test = require("node:test");
const assert = require("node:assert");
const B = require("../core.js");
const ev = [
  [100, 0, "USDT", 10, 1], [200, 0, "USDT", 10, 2], [300, 0, "USDT", 137.42, 3],
  [400, 1, "USDT", 10, 4], [500, 1, "USDT", 137.1, 5], [600, 1, "USDT", 55, 6], [700, 0, "USDC", 10, 7],
];
test("crowd counts distinct accounts per token and direction", () => {
  assert.deepStrictEqual(B.crowd(ev, "USDT", 0, 10, 0.01), { count: 2, accounts: 2 });
});
test("candidates only include earlier deposits of the same token within fees", () => {
  assert.strictEqual(B.candidates(ev, "USDT", 137.1, 500, 0.01).length, 1);
  assert.strictEqual(B.candidates(ev, "USDT", 10, 150, 0.01).length, 1);
});
test("match stats split withdrawals into none / one / many", () => {
  assert.deepStrictEqual(B.matchStats(ev, 0.01), { total: 3, none: 1, one: 1, many: 1 });
});
test("significant digits", () => {
  assert.strictEqual(B.significantDigits(100), 1);
  assert.strictEqual(B.significantDigits(137.42), 5);
  assert.strictEqual(B.significantDigits(0.05), 1);
});
test("review flags an odd round trip and rejects bad input", () => {
  const r = B.review(ev, { token: "USDT", withdraw: 137.42, deposit: 137.42, hoursSinceDeposit: 1 }, 1000);
  assert.strictEqual(r.level, "stands out");
  assert.deepStrictEqual(r.flags.map((f) => f.id), ["fingerprint", "small-crowd", "round-trip", "too-soon"]);
  assert.throws(() => B.review(ev, { token: "USDT", withdraw: NaN }, 1000), RangeError);
});
