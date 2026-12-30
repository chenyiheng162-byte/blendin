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
test("a flat fee does not hide a match, a round trip or a round amount", () => {
  const paid = [[1, 0, "USDT", 0.5, 1], [2, 0, "USDT", 11, 2], [3, 0, "XAN", 0.5, 3]];
  const ids = (withdraw, deposit) => B.review(paid, plan({ withdraw, deposit }), 1000).flags.map((f) => f.id);
  assert.deepStrictEqual(ids(0.48, 0.5), ["lone-match", "round-trip"]);
  assert.deepStrictEqual(ids(10.98), ["lone-match"]);
  assert.deepStrictEqual(ids(0.4712, 0.5), ["lone-match", "fingerprint", "round-trip"], "the later, uneven gap");
  assert.deepStrictEqual(ids(0.46, 0.5), ["no-match"]);
  assert.strictEqual(B.candidates(paid, "XAN", 0.48, 1000, 0.01).length, 0, "only USDT and USDC show such a fee");
});
test("room for a fee does not hide that one account deposited just this amount", () => {
  const paid = [[1, 0, "USDT", 0.07, 1], [2, 0, "USDT", 0.1, 2]];
  assert.deepStrictEqual(B.review(paid, plan({ withdraw: 0.07 }), 1000).flags.map((f) => f.id), ["lone-match"]);
});
test("the address that put in 1 USDT and received 0.9718 is matched with its deposit", () => {
  const out = D.events.find((e) => e[1] === 1 && Math.abs(e[3] - 0.97178) < 1e-5);
  assert.ok(B.candidates(D.events, out[2], out[3], out[0], 0.01).some((e) => e[4] === out[4] && e[3] === 1));
});
test("fee marks count withdrawals just below a whole number", () => {
  const out = [0.98, 4.98, 8.99, 1, 0.982, 0.5].map((a, i) => [i, 1, "USDT", a, i]);
  assert.deepStrictEqual(B.feeMarks([...out, [9, 0, "USDT", 0.98, 9], [9, 1, "XAN", 0.98, 9]]), { total: 6, two: 2, one: 1, lastTwo: 1 });
});
test("match stats split withdrawals into none / one / many", () => {
  assert.deepStrictEqual(B.matchStats(ev, 0.01), { total: 3, none: 1, one: 1, many: 1 });
});
test("match stats count distinct accounts, not deposit events", () => {
  // Account 1 deposited 10 twice, account 2 once. The first withdrawal matches two deposit
  // events but only one account; counting events would call it "many" and overstate the cover.
  const e = [
    [100, 0, "USDT", 10, 1], [110, 0, "USDT", 10, 1], [200, 1, "USDT", 10, 9],
    [300, 0, "USDT", 10, 2], [400, 1, "USDT", 10, 9], [500, 1, "USDT", 55, 9],
  ];
  assert.deepStrictEqual(B.matchStats(e, 0.01), { total: 3, none: 1, one: 1, many: 1 });
});
test("snapshot match stats are on the account basis, like depositors", () => {
  // Recomputed from distinct accounts; on the snapshot counted for the review this is
  // one 10 / many 7 / none 90 of 107, where counting deposit events gave one 8 / many 9.
  const want = { total: 0, none: 0, one: 0, many: 0 };
  for (const w of D.events) {
    if (w[1] !== 1) continue;
    const n = new Set(B.candidates(D.events, w[2], w[3], w[0], 0.01).map((e) => e[4])).size;
    want.total++;
    want[n === 0 ? "none" : n === 1 ? "one" : "many"]++;
  }
  assert.deepStrictEqual(B.matchStats(D.events, 0.01), want);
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
test("a fingerprint amount just below a covered arriving amount gets an upward suggestion", () => {
  // Six accounts deposited 1 USDT. Arriving 0.9718 is a fingerprint; arriving 0.98 (1 minus the
  // usual fee) passes, and is only a little more, so it is offered instead of "nothing smaller".
  const e = Array.from({ length: 6 }, (_, i) => [i + 1, 0, "USDT", 1, i + 1]);
  assert.strictEqual(B.review(e, plan({ withdraw: 0.9718, deposit: 1 }), 1000).level, "be careful");
  assert.deepStrictEqual(B.suggest(e, plan({ withdraw: 0.9718, deposit: 1 }), 1000),
    [{ parts: [0.98], left: 0, extra: 0.0082 }]);
  // Far below the covered amount, taking out much more is not suggested.
  assert.deepStrictEqual(B.suggest(e, plan({ withdraw: 0.5 }), 1000), []);
  // The same on the published snapshot, where 1 USDT has six depositors.
  const up = B.suggest(D.events, plan({ withdraw: 0.9718, deposit: 1 }), D.toTs);
  assert.deepStrictEqual(up[0], { parts: [0.98], left: 0, extra: 0.0082 });
});
test("suggested parts are arriving amounts, fee-adjusted variants included", () => {
  const e = Array.from({ length: 6 }, (_, i) => [i + 1, 0, "USDT", 1, i + 1]);
  const options = B.suggest(e, plan({ withdraw: 1.99 }), 1000);
  assert.deepStrictEqual(options[0].parts, [1, 0.98]);
  for (const o of options) for (const withdraw of o.parts)
    assert.strictEqual(B.review(e, plan({ withdraw }), 1000).level, "blends in better");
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

// The published snapshot itself. refresh.yml runs these tests on each new data.js and publishes only if they pass,
// so what is asserted about particular amounts looks at the 24 December 2026 events alone: what people do
// on chain later must not stop the refresh.
global.window = {};
require("../data.js");
const D = global.window.BLENDIN_DATA;
const FIRST = { events: D.events.filter((e) => e[5] <= 141300094), toTs: 1798097927 };
test("snapshot starts at the forwarder's deployment and holds no swap forwarder events", () => {
  assert.ok(D.fromTs <= Date.UTC(2026, 10, 20) / 1000);
  assert.ok(D.dropped.swap > 0);
  assert.ok(D.events.every((e, i) => i === 0 || e[5] >= D.events[i - 1][5]));
});
test("the README's 24 December counts are what stats.js prints for those events", () => {
  const readme = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "README.md"), "utf8").replace(/\s+/g, " ");
  const out = require("node:child_process").execFileSync(process.execPath,
    [require("node:path").join(__dirname, "..", "scripts", "stats.js"), "141300094"], { encoding: "utf8" });
  const match = B.matchStats(FIRST.events, 0.01);
  assert.ok(readme.includes(`${match.one} withdrawals match earlier deposits from exactly one account, ${match.many} from several accounts, ${match.none} from none`));
  assert.ok(out.includes(`{ total: ${match.total}, none: ${match.none}, one: ${match.one}, many: ${match.many} }`), out);
  assert.match(out, /events 139: 38 deposits, 101 withdrawals, 74 accounts/);
});
test("1 USDT arriving as 0.98 has company, like 1", () => {
  assert.strictEqual(FIRST.events.length, 139);
  const depositors = (withdraw) => B.review(FIRST.events, plan({ withdraw }), FIRST.toTs).depositors;
  assert.ok(depositors(1) >= 5 && depositors(0.98) >= 5);
});
test("every amount the page recommends passes its own check", () => {
  for (const token of new Set(D.events.map((e) => e[2])))
    for (const p of B.popular(D.events, token, Infinity, D.toTs))
      assert.strictEqual(B.review(D.events, { token, destination: "new", withdraw: p.amount }, D.toTs).level, "blends in better");
});
test("the snapshot gives more than one verdict between 0.1 and 1000 USDT", () => {
  const seen = new Set();
  for (let i = 1; i <= 10000; i++) seen.add(B.review(FIRST.events, plan({ withdraw: i / 10 }), FIRST.toTs).level);
  assert.ok(seen.has("be careful") && seen.size > 1);
});
test("the 137.42 round trip stays red and never says the amount points to nobody", () => {
  const r = B.review(FIRST.events, plan({ withdraw: 137.42, deposit: 137.42 }), FIRST.toTs);
  assert.ok(r.flags.every((f) => !f.text.includes("points to nobody")));
  assert.strictEqual(r.level, "stands out");
});

test("an amount above what the pool held in the snapshot stands out", () => {
  // In token units, not the raw integer in data.js. How large the pool is today is up to the people using it.
  const held = B.snapshotHeld(D, "USDT");
  assert.ok(held >= 0 && held < 1e12, `snapshot USDT held ${held}`);
  assert.strictEqual(B.snapshotHeld({ held: { a: "2500000000000000000000" }, tokens: { a: ["USDT", 18] } }, "USDT"), 2500);
  const pool = 2500;
  const r = B.review(D.events, plan({ withdraw: 1000000, held: pool }), D.toTs);
  assert.strictEqual(r.level, "stands out");
  assert.strictEqual(r.flags.find((f) => f.level === "high").id, "over-pool");
  assert.match(r.flags[0].text, /more than the [\d,]+(\.\d+)? USDT .* held in the snapshot/);
  // Without a held figure, or below it, no such flag.
  assert.ok(!B.review(D.events, plan({ withdraw: 1000000 }), D.toTs).flags.some((f) => f.id === "over-pool"));
  assert.ok(!B.review(D.events, plan({ withdraw: 1, held: pool }), D.toTs).flags.some((f) => f.id === "over-pool"));
  assert.strictEqual(B.snapshotHeld(D, "NOPE"), undefined);
  assert.strictEqual(B.snapshotHeld({}, "USDT"), undefined);
});

test("typed amounts: a comma is thousands or it is refused, never guessed", () => {
  const { parseAmount } = require("../core.js");
  assert.strictEqual(parseAmount(""), undefined);
  assert.strictEqual(parseAmount("  "), undefined);
  assert.strictEqual(parseAmount("1,500"), 1500);
  assert.strictEqual(parseAmount("1,500.25"), 1500.25);
  assert.strictEqual(parseAmount("12.5"), 12.5);
  assert.ok(Number.isNaN(parseAmount("1,5")), "a European 1,5 is not 15");
  assert.ok(Number.isNaN(parseAmount("12,50")));
  assert.ok(Number.isNaN(parseAmount("0,005")), "0,005 is not 5");
  assert.ok(Number.isNaN(parseAmount("0,500")));
  assert.ok(Number.isNaN(parseAmount("1,50,0")));
  assert.ok(Number.isNaN(parseAmount("abc")));
  for (const bad of ["1e3", "0x10", "+12", "-5", "Infinity", "1.2.3"]) assert.ok(Number.isNaN(parseAmount(bad)), bad);
  assert.strictEqual(parseAmount(".5"), 0.5);
  assert.strictEqual(parseAmount("12."), 12);
});
