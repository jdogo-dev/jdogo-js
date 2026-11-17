/**
 * JDogo TypeScript / JavaScript SDK
 * Ultra-compact, LLM-optimized serialization format.
 */

export * from "./compact";
export * from "./typed";
export * from "./optimizer";
export * from "./streaming";
export * from "./vercel";
export * as doc from "./doc";
export { encode as docEncode, decode as docDecode } from "./doc";

import { compactEncode, compactDecode } from "./compact";
import { typedEncode, typedDecode } from "./typed";

export function stringify(obj: unknown, mode: "compact" | "typed" = "compact"): string {
  return mode === "typed" ? typedEncode(obj) : compactEncode(obj);
}

export function parse(text: string): unknown {
  if (text.trim().startsWith("!JDOGO/2")) {
    return typedDecode(text);
  }
  return compactDecode(text);
}
