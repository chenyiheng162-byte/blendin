#!/usr/bin/env python3
"""Collect AnomaPay forwarder Wrapped/Unwrapped events on BNB Chain from free public RPCs.

Usage: python3 scripts/fetch.py SECONDS   (resumable; keeps state.json, writes data.js)
Addresses are replaced by sequential ids before anything is written to data.js.
"""
import collections, json, os, sys, threading, time, urllib.request

RPCS = [("https://bsc.api.pocket.network", 500, 3), ("https://56.rpc.thirdweb.com", 1000, 1)]
FORWARDERS = ["0x4902fDf89CaA9F5957892367FE6ef2fa65Daa607", "0xDe6A308ed57AF26BFf059e6C550BD4908aC1840e"]
WRAPPED = "0xa2012c47"
UNWRAPPED = "0x913c7ddd"
MAX_BLOCKS = 6_000_000


def call(url, method, params):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(url, body, {"content-type": "application/json", "user-agent": "Mozilla/5.0 blendin"})
    with urllib.request.urlopen(req, timeout=30) as r:
        j = json.load(r)
    if "result" not in j:
        raise ValueError(str(j.get("error")))
    return j["result"]


def covered_low(head, done):
    low = head + 1
    for a, b in sorted(done, reverse=True):
        if b < low - 1:
            break
        low = min(low, a)
    return low


def collect(budget, st):
    head, done, lock, todo = st["head"], [tuple(x) for x in st["done"]], threading.Lock(), collections.deque()
    cursor, start = [covered_low(head, done) - 1], time.time()

    def worker(url, size):
        pause = 0.2
        while time.time() - start < budget and head - cursor[0] < MAX_BLOCKS:
            with lock:
                if todo:
                    a, b = todo.popleft()
                else:
                    b = cursor[0]
                    a = b - size + 1
                    cursor[0] = a - 1
                if b - a + 1 > size:
                    todo.appendleft((a, b - size))
                    a = b - size + 1
            try:
                logs = call(url, "eth_getLogs", [{"fromBlock": hex(a), "toBlock": hex(b), "address": FORWARDERS}])
                with lock:
                    done.append((a, b))
                    st["logs"] += logs
                pause = max(0.1, pause * 0.8)
            except Exception:  # rate limits and flaky nodes: requeue and back off
                with lock:
                    todo.appendleft((a, b))
                pause = min(pause * 2 + 0.3, 10)
            time.sleep(pause)

    threads = [threading.Thread(target=worker, args=(u, s)) for u, s, n in RPCS for _ in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    st["done"] = done
    return covered_low(head, done)


def token_info(addr):
    for url, _, _ in RPCS * 3:
        try:
            raw = call(url, "eth_call", [{"to": addr, "data": "0x95d89b41"}, "latest"])
            dec = int(call(url, "eth_call", [{"to": addr, "data": "0x313ce567"}, "latest"]), 16)
            data = bytes.fromhex(raw[2:])
            n = int.from_bytes(data[32:64], "big")
            return data[64:64 + n].decode("ascii", "replace")[:12], dec
        except Exception:
            time.sleep(1)
    raise RuntimeError("token metadata unavailable: " + addr)


def build(st, low):
    head_ts = None
    for url, _, _ in RPCS * 3:
        try:
            head_ts = int(call(url, "eth_getBlockByNumber", [hex(st["head"]), False])["timestamp"], 16)
            low_block = call(url, "eth_getBlockByNumber", [hex(low), False])
            break
        except Exception:
            time.sleep(1)
    low_ts = int(low_block["timestamp"], 16)
    ids, tokens, events, seen = {}, {}, [], set()
    for log in sorted(st["logs"], key=lambda x: (int(x["blockNumber"], 16), int(x["logIndex"], 16))):
        key = (log["transactionHash"], log["logIndex"])
        kind = log["topics"][0][:10]
        if key in seen or kind not in (WRAPPED, UNWRAPPED) or int(log["blockNumber"], 16) < low:
            continue
        seen.add(key)
        token = "0x" + log["topics"][1][-40:]
        if token not in tokens:
            tokens[token] = token_info(token)
        symbol, dec = tokens[token]
        amount = int(log["data"], 16) / 10 ** dec
        account = ids.setdefault(log["topics"][2][-40:], len(ids))
        events.append([int(log["blockTimestamp"], 16), 0 if kind == WRAPPED else 1, symbol, amount, account])
    dust = lambda e: e[3] < (0.01 if e[2] in ("USDT", "USDC") else 0.00001)
    kept = [e for e in events if not dust(e)]
    return {"chain": "BNB Smart Chain", "forwarders": FORWARDERS, "fromBlock": low, "toBlock": st["head"],
            "fromTs": low_ts, "toTs": head_ts, "dustDropped": len(events) - len(kept), "events": kept}


def main():
    if os.path.exists("state.json"):
        with open("state.json") as f:
            st = json.load(f)
    else:
        st = {"head": int(call(RPCS[0][0], "eth_blockNumber", []), 16) - 20, "done": [], "logs": []}
    low = collect(float(sys.argv[1]), st)
    with open("state.json", "w") as f:
        json.dump(st, f)
    data = build(st, low)
    with open("data.js", "w") as f:
        f.write("window.BLENDIN_DATA=" + json.dumps(data, separators=(",", ":")) + ";\n")
    print("window days", round((data["toTs"] - data["fromTs"]) / 86400, 2), "events", len(data["events"]), "low", low)


if __name__ == "__main__":
    main()
