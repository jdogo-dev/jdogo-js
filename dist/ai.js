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
const doc_1 = require("./doc");
const legible_1 = require("./legible");
const optimizer_1 = require("./optimizer");
exports.STANDARD_JDOGO_SYSTEM_PROMPT = `# FORMAT SPECIFICATION: JDOGO 2.1
To maximize bandwidth and token efficiency, structured data is communicated using the JDogo serialization format.
- Tabular collections begin with an '@' header row naming column keys: @col1,col2,col3
- Subsequent data rows provide comma-separated values: val1,val2,val3
- Affixes: col^prefix or col$suffix denote shared text prepended or appended to column values.
- Constants: col=value denotes a constant column omitted from individual rows.
- Complex nested objects or lists use bracketed sub-tuples (a,b) or [sub1;sub2].
- Null values are represented as ~.
When responding with structured tabular datasets, emit strictly formatted JDogo without markdown fences unless specifically requested.`;
function getSystemPromptHeader() {
    return exports.STANDARD_JDOGO_SYSTEM_PROMPT.trim();
}
function wrapToolOutput(data, maxTokens, mode = "compact") {
    if (data === null || data === undefined) {
        return "~";
    }
    let encoded;
    if (mode === "auto" || mode === "legible") {
        encoded = (0, legible_1.encodeLegibleKeys)(data);
    }
    else if (mode === "doc") {
        encoded = (0, doc_1.encode)(data);
    }
    else if (mode === "typed") {
        encoded = (0, typed_1.typedEncode)(data);
    }
    else {
        encoded = (0, compact_1.compactEncode)(data);
    }
    if (maxTokens && maxTokens > 0) {
        const est = (0, optimizer_1.estimateTokens)(encoded);
        if (est > maxTokens) {
            if (Array.isArray(data) && data.length > 1) {
                const ratio = Math.max(1, Math.floor(data.length * (maxTokens / est)));
                const truncated = data.slice(0, ratio);
                const subEnc = (mode === "auto" || mode === "legible") ? (0, legible_1.encodeLegibleKeys)(truncated) :
                    mode === "doc" ? (0, doc_1.encode)(truncated) :
                        mode === "typed" ? (0, typed_1.typedEncode)(truncated) : (0, compact_1.compactEncode)(truncated);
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
    let body;
    if (mode === "auto" || mode === "legible") {
        body = (0, legible_1.encodeLegibleKeys)(extracted);
    }
    else if (mode === "doc") {
        body = (0, doc_1.encode)(extracted);
    }
    else if (mode === "typed") {
        body = (0, typed_1.typedEncode)(extracted);
    }
    else {
        body = (0, compact_1.compactEncode)(extracted);
    }
    return `${getSystemPromptHeader()}\n\n[CONTEXT DATA]:\n${body}`;
}
