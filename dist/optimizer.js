"use strict";
/**
 * AI Prompt and Token Optimizer for JDogo TypeScript SDK.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.REASON_NO_LOSSLESS = exports.REASON_JSON_SMALLER = exports.REASON_INSTRUCTION = exports.REASON_FEWEST = exports.JDOGO_LLM_INSTRUCTION = void 0;
exports.estimateTokens = estimateTokens;
exports.calculateSavings = calculateSavings;
exports.optimizePrompt = optimizePrompt;
exports.optimize = optimize;
const compact_1 = require("./compact");
const typed_1 = require("./typed");
const doc_1 = require("./doc");
const legible_1 = require("./legible");
/** Describes the old 1.x pipe format. 2.x text is described by instructionFor(text); the helpers below use it unless mode is "v1". */
exports.JDOGO_LLM_INSTRUCTION = "You are processing data formatted using JDogo (an ultra-compact tabular data format). " +
    "Lines starting with '@' denote field column headers separated by commas. " +
    "Subsequent rows contain values separated by '|'. Null values are represented by '~' or 'null'.";
const PIECES = / ?[A-Za-z]+|\d+|[^\sA-Za-z\d]+|\s+/g;
/**
 * Token estimate without a tokenizer, within about 15% of o200k on JSON and JDogo.
 * Words count one token per 6 letters (a leading space joins the word), digits one per 3,
 * punctuation runs one per 4 characters (so JSON's '":"' is one), whitespace runs one.
 * Same rule as Python's approx_tokens.
 */
function estimateTokens(text) {
    if (!text)
        return 0;
    let n = 0;
    for (const m of text.matchAll(PIECES)) {
        const piece = m[0];
        const c = piece[piece.length - 1];
        if (/\s/.test(c))
            n += 1;
        else if (c >= "0" && c <= "9")
            n += Math.ceil(piece.length / 3);
        else if (/[A-Za-z]/.test(c))
            n += Math.ceil(piece.trim().length / 6);
        else
            n += Math.ceil(piece.length / 4);
    }
    return n;
}
/** The 2.x document for "compact", typed text for "typed", the old pipe format only for "v1". */
function encodeFor(data, mode) {
    if (mode === "typed")
        return (0, typed_1.typedEncode)(data);
    if (mode === "v1")
        return (0, compact_1.compactEncode)(data);
    if (mode !== "compact")
        throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, typed or v1`);
    return (0, doc_1.encode)(data);
}
function calculateSavings(jsonData, mode = "compact") {
    const jsonStr = typeof jsonData === "string" ? jsonData : JSON.stringify(jsonData);
    const obj = typeof jsonData === "string" ? JSON.parse(jsonData) : jsonData;
    const jdogoStr = encodeFor(obj, mode);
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
    const jdogoStr = encodeFor(data, mode);
    let formatted = prompt.replace(placeholder, jdogoStr);
    const instr = mode === "v1" ? exports.JDOGO_LLM_INSTRUCTION : (0, legible_1.instructionFor)(jdogoStr);
    if (includeInstruction && instr && !formatted.includes(instr)) {
        formatted = `${instr}\n\n${formatted}`;
    }
    return formatted;
}
exports.REASON_FEWEST = "fewest tokens";
exports.REASON_INSTRUCTION = "instruction costs more than it saves";
exports.REASON_JSON_SMALLER = "json has fewer tokens";
exports.REASON_NO_LOSSLESS = "no other format round-trips";
function sameValue(a, b) {
    if (a === b)
        return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object")
        return false;
    if (Array.isArray(a) !== Array.isArray(b))
        return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length)
        return false;
    for (let i = 0; i < ka.length; i++) {
        if (ka[i] !== kb[i] || !sameValue(a[ka[i]], b[ka[i]]))
            return false;
    }
    return true;
}
const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
/**
 * Return the cheaper of JDogo and JSON for sending data to a model, with a receipt.
 *
 * JDogo is charged its text plus the instruction a model needs to read it (instructionFor), so it is
 * chosen only when it costs fewer tokens overall; otherwise the result is compact JSON, which every
 * JDogo reader also accepts. JDogo is only offered if it decodes back to the data. Same fields and
 * reasons as Python's jdogo.optimize and Java's OptimizedPayload.receipt().
 */
function optimize(data, options = {}) {
    const mode = options.mode ?? "compact";
    if (mode !== "compact" && mode !== "readable" && mode !== "typed") {
        throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, readable or typed`);
    }
    const count = options.countTokens ?? estimateTokens;
    const tokenizer = options.countTokens ? `${options.tokenizer ?? "custom"} (measured)` : "estimated (within about 15%)";
    const name = mode === "typed" ? "jdogo-typed" : "jdogo";
    let t0 = now();
    const jsonText = JSON.stringify(data);
    if (jsonText === undefined)
        throw new Error("optimize: data must be a JSON value");
    const jsonMs = now() - t0;
    const jsonTokens = count(jsonText);
    let jdogoText = null;
    let jdogoMs = 0;
    try {
        t0 = now();
        const text = mode === "typed" ? (0, typed_1.typedEncode)(data) : mode === "readable" ? (0, legible_1.encodeLegibleKeys)(data) : (0, doc_1.encode)(data);
        jdogoMs = now() - t0;
        const back = mode === "typed" ? (0, typed_1.typedDecode)(text) : (0, doc_1.decode)(text);
        if (sameValue(back, JSON.parse(jsonText)))
            jdogoText = text;
    }
    catch {
        jdogoText = null;
    }
    const candidates = [];
    let jdogoTokens = 0;
    let instructionTokens = 0;
    if (jdogoText !== null) {
        jdogoTokens = count(jdogoText);
        instructionTokens = count((0, legible_1.instructionFor)(jdogoText));
        candidates.push({ format: name, tokens: jdogoTokens });
    }
    candidates.push({ format: "json", tokens: jsonTokens });
    let chosen = "json";
    let reason;
    let fallback = null;
    if (jdogoText === null) {
        reason = exports.REASON_NO_LOSSLESS;
        fallback = "json";
    }
    else if (jdogoTokens + instructionTokens < jsonTokens) {
        chosen = name;
        reason = exports.REASON_FEWEST;
    }
    else {
        reason = jdogoTokens < jsonTokens ? exports.REASON_INSTRUCTION : exports.REASON_JSON_SMALLER;
    }
    const saved = chosen === "json" ? 0 : jsonTokens - jdogoTokens - instructionTokens;
    return {
        text: chosen === "json" ? jsonText : jdogoText,
        receipt: {
            chosen,
            reason,
            tokenizer,
            candidates,
            instructionTokens,
            savedTokens: saved,
            savedPercent: jsonTokens ? Math.round((saved * 1000) / jsonTokens) / 10 : 0,
            fallback,
            encodeMs: Math.round((chosen === "json" ? jsonMs : jdogoMs) * 100) / 100,
        },
    };
}
