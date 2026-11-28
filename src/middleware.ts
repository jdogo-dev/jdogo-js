/**
 * Drop-in Web Framework Middleware & Response Helpers for JDogo (TypeScript).
 * Supports Express, Next.js App Router, Fastify, and Web standard Fetch API.
 */

import { compactEncode, compactDecode } from "./compact";
import { typedEncode, typedDecode } from "./typed";
import { encode as docEncode, decode as docDecode, looksV1 } from "./doc";

export const APPLICATION_JDOGO = "application/jdogo";
export const APPLICATION_JDOGO_COMPACT = "application/jdogo+compact";
export const APPLICATION_JDOGO_TYPED = "application/jdogo+typed";

export function isJDogoMediaType(mediaType?: string | null): boolean {
  if (!mediaType) return false;
  const mt = mediaType.toLowerCase();
  return (
    mt.includes(APPLICATION_JDOGO) ||
    mt.includes(APPLICATION_JDOGO_COMPACT) ||
    mt.includes(APPLICATION_JDOGO_TYPED)
  );
}

export function parseJDogoBody(text: string, mediaType?: string): unknown {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if ((mediaType && mediaType.includes("typed")) || text.trim().startsWith("!JDOGO/2")) {
    return typedDecode(text);
  }
  // 2.x document first (it also reads plain JSON); 1.x only for text that carries 1.x markers
  try {
    return docDecode(text);
  } catch (e) {
    if (looksV1(text)) return compactDecode(text);
    throw e;
  }
}

export function formatJDogoBody(data: unknown, mode: "compact" | "typed" | "v1" = "compact"): string {
  if (mode === "typed") return typedEncode(data);
  if (mode === "v1") return compactEncode(data); // the old 1.x format, for clients that cannot read 2.x yet
  return docEncode(data); // lossless 2.x document
}

/**
 * Express middleware for transparent JDogo negotiation.
 * - Parses incoming application/jdogo request bodies into req.body
 * - Serializes outgoing res.json calls to JDogo when Accept: application/jdogo is present.
 */
export function jdogoExpressMiddleware(options: { defaultMode?: "compact" | "typed" } = {}) {
  const defaultMode = options.defaultMode || "compact";

  return function (req: any, res: any, next: (err?: any) => void) {
    const contentType = req.headers["content-type"];
    if (isJDogoMediaType(contentType) && typeof req.body === "string") {
      try {
        req.body = parseJDogoBody(req.body, contentType);
      } catch (e) {
        // Fallback or leave as string
      }
    }

    const accept = req.headers["accept"] || "";
    if (isJDogoMediaType(accept)) {
      const originalJson = res.json.bind(res);
      res.json = function (obj: unknown) {
        const mode = accept.includes("typed") ? "typed" : defaultMode;
        const jdogoText = formatJDogoBody(obj, mode);
        res.setHeader("Content-Type", `${APPLICATION_JDOGO}; charset=utf-8`);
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
export function jdogoResponse(
  data: unknown,
  init?: ResponseInit & { mode?: "compact" | "typed" }
): Response {
  const mode = init?.mode || "compact";
  const bodyText = formatJDogoBody(data, mode);
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", `${APPLICATION_JDOGO}; charset=utf-8`);
  headers.set("X-Serialized-By", "JDogo-2.0");

  return new Response(bodyText, {
    status: init?.status ?? 200,
    statusText: init?.statusText,
    headers
  });
}
