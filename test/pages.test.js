const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// Without this a phone lays the page out about 980px wide and shrinks it.
test("every page sets a phone-width viewport", () => {
  for (const page of ["index.html", "demo/withdraw.html", "demo/integrate.html"])
    assert.match(fs.readFileSync(path.join(__dirname, "..", page), "utf8"), /<meta name="viewport" content="width=device-width/, page);
});

test("the four-column crowd table allows its long headings to wrap on small screens", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.ok(/td,th\s*\{[^}]*overflow-wrap:\s*anywhere/.test(html));
});

// A pasted link's host name is shown in the warning, and a lookalike host can be one very long word.
test("long words in a result or payment warning wrap instead of widening the page", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.ok(/#result,#payresult\{overflow-wrap:anywhere\}/.test(html));
});

test("small screens keep each token and amount intact", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.ok(/#popular td\s*\{[^}]*white-space:\s*nowrap/.test(html));
});

// With "anywhere" a narrow phone squeezed the first column until it read "Deposi / t".
test("small screens do not cut words apart in the who-sees-what table", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /<table id="who">/);
  assert.match(html, /#who th,#who td\{overflow-wrap:normal\}/);
});

test("the withdrawal fields have more room than the example buttons", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.ok(/class="grid fields">\s*<div><label for="token">/.test(html));
  const min = html.match(/\.fields\s*\{[^}]*minmax\(min\(100%,\s*(\d+)px\),\s*1fr\)/);
  assert.ok(min && Number(min[1]) >= 250, "wide enough for the token label and event count");
});

test("both destination menus explain the linked option outside the narrow select", () => {
  for (const file of ["index.html", "demo/withdraw.html"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    const select = html.match(/<select id="destination"[^>]*>[\s\S]*?<\/select>/)[0];
    assert.match(select, /aria-describedby="linked-help"/);
    assert.match(select, /value="linked">A linked address</);
    assert.ok(/id="linked-help"[^>]*>[^<]*sent[^<]*received/.test(html));
  }
});

test("a wallet-free example comes before the data note and the withdrawal form", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const example = html.indexOf('data-example="same"');
  const form = html.indexOf('id="token"');
  const intro = html.slice(html.indexOf("<main>"), example);
  assert.ok(example > 0 && form > example);
  assert.strictEqual(intro.match(/example\b/gi).length, 1, "one prompt to try the first example");
  assert.match(intro, /same address/i);
  assert.match(intro, /try an example.*no wallet/i);
  const note = html.slice(example, form);
  assert.match(note, /events and balances/i);
  assert.match(note, /payment link.*AnomaPay/);
});
