"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    Object.defineProperty(o, k2, { enumerable: true, get: function() { return m[k]; } });
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.parse = exports.stringify = void 0;

__exportStar(require("./compact"), exports);
__exportStar(require("./typed"), exports);
__exportStar(require("./optimizer"), exports);

const compact_1 = require("./compact");
const typed_1 = require("./typed");

function stringify(obj, mode = "compact") {
    return mode === "typed" ? (0, typed_1.typedEncode)(obj) : (0, compact_1.compactEncode)(obj);
}
exports.stringify = stringify;

function parse(text) {
    if (text.trim().startsWith("!JDOGO/2")) {
        return (0, typed_1.typedDecode)(text);
    }
    return (0, compact_1.compactDecode)(text);
}
exports.parse = parse;
