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
const plan = (o) => ({ token: "USDT", destination: "new", ...o });
test("review flags an odd round trip and rejects bad input", () => {
  const r = B.review(ev, plan({ withdraw: 137.42, deposit: 137.42, hoursSinceDeposit: 1 }), 1000);
  assert.strictEqual(r.level, "stands out");
  assert.deepStrictEqual(r.flags.map((f) => f.id), ["lone-match", "fingerprint", "round-trip", "too-soon"]);
  assert.throws(() => B.review(ev, plan({ withdraw: NaN }), 1000), RangeError);
  assert.throws(() => B.review(ev, { token: "USDT", withdraw: 10 }, 1000), RangeError);
});

// Five accounts deposited 10, five deposited 2, two deposited 7.
const pool = [[10, 5, 1], [2, 5, 11], [7, 2, 21]].flatMap(([amount, n, first]) =>
  Array.from({ length: n }, (_, i) => [first + i, 0, "USDT", amount, first + i]));
test("the verdict follows how many accounts deposited a matching amount", () => {
  const level = (withdraw) => B.review(pool, plan({ withdraw }), 1000).level;
  assert.strictEqual(level(10), "blends in better");
  assert.strictEqual(level(7), "be careful");
  assert.strictEqual(level(5), "be careful");
  assert.strictEqual(B.review(ev, plan({ withdraw: 137.42 }), 1000).level, "stands out");
});
test("going back to the depositing address is never good, whatever the amount", () => {
  for (const withdraw of [0.5, 2, 7, 10, 137.42]) {
    const r = B.review(pool, plan({ withdraw, destination: "same" }), 1000);
    assert.strictEqual(r.level, "exposed");
    assert.strictEqual(B.review(pool, plan({ withdraw, destination: "linked" }), 1000).level, "stands out");
    assert.deepStrictEqual(B.suggest(pool, plan({ withdraw, destination: "same" }), 1000), []);
  }
});
test("reuse counts withdrawals to earlier depositors only", () => {
  const e = [[1, 1, "USDT", 1, 1], [2, 0, "USDT", 1, 1], [3, 1, "USDT", 1, 1], [4, 1, "USDT", 1, 2]];
  assert.deepStrictEqual(B.reuse(e), { withdrawals: 3, back: 1, accounts: 1 });
});
test("suggestions never exceed the amount and pass the same check", () => {
  const options = B.suggest(pool, plan({ withdraw: 27 }), 1000);
  assert.ok(options.length >= 2 && options.length <= 3);
  assert.deepStrictEqual(options[0], { parts: [10, 10, 2, 2], left: 3 });
  for (const o of options) {
    assert.ok(o.parts.reduce((a, b) => a + b, 0) <= 27);
    for (const withdraw of o.parts) assert.strictEqual(B.review(pool, plan({ withdraw }), 1000).level, "blends in better");
  }
});

// The published snapshot itself.
global.window = {};
require("../data.js");
const D = global.window.BLENDIN_DATA;
test("snapshot starts at the forwarder's deployment and holds no swap forwarder events", () => {
  assert.ok(D.fromTs <= Date.UTC(2026, 10, 20) / 1000);
  assert.ok(D.dropped.swap > 0);
  assert.ok(D.events.every((e, i) => i === 0 || e[5] >= D.events[i - 1][5]));
});
test("every amount the page recommends passes its own check", () => {
  for (const token of new Set(D.events.map((e) => e[2])))
    for (const p of B.popular(D.events, token, Infinity, D.toTs))
      assert.strictEqual(B.review(D.events, { token, destination: "new", withdraw: p.amount }, D.toTs).level, "blends in better");
});
test("all three deposit-match verdicts occur between 0.1 and 1000 USDT", () => {
  const seen = new Set();
  for (let i = 1; i <= 10000; i++) seen.add(B.review(D.events, plan({ withdraw: i / 10 }), D.toTs).level);
  assert.deepStrictEqual([...seen].sort(), ["be careful", "blends in better", "stands out"]);
});
test("the 137.42 round trip stays red and never says the amount points to nobody", () => {
  const flags = B.review(D.events, plan({ withdraw: 137.42, deposit: 137.42 }), D.toTs).flags;
  assert.ok(flags.every((f) => !f.text.includes("points to nobody")));
  assert.strictEqual(B.review(D.events, plan({ withdraw: 137.42, deposit: 137.42 }), D.toTs).level, "stands out");
});
