const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const P = require("../paylink.js");
globalThis.window = globalThis;
(0, eval)(fs.readFileSync(path.join(__dirname, "../demo/sdk.bundle.js"), "utf8")); // the official SDK
const ok = window.AnomaDemo.isValidPayAddress;
// Made on 24 December 2026 with the encoder in AnomaPay's own public front end, from a throwaway address.
const payAddress = "3ZrtbFHHUvYVbBeNKUAMWaqzhupBG1HYv5e1EAgEvuEFaSxxi8H7Y7awpSAkdD7YVSPJu5sjyQPPAvWZK53nyZQQa1NqzEsX4WhYZiMcVY6Lq8N6ZV7MeD5zLhHCAvmqkDjNLhfZiSax8hC9vCoH8jXmX2k8aUqTD3KGYMZq3E2JP1EEDS3Wrwj9", theirs = "https://anomapay.app/personal/pay/7B7GPVHoXLYEsHFKVsV2EV3HexTspZ4EqGPUEyi7BcCiMEtxFSrvwvgxXgoj8LimbAJtZyBcMzxuLQcSPb17hrGXwKZrD85tCBcY4NQU9ZXriJcurMkdgjN5bBPhkGvW1foK6T4oCBDgLiBua5cCuxRP3S5wuAqoVjLPAdJ7b5NoipBmnYMBmVvikQ96pjVwtJf1kPRk29wnTiP";
test("builds the same link as AnomaPay's own encoder, and reads it back", () => {
  const plan = { payAddress, token: "ethereum:xan", amount: "1000" };
  assert.strictEqual(P.build(plan, ok), theirs);
  assert.deepStrictEqual(P.read(theirs, ok), { kind: "request", ...plan, url: theirs });
});
test("a link copied without https:// is read the same way", () => {
  const bare = theirs.slice("https://".length);
  assert.strictEqual(P.read(bare, ok).url, theirs);
  assert.strictEqual(P.read("anomapay.app/personal/claim/abc", ok).kind, "claim");
  assert.strictEqual(P.read("anomapay.app.example.com/personal/claim/abc", ok).kind, "none");
});
test("a changed or cut link is broken, not a request", () => {
  assert.strictEqual(P.read(theirs.slice(0, -40), ok).kind, "broken");
  assert.strictEqual(P.read(theirs.replace("/pay/7B", "/pay/7C"), ok).kind, "broken");
  assert.strictEqual(P.read("https://anomapay.app/", ok).kind, "broken");
});
test("links to other hosts are never called payment requests", () => {
  for (const host of ["https://anomapay.app.example.com", "https://anomapay-app.com", "http://anomapay.app", "https://x@anomapay.app"])
    assert.strictEqual(P.read(theirs.replace("https://anomapay.app", host), ok).kind, "foreign", host);
  assert.strictEqual(P.read("javascript:alert(1)", ok).kind, "none");
  assert.strictEqual(P.read(payAddress, ok).kind, "none");
});
test("a foreign link says whether it is the protocol, credentials or the host", () => {
  assert.deepStrictEqual(P.read(theirs.replace("https://", "http://"), ok),
    { kind: "foreign", host: "anomapay.app", reason: "protocol" });
  assert.strictEqual(P.read(theirs.replace("https://anomapay.app", "https://x@anomapay.app"), ok).reason, "credentials");
  assert.strictEqual(P.read(theirs.replace("anomapay.app", "anomapay.app.evil.example"), ok).reason, "host");
});
test("rebuilding a parsed request drops anything pasted after it", () => {
  const pasted = theirs + "?x=1#frag";
  const link = P.read(pasted, ok);
  assert.strictEqual(link.kind, "request");
  assert.strictEqual(P.build(link, ok), theirs);
});
test("claim links and red envelopes are recognised as money", () => {
  for (const p of ["/claim/abc", "/personal/claim/abc", "/personal/red-envelope/abc"]) assert.strictEqual(P.read("https://anomapay.app" + p, ok).kind, "claim");
});
test("a claim link is called out with www or http in front, and such a payment link still is not trusted", () => {
  for (const front of ["www.anomapay.app", "https://www.anomapay.app", "http://anomapay.app"])
    assert.strictEqual(P.read(front + "/personal/claim/abc", ok).kind, "claim", front);
  assert.strictEqual(P.read(theirs.replace("https://anomapay.app", "www.anomapay.app"), ok).kind, "foreign");
});
test("bad amounts, tokens and addresses are refused", () => {
  for (const amount of ["0", "0.0", "-1", "1e5", "1,000", "", "1|2"]) assert.throws(() => P.build({ payAddress, token: "bsc:usdt", amount }, ok), RangeError, amount);
  assert.throws(() => P.build({ payAddress, token: "bsc|usdt", amount: "1" }, ok), RangeError);
  assert.throws(() => P.build({ payAddress: payAddress.slice(0, -1), token: "bsc:usdt", amount: "1" }, ok), RangeError);
});

test("call out claim links in messages without turning prose into a payment request", () => {
  for (const text of [
    "here you go: https://anomapay.app/personal/claim/abc",
    "claim it (anomapay.app/claim/abc) today",
    "Gift\n<https://anomapay.app/personal/red-envelope/abc>",
    "<https://anomapay.app/claim/abc>",
    "链接：https://anomapay.app/claim/abc",
    "url=anomapay.app/claim/abc",
  ]) assert.strictEqual(P.read(text, ok).kind, "claim", text);
  for (const text of ["please pay me: " + theirs, "try notanomapay.app/claim/abc", "see other.anomapay.app/claim/abc"])
    assert.strictEqual(P.read(text, ok).kind, "none", text);
});
