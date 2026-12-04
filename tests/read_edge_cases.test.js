// The default reader (parse) on the shared edge cases (read_edge_cases.json): 1.x text, escapes, every document
// kind, CRLF line endings and malformed input. Java, Python, Go, Dart and Swift read them to the same values.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { parse } = require("../dist/index.js");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "read_edge_cases.json"), "utf8"));
assert.ok(V.cases.length >= 60);
for (const c of V.cases) {
  if (c.error === true) assert.throws(() => parse(c.text), c.name);
  else assert.deepStrictEqual(parse(c.text), c.expected, c.name);
}
console.log(`Read edge cases: ${V.cases.length} cases match every SDK.`);
