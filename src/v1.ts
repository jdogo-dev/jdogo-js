/**
 * Reader for text written by JDogo 1.x (the '|'-separated format). Spec 2.1 rule 10.3: 1.x text must
 * still read. Nothing in this package writes it any more.
 */

import { LimitError } from "./errors";
import { decode as docDecode } from "./doc";

export const DEFAULT_MAX_DEPTH = 64;
export const DEFAULT_MAX_COLLECTION_SIZE = 100_000;
export const DEFAULT_MAX_PAYLOAD_BYTES = 50 * 1024 * 1024;

export function splitRespectingEscapes(s: string, delim: string): string[] {
  const parts: string[] = [];
  let current: string[] = [];
  let escaped = false;
  let inBracket = 0;
  let inBrace = 0;

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (escaped) {
      current.push(c);
      escaped = false;
      continue;
    }
    if (c === "\\") {
      current.push(c);
      escaped = true;
      continue;
    }
    if (c === "[") inBracket++;
    else if (c === "]") inBracket = Math.max(0, inBracket - 1);
    else if (c === "{") inBrace++;
    else if (c === "}") inBrace = Math.max(0, inBrace - 1);

    if (c === delim && inBracket === 0 && inBrace === 0) {
      parts.push(current.join(""));
      current = [];
    } else {
      current.push(c);
    }
  }
  parts.push(current.join(""));
  return parts;
}

export function unescapeValue(token: string, depth: number = 1, maxDepth: number = DEFAULT_MAX_DEPTH): unknown {
  if (depth > maxDepth) {
    throw new LimitError(`Maximum recursion depth exceeded: ${depth} > ${maxDepth}`);
  }
  if (token === null || token === undefined || token === "" || token === "~" || token === "null") {
    return null;
  }
  if (token === '""') return "";
  if (token === "true") return true;
  if (token === "false") return false;

  // Numbers
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(token)) {
    const num = Number(token);
    if (!isNaN(num)) return num;
  }

  // Bracket array
  if (token.startsWith("[") && token.endsWith("]")) {
    const inner = token.substring(1, token.length - 1).trim();
    if (!inner) return [];
    const parts = splitRespectingEscapes(inner, ",");
    return parts.map(p => unescapeValue(p.trim(), depth + 1, maxDepth));
  }

  // Brace object
  if (token.startsWith("{") && token.endsWith("}")) {
    const inner = token.substring(1, token.length - 1).trim();
    if (!inner) return {};
    const parts = splitRespectingEscapes(inner, ",");
    const res: Record<string, unknown> = {};
    for (const p of parts) {
      const idx = p.indexOf("=");
      if (idx !== -1) {
        res[p.substring(0, idx).trim()] = unescapeValue(p.substring(idx + 1).trim(), depth + 1, maxDepth);
      } else {
        res[p.trim()] = null;
      }
    }
    return res;
  }

  // String unescaping
  const out: string[] = [];
  let i = 0;
  const n = token.length;
  while (i < n) {
    const c = token[i];
    if (c === "\\" && i + 1 < n) {
      const nc = token[i + 1];
      if (nc === "n") out.push("\n");
      else if (nc === "r") out.push("\r");
      else if (nc === "|") out.push("|");
      else if (nc === "\\") out.push("\\");
      else if (nc === ",") out.push(",");
      else out.push(nc);
      i += 2;
    } else {
      out.push(c);
      i++;
    }
  }
  return out.join("");
}

export function compactDecode(
  text: string,
  options?: { maxDepth?: number; maxCollectionSize?: number; maxPayloadBytes?: number }
): unknown {
  if (!text) return null;
  const maxDepth = options?.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxCollectionSize = options?.maxCollectionSize ?? DEFAULT_MAX_COLLECTION_SIZE;
  const maxPayloadBytes = options?.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;

  if (text.length * 2 > maxPayloadBytes) {
    throw new LimitError(`Payload size exceeds maximum allowed bytes: ${maxPayloadBytes}`);
  }

  const s = text.trim();
  if (s === "null" || s === "~") return null;
  if (s === "@empty[]") return [];
  if (s.startsWith("@nulls[") && s.endsWith("]")) {
    const count = parseInt(s.substring(7, s.length - 1), 10);
    if (count > maxCollectionSize) {
      throw new LimitError(`Collection size exceeds maximum allowed items: ${maxCollectionSize}`);
    }
    return isNaN(count) ? [] : new Array(count).fill(null);
  }

  if (!s.startsWith("@")) {
    if (s.startsWith("[") && s.endsWith("]")) {
      const inner = s.substring(1, s.length - 1).trim();
      if (!inner) return [];
      const parts = splitRespectingEscapes(inner, ",");
      if (parts.length > maxCollectionSize) {
        throw new LimitError(`Collection size exceeds maximum allowed items: ${maxCollectionSize}`);
      }
      return parts.map(p => unescapeValue(p.trim(), 1, maxDepth));
    }
    return unescapeValue(s, 1, maxDepth);
  }

  const lines = s.split(/\r?\n/).filter(line => line.length > 0);
  if (lines.length === 0) return null;

  // Check if JDogo 2.0 DocCodec format (e.g. no pipe delimiter in rows, or special header indicators)
  const isPipeDelimited = lines.length > 1 && lines.slice(1).some(line => line.includes("|"));
  if (!isPipeDelimited) {
    try {
      return docDecode(s, maxDepth, maxCollectionSize);
    } catch {
      // Fall back to legacy parser
    }
  }

  const headerLine = lines[0];
  const fields = splitRespectingEscapes(headerLine.substring(1), ",").map(f => f.trim());
  const rows = lines.slice(1);
  if (rows.length > maxCollectionSize) {
    throw new LimitError(`Collection size exceeds maximum allowed rows: ${maxCollectionSize}`);
  }

  const result: Record<string, unknown>[] = [];
  for (const line of rows) {
    if (line === "null") {
      result.push(null as unknown as Record<string, unknown>);
      continue;
    }
    const vals = splitRespectingEscapes(line, "|");
    const item: Record<string, unknown> = {};
    for (let i = 0; i < fields.length; i++) {
      const valStr = i < vals.length ? vals[i] : "~";
      item[fields[i]] = unescapeValue(valStr);
    }
    result.push(item);
  }

  return result.length > 1 ? result : (result.length === 1 ? result[0] : []);
}
