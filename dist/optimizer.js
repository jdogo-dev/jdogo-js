"use strict";
/**
 * AI Prompt and Token Optimizer for JDogo TypeScript SDK.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.JDOGO_LLM_INSTRUCTION = void 0;
exports.estimateTokens = estimateTokens;
exports.calculateSavings = calculateSavings;
exports.optimizePrompt = optimizePrompt;
const compact_1 = require("./compact");
const typed_1 = require("./typed");
exports.JDOGO_LLM_INSTRUCTION = "You are processing data formatted using JDogo (an ultra-compact tabular data format). " +
    "Lines starting with '@' denote field column headers separated by commas. " +
    "Subsequent rows contain values separated by '|'. Null values are represented by '~' or 'null'.";
function estimateTokens(text) {
    if (!text)
        return 0;
    return Math.max(1, Math.floor(text.length / 3.8));
}
function calculateSavings(jsonData, mode = "compact") {
    const jsonStr = typeof jsonData === "string" ? jsonData : JSON.stringify(jsonData);
    const obj = typeof jsonData === "string" ? JSON.parse(jsonData) : jsonData;
    const jdogoStr = mode === "compact" ? (0, compact_1.compactEncode)(obj) : (0, typed_1.typedEncode)(obj);
    const encoder = new TextEncoder();
    const jsonBytes = encoder.encode(jsonStr).length;
    const jdogoBytes = encoder.encode(jdogoStr).length;
    const jsonTokens = estimateTokens(jsonStr);
    const jdogoTokens = estimateTokens(jdogoStr);
    const byteReductionPct = Number((((jsonBytes - jdogoBytes) / Math.max(1, jsonBytes)) * 100).toFixed(2));
    const tokenReductionPct = Number((((jsonTokens - jdogoTokens) / Math.max(1, jsonTokens)) * 100).toFixed(2));
    return {
        jsonBytes,
        jdogoBytes,
        jsonTokens,
        jdogoTokens,
        byteReductionPct,
        tokenReductionPct,
        measurementMethod: "ESTIMATED_HEURISTIC",
        jdogoPayload: jdogoStr
    };
}
function optimizePrompt(prompt, data, placeholder = "{{data}}", includeInstruction = true, mode = "compact") {
    const jdogoStr = mode === "compact" ? (0, compact_1.compactEncode)(data) : (0, typed_1.typedEncode)(data);
    let formatted = prompt.replace(placeholder, jdogoStr);
    if (includeInstruction && !formatted.includes(exports.JDOGO_LLM_INSTRUCTION)) {
        formatted = `${exports.JDOGO_LLM_INSTRUCTION}\n\n${formatted}`;
    }
    return formatted;
}
