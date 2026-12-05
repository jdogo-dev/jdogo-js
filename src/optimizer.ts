/**
 * AI Prompt and Token Optimizer for JDogo TypeScript SDK.
 */

import { typedEncode, typedDecode } from "./typed";
import { encode as docEncode, decode as docDecode } from "./doc";
import { encodeLegibleKeys, instructionFor } from "./legible";
import { prepare } from "./value";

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

export interface CandidateFormat {
  format: string;
  tokens: number;
}

/** What optimize() reports. The same fields, names and reasons in every JDogo SDK (spec fixtures/optimizer_receipt_vectors.json). */
export interface Receipt {
  chosen: string;
  reason: string;
  tokenizer: string;
  candidates: CandidateFormat[];
  instructionTokens: number;
  savedTokens: number;
  savedPercent: number;
  fallback: string | null;
  encodeMs: number;
  /** Formats that were not offered, and why: REJECT_NOT_LOSSLESS or REJECT_ENCODE_ERROR. */
  rejected: RejectedFormat[];
  /** Present only when optimize() was given a tokenBudget. */
  budgetTokens?: number;
  /** Whether the chosen text, instruction included, is over tokenBudget. Present only with a budget. */
  overBudget?: boolean;
}

export interface RejectedFormat {
  format: string;
  reason: string;
}

export interface OptimizeResult {
  text: string;
  receipt: Receipt;
}

export interface OptimizeOptions {
  /** JDogo form to try: "compact" (default), "readable" or "typed". */
  mode?: "compact" | "readable" | "typed";
  /** A real tokenizer, e.g. from js-tiktoken. Without one, tokens are estimated (estimateTokens). */
  countTokens?: (text: string) => number;
  /** Name shown in the receipt for countTokens, e.g. "o200k_base". */
  tokenizer?: string;
  /** Report in the receipt whether the chosen text, instruction included, fits this many tokens. The cheapest lossless text is chosen either way. */
  tokenBudget?: number;
}

export const REJECT_NOT_LOSSLESS = "does not round-trip";
export const REJECT_ENCODE_ERROR = "encode error";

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

/** JSON.stringify, except that a BigInt is written as its exact integer (JSON.stringify throws on it). */
function jsonOf(v: unknown): [string | undefined, boolean] {
  try {
    return [JSON.stringify(v), false];
  } catch (e) {
    if (!(e instanceof TypeError)) throw e; // after prepare(), a TypeError here means a BigInt
  }
  return [writeJson(v), true];
}

function writeJson(v: unknown): string {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return "[" + v.map((x) => (x === undefined ? "null" : writeJson(x))).join(",") + "]";
  if (v !== null && typeof v === "object") {
    const parts: string[] = [];
    for (const k of Object.keys(v)) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) parts.push(JSON.stringify(k) + ":" + writeJson(x));
    }
    return "{" + parts.join(",") + "}";
  }
  return JSON.stringify(v);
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

const receiptListeners: Array<(receipt: Receipt) => void> = [];

/**
 * Call `listener(receipt)` after every `optimize()`, for logging and metrics.
 * Returns a function that removes the listener. Each listener gets its own copy of the receipt.
 * A listener that throws is reported with `console.warn` and never breaks `optimize()`.
 *
 *     const stop = onReceipt((r) => metrics.add(r.savedTokens, { chosen: r.chosen }));
 */
export function onReceipt(listener: (receipt: Receipt) => void): () => void {
  if (typeof listener !== "function") throw new TypeError("onReceipt needs a function");
  receiptListeners.push(listener);
  return () => {
    const i = receiptListeners.indexOf(listener);
    if (i >= 0) receiptListeners.splice(i, 1);
  };
}

function notifyReceipt(receipt: Receipt): void {
  for (const listener of receiptListeners.slice()) {
    try {
      listener(JSON.parse(JSON.stringify(receipt)));
    } catch (err) {
      // A monitoring hook must never break the call it observes.
      console.warn("jdogo receipt listener threw:", err);
    }
  }
}

export function optimize(data: unknown, options: OptimizeOptions = {}): OptimizeResult {
  const mode = options.mode ?? "compact";
  if (mode !== "compact" && mode !== "readable" && mode !== "typed") {
    throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, readable or typed`);
  }
  const count = options.countTokens ?? estimateTokens;
  const tokenizer = options.countTokens ? `${options.tokenizer ?? "custom"} (measured)` : "estimated (within about 15%)";
  const name = mode === "typed" ? "jdogo-typed" : "jdogo";

  data = prepare(data, 64); // the same values as encode(): EncodeError or LimitError for anything else
  let t0 = now();
  const [jsonText, hasBigInt] = jsonOf(data);
  if (jsonText === undefined) throw new Error("optimize: data must be a JSON value");
  // JSON is valid JDogo: decode() reads integers beyond 2^53 back exactly, as BigInt; JSON.parse would round them.
  const reference = hasBigInt ? docDecode(jsonText) : JSON.parse(jsonText);
  const jsonMs = now() - t0;
  const jsonTokens = count(jsonText);

  const budget = options.tokenBudget;
  if (budget !== undefined && !(Number.isInteger(budget) && budget > 0)) throw new Error("tokenBudget must be a positive integer");
  let jdogoText: string | null = null;
  let jdogoMs = 0;
  const rejected: RejectedFormat[] = [];
  try {
    t0 = now();
    const text = mode === "typed" ? typedEncode(data) : mode === "readable" ? encodeLegibleKeys(data) : docEncode(data);
    jdogoMs = now() - t0;
    let back: unknown;
    try {
      back = mode === "typed" ? typedDecode(text) : docDecode(text);
    } catch {
      back = undefined;
    }
    if (back !== undefined && sameValue(back, reference)) jdogoText = text;
    else rejected.push({ format: name, reason: REJECT_NOT_LOSSLESS });
  } catch {
    rejected.push({ format: name, reason: REJECT_ENCODE_ERROR });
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
  const result: OptimizeResult = {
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
      rejected,
    },
  };
  if (budget !== undefined) {
    result.receipt.budgetTokens = budget;
    result.receipt.overBudget = (chosen === "json" ? jsonTokens : jdogoTokens + instructionTokens) > budget;
  }
  if (receiptListeners.length) notifyReceipt(result.receipt);
  return result;
}
