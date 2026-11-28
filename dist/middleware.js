"use strict";
/**
 * Drop-in Web Framework Middleware & Response Helpers for JDogo (TypeScript).
 * Supports Express, Next.js App Router, Fastify, and Web standard Fetch API.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.APPLICATION_JDOGO_TYPED = exports.APPLICATION_JDOGO_COMPACT = exports.APPLICATION_JDOGO = void 0;
exports.isJDogoMediaType = isJDogoMediaType;
exports.parseJDogoBody = parseJDogoBody;
exports.formatJDogoBody = formatJDogoBody;
exports.jdogoExpressMiddleware = jdogoExpressMiddleware;
exports.jdogoResponse = jdogoResponse;
const compact_1 = require("./compact");
const typed_1 = require("./typed");
const doc_1 = require("./doc");
exports.APPLICATION_JDOGO = "application/jdogo";
exports.APPLICATION_JDOGO_COMPACT = "application/jdogo+compact";
exports.APPLICATION_JDOGO_TYPED = "application/jdogo+typed";
function isJDogoMediaType(mediaType) {
    if (!mediaType)
        return false;
    const mt = mediaType.toLowerCase();
    return (mt.includes(exports.APPLICATION_JDOGO) ||
        mt.includes(exports.APPLICATION_JDOGO_COMPACT) ||
        mt.includes(exports.APPLICATION_JDOGO_TYPED));
}
function parseJDogoBody(text, mediaType) {
    if (text.charCodeAt(0) === 0xfeff)
        text = text.slice(1);
    if ((mediaType && mediaType.includes("typed")) || text.trim().startsWith("!JDOGO/2")) {
        return (0, typed_1.typedDecode)(text);
    }
    // 2.x document first (it also reads plain JSON); 1.x only for text that carries 1.x markers
    try {
        return (0, doc_1.decode)(text);
    }
    catch (e) {
        if ((0, doc_1.looksV1)(text))
            return (0, compact_1.compactDecode)(text);
        throw e;
    }
}
function formatJDogoBody(data, mode = "compact") {
    if (mode === "typed")
        return (0, typed_1.typedEncode)(data);
    if (mode === "v1")
        return (0, compact_1.compactEncode)(data); // the old 1.x format, for clients that cannot read 2.x yet
    return (0, doc_1.encode)(data); // lossless 2.x document
}
/**
 * Express middleware for transparent JDogo negotiation.
 * - Parses incoming application/jdogo request bodies into req.body
 * - Serializes outgoing res.json calls to JDogo when Accept: application/jdogo is present.
 */
function jdogoExpressMiddleware(options = {}) {
    const defaultMode = options.defaultMode || "compact";
    return function (req, res, next) {
        const contentType = req.headers["content-type"];
        if (isJDogoMediaType(contentType) && typeof req.body === "string") {
            try {
                req.body = parseJDogoBody(req.body, contentType);
            }
            catch (e) {
                // Fallback or leave as string
            }
        }
        const accept = req.headers["accept"] || "";
        if (isJDogoMediaType(accept)) {
            const originalJson = res.json.bind(res);
            res.json = function (obj) {
                const mode = accept.includes("typed") ? "typed" : defaultMode;
                const jdogoText = formatJDogoBody(obj, mode);
                res.setHeader("Content-Type", `${exports.APPLICATION_JDOGO}; charset=utf-8`);
                res.setHeader("X-Serialized-By", "JDogo-2.0");
                return res.send(jdogoText);
            };
        }
        next();
    };
}
/**
 * Creates a standard Web Response object formatted with JDogo.
 * Designed for Next.js App Router (route.ts), Remix, Cloudflare Workers, or vanilla Fetch API.
 */
function jdogoResponse(data, init) {
    const mode = init?.mode || "compact";
    const bodyText = formatJDogoBody(data, mode);
    const headers = new Headers(init?.headers);
    headers.set("Content-Type", `${exports.APPLICATION_JDOGO}; charset=utf-8`);
    headers.set("X-Serialized-By", "JDogo-2.0");
    return new Response(bodyText, {
        status: init?.status ?? 200,
        statusText: init?.statusText,
        headers
    });
}
