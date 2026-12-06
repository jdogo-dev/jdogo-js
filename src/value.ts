/**
 * The values encode() and optimize() accept: the JSON data model, as JSON.stringify writes it.
 *
 * Plain objects and arrays, strings, numbers, booleans and null, and BigInt for integers beyond 2^53, written as
 * exact integers (decode() returns them as BigInt, so encode(decode(text)) always works). NaN and the infinities are written null.
 * undefined is left out of objects and written null in arrays, as JSON.stringify does. Class instances are
 * written by their own enumerable properties, as JSON.stringify does. Anything JSON has no faithful form for
 * (functions, symbols, Date, Map, Set, RegExp, typed arrays, objects with toJSON) throws EncodeError,
 * naming the type and where it is, instead of being changed: JDogo promises the value back exactly.
 */
import { EncodeError, LimitError } from "./errors";

type Link = [Link, string | number] | null;

function where(link: Link): string {
  const keys: Array<string | number> = [];
  for (let l = link; l !== null; l = l[0]) keys.push(l[1]);
  return "$" + keys.reverse().map((k) => (typeof k === "number" ? `[${k}]` : `[${JSON.stringify(k)}]`)).join("");
}

function typeName(v: unknown): string {
  if (typeof v !== "object" || v === null) return typeof v;
  const c = (v as { constructor?: { name?: string } }).constructor;
  return c && c.name ? c.name : "object";
}

function refused(v: object): boolean {
  if (v instanceof Date || v instanceof Map || v instanceof Set || v instanceof WeakMap || v instanceof WeakSet ||
      v instanceof RegExp || v instanceof Promise || ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return true;
  return typeof (v as { toJSON?: unknown }).toJSON === "function";
}

/** Checks a value against the JSON data model and the depth limit. Returns it, or a copy when undefined had to be dropped. */
export function prepare(obj: unknown, maxDepth: number): unknown {
  if (obj === undefined) throw new EncodeError("undefined has no JSON form");
  let hasUndefined = false;
  const stack: Array<[unknown, number, Link]> = [[obj, 1, null]];
  while (stack.length) {
    const [v, d, link] = stack.pop()!;
    const t = typeof v;
    if (v === null || t === "string" || t === "number" || t === "boolean" || t === "bigint") continue;
    if (v === undefined) { hasUndefined = true; continue; }
    if (t !== "object") {
      throw new EncodeError(`${t} at ${where(link)} has no JSON form; convert it first (for example a function to the value it returns)`);
    }
    if (refused(v as object)) {
      throw new EncodeError(`${typeName(v)} at ${where(link)} has no JSON form; convert it first (for example a Date to an ISO string, a Map or Set to an array)`);
    }
    if (d > maxDepth) throw new LimitError(`Maximum nesting depth exceeded: ${d} > ${maxDepth}`);
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        const c = v[i];
        if (c === undefined) hasUndefined = true;
        else if (c !== null && typeof c !== "string" && typeof c !== "number" && typeof c !== "boolean" && typeof c !== "bigint") stack.push([c, d + 1, [link, i]]);
      }
    } else {
      for (const k of Object.keys(v as object)) {
        const c = (v as Record<string, unknown>)[k];
        if (c === undefined) hasUndefined = true;
        else if (c !== null && typeof c !== "string" && typeof c !== "number" && typeof c !== "boolean" && typeof c !== "bigint") stack.push([c, d + 1, [link, k]]);
      }
    }
  }
  return hasUndefined ? dropUndefined(obj) : obj;
}

function dropUndefined(v: unknown): unknown {
  if (Array.isArray(v)) return v.map((c) => (c === undefined ? null : dropUndefined(c)));
  if (v !== null && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v)) {
      const c = (v as Record<string, unknown>)[k];
      if (c !== undefined) out[k] = dropUndefined(c);
    }
    return out;
  }
  return v;
}

/**
 * A copy of obj in the JSON data model, with every value JSON has no form for replaced by convertOne(value), as
 * Python's json.dumps(default=...) does. convertOne returns a JSON value (which may hold more values to convert)
 * or throws.
 */
export function convert(obj: unknown, convertOne: (value: unknown) => unknown, maxDepth: number): unknown {
  const walk = (v: unknown, d: number, link: Link): unknown => {
    const t = typeof v;
    if (v === null || t === "string" || t === "number" || t === "boolean" || t === "bigint") return v;
    if (d > maxDepth) throw new LimitError(`Maximum nesting depth exceeded: ${d} > ${maxDepth}`);
    if (t === "object" && !refused(v as object)) {
      if (Array.isArray(v)) return v.map((c, i) => (c === undefined ? null : walk(c, d + 1, [link, i])));
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v as object)) {
        const c = (v as Record<string, unknown>)[k];
        if (c !== undefined) out[k] = walk(c, d + 1, [link, k]);
      }
      return out;
    }
    let replaced: unknown;
    try {
      replaced = convertOne(v);
    } catch (e) {
      throw new EncodeError(`${t === "object" ? typeName(v) : t} at ${where(link)} has no JSON form and default() did not convert it: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (replaced === v) throw new EncodeError(`default() returned the same ${typeName(v)} at ${where(link)}`);
    if (replaced === undefined) throw new EncodeError(`default() returned undefined at ${where(link)}`);
    return walk(replaced, d + 1, link);
  };
  if (obj === undefined) throw new EncodeError("undefined has no JSON form");
  return walk(obj, 1, null);
}

/**
 * A ready default for encode(): toJSON() where a value has it (Date, and most date, decimal and ORM types), a Map
 * as an object (keys as strings), a Set as an array, typed arrays as arrays of numbers. Anything else throws.
 */
export function jsonDefault(value: unknown): unknown {
  if (value !== null && typeof value === "object") {
    const toJSON = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === "function") return toJSON.call(value);
    if (value instanceof Map) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of value) out[String(k)] = v;
      return out;
    }
    if (value instanceof Set) return Array.from(value);
    if (ArrayBuffer.isView(value) && !(value instanceof DataView)) return Array.from(value as unknown as ArrayLike<number>);
  }
  throw new TypeError(`${typeof value === "object" && value !== null ? typeName(value) : typeof value} is not a type jsonDefault converts`);
}
