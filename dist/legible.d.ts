/**
 * JDogo key-preserving Legible encoder (what JDogo AUTO ships), ported from
 * com.jdogo.core.doc.DocCodec.encodeLegibleKeys so JavaScript callers send the same payload the
 * benchmarks measured.
 *
 * Output is byte-identical to Java for the same data, checked against conformance_encode_vectors.json.
 * JavaScript has one number type, so a whole number is always treated as an integer (Java writes
 * a parsed 5.0 as "5.0" in a few places, e.g. constant columns); the decoded value is the same.
 */
export declare const SPARSE_MIN_COLUMNS = 8;
export declare const SPARSE_MAX_FILL = 0.5;
type Obj = Record<string, unknown>;
/** True for a list of objects whose union of keys is wide (>= 8) and mostly (> 50%) absent per row. */
export declare function isWideSparse(rows: unknown[]): boolean;
/** '@:' + leading columns every row has, then one row per line: those as CSV, the rest as name=value. */
export declare function encodeHybrid(rows: Obj[]): string | null;
/** Key-preserving Legible JDogo (Java DocCodec.encodeLegibleKeys). Columns the question quotes stay verbatim. */
export declare function encodeLegibleKeys(v: unknown, question?: string | null): string;
/** Like encodeLegibleKeys, but wide sparse rows stay one CSV table instead of '@:' hybrid rows. */
export declare function encodeLegibleKeysDense(v: unknown, question?: string | null): string;
/** Plain-language instruction naming only the header features the payload uses (Java JDogoAI.instructionFor). */
export declare function instructionFor(payload: string): string;
/** Canonical prompt layout: [instruction\n\n]Data:\n<payload>\n\nQuestion: <question>. */
export declare function layout(instruction: string, data: string, question: string): string;
/** Full prompt for one question over data, in the layout the benchmarks measured. */
export declare function formatPrompt(data: unknown, question: string): string;
export {};
