const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { optimize } = require("../dist/optimizer");

console.log("Running TypeScript Optimizer Receipt Tests...");

// 1. Basic test
const sample = Array.from({ length: 20 }, (_, i) => ({ id: i, name: `item_${i}` }));
const res = optimize(sample);
assert.strictEqual(res.receipt.chosen, "jdogo", "chosen must be jdogo for medium table");
assert.strictEqual(res.receipt.reason, "fewest tokens", "reason must be fewest tokens");
assert.strictEqual(res.receipt.tokenizer, "estimated", "tokenizer should be estimated");
assert.strictEqual(res.receipt.candidates.length, 3, "candidates should have 3 entries");
assert.strictEqual(res.receipt.instructionTokens, 41, "instructionTokens should be 41");
assert(res.receipt.savedTokens > 0, "savedTokens should be > 0");
assert(res.receipt.savedPercent > 0, "savedPercent should be > 0");
assert.strictEqual(res.receipt.fallback, null, "fallback should be null");
assert(typeof res.text === "string" && res.text.length > 0, "text should be non-empty");

// 2. Vector tests
const vectorsPath = path.resolve(__dirname, "../../../optimizer_receipt_vectors.json");
const vectors = JSON.parse(fs.readFileSync(vectorsPath, "utf8"));

for (const tc of vectors.cases) {
  const r = optimize(tc.data);
  assert.strictEqual(r.receipt.chosen, tc.expected_chosen, `${tc.name}: expected chosen ${tc.expected_chosen}, got ${r.receipt.chosen}`);
  assert.strictEqual(r.receipt.reason, tc.expected_reason, `${tc.name}: expected reason ${tc.expected_reason}, got ${r.receipt.reason}`);
}

console.log("✓ All TypeScript optimizer receipt tests passed!");
