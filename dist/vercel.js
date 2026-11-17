"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createJDogoStreamTransformer = createJDogoStreamTransformer;
const streaming_1 = require("./streaming");
/**
 * Creates a TransformStream compatible with the Vercel AI SDK and Web Streams API.
 * Converts chunked incoming JDogo LLM text tokens into parsed structured JavaScript objects in real-time.
 */
// Use global TransformStream if available (browsers, Bun, Deno, modern Node, Edge), fallback to stream/web for Node 16/18
const StreamImpl = typeof TransformStream !== 'undefined'
    ? TransformStream
    : (typeof require === 'function' ? require('stream/web').TransformStream : undefined);
function createJDogoStreamTransformer() {
    if (!StreamImpl) {
        throw new Error('TransformStream is not available in the current environment.');
    }
    const decoder = new streaming_1.StreamingJDogoDecoder();
    return new StreamImpl({
        transform(chunk, controller) {
            const rows = decoder.feed(chunk);
            for (const row of rows) {
                controller.enqueue(row);
            }
        },
        flush(controller) {
            const remaining = decoder.end();
            for (const row of remaining) {
                controller.enqueue(row);
            }
        }
    });
}
