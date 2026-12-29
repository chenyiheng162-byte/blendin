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
