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
assert(compactStr.startsWith("@id,name,score,active\n"), "Must start with header");
assert(compactStr.includes("1|Alice|95.5|true"), "Must include row 1");
assert(compactStr.includes("2|Bob|88|false") || compactStr.includes("2|Bob|88.0|false"), "Must include row 2");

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
assert(escapedStr.includes("Hello \\| World\\nNew Line"));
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

const prompt = jdogo.optimizePrompt("Process data: {{data}}", testData);
assert(prompt.includes(jdogo.JDOGO_LLM_INSTRUCTION));
assert(prompt.includes("@id,name,score,active"));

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

console.log("All TypeScript SDK tests passed successfully!");

