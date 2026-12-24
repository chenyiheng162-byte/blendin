# BlendIn

**Will your AnomaPay withdrawal stand out?** A small, wallet-free check to run before the public step of a private payment.

AnomaPay hides transfers inside its shielded pool, but deposits (shield) and withdrawals (unshield) are ordinary public
token movements. Sending money back to the address that deposited it, or taking an odd amount out soon after putting it
in, can give away what the pool was meant to hide. Before you withdraw, BlendIn:

- asks where the money is going, and says so when no amount can help (same address, or one linked to it),
- counts the distinct accounts that had deposited a matching amount,
- flags unusual amounts, amount round trips and short waits,
- offers other amounts or splits, each passed through the same check before it is shown,
- hands you over to AnomaPay, where the withdrawal actually happens,
- and, if the money is a payment to someone, tells you not to withdraw at all. It checks the Pay Address or payment link
  they sent you, says what a link asks for before you open it, and makes an AnomaPay payment link from an address and
  an amount, so the payment stays inside the shielded pool. Lookalike hosts and claim links (which work like cash) are
  called out.

## What is real and what is a demo

| Part | Status |
| --- | --- |
| Events in `data.js` | Real: AnomaPay ERC20 forwarder logs on BNB Smart Chain, checkable with `scripts/verify.py` |
| The check, the suggestions, the page | Real, runs in your browser |
| Pool share line | Real: `balanceOf` of the forwarder contracts, read from a public RPC node when the page loads and shown with the time; hidden if unavailable |
| "Open AnomaPay" button | A plain link to https://anomapay.app/enter (it can copy an amount; the withdrawal is not pre-filled) |
| `demo/withdraw.html` | **Demo**: a made-up wallet screen. No wallet, no AnomaPay backend, no transaction |
| Pay Address check on the main page | Real: `isValidPayAddress` from `@anomaorg/anoma-app-sdk` 2.0.1 (format and checksum only, not ownership) |
| Payment links (main page) | Real format, **not tried with a real payment**: see [below](#payment-links) |
| Sample Pay Addresses (main page button, demo screen) | Made by the SDK from random bytes; keys are dropped, so never send to them |
| Deposits, withdrawals, settlement through AnomaPay | **Not done**. BlendIn never moves funds |

## Use

Open `index.html`. It is static and asks for no wallet. A pasted Pay Address is checked in the browser.

The main page makes one kind of network request of its own: when it loads it asks a public BNB Chain RPC node
(`bsc-rpc.publicnode.com`, or `bsc-dataseed.bnbchain.org` if that fails) for the USDT and USDC balances of the two
forwarder contracts, so the result card can say what share of them a USDT or USDC withdrawal is. **The node sees the
visitor's IP address**, as any server you connect to does, and the browser tells it which site the request comes from.
The request holds only token and contract addresses: no amount, Pay Address or anything else typed into the page. If it fails, or you are offline, that line is simply not
shown; the check itself does not use it. A later check retries after a failure. The demo withdraw screen and the
drop-in widget do not do this.

To put the warning on your own withdrawal screen, include three files and call one function
(`demo/withdraw.js` is a complete example):

```html
<script src="data.js"></script><script src="core.js"></script><script src="widget.js"></script>
<script>
  BlendInWidget.show(document.getElementById("result"), BLENDIN_DATA.events,
    { token: "USDT", withdraw: 137.42, destination: "new" }, BLENDIN_DATA.toTs);
</script>
```

`destination` is `"same"`, `"linked"` or `"new"` and is required. The page never asks for a public chain address.

## Payment links

AnomaPay's app has request links of the form `https://anomapay.app/personal/pay/<data>`, where `<data>` is base58 of the
135-byte Pay Address followed by `network:symbol|amount`. `paylink.js` reads and writes them in the browser. The format
is not documented; it was read from AnomaPay's public front end on 24 December 2026 and can change. In 300 random cases
`paylink.js` and AnomaPay's own encoder and decoder agreed every time, and `test/paylink.test.js` keeps one link made by
AnomaPay's encoder. AnomaPay is not available in every region, including the one this was built from, so these links have
not been opened in the live app or used for a payment. A link shows its address, token and amount to anyone who has it.

## What the snapshot shows

From the forwarder's first block on 19 November 2026 to 24 December 2026 (34.5 days, blocks 134566344 to 141191617):
139 events (38 deposits, 101 withdrawals, 74 accounts). The page computes its own numbers from `data.js`, so after a
refresh they are newer than the ones written here.

- **14 of the 101 withdrawals went back to an address that had deposited earlier**, involving 5 accounts.
- 7 withdrawals match exactly one earlier deposit by amount (within 1%), 4 match several, 90 match none.
- Left out: 40 swap events (the other side is AnomaPay's `GenericCallForwarder`, `0xd6809e7f...2bcc`; all 20 such
  transactions unwrap one token and wrap another), 12 forwarder migration events and 24 very small test amounts.
- Checking every USDT amount from 0.1 to 1000 in steps of 0.1 (new address, no deposit given): 2 "blends in better",
  9991 "be careful", 7 "would stand out". Very few amounts have company yet, and the check says so.

The sample is small and a few active accounts can dominate it.

## Reproduce

    node scripts/stats.js                 # the event counts and check results above, from data.js
    node --test                           # Node 20 or later
    python3 scripts/fetch.py 1500         # rebuild data.js; resumable, run again until it finishes
    python3 scripts/verify.py             # after fetch.py: look every row up again, then reconcile balances

`fetch.py` uses free public nodes and the Python standard library; a first full run takes over an hour and they
rate-limit. On the 24 December snapshot `verify.py` looked up all 139 rows again with 0 mismatches, and for each of the 14 tokens in the
logs, deposits minus withdrawals plus migrated balances equalled the forwarder's on-chain balance. That second check
needs the `state.json` written by `fetch.py`.

Rebuild the SDK bundle: `cd demo && npm ci && npm run build`. `demo/sdk.bundle.js` contains
`@anomaorg/anoma-app-sdk` ([Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)) and its dependencies, each under
its own licence. Record the video (macOS, Chrome):
`node scripts/video.mjs raw.mp4`. The published `pitch.mp4` has captions and no sound:
`ffmpeg -i raw.mp4 -c:v copy -an -movflags +faststart pitch.mp4`.

## Keeping the snapshot fresh

`.github/workflows/refresh.yml` runs daily: fetch the new blocks, `verify.py`, the tests, then commit `data.js` and
request a Pages build. A failed check leaves the old snapshot in place, and the page shows a warning once the snapshot
is two or more days old.

## Privacy of the tool itself

Account addresses are replaced with sequential numbers before the snapshot is written, and are never displayed.
The tool offers no search by address or transaction and never asks for one.
Opening the page contacts its web host and, for the pool share line, a public RPC node (see [Use](#use)).

## Limits

Address, amount and timing heuristics only. They do not break AnomaPay's cryptography and cannot prove that two events
belong together, and a good result is not a guarantee. BNB Chain only. The check uses a snapshot, not a live feed: it is
only as new as the last successful refresh. The pool share line is a size comparison, not a privacy measure. Sums of
several deposits or withdrawals are not analysed. Whether your receiving address is linked to your depositing one is
your own answer; BlendIn does not check it. Independent project, not affiliated with AnomaPay or Anoma. Built with AI
assistance.

## Sources

- https://docs.anoma.net/anoma-pay-privacy-guarantees
- https://docs.anoma.net/anoma-pay-trust-model
- https://github.com/anoma/anomapay-erc20-forwarder (forwarder addresses in `crates/bindings/deployments.json`)
- https://github.com/anoma/anoma-app-sdk
