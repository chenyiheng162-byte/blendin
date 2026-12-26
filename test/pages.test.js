const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

// Without this a phone lays the page out about 980px wide and shrinks it.
test("every page sets a phone-width viewport", () => {
  for (const page of ["index.html", "demo/withdraw.html", "demo/integrate.html"])
    assert.match(fs.readFileSync(path.join(__dirname, "..", page), "utf8"), /<meta name="viewport" content="width=device-width/, page);
});
