// The default reader (parse), shared with Python loads and the Java mapper (read_vectors.json).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { decode } = require("./_internal");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "read_vectors.json"), "utf8"));
for (const c of V.cases) {
  if (c.expected === "error") assert.throws(() => decode(c.text), c.name);
  else assert.deepStrictEqual(decode(c.text), c.expected, c.name);
}
console.log(`Read vectors: ${V.cases.length} cases match Java and Python.`);
