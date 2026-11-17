/**
 * JDogo Compact Format Encoder and Decoder for TypeScript / JavaScript.
 */

import { decode as docDecode } from "./doc";

export const DEFAULT_MAX_DEPTH = 64;
export const DEFAULT_MAX_COLLECTION_SIZE = 100_000;
export const DEFAULT_MAX_PAYLOAD_BYTES = 50 * 1024 * 1024;

export function escapeValue(val: unknown, depth: number = 1, maxDepth: number = DEFAULT_MAX_DEPTH): string {
  if (depth > maxDepth) {
    throw new Error(`Maximum recursion depth exceeded: ${depth} > ${maxDepth}`);
  }
  if (val === null || val === undefined) {
    return "~";
  }
  if (typeof val === "boolean") {
    return val ? "true" : "false";
  }
  if (typeof val === "number" || typeof val === "bigint") {
    return val.toString();
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return "[]";
    return "[" + val.map(x => escapeValue(x, depth + 1, maxDepth)).join(",") + "]";
  }
  if (typeof val === "object") {
    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    return "{" + entries.map(([k, v]) => `${k}=${escapeValue(v, depth + 1, maxDepth)}`).join(",") + "}";
  }

  const s = String(val);
  if (s === "") return '""';
  return s
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
}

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
    throw new Error(`Maximum recursion depth exceeded: ${depth} > ${maxDepth}`);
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

export function compactEncode(obj: unknown): string {
  if (obj === null || obj === undefined) {
    return "null";
  }

  if (Array.isArray(obj)) {
    if (obj.length === 0) return "@empty[]";

    const first = obj.find(x => x !== null && x !== undefined);
    if (first === undefined) {
      return `@nulls[${obj.length}]`;
    }

    if (typeof first !== "object" || Array.isArray(first)) {
      // Scalar list
      return "[" + obj.map(x => escapeValue(x)).join(",") + "]";
    }

    // Collect field keys
    const fieldSet = new Set<string>();
    const fields: string[] = [];
    for (const item of obj) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        for (const k of Object.keys(item)) {
          if (!fieldSet.has(k)) {
            fieldSet.add(k);
            fields.push(k);
          }
        }
      }
    }

    const header = "@" + fields.join(",");
    const rows: string[] = [header];
    for (const item of obj) {
      if (item === null || item === undefined) {
        rows.push("null");
      } else if (typeof item === "object" && !Array.isArray(item)) {
        const rowVals = fields.map(f => escapeValue((item as Record<string, unknown>)[f]));
        rows.push(rowVals.join("|"));
      } else {
        rows.push(escapeValue(item));
      }
    }
    return rows.join("\n");
  }

  if (typeof obj === "object") {
    const keys = Object.keys(obj as Record<string, unknown>);
    const header = "@" + keys.join(",");
    const row = keys.map(k => escapeValue((obj as Record<string, unknown>)[k])).join("|");
    return header + "\n" + row;
  }

  return escapeValue(obj);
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
    throw new Error(`Payload size exceeds maximum allowed bytes: ${maxPayloadBytes}`);
  }

  const s = text.trim();
  if (s === "null" || s === "~") return null;
  if (s === "@empty[]") return [];
  if (s.startsWith("@nulls[") && s.endsWith("]")) {
    const count = parseInt(s.substring(7, s.length - 1), 10);
    if (count > maxCollectionSize) {
      throw new Error(`Collection size exceeds maximum allowed items: ${maxCollectionSize}`);
    }
    return isNaN(count) ? [] : new Array(count).fill(null);
  }

  if (!s.startsWith("@")) {
    if (s.startsWith("[") && s.endsWith("]")) {
      const inner = s.substring(1, s.length - 1).trim();
      if (!inner) return [];
      const parts = splitRespectingEscapes(inner, ",");
      if (parts.length > maxCollectionSize) {
        throw new Error(`Collection size exceeds maximum allowed items: ${maxCollectionSize}`);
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
    throw new Error(`Collection size exceeds maximum allowed rows: ${maxCollectionSize}`);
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
