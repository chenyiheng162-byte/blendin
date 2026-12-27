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
