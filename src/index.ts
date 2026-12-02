/**
 * JDogo TypeScript / JavaScript SDK
 * Ultra-compact, LLM-optimized serialization format.
 */

export * from "./compact";
export * from "./typed";
export * from "./optimizer";
export * from "./streaming";
export * from "./vercel";
export * from "./ai";
export * from "./compute";
export * from "./middleware";
export * from "./adapters";
export * from "./cli";
export * as doc from "./doc";
export * as context from "./context";
export * as providers from "./providers";
export { encode as docEncode, decode as docDecode, iterDecode as iterDocDecode, DocStreamReader, DocStreamWriter, looksV1 } from "./doc";
export type { EncodeOptions } from "./doc";

import { compactEncode, compactDecode } from "./compact";
import { encodeLegibleKeys } from "./legible";
import { typedEncode, typedDecode } from "./typed";
import { encode as docEncode, decode as docDecode, looksV1 } from "./doc";
import type { EncodeOptions } from "./doc";

/**
 * Readable JDogo: full key names and full values, with no deltas, hoisted prefixes or ditto marks.
 * Larger than docEncode, but easy to read in logs. Decode it with docDecode. Same output as the
 * Java (DocCodec.encodeLegibleKeys) and Python (encode_readable) SDKs.
 */
export function encodeReadable(obj: unknown): string {
  return encodeLegibleKeys(obj);
}

export const MAX_DEPTH = 64;

/** Refuse values nested deeper than every JDogo decoder reads, so stringify never writes text parse would reject. */
function checkDepth(obj: unknown, maxDepth: number = MAX_DEPTH): void {
  const stack: Array<[unknown, number]> = [[obj, 1]];
  while (stack.length) {
    const [v, d] = stack.pop()!;
    if (v === null || typeof v !== "object") continue;
    if (d > maxDepth) throw new Error(`Maximum recursion depth exceeded: ${d} > ${maxDepth}`);
    const children = Array.isArray(v) ? v : Object.values(v as Record<string, unknown>);
    for (const c of children) stack.push([c, d + 1]);
  }
}

export type StringifyMode = "compact" | "typed" | "readable" | "v1";

/**
 * Serialize to JDogo text. "compact" (default) is the lossless document format, the same text as
 * docEncode and Java's DocCodec.encode. "v1" writes the older 1.x pipe-delimited format, kept only
 * for systems that still read it; it is not lossless. options.timeDeltas (compact only, spec 2.2) writes
 * columns of canonical UTC timestamps as '+t' differences; readers on spec 2.1 reject such documents.
 */
export function stringify(obj: unknown, mode: StringifyMode = "compact", options: EncodeOptions = {}): string {
  if (mode !== "v1") checkDepth(obj);
  switch (mode) {
    case "typed": return typedEncode(obj);
    case "readable": return encodeLegibleKeys(obj);
    case "v1": return compactEncode(obj);
    case "compact": return docEncode(obj, options);
    default: throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, typed, readable or v1`);
  }
}

/**
 * Parse JDogo text. format "auto" (default) reads typed (!JDOGO/2) and document text, and falls
 * back to the 1.x reader when the text is not a valid document, so older text still parses.
 */
/** Reads a 2.x document (which includes any JSON) or typed text. Text written by 1.x still loads: when it is
 *  not a valid document and carries a 1.x marker ('|'-separated rows), the 1.x reader is used. Anything
 *  else that does not parse throws; it is never turned into made-up values. */
export function parse(text: string, format: "auto" | "doc" | "v1" = "auto"): unknown {
  if (format === "v1") return compactDecode(text);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.trim().startsWith("!JDOGO/2")) return typedDecode(text);
  if (format === "doc") return docDecode(text);
  if (format !== "auto") throw new Error(`unknown format ${JSON.stringify(format)}: use auto, doc or v1`);
  return readAuto(text);
}

/** The reading rule parse() and the HTTP middleware share. */
export function readAuto(text: string): unknown {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.trim().startsWith("!JDOGO/2")) return typedDecode(text);
  try {
    return docDecode(text);
  } catch (e) {
    if (looksV1(text)) return compactDecode(text);
    throw e;
  }
}

export function toColumnar(text: string): Record<string, unknown[]> {
  const rows = parse(text);
  if (!Array.isArray(rows) || rows.length === 0 || typeof rows[0] !== "object" || rows[0] === null) {
    return {};
  }
  const cols = Object.keys(rows[0]);
  const res: Record<string, unknown[]> = {};
  for (const c of cols) res[c] = [];
  for (const r of rows) {
    for (const c of cols) {
      res[c].push((r as Record<string, unknown>)[c]);
    }
  }
  return res;
}

export const encode = (obj: unknown, mode: StringifyMode = "compact"): string => stringify(obj, mode);
export const decode = (text: string, format: "auto" | "doc" | "v1" = "auto"): unknown => parse(text, format);

export const JDogo = {
  encode,
  decode,
  toColumnar,
  stringify,
  parse
};



export * as legible from "./legible";
export { encodeLegibleKeys, encodeLegibleKeysDense, instructionFor, formatPrompt, isPlainTable } from "./legible";
