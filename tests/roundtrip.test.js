const assert = require("assert");
const jdogo = require("./_internal");

console.log("Running TypeScript / JavaScript SDK Tests...");

// 1. Compact roundtrip
const testData = [
  { id: 1, name: "Alice", score: 95.5, active: true },
  { id: 2, name: "Bob", score: 88.0, active: false }
];

const compactStr = jdogo.encode(testData);
console.log("Compact Payload:\n" + compactStr);
// encode writes the document format, the same text as Java's DocCodec
assert.strictEqual(compactStr, jdogo.docEncode(testData));
assert(compactStr.startsWith("@id,name,score,active\n"), "Must start with header"); // steps only from 4 rows, as Java
assert.deepStrictEqual(jdogo.decode(compactStr), testData);
// Text written by the 1.x format still decodes (spec 2.1 rule 10.3); nothing writes it any more
const v1Str = "@id,name,score,active\n1|Alice|95.5|true\n2|Bob|88.0|false";
assert.deepStrictEqual(jdogo.decode(v1Str), testData);
assert.throws(() => jdogo.encode(testData, { mode: "v1" }), /unknown mode/);

const decoded = jdogo.decode(compactStr);
assert.strictEqual(decoded.length, 2);
assert.strictEqual(decoded[0].name, "Alice");
assert.strictEqual(decoded[0].id, 1);
assert.strictEqual(decoded[0].active, true);
assert.strictEqual(decoded[1].name, "Bob");
assert.strictEqual(decoded[1].active, false);

// 2. Escaping
const escapeData = [{ msg: "Hello | World\nNew Line", path: "C:\\Windows" }];
const escapedStr = jdogo.encode(escapeData);
assert(escapedStr.includes("Hello | World\\nNew Line"));
assert.deepStrictEqual(jdogo.decode(escapedStr), escapeData);
const decodedEscape = jdogo.decode(escapedStr);
const item = Array.isArray(decodedEscape) ? decodedEscape[0] : decodedEscape;
assert.strictEqual(item.msg, "Hello | World\nNew Line");

// 3. Typed roundtrip
const typedStr = jdogo.encode(testData, { mode: "typed" });
assert(typedStr.startsWith("!JDOGO/2 @doc\n")); // the same envelope as the Java SDK
// The older '@mode TYPED' layout is still read
assert.deepStrictEqual(jdogo.decode("!JDOGO/2 @mode TYPED\n@fields id:int32,name:string\n1|Alice\n2|Bo"), [{ id: 1, name: "Alice" }, { id: 2, name: "Bo" }]);
const decodedTyped = jdogo.decode(typedStr);
assert.strictEqual(decodedTyped.length, 2);
assert.strictEqual(decodedTyped[0].name, "Alice");

// 4. Errors are typed and are still Errors
assert.throws(() => jdogo.decode("{bad"), (e) => e instanceof jdogo.DecodeError && e instanceof jdogo.JDogoError && e instanceof Error);
assert.throws(() => jdogo.encode([1], { mode: "readable", timeDeltas: true }), /compact/);

// 5. Security constraints (depth, payload size, collection size)
let deepObj = "leaf";
for (let i = 0; i < 70; i++) {
  deepObj = { child: deepObj };
}
assert.throws(() => {
  jdogo.encode(deepObj);
}, /Maximum nesting depth exceeded/);

const oversizedPayload = "@id,name\n1|Alice\n2|Bob";
assert.throws(() => {
  require("../dist/v1").compactDecode(oversizedPayload, { maxPayloadBytes: 10 });
}, /Payload size exceeds/);

assert.throws(() => {
  require("../dist/v1").compactDecode(oversizedPayload, { maxCollectionSize: 1 });
}, /Collection size exceeds/);

// 6. encode never writes text decode refuses; every conformance vector round-trips
let deep64 = "leaf";
for (let i = 0; i < 64; i++) deep64 = [deep64];
assert.deepStrictEqual(jdogo.decode(jdogo.encode(deep64)), deep64);
assert.throws(() => jdogo.encode([deep64]), /Maximum nesting depth exceeded/);
assert.throws(() => jdogo.encode({}, { mode: "nope" }), /unknown mode/);
assert.throws(() => jdogo.docDecode("@id,n\n1|a"));
const vectors = require("../spec/fixtures/conformance_encode_vectors.json");
let exact = 0;
for (const v of vectors) {
  if (!v.js_exact) continue;
  assert.deepStrictEqual(jdogo.decode(jdogo.encode(v.data)), v.data, v.id);
  exact++;
}
assert(exact > 150, `expected most vectors to be JS-exact, got ${exact}`);

// Affixes holding $ ^ + must be quoted: a '$' prefix used to decode as 'alphaUS-PAY-'
for (const vals of [["$US-PAY-alpha", "$US-PAY-beta", "$US-PAY-gamma"], ["PAY+X-alpha", "PAY+X-beta", "PAY+X-gamma"],
                    ["alpha$x/END", "beta$x/END", "gamma$x/END"], ["alpha^x/END", "beta^x/END", "gamma^x/END"],
                    ["PAY-X-~", "PAY-X-~2", "PAY-X-^", "PAY-X-^", "PAY-X-alpha"],
                    ["~@company.internal", "^@company.internal", "~1@company.internal", "x@company.internal"]]) {
  const rows = vals.map((a) => ({ a }));
  assert.deepStrictEqual(jdogo.decode(jdogo.encode(rows)), rows, vals.join("|"));
}
{
  const rows = Array.from({ length: 6 }, (_, i) => ({ email: `user${i}@company.internal` }));
  const text = jdogo.encode(rows);
  assert(text.split("\n")[0].includes("$@company.internal"), text); // Java also lifts the 'user' prefix
  assert.deepStrictEqual(jdogo.decode(text), rows);
}
{
  const rows = Array.from({ length: 4 }, (_, i) => ({ id: i, actions: ["s3:Get", "s3:Put"] }));
  const text = jdogo.encode(rows);
  assert(text.split("\n")[0].includes("actions=[s3:Get,s3:Put]"), text);
  const back = jdogo.decode(text);
  assert.deepStrictEqual(back, rows);
  back[0].actions.push("x");
  assert.deepStrictEqual(back[1].actions, ["s3:Get", "s3:Put"]);
}

console.log("All TypeScript SDK tests passed successfully!");

