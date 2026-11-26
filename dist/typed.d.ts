/**
 * JDogo Typed Format Encoder and Decoder for TypeScript / JavaScript.
 */
export declare function inferType(val: unknown): string;
/**
 * Typed JDogo, as the Java SDK writes it: the '!JDOGO/2 @doc' line, then the JDogo document (docEncode),
 * which keeps every JSON type exactly. Java, Python and TypeScript read it.
 */
export declare function typedEncode(obj: unknown): string;
/**
 * The older typed layout ('@mode TYPED', '|'-separated rows). Kept for reference; it lost values such as
 * strings containing '|' or ',' and empty objects, and Java does not read it.
 */
export declare function typedEncodeV1(obj: unknown): string;
export declare function typedDecode(text: string, options?: {
    maxPayloadBytes?: number;
    maxCollectionSize?: number;
}): unknown;
