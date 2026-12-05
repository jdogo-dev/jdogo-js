/**
 * "jdogo/compute": the parts behind ask(), for building your own question-answering flow: prompts that ask
 * a model for an expression, the evaluator that runs it over your rows, and the independent check.
 *
 * Stability: beta. Names and signatures may change in a minor release; each change is in the release notes.
 * Most applications only need ask() from "jdogo".
 */
export {
  COMPUTE_INSTRUCTION,
  COMPUTE_ROUTING_INSTRUCTION,
  formatComputePrompt,
  formatRoutingPrompt,
  parseComputeAnswer,
  runCompute,
  verifyResult,
  generateSchemaCard as schemaCard,
  isNeedRows,
  isGroupByQuery,
} from "../compute";
export type { ComputeResult, ComputeOptions } from "../compute";
export { formatQueryPrompt, parseGroundedAnswer, isCountQuestion, ground } from "../ai";
export type { QueryPromptOptions } from "../ai";
