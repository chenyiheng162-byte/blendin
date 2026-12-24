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
  const age = Math.floor((Date.now() / 1000 - D.toTs) / B.DAY);
  if (age >= 2) $("age").textContent = `This snapshot is ${age} days old. Newer deposits and withdrawals are not counted, so treat a good result with extra care.`;

  const payee = () => {
    const s = $("payee").value.trim(), sdk = window.AnomaDemo;
    let text, cls = "medium";
    if (!s) text = "Paste a Pay Address first.";
    else if (/^0x[0-9a-fA-F]{40}$/.test(s)) { text = "That is a public chain address. Sending to it is a withdrawal, which anyone can see. Ask for their AnomaPay Pay Address."; cls = "high"; }
    else if (sdk && sdk.isValidPayAddress(s)) { text = "Valid Pay Address. Send to it inside AnomaPay instead of withdrawing: nothing about this payment's sender, receiver or amount appears on the public chain."; cls = "ok"; }
    else { text = "Not a valid Pay Address. Look for a missing or changed character and ask them to send it again."; cls = "high"; }
    $("payresult").replaceChildren(el("p", text, cls));
  };
  $("paycheck").addEventListener("click", payee);
  $("paysample").addEventListener("click", () => {
    $("payee").value = window.AnomaDemo.payAddress(); payee();
    $("payresult").append(el("p", "This sample is random and nobody holds its keys. Never send anything to it.", "mut"));
  });

  const deps = D.events.filter((e) => e[1] === 0).length;
  for (const [n, label] of [[deps, "deposits"], [D.events.length - deps, "withdrawals"], [new Set(D.events.map((e) => e[4])).size, "distinct accounts"]]) {
    const box = el("div", label, "mut"); box.prepend(el("b", String(n))); $("stats").append(box);
  }
  const m = B.matchStats(D.events, 0.01);
  if (m.total) $("match").textContent = `Of ${m.total} withdrawals in this window, ${m.one} (${Math.round((100 * m.one) / m.total)}%) equal exactly one earlier deposit of the same token (within 1%), ${m.many} match several, and ${m.none} match none (split, combined, received inside the pool, or deposited before the window). A single match is a lead for an observer, not proof.`;
  for (const t of tokens) for (const p of B.popular(D.events, t, 4, D.toTs)) {
    const tr = document.createElement("tr");
    tr.append(el("td", t), el("td", fmt(p.amount)), el("td", String(p.depositors)), el("td", String(p.withdrawers)));
    $("popular").tBodies[0].append(tr);
  }
  const u = B.reuse(D.events);
  $("reuse").textContent = `${u.back} of ${u.withdrawals} withdrawals went back to an address that had deposited earlier, involving ${u.accounts} account(s). Those can be linked without looking at amounts. The sample is small and a few active accounts can dominate it.`;
  $("dropped").textContent = `Left out: ${D.dropped.swap} events where the other side is AnomaPay's generic-call forwarder (used for swaps), ${D.dropped.migration} forwarder migration events and ${D.dropped.dust} very small test amounts.`;

  const num = (id) => { const s = $(id).value.trim().replace(/,/g, ""); return s === "" ? undefined : Number(s); };
  const check = () => {
    const plan = { token: $("token").value, destination: $("destination").value, withdraw: num("withdraw"), deposit: num("deposit"), hoursSinceDeposit: num("hours") };
    const bad = !(plan.withdraw > 0) || !Number.isFinite(plan.withdraw) ||
      [plan.deposit, plan.hoursSinceDeposit].some((v) => v !== undefined && !(Number.isFinite(v) && v >= 0));
    if (bad || !plan.destination) { $("result").replaceChildren(el("p", bad ? "Enter positive numbers." : "Choose where the withdrawal will go.", "medium")); return; }
    // "Now" is the end of the snapshot: the page knows nothing newer.
    window.BlendInWidget.show($("result"), D.events, plan, D.toTs);
  };
  $("go").addEventListener("click", check);

  const fill = (token, destination, withdraw, deposit, hours) => {
    Object.assign($("token"), { value: token }); $("destination").value = destination;
    $("withdraw").value = withdraw; $("deposit").value = deposit; $("hours").value = hours;
    check();
  };
  // The "better" example uses whatever amount currently has the most depositors.
  const best = B.popular(D.events, tokens[0], 1, D.toTs)[0];
  const examples = {
    same: () => fill(tokens[0], "same", best ? best.amount : 1, "", ""),
    odd: () => fill(tokens[0], "new", "137.42", "137.42", "2"),
    better: () => fill(tokens[0], "new", best ? best.amount : 1, "", "48"),
  };
  for (const b of $("examples").children) b.addEventListener("click", examples[b.dataset.example]);
  examples.odd();
})();
