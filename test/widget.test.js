const test = require("node:test");
const assert = require("node:assert");

// A minimal stand-in for the few DOM calls widget.js makes. No browser and no network.
class Node {
  constructor(tag) { Object.assign(this, { tag, children: [], attributes: {}, style: {}, className: "", own: "", parent: null }); }
  set textContent(t) { this.own = String(t); this.children = []; }
  get textContent() { return this.own + this.children.map((c) => c.textContent).join(""); }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  adopt(nodes, at) { for (const n of nodes) n.parent = this; this.children.splice(at, 0, ...nodes); }
  append(...nodes) { this.adopt(nodes, this.children.length); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  after(...nodes) { this.parent.adopt(nodes, this.parent.children.indexOf(this) + 1); }
  addEventListener(type, fn) { (this.listeners ||= {})[type] = fn; }
  fire(type) { this.listeners?.[type]?.(); }
  focus() { document.activeElement = this; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(selector) {
    const [tag, cls] = selector.split(".");
    return this.all().filter((n) => n.tag === tag && (!cls || n.className.split(" ").includes(cls)));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}
globalThis.document = { createElement: (t) => new Node(t), createElementNS: (_, t) => new Node(t), activeElement: null };
globalThis.window = globalThis;
globalThis.BlendIn = require("../core.js");
require("../widget.js");
const show = window.BlendInWidget.show;

const NOW = Math.floor(Date.now() / 1000);
const accounts = (n, amount = 10) => Array.from({ length: n }, (_, i) => [NOW - 90000 + i, 0, "USDT", amount, i + 1]);
const plan = (o) => ({ token: "USDT", destination: "new", withdraw: 10, ...o });
const card = (events, p = plan(), live, toTs = NOW) => { const box = new Node("div"); show(box, events, p, toTs, live); return box; };
const outside = (box) => box.children.filter((c) => c.tag !== "details").map((c) => c.textContent).join(" | ");
const figures = (box) => box.querySelectorAll("svg").length;

test("in sight: verdict, one reason, one number; everything else is under a closed Why", () => {
  const box = card([], plan({ withdraw: 137.42, deposit: 137.42, hoursSinceDeposit: 1 }));
  assert.deepStrictEqual(box.children.map((c) => c.tag), ["div", "p", "div", "p", "details"]);
  assert.strictEqual(box.children[1].textContent, "You take out about what you put in, and few others put that much in.");
  const why = box.querySelector("details");
  assert.ok(!why.open);
  assert.strictEqual(why.children[0].tag, "summary");
  assert.strictEqual(why.querySelectorAll("li").length >= 4, true);
  // Not a good result, so the hand-off to AnomaPay follows the reasons.
  assert.ok(why.querySelector("a.btn"));
  assert.doesNotMatch(outside(box), /significant digits|Paying someone|Open AnomaPay/);
});

test("a good result keeps the hand-off in sight", () => {
  const box = card(accounts(5));
  assert.strictEqual(box.children.at(-1).tag, "a");
  assert.strictEqual(box.querySelector("details").querySelector("a"), null);
});

test("one figure per account that deposited a matching amount, described in words", () => {
  for (const n of [1, 2, 7, 40]) {
    const box = card(accounts(n));
    assert.strictEqual(figures(box), n);
    assert.match(outside(box), new RegExp(`${n} accounts? deposited a matching amount of USDT.*One figure is one account\\.`));
    const row = box.querySelector("div.figures");
    assert.strictEqual(row.attributes.role, "img");
    assert.match(row.attributes["aria-label"], new RegExp(`^${n} figures?`));
  }
  // The same account twice is one figure.
  assert.strictEqual(figures(card([...accounts(3), ...accounts(3)])), 3);
  assert.strictEqual(figures(card([])), 0);
  assert.match(outside(card([])), /0 accounts deposited.*No figures: no matching account in this data/);
});

test("a large crowd is scaled down, and the card says what one figure stands for", () => {
  const box = card(accounts(95));
  assert.strictEqual(figures(box), 32);
  assert.match(outside(box), /95 accounts deposited.*One figure stands for about 3 accounts\./);
});

test("figures never suggest cover for a linked address", () => {
  const box = card(accounts(8), plan({ destination: "same" }));
  assert.match(outside(box), /sending it back.*8 accounts.*no crowd can hide this address/);
  assert.match(box.querySelector("div.figures").className, /high/);
});

test("the line about the data names its end, and whether it was read live", () => {
  const old = NOW - 5 * 86400;
  assert.match(outside(card([], plan(), "reading")), /Reading newer events/);
  assert.match(outside(card([], plan(), { ok: true, checked: true })), /Read from the chain, to \d{4}-\d\d-\d\d \d\d:\d\d UTC\./);
  assert.match(outside(card([], plan(), { ok: true, checked: false })), /not checked against balances/);
  assert.match(outside(card([], plan(), { ok: false }, old)), /Live read failed: saved data only.*5 days old/);
});

test("a redraw keeps Why open and keeps the keyboard on it", () => {
  const box = card(accounts(3));
  box.querySelector("details").open = true;
  box.querySelector("summary").focus();
  show(box, accounts(4), plan(), NOW);
  assert.strictEqual(box.querySelector("details").open, true);
  assert.strictEqual(document.activeElement, box.querySelector("summary"));
  // The hand-off link moves out of Why when the answer turns good; the keyboard stays on it.
  const other = card(accounts(2));
  other.querySelector("a.btn").focus();
  show(other, accounts(4), plan(), NOW);
  assert.strictEqual(document.activeElement, other.querySelector("a.btn"));
  assert.ok(other.children.includes(document.activeElement));
});

test("the crowd has the colour of the verdict, or none when the crowd is not the problem", () => {
  const none = card([]);
  assert.match(none.children[0].className, /medium/);
  assert.strictEqual(none.querySelector("div.crowd").querySelector("b").className, "medium");
  const good = card(accounts(5)), soon = card(accounts(5), plan({ hoursSinceDeposit: 1 }));
  assert.match(good.querySelector("div.figures").className, /ok/);
  assert.match(soon.children[0].textContent, /stand out/);
  assert.strictEqual(soon.children[1].textContent, "Less than a day has passed since your deposit.");
  assert.strictEqual(soon.querySelector("div.figures").className, "figures");
  assert.strictEqual(soon.querySelector("div.crowd").querySelector("b").className, "");
});

test("a good result has no empty list under Why", () => {
  assert.strictEqual(card(accounts(5)).querySelector("details").querySelectorAll("ul").length, 0);
});

test("suggestions say amounts arrive, each part pays its own fee, and a little more can pass", () => {
  const box = card(accounts(6, 1), plan({ withdraw: 0.9718, deposit: 1 }));
  assert.match(box.textContent, /Take out a little more, so 0\.98 USDT arrives \(0\.0082 more than planned\)/);
  assert.match(box.textContent, /Each withdrawal also costs a fee from the pool, on top of the amount that arrives\. Small ones have arrived about 0\.01 to 0\.03 USDT short; the fee has a percentage part/);
  assert.match(box.textContent, /0\.98 USDT is the amount that should arrive; ask for more to cover the fee \(small withdrawals have arrived about 0\.01 to 0\.03 USDT short, larger ones can cost more\)/);
  assert.doesNotMatch(box.textContent, /no smaller amount/);
  const split = card(accounts(6, 1), plan({ withdraw: 1.99, hoursSinceDeposit: 1 }));
  assert.match(split.textContent, /1 \+ 0\.98 USDT arriving, one at a time on different days/);
  assert.match(split.textContent, /a split pays a fee once per part/);
});

test("an amount above the snapshot pool balance stands out with that reason in sight", () => {
  const box = card(accounts(6, 1), plan({ withdraw: 1000000, held: 1826.63 }));
  assert.match(outside(box), /This would stand out/);
  assert.match(outside(box), /more than the pool held in the snapshot/);
  assert.match(box.textContent, /more than the 1,826\.63 USDT .* held in the snapshot/);
});

test("no flag says newer deposits are left out next to a live read", () => {
  for (const extra of [{}, { deposit: 10 }]) {
    const box = card([], plan(extra), { ok: true, checked: true });
    assert.doesNotMatch(box.textContent, /not counted|data counted here yet/);
    assert.match(box.textContent, /after the data ends/);
  }
});

test("a failed copy of the amount is said out loud, not swallowed", async () => {
  Object.defineProperty(globalThis, "navigator", { configurable: true,
    value: { clipboard: { writeText: async () => { throw new Error("denied"); } } } });
  const box = card(accounts(5));
  box.querySelector("a.btn").fire("click");
  await new Promise((r) => setImmediate(r));
  assert.match(box.textContent, /Copy failed: type 10 yourself in AnomaPay\./);
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  assert.match(card(accounts(5)).textContent, /Copying is not available here: type 10 yourself\./);
});

test("only the latest copy result is shown, however often the button is pressed", async () => {
  let fail = true;
  Object.defineProperty(globalThis, "navigator", { configurable: true,
    value: { clipboard: { writeText: async () => { if (fail) throw new Error("denied"); } } } });
  const box = card(accounts(5));
  const press = async () => { box.querySelector("a.btn").fire("click"); await new Promise((r) => setImmediate(r)); };
  await press();
  assert.match(box.textContent, /Copy failed: type 10/);
  fail = false;
  await press();
  await press();
  assert.doesNotMatch(box.textContent, /Copy failed/);
  assert.strictEqual(box.textContent.match(/Copied 10\./g).length, 1);
  fail = true;
  await press();
  assert.doesNotMatch(box.textContent, /Copied 10\./);
  assert.strictEqual(box.textContent.match(/Copy failed/g).length, 1);
});

test("no Open AnomaPay hand-off beside a same or linked address warning", () => {
  for (const destination of ["same", "linked"]) {
    const box = card(accounts(8), plan({ destination }));
    assert.strictEqual(box.querySelector("a"), null, destination);
    assert.doesNotMatch(box.textContent, /Open AnomaPay/);
  }
  assert.ok(card(accounts(2)).querySelector("a.btn"), "a new address still gets the hand-off");
});

test("an over-pool warning says which balance it used", () => {
  const box = card(accounts(6, 1), plan({ withdraw: 1000000, held: 2500, heldLive: true }));
  assert.match(outside(box), /more than the pool held at the last block counted here/);
  assert.match(box.textContent, /2,500 USDT .* held at the last block counted here/);
  assert.doesNotMatch(box.textContent, /in the snapshot counted here/);
});

test("the hand-off offers to copy an amount only when the clipboard is available", () => {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  assert.strictEqual(card(accounts(5)).querySelector("a.btn").textContent, "Open AnomaPay");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async () => {} } } });
  assert.strictEqual(card(accounts(5)).querySelector("a.btn").textContent, "Copy 10 and open AnomaPay");
});

test("the fee wording never promises the small fee for any amount: it has a percentage part", () => {
  // A good result copies an amount; a fingerprint one lists alternatives. Both talk about the fee.
  const good = card(accounts(5, 1000), plan({ withdraw: 1000 }));
  const odd = card(accounts(5, 1000), plan({ withdraw: 2137.42 }));
  for (const box of [good, odd]) {
    assert.match(box.textContent, /larger (one|ones) can cost more/);
    assert.doesNotMatch(box.textContent, /a fee of about 0\.02|ask for about/);
  }
});
