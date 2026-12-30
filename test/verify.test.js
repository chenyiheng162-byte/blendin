const test = require("node:test");
const assert = require("node:assert");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

// refresh.yml publishes a new data.js only if scripts/verify.py exits 0. Here the chain is one token with a
// deposit of 5 and a withdrawal of 2; fetch.py builds the snapshot from it and `spoil` then damages something.
const verify = (t, spoil = "pass", extra = "pass", runs = 1) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blendin-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = spawnSync("python3", ["-B", "-c", `
import json, sys
sys.path.insert(0, sys.argv[1])
import fetch

def log(kind, n, raw):
    topics = [kind + "0" * 56, "0x" + "11" * 32, "0x" + "22" * 32]
    return {"address": fetch.CURRENT, "topics": topics, "data": hex(raw), "blockNumber": hex(n),
            "blockTimestamp": hex(fetch.START_TS + n - fetch.START_BLOCK), "transactionHash": hex(n), "logIndex": "0x0"}

head = fetch.START_BLOCK + 100
chain = [log(fetch.WRAPPED, head - 2, 5 * 10 ** 18), log(fetch.UNWRAPPED, head - 1, 2 * 10 ** 18)]

def call(url, method, params):
    if method == "eth_getLogs":
        return [x for x in chain if int(params[0]["fromBlock"], 16) <= int(x["blockNumber"], 16) <= int(params[0]["toBlock"], 16)]
    if method == "eth_getBlockByNumber":
        return {"timestamp": hex(fetch.START_TS + 100)}
    what, to = params[0]["data"][:10], params[0].get("data", "")[-40:]
    if what == "0x95d89b41":
        return "0x" + "20".rjust(64, "0") + "4".rjust(64, "0") + b"USDT".hex().ljust(64, "0")
    if what == "0x313ce567":
        return "0x12"
    return hex(3 * 10 ** 18 if to == fetch.CURRENT[2:].lower() else 0)

fetch.call = call
${extra}
fetch.time.sleep = lambda s: None
state = {"head": head, "logs": list(chain)}
data = fetch.build(state)
${spoil}
with open("state.json", "w") as f:
    json.dump(state, f)
with open("data.js", "w") as f:
    f.write("window.BLENDIN_DATA=" + json.dumps(data) + ";\\n")
import verify
sys.argv = ["verify.py"]
for i in range(${runs}):
    try:
        verify.main()
    except SystemExit as e:
        if e.code or i == ${runs} - 1:
            raise
`, path.resolve(__dirname, "..", "scripts")], { cwd: dir, encoding: "utf8" });
  if (fs.existsSync(path.join(dir, "data.js"))) {
    r.data = JSON.parse(fs.readFileSync(path.join(dir, "data.js"), "utf8").replace(/^[^=]*=|;\s*$/g, ""));
  }
  return r;
};

test("verify.py passes a snapshot that matches the chain", (t) => {
  const r = verify(t);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /rows checked 2, mismatches 0/);
  assert.match(r.stdout, /balance USDT: .* OK/);
});

test("verify.py fails a snapshot with a row the chain does not have", (t) => {
  const r = verify(t, 'data["events"][0][3] = 6.0');
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /MISMATCH/);
});

test("verify.py fails a snapshot with wrong starting balances", (t) => {
  const r = verify(t, 'data["held"] = {k: "1" for k in data["held"]}');
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /held balances at the last block DIFFERENT/);
});


test("verify.py fails a snapshot that counts another token under USDT's name", (t) => {
  const r = verify(t, 'data["tokens"] = {k: ["USDT", 18] for k in data["tokens"]}; data["events"] = [e[:2] + ["USDT"] + e[3:] for e in data["events"]]');
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /MISMATCH/);
});

test("verify.py passes a snapshot that left out a contract which does not answer as a token", (t) => {
  const r = verify(t, "pass", `
odd = "0x" + "cc" * 20
chain.append(log(fetch.WRAPPED, head - 3, 1))
chain[-1]["topics"][1] = "0x" + odd[2:].rjust(64, "0")
def refusing(url, method, params):
    if method == "eth_call" and params[0]["to"] == odd:
        raise ValueError("execution reverted")
    return call(url, method, params)
fetch.call = refusing`);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /rows checked 2, mismatches 0/);
  assert.match(r.stdout, /does not answer, not counted/);
});

// A node that also serves the token's Transfer logs and receipts. \`sent\` is what the forwarder holds.
const transfers = (sent, more = "") => `
TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
token = "0x" + "11" * 20
for x in chain:
    x["topics"][1] = "0x" + token[2:].rjust(64, "0")
me = "0x" + fetch.CURRENT[2:].lower().rjust(64, "0")
other = "0x" + "33" * 32
def move(tx, n, src, dst, raw):
    return {"address": token, "topics": [TRANSFER, src, dst], "data": hex(raw), "blockNumber": hex(n),
            "transactionHash": tx, "logIndex": "0x1"}
moves = [move(chain[0]["transactionHash"], head - 2, other, me, 5 * 10 ** 18),
         move(chain[1]["transactionHash"], head - 1, me, other, 2 * 10 ** 18),
         move("0xd0", head - 3, other, me, 1)]
${more}
def node(url, method, params):
    if method == "eth_getTransactionReceipt":
        return {"logs": [x for x in chain + moves if x["transactionHash"] == params[0]]}
    if method == "eth_getLogs" and "topics" in params[0]:
        want = params[0]["topics"]
        return [x for x in moves if int(params[0]["fromBlock"], 16) <= int(x["blockNumber"], 16) <= int(params[0]["toBlock"], 16)
                and all(w is None or x["topics"][i] == w for i, w in enumerate(want))]
    if method == "eth_call" and params[0]["data"][:10] == "0x70a08231":
        return hex(${sent} if params[0]["data"][-40:] == fetch.CURRENT[2:].lower() else 0)
    return call(url, method, params)
fetch.call = node`;

test("verify.py passes when the difference is tokens sent straight to the forwarder", (t) => {
  const r = verify(t, "pass", transfers("3 * 10 ** 18 + 1"));
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /OK \(1e-18 sent without an event\)/);
});

test("verify.py still fails when the difference is a deposit that was not collected", (t) => {
  // The third deposit is on the chain and in its receipt, but not among the logs fetch.py collected.
  const r = verify(t, 'state["logs"].pop(); data["events"].pop()', transfers("3 * 10 ** 18 + 1", `
chain.insert(1, dict(log(fetch.WRAPPED, head - 3, 1), transactionHash="0xd0"))
chain[1]["topics"][1] = "0x" + token[2:].rjust(64, "0")
chain.append(chain.pop(1))`));
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /balance USDT: .* DIFFERENT/);
});

test("verify.py fails when a log was never collected", (t) => {
  const r = verify(t, 'state["logs"].pop(); data["events"].pop()', transfers("3 * 10 ** 18", "moves.pop()"));
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /balance USDT: .* DIFFERENT/);
});

test("verify.py fails USDT when its transfers do not add up to the balance", (t) => {
  const r = verify(t, "pass", transfers("4 * 10 ** 18", 'fetch.REAL = {token: "USDT"}'));
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /balance USDT: .* DIFFERENT/);
});

test("verify.py takes another token with a made-up balance out of \`held\` and passes", (t) => {
  const r = verify(t, "pass", transfers("4 * 10 ** 18", "fetch.REAL = {}"));
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /left unchecked/);
  assert.deepStrictEqual(r.data.held, {});
});

test("verify.py still passes its own data.js after taking a token out of `held`", (t) => {
  const r = verify(t, "pass", transfers("4 * 10 ** 18", "fetch.REAL = {}"), 2);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /held balances at the last block DIFFERENT/);
});

test("verify.py reads a token's transfers again before taking it out of `held`", (t) => {
  // The straight transfer of 1 is missing from the first answer about it only.
  const r = verify(t, "pass", `${transfers("3 * 10 ** 18 + 1", "fetch.REAL = {}")}
seen = []
def flaky(url, method, params):
    out = node(url, method, params)
    if method == "eth_getLogs" and "topics" in params[0] and any(x["transactionHash"] == "0xd0" for x in out):
        seen.append(1)
        if len(seen) == 1:
            return [x for x in out if x["transactionHash"] != "0xd0"]
    return out
fetch.call = flaky`);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /OK \(1e-18 sent without an event\)/);
  assert.notDeepStrictEqual(r.data.held, {});
});

test("verify.py does not let data.js leave USDT out of the balance check", (t) => {
  const r = verify(t, 'data["unchecked"] = list(data["tokens"]); data["held"] = {}', 'fetch.REAL = {"0x" + "11" * 20: "USDT"}');
  assert.strictEqual(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /held balances at the last block DIFFERENT/);
});
