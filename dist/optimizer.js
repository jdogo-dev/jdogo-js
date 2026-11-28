"use strict";
/**
 * AI Prompt and Token Optimizer for JDogo TypeScript SDK.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.JDOGO_LLM_INSTRUCTION = void 0;
exports.estimateTokens = estimateTokens;
exports.calculateSavings = calculateSavings;
exports.optimizePrompt = optimizePrompt;
exports._encodeToon = _encodeToon;
exports.optimize = optimize;
const compact_1 = require("./compact");
const typed_1 = require("./typed");
const doc_1 = require("./doc");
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
function _encodeToon(data) {
    if (data === null || data === undefined)
        return "null";
    if (Array.isArray(data)) {
        if (data.length === 0)
            return "[0]{}:";
        const first = data[0];
        if (first !== null && typeof first === "object" && !Array.isArray(first)) {
            const keys = Object.keys(first);
            const lines = [`[${data.length}]{${keys.join(",")}}:`];
            for (const item of data) {
                if (item === null || typeof item !== "object") {
                    lines.push("  null");
                    continue;
                }
                const rowVals = [];
                for (const k of keys) {
                    const v = item[k];
                    if (v === null || v === undefined) {
                        rowVals.push("null");
                    }
                    else if (typeof v === "boolean") {
                        rowVals.push(v ? "true" : "false");
                    }
                    else if (typeof v === "number") {
                        rowVals.push(String(v));
                    }
                    else {
                        const s = String(v);
                        if (s.includes(",") || s.includes(":") || s.includes("\n") || s.includes(" ") || s.includes("{") || s.includes("[")) {
                            rowVals.push(`"${s}"`);
                        }
                        else {
                            rowVals.push(s);
                        }
                    }
                }
                lines.push("  " + rowVals.join(","));
            }
            return lines.join("\n");
        }
        else {
            return `[${data.length}]: ` + data.map(x => x === null || x === undefined ? "null" : String(x)).join(", ");
        }
    }
    if (typeof data === "object") {
        const keys = Object.keys(data);
        if (keys.length === 0)
            return "{}";
        const lines = [];
        for (const k of keys) {
            const v = data[k];
            if (v === null || v === undefined) {
                lines.push(`${k}: null`);
            }
            else if (typeof v === "boolean") {
                lines.push(`${k}: ${v ? "true" : "false"}`);
            }
            else if (typeof v === "number") {
                lines.push(`${k}: ${v}`);
            }
            else {
                const s = String(v);
                if (s.includes(",") || s.includes(":") || s.includes("\n") || s.includes(" ") || s.includes("{") || s.includes("[")) {
                    lines.push(`${k}: "${s}"`);
                }
                else {
                    lines.push(`${k}: ${s}`);
                }
            }
        }
        return lines.join("\n");
    }
    return String(data);
}
function optimize(data, options = {}) {
    const start = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    const instTokens = options.instructionTokens !== undefined ? options.instructionTokens : 41;
    const mode = options.mode || "compact";
    // JSON baseline
    let jsonText = "";
    try {
        jsonText = JSON.stringify(data);
    }
    catch {
        jsonText = String(data);
    }
    const jsonTokens = estimateTokens(jsonText);
    // JDogo encoding
    let jdogoText = "";
    try {
        if (mode === "typed") {
            jdogoText = (0, typed_1.typedEncode)(data);
        }
        else if (mode === "v1") {
            jdogoText = (0, compact_1.compactEncode)(data);
        }
        else {
            // lossless doc encode
            jdogoText = (0, doc_1.encode)(data);
        }
    }
    catch {
        jdogoText = jsonText;
    }
    const jdogoTokens = estimateTokens(jdogoText);
    // TOON encoding
    let toonText = "";
    try {
        toonText = _encodeToon(data);
    }
    catch {
        toonText = jsonText;
    }
    const toonTokens = estimateTokens(toonText);
    const candidates = [
        { format: "jdogo", tokens: jdogoTokens },
        { format: "toon", tokens: toonTokens },
        { format: "json", tokens: jsonTokens }
    ];
    let isTiny = false;
    if (data === null || data === undefined) {
        isTiny = true;
    }
    else if (Array.isArray(data)) {
        if (data.length <= 1)
            isTiny = true;
    }
    else if (typeof data === "object") {
        const keys = Object.keys(data);
        if (keys.length <= 2 && !Object.values(data).some(v => typeof v === "object" && v !== null)) {
            isTiny = true;
        }
    }
    else {
        isTiny = true;
    }
    let chosen = "jdogo";
    let reason = "fewest tokens";
    let chosenText = jdogoText;
    let savedTokens = 0;
    let savedPercent = 0.0;
    let instTok = 0;
    if (isTiny) {
        chosen = "json";
        reason = "tiny payload (overhead exceeds data savings)";
        chosenText = jsonText;
        savedTokens = 0;
        savedPercent = 0.0;
        instTok = 0;
    }
    else if (jdogoTokens < jsonTokens && jdogoTokens <= toonTokens) {
        chosen = "jdogo";
        reason = "fewest tokens";
        chosenText = jdogoText;
        savedTokens = Math.max(0, jsonTokens - jdogoTokens);
        savedPercent = Number(((savedTokens / Math.max(1, jsonTokens)) * 100).toFixed(1));
        instTok = instTokens;
    }
    else if (toonTokens < jdogoTokens && toonTokens < jsonTokens) {
        chosen = "toon";
        reason = "fewest tokens";
        chosenText = toonText;
        savedTokens = Math.max(0, jsonTokens - toonTokens);
        savedPercent = Number(((savedTokens / Math.max(1, jsonTokens)) * 100).toFixed(1));
        instTok = 0;
    }
    else {
        chosen = "json";
        reason = "json has fewer tokens";
        chosenText = jsonText;
        savedTokens = 0;
        savedPercent = 0.0;
        instTok = 0;
    }
    const end = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    const encodeMs = Number((end - start).toFixed(2));
    return {
        text: chosenText,
        receipt: {
            chosen,
            reason,
            tokenizer: "estimated",
            candidates,
            instructionTokens: instTok,
            savedTokens,
            savedPercent,
            fallback: null,
            encodeMs
        }
    };
}
