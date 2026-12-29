const test = require("node:test");
const assert = require("node:assert");

// The main page's script against a minimal stand-in DOM: what is on screen must belong to what is in the form.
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
globalThis.matchMedia = () => ({ matches: true });
byId("popular").tBodies = [new Node("tbody")];
const now = Math.floor(Date.now() / 1000);
globalThis.BlendIn = require("../core.js");
globalThis.PayLink = require("../paylink.js");
globalThis.BLENDIN_DATA = { events: [[now - 90000, 0, "USDT", 10, 1]], fromTs: now - 200000, toTs: now, fromBlock: 1, toBlock: 2, dropped: {}, forwarders: [] };
globalThis.AnomaDemo = { isValidPayAddress: () => true, payAddress: () => "PayAddress" };
let arrive;
globalThis.LiveRead = { read: () => new Promise((r) => { arrive = r; }),
  status: (r) => (r.ok ? "Counting newer events." : "Live read failed: counting the snapshot only. You can retry the live read."),
  recent: () => "" };
globalThis.PoolShare = { balances: async () => null, share: () => "" };
globalThis.BlendInWidget = { show: (box, events, plan) => { const p = new Node("p"); p.className = "counts"; p.textContent = `verdict for ${plan.withdraw}`; box.replaceChildren(p); } };
require("../app.js");

const set = (id, value, type = "input") => { byId(id).value = value; byId(id).fire(type); };
const tick = () => new Promise((r) => setImmediate(r));

test("a failed live read offers a retry, and the pool share line does not disappear", async () => {
  arrive({ ok: false, reason: "no node answered", events: BLENDIN_DATA.events, toTs: now, toBlock: 2 });
  await tick();
  assert.match(byId("result").textContent, /Example result: these are sample numbers, not yours/);
  assert.match(byId("result").textContent, /Live read failed.*retry/);
  assert.match(byId("result").textContent, /Pool share unavailable/);
  const retry = byId("result").all().find((n) => n.tag === "button" && n.textContent === "Retry live read");
  assert.ok(retry, "an explicit Retry button");
  retry.fire("click");
  assert.match(byId("result").textContent, /Retrying the live read/);
  arrive({ ok: true, at: Date.now(), events: BLENDIN_DATA.events, toTs: now, toBlock: 3, added: 0, checked: true });
  await tick();
  assert.doesNotMatch(byId("result").textContent, /Retry live read|Live read failed/);
  assert.match(byId("result").textContent, /verdict for 137\.42/);
});

test("a changed form drops the old verdict, and newer chain data does not bring it back", async () => {
  set("destination", "new");
  set("withdraw", "10");
  byId("go").fire("click");
  assert.match(byId("result").textContent, /verdict for 10/);
  for (const [id, value] of [["withdraw", "137.42"], ["deposit", "5"], ["hours", "1"], ["destination", "same"], ["token", "USDC"]]) {
    byId("go").fire("click");
    set(id, value);
    assert.doesNotMatch(byId("result").textContent, /verdict for/, id);
    assert.match(byId("result").textContent, /press Check/, id);
  }
  arrive({ ok: true, at: Date.now(), events: BLENDIN_DATA.events, toTs: now, toBlock: 3 });
  await new Promise((r) => setImmediate(r));
  assert.doesNotMatch(byId("result").textContent, /verdict for/);
});

test("a payment link does not outlive the address, amount or token it was made from", () => {
  for (const [id, value, type] of [["payee", "OtherAddress", "input"], ["payamount", "99", "input"], ["paytoken", "bsc:usdc", "change"]]) {
    byId("payee").value = "PayAddress";
    byId("payamount").value = "12.5";
    byId("paytoken").value = "bsc:usdt";
    byId("paycheck").fire("click");
    assert.ok(byId("payresult").all().some((n) => n.tag === "a"), "a link was offered");
    set(id, value, type);
    assert.strictEqual(byId("payresult").textContent, "", id);
  }
});

test("a pasted payment link is opened rebuilt, without its query or fragment, and http is named", () => {
  const theirs = "https://anomapay.app/personal/pay/7B7GPVHoXLYEsHFKVsV2EV3HexTspZ4EqGPUEyi7BcCiMEtxFSrvwvgxXgoj8LimbAJtZyBcMzxuLQcSPb17hrGXwKZrD85tCBcY4NQU9ZXriJcurMkdgjN5bBPhkGvW1foK6T4oCBDgLiBua5cCuxRP3S5wuAqoVjLPAdJ7b5NoipBmnYMBmVvikQ96pjVwtJf1kPRk29wnTiP";
  byId("payee").value = theirs + "?x=1#frag";
  byId("paycheck").fire("click");
  const open = byId("payresult").all().find((n) => n.tag === "a");
  assert.strictEqual(open.href, theirs);
  byId("payee").value = theirs.replace("https://", "http://");
  byId("paycheck").fire("click");
  assert.match(byId("payresult").textContent, /uses http, not https/);
  assert.doesNotMatch(byId("payresult").textContent, /goes to anomapay\.app, not anomapay\.app/);
});

test("a failed copy of the payment link shows the link to copy by hand", async () => {
  Object.defineProperty(globalThis, "navigator", { configurable: true,
    value: { clipboard: { writeText: async () => { throw new Error("denied"); } } } });
  byId("payee").value = "PayAddress";
  byId("payamount").value = "12.5";
  byId("paytoken").value = "bsc:usdt";
  byId("paycheck").fire("click");
  const copy = byId("payresult").all().find((n) => n.tag === "button" && /Copy the link/.test(n.textContent));
  assert.ok(copy);
  copy.fire("click");
  await tick();
  assert.match(copy.textContent, /Copy failed: copy the link from the box below/);
  const box = byId("payresult").all().find((n) => n.tag === "input");
  assert.ok(box && box.readOnly, "a selectable box with the link");
  assert.match(box.value, /^https:\/\/anomapay\.app\/personal\/pay\//);
});

test("the throwaway sample does not leave its 12.5 in the amount box", () => {
  byId("payee").value = "";
  byId("payamount").value = "";
  byId("paysample").fire("click");
  assert.strictEqual(byId("payamount").value, "", "the sample amount is not written into the form");
  assert.strictEqual(byId("payee").value, "");
  assert.match(byId("payresult").textContent, /payment link for 12\.5 .*sample amount/);
  set("payee", "PayAddress");
  byId("paycheck").fire("click");
  assert.match(byId("payresult").textContent, /Valid Pay Address\. Send to it inside AnomaPay/);
  assert.doesNotMatch(byId("payresult").textContent, /12\.5|Payment link ready/);
});

test("token labels carry their event count, and the two Check buttons are told apart", () => {
  const option = byId("token").children[0];
  assert.strictEqual(option.value, "USDT");
  assert.strictEqual(option.textContent, "USDT (1 event)");
  const html = require("node:fs").readFileSync(require("node:path").join(__dirname, "../index.html"), "utf8");
  assert.match(html, /id="go"[^>]*>Check withdrawal</);
  assert.match(html, /id="paycheck"[^>]*>Check payment</);
  assert.match(html, /Amount that will arrive \(after fees\)/);
  assert.match(html, /Snapshot only \(no network\)/);
});

test("checking a message containing a claim link clears the pasted text and shows the warning", () => {
  set("payee", "Gift: <https://anomapay.app/personal/claim/abc>");
  byId("paycheck").fire("click");
  assert.strictEqual(byId("payee").value, "");
  assert.match(byId("payresult").textContent, /claim link/);
  assert.strictEqual(byId("payresult").querySelector("a"), null);
});

test("repeated checks share a pending refresh, even after a failure or a stale success", async () => {
  byId("snapshotonly").checked = true;
  byId("snapshotonly").fire("change");
  set("destination", "new");
  set("withdraw", "10");
  byId("go").fire("click");
  let reads = 0;
  LiveRead.read = () => new Promise((resolve) => { reads++; arrive = resolve; });
  byId("snapshotonly").checked = false;
  byId("snapshotonly").fire("change");
  arrive({ ok: false, reason: "no node answered" });
  await tick();
  const retry = () => byId("result").all().find((n) => n.textContent === "Retry live read");
  assert.ok(retry());
  retry().fire("click");
  byId("go").fire("click");
  assert.strictEqual(reads, 2);
  assert.strictEqual(retry(), undefined, "no second retry while the first is running");
  assert.match(byId("livenote").textContent, /Reading newer/);
  const old = { ok: true, at: Date.now() - 610000, events: BLENDIN_DATA.events, toTs: now, toBlock: 3 };
  arrive(old);
  await tick();
  byId("go").fire("click");
  byId("go").fire("click");
  assert.strictEqual(reads, 3);
  arrive({ ...old, at: Date.now() });
  await tick();
  byId("go").fire("click");
  assert.strictEqual(reads, 3, "fresh results are reused");
});

test("a read repeated after ten minutes asks for the pool balances again", async () => {
  let balance = 100; // what a node answers right now
  PoolShare.balances = async () => ({ USDT: balance });
  PoolShare.share = (amount, held) => (held ? `share of ${held}` : "");
  LiveRead.read = () => new Promise((resolve) => { arrive = resolve; });
  set("token", "USDT");
  byId("go").fire("click");
  // Start from the snapshot, then one read that is already old.
  for (const on of [true, false]) { byId("snapshotonly").checked = on; byId("snapshotonly").fire("change"); }
  arrive({ ok: true, at: Date.now() - 610000, events: BLENDIN_DATA.events, toTs: now, toBlock: 3 });
  await tick();
  assert.match(byId("result").textContent, /share of 100/);
  balance = 200;
  byId("go").fire("click");
  await tick();
  assert.match(byId("result").textContent, /share of 200/, "not the balance from before the new read");
  arrive({ ok: true, at: Date.now(), events: BLENDIN_DATA.events, toTs: now, toBlock: 4 });
  await tick();
  balance = 300;
  byId("go").fire("click");
  await tick();
  assert.match(byId("result").textContent, /share of 200/, "a fresh read keeps its balances");
});
