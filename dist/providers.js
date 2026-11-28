"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TOOL_FORMAT_NOTE = void 0;
exports.compactResult = compactResult;
exports.openAIToolMessage = openAIToolMessage;
exports.anthropicToolResult = anthropicToolResult;
exports.runOpenAIToolCalls = runOpenAIToolCalls;
exports.runAnthropicToolUses = runAnthropicToolUses;
/**
 * Tool results for the OpenAI and Anthropic SDKs, written as JDogo.
 *
 * Run the tools a model asked for and get back the exact messages each SDK expects, with every result
 * compacted. Works with the SDK objects or plain objects; no SDK is imported.
 *
 *   // OpenAI Chat Completions
 *   const msg = reply.choices[0].message;
 *   messages.push(msg, ...(await providers.runOpenAIToolCalls(msg, { search_orders })));
 *
 *   // Anthropic Messages
 *   messages.push({ role: "assistant", content: reply.content });
 *   messages.push(await providers.runAnthropicToolUses(reply.content, { search_orders }));
 *
 * Put TOOL_FORMAT_NOTE in the system prompt once, so the model knows how to read the results.
 */
const doc_1 = require("./doc");
exports.TOOL_FORMAT_NOTE = "Tool results may be JDogo: a line starting with @ names the fields, and each line after it is one " +
    "row of values in that order. ~ is null, an empty cell means the field is absent, ^ repeats the value " +
    "above, and quoted text is a JSON string.";
/** The tool result as text: strings pass through; other values become JDogo, or JSON when that is shorter. */
function compactResult(result) {
    if (typeof result === "string")
        return result;
    const text = (0, doc_1.encode)(result);
    const json = JSON.stringify(result);
    return json !== undefined && json.length < text.length ? json : text;
}
function openAIToolMessage(toolCallId, result) {
    return { role: "tool", tool_call_id: toolCallId, content: compactResult(result) };
}
function anthropicToolResult(toolUseId, result, isError = false) {
    const block = { type: "tool_result", tool_use_id: toolUseId, content: compactResult(result) };
    if (isError)
        block.is_error = true;
    return block;
}
async function call(tools, name, args) {
    const fn = tools[name];
    if (!fn)
        throw new Error(`No tool named ${name}`);
    return await fn(args);
}
const errText = (e) => `Error: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`;
/** Runs every tool call in an assistant message; one role "tool" message per call. Errors become content. */
async function runOpenAIToolCalls(message, tools) {
    const out = [];
    for (const c of message?.tool_calls ?? []) {
        let result;
        try {
            const raw = c.function?.arguments ?? "{}";
            result = await call(tools, c.function?.name, typeof raw === "string" ? JSON.parse(raw) : raw);
        }
        catch (e) {
            result = errText(e);
        }
        out.push(openAIToolMessage(c.id, result));
    }
    return out;
}
/** Runs every tool_use block; returns the user message that carries the tool_result blocks. */
async function runAnthropicToolUses(content, tools) {
    const blocks = [];
    for (const b of content ?? []) {
        if (b?.type !== "tool_use")
            continue;
        try {
            blocks.push(anthropicToolResult(b.id, await call(tools, b.name, b.input ?? {})));
        }
        catch (e) {
            blocks.push(anthropicToolResult(b.id, errText(e), true));
        }
    }
    return { role: "user", content: blocks };
}
