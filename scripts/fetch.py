#!/usr/bin/env python3
"""Collect AnomaPay forwarder Wrapped/Unwrapped events on BNB Chain from free public RPCs.

Usage: python3 scripts/fetch.py SECONDS   (resumable; keeps state.json, writes data.js)
Addresses are replaced by sequential ids before anything is written to data.js.
"""
import collections, hashlib, json, os, sys, threading, time, urllib.request

# (url, blocks per request, parallel requests). Keyless public nodes; the first keeps full history.
RPCS = [("https://bsc.api.pocket.network", 5000, 32), ("https://56.rpc.thirdweb.com", 1000, 1)]
CURRENT = "0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607"
LEGACY = "0xDe6A308ed57AF26BFf059e6C550BD4908aC1840e"
FORWARDERS = [CURRENT, LEGACY]
# Deposits and withdrawals whose counterparty is one of these are contract plumbing, not a person.
SWAP = "0xd6809e7fee86a353986ddda268d081559b722bcc"  # AnomaPay swap forwarder
START_BLOCK = 134566344  # first block with code at CURRENT
START_TS = 1795119680  # its timestamp, 2026-11-19 20:21:20 UTC
# The real tokens behind the common names. The forwarder takes any token address, and anyone can name a token "USDT".
REAL = {"0x55d398326f99059ff775485246999027b3197955": "USDT", "0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d": "USDC",
        "0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c": "WBNB"}
WRAPPED = "0xa2012c47"
UNWRAPPED = "0x913c7ddd"


def call(url, method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(url, body, {"content-type": "application/json", "user-agent": "Mozilla/5.0 blendin"})
    with urllib.request.urlopen(req, timeout=30) as r:
        j = json.load(r)
    if "result" not in j:
        raise ValueError(str(j.get("error")))
    return j["result"]


def retry(method, params):
    """A single lookup, tried on each node in turn with growing pauses."""
    for i in range(10):
        try:
            result = call(RPCS[i % len(RPCS)][0], method, params)
            if result is not None:  # nodes without old history answer null
                return result
        except Exception:
            pass
        time.sleep(1 + i)
    raise RuntimeError("RPC failed: " + method)


def gaps(head, done, size):
    """Block ranges in [START_BLOCK, head] not fetched yet, cut into chunks of at most `size`."""
    out, at = [], START_BLOCK
    for a, b in sorted(done) + [(head + 1, head + 1)]:
        while at < min(a, head + 1):
            end = min(at + size - 1, a - 1, head)
            out.append((at, end))
            at = end + 1
        at = max(at, b + 1)
    return out


def collect(budget, st, query=None):
    """Read the logs `query` asks for (default: the forwarders') over the blocks st["done"] does not cover yet."""
    query = query or {"address": FORWARDERS}
    done, lock, start = [tuple(x) for x in st["done"]], threading.Lock(), time.time()
    todo = collections.deque((a, b, 0) for a, b in gaps(st["head"], done, max(size for _, size, _ in RPCS)))

    def worker(url, size):
        pause = 0.05
        while time.time() - start < budget:
            with lock:
                if not todo:
                    return
                a, b, fails = todo.popleft()
                if b - a + 1 > size:
                    todo.appendleft((a + size, b, fails))
                    b = a + size - 1
            try:
                logs = call(url, "eth_getLogs", [{"fromBlock": hex(a), "toBlock": hex(b), **query}])
                if not isinstance(logs, list):  # a node without old history answers null: the range is not read
                    raise ValueError("no log list")
                with lock:
                    done.append((a, b))
                    st["logs"] += logs
                pause = max(0.05, pause * 0.8)
            except Exception:  # rate limits, range limits and flaky nodes: requeue, later in halves, and back off
                with lock:
                    if fails >= 4 and b - a + 1 > 500:
                        mid = (a + b) // 2
                        todo.extend([(a, mid, 0), (mid + 1, b, 0)])
                    else:
                        todo.append((a, b, fails + 1))
                pause = min(pause * 2 + 0.2, 5)
            time.sleep(pause)

    threads = [threading.Thread(target=worker, args=(u, s)) for u, s, n in RPCS for _ in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    merged = []
    for a, b in sorted(done):
        if merged and a <= merged[-1][1] + 1:
            merged[-1][1] = max(merged[-1][1], b)
        else:
            merged.append([a, b])
    st["done"] = merged
    return sum(b - a + 1 for a, b in gaps(st["head"], merged, 10 ** 9))


class NotAToken(Exception):
    """The contract itself cannot answer: asking again will not help."""


def ask(to, data, block="latest"):
    """eth_call on a token, as patient as retry(): the public nodes often refuse for a while after many requests.
    NotAToken needs four answers that the call reverted or returned nothing."""
    refused = 0
    for i in range(10):
        try:
            result = call(RPCS[i % len(RPCS)][0], "eth_call", [{"to": to, "data": data}, block])
            if result == "0x":
                refused += 1
            elif result is not None:
                return result
        except Exception as e:
            refused += "execution reverted" in str(e) or "invalid opcode" in str(e)
        if refused >= 4:
            raise NotAToken(to)
        time.sleep(1 + i)
    raise RuntimeError("RPC failed: eth_call on " + to)


def token_info(addr):
    raw, dec = ask(addr, "0x95d89b41"), int(ask(addr, "0x313ce567"), 16)
    if dec > 255:  # not a uint8; 10 ** dec would never finish
        raise NotAToken(addr)
    data = bytes.fromhex(raw[2:])
    n = int.from_bytes(data[32:64], "big")
    return data[64:64 + n].decode("utf-8", "replace")[:12], dec


def parse(log):
    """One forwarder log as (forwarder, kind, token, account, raw amount)."""
    return (log["address"].lower(), log["topics"][0][:10], "0x" + log["topics"][1][-40:],
            "0x" + log["topics"][2][-40:], int(log["data"], 16))


def excluded(forwarder, kind, account):
    """Why an event is not a person depositing or withdrawing, or None."""
    if account == SWAP:
        return "swap"
    if account in [f.lower() for f in FORWARDERS]:
        return "migration"
    return None


def tag(address):
    """What live.js matches a live event's account by: eight hex digits of SHA-256 of the lowercase address."""
    return hashlib.sha256(address.lower().encode()).hexdigest()[:8]


def label(address, symbol, taken):
    """The name a token is counted under. Events are matched by this name, so no two tokens may share one:
    a token borrowing USDT, USDC or an earlier token's name gets its address added."""
    if address in REAL:
        return REAL[address]
    plain = "".join(c for c in symbol if " " <= c <= "~").strip()
    used = {t.upper() for t in [*taken, *REAL.values()]}
    if plain == symbol and plain and plain.upper() not in used:
        return symbol
    return "%s (%s..%s)" % (plain or "token", address[:6], address[-4:])


def block_time(number):
    return int(retry("eth_getBlockByNumber", [hex(number), False])["timestamp"], 16)


def held(tokens, block):
    """Raw amount of each token the two forwarders hold together at `block`, as strings (too big for JSON numbers)."""
    return {token: str(sum(int(ask(token, "0x70a08231" + f[2:].lower().rjust(64, "0"), hex(block)), 16)
                           for f in FORWARDERS)) for token in tokens}


def build(st):
    ids, tokens, balances, events, seen = {}, {}, {}, [], set()
    dropped = collections.Counter(swap=0, migration=0, dust=0, unreadable=0)
    for log in sorted(st["logs"], key=lambda x: (int(x["blockNumber"], 16), int(x["logIndex"], 16))):
        key = (log["transactionHash"], log["logIndex"])
        if key in seen or log["topics"][0][:10] not in (WRAPPED, UNWRAPPED):
            continue
        seen.add(key)
        forwarder, kind, token, account, raw = parse(log)
        why = excluded(forwarder, kind, account)
        if why:
            dropped[why] += 1
            continue
        if token not in tokens:
            # Anyone can deposit a contract that reverts here; it must not stop the snapshot for everyone else.
            try:
                name, dec = token_info(token)
                balances.update(held([token], st["head"]))
                tokens[token] = (label(token, name, [t[0] for t in tokens.values() if t]), dec)
            except NotAToken:
                if token in REAL:
                    raise
                tokens[token] = None
        if tokens[token] is None:
            dropped["unreadable"] += 1
            continue
        symbol, dec = tokens[token]
        amount = raw / 10 ** dec
        if amount < (0.01 if symbol in ("USDT", "USDC") else 0.00001):
            dropped["dust"] += 1
            continue
        events.append([int(log["blockTimestamp"], 16), 0 if kind == WRAPPED else 1, symbol, amount,
                       ids.setdefault(account, len(ids)), int(log["blockNumber"], 16)])
    return {"chain": "BNB Smart Chain", "forwarders": FORWARDERS, "fromBlock": START_BLOCK, "toBlock": st["head"],
            "fromTs": START_TS, "toTs": block_time(st["head"]), "dropped": dict(dropped), "tokens": {a: list(v) for a, v in tokens.items() if v},
            "held": balances,
            "accounts": [tag(a) for a in ids], "events": events}


def main():
    st = {"head": 0, "done": [], "logs": []}
    if os.path.exists("state.json"):
        with open("state.json") as f:
            st = json.load(f)
    # Move the head forward only once the previous range is complete, so short runs can finish it.
    if not gaps(st["head"], [tuple(x) for x in st["done"]], 10 ** 9):
        st["head"] = int(retry("eth_blockNumber", []), 16) - 20
    left = collect(float(sys.argv[1]), st)
    with open("state.json", "w") as f:
        json.dump(st, f)
    if left:
        print("incomplete: %d blocks left, run again (data.js not written)" % left)
        sys.exit(1)
    data = build(st)
    with open("data.js", "w") as f:
        f.write("window.BLENDIN_DATA=" + json.dumps(data, separators=(",", ":")) + ";\n")
    print("window days", round((data["toTs"] - data["fromTs"]) / 86400, 2), "events", len(data["events"]),
          "dropped", data["dropped"])


if __name__ == "__main__":
    main()
