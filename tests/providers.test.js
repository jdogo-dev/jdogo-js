const assert = require("assert");
const { providers: pv, parse } = require("../dist/index.js");

const ROWS = [1, 2, 3, 4, 5].map((i) => ({ id: i, sku: `SKU-${i}`, status: "open" }));
const tools = {
  search: async ({ status }) => ROWS.filter((r) => r.status === status),
  broken: () => { throw new Error("db down"); },
};

(async () => {
  const oa = await pv.runOpenAIToolCalls({ tool_calls: [
    { id: "call_1", function: { name: "search", arguments: '{"status":"open"}' } },
    { id: "call_2", function: { name: "broken", arguments: "{}" } }] }, tools);
  assert.strictEqual(oa[0].role, "tool");
  assert.strictEqual(oa[0].tool_call_id, "call_1");
  assert.deepStrictEqual(parse(oa[0].content), ROWS);
  assert.ok(oa[0].content.length < JSON.stringify(ROWS).length);
  assert.match(oa[1].content, /db down/);

  const an = await pv.runAnthropicToolUses([
    { type: "text", text: "Let me look." },
    { type: "tool_use", id: "toolu_1", name: "search", input: { status: "open" } },
    { type: "tool_use", id: "toolu_2", name: "missing", input: {} }], tools);
  assert.strictEqual(an.role, "user");
  assert.strictEqual(an.content.length, 2);
  assert.deepStrictEqual(parse(an.content[0].content), ROWS);
  assert.strictEqual(an.content[0].is_error, undefined);
  assert.strictEqual(an.content[1].is_error, true);
  assert.strictEqual(pv.compactResult("plain"), "plain");
  console.log("OpenAI and Anthropic tool-result helpers pass.");
})().catch((e) => { console.error(e); process.exit(1); });
