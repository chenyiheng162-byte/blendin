// Pure analysis of public AnomaPay deposit/withdrawal events. No addresses are stored or shown.
(function (root) {
  "use strict";
  const DAY = 86400;
  // events: [timestamp, dir (0 = deposit, 1 = withdrawal), token, amount (number), accountId]
  // What arrives can be a little less than what went in, and a share alone does not cover a small amount. Until
  // 5 December 2026 many USDT withdrawals were exactly 0.02 below a whole number (see feeMarks). Later the gap
  // varies: the address that put in 1 USDT and took out 0.9718 is short by 0.0282. Hence room for 0.03.
  const FLAT = 0.02, ROOM = { USDT: 0.03, USDC: 0.03 };
  const slack = (token, amount, tol) => Math.max(amount * tol, ROOM[token] || 0) + 1e-9;
  const near = (a, b, room) => Math.abs(a - b) <= room;
  function crowd(events, token, dir, amount, tol) {
    const hit = events.filter((e) => e[2] === token && e[1] === dir && near(e[3], amount, slack(token, amount, tol)));
    return { count: hit.length, accounts: new Set(hit.map((e) => e[4])).size };
  }
  // Deposits that happened before `ts` and are equal to the withdrawal, or larger by no more than a fee.
  function candidates(events, token, amount, ts, tol) {
    return events.filter((e) => e[2] === token && e[1] === 0 && e[0] < ts &&
      e[3] >= amount * (1 - 1e-9) && e[3] <= amount + slack(token, amount, tol));
  }
  // Withdrawals split by how many distinct accounts made an earlier deposit that could pair with them.
  // Several deposits from one account give no extra cover, so accounts are counted, not deposit events:
  // the same basis as the depositors count in review().
  function matchStats(events, tol) {
    const out = { total: 0, none: 0, one: 0, many: 0 };
    for (const w of events) {
      if (w[1] !== 1) continue;
      const n = new Set(candidates(events, w[2], w[3], w[0], tol).map((e) => e[4])).size;
      out.total++;
      out[n === 0 ? "none" : n === 1 ? "one" : "many"]++;
    }
    return out;
  }
  // How many USDT and USDC withdrawals sit exactly 0.02, or exactly 0.01, below a whole number.
  function feeMarks(events) {
    const out = { total: 0, two: 0, one: 0, lastTwo: 0 };
    for (const [ts, dir, token, amount] of events) {
      if (dir !== 1 || !ROOM[token]) continue;
      out.total++;
      const gap = Math.ceil(amount - 1e-9) - amount;
      if (Math.abs(gap - FLAT) < 1e-9) { out.two++; out.lastTwo = Math.max(out.lastTwo, ts); }
      else if (Math.abs(gap - 0.01) < 1e-9) out.one++;
    }
    return out;
  }
  function significantDigits(x) {
    if (!(x > 0)) return 0;
    return x.toPrecision(12).replace(/e.*$/, "").replace(".", "").replace(/^0+/, "").replace(/0+$/, "").length;
  }
  const TOL = 0.01;
  // An amount needs this many distinct depositing accounts behind it before the check calls it good.
  const ENOUGH = 3;
  const DESTINATIONS = ["same", "linked", "new"];
  // Distinct accounts that deposited an amount which could pair with this withdrawal.
  const cover = (events, token, amount, now) => new Set(candidates(events, token, amount, now, TOL).map((e) => e[4])).size;
  // Round amounts that enough accounts have deposited, best covered first.
  function popular(events, token, limit, now) {
    const amounts = new Set(events.filter((e) => e[2] === token && e[1] === 0 && significantDigits(e[3]) <= 2).map((e) => e[3]));
    return [...amounts].map((amount) => ({ amount, depositors: cover(events, token, amount, now), withdrawers: crowd(events, token, 1, amount, TOL).accounts }))
      .filter((p) => p.depositors >= ENOUGH)
      .sort((a, b) => b.depositors - a.depositors || a.amount - b.amount).slice(0, limit);
  }
  // Withdrawals that went to an address which had deposited earlier. `events` must be in chain order.
  function reuse(events) {
    const depositors = new Set(), accounts = new Set();
    let withdrawals = 0, back = 0;
    for (const e of events) {
      if (e[1] === 0) depositors.add(e[4]);
      else {
        withdrawals++;
        if (depositors.has(e[4])) { back++; accounts.add(e[4]); }
      }
    }
    return { withdrawals, back, accounts: accounts.size };
  }
  // What the forwarder contracts held of `token` in a snapshot (data.js shape), or undefined.
  function snapshotHeld(data, token) {
    if (!data?.held || !data?.tokens) return undefined;
    for (const [address, [symbol, decimals]] of Object.entries(data.tokens))
      if (symbol === token && data.held[address] !== undefined)
        return Number(BigInt(data.held[address])) / 10 ** decimals;
    return undefined;
  }
  // What the contracts held of `token` at the end of the data being counted: the balances a live read
  // checked its events against, else the snapshot's. A withdrawal is judged against the same data as the rest.
  function countedHeld(data, live, token) {
    const read = live?.ok && live.held;
    return { held: snapshotHeld(read ? { held: live.held, tokens: data.tokens } : data, token), heldLive: !!read };
  }
  // Review a planned withdrawal. `deposit` and `hoursSinceDeposit` are optional (the caller's own earlier deposit).
  // `destination` is required: "same" (the address that deposited), "linked" (has a public transfer with it) or "new".
  // `held` is optional: what the forwarder contracts held of the token at the end of the data counted here
  // (`heldLive`: read from the chain by this page, not from the snapshot).
  function review(events, plan, now) {
    const { token, withdraw, deposit, hoursSinceDeposit, destination, held, heldLive } = plan;
    if (!(withdraw > 0) || !Number.isFinite(withdraw)) throw new RangeError("withdraw must be a positive number");
    if (!DESTINATIONS.includes(destination)) throw new RangeError("destination must be same, linked or new");
    const same = crowd(events, token, 1, withdraw, TOL);
    const depositors = cover(events, token, withdraw, now);
    // The room for a fee must not hide that a single account deposited just this amount.
    const exact = new Set(candidates(events, token, withdraw, now, TOL).filter((e) => e[3] <= withdraw * (1 + TOL)).map((e) => e[4])).size;
    const roundTrip = deposit > 0 && withdraw <= deposit * 1.000001 && withdraw >= deposit - slack(token, deposit, TOL);
    const flags = [];
    const flag = (id, level, text) => flags.push({ id, level, text });
    if (destination === "same") flag("same-address", "high", "You are withdrawing to the address you deposited from. Both addresses are public, so an observer can connect the two without comparing amounts. Changing the amount does not help: use an address with no public link to it.");
    if (destination === "linked") flag("linked-address", "high", "The receiving address has a public transfer with your deposit address. An observer can follow it. Changing the amount does not help: use an address with no public link to it.");
    if (held > 0 && withdraw > held) flag("over-pool", "high", `This is more than the ${held.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${token} AnomaPay's forwarder contracts held ${heldLive ? "at the last block counted here" : "in the snapshot counted here"}, so that much cannot arrive in one withdrawal from the pool as counted. Check the amount and the token; the pool may have grown since.`);
    if (depositors === 1) flag("lone-match", "high", "Only one account deposited this amount of this token (or slightly more, to allow for a fee) in the data. An observer would look there first.");
    else if (exact === 1 && depositors < ENOUGH) flag("lone-match", "high", "Only one account deposited this amount of this token in the data; the other matches are slightly larger. An observer would look there first.");
    else if (depositors === 0) flag("no-match", "medium", roundTrip
      ? "No deposit of this amount is in the data counted here. A deposit made after the data ends is still public, and yours may be the only match."
      : "No single deposit counted here matches this amount, so within this data the amount alone points to nobody. Several deposits that add up to it, or one made after the data ends, can still be matched.");
    else if (depositors < ENOUGH) flag("few-matches", "medium", `Only ${depositors} accounts deposited a matching amount.`);
    // 10.98 is 11 minus the fee, not an odd amount.
    const digits = Math.min(significantDigits(withdraw), significantDigits(withdraw + (ROOM[token] ? FLAT : 0)));
    if (digits > 3) flag("fingerprint", "medium", `The amount has ${digits} significant digits. Unusual amounts act like a serial number.`);
    if (depositors < ENOUGH && roundTrip)
      flag("round-trip", "high", "You are taking out about what you put in, and few others deposited that much. An observer can pair the two by amount.");
    if (hoursSinceDeposit >= 0 && hoursSinceDeposit < 24) {
      const others = events.filter((e) => e[2] === token && e[1] === 0 && e[0] >= now - hoursSinceDeposit * 3600).length;
      flag("too-soon", others < 5 ? "high" : "medium", `Less than a day since your deposit. For scale, the last ${hoursSinceDeposit} hour(s) of the data saw ${others} public deposit(s) of this token. Waiting lets more arrive.`);
    }
    const level = destination === "same" ? "exposed" : flags.some((f) => f.level === "high") ? "stands out" : flags.length ? "be careful" : "blends in better";
    return { level, flags, depositors, sameAccounts: same.accounts, sameCount: same.count };
  }
  // Up to three other ways out. Amounts are what arrives (after any fee), as in review(): a popular
  // deposit of 1 also makes 0.98 arriving a covered amount, so both are candidates. Every part passes
  // review() on its own (without the waiting check, which no amount can fix). Parts add up to at most
  // the planned amount, except one option that arrives a little more when that is what passes: taking
  // out 0.9718 is a fingerprint, but 0.98 arriving is covered. Nothing is offered for a linked address.
  function suggest(events, plan, now) {
    if (plan.destination !== "new") return [];
    const max = plan.withdraw * (1 + 1e-9);
    const fee = ROOM[plan.token] ? FLAT : 0;
    const good = [...new Set(popular(events, plan.token, Infinity, now)
      .flatMap((p) => (fee && p.amount > fee ? [p.amount, Number((p.amount - fee).toPrecision(10))] : [p.amount])))]
      .filter((amount) => review(events, { ...plan, withdraw: amount, hoursSinceDeposit: undefined }, now).level === "blends in better")
      .sort((a, b) => b - a);
    const fits = good.filter((a) => a <= max);
    const split = [];
    let rest = max;
    while (split.length < 4) {
      const part = Math.max(0, ...fits.filter((a) => a <= rest));
      if (!part) break;
      split.push(part);
      rest -= part;
    }
    const out = [], seen = new Set([String(plan.withdraw)]);
    // A little more arriving, when the increase is within the fee room the check already allows for.
    const room = Math.max(ROOM[plan.token] || 0, plan.withdraw * TOL);
    const up = good.filter((a) => a > max && a - plan.withdraw <= room + 1e-9).at(-1);
    if (up) {
      seen.add(String([up]));
      out.push({ parts: [up], left: 0, extra: Number((up - plan.withdraw).toPrecision(10)) });
    }
    for (const parts of [split, [Math.max(0, ...fits)], ...fits.map((a) => [a])]) {
      if (out.length === 3 || !parts.length || !parts[0] || seen.has(String(parts))) continue;
      seen.add(String(parts));
      const left = plan.withdraw - parts.reduce((x, y) => x + y, 0);
      out.push({ parts, left: left > 1e-9 ? Number(left.toPrecision(10)) : 0 });
    }
    return out;
  }
  // A typed amount. "1,500" and "1,500.25" use the comma for thousands. "1,5" could mean 1.5 or 15, so it is refused
  // (NaN) instead of being guessed. Only a plain decimal is read: "1e3", "0x10" and the like are refused
  // rather than silently becoming 1000 or 16. Empty is undefined.
  function parseAmount(text) {
    const s = String(text ?? "").trim().replace(/[\s_]/g, "");
    if (s === "") return undefined;
    if (s.includes(",")) return /^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s) ? Number(s.replace(/,/g, "")) : NaN;
    return /^(\d+(\.\d*)?|\.\d+)$/.test(s) ? Number(s) : NaN;
  }
  const api = { parseAmount, DAY, crowd, candidates, matchStats, feeMarks, slack, significantDigits, popular, reuse, review, suggest, snapshotHeld, countedHeld };
  if (typeof module !== "undefined") module.exports = api;
  else root.BlendIn = api;
})(this);
