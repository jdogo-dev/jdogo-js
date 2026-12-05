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
import { JDogoError, DecodeError, EncodeError, LimitError } from "./errors";
import { prepare, convert, jsonDefault } from "./value";
export { jsonDefault };

export { optimize, onReceipt } from "./optimizer";
export type { OptimizeResult, OptimizeOptions, Receipt, CandidateFormat, RejectedFormat } from "./optimizer";
export { ask } from "./ai";
export type { AskResult, AskOptions, AskLlmCallable, AskTokens, PromptMode } from "./ai";
export { JDogoError, DecodeError, EncodeError, LimitError };

/** The version of this package. */
declare const require: any;
export const VERSION: string = require("../package.json").version;

/** Values nested deeper than this are refused by encode() and by every JDogo decoder. */
export const MAX_DEPTH = 64;

/** Items one list or table may hold in decode(), unless raised with maxCollection. */
export const MAX_COLLECTION = 100_000;
/** Characters a document may copy through constants, dictionaries, prefixes, suffixes and '^' (spec 2.3.2). */
export const MAX_EXPANSION = 50_000_000;

export interface EncodeOptions {
  /** "compact" (default, the smallest text), "readable" (full keys and values, for logs) or "typed" (the compact text after a '!JDOGO/2 @doc' line). */
  mode?: "compact" | "readable" | "typed";
  /** Compact only: write columns of UTC timestamps as '+t' differences. Readers before spec 2.2 (JDogo 2.3) reject such text. */
  timeDeltas?: boolean;
  /**
   * Called for any value JSON has no form for (a Date, Map, Set, an object with toJSON(), ...): it returns a JSON
   * value or throws. jsonDefault handles the common ones: encode(rows, { default: jsonDefault }).
   */
  default?: (value: unknown) => unknown;
}

/** The limits of decode(). Raise them for large trusted data; each one throws LimitError when exceeded. */
export interface DecodeOptions {
  /** Nested lists and objects (default 64). */
  maxDepth?: number;
  /** Items in one list, rows in one table (default 100,000). */
  maxCollection?: number;
  /** Characters copied by column constants, dictionaries, prefixes, suffixes and '^' cells (default 50,000,000). */
  maxExpansion?: number;
}

const ENCODE_KEYS = new Set(["mode", "timeDeltas", "default"]);
const DECODE_KEYS = new Set(["maxDepth", "maxCollection", "maxExpansion"]);

function checkKeys(options: object, known: Set<string>, call: string): void {
  for (const k of Object.keys(options)) {
    if (!known.has(k)) throw new TypeError(`${call}: unknown option ${JSON.stringify(k)}; use ${[...known].join(", ")}`);
  }
}

/**
 * Write a value as JDogo text. Every value reads back exactly with decode().
 * The value is JSON data: plain objects and arrays, strings, numbers, booleans and null (undefined is left out
 * of objects, as JSON.stringify does). A Date, Map, Set, BigInt, function or symbol throws EncodeError instead
 * of being changed.
 */
export function encode(data: unknown, options: EncodeOptions = {}): string {
  checkKeys(options, ENCODE_KEYS, "encode");
  const mode = options.mode ?? "compact";
  if (mode !== "compact" && mode !== "readable" && mode !== "typed") {
    throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, readable or typed`);
  }
  if (options.timeDeltas && mode !== "compact") throw new Error("timeDeltas works with mode \"compact\" only");
  data = options.default ? convert(data, options.default, MAX_DEPTH) : prepare(data, MAX_DEPTH);
  if (mode === "typed") return typedEncode(data);
  if (mode === "readable") return encodeLegibleKeys(data);
  return docEncode(data, { timeDeltas: options.timeDeltas === true });
}

/**
 * Read JDogo text back to values: compact, readable and typed text, any JSON, and text written by JDogo 1.x.
 * Anything else throws DecodeError; nothing is guessed.
 */
export function decode(text: string, options: DecodeOptions = {}): unknown {
  checkKeys(options, DECODE_KEYS, "decode");
  try {
    return readAuto(text, options);
  } catch (e) {
    if (e instanceof JDogoError) throw e;
    throw new DecodeError(e instanceof Error ? e.message : String(e));
  }
}
