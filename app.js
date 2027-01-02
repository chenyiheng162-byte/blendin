(function () {
  "use strict";
  const B = window.BlendIn, D = window.BLENDIN_DATA, $ = (id) => document.getElementById(id);
  const el = (tag, text, cls) => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };
  const day = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
  const fmt = (x) => x.toLocaleString("en-US", { maximumFractionDigits: 6 });
  const tokens = [...new Set(D.events.map((e) => e[2]))]
    .sort((a, b) => D.events.filter((e) => e[2] === b).length - D.events.filter((e) => e[2] === a).length);
  // The event count is on the label: a token with one event in the data cannot offer much company.
  const tokenLabel = (t, events) => {
    const n = events.filter((e) => e[2] === t).length;
    return `${t} (${n} event${n === 1 ? "" : "s"})`;
  };
  for (const t of tokens) {
    const option = el("option", tokenLabel(t, D.events));
    option.value = t;
    $("token").append(option);
  }

  // What is being counted: the snapshot at first, plus newer events once the chain has been read.
  let now = { events: D.events, toTs: D.toTs, toBlock: D.toBlock };
  // Snapshot only: no node is asked anything. Off by default; ?snapshot=1 in the address turns it on
  // before anything is read, and the checkbox on the page does the same from then on.
  const asked = new URLSearchParams(window.location?.search || "");
  const snapshotKeys = ["snapshot", "snapshotonly", "snapshot-only"];
  let snapshot = snapshotKeys.some((k) => asked.has(k) && asked.get(k) !== "0");
  const snapshotOnly = () => snapshot;
  $("snapshotonly").checked = snapshot;

  const sdk = window.AnomaDemo, Pay = window.PayLink;
  const tokenName = (t) => { const [network, symbol] = t.split(":"); return `${symbol.toUpperCase()} on ${network === "bsc" ? "BNB Chain" : network}`; };
  const short = (address) => `${address.slice(0, 8)}...${address.slice(-8)}`;
  const PRIVATE = "Paid inside AnomaPay, this payment's sender, receiver and amount do not appear on the public chain.";
  const say = (cls, text, ...more) => $("payresult").replaceChildren(el("p", text, cls), ...more);
  const openLink = (href) => {
    const a = el("a", "Open this payment in AnomaPay", "btn");
    a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
    return a;
  };
  const payee = (sample) => {
    const text = $("payee").value.trim(), amount = $("payamount").value.trim(), token = $("paytoken").value;
    if (!text) return say("medium", "Paste a Pay Address or a payment link first.");
    if (/^0x[0-9a-fA-F]{40}$/.test(text)) return say("high", "That is a public chain address. Sending to it is a withdrawal, which anyone can see. Ask for their AnomaPay Pay Address.");
    const link = Pay.read(text, sdk.isValidPayAddress);
    if (link.kind === "claim") {
      $("payee").value = "";
      return say("high", "That is a claim link: whoever holds it can take the money. Do not paste it into other sites, this one included (it was cleared and not sent anywhere). Open it only in AnomaPay.");
    }
    if (link.kind === "foreign") {
      // http:// or name@ in front of the right host must not read "goes to anomapay.app, not anomapay.app".
      const odd = link.host === "anomapay.app" ? "This link is not written as https://anomapay.app/…" : `This link goes to ${link.host}, not anomapay.app.`;
      if (link.reason === "protocol") return say("high", "This link uses http, not https, so it is not opened here. Ask the person who sent it for the https link from AnomaPay, and do not pay through this one.");
      return say("high", `${odd} Do not pay through it until you have asked the person who sent it.`);
    }
    if (link.kind === "broken") return say("high", "This anomapay.app link is not a complete payment request. Part of it may be missing: ask them to send it again.");
    // Open a link rebuilt from the parsed request, not the pasted text: anything pasted after it
    // (a query, a fragment) is not handed to AnomaPay.
    if (link.kind === "request") return say("ok", `This link asks you to pay ${link.amount} ${tokenName(link.token)} to ${short(link.payAddress)}. The address passes its checksum. Confirm the amount and the last characters with the person before paying.`, el("p", PRIVATE, "mut"),
      openLink(Pay.build({ payAddress: link.payAddress, token: link.token, amount: link.amount }, sdk.isValidPayAddress)));
    if (!sdk.isValidPayAddress(text)) return say("high", "Not a valid Pay Address. Look for a missing or changed character and ask them to send it again.");
    if (!amount && !sample) return say("ok", "Valid Pay Address. Send to it inside AnomaPay instead of withdrawing.", el("p", PRIVATE + " Add an amount to get a payment link for it.", "mut"));
    // A sample with no amount typed uses 12.5 for the message only: it is never written into the
    // amount box, where it would silently become the amount of the next real payment link.
    const effective = amount || "12.5";
    let url;
    try { url = Pay.build({ payAddress: text, token, amount: effective }, sdk.isValidPayAddress); }
    catch { return say("medium", "The address is valid, but the amount is not. Enter a plain positive number such as 12.5."); }
    if (sample) return say("ok", `Valid Pay Address. With a real one you would now get a payment link for ${effective} ${tokenName(token)}${amount ? "" : " (the sample amount; nothing was put in the amount box)"}.`);
    const copy = el("button", "Copy the link to share", "alt");
    copy.type = "button";
    let shownLink;
    copy.addEventListener("click", () => {
      const failed = () => {
        copy.textContent = "Copy failed: copy the link from the box below";
        if (!shownLink) {
          shownLink = el("input", "", "alt");
          shownLink.readOnly = true;
          shownLink.value = url;
          shownLink.title = "Payment link: select and copy it yourself";
          copy.after(shownLink);
        }
        shownLink.select?.();
      };
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(() => { copy.textContent = "Copied"; }, failed);
      else failed();
    });
    say("ok", `Valid Pay Address. Payment link ready: ${amount} ${tokenName(token)} to ${short(text)}.`, el("p", PRIVATE, "mut"), openLink(url), el("p", ""), copy);
  };
  $("paycheck").addEventListener("click", () => payee(false));
  $("paysample").addEventListener("click", () => {
    $("payee").value = sdk.payAddress();
    payee(true);
    $("payresult").append(el("p", "This sample is random and nobody holds its keys, so no link is offered. Paste a real Pay Address and an amount to get one. Never send anything to this one.", "mut"));
    $("payee").value = "";
  });

  const drawCrowd = () => {
    const days = (now.toTs - D.fromTs) / B.DAY;
    $("window").textContent = `Public AnomaPay events on BNB Chain, ${day(D.fromTs)} to ${day(now.toTs)} (${days.toFixed(1)} days, blocks ${D.fromBlock} to ${now.toBlock}).`;
    const age = Math.floor((Date.now() / 1000 - now.toTs) / B.DAY);
    $("age").textContent = age >= 2 ? `The data counted here is ${age} days old. Nothing after ${day(now.toTs)} is counted, so treat a good result with extra care.` : "";
    $("stats").replaceChildren();
    // The counts in the token list cover the same events as the totals below.
    for (const option of $("token").children) option.textContent = tokenLabel(option.value, now.events);
    $("popular").tBodies[0].replaceChildren();
    const deps = now.events.filter((e) => e[1] === 0).length;
    for (const [n, label] of [[deps, "deposits"], [now.events.length - deps, "withdrawals"], [new Set(now.events.map((e) => e[4])).size, "distinct accounts"]]) {
      const box = el("div", label, "mut"); box.prepend(el("b", String(n))); $("stats").append(box);
    }
    const m = B.matchStats(now.events, 0.01);
    if (m.total) $("match").textContent = `Of ${m.total} withdrawals in this window, ${m.one} (${Math.round((100 * m.one) / m.total)}%) match earlier deposits from exactly one account in the same token (within 1%, or 0.03 for USDT and USDC), ${m.many} match deposits from several accounts, and ${m.none} match none (split, combined, received inside the pool, or deposited before the window). A single matching account is a lead for an observer, not proof.`;
    for (const t of tokens) for (const p of B.popular(now.events, t, 4, now.toTs)) {
      const tr = document.createElement("tr");
      tr.append(el("td", t), el("td", fmt(p.amount)), el("td", String(p.depositors)), el("td", String(p.withdrawers)));
      $("popular").tBodies[0].append(tr);
    }
    const f = B.feeMarks(now.events);
    $("fee").textContent = f.two ? `Withdrawals can arrive a little short. ${f.two} of ${f.total} in USDT and USDC are exactly 0.02 below a whole number, the last on ${new Date(f.lastTwo * 1000).toISOString().slice(0, 10)}. Other gaps differ: on 22 December 2026 an address that had put in 1 USDT received 0.9718. An observer can allow for that, so this check does too: it also counts deposits up to 0.03 larger than what you take out.` : "";
    const u = B.reuse(now.events);
    $("reuse").textContent = `${u.back} of ${u.withdrawals} withdrawals went back to an address that had deposited earlier, involving ${u.accounts} account(s). Those can be linked without looking at amounts. The sample is small and a few active accounts can dominate it.`;
    $("dropped").textContent = `Left out: ${D.dropped.swap} events where the other side is AnomaPay's generic-call forwarder (used for swaps), ${D.dropped.migration} forwarder migration events and ${D.dropped.dust} very small test amounts${D.dropped.unreadable ? `, and ${D.dropped.unreadable} events of contracts that do not answer as tokens` : ""}.`;
  };
  drawCrowd();

  const num = (id) => window.BlendIn.parseAmount($(id).value);
  let shownExample = false;
  const check = (example = false) => {
    const plan = { token: $("token").value, destination: $("destination").value, withdraw: num("withdraw"), deposit: num("deposit"), hoursSinceDeposit: num("hours") };
    const bad = !(plan.withdraw > 0) || !Number.isFinite(plan.withdraw) ||
      [plan.deposit, plan.hoursSinceDeposit].some((v) => v !== undefined && !(Number.isFinite(v) && v >= 0));
    if (bad || !plan.destination) { shown = undefined; shownExample = false; $("result").replaceChildren(el("p", bad ? (["withdraw", "deposit", "hours"].some((id) => Number.isNaN(num(id)) && $(id).value.includes(",")) ? "Write decimals with a dot, for example 1.5. A comma is read as thousands, as in 1,500." : "Enter positive numbers."): "Choose where the withdrawal will go.", "medium")); return; }
    shown = plan;
    shownExample = example;
    render(plan);
  };
  let shown; // the plan whose result is on screen
  // "Now" is the end of the data being counted: the page knows nothing newer.
  const render = (plan) => {
    const counted = { ...plan, ...B.countedHeld(D, snapshotOnly() ? undefined : newer, plan.token) };
    window.BlendInWidget.show($("result"), now.events, counted, now.toTs, snapshotOnly() ? undefined : newer || "reading");
    // The page runs an example on load: say so on the result, so it is not read as the visitor's numbers.
    if (shownExample) $("result").prepend(el("p", "Example result: these are sample numbers, not yours. Change the form and press Check withdrawal for your own.", "mut"));
    const note = el("p", snapshotOnly()
      ? `Snapshot only (no network): counting the saved snapshot to ${new Date(D.toTs * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC. ${contacted ? "Nothing more is asked of any node; public nodes were asked before you switched to this." : "No node was asked anything."}`
      : newer ? window.LiveRead.status(newer) : "Reading newer events from the chain; this result may change.", "mut");
    note.id = "livenote";
    const sameDay = el("p", window.LiveRead.recent(now, plan.token, plan.withdraw), "mut");
    sameDay.id = "sameday";
    $("result").querySelector("p.counts").after(note, sameDay);
    if (!snapshotOnly() && newer && !newer.ok) {
      const retry = el("button", "Retry live read", "alt");
      retry.type = "button";
      retry.addEventListener("click", () => {
        retry.disabled = true;
        note.textContent = "Retrying the live read...";
        pool = undefined;
        readNewer();
      });
      note.after(retry);
    }
    showShare(plan);
  };
  // Read when the page loads. Pressing Check reads again after a failure or once the last read is ten minutes old.
  let newer, reading, contacted = false;
  // Switching to snapshot only ends the generation: a read still under way sends nothing more and its answer is dropped.
  let generation = 0;
  const net = () => {
    const mine = generation;
    contacted = true;
    return (url, init) => (mine === generation ? fetch(url, init) : Promise.reject(new Error("switched to snapshot only")));
  };
  const readNewer = () => {
    if (snapshotOnly() || (newer?.ok && Date.now() - newer.at <= 600000)) return Promise.resolve();
    if (reading) return reading;
    const mine = generation;
    if (!newer?.ok) newer = undefined; // Hide the old failure and Retry button during a retry.
    else pool = undefined; // Reading again after ten minutes: the pool balances are as old as the events.
    reading = window.LiveRead.read(D, net()).then((r) => {
      if (mine !== generation) return;
      reading = undefined;
      // A failed refresh keeps the last good result and its timestamp.
      if (r.ok) now = newer = r;
      else if (!newer?.ok) newer = r;
      drawCrowd();
      if (shown) render(shown);
    });
    return reading;
  };
  // On failure show the saved balance when available and retry on the next check.
  let pool;
  const readPool = () => (pool ||= window.PoolShare.balances(D.forwarders, net())
    .then((held) => { if (!held) pool = undefined; return held && { ...held, at: new Date() }; }));
  const showShare = ({ token, withdraw }) => {
    const line = el("p", "", "mut");
    line.id = "poolshare";
    $("sameday").after(line);
    // The line never just disappears: live balance if it can be read, else the balance the verdict above
    // is judged against (read with the newer events, or the snapshot's) with its date, else a placeholder
    // saying the share is unavailable. PoolShare reads USDT and USDC only, so other tokens end up here.
    const snapshot = () => {
      const { held, heldLive } = B.countedHeld(D, snapshotOnly() ? undefined : newer, token);
      const utc = (ts) => `${new Date(ts * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`;
      const note = heldLive ? `read from the chain at the last block counted here, ${utc(newer.toTs)}`
        : `saved snapshot to ${utc(D.toTs)}; ${snapshotOnly() ? "snapshot only, no network" : "live balance not read"}`;
      line.textContent = window.PoolShare.share(withdraw, held, token, null, note) ||
        "Pool share unavailable: no balance for this token in the snapshot, and the live balance could not be read.";
    };
    if (snapshotOnly()) return snapshot();
    line.textContent = "Pool share: reading the contracts' balances...";
    readPool().then((held) => {
      const text = window.PoolShare.share(withdraw, held?.[token], token, held?.at);
      if (text) line.textContent = text;
      else snapshot();
    }, snapshot);
  };
  // On a phone the answer lands below the form: bring it on screen after a press, or nothing seems to happen.
  const reveal = () => $("result").scrollIntoView({
    block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
  $("go").addEventListener("click", () => { readNewer(); check(); reveal(); });
  // A verdict or payment link on screen must belong to what is in the form: drop it as soon as that changes.
  for (const id of ["token", "destination", "withdraw", "deposit", "hours"]) $(id).addEventListener("input", () => {
    if (!shown) return;
    shown = undefined;
    shownExample = false;
    $("result").replaceChildren(el("p", "You changed the form: press Check withdrawal for a new answer.", "mut"));
  });
  for (const id of ["payee", "payamount", "paytoken"]) $(id).addEventListener(id === "paytoken" ? "change" : "input", () => $("payresult").replaceChildren());
  $("snapshotonly").addEventListener("change", () => {
    snapshot = $("snapshotonly").checked;
    // Keep the preference in this tab's URL without storing form inputs.
    try {
      const url = new URL(window.location.href);
      for (const key of snapshotKeys) url.searchParams.delete(key);
      if (snapshot) url.searchParams.set("snapshot", "1");
      window.history.replaceState(window.history.state, "", url.href);
      $("snapshotstatus").textContent = "";
    } catch {
      $("snapshotstatus").textContent = "Could not update the URL. Reloading will use the setting in the old URL.";
    }
    if (snapshot) {
      generation++;
      // Back to the snapshot alone; nothing further is asked of any node.
      now = { events: D.events, toTs: D.toTs, toBlock: D.toBlock };
      newer = reading = pool = undefined;
      drawCrowd();
    } else readNewer();
    if (shown) render(shown);
  });

  const fill = (token, destination, withdraw, deposit, hours) => {
    Object.assign($("token"), { value: token }); $("destination").value = destination;
    $("withdraw").value = withdraw; $("deposit").value = deposit; $("hours").value = hours;
    check(true);
  };
  // The "better" example uses whatever amount currently has the most depositors.
  const best = () => B.popular(now.events, tokens[0], 1, now.toTs)[0];
  const examples = {
    same: () => fill(tokens[0], "same", best()?.amount ?? 1, "", ""),
    odd: () => fill(tokens[0], "new", "137.42", "137.42", "2"),
    better: () => fill(tokens[0], "new", best()?.amount ?? 1, "", "48"),
  };
  for (const b of $("examples").children) b.addEventListener("click", () => { examples[b.dataset.example](); reveal(); });
  examples.odd();
  if (!snapshotOnly()) readNewer();
})();
