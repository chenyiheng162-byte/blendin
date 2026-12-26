(function () {
  "use strict";
  const D = window.BLENDIN_DATA, $ = (id) => document.getElementById(id);
  const address = window.AnomaDemo.payAddress();
  $("pay").textContent = address;
  $("paycheck").textContent = window.AnomaDemo.isValidPayAddress(address) ? "SDK check: valid format and checksum." : "SDK check: invalid.";
  for (const t of [...new Set(D.events.map((e) => e[2]))].sort((a, b) => (b === "USDT") - (a === "USDT"))) {
    const n = D.events.filter((e) => e[2] === t).length;
    const o = document.createElement("option");
    o.textContent = `${t} (${n} event${n === 1 ? "" : "s"})`;
    o.value = t;
    $("token").append(o);
  }
  // The confirm button stays off until the warning for exactly these inputs is on screen.
  // A red warning (exposed, or would stand out) also renames it and asks twice: a wallet copying
  // this screen should not let its strongest warning be confirmed with the same single press.
  let red = false, armed = false;
  const update = () => {
    const plan = { token: $("token").value, destination: $("destination").value, withdraw: (window.BlendIn.parseAmount($("withdraw").value) ?? NaN) };
    plan.held = window.BlendIn.snapshotHeld(D, plan.token);
    const ready = plan.destination !== "" && plan.withdraw > 0 && Number.isFinite(plan.withdraw);
    $("done").textContent = "";
    armed = false;
    // Say what is actually missing: asking for a destination that is already chosen would mislead.
    $("hint").textContent = plan.destination === "" ? "Choose a destination to see the warning." : "Enter a positive amount, with a dot for decimals, to see the warning.";
    $("hint").hidden = ready;
    const review = ready ? window.BlendInWidget.show($("result"), D.events, plan, D.toTs) : null;
    if (!ready) $("result").replaceChildren();
    red = !!review && (review.level === "exposed" || review.level === "stands out");
    $("confirm").textContent = red ? "Confirm anyway (demo)" : "Confirm withdrawal (demo)";
    $("confirm").disabled = !ready;
  };
  for (const id of ["token", "destination", "withdraw"]) $(id).addEventListener("input", update);
  $("confirm").addEventListener("click", () => {
    if (red && !armed) {
      armed = true;
      $("done").textContent = "This withdrawal carries the red warning above. Press \"Confirm anyway (demo)\" again only if you still want to continue the demo.";
      return;
    }
    $("done").textContent = "Demo only: nothing was signed or sent.";
  });
  update();
})();
