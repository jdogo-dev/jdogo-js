const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { optimize, decode } = require("./_internal");

console.log("Running TypeScript optimizer receipt tests...");

// Receipt fields and the net saving
const rows = Array.from({ length: 20 }, (_, i) => ({ id: i, name: `item_${i}` }));
const res = optimize(rows);
assert.deepStrictEqual(Object.keys(res.receipt).sort(),
  ["candidates", "chosen", "encodeMs", "fallback", "instructionTokens", "reason", "savedPercent", "savedTokens", "tokenizer"]);
assert.strictEqual(res.receipt.chosen, "jdogo");
assert.strictEqual(res.receipt.reason, "fewest tokens");
assert.strictEqual(res.receipt.tokenizer, "estimated (within about 15%)");
assert.deepStrictEqual(res.receipt.candidates.map((c) => c.format), ["jdogo", "json"]);
const [jd, js] = res.receipt.candidates.map((c) => c.tokens);
assert.strictEqual(res.receipt.savedTokens, js - jd - res.receipt.instructionTokens);
assert.strictEqual(res.receipt.fallback, null);
assert.deepStrictEqual(decode(res.text), rows);

// The instruction can cost more than JDogo saves
const small = optimize([{ a: 1, b: 2 }, { a: 3, b: 4 }, { a: 5, b: 6 }]);
assert.strictEqual(small.receipt.chosen, "json");
assert.strictEqual(small.receipt.reason, "instruction costs more than it saves");

// Uneven rows never lose columns, and no hand-written TOON is offered
const uneven = Array(4).fill([{ a: 1 }, { b: 2, c: 3 }, { a: 4, d: [1] }]).flat();
const u = optimize(uneven);
assert.deepStrictEqual(decode(u.text), uneven);
assert.ok(!u.receipt.candidates.some((c) => c.format === "toon"));

// A real tokenizer can be passed in
const measured = optimize(rows, { countTokens: (t) => t.length, tokenizer: "chars" });
assert.strictEqual(measured.receipt.tokenizer, "chars (measured)");
assert.strictEqual(measured.receipt.candidates[1].tokens, JSON.stringify(rows).length);

// Modes
assert.strictEqual(optimize(Array(30).fill({ id: 1, city: "Berlin" }), { mode: "typed" }).receipt.candidates[0].format, "jdogo-typed");
assert.throws(() => optimize(rows, { mode: "v1" }), /unknown mode/);

// Shared vectors: same choice and reason as Java and Python unless near the line; counts within 25%
const vectors = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../spec/fixtures/optimizer_receipt_vectors.json"), "utf8"));
for (const tc of vectors.cases) {
  const r = optimize(tc.data);
  assert.deepStrictEqual(decode(r.text), tc.data, `${tc.name}: text does not decode back to the data`);
  if (!tc.near_line) {
    assert.strictEqual(r.receipt.chosen, tc.expected_chosen, `${tc.name}: chosen`);
    assert.strictEqual(r.receipt.reason, tc.expected_reason, `${tc.name}: reason`);
  }
  const t = tc.tokens_o200k;
  const close = (est, real, what) =>
    assert.ok(Math.abs(est - real) <= Math.max(2, 0.25 * real), `${tc.name}: ${what} estimate ${est} vs measured ${real}`);
  for (const c of r.receipt.candidates) close(c.tokens, c.format === "json" ? t.json : t.jdogo, c.format);
  if (r.receipt.candidates.length === 2) close(r.receipt.instructionTokens, t.instruction, "instruction");
}

console.log("✓ All TypeScript optimizer receipt tests passed!");
