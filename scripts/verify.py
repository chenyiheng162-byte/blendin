#!/usr/bin/env python3
"""Check data.js against the chain. Usage: python3 scripts/verify.py [SAMPLE]  (default: every row)

1. Each sampled row is looked up again by its block and must match the forwarder's log there.
2. Completeness (needs state.json from fetch.py): for every token, deposits minus withdrawals plus
   migrated balances over all logs must equal what the forwarder held at the snapshot's last block.
   Anyone can also send a token straight to the forwarder, which makes no event: where the two differ, the
   token's Transfer logs and receipts must account for the whole difference. A token other than USDT, USDC
   and WBNB whose balance does not follow its own transfers is taken out of `held` instead of failing the run.
"""
import json, random, sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch

retry = fetch.retry
TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"


def unexplained(st, token, explained):
    """(amount, False): what Transfer logs say the current forwarder gained of `token` outside its events.
    (None, True) if a transaction turns out to hold a forwarder event that fetch.py did not collect."""
    me = "0x" + fetch.CURRENT[2:].lower().rjust(64, "0")
    moved = {}
    for side, sign, topics in (("out", -1, [TRANSFER, me]), ("in", 1, [TRANSFER, None, me])):
        scan = st.setdefault("transfers", {}).setdefault(token + " " + side, {"done": [], "logs": []})
        scan["head"] = st["head"]
        while fetch.collect(1500, scan, {"address": token, "topics": topics}):
            time.sleep(30)
        for log in {(x["transactionHash"], x["logIndex"]): x for x in scan["logs"]}.values():
            tx = log["transactionHash"]
            moved[tx] = moved.get(tx, 0) + sign * int(log["data"][2:] or "0", 16)
    collected = {(x["transactionHash"], x["logIndex"]) for x in st["logs"]}
    forwarders, total = [f.lower() for f in fetch.FORWARDERS], 0
    for tx, amount in moved.items():
        extra = amount - explained.get((token, tx), 0)
        if not extra:
            continue
        for log in retry("eth_getTransactionReceipt", [tx])["logs"]:
            if (log["address"].lower() in forwarders and log["topics"][0][:10] in (fetch.WRAPPED, fetch.UNWRAPPED)
                    and fetch.parse(log)[2] == token and (tx, log["logIndex"]) not in collected):
                return None, True
        total += extra
    return total, False


def main():
    with open("data.js") as f:
        data = json.loads(f.read().split("=", 1)[1].rstrip().rstrip(";"))
    rows = data["events"]
    if len(sys.argv) > 1:
        rows = random.sample(rows, min(int(sys.argv[1]), len(rows)))
    meta, bad = {}, 0
    for ts, direction, symbol, amount, account_id, block in rows:
        found = False
        for log in retry("eth_getLogs", [{"fromBlock": hex(block), "toBlock": hex(block), "address": fetch.FORWARDERS}]):
            _, kind, token, account, raw = fetch.parse(log)
            if token not in meta:
                try:
                    meta[token] = fetch.token_info(token)
                except fetch.NotAToken:
                    meta[token] = None
            if meta[token] is None:
                continue
            raw_name, dec = meta[token]
            # data.tokens is in order of first appearance, so the names taken before this one are known.
            before = list(data["tokens"])
            before = before[:before.index(token)] if token in before else before
            name = fetch.label(token, raw_name, [data["tokens"][t][0] for t in before])
            found |= (name == symbol and raw / 10 ** dec == amount and kind == (fetch.UNWRAPPED if direction else fetch.WRAPPED)
                      and data["accounts"][account_id] == fetch.tag(account) and data["tokens"].get(token) == [name, dec]
                      and int(log["blockTimestamp"], 16) == ts and not fetch.excluded(log["address"].lower(), kind, account))
        bad += not found
        if not found:
            print("MISMATCH", block, symbol, amount)
    print("rows checked %d, mismatches %d" % (len(rows), bad))
    # The browser compares newer events with these balances, so they have to be right.
    # data.unchecked: tokens an earlier run took out of `held` (see above); never USDT, USDC or WBNB.
    skipped = set(data.get("unchecked", [])) - set(fetch.REAL)
    same = fetch.held([t for t in data["tokens"] if t not in skipped], data["toBlock"]) == data["held"]
    print("held balances at the last block", "OK" if same else "DIFFERENT")
    bad += not same

    if not os.path.exists("state.json"):
        print("no state.json: completeness not checked")
        sys.exit(1 if bad else 0)
    with open("state.json") as f:
        st = json.load(f)
    assert st["head"] == data["toBlock"], "state.json and data.js are from different runs"
    net, explained, current = {}, {}, fetch.CURRENT.lower()
    for log in {(x["transactionHash"], x["logIndex"]): x for x in st["logs"]}.values():
        if log["topics"][0][:10] not in (fetch.WRAPPED, fetch.UNWRAPPED):
            continue  # proxy administration events
        forwarder, kind, token, account, raw = fetch.parse(log)
        if forwarder == current:
            delta = raw if kind == fetch.WRAPPED else -raw
        elif kind == fetch.UNWRAPPED and account == current:
            delta = raw
        else:
            continue
        net[token] = net.get(token, 0) + delta
        explained[token, log["transactionHash"]] = explained.get((token, log["transactionHash"]), 0) + delta
    unchecked = []
    for token, expected in net.items():
        try:
            held = int(fetch.ask(token, "0x70a08231" + current[2:].rjust(64, "0"), hex(st["head"])), 16)
        except fetch.NotAToken:
            if token in data["tokens"]:
                raise
            print("balance %s: the contract does not answer, not counted" % token)
            continue
        try:
            name, dec = meta.get(token) or fetch.token_info(token)
        except fetch.NotAToken:
            name, dec = token, 0
        verdict = "OK"
        if held != expected:
            extra, missed = unexplained(st, token, explained)
            if not missed and extra != held - expected and token not in fetch.REAL and token not in st.get("reread", []):
                # A node can leave logs out of an answer without an error. Before a token is taken out of
                # `held`, read all its transfers once more (once only: it is a long read).
                for side in ("out", "in"):
                    del st["transfers"][token + " " + side]
                st.setdefault("reread", []).append(token)
                extra, missed = unexplained(st, token, explained)
            if extra == held - expected:
                verdict = "OK (%s sent without an event)" % (extra / 10 ** dec)
            elif missed or token in fetch.REAL:
                verdict = "DIFFERENT"
                bad += 1
            else:
                verdict = "DIFFERENT from its own transfers too, left unchecked"
                unchecked.append(token)
        print("balance %s: events say %s, chain says %s %s" % (name, expected / 10 ** dec, held / 10 ** dec, verdict))
    if not bad:
        with open("state.json", "w") as f:
            json.dump(st, f)  # keeps the transfers read, so the next run reads only the new blocks
        if any(token in data["held"] for token in unchecked):
            for token in unchecked:
                data["held"].pop(token, None)
            data["unchecked"] = unchecked
            with open("data.js", "w") as f:
                f.write("window.BLENDIN_DATA=" + json.dumps(data, separators=(",", ":")) + ";\n")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
