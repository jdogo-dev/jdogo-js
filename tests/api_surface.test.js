// 3.0: the package root is the stable core; everything else is in a subpath that states its stability.
const assert = require("assert");


const root = require("jdogo"); // self-reference through package.json "exports"
assert.deepStrictEqual(Object.keys(root).sort(), [
  "DecodeError", "EncodeError", "JDogoError", "LimitError", "MAX_COLLECTION", "MAX_DEPTH", "MAX_EXPANSION", "VERSION",
  "ask", "decode", "encode", "jsonDefault", "onReceipt", "optimize",
].sort());
assert.strictEqual(root.VERSION, require("../package.json").version);

const subpaths = {
  "jdogo/stream": ["StreamReader", "StreamWriter", "iterDecode"],
  "jdogo/integrations": ["APPLICATION_JDOGO", "compressDocuments", "createJDogoStreamTransformer", "createJDogoTool",
    "expressMiddleware", "formatBody", "httpResponse", "isJDogoMediaType", "parseBody"],
  "jdogo/compute": ["COMPUTE_INSTRUCTION", "COMPUTE_ROUTING_INSTRUCTION", "formatComputePrompt", "formatQueryPrompt",
    "formatRoutingPrompt", "ground", "isCountQuestion", "isGroupByQuery", "isNeedRows", "parseComputeAnswer",
    "parseGroundedAnswer", "runCompute", "schemaCard", "verifyResult"],
  "jdogo/prompt": ["STANDARD_JDOGO_SYSTEM_PROMPT", "compressContext", "encodeDense", "encodeVerbatim", "estimateTokens", "formatPrompt",
    "getSystemPromptHeader", "instructionFor", "isPlainTable", "wrapToolOutput"],
  "jdogo/experimental": ["context", "providers"],
};
for (const [spec, names] of Object.entries(subpaths)) {
  const mod = require(spec);
  assert.deepStrictEqual(Object.keys(mod).sort(), [...names].sort(), spec);
  for (const n of names) assert.notStrictEqual(mod[n], undefined, `${spec}.${n}`);
}

// Internals are not reachable through the package name
for (const deep of ["jdogo/dist/doc", "jdogo/dist/legible", "jdogo/doc"]) {
  assert.throws(() => require(deep), (e) => e.code === "ERR_PACKAGE_PATH_NOT_EXPORTED", deep);
}

// Errors are typed, and are still Errors
assert.throws(() => root.decode("{bad"), (e) => e instanceof root.DecodeError && e instanceof root.JDogoError && e instanceof Error && e.name === "DecodeError");
let deep = "leaf";
for (let i = 0; i < 70; i++) deep = [deep];
assert.throws(() => root.encode(deep), (e) => e instanceof root.LimitError);

console.log("✓ API surface: root core, five subpaths, internals hidden, typed errors");


// 3.0: encode() and optimize() take JSON data and refuse anything they would have to change.
{
  class Point { constructor() { this.x = 1; } }
  for (const v of [new Date(0), new Map(), new Set(), () => 1, Symbol("s"), new Uint8Array([1]), { toJSON() { return 1; } }, undefined]) {
    assert.throws(() => root.encode(v), (e) => e instanceof root.EncodeError && e instanceof root.JDogoError, String(typeof v));
    assert.throws(() => root.optimize(v), (e) => e instanceof root.EncodeError, String(typeof v));
  }
  assert.throws(() => root.encode([{ a: [1, { b: new Date(0) }] }]), /Date at \$\[0\]\["a"\]\[1\]\["b"\]/);
  assert.strictEqual(root.encode({ a: undefined, b: 1 }), root.encode({ b: 1 })); // left out, as JSON.stringify does
  assert.deepStrictEqual(root.decode(root.encode([1, undefined])), [1, null]);
  assert.deepStrictEqual(root.decode(root.encode(new Point())), { x: 1 });
  assert.strictEqual(root.encode(NaN), "null");
  // Integers beyond 2^53: decode() returns BigInt, and encode() and optimize() write them back exactly.
  const big = [{ id: 123456789012345678901234567890n, n: 9007199254740993n }, { id: 10n, n: -(2n ** 200n) }];
  const back = root.decode(root.encode(big));
  assert.deepStrictEqual(back, [{ id: 123456789012345678901234567890n, n: 9007199254740993n }, { id: 10, n: -(2n ** 200n) }]);
  assert.deepStrictEqual(root.decode(root.encode(back)), back);
  for (const rows of [big, Array.from({ length: 30 }, (_, i) => ({ id: 2n ** 70n + BigInt(i), city: "Berlin" }))]) {
    const res = root.optimize(rows);
    assert.deepStrictEqual(res.receipt.rejected, []);
    assert.deepStrictEqual(root.decode(res.text), root.decode(root.encode(rows)));
  }
  assert.strictEqual(root.optimize([{ a: 2n ** 64n }, { a: 1 }]).text.includes("18446744073709551616"), true);
  console.log("✓ encode takes JSON data; EncodeError for the rest");
}
