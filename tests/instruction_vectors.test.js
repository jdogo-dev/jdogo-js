// The routing instruction is byte-identical in every SDK: each checks its own constant against the spec.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const jdogo = require("../dist/index");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "instruction_vectors.json"), "utf8"));
for (const c of V.cases) {
  const value = c.constant in jdogo ? jdogo[c.constant] : jdogo.context[c.constant];
  assert.strictEqual(value, c.text, `${c.name}: ${c.constant} differs from the spec fixture`);
}
console.log(`✓ ${V.cases.length} instruction text(s) match the spec`);
