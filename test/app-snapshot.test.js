const test = require("node:test");
const assert = require("node:assert");

// The main page opened as ?snapshot=1, against a minimal stand-in DOM: no node is asked anything.
class Node {
  constructor(tag) { Object.assign(this, { tag, id: "", value: "", className: "", own: "", children: [], parent: null, listeners: {}, dataset: {} }); }
  set textContent(t) { this.own = String(t); this.children = []; }
  get textContent() { return this.own + this.children.map((c) => c.textContent).join(""); }
  adopt(nodes, at) { for (const n of nodes) n.parent = this; this.children.splice(at, 0, ...nodes); }
  append(...nodes) { this.adopt(nodes, this.children.length); }
  prepend(...nodes) { this.adopt(nodes, 0); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  after(...nodes) { this.parent.adopt(nodes, this.parent.children.indexOf(this) + 1); }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelector(selector) { const [tag, cls] = selector.split("."); return this.all().find((n) => n.tag === tag && n.className === cls) || null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type) { for (const fn of this.listeners[type] || []) fn(); }
  scrollIntoView() {}
}
const ids = {};
const byId = (id) => Object.values(ids).flatMap((n) => n.all()).find((n) => n.id === id) || (ids[id] ||= new Node("div"));
globalThis.document = { createElement: (t) => new Node(t), getElementById: byId };
globalThis.window = globalThis;
globalThis.location = { search: "?snapshot=1" };
globalThis.matchMedia = () => ({ matches: true });
byId("popular").tBodies = [new Node("tbody")];
const now = Math.floor(Date.now() / 1000);
globalThis.BlendIn = require("../core.js");
globalThis.PayLink = require("../paylink.js");
const USDT = "0x55d398326f99059ff775485246999027b3197955";
globalThis.BLENDIN_DATA = { events: [[now - 90000, 0, "USDT", 10, 1]], fromTs: now - 200000, toTs: now,
  fromBlock: 1, toBlock: 2, dropped: { swap: 0, migration: 0, dust: 0 }, forwarders: [],
  tokens: { [USDT]: ["USDT", 18] }, held: { [USDT]: String(1827n * 10n ** 18n) } };
globalThis.AnomaDemo = { isValidPayAddress: () => true, payAddress: () => "sample-address" };
let reads = 0, balances = 0, arrive;
globalThis.LiveRead = { read: () => { reads++; return new Promise((r) => { arrive = r; }); },
  status: () => "Counting newer events.", recent: () => "" };
globalThis.PoolShare = { balances: async () => { balances++; return null; },
  share: require("../pool.js").share };
globalThis.BlendInWidget = { show: (box, events, plan) => { const p = new Node("p"); p.className = "counts"; p.textContent = `verdict for ${plan.withdraw}`; box.replaceChildren(p); } };
require("../app.js");
const tick = () => new Promise((r) => setImmediate(r));

test("?snapshot=1 counts the snapshot only and asks no node anything", async () => {
  await tick();
  assert.strictEqual(byId("snapshotonly").checked, true);
  assert.deepStrictEqual([reads, balances], [0, 0]);
  assert.match(byId("result").textContent, /Snapshot only \(no network\)/);
  assert.match(byId("result").textContent, /saved snapshot to .* UTC; snapshot only, no network/);
  assert.match(byId("result").textContent, /No node was asked anything/);
  byId("go").fire("click");
  await tick();
  assert.deepStrictEqual([reads, balances], [0, 0], "Check does not phone out either");
});

test("turning the switch off reads live, and on again returns to the snapshot", async () => {
  byId("snapshotonly").checked = false;
  byId("snapshotonly").fire("change");
  assert.strictEqual(reads, 1);
  const newer = BLENDIN_DATA.events.concat([[now, 0, "USDT", 10, 2]]);
  arrive({ ok: true, at: Date.now(), events: newer, toTs: now, toBlock: 3, added: 1, checked: true });
  await tick();
  assert.match(byId("result").textContent, /Counting newer events/);
  assert.strictEqual(byId("token").children[0].textContent, "USDT (2 events)", "the token list counts what the totals count");
  byId("snapshotonly").checked = true;
  byId("snapshotonly").fire("change");
  assert.strictEqual(byId("token").children[0].textContent, "USDT (1 event)");
  assert.match(byId("result").textContent, /Snapshot only \(no network\)/);
  byId("go").fire("click");
  await tick();
  assert.strictEqual(reads, 1, "no further live read once snapshot only is back on");
});

test("the fee sentence does not call a fixed 2026 example later than the newest 0.02 gap", async () => {
  byId("snapshotonly").checked = false;
  byId("snapshotonly").fire("change");
  // A 0.02 gap newer than the 22 December example, as the refreshed snapshot has.
  const newer = BLENDIN_DATA.events.concat([[now, 1, "USDT", 9.98, 2]]);
  arrive({ ok: true, at: Date.now(), events: newer, toTs: now, toBlock: 3, added: 1, checked: true });
  await tick();
  assert.match(byId("fee").textContent, /the last on .* Other gaps differ: on 22 December 2026/);
  assert.doesNotMatch(byId("fee").textContent, /Later/);
  byId("snapshotonly").checked = true;
  byId("snapshotonly").fire("change");
});

test("a live read still under way when the switch goes on is ignored and sends nothing more", async () => {
  let sent = 0;
  globalThis.fetch = async () => { sent++; return {}; };
  let fetcher;
  LiveRead.read = (data, f) => { fetcher = f; return new Promise((r) => { arrive = r; }); };
  byId("snapshotonly").checked = false;
  byId("snapshotonly").fire("change");
  byId("snapshotonly").checked = true;
  byId("snapshotonly").fire("change");
  await assert.rejects(async () => fetcher("https://node.example", {}), /snapshot only/);
  assert.strictEqual(sent, 0);
  const newer = BLENDIN_DATA.events.concat([[now, 0, "USDT", 10, 2]]);
  arrive({ ok: true, at: Date.now(), events: newer, toTs: now, toBlock: 9, added: 1, checked: true });
  await tick();
  assert.match(byId("stats").textContent, /^deposits1withdrawals0/, "the late events are not counted");
  assert.match(byId("result").textContent, /Snapshot only \(no network\)/);
  assert.doesNotMatch(byId("result").textContent, /No node was asked anything/, "nodes had been asked before the switch");
});

test("after a live read the over-pool check uses the balance read with those events, not the snapshot's", async () => {
  let plan;
  const show = BlendInWidget.show;
  BlendInWidget.show = (box, events, p) => { plan = p; show(box, events, p); };
  byId("destination").value = "new";
  byId("withdraw").value = "1900";
  byId("go").fire("click");
  assert.deepStrictEqual([plan.held, plan.heldLive], [1827, false]);
  byId("snapshotonly").checked = false;
  byId("snapshotonly").fire("change");
  arrive({ ok: true, at: Date.now(), events: BLENDIN_DATA.events, toTs: now, toBlock: 9, added: 0, checked: true, held: { [USDT]: 2500n * 10n ** 18n } });
  await tick();
  assert.deepStrictEqual([plan.held, plan.heldLive], [2500, true]);
  byId("snapshotonly").checked = true;
  byId("snapshotonly").fire("change");
  assert.deepStrictEqual([plan.held, plan.heldLive], [1827, false]);
});

test("the snapshot switch survives a reload through the URL and leaves other parameters alone", () => {
  const url = new URL("https://example.org/blendin/?lang=en&snapshot-only=1#paying");
  globalThis.location = url;
  globalThis.history = {
    state: { page: 1 },
    replaceState(state, _, href) {
      assert.strictEqual(state, this.state);
      url.href = new URL(href, url).href;
    }
  };
  for (const on of [false, true]) {
    byId("snapshotonly").checked = on;
    byId("snapshotonly").fire("change");
    assert.strictEqual(url.href, "https://example.org/blendin/?lang=en" + (on ? "&snapshot=1" : "") + "#paying");
  }
});

test("a blocked URL update still stops new reads in this tab", () => {
  globalThis.location = new URL("https://example.org/blendin/");
  globalThis.history = { replaceState() { throw new Error("URL changes blocked"); } };
  byId("snapshotonly").checked = true;
  byId("snapshotonly").fire("change");
  assert.match(byId("snapshotstatus").textContent, /could not update.*reload/i);
  assert.match(byId("result").textContent, /Snapshot only/);
});

test("the pool share line of a token read with the events uses that balance, not the snapshot's", async () => {
  // PoolShare reads USDT and USDC only: for any other token the live read's balance is the one to show.
  const XAN = "0x7427bd9542e64d1ac207a540cfce194b7390a07f";
  BLENDIN_DATA.tokens[XAN] = ["XAN", 18];
  BLENDIN_DATA.held[XAN] = String(5000n * 10n ** 18n);
  byId("token").value = "XAN";
  byId("destination").value = "new";
  byId("withdraw").value = "100";
  byId("snapshotonly").checked = false;
  byId("snapshotonly").fire("change");
  byId("go").fire("click");
  arrive({ ok: true, at: Date.now(), events: BLENDIN_DATA.events, toTs: now, toBlock: 9, added: 0, checked: true, held: { [XAN]: 80n * 10n ** 18n } });
  await tick();
  assert.match(byId("result").textContent, /more than the 80 XAN held .*read from the chain at the last block counted here/);
  assert.doesNotMatch(byId("result").textContent, /5,000 XAN|live balance not read/);
  byId("snapshotonly").checked = true;
  byId("snapshotonly").fire("change");
  assert.match(byId("result").textContent, /2\.0% of the 5,000 XAN .*snapshot only, no network/);
});
