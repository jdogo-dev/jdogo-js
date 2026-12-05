/**
 * JDogo Typed Format Encoder and Decoder for TypeScript / JavaScript.
 */

import { LimitError } from "./errors";
import { encode as docEncode, decode as docDecode } from "./doc";
import {
  unescapeValue,
  splitRespectingEscapes,
  DEFAULT_MAX_PAYLOAD_BYTES,
  DEFAULT_MAX_COLLECTION_SIZE
} from "./v1";

const MAGIC_HEADER = "!JDOGO/2 @mode TYPED";

const DOC_MARKER = "!JDOGO/2 @doc\n";

/**
 * Typed JDogo, as the Java SDK writes it: the '!JDOGO/2 @doc' line, then the JDogo document (docEncode),
 * which keeps every JSON type exactly. Java, Python and TypeScript read it.
 */
export function typedEncode(obj: unknown): string {
  if (obj === null || obj === undefined) return "!JDOGO/2 @mode TYPED\nnull"; // as Java writes null
  return DOC_MARKER + docEncode(obj);
}

export function typedDecode(
  text: string,
  options: { maxPayloadBytes?: number; maxCollectionSize?: number } = {}
): unknown {
  if (!text) return null;
  const maxPayload = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const maxCollection = options.maxCollectionSize ?? DEFAULT_MAX_COLLECTION_SIZE;

  if (new TextEncoder().encode(text).length > maxPayload) {
    throw new LimitError(`Payload size exceeds maximum allowed limit of ${maxPayload} bytes`);
  }
  for (const marker of [DOC_MARKER, "!JDOGO/2 @doc\r\n"]) {
    if (text.startsWith(marker)) return docDecode(text.slice(marker.length), 64, maxCollection);
  }

  let s = text.trim();
  if (s.startsWith(MAGIC_HEADER)) {
    s = s.substring(MAGIC_HEADER.length).trim();
  }

  if (s === "null" || s === "~") return null;
  if (s.startsWith("@list empty")) return [];
  if (s.startsWith("@list nulls")) {
    const match = s.split("count=");
    if (match.length > 1) {
      const count = parseInt(match[1].split(/\s+/)[0], 10);
      if (count > maxCollection) {
        throw new LimitError(`Collection size ${count} exceeds maximum allowed limit of ${maxCollection}`);
      }
      return isNaN(count) ? [] : new Array(count).fill(null);
    }
    return [];
  }

  const lines = s.split(/\r?\n/).filter(line => line.length > 0);
  if (lines.length === 0) return null;

  if (lines[0].startsWith("@type ")) {
    const rest = lines.slice(1).join("\n").trim();
    if (rest.startsWith("[") && rest.endsWith("]")) {
      const inner = rest.substring(1, rest.length - 1).trim();
      if (!inner) return [];
      const parts = splitRespectingEscapes(inner, ",");
      if (parts.length > maxCollection) {
        throw new LimitError(`Collection size ${parts.length} exceeds maximum allowed limit of ${maxCollection}`);
      }
      return parts.map(p => unescapeValue(p.trim()));
    }
    return unescapeValue(rest);
  }

  if (!lines[0].startsWith("@fields ")) {
    return unescapeValue(s);
  }

  const fieldLine = lines[0].substring("@fields ".length).trim();
  const fieldsWithTypes = splitRespectingEscapes(fieldLine, ",").map(f => f.trim());
  const fieldNames = fieldsWithTypes.map(f => (f.includes(":") ? f.split(":")[0].trim() : f));

  const rows = lines.slice(1);
  if (rows.length > maxCollection) {
    throw new LimitError(`Collection size ${rows.length} exceeds maximum allowed limit of ${maxCollection}`);
  }
  const result: Record<string, unknown>[] = [];
  for (const line of rows) {
    if (line === "null") {
      result.push(null as unknown as Record<string, unknown>);
      continue;
    }
    const vals = splitRespectingEscapes(line, "|");
    const item: Record<string, unknown> = {};
    for (let i = 0; i < fieldNames.length; i++) {
      const valStr = i < vals.length ? vals[i] : "~";
      item[fieldNames[i]] = unescapeValue(valStr);
    }
    result.push(item);
  }

  return result.length > 1 ? result : (result.length === 1 ? result[0] : []);
}
