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
exports.docDecode = exports.docEncode = exports.doc = void 0;
exports.stringify = stringify;
exports.parse = parse;
__exportStar(require("./compact"), exports);
__exportStar(require("./typed"), exports);
__exportStar(require("./optimizer"), exports);
__exportStar(require("./streaming"), exports);
__exportStar(require("./vercel"), exports);
exports.doc = __importStar(require("./doc"));
var doc_1 = require("./doc");
Object.defineProperty(exports, "docEncode", { enumerable: true, get: function () { return doc_1.encode; } });
Object.defineProperty(exports, "docDecode", { enumerable: true, get: function () { return doc_1.decode; } });
const compact_1 = require("./compact");
const typed_1 = require("./typed");
function stringify(obj, mode = "compact") {
    return mode === "typed" ? (0, typed_1.typedEncode)(obj) : (0, compact_1.compactEncode)(obj);
}
function parse(text) {
    if (text.trim().startsWith("!JDOGO/2")) {
        return (0, typed_1.typedDecode)(text);
    }
    return (0, compact_1.compactDecode)(text);
}
