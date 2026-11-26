"use strict";
/**
 * JDogo Typed Format Encoder and Decoder for TypeScript / JavaScript.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.inferType = inferType;
exports.typedEncode = typedEncode;
exports.typedEncodeV1 = typedEncodeV1;
exports.typedDecode = typedDecode;
const doc_1 = require("./doc");
const compact_1 = require("./compact");
const MAGIC_HEADER = "!JDOGO/2 @mode TYPED";
function inferType(val) {
    if (val === null || val === undefined)
        return "any";
    if (typeof val === "boolean")
        return "bool";
    if (typeof val === "number") {
        return Number.isInteger(val) ? "int32" : "double";
    }
    if (typeof val === "bigint")
        return "int64";
    if (typeof val === "string")
        return "string";
    if (Array.isArray(val))
        return "list";
    if (typeof val === "object")
        return "map";
    return "string";
}
const DOC_MARKER = "!JDOGO/2 @doc\n";
/**
 * Typed JDogo, as the Java SDK writes it: the '!JDOGO/2 @doc' line, then the JDogo document (docEncode),
 * which keeps every JSON type exactly. Java, Python and TypeScript read it.
 */
function typedEncode(obj) {
    if (obj === null || obj === undefined)
        return "!JDOGO/2 @mode TYPED\nnull"; // as Java writes null
    return DOC_MARKER + (0, doc_1.encode)(obj);
}
/**
 * The older typed layout ('@mode TYPED', '|'-separated rows). Kept for reference; it lost values such as
 * strings containing '|' or ',' and empty objects, and Java does not read it.
 */
function typedEncodeV1(obj) {
    if (obj === null || obj === undefined) {
        return `${MAGIC_HEADER}\nnull`;
    }
    if (Array.isArray(obj)) {
        if (obj.length === 0) {
            return `${MAGIC_HEADER} @list empty\n`;
        }
        const first = obj.find(x => x !== null && x !== undefined);
        if (first === undefined) {
            return `${MAGIC_HEADER} @list nulls count=${obj.length}\n`;
        }
        if (typeof first !== "object" || Array.isArray(first)) {
            const t = inferType(first);
            const items = obj.map(x => (0, compact_1.escapeValue)(x));
            return `${MAGIC_HEADER} @type list<${t}>\n[` + items.join(",") + "]";
        }
        const fieldsMap = new Map();
        for (const item of obj) {
            if (item && typeof item === "object" && !Array.isArray(item)) {
                for (const [k, v] of Object.entries(item)) {
                    if (!fieldsMap.has(k) || fieldsMap.get(k) === "any") {
                        fieldsMap.set(k, inferType(v));
                    }
                }
            }
        }
        const fieldSpecs = [];
        const fieldNames = [];
        fieldsMap.forEach((type, name) => {
            fieldSpecs.push(`${name}:${type}`);
            fieldNames.push(name);
        });
        const header = `${MAGIC_HEADER}\n@fields ` + fieldSpecs.join(",");
        const rows = [header];
        for (const item of obj) {
            if (item === null || item === undefined) {
                rows.push("null");
            }
            else if (typeof item === "object" && !Array.isArray(item)) {
                const rowVals = fieldNames.map(f => (0, compact_1.escapeValue)(item[f]));
                rows.push(rowVals.join("|"));
            }
            else {
                rows.push((0, compact_1.escapeValue)(item));
            }
        }
        return rows.join("\n");
    }
    if (typeof obj === "object") {
        const entries = Object.entries(obj);
        const fieldSpecs = entries.map(([k, v]) => `${k}:${inferType(v)}`);
        const header = `${MAGIC_HEADER}\n@fields ` + fieldSpecs.join(",");
        const row = entries.map(([, v]) => (0, compact_1.escapeValue)(v)).join("|");
        return header + "\n" + row;
    }
    const t = inferType(obj);
    return `${MAGIC_HEADER} @type ${t}\n` + (0, compact_1.escapeValue)(obj);
}
function typedDecode(text, options = {}) {
    if (!text)
        return null;
    const maxPayload = options.maxPayloadBytes ?? compact_1.DEFAULT_MAX_PAYLOAD_BYTES;
    const maxCollection = options.maxCollectionSize ?? compact_1.DEFAULT_MAX_COLLECTION_SIZE;
    if (new TextEncoder().encode(text).length > maxPayload) {
        throw new Error(`Payload size exceeds maximum allowed limit of ${maxPayload} bytes`);
    }
    for (const marker of [DOC_MARKER, "!JDOGO/2 @doc\r\n"]) {
        if (text.startsWith(marker))
            return (0, doc_1.decode)(text.slice(marker.length), 64, maxCollection);
    }
    let s = text.trim();
    if (s.startsWith(MAGIC_HEADER)) {
        s = s.substring(MAGIC_HEADER.length).trim();
    }
    if (s === "null" || s === "~")
        return null;
    if (s.startsWith("@list empty"))
        return [];
    if (s.startsWith("@list nulls")) {
        const match = s.split("count=");
        if (match.length > 1) {
            const count = parseInt(match[1].split(/\s+/)[0], 10);
            if (count > maxCollection) {
                throw new Error(`Collection size ${count} exceeds maximum allowed limit of ${maxCollection}`);
            }
            return isNaN(count) ? [] : new Array(count).fill(null);
        }
        return [];
    }
    const lines = s.split(/\r?\n/).filter(line => line.length > 0);
    if (lines.length === 0)
        return null;
    if (lines[0].startsWith("@type ")) {
        const rest = lines.slice(1).join("\n").trim();
        if (rest.startsWith("[") && rest.endsWith("]")) {
            const inner = rest.substring(1, rest.length - 1).trim();
            if (!inner)
                return [];
            const parts = (0, compact_1.splitRespectingEscapes)(inner, ",");
            if (parts.length > maxCollection) {
                throw new Error(`Collection size ${parts.length} exceeds maximum allowed limit of ${maxCollection}`);
            }
            return parts.map(p => (0, compact_1.unescapeValue)(p.trim()));
        }
        return (0, compact_1.unescapeValue)(rest);
    }
    if (!lines[0].startsWith("@fields ")) {
        return (0, compact_1.unescapeValue)(s);
    }
    const fieldLine = lines[0].substring("@fields ".length).trim();
    const fieldsWithTypes = (0, compact_1.splitRespectingEscapes)(fieldLine, ",").map(f => f.trim());
    const fieldNames = fieldsWithTypes.map(f => (f.includes(":") ? f.split(":")[0].trim() : f));
    const rows = lines.slice(1);
    if (rows.length > maxCollection) {
        throw new Error(`Collection size ${rows.length} exceeds maximum allowed limit of ${maxCollection}`);
    }
    const result = [];
    for (const line of rows) {
        if (line === "null") {
            result.push(null);
            continue;
        }
        const vals = (0, compact_1.splitRespectingEscapes)(line, "|");
        const item = {};
        for (let i = 0; i < fieldNames.length; i++) {
            const valStr = i < vals.length ? vals[i] : "~";
            item[fieldNames[i]] = (0, compact_1.unescapeValue)(valStr);
        }
        result.push(item);
    }
    return result.length > 1 ? result : (result.length === 1 ? result[0] : []);
}
