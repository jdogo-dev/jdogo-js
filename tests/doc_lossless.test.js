// Lossless round trips on every shared vector (the 200 playground cases and the live datasets): the TypeScript
// document codec must give back the data it was given, and must decode the Java reference codec's compact output.
// Vectors marked js_exact=false hold values JSON.parse itself cannot keep (5.0 vs 5, integer-like keys moved
// first, integers past 2^53), so those compare by value with sorted keys.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { docEncode, docDecode, encode, JDogoError } = require("./_internal");

const vectors = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "conformance_encode_vectors.json"), "utf8"));
assert.ok(vectors.length >= 200);
const exact = (v) => JSON.stringify(v, (k, x) => (typeof x === "bigint" ? Number(x) : x));
const loose = (v) => JSON.stringify(v, (k, x) => (typeof x === "bigint" ? Number(x) : x && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((kk) => [kk, x[kk]])) : x));

let n = 0;
for (const vec of vectors) {
  const cmp = vec.js_exact ? exact : loose;
  assert.strictEqual(cmp(docDecode(docEncode(vec.data))), cmp(vec.data), `${vec.id}: round trip changed the data`);
  assert.strictEqual(cmp(docDecode(vec.compact)), cmp(vec.data), `${vec.id}: Java compact output decoded differently`);
  // Readable mode: same text as Java's encodeLegibleKeys, and it decodes back.
  const readable = encode(vec.data, { mode: "readable" });
  if (vec.js_exact && vec.variants[0].question === null) assert.strictEqual(readable, vec.variants[0].legible_keys, `${vec.id}: readable text differs from Java`);
  assert.strictEqual(cmp(docDecode(readable)), cmp(vec.data), `${vec.id}: readable mode changed the data`);
  n++;
}

// Each of these changed data before the fix.
const regressions = [
  Array.from({ length: 12 }, (_, i) => ({ o: "ORD-1000" + String(i).padStart(2, "0") })), // prefix cut inside a number
  [{ x: 0.5 }, { x: 1.5 }],
  [{ $schema: "s", t: 1 }],                                    // '$' key read as a suffix marker
  [{ id: 1, a: 1 }, { id: 2, b: 2, a: 3 }, { id: 3, b: 4 }],     // rows disagree on order: kept
  [{ s: "007" }, { s: "1.3" }],                                // number-like strings stay strings
  [{ n: "r1", c: [{ a: "k1", args: { x: 1 } }, { a: "k2", args: { y: 2 } }] }], // empty nested cells kept their slot
  // Found by scripts/fuzz_codecs.py:
  [{ x: "v" }, { x: "true" }, {}],                              // a row with no cells (blank line)
  [{ x: "v" }, {}, { x: "w" }],
  [{ a: [{}] }, { a: [{ k: 1 }, {}] }],                         // empty object inside a list
  [[1, 2], [], [3]],                                            // empty matrix row
  ["^ :1:=", "}a", "^ :1:=", "}a", "^ :1:="].map((t) => ({ t })), // dictionary entry with ':' and '^'
  { "~1:?": { a: 1 }, "k:2": { a: 2 } },                        // keyed rows whose key holds ':'
];
for (const data of regressions) {
  assert.strictEqual(exact(docDecode(docEncode(data))), exact(data), docEncode(data));
}

// Found by scripts/fuzz_malformed.py: bad input throws a JDogoError (never a stack overflow, never a made-up value).
for (const text of ["@a,b\n1", "@a@x;y\n9", "@a@x;y\n-1", "[,]", "[1,]", "{a:}", "@=", "@=a\n1,2", '"\\x41"', '"\\u00"0"',
  "[".repeat(100000), "@a{".repeat(20000) + "b",
  // verification pass: '@=' without its row, trailing comma in an object, overflow to Infinity, empty names
  "@=val", "@=a=1", "{a:1,}", "{k:x{,}y:z}", "1e707", "[1e400]", "@", "@{}", "@a{}", "@,b\n1,2",
  "@a+\n1\n+5", "@a+\n1\n0x10", '"\\u+001"', "@a[]?{b}\n[(1);]", "@a[]?{b}\n[;;]", "@a[]?{b}\n[x]",
  "@a+\n99999999999999999999", "@a+\n9223372036854775807\n1", "@a@x\n" + "1".repeat(12)]) {
  assert.throws(() => docDecode(text), (e) => e instanceof JDogoError, `should reject: ${text.slice(0, 40)}`);
}
assert.deepStrictEqual(docDecode("@a\r\n1\r\n2\r\n"), [{ a: 1 }, { a: 2 }]); // Windows line endings

console.log(`✓ Lossless: ${n} shared vectors round-trip and decode Java's output; ${regressions.length} regressions fixed.`);
