/**
 * JDogo 2.0 Document Codec for TypeScript / JavaScript.
 *
 * Lossless, order-preserving encoding of generic JSON-like trees
 * (objects, arrays, strings, numbers, booleans, null).
 * Matches com.jdogo.core.doc.DocCodec in Java byte-for-byte.
 */
/** One value on one line, readable on its own by decode(); a string that would start a document is quoted. */
export declare function encodeValue(v: unknown): string;
export declare function encode(v: unknown): string;
/**
 * Decode a JDogo document. Limits match the other SDKs and the spec (depth 64, 100,000 items).
 * Bad input always throws a plain Error, even when a caller raises maxDepth past the JavaScript stack.
 */
export declare function decode(text: string, maxDepth?: number, maxCollection?: number): unknown;
export declare function iterDecode(text: string, maxDepth?: number): Generator<unknown>;
/**
 * Reads a JDogo table ('@' header) from text that arrives in pieces, such as a model's streamed answer or
 * a network response. Call feed() with each piece: it returns the rows completed so far. Call end() once
 * at the end. Rows are read with the same rules as decode(), so decode(wholeText) gives the same rows.
 */
export declare class DocStreamReader {
    private maxDepth;
    private maxCollection;
    private buffer;
    private fields;
    private count;
    constructor(maxDepth?: number, maxCollection?: number);
    feed(chunk: string): Record<string, unknown>[];
    end(): Record<string, unknown>[];
    static decodeStream(source: AsyncIterable<string>, maxDepth?: number, maxCollection?: number): AsyncGenerator<Record<string, unknown>>;
    private line;
}
/**
 * Writes a JDogo table one row at a time. Each call returns the text to send (the header comes with the
 * first row). Cells use the same rules as encode(), so every JDogo reader reads the rows back exactly.
 */
export declare class DocStreamWriter {
    private names;
    private prev;
    rowCount: number;
    header(names: string[]): string;
    row(row: Record<string, unknown>): string;
}
/** Whether text carries a marker only the 1.x format writes: a '@' header with '|'-separated rows,
 *  a {key=value} object, or the special headers '@', '@empty[]' and '@nulls[n]'. */
export declare function looksV1(text: string): boolean;
