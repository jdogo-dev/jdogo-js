const assert = require("assert");
const jdogo = require("../dist/index");

console.log("Running TypeScript / JavaScript SDK Tests...");

// 1. Compact roundtrip
const testData = [
  { id: 1, name: "Alice", score: 95.5, active: true },
  { id: 2, name: "Bob", score: 88.0, active: false }
];

const compactStr = jdogo.stringify(testData);
console.log("Compact Payload:\n" + compactStr);
// stringify writes the document format, the same text as docEncode and Java's DocCodec
assert.strictEqual(compactStr, jdogo.docEncode(testData));
assert(compactStr.startsWith("@id,name,score,active\n"), "Must start with header"); // steps only from 4 rows, as Java
assert.deepStrictEqual(jdogo.parse(compactStr), testData);
// Text written by the 1.x format still parses
const v1Str = jdogo.stringify(testData, "v1");
assert(v1Str.includes("1|Alice|95.5|true"), "v1 must include row 1");
assert.deepStrictEqual(jdogo.parse(v1Str), testData);

const decoded = jdogo.parse(compactStr);
assert.strictEqual(decoded.length, 2);
assert.strictEqual(decoded[0].name, "Alice");
assert.strictEqual(decoded[0].id, 1);
assert.strictEqual(decoded[0].active, true);
assert.strictEqual(decoded[1].name, "Bob");
assert.strictEqual(decoded[1].active, false);

// 2. Escaping
const escapeData = [{ msg: "Hello | World\nNew Line", path: "C:\\Windows" }];
const escapedStr = jdogo.stringify(escapeData);
assert(escapedStr.includes("Hello | World\\nNew Line"));
assert(jdogo.stringify(escapeData, "v1").includes("Hello \\| World\\nNew Line"));
assert.deepStrictEqual(jdogo.parse(escapedStr), escapeData);
const decodedEscape = jdogo.parse(escapedStr);
const item = Array.isArray(decodedEscape) ? decodedEscape[0] : decodedEscape;
assert.strictEqual(item.msg, "Hello | World\nNew Line");

// 3. Typed roundtrip
const typedStr = jdogo.stringify(testData, "typed");
assert(typedStr.startsWith("!JDOGO/2 @doc\n")); // the same envelope as the Java SDK
// The older '@mode TYPED' layout is still read
assert.deepStrictEqual(jdogo.parse("!JDOGO/2 @mode TYPED\n@fields id:int32,name:string\n1|Alice\n2|Bo"), [{ id: 1, name: "Alice" }, { id: 2, name: "Bo" }]);
const decodedTyped = jdogo.parse(typedStr);
assert.strictEqual(decodedTyped.length, 2);
assert.strictEqual(decodedTyped[0].name, "Alice");

// 4. Token & prompt optimizer
const savings = jdogo.calculateSavings(testData);
assert(savings.tokenReductionPct >= 0);
assert(savings.byteReductionPct > 0);

assert.deepStrictEqual(jdogo.parse(savings.jdogoPayload), testData); // the 2.x document, lossless

const prompt = jdogo.optimizePrompt("Process data: {{data}}", testData);
const payload = jdogo.stringify(testData);
assert(prompt.startsWith(jdogo.instructionFor(payload)), "2.x text gets the 2.x instruction");
assert(prompt.includes(payload));
assert(!prompt.includes(jdogo.JDOGO_LLM_INSTRUCTION));
assert(jdogo.optimizePrompt("Process data: {{data}}", testData, "{{data}}", true, "v1").includes(jdogo.JDOGO_LLM_INSTRUCTION));

// 5. Security constraints (depth, payload size, collection size)
let deepObj = "leaf";
for (let i = 0; i < 70; i++) {
  deepObj = { child: deepObj };
}
assert.throws(() => {
  jdogo.stringify(deepObj);
}, /Maximum recursion depth exceeded/);

const oversizedPayload = "@id,name\n1|Alice\n2|Bob";
assert.throws(() => {
  jdogo.compactDecode(oversizedPayload, { maxPayloadBytes: 10 });
}, /Payload size exceeds/);

assert.throws(() => {
  jdogo.compactDecode(oversizedPayload, { maxCollectionSize: 1 });
}, /Collection size exceeds/);

// 6. stringify never writes text parse refuses; every conformance vector round-trips
let deep64 = "leaf";
for (let i = 0; i < 64; i++) deep64 = [deep64];
assert.deepStrictEqual(jdogo.parse(jdogo.stringify(deep64)), deep64);
assert.throws(() => jdogo.stringify([deep64]), /Maximum recursion depth exceeded/);
assert.throws(() => jdogo.stringify({}, "nope"), /unknown mode/);
assert.throws(() => jdogo.parse("@id,n\n1|a", "doc"));
const vectors = require("../spec/fixtures/conformance_encode_vectors.json");
let exact = 0;
for (const v of vectors) {
  if (!v.js_exact) continue;
  assert.deepStrictEqual(jdogo.parse(jdogo.stringify(v.data)), v.data, v.id);
  exact++;
}
assert(exact > 150, `expected most vectors to be JS-exact, got ${exact}`);

// Affixes holding $ ^ + must be quoted: a '$' prefix used to decode as 'alphaUS-PAY-'
for (const vals of [["$US-PAY-alpha", "$US-PAY-beta", "$US-PAY-gamma"], ["PAY+X-alpha", "PAY+X-beta", "PAY+X-gamma"],
                    ["alpha$x/END", "beta$x/END", "gamma$x/END"], ["alpha^x/END", "beta^x/END", "gamma^x/END"],
                    ["PAY-X-~", "PAY-X-~2", "PAY-X-^", "PAY-X-^", "PAY-X-alpha"],
                    ["~@company.internal", "^@company.internal", "~1@company.internal", "x@company.internal"]]) {
  const rows = vals.map((a) => ({ a }));
  assert.deepStrictEqual(jdogo.parse(jdogo.stringify(rows)), rows, vals.join("|"));
}
{
  const rows = Array.from({ length: 6 }, (_, i) => ({ email: `user${i}@company.internal` }));
  const text = jdogo.stringify(rows);
  assert(text.split("\n")[0].includes("$@company.internal"), text); // Java also lifts the 'user' prefix
  assert.deepStrictEqual(jdogo.parse(text), rows);
}
{
  const rows = Array.from({ length: 4 }, (_, i) => ({ id: i, actions: ["s3:Get", "s3:Put"] }));
  const text = jdogo.stringify(rows);
  assert(text.split("\n")[0].includes("actions=[s3:Get,s3:Put]"), text);
  const back = jdogo.parse(text);
  assert.deepStrictEqual(back, rows);
  back[0].actions.push("x");
  assert.deepStrictEqual(back[1].actions, ["s3:Get", "s3:Put"]);
}

console.log("All TypeScript SDK tests passed successfully!");

