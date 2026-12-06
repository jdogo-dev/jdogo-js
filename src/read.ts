/**
 * One reading rule for decode(), the HTTP middleware and the CLI: typed text ('!JDOGO/2'), then the
 * document (which includes any JSON). The 1.x reader is used only when the document reader fails *and*
 * the text carries a 1.x marker (spec 2.1 rule 10.3), so malformed input is an error, never invented values.
 */
import { typedDecode } from "./typed";
import { decode as docDecode, looksV1, DEFAULT_MAX_EXPANSION } from "./doc";
import { LimitError } from "./errors";
import { compactDecode } from "./v1";

export interface ReadLimits {
  maxDepth?: number;
  maxCollection?: number;
  maxExpansion?: number;
}

export function readAuto(text: string, limits: ReadLimits = {}): unknown {
  const maxDepth = limits.maxDepth ?? 64;
  const maxCollection = limits.maxCollection ?? 100_000;
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.trim().startsWith("!JDOGO/2")) return typedDecode(text, { maxCollectionSize: maxCollection });
  try {
    return docDecode(text, maxDepth, maxCollection, limits.maxExpansion ?? DEFAULT_MAX_EXPANSION);
  } catch (e) {
    if (e instanceof LimitError) throw e; // a safety limit is the answer, not a sign of 1.x text
    if (looksV1(text)) return compactDecode(text, { maxDepth, maxCollectionSize: maxCollection });
    throw e;
  }
}
