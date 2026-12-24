/**
 * "jdogo/integrations": JDogo in other frameworks: the Vercel AI SDK stream transformer, agent tools,
 * retrieved-document compression and Express / Fetch responses. Stability: stable.
 */
export { createJDogoStreamTransformer } from "../vercel";
export { createJDogoTool, compressDocuments } from "../adapters";
export type { JDogoTool, JDogoToolOptions } from "../adapters";
export {
  APPLICATION_JDOGO,
  isJDogoMediaType,
  parseJDogoBody as parseBody,
  formatJDogoBody as formatBody,
  jdogoExpressMiddleware as expressMiddleware,
  jdogoResponse as httpResponse,
} from "../middleware";
export type { JDogoBodyOptions as BodyOptions } from "../middleware";
