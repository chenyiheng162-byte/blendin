const test = require("node:test");
const assert = require("node:assert");

// The demo withdraw screen against a minimal stand-in DOM.
class Node {
  constructor(tag) { Object.assign(this, { tag, id: "", value: "", own: "", children: [], listeners: {} }); }
  set textContent(t) { this.own = String(t); this.children = []; }
  get textContent() { return this.own + this.children.map((c) => c.textContent).join(""); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type) { for (const fn of this.listeners[type] || []) fn(); }
}
const ids = {};
const byId = (id) => ids[id] ||= new Node("div");
globalThis.document = { createElement: (t) => new Node(t), getElementById: byId };
globalThis.window = globalThis;
globalThis.BlendIn = require("../core.js");
globalThis.BLENDIN_DATA = { events: [[100, 0, "USDT", 1, 1]], toTs: 200, held: {}, tokens: {} };
globalThis.AnomaDemo = { payAddress: () => "sample-address", isValidPayAddress: () => true };
// The widget's verdict, by destination: same is red, new is green.
globalThis.BlendInWidget = { show: (box, events, plan) => ({ level: plan.destination === "same" ? "exposed" : "blends in better" }) };
byId("withdraw").value = "1";
const html = require("node:fs").readFileSync(require("node:path").join(__dirname, "../demo/withdraw.html"), "utf8");
byId("hint").textContent = html.match(/id="hint"[^>]*>([^<]*)/)[1];
require("../demo/withdraw.js");

const set = (id, value) => { byId(id).value = value; byId(id).fire("input"); };

test("a red warning renames Confirm and asks twice; changing the form disarms it", () => {
  set("token", "USDT");
  set("destination", "same");
  assert.strictEqual(byId("confirm").disabled, false);
  assert.strictEqual(byId("confirm").textContent, "Confirm anyway (demo)");
  byId("confirm").fire("click");
  assert.match(byId("done").textContent, /red warning above.*again/);
  assert.doesNotMatch(byId("done").textContent, /nothing was signed/);
  // Editing after the first press starts the two presses over.
  set("withdraw", "2");
  assert.strictEqual(byId("done").textContent, "");
  byId("confirm").fire("click");
  assert.doesNotMatch(byId("done").textContent, /nothing was signed/);
  byId("confirm").fire("click");
  assert.strictEqual(byId("done").textContent, "Demo only: nothing was signed or sent.");
});

test("a green result confirms in one press, and no destination keeps Confirm off", () => {
  set("destination", "new");
  assert.strictEqual(byId("confirm").textContent, "Confirm withdrawal (demo)");
  byId("confirm").fire("click");
  assert.strictEqual(byId("done").textContent, "Demo only: nothing was signed or sent.");
  set("destination", "");
  assert.strictEqual(byId("confirm").disabled, true);
});

test("the demo asks for whichever field is missing before it allows confirmation", () => {
  set("destination", "");
  assert.match(byId("hint").textContent, /Choose a destination/);
  set("destination", "new");
  for (const invalid of ["", "0", "1,5"]) {
    set("withdraw", invalid);
    assert.strictEqual(byId("hint").hidden, false);
    assert.match(byId("hint").textContent, /positive amount.*1\.5/);
    assert.strictEqual(byId("confirm").disabled, true);
  }
  set("withdraw", "1.5");
  assert.strictEqual(byId("hint").hidden, true);
  assert.strictEqual(byId("confirm").disabled, false);
});
