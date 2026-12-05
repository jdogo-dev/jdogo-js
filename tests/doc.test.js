const assert = require("assert");
const jdogo = require("./_internal");

console.log("=== Testing JDogo 2.0 Document Codec (TypeScript) ===");

// 1. Scalars and Empties
const scalars = [
  null,
  "",
  " ",
  "x",
  "42",
  42,
  3.5,
  true,
  false,
  "null",
  "true",
  "~",
  "@x",
  "a,b;c",
  'q"uote',
  "line\nbreak"
];

for (const s of scalars) {
  const enc = jdogo.docEncode(s);
  const dec = jdogo.docDecode(enc);
  assert.strictEqual(dec, s, `Scalar failed: ${JSON.stringify(s)} vs ${JSON.stringify(dec)}`);
}

// 2. Empty collections & matrices
assert.deepStrictEqual(jdogo.docDecode(jdogo.docEncode([])), []);
assert.deepStrictEqual(jdogo.docDecode(jdogo.docEncode({})), {});
assert.deepStrictEqual(jdogo.docDecode(jdogo.docEncode([[]])), [[]]);

// 3. Flat table with comma delimiter
const flatData = [
  { id: 1, name: "Alice", active: true },
  { id: 2, name: "Bob", active: false }
];
const flatEnc = jdogo.docEncode(flatData);
console.log("Flat Encoded:\n" + flatEnc);
assert(flatEnc.startsWith("@id"));
assert.deepStrictEqual(jdogo.docDecode(flatEnc), flatData);

// 4. Nested object hoisting {city,zip}
const nestedData = [
  { id: 101, name: "Alice", addr: { city: "Berlin", zip: "10115" } },
  { id: 102, name: "Bob", addr: { city: "Munich", zip: "80331" } }
];
const nestedEnc = jdogo.docEncode(nestedData);
console.log("Nested Encoded:\n" + nestedEnc);
assert(nestedEnc.includes("addr{city,zip}"));
assert.deepStrictEqual(jdogo.docDecode(nestedEnc), nestedData);

// 5. Array of objects hoisting conds[]{code,onset}
const arrayObj = [
  { pt: "P1", conds: [{ code: "E11", onset: 2010 }, { code: "I10", onset: 2015 }] },
  { pt: "P2", conds: [{ code: "J45", onset: 2018 }] }
];
const arrEnc = jdogo.docEncode(arrayObj);
console.log("Array of Objects Encoded:\n" + arrEnc);
assert(arrEnc.includes("conds[]{code,onset"));
assert.deepStrictEqual(jdogo.docDecode(arrEnc), arrayObj);

// 6. Matrix @[]
const matrix = [
  [1.0, 2.5, 3.1],
  [4.0, 5.5, 6.1]
];
const matEnc = jdogo.docEncode(matrix);
assert(matEnc.startsWith("@[]"));
assert.deepStrictEqual(jdogo.docDecode(matEnc), matrix);

// 7. Single object @= (inline for tiny, @= for larger or explicit)
const singleObj = { id: 1, user: "admin", role: "super" };
const singleEnc = jdogo.docEncode(singleObj);
assert.deepStrictEqual(jdogo.docDecode(singleEnc), singleObj);
const explicitSingle = "@=id,user,role\n1,admin,super";
assert.deepStrictEqual(jdogo.docDecode(explicitSingle), { id: 1, user: "admin", role: "super" });

// 8. Keyed map @{}
const keyed = {
  alice: { score: 95, level: 3 },
  bob: { score: 88, level: 2 }
};
const keyedEnc = jdogo.docEncode(keyed);
assert(keyedEnc.startsWith("@{}"));
assert.deepStrictEqual(jdogo.docDecode(keyedEnc), keyed);

// 9. Unified decode() decodes both 2.0 doc and 1.0 pipe
assert.deepStrictEqual(jdogo.decode(flatEnc), flatData);
assert.deepStrictEqual(jdogo.decode("@id,name\n1|Alice\n2|Bob"), [
  { id: 1, name: "Alice" },
  { id: 2, name: "Bob" }
]);

// 10. Repeat syntax (^)
const repeatWire = "@id,city,state\n1,Austin,TX\n2,^,^\n3,Dallas,^\n";
assert.deepStrictEqual(jdogo.docDecode(repeatWire), [
  { id: 1, city: "Austin", state: "TX" },
  { id: 2, city: "Austin", state: "TX" },
  { id: 3, city: "Dallas", state: "TX" }
]);
const repeatData = [
  { id: 10, dept: "Engineering", city: "Austin" },
  { id: 20, dept: "Engineering", city: "Austin" },
  { id: 30, dept: "Marketing", city: "Austin" }
];
const repEnc = jdogo.docEncode(repeatData);
assert(repEnc.includes("^"));
assert.deepStrictEqual(jdogo.docDecode(repEnc), repeatData);

// Repeat rule (same in all SDKs): booleans are always written out, because ",true" is one token
// and ",^," is two or three; repeated decimals and multi-character strings still use '^'.
const flagRows = [
  { id: 1, a: true, b: false },
  { id: 2, a: true, b: false },
  { id: 3, a: false, b: true }
];
const flagEnc = jdogo.docEncode(flagRows);
assert(!flagEnc.includes("^"), "booleans must not use the ditto mark: " + flagEnc);
assert.deepStrictEqual(jdogo.docDecode(flagEnc), flagRows);
const mixedRows = [
  { city: "Paris", p: 3.5, m: 42 },
  { city: "Paris", p: 3.5, m: 42 },
  { city: "Oslo", p: 2.25, m: 9 }
];
const mixedEnc = jdogo.docEncode(mixedRows);
assert.strictEqual(mixedEnc.split("\n")[2], "^,^,^", "repeated string, decimal and 2-digit integer use '^': " + mixedEnc);
assert.deepStrictEqual(jdogo.docDecode(mixedEnc), mixedRows);

// Minified JSON is valid JDogo: every JSON document decodes to the same value.
for (const text of ['{"a":1,"b":[true,false,null],"c":{"d":"x, y"}}', '[{"id":1,"name":"Ana"},{"id":2,"name":"Bo"}]', "[]", "{}", '"plain string"', "[1.5,-0.25]"]) {
  assert.deepStrictEqual(jdogo.docDecode(text), JSON.parse(text), text);
}

// Security hardening decoder tests
// 1. Lone surrogate
const surrogate = jdogo.docDecode('"\\ud800"');
assert.strictEqual(surrogate, "\ud800");

// 2. \u0000 in strings and keys
const nullStr = jdogo.docDecode('"\\u0000"');
assert.strictEqual(nullStr, "\0");
const nullKey = jdogo.docDecode('{"\\u0000":1}');
assert.strictEqual(nullKey["\0"], 1);

// 3. 10 MB string
const bigStr = '"' + "a".repeat(10000000) + '"';
const decodedBig = jdogo.docDecode(bigStr);
assert.strictEqual(decodedBig.length, 10000000);

// 4. 64 and 65 levels of nesting
const d64 = "[".repeat(64) + "1" + "]".repeat(64);
const d65 = "[".repeat(65) + "1" + "]".repeat(65);
assert.ok(jdogo.docDecode(d64));
assert.throws(() => jdogo.docDecode(d65), /depth/i);

// Column choices that match the Java codec byte for byte (expected strings are Java's own output): a letter
// before a prefix digit is one UTF-16 unit (never half of 𝐀), the digit is any Unicode Nd ('٣', not '²'), a
// no-break space is not whitespace, and a non-empty value costs at least one token.
for (const [col, want] of [
  [["𝐀1", "𝐀2", "𝐀3"], "@c\n𝐀1\n𝐀2\n𝐀3"],
  [["ab٣", "ab٤", "ab٥"], "@c^ab\n٣\n٤\n٥"],
  [["xé²1", "xé²2", "xé²3"], "@c\nxé²1\nxé²2\nxé²3"],
  [["é-", "é-", "é-\u00a0"], '@c^é-\n""\n""\n\u00a0'],
  [[" é_", " é_", " ", " "], '@c@" é_";" "\n0\n0\n1\n1'],
]) {
  const rows = col.map((c) => ({ c }));
  const enc = jdogo.docEncode(rows);
  assert.strictEqual(enc, want, JSON.stringify(col));
  assert.deepStrictEqual(jdogo.docDecode(enc), rows);
}

console.log("ALL JDogo 2.0 Document Codec TypeScript tests passed!");
