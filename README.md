# BlendIn

**Will your AnomaPay withdrawal stand out?** A small, wallet-free check to run before the public step of a private payment.

**How it uses AnomaPay.** BlendIn reads the public deposit and withdrawal events of AnomaPay's forwarder contracts on
BNB Chain, checks Pay Addresses with `@anomaorg/anoma-app-sdk` 2.0.1, and builds payment links in the format AnomaPay's
own app uses. We have not made a payment through AnomaPay: it is not available in the region this was built from, and
the links have not been opened in the live app.

[Live page](https://chenyiheng162-byte.github.io/blendin/) · [Video](pitch.mp4)

AnomaPay hides transfers inside its shielded pool, but deposits (shield) and withdrawals (unshield) are ordinary public
token movements. Sending money back to the address that deposited it, or taking an odd amount out soon after putting it
in, can give away what the pool was meant to hide. Before you withdraw, BlendIn:

- asks where the money is going, and says so when no amount can help (same address, or one linked to it),
- counts the distinct accounts that had deposited a matching amount, allowing for [what goes missing on the way](#withdrawals-arrive-a-little-short),
- flags unusual amounts, amount round trips and short waits,
- offers other amounts or splits, each passed through the same check before it is shown,
- ends with a plain link to AnomaPay: the withdrawal itself happens there, not in BlendIn,
- and, if the money is a payment to someone, tells you not to withdraw at all. It checks the Pay Address or payment link
  they sent you, says what a link asks for before you open it, and makes an AnomaPay payment link from an address and
  an amount, so the payment stays inside the shielded pool. Lookalike hosts and claim links (which work like cash) are
  called out.

## What is real and what is a demo

| Part | Status |
| --- | --- |
| Events in `data.js` | Real: AnomaPay ERC20 forwarder logs on BNB Smart Chain, checkable with `scripts/verify.py` |
| Events newer than `data.js` | Real: the same logs, read by the browser from public RPC nodes (`live.js`). Failed log requests or a balance mismatch leave the last successful read in place, or the saved snapshot on first load. If balances are unavailable, the page counts the logs and labels them unchecked |
| The check, the suggestions, the page | Real, runs in your browser |
| Pool share line | Shows the live USDT or USDC balance with its read time when available. Otherwise (and for other tokens) it uses the balance read with the newer events, else the dated snapshot balance, or says the share is unavailable |
| "Open AnomaPay" button | A plain link to https://anomapay.app/enter (it can copy an amount; the withdrawal is not pre-filled) |
| `demo/withdraw.html` | **Demo**: a made-up wallet screen. No wallet, no AnomaPay backend, no transaction |
| Pay Address check on the main page | Real: `isValidPayAddress` from `@anomaorg/anoma-app-sdk` 2.0.1 (format and checksum only, not ownership) |
| Payment links (main page) | Real format, **not tried with a real payment**: see [below](#payment-links) |
| Sample Pay Addresses (main page button, demo screen) | Made by the SDK from random bytes; keys are dropped, so never send to them |
| Deposits, withdrawals, settlement through AnomaPay | **Not done**. BlendIn never moves funds |

## Use

Open `index.html` and choose an example. No wallet is needed. A pasted Pay Address is checked in the browser.
Open `index.html?snapshot=1` to skip all RPC requests from the start. Switching on **Snapshot only** later
stops further requests. The switch updates the URL so reloading keeps that choice.

By default the main page asks public BNB Chain RPC nodes for the following data.

- **Newer events.** `eth_blockNumber`, one `eth_getBlockByNumber`, then `eth_getLogs` for the two forwarder contracts
  from the block after the snapshot to 40 blocks behind the head, 5000 blocks per request and three at a time.
  `bsc-rpc.publicnode.com` is asked first for the last 9,000 blocks and serves nothing much older;
  `bsc.api.pocket.network` serves the rest. That one is a gateway to many operators, and in our tests on 24 December
  2026 it refused 13 of 30 identical 5000-block requests ("block range exceeds maximum 500") and answered the other
  17, so a refused request is sent again, up to 16 times. It also limits how many requests one address may make: then
  the read pauses and goes on. All ranges must answer: after 90 seconds, more than 300,000 blocks (about a day and a
  half) or any missing range, the page keeps the last successful read or the initial snapshot. A six-hour gap is about 10 ranges.
- **A check on those events.** One batch of `balanceOf` calls for the tokens in the snapshot, at the same block. The
  balance at the snapshot plus deposits minus withdrawals must equal it exactly, so an event a node leaves out does
  not go unnoticed if it moves a balance (events that cancel each other out would): a mismatch discards the new read. If no node gives the balances, the page says the events
  were not checked.
- **Pool share.** The USDT and USDC balances of the forwarder contracts (`bsc-rpc.publicnode.com`, or
  `bsc-dataseed.bnbchain.org`).

**What a node sees:** the visitor's IP address, the site asking (the browser's `Origin` header), the time, the contract
addresses and the block ranges. The ranges depend on the snapshot and the chain head, not on the visitor. **What it
never gets:** an amount, a destination choice, a Pay Address or anything else typed into the page. It can tell that
someone opened BlendIn, which is itself a hint about that IP address. The demo withdraw screen makes no requests.

The answer card shows the verdict, one reason, the number of accounts that deposited a matching amount (one figure per
account; above 40 one figure stands for several, and the card says how many) and how far the data goes. The full
reasons, the other amounts, the live-read line, the last day and week and the pool share are behind a "Why" disclosure.

To put the warning on your own withdrawal screen (`demo/integrate.html` is this, working):

```html
<div id="blendin"></div>
<script src="data.js"></script>
<script src="core.js"></script>
<script src="widget.js"></script>
<script src="live.js"></script>
<script>
  BlendInWidget.mount(document.getElementById("blendin"), { token: "USDT", withdraw: 137.42, destination: "new" });
</script>
```

`mount` shows the result from the snapshot at once, then redraws it with newer events, how far they go and the
crowd of the last day and week. It resolves to the final review (`{ level, flags, depositors, ... }`), or `null` if the box has since
been given another plan. A `Content-Security-Policy` on your page needs the three nodes in `RPCS` (`live.js`) in `connect-src`. Copy the files
into your own app: do not load scripts from someone else's site into a wallet. Leave out `live.js` for no network
requests at all, or call `BlendInWidget.show` as `demo/withdraw.js` does. To have `show` say how far a live read went, pass
what `LiveRead.read` returned as its last argument, or `"reading"` while it runs.

**Refresh `data.js` daily**, for example with a scheduled job that copies it from this repository and runs
`scripts/verify.py` before you publish it. A copy older than about a day and a half is too far behind for the browser
to catch up from; the box then counts the old data alone and says how many days old it is.

`destination` is `"same"`, `"linked"` or `"new"` and is required. The page never asks for a public chain address.

## Payment links

AnomaPay's app has request links of the form `https://anomapay.app/personal/pay/<data>`, where `<data>` is base58 of the
135-byte Pay Address followed by `network:symbol|amount`. `paylink.js` reads and writes them in the browser. The format
is not documented; it was read from AnomaPay's public front end on 24 December 2026 and can change. In 300 random cases
`paylink.js` and AnomaPay's own encoder and decoder agreed every time, and `test/paylink.test.js` keeps one link made by
AnomaPay's encoder. AnomaPay is not available in every region, including the one this was built from, so these links have
not been opened in the live app or used for a payment. A link shows its address, token and amount to anyone who has it.

## What the snapshot shows

From the forwarder's first block on 19 November 2026 to 24 December 2026 (35.1 days, blocks 134566344 to 141300094):
139 events (38 deposits, 101 withdrawals, 74 accounts). The page computes its own numbers from `data.js`, so after a
refresh they are newer than the ones written here.

- **14 of the 101 withdrawals went back to an address that had deposited earlier**, involving 5 accounts.
- By amount (within 1%, or 0.03 for USDT and USDC), 7 withdrawals match earlier deposits from exactly one account, 6 from
  several accounts, 88 from none.
- Left out: 40 swap events (the other side is AnomaPay's `GenericCallForwarder`, `0xd6809e7f...2bcc`; all 20 such
  transactions unwrap one token and wrap another), 12 forwarder migration events and 25 very small test amounts.
- Checking every USDT amount from 0.1 to 1000 in steps of 0.1 (new address, no deposit given): 2 "blends in better",
  9990 "be careful", 8 "would stand out". Very few amounts have company yet, and the check says so.

The sample is small and a few active accounts can dominate it.

### Withdrawals arrive a little short

- **Until 5 December one gap keeps showing up.** In this window 33 of the 100 USDT and USDC withdrawals are exactly 0.02 below a whole number
  (0.98 alone 14 times, by 13 accounts), 7 are exactly 0.01 below, 16 are whole and the other 44 are none of these. The last
  one at 0.02 in it is from 5 December (later refreshes have more; the page shows the newest date).
- **Later it varies.** On 22 December one address put in 1 USDT and received 0.9718 sixteen minutes later. The day before,
  another put in 2 and received 1.9856 after three minutes. Those are short by 0.0282 and 0.0144.

AnomaPay's SDK describes a base fee plus a percentage, so we read the gaps as fees. That is an inference: a fee is paid
inside the pool and does not show on chain.

It matters because an observer can allow for the gap. BlendIn used to allow only 1%. For the 0.9718 above it said that the
amount "points to nobody", although five accounts, that one included, had deposited 1. For 0.5 in and 0.48 out it said
the same, although only two accounts had deposited 0.5. It now counts deposits up to 0.03 larger for these two tokens,
and still warns when a single account deposited just the amount you ask about and there is little other company.

Asked about each of the 100 withdrawals again (new address, against the 24 December snapshot), 25 verdicts change. 19 go
from "be careful" to "blends in better": an amount such as 0.98 has the same five depositors as 1. 6 go to "would stand
out". `node scripts/stats.js 141300094` prints the counts for that snapshot's events (not this comparison with the earlier
1% rule).

## Reproduce

    node scripts/stats.js                 # counts for the current data.js, which changes after each refresh
    node scripts/stats.js 141300094       # counts for the 24 December events quoted above; its window ends at the last one
    node --test                           # Node 20 or later, and Python 3 for test/fetch.test.js and test/verify.test.js
    python3 scripts/fetch.py 1500         # rebuild data.js; resumable, run again until it finishes
    python3 scripts/verify.py             # after fetch.py: look every row up again, then reconcile balances

`verify.py` also re-reads the balances the browser starts its check from (`held` in `data.js`). `fetch.py` uses free public nodes and the Python standard library; a first full run takes over an hour and they
rate-limit. On the 24 December snapshot `verify.py` looked up all 139 rows again with 0 mismatches, and for each of the 14 tokens in the
logs, deposits minus withdrawals plus migrated balances equalled the forwarder's on-chain balance. That second check
needs the `state.json` written by `fetch.py`. Tokens sent straight to the forwarder make no event, so where the two
differ, `verify.py` reads that token's Transfer logs and receipts: they must account for the whole difference, or the
run fails (for tokens other than USDT, USDC and WBNB whose balance does not follow its own transfers, the balance
check is dropped instead).

Rebuild the SDK bundle: `cd demo && npm ci && npm run build`. `demo/sdk.bundle.js` contains
`@anomaorg/anoma-app-sdk` ([Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)) and its dependencies, each under
its own licence.

[The demo video](pitch.mp4) (83 seconds, captions, no sound) was recorded from the published site on 24 December 2026.
To record it again (Node 22 or later, Chrome and ffmpeg): `node scripts/video.mjs pitch.mp4`.

## Keeping the snapshot fresh

`.github/workflows/refresh.yml` is scheduled every six hours; GitHub often starts it late or skips a slot (two or three runs a day from 25 December 2026 to 1 January 2027). A run aims to keep the gap the browser has to read small: fetch the new blocks, `verify.py`, the tests, then commit `data.js` and
request a Pages build. A failed check leaves the old snapshot in place, and the page shows a warning once the snapshot
is two or more days old.

## Privacy of the tool itself

Account addresses are replaced with sequential numbers before the snapshot is written, and are never displayed. The
snapshot also keeps eight hex digits of a SHA-256 of each address, so that a newer event from the same account is not
counted as a new one. That is not secrecy: the chain is public and anyone can redo the matching.
The tool offers no search by address or transaction and never asks for one.
Opening the hosted page contacts its web host and, by default, public RPC nodes (see [Use](#use)).

## Limits

Address, amount and timing heuristics only. The browser trusts public nodes: the balance check
catches a left-out event that changes a balance, but not nodes that agree on a false story, nor who deposited. The heuristics do not break AnomaPay's cryptography and cannot prove that two events
belong together, and a good result is not a guarantee. BNB Chain only. The forwarder takes any token, so only the real USDT, USDC and WBNB contracts are counted under
those names; a token borrowing one of them, or an earlier token's name, is listed with its address. A contract that does
not answer as a token (no symbol, decimals or balance) is left out. A token sent straight to the forwarder after the
last refresh makes the live read fail its balance check until the next refresh. Without a successful live read the check is only
as new as the last successful refresh. The pool share line is a size comparison, not a privacy measure. Sums of
several deposits or withdrawals are not analysed. Whether your receiving address is linked to your depositing one is
your own answer; BlendIn does not check it. Independent project, not affiliated with AnomaPay or Anoma. Built with AI
assistance.

## Sources

- https://docs.anoma.net/anoma-pay-privacy-guarantees
- https://docs.anoma.net/anoma-pay-trust-model
- https://github.com/anoma/anomapay-erc20-forwarder (forwarder addresses in `crates/bindings/deployments.json`)
- https://github.com/anoma/anoma-app-sdk
