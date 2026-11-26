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
export { encode as docEncode, decode as docDecode, iterDecode as iterDocDecode, DocStreamReader, DocStreamWriter } from "./doc";

import { compactEncode, compactDecode } from "./compact";
import { encodeLegibleKeys } from "./legible";
import { typedEncode, typedDecode } from "./typed";

/**
 * Readable JDogo: full key names and full values, with no deltas, hoisted prefixes or ditto marks.
 * Larger than docEncode, but easy to read in logs. Decode it with docDecode. Same output as the
 * Java (DocCodec.encodeLegibleKeys) and Python (encode_readable) SDKs.
 */
export function encodeReadable(obj: unknown): string {
  return encodeLegibleKeys(obj);
}

export function stringify(obj: unknown, mode: "compact" | "typed" = "compact"): string {
  return mode === "typed" ? typedEncode(obj) : compactEncode(obj);
}

export function parse(text: string): unknown {
  if (text.trim().startsWith("!JDOGO/2")) {
    return typedDecode(text);
  }
  return compactDecode(text);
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

export const JDogo = {
  encode: (obj: unknown, mode: "compact" | "typed" = "compact"): string => stringify(obj, mode),
  decode: (text: string): unknown => parse(text),
  toColumnar,
  stringify,
  parse
};



export * as legible from "./legible";
export { encodeLegibleKeys, encodeLegibleKeysDense, instructionFor, formatPrompt, isPlainTable } from "./legible";
