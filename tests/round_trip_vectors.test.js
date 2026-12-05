// Spec 2.3 section 7 (round_trip_vectors.json): values every SDK writes byte for byte and reads back with parse.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { doc, encode, decode } = require("./_internal");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "round_trip_vectors.json"), "utf8"));
const writers = { compact: (v) => doc.encode(v), readable: (v) => encode(v, { mode: "readable" }), value: (v) => doc.encodeValue(v) };
for (const c of V.encode) {
  const text = writers[c.mode](c.value);
  assert.strictEqual(text, c.expected, c.name);
  assert.deepStrictEqual(decode(text), c.value, c.name + " (read back)");
}
for (const c of V.decode) assert.deepStrictEqual(decode(c.text), c.expected, c.name);
console.log(`Round-trip vectors: ${V.encode.length} writes and ${V.decode.length} reads match every SDK.`);
