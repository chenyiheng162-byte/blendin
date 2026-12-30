const test = require("node:test");
const assert = require("node:assert");
const { execFileSync } = require("node:child_process");
const path = require("node:path");

// Runs scripts/fetch.py's collector on 101 blocks with every node replaced by one that gives `answer`.
const collect = (answer) => JSON.parse(execFileSync("python3", ["-B", "-c", `
import json, sys
sys.path.insert(0, sys.argv[1])
import fetch
fetch.call = lambda *a: ${answer}
st = {"head": fetch.START_BLOCK + 100, "done": [], "logs": []}
left = fetch.collect(0.3, st)
print(json.dumps({"left": left, "done": st["done"]}))
`, path.join(__dirname, "..", "scripts")], { encoding: "utf8" }));

test("a node answering null for eth_getLogs does not mark the blocks as read", () => {
  assert.deepStrictEqual(collect("None"), { left: 101, done: [] });
});

test("an empty list of logs is a real answer", () => {
  assert.strictEqual(collect("[]").left, 0);
});

test("token metadata is found after the nodes have refused more than a few times", () => {
  const out = execFileSync("python3", ["-B", "-c", `
import sys
sys.path.insert(0, sys.argv[1])
import fetch
calls = []
def node(url, method, params):
    calls.append(url)
    if len(calls) <= 8:
        raise ValueError("rate limited")
    if params[0]["data"] == "0x313ce567":
        return hex(18)
    return "0x" + (32).to_bytes(32, "big").hex() + (4).to_bytes(32, "big").hex() + b"WBNB".ljust(32, b"\\0").hex()
fetch.call = node
fetch.time.sleep = lambda s: None
print(*fetch.token_info("0x" + "bb" * 20))
`, path.join(__dirname, "..", "scripts")], { encoding: "utf8" });
  assert.strictEqual(out.trim(), "WBNB 18");
});

test("a token that borrows USDT's name is not counted as USDT", () => {
  const out = execFileSync("python3", ["-B", "-c", `
import json, sys
sys.path.insert(0, sys.argv[1])
import fetch
real, fake, spaced, xan, xan2 = list(fetch.REAL)[0], "0x" + "bb" * 20, "0x" + "cc" * 20, "0x" + "dd" * 20, "0x" + "ee" * 20
names = {real: "USDT", fake: "usdt", spaced: "USDT\\u200b", xan: "XAN", xan2: "XAN"}
fetch.token_info = lambda a: (names[a], 18)
fetch.block_time = lambda n: fetch.START_TS
fetch.held = lambda tokens, block: {}
logs = [{"address": fetch.CURRENT, "topics": [fetch.WRAPPED, "0x" + t[2:].rjust(64, "0"), "0x" + "22" * 32], "data": hex(10 ** 18),
         "blockNumber": hex(n), "blockTimestamp": "0x1", "transactionHash": hex(n), "logIndex": "0x0"}
        for n, t in enumerate([fake, spaced, real, xan, xan2])]
print(json.dumps([e[2] for e in fetch.build({"head": 9, "logs": logs})["events"]]))
`, path.join(__dirname, "..", "scripts")], { encoding: "utf8" });
  assert.deepStrictEqual(JSON.parse(out),
    ["usdt (0xbbbb..bbbb)", "USDT (0xcccc..cccc)", "USDT", "XAN", "XAN (0xeeee..eeee)"]);
});

// Builds a snapshot of one USDT deposit and one deposit of `0xbb..bb`, whose eth_call of `failing` gives `answer`.
const buildWith = (failing, answer, token = '"0x" + "bb" * 20') => execFileSync("python3", ["-B", "-c", `
import json, sys
sys.path.insert(0, sys.argv[1])
import fetch
real, odd = list(fetch.REAL)[0], ${token}
def node(url, method, params):
    what, to = params[0]["data"][:10], params[0]["to"]
    if to == odd and what == "${failing}":
        ${answer}
    if what == "0x95d89b41":
        return "0x" + (32).to_bytes(32, "big").hex() + (3).to_bytes(32, "big").hex() + b"ODD".ljust(32, b"\\0").hex()
    return "0x12" if what == "0x313ce567" else "0x" + "0" * 64
fetch.call = node
fetch.time.sleep = lambda s: None
fetch.block_time = lambda n: fetch.START_TS
logs = [{"address": fetch.CURRENT, "topics": [fetch.WRAPPED, "0x" + t[2:].rjust(64, "0"), "0x" + "22" * 32], "data": hex(10 ** 18),
         "blockNumber": hex(n), "blockTimestamp": "0x1", "transactionHash": hex(n), "logIndex": "0x0"} for n, t in enumerate([odd, real])]
try:
    d = fetch.build({"head": 9, "logs": logs})
    print(json.dumps({"events": [e[2] for e in d["events"]], "held": len(d["held"]), "unreadable": d["dropped"]["unreadable"]}))
except RuntimeError:
    print(json.dumps("failed"))
`, path.join(__dirname, "..", "scripts")], { encoding: "utf8", stdio: "pipe" });

const REVERT = 'raise ValueError("{\'code\': 3, \'message\': \'execution reverted\'}")';

for (const [name, failing, answer] of [
  ["whose symbol() reverts", "0x95d89b41", REVERT],
  ["without decimals()", "0x313ce567", 'return "0x"'],
  ["with decimals too large to be a uint8", "0x313ce567", 'return "0x" + "f" * 64'],
  ["whose balanceOf reverts", "0x70a08231", REVERT],
]) {
  test(`a token ${name} is left out and the snapshot is still built`, () => {
    assert.deepStrictEqual(JSON.parse(buildWith(failing, answer)), { events: ["USDT"], held: 1, unreadable: 1 });
  });
}

test("a token the nodes will not answer about stops the run instead of being left out", () => {
  assert.strictEqual(JSON.parse(buildWith("0x95d89b41", 'raise ValueError("rate limited")')), "failed");
});

test("the real USDT is never left out", () => {
  assert.throws(() => buildWith("0x95d89b41", REVERT, "list(fetch.REAL)[0]"), /NotAToken/);
});
