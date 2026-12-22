# BlendIn

**Will your AnomaPay withdrawal stand out?** A small, wallet-free check for the two public steps of a private payment.

AnomaPay hides transfers inside its shielded pool, but deposits (shield) and withdrawals (unshield) are ordinary public
token movements. An odd amount, taken out soon after it was put in, can give away what the pool was meant to hide.
BlendIn reads the public `Wrapped` / `Unwrapped` events of the AnomaPay ERC20 forwarder on BNB Smart Chain and, before
you withdraw, tells you:

- whether your amount works like a serial number (many significant digits),
- how many accounts withdrew a similar amount,
- whether an observer could pair it with your deposit by amount,
- whether enough other deposits have arrived since yours,
- which amounts other people commonly use.

## Use

Open `index.html`. It is static, has no dependencies, makes no network requests and asks for no wallet.

Refresh the data snapshot (free public RPCs, resumable, standard-library Python):

    python3 scripts/fetch.py 600

Tests (Node 20 or later):

    node --test test/core.test.js

## Privacy of the tool itself

Account addresses are replaced with sequential numbers before the snapshot is written, and are never displayed.
The tool offers no search by address or transaction.

## Limits

Amount and timing heuristics only. They do not break AnomaPay's cryptography and cannot prove that two events belong
together. BNB Chain only; a short snapshot window; deposits older than the window are invisible to the check.
Independent project, not affiliated with AnomaPay or Anoma. Built with AI assistance.

## Sources

- https://docs.anoma.net/anoma-pay-privacy-guarantees
- https://docs.anoma.net/anoma-pay-trust-model
- https://github.com/anoma/anomapay-erc20-forwarder (forwarder addresses in `crates/bindings/deployments.json`)
