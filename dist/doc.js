"use strict";
/**
 * JDogo 2.0 Document Codec for TypeScript / JavaScript.
 *
 * Lossless, order-preserving encoding of generic JSON-like trees
 * (objects, arrays, strings, numbers, booleans, null).
 * Matches com.jdogo.core.doc.DocCodec in Java byte-for-byte.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.encode = encode;
exports.decode = decode;
exports.iterDecode = iterDecode;
const ABSENT = Symbol("ABSENT");
const ANY = 0;
const OBJ = 1;
const ARR = 2;
const CONST = 3;
const DICT = 4;
const PREFIX = 5;
const DELTA = 6;
function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
}
function isInteger(v) {
    if (typeof v === "bigint")
        return true;
    if (typeof v === "number")
        return Number.isInteger(v) && Number.isSafeInteger(v);
    return false;
}
function looksNumeric(s) {
    if (!s || s.length === 0)
        return false;
    let i = 0;
    if (s[0] === "-")
        i++;
    const ds = i;
    while (i < s.length && s[i] >= "0" && s[i] <= "9")
        i++;
    const intDigits = i - ds;
    let frac = 0;
    if (i < s.length && s[i] === ".") {
        i++;
        const fs = i;
        while (i < s.length && s[i] >= "0" && s[i] <= "9")
            i++;
        frac = i - fs;
        if (frac === 0)
            return false;
    }
    if (intDigits === 0 && frac === 0)
        return false;
    if (i < s.length && (s[i] === "e" || s[i] === "E")) {
        i++;
        if (i < s.length && (s[i] === "+" || s[i] === "-"))
            i++;
        const es = i;
        while (i < s.length && s[i] >= "0" && s[i] <= "9")
            i++;
        if (i === es)
            return false;
    }
    return i === s.length;
}
function unsafeChar(ch, inWrap) {
    const code = ch.charCodeAt(0);
    return (code < 0x20 ||
        ch === "," ||
        ch === "[" ||
        ch === "]" ||
        ch === "{" ||
        ch === "}" ||
        ch === '"' ||
        ch === "\\" ||
        ch === ";" ||
        (inWrap && (ch === "(" || ch === ")")));
}
function needsQuoteRaw(s, inWrap, prefix) {
    if (s.length === 0)
        return true;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (unsafeChar(ch, inWrap) || (prefix && ch === "+"))
            return true;
    }
    return false;
}
function needsQuoteValue(s, inWrap, top) {
    if (s.length === 0)
        return true;
    if (top && s[0] === "@")
        return true;
    for (let i = 0; i < s.length; i++) {
        if (unsafeChar(s[i], inWrap))
            return true;
    }
    if (s === "~" || s === "true" || s === "false" || s === "null" || s === "^")
        return true;
    return looksNumeric(s);
}
function quote(s) {
    let out = '"';
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        switch (c) {
            case '"':
                out += '\\"';
                break;
            case "\\":
                out += "\\\\";
                break;
            case "\n":
                out += "\\n";
                break;
            case "\r":
                out += "\\r";
                break;
            case "\t":
                out += "\\t";
                break;
            case "\b":
                out += "\\b";
                break;
            case "\f":
                out += "\\f";
                break;
            default: {
                const code = c.charCodeAt(0);
                if (code < 0x20) {
                    out += "\\u00" + code.toString(16).padStart(2, "0");
                }
                else {
                    out += c;
                }
            }
        }
    }
    return out + '"';
}
function writeRawString(s, inWrap) {
    return needsQuoteRaw(s, inWrap, false) ? quote(s) : s;
}
function writeString(s, inWrap, top) {
    return needsQuoteValue(s, inWrap, top) ? quote(s) : s;
}
function writeKey(k) {
    if (k.length === 0)
        return quote(k);
    for (let i = 0; i < k.length; i++) {
        const ch = k[i];
        if (unsafeChar(ch, false) || ch === ":")
            return quote(k);
    }
    return k;
}
function numToken(n) {
    if (typeof n === "bigint")
        return n.toString();
    if (Number.isNaN(n) || !Number.isFinite(n))
        return "null";
    let s = n.toString();
    if (s.startsWith("0."))
        return s.slice(1);
    if (s.startsWith("-0."))
        return "-" + s.slice(2);
    return s;
}
function writeInline(v, inWrap, top) {
    if (v === null || v === undefined)
        return "~";
    if (typeof v === "boolean")
        return v ? "true" : "false";
    if (typeof v === "number" || typeof v === "bigint")
        return numToken(v);
    if (typeof v === "string")
        return writeString(v, inWrap, top);
    if (Array.isArray(v)) {
        let out = "[";
        for (let i = 0; i < v.length; i++) {
            if (i > 0)
                out += ";";
            out += writeInline(v[i], inWrap, false);
        }
        return out + "]";
    }
    if (isPlainObject(v)) {
        let out = "{";
        const entries = Object.entries(v);
        for (let i = 0; i < entries.length; i++) {
            if (i > 0)
                out += ",";
            out += writeKey(entries[i][0]) + ":" + writeInline(entries[i][1], inWrap, false);
        }
        return out + "}";
    }
    return writeString(String(v), inWrap, top);
}
// ------------------------------------------------------------------ schema builder
function cellCount(fields) {
    let count = 0;
    for (const f of fields) {
        if (f.kind === CONST)
            continue;
        if (f.kind === OBJ && !f.wrapped && f.sub)
            count += cellCount(f.sub);
        else
            count++;
    }
    return count;
}
function collectKeys(maps) {
    const seen = new Set();
    const order = [];
    for (const m of maps) {
        for (const k of Object.keys(m)) {
            if (!seen.has(k)) {
                seen.add(k);
                order.push(k);
            }
        }
    }
    return order;
}
function buildFields(maps, o) {
    const keys = collectKeys(maps);
    if (keys.length === 0)
        return null;
    const fields = [];
    for (const k of keys) {
        const f = { name: k, kind: ANY };
        const values = maps.map(m => (k in m ? m[k] : ABSENT));
        const nonAbsent = values.filter(v => v !== ABSENT);
        const nonNull = nonAbsent.filter(v => v !== null && v !== undefined);
        let handled = false;
        if (o.nest && nonNull.length > 0) {
            // 1. Nested objects
            if (nonNull.every(isPlainObject)) {
                const subMaps = nonNull;
                const sub = buildFields(subMaps, o);
                if (sub && cellCount(sub) > 0) {
                    f.kind = OBJ;
                    f.sub = sub;
                    f.wrapped = values.some(v => v === ABSENT || v === null);
                    o.sawNested = true;
                    handled = true;
                }
            }
            // 2. Arrays of objects
            if (!handled && nonNull.every(Array.isArray)) {
                const listOfLists = nonNull;
                const allItems = [];
                let ok = true;
                let anyItems = false;
                let hasNullItem = false;
                for (const list of listOfLists) {
                    for (const item of list) {
                        if (item === null || item === undefined) {
                            hasNullItem = true;
                        }
                        else if (isPlainObject(item)) {
                            allItems.push(item);
                            anyItems = true;
                        }
                        else {
                            ok = false;
                            break;
                        }
                    }
                    if (!ok)
                        break;
                }
                if (ok && anyItems) {
                    const sub = buildFields(allItems, o);
                    if (sub && cellCount(sub) > 0) {
                        f.kind = ARR;
                        f.sub = sub;
                        f.wrapped = hasNullItem;
                        o.sawNested = true;
                        handled = true;
                    }
                }
            }
        }
        if (!handled && o.opt && nonAbsent.length === maps.length && maps.length >= 2) {
            // 1. CONST
            if (nonNull.length === maps.length) {
                const first = nonNull[0];
                if ((typeof first === "string" || typeof first === "number" || typeof first === "boolean") &&
                    nonNull.every(v => v === first)) {
                    f.kind = CONST;
                    f.constVal = first;
                    fields.push(f);
                    continue;
                }
            }
            // 2. DELTA (pure integers)
            if (nonNull.length === maps.length && nonNull.every(isInteger)) {
                const nums = nonNull.map(n => BigInt(n));
                let mono = true;
                for (let i = 1; i < nums.length; i++) {
                    if (nums[i] < nums[i - 1]) {
                        mono = false;
                        break;
                    }
                }
                if (mono && nums[nums.length - 1] > nums[0]) {
                    f.kind = DELTA;
                    f.delta = true;
                    fields.push(f);
                    continue;
                }
            }
            // 3. DICT / PREFIX for strings
            if (nonNull.length === maps.length && nonNull.every(v => typeof v === "string")) {
                const strs = nonNull;
                const unique = Array.from(new Set(strs));
                if (unique.length >= 2 && unique.length <= 16 && unique.length * 2 < strs.length) {
                    let totalLen = 0;
                    for (const u of unique)
                        totalLen += u.length;
                    if (totalLen < strs.reduce((acc, s) => acc + s.length, 0) / 2) {
                        f.kind = DICT;
                        f.dict = unique;
                        f.dictIndex = new Map(unique.map((s, idx) => [s, idx]));
                        fields.push(f);
                        continue;
                    }
                }
                // PREFIX + DELTA
                if (strs.length >= 2 && strs[0].length >= 3) {
                    let pfx = strs[0];
                    for (let i = 1; i < strs.length; i++) {
                        while (pfx.length > 0 && !strs[i].startsWith(pfx)) {
                            pfx = pfx.slice(0, -1);
                        }
                    }
                    if (pfx.length >= 3) {
                        const suffixes = strs.map(s => s.slice(pfx.length));
                        if (suffixes.every(s => /^\d+$/.test(s))) {
                            f.kind = PREFIX;
                            f.prefix = pfx;
                            f.delta = true;
                            fields.push(f);
                            continue;
                        }
                        else if (pfx.length >= 5) {
                            f.kind = PREFIX;
                            f.prefix = pfx;
                            fields.push(f);
                            continue;
                        }
                    }
                }
            }
        }
        fields.push(f);
    }
    return fields;
}
// ------------------------------------------------------------------ table writer
function writeHeaderSpecs(fields) {
    const parts = [];
    for (const f of fields) {
        let s = writeKey(f.name);
        switch (f.kind) {
            case CONST:
                s += "=" + writeInline(f.constVal, false, false);
                break;
            case OBJ:
                s += (f.wrapped ? "?{" : "{") + writeHeaderSpecs(f.sub || []) + "}";
                break;
            case ARR:
                s += (f.wrapped ? "[]?{" : "[]{") + writeHeaderSpecs(f.sub || []) + "}";
                break;
            case DICT:
                s += "@" + (f.dict || []).map(d => writeRawString(d, false)).join(";");
                break;
            case PREFIX:
                s += "^" + (needsQuoteRaw(f.prefix || "", false, true) ? quote(f.prefix || "") : f.prefix || "");
                if (f.delta)
                    s += "+";
                break;
            case DELTA:
                s += "+";
                break;
        }
        parts.push(s);
    }
    return parts.join(",");
}
function writeFields(fields, m, started, inWrap) {
    let out = "";
    for (const f of fields) {
        if (f.kind === CONST)
            continue;
        const present = f.name in m;
        const v = present ? m[f.name] : ABSENT;
        if (f.kind === OBJ) {
            if (!f.wrapped) {
                out += writeFields(f.sub || [], v || {}, started, inWrap);
            }
            else {
                if (started[0])
                    out += ",";
                started[0] = true;
                if (v === ABSENT) {
                    // empty
                }
                else if (v === null || v === undefined) {
                    out += "~";
                }
                else {
                    out += "(" + writeFields(f.sub || [], v, [false], true) + ")";
                }
            }
        }
        else if (f.kind === ARR) {
            if (started[0])
                out += ",";
            started[0] = true;
            if (v === ABSENT) {
                // empty
            }
            else if (v === null || v === undefined) {
                out += "~";
            }
            else {
                out += "[";
                const arr = v;
                for (let i = 0; i < arr.length; i++) {
                    if (i > 0)
                        out += ";";
                    const item = arr[i];
                    if (f.wrapped) {
                        if (item === null || item === undefined)
                            out += "~";
                        else
                            out += "(" + writeFields(f.sub || [], item, [false], true) + ")";
                    }
                    else {
                        out += writeFields(f.sub || [], item || {}, [false], inWrap);
                    }
                }
                out += "]";
            }
        }
        else {
            if (started[0])
                out += ",";
            started[0] = true;
            if (v !== ABSENT) {
                if (!inWrap && f.kind === ANY && f.prevVal !== undefined && f.prevVal !== null && v === f.prevVal && isRepeatShorter(v)) {
                    out += "^";
                }
                else {
                    out += writeLeaf(f, v, inWrap);
                    f.prevVal = v;
                }
            }
        }
    }
    return out;
}
function isRepeatShorter(v) {
    if (typeof v === "string") {
        return v.length > 1 || needsQuoteValue(v, false, false);
    }
    if (typeof v === "boolean")
        return true;
    if (typeof v === "number" || typeof v === "bigint") {
        const n = Number(v);
        return n <= -10 || n >= 10;
    }
    return false;
}
function writeLeaf(f, v, inWrap) {
    if (f.kind === DICT) {
        return String(f.dictIndex?.get(v) ?? 0);
    }
    if (f.kind === PREFIX) {
        const s = String(v);
        const suf = s.slice(f.prefix?.length || 0);
        if (f.delta) {
            const cur = BigInt(suf);
            const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
            const diff = f.prev === undefined ? cur : cur - prev;
            f.prev = cur;
            return diff.toString();
        }
        return writeRawString(suf, inWrap);
    }
    if (f.kind === DELTA) {
        const cur = BigInt(v);
        const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
        const diff = f.prev === undefined ? cur : cur - prev;
        f.prev = cur;
        return diff.toString();
    }
    return writeInline(v, inWrap, false);
}
function encodeTable(prefix, fields, maps, keys) {
    for (const f of fields) {
        f.prev = undefined;
        f.prevVal = undefined;
    }
    let out = prefix + writeHeaderSpecs(fields);
    for (let i = 0; i < maps.length; i++) {
        out += "\n";
        const started = [false];
        if (keys !== null) {
            out += writeRawString(keys[i], false);
            started[0] = true;
        }
        out += writeFields(fields, maps[i], started, false);
    }
    return out;
}
function encodeMatrix(coll) {
    let out = "@[]";
    for (const row of coll) {
        out += "\n";
        out += row.map(cell => writeInline(cell, false, false)).join(",");
    }
    return out;
}
function encodeWith(v, o) {
    if (Array.isArray(v)) {
        if (v.length === 0)
            return null;
        if (v.every(isPlainObject)) {
            const maps = v;
            const fields = buildFields(maps, o);
            if (!fields || cellCount(fields) === 0)
                return null;
            return encodeTable("@", fields, maps, null);
        }
        if (v.length >= 2 && v.every(Array.isArray)) {
            return encodeMatrix(v);
        }
        return null;
    }
    if (isPlainObject(v)) {
        const entries = Object.entries(v);
        if (entries.length === 0)
            return null;
        if (entries.length >= 2 && entries.every(([, val]) => isPlainObject(val))) {
            const maps = entries.map(([, val]) => val);
            const fields = buildFields(maps, o);
            if (fields && cellCount(fields) > 0) {
                return encodeTable("@{}", fields, maps, entries.map(([k]) => k));
            }
        }
        const one = [v];
        const fields = buildFields(one, o);
        if (!fields || cellCount(fields) === 0)
            return null;
        return encodeTable("@=", fields, one, null);
    }
    return null;
}
function encode(v) {
    const o = { nest: true, opt: true };
    let best = encodeWith(v, o);
    if (best !== null && o.sawNested) {
        const flat = encodeWith(v, { nest: false, opt: true });
        if (flat !== null && flat.length < best.length)
            best = flat;
    }
    if (best === null || best.length < 256) {
        const inline = writeInline(v, false, true);
        if (best === null || inline.length <= best.length)
            best = inline;
    }
    return best;
}
// ------------------------------------------------------------------ decoder
class Cursor {
    constructor(s, maxDepth, maxCollection) {
        this.p = 0;
        this.depth = 0;
        this.s = s;
        this.maxDepth = maxDepth;
        this.maxCollection = maxCollection;
    }
    eof() {
        return this.p >= this.s.length;
    }
    peek() {
        return this.s[this.p];
    }
    expect(c) {
        if (this.eof() || this.s[this.p] !== c) {
            throw this.err(`expected '${c}'`);
        }
        this.p++;
    }
    err(msg) {
        return new Error(`Invalid JDogo document at offset ${this.p}: ${msg}`);
    }
    enter() {
        if (++this.depth > this.maxDepth) {
            throw new Error(`Maximum deserialization depth exceeded: ${this.depth} > ${this.maxDepth}`);
        }
    }
    leave() {
        this.depth--;
    }
}
function parseQuoted(c) {
    c.expect('"');
    let out = "";
    while (!c.eof()) {
        const ch = c.peek();
        c.p++;
        if (ch === '"')
            return out;
        if (ch === "\\") {
            if (c.eof())
                throw c.err("unterminated string escape");
            const esc = c.peek();
            c.p++;
            switch (esc) {
                case '"':
                case "\\":
                case "/":
                    out += esc;
                    break;
                case "b":
                    out += "\b";
                    break;
                case "f":
                    out += "\f";
                    break;
                case "n":
                    out += "\n";
                    break;
                case "r":
                    out += "\r";
                    break;
                case "t":
                    out += "\t";
                    break;
                case "u": {
                    if (c.p + 4 > c.s.length)
                        throw c.err("invalid unicode escape");
                    const hex = c.s.slice(c.p, c.p + 4);
                    c.p += 4;
                    out += String.fromCharCode(parseInt(hex, 16));
                    break;
                }
                default:
                    out += esc;
            }
        }
        else {
            out += ch;
        }
    }
    throw c.err("unterminated quoted string");
}
/**
 * A bare value runs to the next ',', ']', '}', ';' or line end (and ')' inside a wrap), as in Java:
 * ':' and brackets inside it are text (timestamps, URLs, "key: value").
 */
function parseValueToken(c, inWrap) {
    const start = c.p;
    while (!c.eof()) {
        const ch = c.peek();
        if (ch === "," || ch === "\n" || ch === "\r" || ch === "]" || ch === "}" || ch === ";" || (inWrap && ch === ")"))
            break;
        c.p++;
    }
    return c.s.slice(start, c.p);
}
function parseToken(c, inWrap) {
    const start = c.p;
    while (!c.eof()) {
        const ch = c.peek();
        if (ch === "," ||
            ch === "\n" ||
            ch === "\r" ||
            ch === "[" ||
            ch === "]" ||
            ch === "{" ||
            ch === "}" ||
            ch === ":" ||
            ch === ";" ||
            (inWrap && (ch === "(" || ch === ")"))) {
            break;
        }
        c.p++;
    }
    return c.s.slice(start, c.p);
}
function parseValue(c, inWrap) {
    if (c.eof())
        return ABSENT;
    const ch = c.peek();
    if (ch === "," ||
        ch === "\n" ||
        ch === "\r" ||
        ch === "]" ||
        ch === "}" ||
        ch === ";" ||
        (inWrap && ch === ")")) {
        return ABSENT;
    }
    if (ch === '"')
        return parseQuoted(c);
    if (ch === "[") {
        c.enter();
        c.p++;
        const list = [];
        while (!c.eof() && c.peek() !== "]") {
            if (list.length >= c.maxCollection)
                throw new Error("Maximum collection size exceeded");
            const v = parseValue(c, inWrap);
            list.push(v === ABSENT ? null : v);
            if (!c.eof() && (c.peek() === ";" || c.peek() === ",")) {
                c.p++;
                continue;
            }
            break;
        }
        c.expect("]");
        c.leave();
        return list;
    }
    if (ch === "{") {
        c.enter();
        c.p++;
        const obj = {};
        while (!c.eof() && c.peek() !== "}") {
            let key;
            if (c.peek() === '"')
                key = parseQuoted(c);
            else
                key = parseToken(c, false);
            c.expect(":");
            const v = parseValue(c, inWrap);
            obj[key] = v === ABSENT ? null : v;
            if (!c.eof() && c.peek() === ",") {
                c.p++;
                continue;
            }
            break;
        }
        c.expect("}");
        c.leave();
        return obj;
    }
    const tok = parseValueToken(c, inWrap);
    if (tok === "~")
        return null;
    if (tok === "true")
        return true;
    if (tok === "false")
        return false;
    if (tok === "null")
        return null;
    if (looksNumeric(tok)) {
        if (/^-?\d+$/.test(tok)) {
            const num = Number(tok);
            return Number.isSafeInteger(num) ? num : BigInt(tok);
        }
        return Number(tok);
    }
    return tok;
}
function parseSpecs(c) {
    c.enter();
    const fields = [];
    while (true) {
        fields.push(parseSpec(c));
        if (!c.eof() && c.peek() === ",") {
            c.p++;
            continue;
        }
        break;
    }
    c.leave();
    return fields;
}
function parseSpec(c) {
    let name;
    if (!c.eof() && c.peek() === '"') {
        name = parseQuoted(c);
    }
    else {
        const start = c.p;
        while (!c.eof() && "{[?=@+^$,}\n\r".indexOf(c.peek()) < 0)
            c.p++;
        name = c.s.slice(start, c.p);
    }
    const f = { name, kind: ANY };
    if (c.eof())
        return f;
    const ch = c.peek();
    switch (ch) {
        case "{": {
            c.p++;
            f.kind = OBJ;
            f.sub = parseSpecs(c);
            c.expect("}");
            break;
        }
        case "?": {
            c.p++;
            c.expect("{");
            f.kind = OBJ;
            f.wrapped = true;
            f.sub = parseSpecs(c);
            c.expect("}");
            break;
        }
        case "[": {
            c.p++;
            c.expect("]");
            if (!c.eof() && c.peek() === "?") {
                c.p++;
                f.wrapped = true;
            }
            c.expect("{");
            f.kind = ARR;
            f.sub = parseSpecs(c);
            c.expect("}");
            break;
        }
        case "=": {
            c.p++;
            const v = parseValue(c, false);
            if (v === ABSENT)
                throw c.err("empty constant");
            f.kind = CONST;
            f.constVal = v;
            break;
        }
        case "@": {
            c.p++;
            f.kind = DICT;
            f.dict = [];
            while (true) {
                f.dict.push(c.peek() === '"' ? parseQuoted(c) : parseToken(c, false));
                if (!c.eof() && c.peek() === ";") {
                    c.p++;
                    continue;
                }
                break;
            }
            break;
        }
        case "^":
        case "$":
        case "+": {
            // Affix modifiers in any order, as the Java codec writes them: ^prefix, $suffix, + (delta).
            while (!c.eof() && (c.peek() === "^" || c.peek() === "$" || c.peek() === "+")) {
                const mod = c.peek();
                c.p++;
                if (mod === "+") {
                    if (f.kind !== PREFIX)
                        f.kind = DELTA;
                    f.delta = true;
                    continue;
                }
                f.kind = PREFIX;
                let val;
                if (!c.eof() && c.peek() === '"') {
                    val = parseQuoted(c);
                }
                else {
                    const stop = "+,}\n\r;" + (mod === "^" ? "$" : "^");
                    const start = c.p;
                    while (!c.eof() && stop.indexOf(c.peek()) < 0)
                        c.p++;
                    val = c.s.slice(start, c.p);
                }
                if (mod === "^")
                    f.prefix = val;
                else
                    f.suffix = val;
            }
            break;
        }
        default:
            break;
    }
    return f;
}
function parseFields(c, fields, target, started, inWrap) {
    for (const f of fields) {
        if (f.kind === CONST) {
            target[f.name] = f.constVal;
            continue;
        }
        if (started[0]) {
            if (!c.eof() && c.peek() === ",")
                c.p++;
        }
        started[0] = true;
        if (f.kind === OBJ) {
            if (!f.wrapped) {
                const sub = {};
                parseFields(c, f.sub || [], sub, started, inWrap);
                target[f.name] = sub;
            }
            else {
                if (c.eof() || c.peek() === "," || c.peek() === "\n" || c.peek() === "\r") {
                    // absent
                }
                else if (c.peek() === "~") {
                    c.p++;
                    target[f.name] = null;
                }
                else if (c.peek() === "(") {
                    c.p++;
                    const sub = {};
                    parseFields(c, f.sub || [], sub, [false], true);
                    c.expect(")");
                    target[f.name] = sub;
                }
            }
        }
        else if (f.kind === ARR) {
            if (c.eof() || c.peek() === "," || c.peek() === "\n" || c.peek() === "\r") {
                // absent
            }
            else if (c.peek() === "~") {
                c.p++;
                target[f.name] = null;
            }
            else if (c.peek() === "[") {
                c.p++;
                const list = [];
                while (!c.eof() && c.peek() !== "]") {
                    if (list.length >= c.maxCollection)
                        throw new Error("Maximum collection size exceeded");
                    if (f.wrapped) {
                        if (c.peek() === "~") {
                            c.p++;
                            list.push(null);
                        }
                        else if (c.peek() === "(") {
                            c.p++;
                            const sub = {};
                            parseFields(c, f.sub || [], sub, [false], true);
                            c.expect(")");
                            list.push(sub);
                        }
                    }
                    else {
                        const sub = {};
                        parseFields(c, f.sub || [], sub, [false], inWrap);
                        list.push(sub);
                    }
                    if (!c.eof() && c.peek() === ";") {
                        c.p++;
                        continue;
                    }
                    break;
                }
                c.expect("]");
                target[f.name] = list;
            }
        }
        else {
            if (c.eof() || c.peek() === "," || c.peek() === "\n" || c.peek() === "\r") {
                // absent
            }
            else {
                target[f.name] = parseLeaf(c, f, inWrap);
            }
        }
    }
}
function parseLeaf(c, f, inWrap) {
    if (f.kind === DICT) {
        const idxTok = parseToken(c, inWrap);
        const idx = parseInt(idxTok, 10);
        return f.dict?.[idx] ?? idxTok;
    }
    if (f.kind === PREFIX) {
        if (!c.eof() && c.peek() === "~") {
            c.p++;
            return null;
        }
        if (f.delta) {
            const diffTok = parseToken(c, inWrap);
            const diff = BigInt(diffTok);
            const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
            const cur = f.prev === undefined ? diff : prev + diff;
            f.prev = cur;
            return (f.prefix || "") + cur.toString() + (f.suffix || "");
        }
        const mid = c.peek() === '"' ? parseQuoted(c) : parseValueToken(c, inWrap);
        return (f.prefix || "") + mid + (f.suffix || "");
    }
    if (f.kind === DELTA) {
        const diffTok = parseToken(c, inWrap);
        const diff = BigInt(diffTok);
        const prev = f.prev !== undefined ? BigInt(f.prev) : 0n;
        const cur = f.prev === undefined ? diff : prev + diff;
        f.prev = cur;
        const num = Number(cur);
        return Number.isSafeInteger(num) ? num : cur;
    }
    if (!inWrap && c.peek() === "^") {
        const p = c.p;
        const nextChar = p + 1 < c.s.length ? c.s[p + 1] : "";
        if (p + 1 >= c.s.length || nextChar === "," || nextChar === "]" || nextChar === "}" || nextChar === ";" || nextChar === "\n" || nextChar === "\r" || (inWrap && nextChar === ")")) {
            c.p++;
            return f.prevVal;
        }
    }
    const v = parseValue(c, inWrap);
    if (v !== ABSENT)
        f.prevVal = v;
    return v;
}
const HYBRID_NUMBER_RE = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;
function readHybridScalar(c, denseCell) {
    if (c.eof())
        throw c.err("missing value");
    const ch = c.peek();
    if (ch === '"')
        return parseQuoted(c);
    if (!denseCell && (ch === "{" || ch === "["))
        return parseValue(c, false);
    const start = c.p;
    while (!c.eof()) {
        const x = c.peek();
        if (x === " " || x === "\n" || (denseCell && x === ","))
            break;
        c.p++;
    }
    const tok = c.s.slice(start, c.p);
    if (!tok)
        throw c.err("empty value");
    if (tok === "~")
        return null;
    if (tok === "true")
        return true;
    if (tok === "false")
        return false;
    if (HYBRID_NUMBER_RE.test(tok)) {
        if (/^-?\d+$/.test(tok)) {
            const num = Number(tok);
            return Number.isSafeInteger(num) ? num : BigInt(tok);
        }
        return Number(tok);
    }
    return tok;
}
/** Hybrid rows: '@:a,b' then per line the a,b cells as CSV, then ' name=value' for each other field. */
function decodeHybrid(c) {
    c.p = 2;
    const dense = [];
    while (!c.eof() && c.peek() !== "\n") {
        const st = c.p;
        while (!c.eof() && c.peek() !== "," && c.peek() !== "\n")
            c.p++;
        dense.push(c.s.slice(st, c.p));
        if (!c.eof() && c.peek() === ",")
            c.p++;
    }
    const rows = [];
    while (!c.eof()) {
        c.expect("\n");
        if (rows.length >= c.maxCollection)
            throw new Error("Maximum collection size exceeded");
        const row = {};
        dense.forEach((name, i) => {
            if (i > 0)
                c.expect(",");
            row[name] = readHybridScalar(c, true);
        });
        let first = dense.length === 0;
        while (!c.eof() && c.peek() !== "\n") {
            if (!first)
                c.expect(" ");
            first = false;
            const st = c.p;
            while (!c.eof() && c.peek() !== "=" && c.peek() !== " " && c.peek() !== "\n")
                c.p++;
            const key = c.s.slice(st, c.p);
            if (!key)
                throw c.err("empty field name");
            c.expect("=");
            row[key] = readHybridScalar(c, false);
        }
        rows.push(row);
    }
    return rows;
}
function decode(text, maxDepth = 64, maxCollection = 100000) {
    let end = text.length;
    while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r"))
        end--;
    const s = end === text.length ? text : text.slice(0, end);
    if (!s)
        return null;
    const c = new Cursor(s, maxDepth, maxCollection);
    if (s[0] !== "@") {
        const v = parseValue(c, false);
        if (v === ABSENT)
            throw c.err("empty value");
        if (!c.eof())
            throw c.err("unexpected trailing data");
        return v;
    }
    c.p = 1;
    if (s.startsWith(":", 1))
        return decodeHybrid(c);
    if (s.startsWith("[]", 1)) {
        c.p = 3;
        const rows = [];
        while (!c.eof()) {
            c.expect("\n");
            if (rows.length >= c.maxCollection)
                throw new Error("Maximum collection size exceeded");
            const row = [];
            while (true) {
                const v = parseValue(c, false);
                if (v === ABSENT)
                    throw c.err("empty matrix cell");
                row.push(v);
                if (!c.eof() && c.peek() === ",") {
                    c.p++;
                    continue;
                }
                break;
            }
            rows.push(row);
        }
        return rows;
    }
    let mode = 0; // 0 list, 1 single object, 2 keyed map
    if (s.startsWith("=", 1)) {
        mode = 1;
        c.p = 2;
    }
    else if (s.startsWith("{}", 1)) {
        mode = 2;
        c.p = 3;
    }
    const fields = parseSpecs(c);
    for (const f of fields) {
        f.prev = undefined;
        f.prevVal = undefined;
    }
    if (mode === 0) {
        const rows = [];
        while (!c.eof()) {
            c.expect("\n");
            if (rows.length >= c.maxCollection)
                throw new Error("Maximum collection size exceeded");
            const row = {};
            parseFields(c, fields, row, [false], false);
            rows.push(row);
        }
        return rows;
    }
    if (mode === 1) {
        if (!c.eof()) {
            c.expect("\n");
            const obj = {};
            parseFields(c, fields, obj, [false], false);
            return obj;
        }
        return {};
    }
    // mode 2: keyed
    const map = {};
    while (!c.eof()) {
        c.expect("\n");
        if (Object.keys(map).length >= c.maxCollection)
            throw new Error("Maximum collection size exceeded");
        const key = c.peek() === '"' ? parseQuoted(c) : parseToken(c, false);
        const row = {};
        parseFields(c, fields, row, [true], false);
        map[key] = row;
    }
    return map;
}
function* iterDecode(text, maxDepth = 64) {
    let end = text.length;
    while (end > 0 && (text[end - 1] === "\n" || text[end - 1] === "\r"))
        end--;
    const s = end === text.length ? text : text.slice(0, end);
    if (!s)
        return;
    const c = new Cursor(s, maxDepth, 100000000);
    if (s[0] !== "@") {
        const v = parseValue(c, false);
        if (v === ABSENT)
            throw c.err("empty value");
        if (!c.eof())
            throw c.err("unexpected trailing data");
        if (Array.isArray(v)) {
            for (const item of v)
                yield item;
        }
        else {
            yield v;
        }
        return;
    }
    c.p = 1;
    if (s.startsWith(":", 1)) {
        const dense = [];
        c.p = 2;
        while (!c.eof() && c.peek() !== "\n") {
            if (dense.length > 0)
                c.expect(",");
            const st = c.p;
            while (!c.eof() && c.peek() !== "," && c.peek() !== "\n")
                c.p++;
            const name = c.s.slice(st, c.p);
            if (!name)
                throw c.err("empty dense column name");
            dense.push(name);
        }
        while (!c.eof()) {
            c.expect("\n");
            const row = {};
            dense.forEach((name, i) => {
                if (i > 0)
                    c.expect(",");
                row[name] = readHybridScalar(c, true);
            });
            let first = dense.length === 0;
            while (!c.eof() && c.peek() !== "\n") {
                if (!first)
                    c.expect(" ");
                first = false;
                const st = c.p;
                while (!c.eof() && c.peek() !== "=" && c.peek() !== " " && c.peek() !== "\n")
                    c.p++;
                const key = c.s.slice(st, c.p);
                if (!key)
                    throw c.err("empty field name");
                c.expect("=");
                row[key] = readHybridScalar(c, false);
            }
            yield row;
        }
        return;
    }
    if (s.startsWith("[]", 1)) {
        c.p = 3;
        while (!c.eof()) {
            c.expect("\n");
            const row = [];
            while (true) {
                const v = parseValue(c, false);
                if (v === ABSENT)
                    throw c.err("empty matrix cell");
                row.push(v);
                if (!c.eof() && c.peek() === ",") {
                    c.p++;
                    continue;
                }
                break;
            }
            yield row;
        }
        return;
    }
    let mode = 0; // 0 list, 1 single object, 2 keyed map
    if (s.startsWith("=", 1)) {
        mode = 1;
        c.p = 2;
    }
    else if (s.startsWith("{}", 1)) {
        mode = 2;
        c.p = 3;
    }
    const fields = parseSpecs(c);
    for (const f of fields) {
        f.prev = undefined;
        f.prevVal = undefined;
    }
    if (mode === 0) {
        while (!c.eof()) {
            c.expect("\n");
            const row = {};
            parseFields(c, fields, row, [false], false);
            yield row;
        }
        return;
    }
    if (mode === 1) {
        if (!c.eof()) {
            c.expect("\n");
            const obj = {};
            parseFields(c, fields, obj, [false], false);
            yield obj;
        }
        return;
    }
    // mode 2: keyed
    while (!c.eof()) {
        c.expect("\n");
        const key = c.peek() === '"' ? parseQuoted(c) : parseToken(c, false);
        const row = {};
        parseFields(c, fields, row, [true], false);
        yield [key, row];
    }
}
