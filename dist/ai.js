"use strict";
/**
 * JDogo AI Prompt & Context Integration Module (TypeScript).
 * Provides zero-shot system prompts, tool call wrappers, and LLM context utilities.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.STANDARD_JDOGO_SYSTEM_PROMPT = void 0;
exports.getSystemPromptHeader = getSystemPromptHeader;
exports.wrapToolOutput = wrapToolOutput;
exports.compressContext = compressContext;
const compact_1 = require("./compact");
const typed_1 = require("./typed");
const optimizer_1 = require("./optimizer");
exports.STANDARD_JDOGO_SYSTEM_PROMPT = `# FORMAT SPECIFICATION: JDOGO
To maximize bandwidth and token efficiency, structured data is communicated using the JDogo serialization format.
- Tabular collections begin with an '@' header row naming column keys: @col1,col2,col3
- Subsequent data rows provide values separated by pipe delimiters: val1|val2|val3
- Complex nested objects or lists use bracketed sub-tuples [key:val,key2:val2] or standard delimiters.
- Null values are represented as ~ or null.
- Escapes: literal pipes \\| and newlines \\n.
When responding with structured tabular datasets, emit strictly formatted JDogo without markdown fences unless specifically requested.`;
function getSystemPromptHeader() {
    return exports.STANDARD_JDOGO_SYSTEM_PROMPT.trim();
}
function wrapToolOutput(data, maxTokens, mode = "compact") {
    if (data === null || data === undefined) {
        return "~";
    }
    let encoded = mode === "typed" ? (0, typed_1.typedEncode)(data) : (0, compact_1.compactEncode)(data);
    if (maxTokens && maxTokens > 0) {
        const est = (0, optimizer_1.estimateTokens)(encoded);
        if (est > maxTokens) {
            if (Array.isArray(data) && data.length > 1) {
                const ratio = Math.max(1, Math.floor(data.length * (maxTokens / est)));
                const truncated = data.slice(0, ratio);
                const subEnc = mode === "typed" ? (0, typed_1.typedEncode)(truncated) : (0, compact_1.compactEncode)(truncated);
                return `${subEnc}\n# [TRUNCATED: Showing ${ratio} of ${data.length} records due to token limit]`;
            }
            else {
                const charLimit = Math.floor(maxTokens * 3.8);
                return encoded.slice(0, charLimit) + "\n# [TRUNCATED: Exceeded token limit]";
            }
        }
    }
    return encoded;
}
function compressContext(contextItems, mode = "compact") {
    if (!contextItems || contextItems.length === 0) {
        return "";
    }
    const extracted = contextItems.map((item) => {
        if (typeof item === "object" && item !== null) {
            if ("pageContent" in item) {
                const d = {
                    content: item.pageContent
                };
                if ("metadata" in item && typeof item.metadata === "object") {
                    Object.assign(d, item.metadata);
                }
                return d;
            }
            return item;
        }
        return { text: String(item) };
    });
    const body = mode === "typed" ? (0, typed_1.typedEncode)(extracted) : (0, compact_1.compactEncode)(extracted);
    return `${getSystemPromptHeader()}\n\n[CONTEXT DATA]:\n${body}`;
}
