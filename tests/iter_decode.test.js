const assert = require("assert");
const { docEncode, docDecode, iterDocDecode, isPlainTable, formatPrompt } = require("../dist/index");

console.log("=== Testing TypeScript iterDocDecode & isPlainTable ===");

// 1. Standard table streaming
const data = [
  { id: 1, name: "Alice", score: 95.5 },
  { id: 2, name: "Bob", score: 88.0 },
  { id: 3, name: "Charlie", score: 72.3 }
];
const enc = docEncode(data);
const streamed = Array.from(iterDocDecode(enc));
const full = docDecode(enc);
assert.deepStrictEqual(streamed, full);
assert.strictEqual(streamed.length, 3);
assert.strictEqual(streamed[0].name, "Alice");
console.log("✓ Standard table streaming passed");

// 2. Hybrid table streaming
const hybrid = "@:id,type\n101,A color=red\n102,B\n103,A note=urgent status=OK";
const hybridStreamed = Array.from(iterDocDecode(hybrid));
const hybridFull = docDecode(hybrid);
assert.deepStrictEqual(hybridStreamed, hybridFull);
assert.strictEqual(hybridStreamed.length, 3);
assert.strictEqual(hybridStreamed[0].color, "red");
assert.strictEqual(hybridStreamed[2].status, "OK");
console.log("✓ Hybrid table streaming passed");

// 3. isPlainTable validation
assert.strictEqual(isPlainTable("@id,name,role\n1,Alice,Admin\n2,Bob,User"), true);
assert.strictEqual(isPlainTable("@id,name,role\n1,Alice,Admin\n2,Bob,User\n"), true);
assert.strictEqual(isPlainTable("@id,name,role\n1,Alice,~\n2,Bob,User"), false); // null
assert.strictEqual(isPlainTable("@id,name$@corp.com,role\n1,Alice,Admin"), false); // suffix
assert.strictEqual(isPlainTable("@id,name,role\n1,Alice\n2,Bob,User"), false); // uneven cells
console.log("✓ isPlainTable validation passed");

// 4. formatPrompt with plainCsv
const promptNormal = formatPrompt(data, "Find max");
assert.ok(promptNormal.includes("Data"));
const promptCsv = formatPrompt(data, "Find max", true);
assert.ok(promptCsv.includes("Data:\nid,name,score\n1,Alice,95.5\n2,Bob,88\n3,Charlie,72.3"));
console.log("✓ formatPrompt plainCsv passed");

console.log("ALL iterDocDecode & isPlainTable TESTS PASSED!");
