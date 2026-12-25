// Print every number quoted in README.md and the submission from data.js. Usage: node scripts/stats.js
const B = require("../core.js");
global.window = {};
require("../data.js");
const D = global.window.BLENDIN_DATA, iso = (t) => new Date(t * 1000).toISOString().slice(0, 16) + "Z";
const deposits = D.events.filter((e) => e[1] === 0).length;
console.log(`window ${iso(D.fromTs)} to ${iso(D.toTs)} (${((D.toTs - D.fromTs) / B.DAY).toFixed(1)} days), blocks ${D.fromBlock} to ${D.toBlock}`);
console.log(`events ${D.events.length}: ${deposits} deposits, ${D.events.length - deposits} withdrawals, ${new Set(D.events.map((e) => e[4])).size} accounts`);
console.log("left out", D.dropped);
console.log("USDT and USDC withdrawals just below a whole number (0.02 / 0.01), last at 0.02", B.feeMarks(D.events));
console.log("address reuse", B.reuse(D.events));
console.log("earlier matching deposits per withdrawal (events)", B.matchStats(D.events, 0.01));
const levels = {};
for (let i = 1; i <= 10000; i++) {
  const l = B.review(D.events, { token: "USDT", destination: "new", withdraw: i / 10 }, D.toTs).level;
  levels[l] = (levels[l] || 0) + 1;
}
console.log("USDT 0.1 to 1000 in 0.1 steps, new address", levels);
for (const t of new Set(D.events.map((e) => e[2]))) for (const p of B.popular(D.events, t, 4, D.toTs)) console.log("common", t, p);
