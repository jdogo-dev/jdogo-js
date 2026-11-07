/**
 * JDogo Typed Format Encoder and Decoder for TypeScript / JavaScript.
 */
export declare function inferType(val: unknown): string;
export declare function typedEncode(obj: unknown): string;
export declare function typedDecode(text: string, options?: {
    maxPayloadBytes?: number;
    maxCollectionSize?: number;
}): unknown;
