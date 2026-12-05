/**
 * One reading rule for decode(), the HTTP middleware and the CLI: typed text ('!JDOGO/2'), then the
 * document (which includes any JSON). The 1.x reader is used only when the document reader fails *and*
 * the text carries a 1.x marker (spec 2.1 rule 10.3), so malformed input is an error, never invented values.
 */
import { typedDecode } from "./typed";
import { decode as docDecode, looksV1 } from "./doc";
import { compactDecode } from "./v1";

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
