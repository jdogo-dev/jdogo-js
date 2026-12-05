/**
 * JDogo: send your data to a language model in fewer tokens, and get answers you can check.
 *
 * The stable core (the same five calls in every JDogo SDK):
 *
 *   encode(data)               data -> JDogo text, lossless
 *   decode(text)               JDogo text (or JSON) -> data
 *   optimize(data)             the cheapest lossless text for a prompt, with a receipt
 *   ask(question, rows, llm)   an answer computed over your rows, with an independent check
 *   onReceipt(listener)        one listener for every optimize() receipt
 *
 * Everything else is in a subpath that states its stability: "jdogo/stream" and "jdogo/integrations"
 * (stable), "jdogo/compute" and "jdogo/prompt" (beta), "jdogo/experimental".
 */

import { encode as docEncode } from "./doc";
import { encodeLegibleKeys } from "./legible";
import { typedEncode } from "./typed";
import { readAuto } from "./read";
import { JDogoError, DecodeError, LimitError } from "./errors";

export { optimize, onReceipt } from "./optimizer";
export type { OptimizeResult, OptimizeOptions, Receipt, CandidateFormat, RejectedFormat } from "./optimizer";
export { ask } from "./ai";
export type { AskResult, AskOptions, AskLlmCallable, AskTokens, PromptMode } from "./ai";
export { JDogoError, DecodeError, LimitError };

/** The version of this package. */
declare const require: any;
export const VERSION: string = require("../package.json").version;

/** Values nested deeper than this are refused by encode() and by every JDogo decoder. */
export const MAX_DEPTH = 64;

export interface EncodeOptions {
  /** "compact" (default, the smallest text), "readable" (full keys and values, for logs) or "typed" (the compact text after a '!JDOGO/2 @doc' line). */
  mode?: "compact" | "readable" | "typed";
  /** Compact only: write columns of UTC timestamps as '+t' differences. Readers before spec 2.2 (JDogo 2.3) reject such text. */
  timeDeltas?: boolean;
}

function checkDepth(obj: unknown, maxDepth: number = MAX_DEPTH): void {
  const stack: Array<[unknown, number]> = [[obj, 1]];
  while (stack.length) {
    const [v, d] = stack.pop()!;
    if (v === null || typeof v !== "object") continue;
    if (d > maxDepth) throw new LimitError(`Maximum nesting depth exceeded: ${d} > ${maxDepth}`);
    const children = Array.isArray(v) ? v : Object.values(v as Record<string, unknown>);
    for (const c of children) stack.push([c, d + 1]);
  }
}

/** Write a value as JDogo text. Every value reads back exactly with decode(). */
export function encode(data: unknown, options: EncodeOptions = {}): string {
  const mode = options.mode ?? "compact";
  if (mode !== "compact" && mode !== "readable" && mode !== "typed") {
    throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, readable or typed`);
  }
  if (options.timeDeltas && mode !== "compact") throw new Error("timeDeltas works with mode \"compact\" only");
  checkDepth(data);
  if (mode === "typed") return typedEncode(data);
  if (mode === "readable") return encodeLegibleKeys(data);
  return docEncode(data, { timeDeltas: options.timeDeltas === true });
}

/**
 * Read JDogo text back to values: compact, readable and typed text, any JSON, and text written by JDogo 1.x.
 * Anything else throws DecodeError; nothing is guessed.
 */
export function decode(text: string): unknown {
  try {
    return readAuto(text);
  } catch (e) {
    if (e instanceof JDogoError) throw e;
    throw new DecodeError(e instanceof Error ? e.message : String(e));
  }
}
