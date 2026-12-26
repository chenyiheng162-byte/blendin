// AnomaPay payment request links: https://anomapay.app/personal/pay/<data>
// <data> is base58(135-byte Pay Address + "network:symbol|amount"), the format AnomaPay's own app reads and writes
// (seen in its public front end, 24 December 2026; it is not a documented API). No network, no storage.
(function (root) {
  "use strict";
  const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const ORIGIN = "https://anomapay.app", ADDRESS_BYTES = 135, MAX_LENGTH = 400;
  function decode58(text) {
    if (!text || text.length > MAX_LENGTH) throw new RangeError("not base58");
    let n = 0n;
    for (const c of text) {
      const i = ALPHABET.indexOf(c);
      if (i < 0) throw new RangeError("not base58");
      n = n * 58n + BigInt(i);
    }
    const bytes = [];
    for (; n > 0n; n >>= 8n) bytes.unshift(Number(n & 255n));
    for (const c of text) { if (c !== "1") break; bytes.unshift(0); }
    return Uint8Array.from(bytes);
  }
  function encode58(bytes) {
    let n = 0n, out = "";
    for (const b of bytes) n = (n << 8n) | BigInt(b);
    for (; n > 0n; n /= 58n) out = ALPHABET[Number(n % 58n)] + out;
    for (const b of bytes) { if (b) break; out = "1" + out; }
    return out;
  }
  const AMOUNT = /^(?=.*[1-9])\d{1,15}(\.\d{1,18})?$/, TOKEN = /^[a-z0-9-]{1,20}:[a-z0-9.]{1,20}$/;

  // `isValid` is the SDK's isValidPayAddress. `token` is "network:symbol", for example "bsc:usdt".
  function build({ payAddress, token, amount }, isValid) {
    if (!isValid(payAddress)) throw new RangeError("invalid Pay Address");
    if (!TOKEN.test(token) || !AMOUNT.test(amount)) throw new RangeError("invalid token or amount");
    return `${ORIGIN}/personal/pay/${encode58([...decode58(payAddress), ...new TextEncoder().encode(`${token}|${amount}`)])}`;
  }

  // What a pasted link is: { kind: "request", payAddress, token, amount }, or kind "claim", "foreign", "broken" or "none".
  // A foreign link says why: reason "protocol" (http, not https), "credentials" (a user name or password
  // in the link) or "host" (somewhere else). Callers rebuild a request link with build() from the parsed
  // fields instead of opening the pasted text, so any query or fragment pasted with it is dropped.
  function read(text, isValid) {
    // A link is often copied without "https://". Read it the same way, so a claim link is still called out.
    // Claim links are usually shared inside a message ("here you go: https://…"): look at every word too.
    const words = text.split(/\s+/);
    // A word may carry something in front of the link ("<", "链接："): read it from where the link starts.
    for (const word of words) {
      const at = word.search(/https?:\/\/|(www\.)?anomapay\.app\//i);
      const link = at < 0 ? "" : word.slice(at);
      if (link && link !== text && read(link, isValid).kind === "claim") return { kind: "claim" };
    }
    let url;
    try { url = new URL(/^(www\.)?anomapay\.app\//i.test(text) ? `https://${text}` : text); } catch { return { kind: "none" }; }
    if (!/^https?:$/.test(url.protocol)) return { kind: "none" };
    // A claim link on AnomaPay's own domain is called out however it is written: clearing it can only help.
    if (/^(www\.)?anomapay\.app$/.test(url.hostname) && /^\/([a-z]+\/)?(claim|red-envelope)\/./.test(url.pathname)) return { kind: "claim" };
    if (url.protocol !== "https:") return { kind: "foreign", host: url.host, reason: "protocol" };
    if (url.username || url.password) return { kind: "foreign", host: url.host, reason: "credentials" };
    if (url.origin !== ORIGIN) return { kind: "foreign", host: url.host, reason: "host" };
    const data = /^\/(?:[a-z]+\/)?pay\/([^/]+)\/?$/.exec(url.pathname);
    try {
      const bytes = decode58(data[1]), payAddress = encode58(bytes.slice(0, ADDRESS_BYTES));
      const [token, amount, ...rest] = new TextDecoder("utf-8", { fatal: true }).decode(bytes.slice(ADDRESS_BYTES)).split("|");
      if (rest.length || !isValid(payAddress) || !TOKEN.test(token) || !AMOUNT.test(amount)) throw new RangeError("bad data");
      return { kind: "request", payAddress, token, amount, url: url.href };
    } catch { return { kind: "broken" }; }
  }
  const api = { build, read };
  if (typeof module !== "undefined") module.exports = api;
  else root.PayLink = api;
})(this);
