/**
 * Drop-in Web Framework Middleware & Response Helpers for JDogo (TypeScript).
 * Supports Express, Next.js App Router, Fastify, and Web standard Fetch API.
 */
export declare const APPLICATION_JDOGO = "application/jdogo";
export declare const APPLICATION_JDOGO_COMPACT = "application/jdogo+compact";
export declare const APPLICATION_JDOGO_TYPED = "application/jdogo+typed";
export declare function isJDogoMediaType(mediaType?: string | null): boolean;
export declare function parseJDogoBody(text: string, mediaType?: string): unknown;
export declare function formatJDogoBody(data: unknown, mode?: "compact" | "typed" | "v1"): string;
/**
 * Express middleware for transparent JDogo negotiation.
 * - Parses incoming application/jdogo request bodies into req.body
 * - Serializes outgoing res.json calls to JDogo when Accept: application/jdogo is present.
 */
export declare function jdogoExpressMiddleware(options?: {
    defaultMode?: "compact" | "typed";
}): (req: any, res: any, next: (err?: any) => void) => void;
/**
 * Creates a standard Web Response object formatted with JDogo.
 * Designed for Next.js App Router (route.ts), Remix, Cloudflare Workers, or vanilla Fetch API.
 */
export declare function jdogoResponse(data: unknown, init?: ResponseInit & {
    mode?: "compact" | "typed";
}): Response;
