// Number edge cases shared with Java and Python (number_vectors.json).
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { docEncode, docDecode } = require("../dist/index.js");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "number_vectors.json"), "utf8"));
const special = (v) => {
  if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && "$num" in v) return Number(v.$num);
  if (Array.isArray(v)) return v.map(special);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, special(x)]));
  return v;
};
for (const c of V.encode) assert.strictEqual(docEncode(special(c.value)), c.expected, c.name);
for (const c of V.decode) {
  if (c.error) { assert.throws(() => docDecode(c.text), new RegExp(c.error), c.name); continue; }
  const v = docDecode(c.text);
  if (c.exact) assert.strictEqual(String(v), c.exact, c.name);
  else assert.ok(Number(v) === c.equals, c.name);
}
console.log(`Number vectors: ${V.encode.length + V.decode.length} cases match Java and Python.`);
