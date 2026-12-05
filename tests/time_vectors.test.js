// Spec 2.2 time columns, shared with Java and Python (time_vectors.json).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const jdogo = require("./_internal");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "time_vectors.json"), "utf8"));

for (const c of V.encode) {
  assert.strictEqual(jdogo.encode(c.value, { timeDeltas: c.options.time_deltas }), c.expected, c.name);
  assert.deepStrictEqual(jdogo.decode(c.expected), c.value, c.name);
}
for (const c of V.decode) assert.deepStrictEqual(jdogo.decode(c.text), c.expected, c.name);
for (const c of V.invalid) {
  assert.throws(() => jdogo.docDecode(c.text), (e) => !c.error || String(e.message).includes(c.error), c.name);
}
console.log(`✓ All ${V.encode.length + V.decode.length + V.invalid.length} time_vectors.json cases passed in TypeScript`);
