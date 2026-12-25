/**
 * JDogo AI Prompt & Context Integration Module (TypeScript).
 * Provides zero-shot system prompts, tool call wrappers, and LLM context utilities.
 */

import { typedEncode } from "./typed";
import { encode as docEncode } from "./doc";
import { encodeLegibleKeys, instructionFor, tableRows, layoutCounted, isPlainTable } from "./legible";
import { estimateTokens } from "./optimizer";

export const STANDARD_JDOGO_SYSTEM_PROMPT = `# FORMAT SPECIFICATION: JDOGO 2.1
To maximize bandwidth and token efficiency, structured data is communicated using the JDogo serialization format.
- Tabular collections begin with an '@' header row naming column keys: @col1,col2,col3
- Subsequent data rows provide comma-separated values: val1,val2,val3
- Affixes: col^prefix or col$suffix denote shared text prepended or appended to column values.
- Constants: col=value denotes a constant column omitted from individual rows.
- Complex nested objects or lists use bracketed sub-tuples (a,b) or [sub1;sub2].
- Null values are represented as ~.
When responding with structured tabular datasets, emit strictly formatted JDogo without markdown fences unless specifically requested.`;

/** How the prompt helpers write data: "auto" / "legible" (the measured prompt layout), "compact" / "doc" (the document) or "typed". */
export type PromptMode = "compact" | "auto" | "legible" | "doc" | "typed";

const PROMPT_MODES = new Set(["compact", "auto", "legible", "doc", "typed"]);

function checkPromptMode(mode: string): void {
  if (!PROMPT_MODES.has(mode)) throw new Error(`unknown mode ${JSON.stringify(mode)}: use auto, legible, compact or typed`);
}

export function getSystemPromptHeader(): string {
  return STANDARD_JDOGO_SYSTEM_PROMPT.trim();
}

export function wrapToolOutput(
  data: unknown,
  maxTokens?: number,
  mode: PromptMode = "auto",
  includeInstruction: boolean = true
): string {
  checkPromptMode(mode);
  if (data === null || data === undefined) {
    return "~";
  }

  let encoded: string;
  if (mode === "auto" || mode === "legible") {
    encoded = encodeLegibleKeys(data);
    if (includeInstruction && typeof data === "object") {
      const instr = instructionFor(encoded);
      const rows = tableRows(encoded);
      const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
      const head = instr ? `${instr}\n\n` : "";
      encoded = `${head}${label}${encoded}`;
    }
  } else if (mode === "doc") {
    encoded = docEncode(data);
  } else if (mode === "typed") {
    encoded = typedEncode(data);
  } else {
    encoded = docEncode(data); // "compact": the lossless document
  }

  if (maxTokens && maxTokens > 0) {
    const est = estimateTokens(encoded);
    if (est > maxTokens) {
      if (Array.isArray(data) && data.length > 1) {
        const ratio = Math.max(1, Math.floor(data.length * (maxTokens / est)));
        const truncated = data.slice(0, ratio);
        let subEnc: string;
        if (mode === "auto" || mode === "legible") {
          subEnc = encodeLegibleKeys(truncated);
          if (includeInstruction) {
            const instr = instructionFor(subEnc);
            const rows = tableRows(subEnc);
            const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
            const head = instr ? `${instr}\n\n` : "";
            subEnc = `${head}${label}${subEnc}`;
          }
        } else if (mode === "doc") {
          subEnc = docEncode(truncated);
        } else if (mode === "typed") {
          subEnc = typedEncode(truncated);
        } else {
          subEnc = docEncode(truncated);
        }
        return `${subEnc}\n# [TRUNCATED: Showing ${ratio} of ${data.length} records due to token limit]`;
      } else {
        const charLimit = Math.floor(maxTokens * 3.8);
        return encoded.slice(0, charLimit) + "\n# [TRUNCATED: Exceeded token limit]";
      }
    }
  }

  return encoded;
}

export function compressContext(
  contextItems: unknown[],
  mode: PromptMode = "auto"
): string {
  checkPromptMode(mode);
  if (!contextItems || contextItems.length === 0) {
    return "";
  }

  const extracted = contextItems.map((item) => {
    if (typeof item === "object" && item !== null) {
      if ("pageContent" in item) {
        const d: Record<string, unknown> = {
          content: (item as { pageContent: unknown }).pageContent
        };
        if ("metadata" in item && typeof (item as { metadata: unknown }).metadata === "object") {
          Object.assign(d, (item as { metadata: Record<string, unknown> }).metadata);
        }
        return d;
      }
      return item;
    }
    return { text: String(item) };
  });

  if (mode === "auto" || mode === "legible") {
    const body = encodeLegibleKeys(extracted);
    const instr = instructionFor(body);
    const rows = tableRows(body);
    const label = rows > 0 ? `Data (${rows} ${rows === 1 ? "row" : "rows"}):\n` : "Data:\n";
    const head = instr ? `${instr}\n\n` : "";
    return `${head}${label}${body}`;
  }

  let body: string;
  if (mode === "doc") {
    body = docEncode(extracted);
  } else if (mode === "typed") {
    body = typedEncode(extracted);
  } else {
    body = docEncode(extracted);
  }
  return `${getSystemPromptHeader()}\n\n[CONTEXT DATA]:\n${body}`;
}

const COUNT_Q = /\bhow\s+many\b|^\s*count\b|\b(?:total\s+)?number\s+of\s+\w+s\b/i;
const NOT_COUNT = /\b(?:phone|account|order|serial|tracking|reference|invoice|version|street|house|room|seat|model|part|id)\s+number\b/i;
const ALREADY_LISTS = /\b(?:list|enumerate|which|ids?)\b/i;
const TRAILING = /(?:respond|reply|answer)\s+with\s+only\b[^.?!]*(?:[.?!]\s*)?$/i;

export function isCountQuestion(q: string): boolean {
  return COUNT_Q.test(q) && !NOT_COUNT.test(q) && !ALREADY_LISTS.test(q);
}

export function ground(q: string, idCol: string): string {
  let qClean = q.replace(TRAILING, "").trimEnd();
  if (!qClean.endsWith("?") && !qClean.endsWith(".")) {
    qClean += "?";
  }
  return `${qClean} First list the ${idCol} of every matching row, separated by commas. Then write a final line exactly: Count: <number>`;
}

export function parseGroundedAnswer(text: string): { count: number | null; ids: string[]; consistent: boolean } {
  const t = (text || "").replace(/[*`]/g, "");
  const countRegex = /\bcount\s*[:=]\s*(-?\d+)\b/gi;
  let m: RegExpExecArray | null;
  let lastMatch: RegExpExecArray | null = null;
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

function findIdColumn(data: unknown, idColumn?: string): string | null {
  if (!Array.isArray(data) || data.length === 0 || typeof data[0] !== "object" || data[0] === null) {
    if (idColumn !== undefined && idColumn !== null) {
      throw new Error(`id_column '${idColumn}' not found in data`);
    }
    return null;
  }
  const row0 = data[0] as Record<string, unknown>;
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
      const seen = new Set<string>();
      for (const row of data as Record<string, unknown>[]) {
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

export interface QueryPromptOptions {
  mode?: PromptMode;
  grounded?: boolean;
  idColumn?: string;
  groundMaxRows?: number;
  plainCsv?: boolean;
  /** Number the rows of tables of 20+ rows (on by default; helps small models count, 5-10% more tokens). */
  numberRows?: boolean;
}

export function formatQueryPrompt(
  question: string,
  data: unknown,
  optionsOrMode: QueryPromptOptions | PromptMode = "auto",
  legacyGrounded?: boolean
): string {
  let mode: PromptMode = "auto";
  let grounded = false;
  let idColumn: string | undefined;
  let groundMaxRows = 200;
  let plainCsv = false;
  let numberRows = true;

  if (typeof optionsOrMode === "string") {
    mode = optionsOrMode;
    if (legacyGrounded !== undefined) grounded = legacyGrounded;
  } else if (typeof optionsOrMode === "object" && optionsOrMode !== null) {
    if (optionsOrMode.mode) mode = optionsOrMode.mode;
    if (optionsOrMode.grounded !== undefined) grounded = optionsOrMode.grounded;
    if (optionsOrMode.idColumn) idColumn = optionsOrMode.idColumn;
    if (optionsOrMode.groundMaxRows !== undefined) groundMaxRows = optionsOrMode.groundMaxRows;
    if (optionsOrMode.plainCsv !== undefined) plainCsv = optionsOrMode.plainCsv;
    if (optionsOrMode.numberRows !== undefined) numberRows = optionsOrMode.numberRows;
  }

  checkPromptMode(mode);
  // 1. Encode body (uses original question for legible key optimizations)
  let body: string;
  if (mode === "auto" || mode === "legible") {
    body = (typeof data === "object" && data !== null) ? encodeLegibleKeys(data, question) : String(data);
  } else if (mode === "typed") {
    body = (typeof data === "object" && data !== null) ? typedEncode(data) : String(data);
  } else if (mode === "doc") {
    body = (typeof data === "object" && data !== null) ? docEncode(data) : String(data);
  } else {
    body = (typeof data === "object" && data !== null) ? docEncode(data) : String(data);
  }

  const rows = tableRows(body);

  // 2. Check grounding eligibility
  let qToUse = question ? question.trim() : "";
  if (grounded && isCountQuestion(qToUse) && rows > 0 && rows <= groundMaxRows) {
    const chosenId = findIdColumn(data, idColumn);
    if (chosenId !== null) {
      qToUse = ground(qToUse, chosenId);
    }
  } else if (idColumn !== undefined && idColumn !== null && Array.isArray(data) && data.length > 0 && typeof data[0] === "object" && data[0] !== null) {
    if (!Object.keys(data[0]).includes(idColumn)) {
      throw new Error(`id_column '${idColumn}' not found in data`);
    }
  }

  // 3. Layout prompt with byte-identical data block
  if (mode === "auto" || mode === "legible") {
    if (plainCsv && isPlainTable(body)) {
      return "Data:\n" + body.slice(1) + "\n\nQuestion: " + (qToUse || question);
    }
    return layoutCounted(instructionFor(body), body, qToUse || question, numberRows);
  }
  return `Data:\n${body}\n\nQuestion: ${qToUse || question}`;
}



import {
  formatComputePrompt,
  formatRoutingPrompt,
  parseComputeAnswer,
  runCompute,
  generateSchemaCard,
  ComputeResult,
  COMPUTE_INSTRUCTION,
  COMPUTE_ROUTING_INSTRUCTION,
  isNeedRows,
  isGroupByQuery,
  verifyResult
} from "./compute";

export {
  formatComputePrompt,
  formatRoutingPrompt,
  parseComputeAnswer,
  runCompute,
  generateSchemaCard,
  ComputeResult,
  COMPUTE_INSTRUCTION,
  COMPUTE_ROUTING_INSTRUCTION,
  isNeedRows,
  isGroupByQuery
};

export interface AskTokens {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  [key: string]: number | undefined;
}

export interface AskResult {
  answer: any;
  route: "compute" | "rows";
  expression: string | null;
  tokens: AskTokens | null;
  fallbackUsed: boolean;
  fallbackReason: "need_rows" | "unparseable" | "execution_error" | "group_by_disabled" | null;
  rawReply: string | null;
  rowRefs?: any[] | null;
  check?: string | null;
  matchedRows?: number | null;
}

function verifyComputeResult(expr: string, data: unknown, compVal: any): string {
  // The independent check reported as AskResult.check; see verifyResult in compute.ts
  return verifyResult(expr, data, compVal);
}

export type AskLlmCallable = (prompt: string) => Promise<any> | any;

export interface AskOptions {
  /** Let the model read the rows when it cannot write an expression (default true). */
  fallbackEnabled?: boolean;
  /** How rows are written when the model reads them (default "auto"). */
  mode?: PromptMode;
  /** Ask count questions with the ids listed first (default false). */
  grounded?: boolean;
  /** Allow group-by, top N, rank, percent and median expressions (default false). */
  allowGroupBy?: boolean;
}

function unpackLlmResponse(resp: any): { content: string; tokens: AskTokens | null } {
  if (resp === null || resp === undefined) {
    return { content: "", tokens: null };
  }
  if (typeof resp === "string") {
    return { content: resp.trim(), tokens: null };
  }
  let content = "";
  let tokens: AskTokens | null = null;
  if (typeof resp === "object") {
    if (resp.content !== undefined && typeof resp.content === "string") {
      content = resp.content.trim();
    } else if (resp.text !== undefined && typeof resp.text === "string") {
      content = resp.text.trim();
    } else if (resp.answer !== undefined && typeof resp.answer === "string") {
      content = resp.answer.trim();
    } else if (Array.isArray(resp.choices) && resp.choices.length > 0 && resp.choices[0]?.message?.content) {
      content = String(resp.choices[0].message.content).trim();
    } else {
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
    } else if (typeof rawTok === "number") {
      tokens = { total_tokens: rawTok };
    }
  } else {
    content = String(resp).trim();
  }

  return { content, tokens };
}

function mergeTokens(t1: AskTokens | null, t2: AskTokens | null): AskTokens | null {
  if (!t1 && !t2) return null;
  const merged: AskTokens = {};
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

export async function ask(
  question: string,
  data: unknown,
  llm: AskLlmCallable,
  options?: AskOptions
): Promise<AskResult> {
  const qClean = (question || "").trim();
  const fallbackEnabled = options?.fallbackEnabled !== false;
  const mode = options?.mode || "auto";
  const grounded = options?.grounded || false;
  const allowGroupBy = options?.allowGroupBy || false;

  // Step 1: Routing prompt with schema card
  const routingPrompt = formatRoutingPrompt(qClean, data);
  const resp1 = await llm(routingPrompt);
  const { content: reply1, tokens: tokens1 } = unpackLlmResponse(resp1);

  // Check for NEED_ROWS
  if (isNeedRows(reply1)) {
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
  const expr = parseComputeAnswer(reply1);
  let fallbackReason: "need_rows" | "unparseable" | "execution_error" | "group_by_disabled" | null = null;
  if (expr !== null) {
    if (!allowGroupBy && isGroupByQuery(expr)) {
      fallbackReason = "group_by_disabled";
    } else {
      const compRes = runCompute(expr, data, { withRefs: true });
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
  } else {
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
