/**
 * AI Prompt and Token Optimizer for JDogo TypeScript SDK.
 */

import { compactEncode } from "./compact";
import { typedEncode, typedDecode } from "./typed";
import { encode as docEncode, decode as docDecode } from "./doc";
import { encodeLegibleKeys, instructionFor } from "./legible";

/** Describes the old 1.x pipe format. 2.x text is described by instructionFor(text); the helpers below use it unless mode is "v1". */
export const JDOGO_LLM_INSTRUCTION =
  "You are processing data formatted using JDogo (an ultra-compact tabular data format). " +
  "Lines starting with '@' denote field column headers separated by commas. " +
  "Subsequent rows contain values separated by '|'. Null values are represented by '~' or 'null'.";

const PIECES = / ?[A-Za-z]+|\d+|[^\sA-Za-z\d]+|\s+/g;

/**
 * Token estimate without a tokenizer, within about 15% of o200k on JSON and JDogo.
 * Words count one token per 6 letters (a leading space joins the word), digits one per 3,
 * punctuation runs one per 4 characters (so JSON's '":"' is one), whitespace runs one.
 * Same rule as Python's approx_tokens.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let n = 0;
  for (const m of text.matchAll(PIECES)) {
    const piece = m[0];
    const c = piece[piece.length - 1];
    if (/\s/.test(c)) n += 1;
    else if (c >= "0" && c <= "9") n += Math.ceil(piece.length / 3);
    else if (/[A-Za-z]/.test(c)) n += Math.ceil(piece.trim().length / 6);
    else n += Math.ceil(piece.length / 4);
  }
  return n;
}

export interface SavingsReport {
  jsonBytes: number;
  jdogoBytes: number;
  jsonTokens: number;
  jdogoTokens: number;
  byteReductionPct: number;
  tokenReductionPct: number;
  measurementMethod: "ESTIMATED_HEURISTIC";
  jdogoPayload: string;
}

type HelperMode = "compact" | "typed" | "v1";

/** The 2.x document for "compact", typed text for "typed", the old pipe format only for "v1". */
function encodeFor(data: unknown, mode: HelperMode): string {
  if (mode === "typed") return typedEncode(data);
  if (mode === "v1") return compactEncode(data);
  if (mode !== "compact") throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, typed or v1`);
  return docEncode(data);
}

export function calculateSavings(jsonData: unknown, mode: HelperMode = "compact"): SavingsReport {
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

export function optimizePrompt(
  prompt: string,
  data: unknown,
  placeholder: string = "{{data}}",
  includeInstruction: boolean = true,
  mode: HelperMode = "compact"
): string {
  const jdogoStr = encodeFor(data, mode);
  let formatted = prompt.replace(placeholder, jdogoStr);
  const instr = mode === "v1" ? JDOGO_LLM_INSTRUCTION : instructionFor(jdogoStr);
  if (includeInstruction && instr && !formatted.includes(instr)) {
    formatted = `${instr}\n\n${formatted}`;
  }
  return formatted;
}

export interface CandidateFormat {
  format: string;
  tokens: number;
}

export interface OptimizationReceipt {
  chosen: string;
  reason: string;
  tokenizer: string;
  candidates: CandidateFormat[];
  instructionTokens: number;
  savedTokens: number;
  savedPercent: number;
  fallback: string | null;
  encodeMs: number;
}

export interface OptimizationResult {
  text: string;
  receipt: OptimizationReceipt;
}

export interface OptimizeOptions {
  /** JDogo form to try: "compact" (default), "readable" or "typed". */
  mode?: "compact" | "readable" | "typed";
  /** A real tokenizer, e.g. from js-tiktoken. Without one, tokens are estimated (estimateTokens). */
  countTokens?: (text: string) => number;
  /** Name shown in the receipt for countTokens, e.g. "o200k_base". */
  tokenizer?: string;
}

export const REASON_FEWEST = "fewest tokens";
export const REASON_INSTRUCTION = "instruction costs more than it saves";
export const REASON_JSON_SMALLER = "json has fewer tokens";
export const REASON_NO_LOSSLESS = "no other format round-trips";

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    if (ka[i] !== kb[i] || !sameValue((a as any)[ka[i]], (b as any)[ka[i]])) return false;
  }
  return true;
}

const now = (): number => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

/**
 * Return the cheaper of JDogo and JSON for sending data to a model, with a receipt.
 *
 * JDogo is charged its text plus the instruction a model needs to read it (instructionFor), so it is
 * chosen only when it costs fewer tokens overall; otherwise the result is compact JSON, which every
 * JDogo reader also accepts. JDogo is only offered if it decodes back to the data. Same fields and
 * reasons as Python's jdogo.optimize and Java's OptimizedPayload.receipt().
 */
declare const console: { warn: (...args: unknown[]) => void };

const receiptListeners: Array<(receipt: OptimizationReceipt) => void> = [];

/**
 * Call `listener(receipt)` after every `optimize()`, for logging and metrics.
 * Returns a function that removes the listener. Each listener gets its own copy of the receipt.
 * A listener that throws is reported with `console.warn` and never breaks `optimize()`.
 *
 *     const stop = onReceipt((r) => metrics.add(r.savedTokens, { chosen: r.chosen }));
 */
export function onReceipt(listener: (receipt: OptimizationReceipt) => void): () => void {
  if (typeof listener !== "function") throw new TypeError("onReceipt needs a function");
  receiptListeners.push(listener);
  return () => {
    const i = receiptListeners.indexOf(listener);
    if (i >= 0) receiptListeners.splice(i, 1);
  };
}

function notifyReceipt(receipt: OptimizationReceipt): void {
  for (const listener of receiptListeners.slice()) {
    try {
      listener(JSON.parse(JSON.stringify(receipt)));
    } catch (err) {
      // A monitoring hook must never break the call it observes.
      console.warn("jdogo receipt listener threw:", err);
    }
  }
}

export function optimize(data: unknown, options: OptimizeOptions = {}): OptimizationResult {
  const mode = options.mode ?? "compact";
  if (mode !== "compact" && mode !== "readable" && mode !== "typed") {
    throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, readable or typed`);
  }
  const count = options.countTokens ?? estimateTokens;
  const tokenizer = options.countTokens ? `${options.tokenizer ?? "custom"} (measured)` : "estimated (within about 15%)";
  const name = mode === "typed" ? "jdogo-typed" : "jdogo";

  let t0 = now();
  const jsonText = JSON.stringify(data);
  if (jsonText === undefined) throw new Error("optimize: data must be a JSON value");
  const jsonMs = now() - t0;
  const jsonTokens = count(jsonText);

  let jdogoText: string | null = null;
  let jdogoMs = 0;
  try {
    t0 = now();
    const text = mode === "typed" ? typedEncode(data) : mode === "readable" ? encodeLegibleKeys(data) : docEncode(data);
    jdogoMs = now() - t0;
    const back = mode === "typed" ? typedDecode(text) : docDecode(text);
    if (sameValue(back, JSON.parse(jsonText))) jdogoText = text;
  } catch {
    jdogoText = null;
  }

  const candidates: CandidateFormat[] = [];
  let jdogoTokens = 0;
  let instructionTokens = 0;
  if (jdogoText !== null) {
    jdogoTokens = count(jdogoText);
    instructionTokens = count(instructionFor(jdogoText));
    candidates.push({ format: name, tokens: jdogoTokens });
  }
  candidates.push({ format: "json", tokens: jsonTokens });

  let chosen = "json";
  let reason: string;
  let fallback: string | null = null;
  if (jdogoText === null) {
    reason = REASON_NO_LOSSLESS;
    fallback = "json";
  } else if (jdogoTokens + instructionTokens < jsonTokens) {
    chosen = name;
    reason = REASON_FEWEST;
  } else {
    reason = jdogoTokens < jsonTokens ? REASON_INSTRUCTION : REASON_JSON_SMALLER;
  }

  const saved = chosen === "json" ? 0 : jsonTokens - jdogoTokens - instructionTokens;
  const result: OptimizationResult = {
    text: chosen === "json" ? jsonText : (jdogoText as string),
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
  if (receiptListeners.length) notifyReceipt(result.receipt);
  return result;
}
