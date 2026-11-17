const assert = require("assert");
const jdogo = require("../dist/index");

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

// 9. Unified parse() decodes both 2.0 doc and 1.0 pipe
assert.deepStrictEqual(jdogo.parse(flatEnc), flatData);
assert.deepStrictEqual(jdogo.parse("@id,name\n1|Alice\n2|Bob"), [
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

console.log("ALL JDogo 2.0 Document Codec TypeScript tests passed!");
