const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { runCompute, verifyResult, generateSchemaCard, parseComputeAnswer, questionForCompute } = require("./_internal");

console.log("=== Running Cross-Language Compute Conformance Test (TypeScript / JS) ===");

const vectorsPath = path.resolve(__dirname, "../spec/fixtures/compute_vectors.json");
assert(fs.existsSync(vectorsPath), "compute_vectors.json must exist");
const vectors = JSON.parse(fs.readFileSync(vectorsPath, "utf-8"));

assert(vectors.length >= 60, "Must have at least 60 vectors");

/** A number or a digit string as plain decimal digits, as written: 1e308 -> "1" + 308 zeros, 0.30 -> "0.3". */
function exactText(v) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(v));
  assert(m, `not a decimal: ${v}`);
  let int = m[2], frac = m[3] ?? "";
  const exp = Number(m[4] ?? 0);
  if (exp > 0) { const f = frac.padEnd(exp, "0"); int += f.slice(0, exp); frac = f.slice(exp); }
  else if (exp < 0) { const i = int.padStart(-exp + 1, "0"); frac = i.slice(exp) + frac; int = i.slice(0, exp); }
  int = int.replace(/^0+(?=\d)/, ""); frac = frac.replace(/0+$/, "");
  const text = frac ? `${int}.${frac}` : int;
  return m[1] && text !== "0" ? `-${text}` : text;
}

let passed = 0;
for (const v of vectors) {
  const { name, type } = v;
  if (type === "eval") {
    const { expression, data, expected } = v;
    const res = runCompute(expression, data, { withRefs: !!v.with_refs });
    assert.strictEqual(res.ok, expected.ok, `[${name}] ok mismatch on ${expression}`);
    if (expected.ok) {
      if (expected.exact_value !== undefined) {
        // the result must equal these decimal digits exactly (a number, or digits in a string)
        assert.strictEqual(exactText(res.value), exactText(expected.exact_value), `[${name}] exact value on ${expression}: got ${res.value}`);
      } else if (expected.value === null) {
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
      if (expected.matched_rows !== undefined) {
        assert.strictEqual(res.matched_rows, expected.matched_rows, `[${name}] matched_rows mismatch`);
      }
      if (expected.row_refs !== undefined) {
        assert.deepStrictEqual(res.row_refs, expected.row_refs, `[${name}] row_refs mismatch`);
      }
      if (expected.row_refs_capped !== undefined) {
        assert.strictEqual(res.row_refs_capped, expected.row_refs_capped, `[${name}] row_refs_capped mismatch`);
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
  } else if (type === "check") {
    const status = verifyResult(v.expression, v.data, v.value);
    assert.ok(status.startsWith(v.expected.check_status), `[${name}] check gave ${status}`);
  } else if (type === "schema_card") {
    const { data, expected_card } = v;
    const actualCard = generateSchemaCard(data);
    assert.strictEqual(actualCard, expected_card, `[${name}] Schema card must be byte-identical`);
  } else if (type === "compute_question") {
    assert.strictEqual(questionForCompute(v.question), v.expected_question, `[${name}] question cleanup`);
  } else if (type === "parse_answer") {
    const { text, expected_expression } = v;
    const actualExpr = parseComputeAnswer(text);
    assert.strictEqual(actualExpr, expected_expression, `[${name}] Answer parsing mismatch on '${text}'`);
  }
  passed++;
}

// Compute limits test
const longExpr = "count where " + new Array(600).fill("active = true").join(" and ");
assert(longExpr.length > 10000);
const resLong = runCompute(longExpr, [{ active: true }]);
assert.strictEqual(resLong.ok, false);
assert.strictEqual(resLong.error, "Expression too long");

const deepExpr = "count where " + "(".repeat(33) + "active = true" + ")".repeat(33);
const resDeep = runCompute(deepExpr, [{ active: true }]);
assert.strictEqual(resDeep.ok, false);
assert.strictEqual(resDeep.error, "Expression nested too deeply");

const hugeData = new Array(1000001).fill({ active: true });
const resHuge = runCompute("count", hugeData);
assert.strictEqual(resHuge.ok, false);
assert.strictEqual(resHuge.error, "Dataset exceeds maximum limit of 1,000,000 rows");

// A filtered aggregate over 1,000,000 rows finishes within a fixed time (about 0.7 s locally)
const millionData = Array.from({ length: 1000000 }, (_, i) => ({ active: true, qty: i % 7 }));
const t0 = Date.now();
const resMillion = runCompute("sum(qty) where active = true", millionData);
const elapsed = (Date.now() - t0) / 1000;
assert.strictEqual(resMillion.ok, true);
assert.strictEqual(resMillion.value, millionData.reduce((a, r) => a + r.qty, 0));
// a generous bound: it guards against a pathological slowdown, not machine speed (a loaded runner took 5-6.5 s)
assert.ok(elapsed < 20, `1M-row filtered sum took ${elapsed}s`);

console.log(`✓ ALL ${passed} COMPUTE VECTORS AND LIMIT CHECKS PASSED IN TYPESCRIPT / JS!`);

