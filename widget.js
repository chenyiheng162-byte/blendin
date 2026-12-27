// Drop-in warning box for a withdrawal screen. Needs core.js first. Text only, no storage.
// show() makes no request. mount() also needs data.js and, to read newer events from the chain, live.js.
(function () {
  "use strict";
  const B = window.BlendIn;
  const TITLES = { exposed: ["Changing the amount will not help", "high"], "stands out": ["This would stand out", "high"],
    "be careful": ["Be careful", "medium"], "blends in better": ["Blends in better", "ok"] };
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
  const fmt = (x) => x.toLocaleString("en-US", { maximumFractionDigits: 6 });
  const utc = (ts) => new Date(ts * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

  // The one reason shown under the verdict: the first serious flag, else the first one. The full text is under "Why".
  const REASONS = {
    "same-address": "You are sending it back to the address that deposited it.",
    "linked-address": "That address has a public transfer with your deposit address.",
    "over-pool": "This is more than the pool held in the snapshot counted here.",
    "lone-match": "Only one account deposited this amount, so an observer looks there first.",
    "round-trip": "You take out about what you put in, and few others put that much in.",
    "no-match": "No single deposit counted here matches this amount.",
    "few-matches": "Too few accounts deposited a matching amount.",
    fingerprint: "The odd digits of this amount work like a serial number.",
    "too-soon": "Less than a day has passed since your deposit.",
  };
  const reason = (flags, heldLive) => {
    const f = flags.find((x) => x.level === "high") || flags[0];
    if (f?.id === "over-pool" && heldLive) return "This is more than the pool held at the last block counted here.";
    return f ? REASONS[f.id] : "At least 3 accounts deposited a matching amount: a minimum, not a guarantee.";
  };

  // At most this many figures are drawn; above it one figure stands for several accounts.
  const MOST = 40;
  const SVG = "http://www.w3.org/2000/svg";
  const shape = (tag, attributes) => {
    const node = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
    return node;
  };
  const person = () => {
    const svg = shape("svg", { viewBox: "0 0 12 20", width: "14", height: "23", fill: "currentColor", "aria-hidden": "true", focusable: "false" });
    svg.append(shape("circle", { cx: "6", cy: "4", r: "3.5" }), shape("path", { d: "M0 20v-6a6 6 0 0 1 12 0v6z" }));
    return svg;
  };
  // The number, one figure per account that deposited a matching amount, and the same in words.
  function people(r, token, destination) {
    const n = r.depositors, per = Math.max(1, Math.ceil(n / MOST)), drawn = Math.round(n / per);
    // The colour of the verdict, or none when the crowd is not what is wrong (leaving after an hour, say).
    const verdict = TITLES[r.level][1], tone = destination === "new" && n >= 3 && verdict !== "ok" ? "" : verdict;
    const box = el("div", "", "crowd"), number = el("p"), big = el("b", String(n), tone);
    number.style.margin = "8px 0 2px";
    big.style.fontSize = "30px";
    number.append(big, el("span", ` ${n === 1 ? "account" : "accounts"} deposited a matching amount of ${token}` +
      (destination !== "new" ? ", but no crowd can hide this address." : n < 3 ? " (this check wants 3 or more)." : ".")));
    box.append(number);
    if (drawn) {
      const row = el("div", "", tone ? "figures " + tone : "figures");
      row.style.cssText = "display:flex;flex-wrap:wrap;gap:3px";
      row.setAttribute("role", "img");
      row.setAttribute("aria-label", per > 1 ? `${drawn} figures, each standing for about ${per} accounts`
        : drawn === 1 ? "1 figure for 1 account" : `${drawn} figures, one per account`);
      for (let i = 0; i < drawn; i++) row.append(person());
      const words = per > 1 ? `One figure stands for about ${per} accounts.` : "One figure is one account.";
      box.append(row, el("p", words, "mut legend"));
    } else box.append(el("p", "No figures: no matching account in this data.", "mut legend"));
    for (const p of box.querySelectorAll("p.legend")) p.style.margin = "2px 0";
    return box;
  }

  // How far the counted data goes, in a few words. `live` is what LiveRead.read gave, "reading", or nothing.
  function source(toTs, live) {
    const days = Math.floor((Date.now() / 1000 - toTs) / B.DAY);
    const text = live === "reading" ? `Saved data to ${utc(toTs)}. Reading newer events; this may change.`
      : live && !live.ok ? `Live read failed: saved data only, to ${utc(toTs)}. The live read can be retried; check your connection if it keeps failing.`
      : live ? `Read from the chain, to ${utc(toTs)}${live.checked ? "" : " (not checked against balances)"}.`
      : `Data to ${utc(toTs)}.`;
    return days >= 2 ? `${text} It is ${days} days old: treat a good result with extra care.` : text;
  }

  // Render the review of `plan` into `box` and return it, so the host can decide what to do with its own button.
  // In sight: verdict, one reason, one number with its figures, how far the data goes. The rest is under "Why".
  function show(box, events, plan, now, live) {
    const r = B.review(events, plan, now);
    const good = r.level === "blends in better";
    const before = box.querySelector("details"), why = el("details");
    const summary = el("summary", good ? "Why" : "Why, and what would be better");
    summary.style.cssText = "cursor:pointer;font-weight:600;margin-top:10px;padding:6px 0";
    // A redraw with newer data must not close what the reader opened, or lose the keyboard position.
    if (before) why.open = before.open;
    const focused = before && ["summary", "a.btn"].find((s) => document.activeElement === box.querySelector(s));
    const flags = el("ul");
    for (const f of r.flags) flags.append(el("li", f.text, f.level));
    why.append(summary, ...(r.flags.length ? [flags] : []),
      el("p", `Accounts that deposited a matching amount: ${r.depositors}. Similar withdrawals seen: ${r.sameCount} by ${r.sameAccounts} account(s).`, "mut counts"));
    const lead = el("p", reason(r.flags, plan.heldLive), "reason");
    lead.style.margin = "0";
    box.replaceChildren(el("div", TITLES[r.level][0], "verdict " + TITLES[r.level][1]), lead,
      people(r, plan.token, plan.destination), el("p", source(now, live), "mut source"), why);

    const options = r.level === "blends in better" ? [] : B.suggest(events, plan, now);
    const most = Math.max(0, ...options.map((o) => plan.withdraw - o.left)), thin = most < plan.withdraw / 2;
    if (options.length) {
      const list = el("ul");
      for (const o of options) {
        // Amounts are what arrives. An option marked extra arrives a little more than planned.
        const text = (o.extra ? `Take out a little more, so ${fmt(o.parts[0])} ${plan.token} arrives (${fmt(o.extra)} more than planned)`
          : o.parts.map(fmt).join(" + ") + " " + plan.token + " arriving" + (o.parts.length > 1 ? ", one at a time on different days" : "") +
            (o.left ? ` (leave ${fmt(o.left)} in the shielded pool)` : ""));
        list.append(el("li", text));
      }
      // Say how little of the amount has company, instead of presenting a small part as a solution.
      // Each withdrawal also pays its own fee on top of what arrives, so a split pays it per part.
      const fee = plan.token === "USDT" || plan.token === "USDC"
        ? ` Each withdrawal also costs a fee from the pool, on top of the amount that arrives. Small ones have arrived about 0.01 to 0.03 ${plan.token} short; the fee has a percentage part, so a larger one can cost more. Check the fee AnomaPay shows; a split pays a fee once per part.`
        : "";
      why.append(el("b", thin
        ? `The crowd is thin: only ${fmt(most)} of ${fmt(plan.withdraw)} ${plan.token} can leave in amounts that pass this check`
        : "Amounts that pass the same check"), list,
        el("p", "Parts sent to one address can still be added up, so use separate new addresses or take less." + fee + (plan.hoursSinceDeposit < 24 ? " Wait at least a day first." : ""), "mut"));
    } else if (r.level !== "blends in better" && plan.destination === "new") {
      why.append(el("p", "The data holds no smaller amount that passes the check. Keeping the money in the pool a while longer is the safer choice.", "mut"));
    }

    if (r.level !== "blends in better")
      why.append(el("p", "Paying someone? Do not withdraw: send to their Pay Address inside AnomaPay, and the amount never appears on the public chain.", "mut"));

    const first = options[0] && !thin ? options[0].parts[0] : plan.destination === "new" && r.level === "blends in better" ? plan.withdraw : undefined;
    const canCopy = first && typeof navigator.clipboard?.writeText === "function";
    const open = el("a", canCopy ? `Copy ${fmt(first)} and open AnomaPay` : "Open AnomaPay", "btn");
    open.href = "https://anomapay.app/enter"; open.target = "_blank"; open.rel = "noopener noreferrer";
    // One line for how the latest press went: an earlier "Copy failed" must not stay beside a later "Copied".
    let said;
    const tell = (text, cls) => {
      if (!said) open.after(said = el("p"));
      said.textContent = text;
      said.className = cls;
    };
    if (canCopy) open.addEventListener("click", () => navigator.clipboard.writeText(String(first)).then(
      () => tell(`Copied ${fmt(first)}.`, "mut"),
      // Never fail silently: the clipboard may still hold something else.
      () => tell(`Copy failed: type ${fmt(first)} yourself in AnomaPay.`, "medium")));
    // The copied number is the amount that should arrive, not the amount to ask for.
    const copied = first ? el("p", `${fmt(first)} ${plan.token} is the amount that should arrive` +
      (plan.token === "USDT" || plan.token === "USDC" ? `; ask for more to cover the fee (small withdrawals have arrived about 0.01 to 0.03 ${plan.token} short, larger ones can cost more).` : ".") +
      (canCopy ? "" : ` Copying is not available here: type ${fmt(first)} yourself.`), "mut") : null;
    // With a good result the hand-off is in sight; otherwise it follows the reasons and the alternatives.
    // No hand-off at all for the depositing or a linked address: an "Open AnomaPay" button beside
    // "changing the amount will not help" invites carrying on with the very withdrawal warned about.
    if (plan.destination === "new") (good ? box : why).append(...(copied ? [copied] : []), open);
    if (focused) box.querySelector(focused)?.focus({ preventScroll: true });
    return r;
  }

  let live, readAt; // one chain read shared by every mount, repeated once it is ten minutes old
  const latest = new WeakMap(); // box -> its newest plan, so a late answer cannot overwrite a newer one

  // show() with the built-in snapshot at once, then again when the newer events have arrived.
  // Resolves to the final review, or to null if the box has been given another plan in the meantime.
  async function mount(box, plan) {
    const D = window.BLENDIN_DATA, L = window.LiveRead, mine = {};
    const given = plan.held !== undefined; // a host's own figure is left alone
    latest.set(box, mine);
    const draw = (data, state, note) => {
      const counted = given || !D ? plan : { ...plan, ...B.countedHeld(D, data === D ? undefined : data, plan.token) };
      const r = show(box, data.events, counted, data.toTs, state);
      const lines = [note, L ? L.recent(data, plan.token, plan.withdraw) : ""].filter(Boolean).map((t) => el("p", t, "mut"));
      box.querySelector("p.counts").after(...lines);
      return r;
    };
    const first = draw(D, L ? "reading" : undefined, L ? "Reading newer events from the chain..." : "");
    if (!L) return first;
    if (readAt && Date.now() - readAt > 600000) live = readAt = undefined;
    live ||= L.read(D, (url, init) => fetch(url, init)).then((r) => { if (r.ok) readAt = r.at; else live = undefined; return r; });
    const data = await live;
    return latest.get(box) === mine ? draw(data, data, L.status(data)) : null;
  }
  window.BlendInWidget = { show, mount };
})();
