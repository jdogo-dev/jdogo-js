"use strict";
/**
 * Streaming decoder for the older 1.x compact format ('|'-separated rows).
 * For the JDogo document format (docEncode / DocStreamWriter output) use DocStreamReader.
 * Compatible with Vercel AI SDK, Node.js Readable streams, and Fetch ReadableStream.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.StreamingJDogoDecoder = void 0;
const compact_1 = require("./compact");
class StreamingJDogoDecoder {
    constructor(options) {
        this.buffer = "";
        this.headers = null;
        if (options?.onRow) {
            this.onRowCallback = options.onRow;
        }
    }
    /**
     * Feed a chunk of raw text from the streaming response.
     * Returns an array of zero or more fully parsed record objects that completed in this chunk.
     */
    feed(chunk) {
        this.buffer += chunk;
        const completedRows = [];
        let newlineIdx;
        while ((newlineIdx = this.buffer.indexOf("\n")) !== -1) {
            const line = this.buffer.substring(0, newlineIdx).replace(/\r$/, "").trim();
            this.buffer = this.buffer.substring(newlineIdx + 1);
            if (!line) {
                continue;
            }
            const parsed = this.processLine(line);
            if (parsed) {
                completedRows.push(parsed);
                if (this.onRowCallback) {
                    this.onRowCallback(parsed);
                }
            }
        }
        return completedRows;
    }
    /**
     * Signals the end of the input stream, processing any remaining buffered line.
     */
    end() {
        const completedRows = [];
        const remaining = this.buffer.replace(/\r$/, "").trim();
        this.buffer = "";
        if (remaining) {
            const parsed = this.processLine(remaining);
            if (parsed) {
                completedRows.push(parsed);
                if (this.onRowCallback) {
                    this.onRowCallback(parsed);
                }
            }
        }
        return completedRows;
    }
    /**
     * Async generator that consumes an async iterable of string chunks and yields parsed objects.
     */
    static async *decodeStream(source) {
        const decoder = new StreamingJDogoDecoder();
        for await (const chunk of source) {
            const rows = decoder.feed(chunk);
            for (const row of rows) {
                yield row;
            }
        }
        const finalRows = decoder.end();
        for (const row of finalRows) {
            yield row;
        }
    }
    processLine(line) {
        if (line.startsWith("@")) {
            // Header row
            this.headers = line
                .substring(1)
                .split(",")
                .map((h) => h.trim());
            return null;
        }
        if (!this.headers) {
            // Line arrived before header or non-tabular line
            return null;
        }
        const tokens = (0, compact_1.splitRespectingEscapes)(line, "|");
        const record = {};
        for (let i = 0; i < this.headers.length; i++) {
            const key = this.headers[i];
            if (i < tokens.length) {
                record[key] = (0, compact_1.unescapeValue)(tokens[i]);
            }
            else {
                record[key] = null;
            }
        }
        return record;
    }
}
exports.StreamingJDogoDecoder = StreamingJDogoDecoder;
