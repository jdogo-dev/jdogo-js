// Standalone values and JSON whitespace, shared with Java and Python (value_vectors.json).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { doc } = require("../dist/index.js");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "value_vectors.json"), "utf8"));
for (const c of V.standalone) {
  assert.strictEqual(doc.encodeValue(c.value), c.standalone, c.name);
  assert.deepStrictEqual(doc.decode(c.standalone), c.value, c.name);
}
for (const c of V.decode) assert.deepStrictEqual(doc.decode(c.text), c.expected, c.name);
console.log(`Value vectors: ${V.standalone.length + V.decode.length} cases match Java and Python.`);
