// 3.0: the package root is the stable core; everything else is in a subpath that states its stability.
const assert = require("assert");


const root = require("jdogo"); // self-reference through package.json "exports"
assert.deepStrictEqual(Object.keys(root).sort(), [
  "DecodeError", "JDogoError", "LimitError", "MAX_DEPTH", "VERSION",
  "ask", "decode", "encode", "onReceipt", "optimize",
].sort());
assert.strictEqual(root.VERSION, require("../package.json").version);

const subpaths = {
  "jdogo/stream": ["StreamReader", "StreamWriter", "iterDecode"],
  "jdogo/integrations": ["APPLICATION_JDOGO", "compressDocuments", "createJDogoStreamTransformer", "createJDogoTool",
    "expressMiddleware", "formatBody", "httpResponse", "isJDogoMediaType", "parseBody"],
  "jdogo/compute": ["COMPUTE_INSTRUCTION", "COMPUTE_ROUTING_INSTRUCTION", "formatComputePrompt", "formatQueryPrompt",
    "formatRoutingPrompt", "ground", "isCountQuestion", "isGroupByQuery", "isNeedRows", "parseComputeAnswer",
    "parseGroundedAnswer", "runCompute", "schemaCard", "verifyResult"],
  "jdogo/prompt": ["STANDARD_JDOGO_SYSTEM_PROMPT", "compressContext", "encodeDense", "estimateTokens", "formatPrompt",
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

