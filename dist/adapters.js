"use strict";
/**
 * AI Framework Adapters & Tool Calling Helpers for TypeScript / JavaScript.
 * Compatible with Vercel AI SDK, LangChain.js, LlamaIndex.TS, and generic agentic toolsets.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.toSchemaCard = toSchemaCard;
exports.createJDogoTool = createJDogoTool;
exports.compressDocuments = compressDocuments;
const doc_1 = require("./doc");
const compact_1 = require("./compact");
const typed_1 = require("./typed");
const compute_1 = require("./compute");
const optimizer_1 = require("./optimizer");
/**
 * Serializes any row array into a hoisted JDogo Schema Card.
 */
function toSchemaCard(rows) {
    return (0, compute_1.generateSchemaCard)(rows);
}
/**
 * Creates an agent-compatible tool definition where the result of execute() is
 * automatically encoded into ultra-compact JDogo format, reducing prompt context overhead.
 */
function createJDogoTool(opts) {
    const mode = opts.mode || "doc";
    const includeInstruction = opts.includeInstruction ?? false;
    return {
        name: opts.name,
        description: opts.description,
        parameters: opts.parameters,
        execute: async (args) => {
            const raw = await opts.execute(args);
            if (raw === null || raw === undefined) {
                return "";
            }
            let encoded;
            if (mode === "schema_card") {
                if (Array.isArray(raw)) {
                    encoded = (0, compute_1.generateSchemaCard)(raw);
                    if (includeInstruction) {
                        encoded = `${compute_1.COMPUTE_ROUTING_INSTRUCTION}\n${encoded}`;
                    }
                }
                else {
                    encoded = String(raw);
                }
            }
            else if (mode === "compact") {
                encoded = (0, compact_1.compactEncode)(raw);
                if (includeInstruction) {
                    encoded = `${optimizer_1.JDOGO_LLM_INSTRUCTION}\n${encoded}`;
                }
            }
            else if (mode === "typed") {
                encoded = (0, typed_1.typedEncode)(raw);
            }
            else {
                // default "doc" mode
                if (Array.isArray(raw) || typeof raw === "object") {
                    encoded = (0, doc_1.encode)(raw);
                    if (includeInstruction) {
                        encoded = `${optimizer_1.JDOGO_LLM_INSTRUCTION}\n${encoded}`;
                    }
                }
                else {
                    encoded = String(raw);
                }
            }
            return encoded;
        }
    };
}
/**
 * Compresses an array of retrieved documents or structured records into a compact JDogo string.
 */
function compressDocuments(documents, options = {}) {
    const mode = options.mode || "compact";
    const includeInstruction = options.includeInstruction ?? true;
    if (!documents || documents.length === 0) {
        return "";
    }
    // Extract pageContent + metadata if LangChain-style Document
    const extracted = documents.map(doc => {
        if (doc && typeof doc === "object" && "pageContent" in doc) {
            return {
                content: doc.pageContent,
                ...(doc.metadata && typeof doc.metadata === "object" ? doc.metadata : {})
            };
        }
        return doc;
    });
    let encoded;
    if (mode === "schema_card") {
        encoded = (0, compute_1.generateSchemaCard)(extracted);
        if (includeInstruction) {
            return `${compute_1.COMPUTE_ROUTING_INSTRUCTION}\n${encoded}`;
        }
        return encoded;
    }
    else if (mode === "typed") {
        return (0, typed_1.typedEncode)(extracted);
    }
    else if (mode === "doc") {
        encoded = (0, doc_1.encode)(extracted);
    }
    else {
        encoded = (0, compact_1.compactEncode)(extracted);
    }
    if (includeInstruction) {
        return `${optimizer_1.JDOGO_LLM_INSTRUCTION}\n${encoded}`;
    }
    return encoded;
}
