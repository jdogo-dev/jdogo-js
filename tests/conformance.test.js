const fs = require("fs");
const path = require("path");
const assert = require("assert");
const jdogo = require("../dist/index");

console.log("=== Running Cross-Language Conformance Test (TypeScript / JS) ===");
const specPath = path.join(__dirname, "..", "..", "..", "conformance_tests.json");
const vectors = JSON.parse(fs.readFileSync(specPath, "utf-8"));

assert(vectors.length >= 5, "Expected at least 5 conformance vectors");

for (const vec of vectors) {
  console.log(`Testing vector: ${vec.id} (${vec.name})`);
  const data = vec.data;
  const wire = jdogo.docEncode(data);
  assert(typeof wire === "string", "Wire must be a string");
  const decoded = jdogo.docDecode(wire);
  assert.deepStrictEqual(decoded, data, `Vector ${vec.id} failed roundtrip match`);
}

console.log("✓ ALL CONFORMANCE VECTORS PASSED IN TYPESCRIPT / JS!");
