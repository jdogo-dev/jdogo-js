/**
 * Drop-in Web Framework Middleware & Response Helpers for JDogo (TypeScript).
 * Supports Express, Next.js App Router, Fastify, and Web standard Fetch API.
 */

import { typedEncode, typedDecode } from "./typed";
import { encode as docEncode } from "./doc";
import { readAuto } from "./read";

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
  return readAuto(text);
}

/** Options of the HTTP helpers. timeDeltas (compact only): write UTC timestamp columns as '+t' / '+t3' differences. */
export interface JDogoBodyOptions {
  timeDeltas?: boolean;
}

export function formatJDogoBody(data: unknown, mode: "compact" | "typed" = "compact", options: JDogoBodyOptions = {}): string {
  const timeDeltas = options.timeDeltas === true;
  if (mode === "typed") {
    if (timeDeltas) throw new Error("timeDeltas works with mode \"compact\" only");
    return typedEncode(data);
  }
  if (mode !== "compact") throw new Error(`unknown mode ${JSON.stringify(mode)}: use compact or typed`);
  return docEncode(data, { timeDeltas }); // the lossless document
}

/**
 * Express middleware for transparent JDogo negotiation.
 * - Parses incoming application/jdogo request bodies into req.body
 * - Serializes outgoing res.json calls to JDogo when Accept: application/jdogo is present.
 */
export function jdogoExpressMiddleware(options: { defaultMode?: "compact" | "typed"; timeDeltas?: boolean } = {}) {
  const defaultMode = options.defaultMode || "compact";
  const timeDeltas = options.timeDeltas === true;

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
        // Time columns apply to the compact document; a client asking for typed text gets it without them.
        const jdogoText = formatJDogoBody(obj, mode, { timeDeltas: timeDeltas && mode === "compact" });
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
  init?: ResponseInit & { mode?: "compact" | "typed"; timeDeltas?: boolean }
): Response {
  const mode = init?.mode || "compact";
  const bodyText = formatJDogoBody(data, mode, { timeDeltas: init?.timeDeltas === true });
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", `${APPLICATION_JDOGO}; charset=utf-8`);
  headers.set("X-Serialized-By", "JDogo-2.0");

  return new Response(bodyText, {
    status: init?.status ?? 200,
    statusText: init?.statusText,
    headers
  });
}
