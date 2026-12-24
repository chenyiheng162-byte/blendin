// Source of sdk.bundle.js: the two things the demo screen needs from AnomaPay's official SDK.
import { createUserKeyringFromIkm, getPayAddressFromKeyring, isValidPayAddress } from "@anomaorg/anoma-app-sdk";

// A throwaway Pay Address from random bytes. The keys are dropped at once: nobody can use what is sent to it.
window.AnomaDemo = {
  payAddress: () => getPayAddressFromKeyring(createUserKeyringFromIkm(crypto.getRandomValues(new Uint8Array(32)), "blendin-demo")),
  isValidPayAddress,
};
