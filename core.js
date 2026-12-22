// Pure analysis of public AnomaPay deposit/withdrawal events. No addresses are stored or shown.
(function (root) {
  "use strict";
  const DAY = 86400;
  // events: [timestamp, dir (0 = deposit, 1 = withdrawal), token, amount (number), accountId]
  const near = (a, b, tol) => Math.abs(a - b) <= b * tol + 1e-12;
  function crowd(events, token, dir, amount, tol) {
    const hit = events.filter((e) => e[2] === token && e[1] === dir && near(e[3], amount, tol));
    return { count: hit.length, accounts: new Set(hit.map((e) => e[4])).size };
  }
  // Deposits that happened before `ts` and are equal to the withdrawal, or up to `tol` larger (fees).
  function candidates(events, token, amount, ts, tol) {
    return events.filter((e) => e[2] === token && e[1] === 0 && e[0] < ts &&
      e[3] >= amount * (1 - 1e-9) && e[3] <= amount * (1 + tol));
  }
  function matchStats(events, tol) {
    const out = { total: 0, none: 0, one: 0, many: 0 };
    for (const w of events) {
      if (w[1] !== 1) continue;
      const n = candidates(events, w[2], w[3], w[0], tol).length;
      out.total++;
      out[n === 0 ? "none" : n === 1 ? "one" : "many"]++;
    }
    return out;
  }
  function significantDigits(x) {
    if (!(x > 0)) return 0;
    return x.toPrecision(12).replace(/e.*$/, "").replace(".", "").replace(/^0+/, "").replace(/0+$/, "").length;
  }
  // Amounts used by the most distinct accounts, in either direction.
  function popular(events, token, limit) {
    const m = new Map();
    for (const e of events) {
      if (e[2] !== token) continue;
      if (significantDigits(e[3]) > 2) continue;
      if (!m.has(e[3])) m.set(e[3], new Set());
      m.get(e[3]).add(e[4]);
    }
    return [...m].map(([amount, s]) => ({ amount, accounts: s.size }))
      .sort((a, b) => b.accounts - a.accounts || a.amount - b.amount).slice(0, limit);
  }
  // Review a planned withdrawal. `deposit` is optional (the caller's own earlier deposit).
  function review(events, plan, now) {
    const { token, withdraw, deposit, hoursSinceDeposit } = plan;
    if (!(withdraw > 0) || !Number.isFinite(withdraw)) throw new RangeError("withdraw must be a positive number");
    const same = crowd(events, token, 1, withdraw, 0.01);
    const cand = candidates(events, token, withdraw, now, 0.01);
    const flags = [];
    const digits = significantDigits(withdraw);
    if (digits > 3) flags.push({ id: "fingerprint", level: "high", text: `The amount has ${digits} significant digits. Unusual amounts act like a serial number.` });
    if (same.accounts < 3) flags.push({ id: "small-crowd", level: "high", text: same.accounts ? `Only ${same.accounts} account(s) withdrew a similar amount of this token in the data window.` : "No account withdrew a similar amount of this token in the data window." });
    if (deposit > 0 && withdraw <= deposit * 1.000001 && withdraw >= deposit * 0.99)
      flags.push({ id: "round-trip", level: "high", text: "You are taking out about what you put in. An observer can pair the two by amount." });
    if (hoursSinceDeposit >= 0 && hoursSinceDeposit < 24) {
      const others = events.filter((e) => e[2] === token && e[1] === 0 && e[0] >= now - hoursSinceDeposit * 3600).length;
      flags.push({ id: "too-soon", level: others < 5 ? "high" : "medium", text: `Less than a day since your deposit: this snapshot records ${others} public deposit(s) of this token in that span before it ends. Waiting lets more arrive.` });
    }
    const level = flags.some((f) => f.level === "high") ? "stands out" : flags.length ? "be careful" : "blends in better";
    return { level, flags, sameAccounts: same.accounts, sameCount: same.count, candidateDeposits: cand.length };
  }
  const api = { DAY, crowd, candidates, matchStats, significantDigits, popular, review };
  if (typeof module !== "undefined") module.exports = api;
  else root.BlendIn = api;
})(this);
