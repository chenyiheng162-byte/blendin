(function () {
  "use strict";
  const B = window.BlendIn, D = window.BLENDIN_DATA, $ = (id) => document.getElementById(id);
  const el = (tag, text, cls) => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };
  const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
  const fmt = (x) => x.toLocaleString("en-US", { maximumFractionDigits: 6 });
  const tokens = [...new Set(D.events.map((e) => e[2]))]
    .sort((a, b) => D.events.filter((e) => e[2] === b).length - D.events.filter((e) => e[2] === a).length);
  for (const t of tokens) $("token").append(el("option", t));

  const days = (D.toTs - D.fromTs) / B.DAY;
  $("window").textContent = `Public AnomaPay events on BNB Chain, ${day(D.fromTs)} to ${day(D.toTs)} (${days.toFixed(1)} days, blocks ${D.fromBlock} to ${D.toBlock}).`;
  const deps = D.events.filter((e) => e[1] === 0).length;
  for (const [n, label] of [[deps, "deposits"], [D.events.length - deps, "withdrawals"], [new Set(D.events.map((e) => e[4])).size, "distinct accounts"]]) {
    const box = el("div", label, "mut"); box.prepend(el("b", String(n))); $("stats").append(box);
  }
  const m = B.matchStats(D.events, 0.01);
  if (m.total) $("match").textContent = `Of ${m.total} withdrawals in this window, ${m.one} (${Math.round((100 * m.one) / m.total)}%) equal exactly one earlier deposit of the same token (within 1%), ${m.many} match several, and ${m.none} match none (split, combined, or deposited before the window). A single match is a lead for an observer, not proof.`;
  for (const t of tokens) for (const p of B.popular(D.events, t, 4)) {
    if (p.accounts < 2) continue;
    const tr = document.createElement("tr");
    tr.append(el("td", t), el("td", fmt(p.amount)), el("td", String(p.accounts)));
    $("popular").tBodies[0].append(tr);
  }

  const num = (id) => { const s = $(id).value.trim().replace(/,/g, ""); return s === "" ? undefined : Number(s); };
  $("go").addEventListener("click", () => {
    const plan = { token: $("token").value, withdraw: num("withdraw"), deposit: num("deposit"), hoursSinceDeposit: num("hours") };
    $("flags").replaceChildren(); $("detail").textContent = "";
    const bad = !(plan.withdraw > 0) || !Number.isFinite(plan.withdraw) ||
      [plan.deposit, plan.hoursSinceDeposit].some((v) => v !== undefined && !(Number.isFinite(v) && v >= 0));
    if (bad) { $("verdict").textContent = "Enter positive numbers."; $("verdict").className = "medium"; return; }
    // "Now" is the end of the snapshot: the page knows nothing newer.
    const r = B.review(D.events, plan, D.toTs);
    $("verdict").textContent = r.level === "stands out" ? "This would stand out" : r.level === "be careful" ? "Be careful" : "Blends in better";
    $("verdict").className = r.level === "stands out" ? "high" : r.level === "be careful" ? "medium" : "ok";
    for (const f of r.flags) $("flags").append(el("li", f.text, f.level));
    $("detail").textContent = `Similar withdrawals seen: ${r.sameCount} by ${r.sameAccounts} account(s). Earlier deposits that could pair with yours by amount: ${r.candidateDeposits}.`;
  });
})();
