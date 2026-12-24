// Drop-in warning box for a withdrawal screen. Needs core.js first. Text only, no storage.
// show() makes no request. mount() also needs data.js and, to read newer events from the chain, live.js.
(function () {
  "use strict";
  const B = window.BlendIn;
  const TITLES = { exposed: ["Changing the amount will not help", "high"], "stands out": ["This would stand out", "high"],
    "be careful": ["Be careful", "medium"], "blends in better": ["Blends in better", "ok"] };
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
  const fmt = (x) => x.toLocaleString("en-US", { maximumFractionDigits: 6 });

  // Render the review of `plan` into `box` and return it, so the host can decide what to do with its own button.
  function show(box, events, plan, now) {
    const r = B.review(events, plan, now);
    const flags = el("ul");
    for (const f of r.flags) flags.append(el("li", f.text, f.level));
    box.replaceChildren(el("div", TITLES[r.level][0], "verdict " + TITLES[r.level][1]), flags,
      el("p", `Accounts that deposited a matching amount: ${r.depositors}. Similar withdrawals seen: ${r.sameCount} by ${r.sameAccounts} account(s).`, "mut"));

    const options = r.level === "blends in better" ? [] : B.suggest(events, plan, now);
    const most = Math.max(0, ...options.map((o) => plan.withdraw - o.left)), thin = most < plan.withdraw / 2;
    if (options.length) {
      const list = el("ul");
      for (const o of options) {
        const text = o.parts.map(fmt).join(" + ") + " " + plan.token + (o.parts.length > 1 ? ", one at a time on different days" : "") +
          (o.left ? ` (leave ${fmt(o.left)} in the shielded pool)` : "");
        list.append(el("li", text));
      }
      // Say how little of the amount has company, instead of presenting a small part as a solution.
      box.append(el("b", thin
        ? `The crowd is thin: only ${fmt(most)} of ${fmt(plan.withdraw)} ${plan.token} can leave in amounts that pass this check`
        : "Amounts that pass the same check"), list,
        el("p", "Parts sent to one address can still be added up, so use separate new addresses or take less." + (plan.hoursSinceDeposit < 24 ? " Wait at least a day first." : ""), "mut"));
    } else if (r.level !== "blends in better" && plan.destination === "new") {
      box.append(el("p", "The data holds no smaller amount that passes the check. Keeping the money in the pool a while longer is the safer choice.", "mut"));
    }

    if (r.level !== "blends in better")
      box.append(el("p", "Paying someone? Do not withdraw: send to their Pay Address inside AnomaPay, and the amount never appears on the public chain.", "mut"));

    const first = options[0] && !thin ? options[0].parts[0] : plan.destination === "new" && r.level === "blends in better" ? plan.withdraw : undefined;
    const open = el("a", first ? `Copy ${fmt(first)} and open AnomaPay` : "Open AnomaPay", "btn");
    open.href = "https://anomapay.app/enter"; open.target = "_blank"; open.rel = "noopener noreferrer";
    if (first && navigator.clipboard) open.addEventListener("click", () => navigator.clipboard.writeText(String(first)).catch(() => {}));
    box.append(open);
    return r;
  }

  let live, readAt; // one chain read shared by every mount, repeated once it is ten minutes old
  const latest = new WeakMap(); // box -> its newest plan, so a late answer cannot overwrite a newer one

  // show() with the built-in snapshot at once, then again when the newer events have arrived.
  // Resolves to the final review, or to null if the box has been given another plan in the meantime.
  async function mount(box, plan) {
    const D = window.BLENDIN_DATA, L = window.LiveRead, mine = {};
    latest.set(box, mine);
    const draw = (data, note) => {
      const r = show(box, data.events, plan, data.toTs);
      const lines = [note, L ? L.recent(data, plan.token, plan.withdraw) : ""].filter(Boolean).map((t) => el("p", t, "mut"));
      box.querySelector("p.mut").after(...lines);
      return r;
    };
    const first = draw(D, L ? "Reading newer events from the chain..." : "");
    if (!L) return first;
    if (readAt && Date.now() - readAt > 600000) live = readAt = undefined;
    live ||= L.read(D, (url, init) => fetch(url, init)).then((r) => { if (r.ok) readAt = r.at; else live = undefined; return r; });
    const data = await live;
    return latest.get(box) === mine ? draw(data, L.status(data)) : null;
  }
  window.BlendInWidget = { show, mount };
})();
