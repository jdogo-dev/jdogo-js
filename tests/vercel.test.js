const assert = require("assert");
const { createJDogoStreamTransformer } = require("../dist/api/integrations");

async function runTest() {
  console.log("Running Vercel AI SDK and Web Streams Integration Test...");
  const transformer = createJDogoStreamTransformer();
  const writer = transformer.writable.getWriter();
  const reader = transformer.readable.getReader();

  const readPromise = (async () => {
    const results = [];
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      results.push(value);
    }
    return results;
  })();

  // Stream chunks as if from OpenAI/Anthropic/Vercel streaming response
  // A model's streamed JDogo table, split mid-row as tokens arrive
  await writer.write("@id,name,role\n1,Al");
  await writer.write("ice,ADMIN\n2,Bob,");
  await writer.write("USER\n");
  await writer.close();

  const results = await readPromise;

  assert.strictEqual(results.length, 2);
  assert.deepStrictEqual(results[0], { id: 1, name: "Alice", role: "ADMIN" });
  assert.deepStrictEqual(results[1], { id: 2, name: "Bob", role: "USER" });
  console.log("Vercel AI SDK integration test passed!");
}

runTest().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
