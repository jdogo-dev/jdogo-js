"use strict";
/**
 * JDogo TypeScript / JavaScript SDK
 * Ultra-compact, LLM-optimized serialization format.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPlainTable = exports.formatPrompt = exports.instructionFor = exports.encodeLegibleKeysDense = exports.encodeLegibleKeys = exports.legible = exports.JDogo = exports.decode = exports.encode = exports.MAX_DEPTH = exports.looksV1 = exports.DocStreamWriter = exports.DocStreamReader = exports.iterDocDecode = exports.docDecode = exports.docEncode = exports.providers = exports.context = exports.doc = void 0;
exports.encodeReadable = encodeReadable;
exports.stringify = stringify;
exports.parse = parse;
exports.readAuto = readAuto;
exports.toColumnar = toColumnar;
__exportStar(require("./compact"), exports);
__exportStar(require("./typed"), exports);
__exportStar(require("./optimizer"), exports);
__exportStar(require("./streaming"), exports);
__exportStar(require("./vercel"), exports);
__exportStar(require("./ai"), exports);
__exportStar(require("./compute"), exports);
__exportStar(require("./middleware"), exports);
__exportStar(require("./adapters"), exports);
__exportStar(require("./cli"), exports);
exports.doc = __importStar(require("./doc"));
exports.context = __importStar(require("./context"));
exports.providers = __importStar(require("./providers"));
var doc_1 = require("./doc");
Object.defineProperty(exports, "docEncode", { enumerable: true, get: function () { return doc_1.encode; } });
Object.defineProperty(exports, "docDecode", { enumerable: true, get: function () { return doc_1.decode; } });
Object.defineProperty(exports, "iterDocDecode", { enumerable: true, get: function () { return doc_1.iterDecode; } });
Object.defineProperty(exports, "DocStreamReader", { enumerable: true, get: function () { return doc_1.DocStreamReader; } });
Object.defineProperty(exports, "DocStreamWriter", { enumerable: true, get: function () { return doc_1.DocStreamWriter; } });
Object.defineProperty(exports, "looksV1", { enumerable: true, get: function () { return doc_1.looksV1; } });
const compact_1 = require("./compact");
const legible_1 = require("./legible");
const typed_1 = require("./typed");
const doc_2 = require("./doc");
/**
 * Readable JDogo: full key names and full values, with no deltas, hoisted prefixes or ditto marks.
 * Larger than docEncode, but easy to read in logs. Decode it with docDecode. Same output as the
 * Java (DocCodec.encodeLegibleKeys) and Python (encode_readable) SDKs.
 */
function encodeReadable(obj) {
    return (0, legible_1.encodeLegibleKeys)(obj);
}
exports.MAX_DEPTH = 64;
/** Refuse values nested deeper than every JDogo decoder reads, so stringify never writes text parse would reject. */
function checkDepth(obj, maxDepth = exports.MAX_DEPTH) {
    const stack = [[obj, 1]];
    while (stack.length) {
        const [v, d] = stack.pop();
        if (v === null || typeof v !== "object")
            continue;
        if (d > maxDepth)
            throw new Error(`Maximum recursion depth exceeded: ${d} > ${maxDepth}`);
        const children = Array.isArray(v) ? v : Object.values(v);
        for (const c of children)
            stack.push([c, d + 1]);
    }
}
/**
 * Serialize to JDogo text. "compact" (default) is the lossless document format, the same text as
 * docEncode and Java's DocCodec.encode. "v1" writes the older 1.x pipe-delimited format, kept only
 * for systems that still read it; it is not lossless.
 */
function stringify(obj, mode = "compact") {
    if (mode !== "v1")
        checkDepth(obj);
    switch (mode) {
        case "typed": return (0, typed_1.typedEncode)(obj);
        case "readable": return (0, legible_1.encodeLegibleKeys)(obj);
        case "v1": return (0, compact_1.compactEncode)(obj);
        case "compact": return (0, doc_2.encode)(obj);
        default: throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact, typed, readable or v1`);
    }
}
/**
 * Parse JDogo text. format "auto" (default) reads typed (!JDOGO/2) and document text, and falls
 * back to the 1.x reader when the text is not a valid document, so older text still parses.
 */
/** Reads a 2.x document (which includes any JSON) or typed text. Text written by 1.x still loads: when it is
 *  not a valid document and carries a 1.x marker ('|'-separated rows), the 1.x reader is used. Anything
 *  else that does not parse throws; it is never turned into made-up values. */
function parse(text, format = "auto") {
    if (format === "v1")
        return (0, compact_1.compactDecode)(text);
    if (text.charCodeAt(0) === 0xfeff)
        text = text.slice(1);
    if (text.trim().startsWith("!JDOGO/2"))
        return (0, typed_1.typedDecode)(text);
    if (format === "doc")
        return (0, doc_2.decode)(text);
    if (format !== "auto")
        throw new Error(`unknown format ${JSON.stringify(format)}: use auto, doc or v1`);
    return readAuto(text);
}
/** The reading rule parse() and the HTTP middleware share. */
function readAuto(text) {
    if (text.charCodeAt(0) === 0xfeff)
        text = text.slice(1);
    if (text.trim().startsWith("!JDOGO/2"))
        return (0, typed_1.typedDecode)(text);
    try {
        return (0, doc_2.decode)(text);
    }
    catch (e) {
        if ((0, doc_2.looksV1)(text))
            return (0, compact_1.compactDecode)(text);
        throw e;
    }
}
function toColumnar(text) {
    const rows = parse(text);
    if (!Array.isArray(rows) || rows.length === 0 || typeof rows[0] !== "object" || rows[0] === null) {
        return {};
    }
    const cols = Object.keys(rows[0]);
    const res = {};
    for (const c of cols)
        res[c] = [];
    for (const r of rows) {
        for (const c of cols) {
            res[c].push(r[c]);
        }
    }
    return res;
}
const encode = (obj, mode = "compact") => stringify(obj, mode);
exports.encode = encode;
const decode = (text, format = "auto") => parse(text, format);
exports.decode = decode;
exports.JDogo = {
    encode: exports.encode,
    decode: exports.decode,
    toColumnar,
    stringify,
    parse
};
exports.legible = __importStar(require("./legible"));
var legible_2 = require("./legible");
Object.defineProperty(exports, "encodeLegibleKeys", { enumerable: true, get: function () { return legible_2.encodeLegibleKeys; } });
Object.defineProperty(exports, "encodeLegibleKeysDense", { enumerable: true, get: function () { return legible_2.encodeLegibleKeysDense; } });
Object.defineProperty(exports, "instructionFor", { enumerable: true, get: function () { return legible_2.instructionFor; } });
Object.defineProperty(exports, "formatPrompt", { enumerable: true, get: function () { return legible_2.formatPrompt; } });
Object.defineProperty(exports, "isPlainTable", { enumerable: true, get: function () { return legible_2.isPlainTable; } });
