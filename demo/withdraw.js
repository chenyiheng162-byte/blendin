(function () {
  "use strict";
  const D = window.BLENDIN_DATA, $ = (id) => document.getElementById(id);
  const address = window.AnomaDemo.payAddress();
  $("pay").textContent = address;
  $("paycheck").textContent = window.AnomaDemo.isValidPayAddress(address) ? "SDK check: valid format and checksum." : "SDK check: invalid.";
  for (const t of [...new Set(D.events.map((e) => e[2]))].sort((a, b) => (b === "USDT") - (a === "USDT"))) {
    const o = document.createElement("option"); o.textContent = t; $("token").append(o);
  }
  // The confirm button stays off until the warning for exactly these inputs is on screen.
  const update = () => {
    const plan = { token: $("token").value, destination: $("destination").value, withdraw: (window.BlendIn.parseAmount($("withdraw").value) ?? NaN) };
    plan.held = window.BlendIn.snapshotHeld(D, plan.token);
    const ready = plan.destination !== "" && plan.withdraw > 0 && Number.isFinite(plan.withdraw);
    $("done").textContent = "";
    $("hint").hidden = ready;
    if (ready) window.BlendInWidget.show($("result"), D.events, plan, D.toTs);
    else $("result").replaceChildren();
    $("confirm").disabled = !ready;
  };
  for (const id of ["token", "destination", "withdraw"]) $(id).addEventListener("input", update);
  $("confirm").addEventListener("click", () => { $("done").textContent = "Demo only: nothing was signed or sent."; });
  update();
})();
