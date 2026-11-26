const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { runCompute, generateSchemaCard, parseComputeAnswer } = require("../dist");

console.log("=== Running Cross-Language Compute Conformance Test (TypeScript / JS) ===");

const vectorsPath = path.resolve(__dirname, "../../../compute_vectors.json");
assert(fs.existsSync(vectorsPath), "compute_vectors.json must exist");
const vectors = JSON.parse(fs.readFileSync(vectorsPath, "utf-8"));

assert(vectors.length >= 60, "Must have at least 60 vectors");

let passed = 0;
for (const v of vectors) {
  const { name, type } = v;
  if (type === "eval") {
    const { expression, data, expected } = v;
    const res = runCompute(expression, data);
    assert.strictEqual(res.ok, expected.ok, `[${name}] ok mismatch on ${expression}`);
    if (expected.ok) {
      if (expected.value === null) {
        assert.strictEqual(res.value, null, `[${name}] value mismatch on ${expression}`);
      } else if (typeof expected.value === "number") {
        const diff = Math.abs(res.value - expected.value);
        assert(diff < 1e-4, `[${name}] value mismatch on ${expression}: expected ${expected.value}, got ${res.value}`);
      } else if (Array.isArray(expected.value)) {
        // Ranked, top-N and filtered group-by return lists of group keys.
        assert.deepStrictEqual(res.value, expected.value, `[${name}] value mismatch on ${expression}`);
      } else {
        assert.strictEqual(res.value, expected.value, `[${name}] value mismatch on ${expression}`);
      }
    } else {
      assert(res.error !== null, `[${name}] expected error on ${expression}`);
      if (expected.error_contains) {
        assert(
          res.error.toLowerCase().includes(expected.error_contains.toLowerCase()),
          `[${name}] error message mismatch: ${res.error}`
        );
      }
    }
  } else if (type === "schema_card") {
    const { data, expected_card } = v;
    const actualCard = generateSchemaCard(data);
    assert.strictEqual(actualCard, expected_card, `[${name}] Schema card must be byte-identical`);
  } else if (type === "parse_answer") {
    const { text, expected_expression } = v;
    const actualExpr = parseComputeAnswer(text);
    assert.strictEqual(actualExpr, expected_expression, `[${name}] Answer parsing mismatch on '${text}'`);
  }
  passed++;
}

console.log(`✓ ALL ${passed} COMPUTE VECTORS PASSED IN TYPESCRIPT / JS!`);
