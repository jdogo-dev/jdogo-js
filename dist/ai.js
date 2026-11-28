"use strict";
/**
 * JDogo AI Prompt & Context Integration Module (TypeScript).
 * Provides zero-shot system prompts, tool call wrappers, and LLM context utilities.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.isGroupByQuery = exports.isNeedRows = exports.COMPUTE_ROUTING_INSTRUCTION = exports.COMPUTE_INSTRUCTION = exports.generateSchemaCard = exports.runCompute = exports.parseComputeAnswer = exports.formatRoutingPrompt = exports.formatComputePrompt = exports.STANDARD_JDOGO_SYSTEM_PROMPT = void 0;
exports.getSystemPromptHeader = getSystemPromptHeader;
exports.wrapToolOutput = wrapToolOutput;
exports.compressContext = compressContext;
exports.isCountQuestion = isCountQuestion;
exports.ground = ground;
exports.parseGroundedAnswer = parseGroundedAnswer;
exports.formatQueryPrompt = formatQueryPrompt;
exports.ask = ask;
const compact_1 = require("./compact");
const optimizer_1 = require("./optimizer");
const typed_1 = require("./typed");
const doc_1 = require("./doc");
const legible_1 = require("./legible");
const optimizer_2 = require("./optimizer");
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
function wrapToolOutput(data, maxTokens, mode = "auto", includeInstruction = true) {
    if (data === null || data === undefined) {
        return "~";
    }
    let encoded;
    if (mode === "auto" || mode === "legible") {
        encoded = (0, legible_1.encodeLegibleKeys)(data);
        if (includeInstruction && typeof data === "object") {
            const instr = (0, legible_1.instructionFor)(encoded);
            const rows = (0, legible_1.tableRows)(encoded);
            const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
            const head = instr ? `${instr}\n\n` : "";
            encoded = `${head}${label}${encoded}`;
        }
    }
    else if (mode === "doc") {
        encoded = (0, doc_1.encode)(data);
    }
    else if (mode === "typed") {
        encoded = (0, typed_1.typedEncode)(data);
    }
    else if (mode === "v1") {
        encoded = (0, compact_1.compactEncode)(data); // the old pipe format, only when asked for
    }
    else {
        encoded = (0, doc_1.encode)(data); // "compact": the lossless 2.x document
    }
    if (maxTokens && maxTokens > 0) {
        const est = (0, optimizer_2.estimateTokens)(encoded);
        if (est > maxTokens) {
            if (Array.isArray(data) && data.length > 1) {
                const ratio = Math.max(1, Math.floor(data.length * (maxTokens / est)));
                const truncated = data.slice(0, ratio);
                let subEnc;
                if (mode === "auto" || mode === "legible") {
                    subEnc = (0, legible_1.encodeLegibleKeys)(truncated);
                    if (includeInstruction) {
                        const instr = (0, legible_1.instructionFor)(subEnc);
                        const rows = (0, legible_1.tableRows)(subEnc);
                        const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
                        const head = instr ? `${instr}\n\n` : "";
                        subEnc = `${head}${label}${subEnc}`;
                    }
                }
                else if (mode === "doc") {
                    subEnc = (0, doc_1.encode)(truncated);
                }
                else if (mode === "typed") {
                    subEnc = (0, typed_1.typedEncode)(truncated);
                }
                else if (mode === "v1") {
                    subEnc = (0, compact_1.compactEncode)(truncated);
                }
                else {
                    subEnc = (0, doc_1.encode)(truncated);
                }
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
function compressContext(contextItems, mode = "auto") {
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
    if (mode === "auto" || mode === "legible") {
        const body = (0, legible_1.encodeLegibleKeys)(extracted);
        const instr = (0, legible_1.instructionFor)(body);
        const rows = (0, legible_1.tableRows)(body);
        const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
        const head = instr ? `${instr}\n\n` : "";
        return `${head}${label}${body}`;
    }
    let body;
    if (mode === "doc") {
        body = (0, doc_1.encode)(extracted);
    }
    else if (mode === "typed") {
        body = (0, typed_1.typedEncode)(extracted);
    }
    else if (mode === "v1") {
        return `${optimizer_1.JDOGO_LLM_INSTRUCTION}\n\n[CONTEXT DATA]:\n${(0, compact_1.compactEncode)(extracted)}`;
    }
    else {
        body = (0, doc_1.encode)(extracted);
    }
    return `${getSystemPromptHeader()}\n\n[CONTEXT DATA]:\n${body}`;
}
const COUNT_Q = /\bhow\s+many\b|^\s*count\b|\b(?:total\s+)?number\s+of\s+\w+s\b/i;
const NOT_COUNT = /\b(?:phone|account|order|serial|tracking|reference|invoice|version|street|house|room|seat|model|part|id)\s+number\b/i;
const ALREADY_LISTS = /\b(?:list|enumerate|which|ids?)\b/i;
const TRAILING = /\s*(?:respond|reply|answer)\s+with\s+only\b[^.?!]*[.?!]?\s*$/i;
function isCountQuestion(q) {
    return COUNT_Q.test(q) && !NOT_COUNT.test(q) && !ALREADY_LISTS.test(q);
}
function ground(q, idCol) {
    let qClean = q.replace(TRAILING, "").trimEnd();
    if (!qClean.endsWith("?") && !qClean.endsWith(".")) {
        qClean += "?";
    }
    return `${qClean} First list the ${idCol} of every matching row, separated by commas. Then write a final line exactly: Count: <number>`;
}
function parseGroundedAnswer(text) {
    const t = (text || "").replace(/[*`]/g, "");
    const countRegex = /\bcount\s*[:=]\s*(-?\d+)\b/gi;
    let m;
    let lastMatch = null;
    while ((m = countRegex.exec(t)) !== null) {
        lastMatch = m;
    }
    const count = lastMatch ? parseInt(lastMatch[1], 10) : null;
    const head = lastMatch ? t.slice(0, lastMatch.index) : t;
    const cleanedHead = head.replace(/^[A-Za-z][\w ]{0,40}:\s*/gm, "");
    const tokens = cleanedHead.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    const ids = tokens.filter((s) => s.length <= 64 && !s.replace(/^[ .:]+|[ .:]+$/g, "").includes(" "));
    return {
        count,
        ids,
        consistent: count !== null && count === new Set(ids).size,
    };
}
function findIdColumn(data, idColumn) {
    if (!Array.isArray(data) || data.length === 0 || typeof data[0] !== "object" || data[0] === null) {
        if (idColumn !== undefined && idColumn !== null) {
            throw new Error(`id_column '${idColumn}' not found in data`);
        }
        return null;
    }
    const row0 = data[0];
    const cols = Object.keys(row0);
    if (idColumn !== undefined && idColumn !== null) {
        if (!cols.includes(idColumn)) {
            throw new Error(`id_column '${idColumn}' not found in data`);
        }
        return idColumn;
    }
    for (const c of cols) {
        const cLower = c.toLowerCase();
        if (cLower === "id" || cLower.endsWith("_id") || c.endsWith("Id")) {
            let valid = true;
            const seen = new Set();
            for (const row of data) {
                const v = row[c];
                if (v === null || v === undefined || v === "" || (typeof v === "number" && isNaN(v))) {
                    valid = false;
                    break;
                }
                const s = String(v);
                if (seen.has(s)) {
                    valid = false;
                    break;
                }
                seen.add(s);
            }
            if (valid && seen.size === data.length) {
                return c;
            }
        }
    }
    return null;
}
function formatQueryPrompt(question, data, optionsOrMode = "auto", legacyGrounded) {
    let mode = "auto";
    let grounded = false;
    let idColumn;
    let groundMaxRows = 200;
    let plainCsv = false;
    if (typeof optionsOrMode === "string") {
        mode = optionsOrMode;
        if (legacyGrounded !== undefined)
            grounded = legacyGrounded;
    }
    else if (typeof optionsOrMode === "object" && optionsOrMode !== null) {
        if (optionsOrMode.mode)
            mode = optionsOrMode.mode;
        if (optionsOrMode.grounded !== undefined)
            grounded = optionsOrMode.grounded;
        if (optionsOrMode.idColumn)
            idColumn = optionsOrMode.idColumn;
        if (optionsOrMode.groundMaxRows !== undefined)
            groundMaxRows = optionsOrMode.groundMaxRows;
        if (optionsOrMode.plainCsv !== undefined)
            plainCsv = optionsOrMode.plainCsv;
    }
    // 1. Encode body (uses original question for legible key optimizations)
    let body;
    if (mode === "auto" || mode === "legible") {
        body = (typeof data === "object" && data !== null) ? (0, legible_1.encodeLegibleKeys)(data, question) : String(data);
    }
    else if (mode === "typed") {
        body = (typeof data === "object" && data !== null) ? (0, typed_1.typedEncode)(data) : String(data);
    }
    else if (mode === "doc") {
        body = (typeof data === "object" && data !== null) ? (0, doc_1.encode)(data) : String(data);
    }
    else if (mode === "v1") {
        body = (typeof data === "object" && data !== null) ? (0, compact_1.compactEncode)(data) : String(data);
    }
    else {
        body = (typeof data === "object" && data !== null) ? (0, doc_1.encode)(data) : String(data);
    }
    const rows = (0, legible_1.tableRows)(body);
    // 2. Check grounding eligibility
    let qToUse = question ? question.trim() : "";
    if (grounded && isCountQuestion(qToUse) && rows > 0 && rows <= groundMaxRows) {
        const chosenId = findIdColumn(data, idColumn);
        if (chosenId !== null) {
            qToUse = ground(qToUse, chosenId);
        }
    }
    else if (idColumn !== undefined && idColumn !== null && Array.isArray(data) && data.length > 0 && typeof data[0] === "object" && data[0] !== null) {
        if (!Object.keys(data[0]).includes(idColumn)) {
            throw new Error(`id_column '${idColumn}' not found in data`);
        }
    }
    // 3. Layout prompt with byte-identical data block
    if (mode === "auto" || mode === "legible") {
        if (plainCsv && (0, legible_1.isPlainTable)(body)) {
            return "Data:\n" + body.slice(1) + "\n\nQuestion: " + (qToUse || question);
        }
        return (0, legible_1.layoutCounted)((0, legible_1.instructionFor)(body), body, qToUse || question);
    }
    return `Data:\n${body}\n\nQuestion: ${qToUse || question}`;
}
const compute_1 = require("./compute");
Object.defineProperty(exports, "formatComputePrompt", { enumerable: true, get: function () { return compute_1.formatComputePrompt; } });
Object.defineProperty(exports, "formatRoutingPrompt", { enumerable: true, get: function () { return compute_1.formatRoutingPrompt; } });
Object.defineProperty(exports, "parseComputeAnswer", { enumerable: true, get: function () { return compute_1.parseComputeAnswer; } });
Object.defineProperty(exports, "runCompute", { enumerable: true, get: function () { return compute_1.runCompute; } });
Object.defineProperty(exports, "generateSchemaCard", { enumerable: true, get: function () { return compute_1.generateSchemaCard; } });
Object.defineProperty(exports, "COMPUTE_INSTRUCTION", { enumerable: true, get: function () { return compute_1.COMPUTE_INSTRUCTION; } });
Object.defineProperty(exports, "COMPUTE_ROUTING_INSTRUCTION", { enumerable: true, get: function () { return compute_1.COMPUTE_ROUTING_INSTRUCTION; } });
Object.defineProperty(exports, "isNeedRows", { enumerable: true, get: function () { return compute_1.isNeedRows; } });
Object.defineProperty(exports, "isGroupByQuery", { enumerable: true, get: function () { return compute_1.isGroupByQuery; } });
function verifyComputeResult(expr, data, compVal) {
    try {
        const list = Array.isArray(data) ? data : (typeof data === "object" && data !== null ? [data] : []);
        const query = (0, compute_1.parseExpression)(expr);
        if (query.agg instanceof compute_1.Ratio) {
            const r = query.agg;
            const numRows = list.filter((row) => !r.num.cond || (0, compute_1.evalCond)(r.num.cond, row));
            const numVal = numRows.length;
            const denVal = r.den && r.den.cond ? list.filter((row) => (0, compute_1.evalCond)(r.den.cond, row)).length : list.length;
            if (denVal === 0)
                return "mismatch: denominator is 0";
            const calc = (numVal / denVal) * (r.percent ? 100 : 1);
            if (typeof compVal === "number" && Math.abs(calc - compVal) < 1e-4)
                return "passed";
            return `mismatch: compute=${compVal}, recount=${calc}`;
        }
        const matching = list.filter((r) => !query.cond || (0, compute_1.evalCond)(query.cond, r));
        const aggName = query.agg.name;
        if (aggName === "count") {
            const recount = matching.length;
            if (typeof compVal === "number" && Math.abs(recount - compVal) < 1e-4)
                return "passed";
            return `mismatch: compute=${compVal}, recount=${recount}`;
        }
        const aggObj = query.agg instanceof compute_1.Agg ? query.agg : null;
        const path = aggObj && aggObj.path ? aggObj.path : [];
        if (aggName === "count_distinct") {
            const unique = new Set();
            for (const r of matching) {
                for (const v of (0, compute_1.collectAggregateValues)(r, path, query.cond)) {
                    if (v !== null && v !== undefined)
                        unique.add(`${typeof v}:${v}`);
                }
            }
            const recount = unique.size;
            if (typeof compVal === "number" && Math.abs(recount - compVal) < 1e-4)
                return "passed";
            return `mismatch: compute=${compVal}, recount=${recount}`;
        }
        if (["sum", "avg", "min", "max", "median"].includes(aggName)) {
            const vals = [];
            for (const r of matching) {
                for (const v of (0, compute_1.collectAggregateValues)(r, path, query.cond)) {
                    if (typeof v === "number")
                        vals.push(v);
                }
            }
            let recount = null;
            if (vals.length === 0) {
                recount = aggName === "sum" ? 0 : null;
            }
            else if (aggName === "sum") {
                recount = vals.reduce((a, b) => a + b, 0);
            }
            else if (aggName === "avg") {
                recount = vals.reduce((a, b) => a + b, 0) / vals.length;
            }
            else if (aggName === "min") {
                recount = Math.min(...vals);
            }
            else if (aggName === "max") {
                recount = Math.max(...vals);
            }
            else if (aggName === "median") {
                const sorted = [...vals].sort((a, b) => a - b);
                const mid = Math.floor(sorted.length / 2);
                recount = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
            }
            if (compVal === null && recount === null)
                return "passed";
            if (typeof compVal === "number" && typeof recount === "number") {
                if (Math.abs(compVal - recount) < 1e-4)
                    return "passed";
                return `mismatch: compute=${compVal}, recount=${recount}`;
            }
            if (compVal === recount)
                return "passed";
            return `mismatch: compute=${compVal}, recount=${recount}`;
        }
        return "passed";
    }
    catch (e) {
        return `check error: ${e.message || String(e)}`;
    }
}
function unpackLlmResponse(resp) {
    if (resp === null || resp === undefined) {
        return { content: "", tokens: null };
    }
    if (typeof resp === "string") {
        return { content: resp.trim(), tokens: null };
    }
    let content = "";
    let tokens = null;
    if (typeof resp === "object") {
        if (resp.content !== undefined && typeof resp.content === "string") {
            content = resp.content.trim();
        }
        else if (resp.text !== undefined && typeof resp.text === "string") {
            content = resp.text.trim();
        }
        else if (resp.answer !== undefined && typeof resp.answer === "string") {
            content = resp.answer.trim();
        }
        else if (Array.isArray(resp.choices) && resp.choices.length > 0 && resp.choices[0]?.message?.content) {
            content = String(resp.choices[0].message.content).trim();
        }
        else {
            content = String(resp).trim();
        }
        const rawTok = resp.tokens || resp.usage || resp.usage_metadata;
        if (typeof rawTok === "object" && rawTok !== null) {
            tokens = {};
            for (const [k, v] of Object.entries(rawTok)) {
                if (typeof v === "number") {
                    tokens[k] = v;
                }
            }
        }
        else if (typeof rawTok === "number") {
            tokens = { total_tokens: rawTok };
        }
    }
    else {
        content = String(resp).trim();
    }
    return { content, tokens };
}
function mergeTokens(t1, t2) {
    if (!t1 && !t2)
        return null;
    const merged = {};
    for (const t of [t1, t2]) {
        if (t) {
            for (const [k, v] of Object.entries(t)) {
                if (typeof v === "number") {
                    merged[k] = (merged[k] || 0) + v;
                }
            }
        }
    }
    return Object.keys(merged).length > 0 ? merged : null;
}
async function ask(question, data, llm, options) {
    const qClean = (question || "").trim();
    const fallbackEnabled = options?.fallbackEnabled !== false;
    const mode = options?.mode || "auto";
    const grounded = options?.grounded || false;
    const allowGroupBy = options?.allowGroupBy || false;
    // Step 1: Routing prompt with schema card
    const routingPrompt = (0, compute_1.formatRoutingPrompt)(qClean, data);
    const resp1 = await llm(routingPrompt);
    const { content: reply1, tokens: tokens1 } = unpackLlmResponse(resp1);
    // Check for NEED_ROWS
    if ((0, compute_1.isNeedRows)(reply1)) {
        if (!fallbackEnabled) {
            return {
                answer: null,
                route: "rows",
                expression: null,
                tokens: tokens1,
                fallbackUsed: false,
                fallbackReason: "need_rows",
                rawReply: reply1
            };
        }
        const fallbackPrompt = formatQueryPrompt(qClean, data, mode, grounded);
        const resp2 = await llm(fallbackPrompt);
        const { content: reply2, tokens: tokens2 } = unpackLlmResponse(resp2);
        return {
            answer: reply2,
            route: "rows",
            expression: null,
            tokens: mergeTokens(tokens1, tokens2),
            fallbackUsed: true,
            fallbackReason: "need_rows",
            rawReply: reply2
        };
    }
    // Check for valid compute expression
    const expr = (0, compute_1.parseComputeAnswer)(reply1);
    let fallbackReason = null;
    if (expr !== null) {
        if (!allowGroupBy && (0, compute_1.isGroupByQuery)(expr)) {
            fallbackReason = "group_by_disabled";
        }
        else {
            const compRes = (0, compute_1.runCompute)(expr, data);
            if (compRes.ok) {
                const chk = verifyComputeResult(expr, data, compRes.value);
                return {
                    answer: compRes.value,
                    route: "compute",
                    expression: expr,
                    tokens: tokens1,
                    fallbackUsed: false,
                    fallbackReason: null,
                    rawReply: reply1,
                    rowRefs: compRes.row_refs,
                    check: chk,
                    matchedRows: compRes.matched_rows
                };
            }
            fallbackReason = "execution_error";
        }
    }
    else {
        fallbackReason = "unparseable";
    }
    if (!fallbackEnabled) {
        return {
            answer: null,
            route: "compute",
            expression: expr,
            tokens: tokens1,
            fallbackUsed: false,
            fallbackReason,
            rawReply: reply1
        };
    }
    // Fallback to plain JDogo rows
    const fallbackPrompt = formatQueryPrompt(qClean, data, mode, grounded);
    const resp2 = await llm(fallbackPrompt);
    const { content: reply2, tokens: tokens2 } = unpackLlmResponse(resp2);
    return {
        answer: reply2,
        route: "rows",
        expression: expr,
        tokens: mergeTokens(tokens1, tokens2),
        fallbackUsed: true,
        fallbackReason,
        rawReply: reply2
    };
}
