# BlendIn

**Will your AnomaPay withdrawal stand out?** A small, wallet-free check to run before the public step of a private payment.

AnomaPay hides transfers inside its shielded pool, but deposits (shield) and withdrawals (unshield) are ordinary public
token movements. Sending money back to the address that deposited it, or taking an odd amount out soon after putting it
in, can give away what the pool was meant to hide. Before you withdraw, BlendIn:

- asks where the money is going, and says so when no amount can help (same address, or one linked to it),
- counts the distinct accounts that had deposited a matching amount,
- flags unusual amounts, amount round trips and short waits,
- offers other amounts or splits, each passed through the same check before it is shown,
- hands you over to AnomaPay, where the withdrawal actually happens.

## What is real and what is a demo

| Part | Status |
| --- | --- |
| Events in `data.js` | Real: AnomaPay ERC20 forwarder logs on BNB Smart Chain, checkable with `scripts/verify.py` |
| The check, the suggestions, the page | Real, runs entirely in your browser |
| "Open AnomaPay" button | A plain link to https://anomapay.app/ (it can copy an amount; nothing is pre-filled there) |
| `demo/withdraw.html` | **Demo**: a made-up wallet screen. No wallet, no AnomaPay backend, no transaction |
| Pay Address on the demo screen | Generated and format-checked by `@anomaorg/anoma-app-sdk` 2.0.1 from random bytes. That is the only use of the SDK |
| Deposits, withdrawals, settlement through AnomaPay | **Not done**. BlendIn never moves funds |

## Use

Open `index.html`. It is static and asks for no wallet. The pages make no network requests of their own.

To put the warning on your own withdrawal screen, include three files and call one function
(`demo/withdraw.js` is a complete example):

```html
<script src="data.js"></script><script src="core.js"></script><script src="widget.js"></script>
<script>
  BlendInWidget.show(document.getElementById("result"), BLENDIN_DATA.events,
    { token: "USDT", withdraw: 137.42, destination: "new" }, BLENDIN_DATA.toTs);
</script>
```

`destination` is `"same"`, `"linked"` or `"new"` and is required. The page never asks for an address.

## What the snapshot shows

From the forwarder's first block on 19 November 2026 to 23 December 2026 (34.0 days, blocks 134566344 to 141096504):
137 events (37 deposits, 100 withdrawals, 73 accounts).

- **14 of the 100 withdrawals went back to an address that had deposited earlier**, involving 5 accounts.
- 6 withdrawals match exactly one earlier deposit by amount (within 1%), 4 match several, 90 match none.
- Left out: 40 swap events (the other side is AnomaPay's `GenericCallForwarder`, `0xd6809e7f...2bcc`; all 20 such
  transactions unwrap one token and wrap another), 12 forwarder migration events and 24 very small test amounts.
- Checking every USDT amount from 0.1 to 1000 in steps of 0.1 (new address, no deposit given): 2 "blends in better",
  9991 "be careful", 7 "would stand out". Very few amounts have company yet, and the check says so.

The sample is small and a few active accounts can dominate it.

## Reproduce

    node scripts/stats.js                 # the event counts and check results above, from data.js
    node --test test/core.test.js         # Node 20 or later
    python3 scripts/fetch.py 1500         # rebuild data.js; resumable, run again until it finishes
    python3 scripts/verify.py             # after fetch.py: look every row up again, then reconcile balances

`fetch.py` uses free public nodes and the Python standard library; a first full run takes over an hour and they
rate-limit. On the published snapshot `verify.py` found 0 mismatches in 137 rows, and for each of the 14 tokens in the
logs, deposits minus withdrawals plus migrated balances equalled the forwarder's on-chain balance. That second check
needs the `state.json` written by `fetch.py`.

Rebuild the SDK bundle: `cd demo && npm ci && npm run build`. `demo/sdk.bundle.js` contains
`@anomaorg/anoma-app-sdk` ([Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)) and its dependencies, each under
its own licence.
 Record the video (macOS, Chrome):
`node scripts/video.mjs pitch.mp4`.

## Privacy of the tool itself

Account addresses are replaced with sequential numbers before the snapshot is written, and are never displayed.
The tool offers no search by address or transaction and never asks for one.

## Limits

Address, amount and timing heuristics only. They do not break AnomaPay's cryptography and cannot prove that two events
belong together, and a good result is not a guarantee. BNB Chain only. A snapshot, not a live feed: it does not refresh
itself. Sums of several deposits or withdrawals are not analysed. Whether your receiving address is linked to your
depositing one is your own answer; BlendIn does not check it. Independent project, not affiliated with AnomaPay or
Anoma. Built with AI assistance.

## Sources

- https://docs.anoma.net/anoma-pay-privacy-guarantees
- https://docs.anoma.net/anoma-pay-trust-model
- https://github.com/anoma/anomapay-erc20-forwarder (forwarder addresses in `crates/bindings/deployments.json`)
- https://github.com/anoma/anoma-app-sdk
