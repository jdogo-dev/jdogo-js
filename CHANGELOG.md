# Changelog

All notable changes to the TypeScript / JavaScript implementation. The format itself is versioned in [jdogo-spec](https://github.com/jdogo-dev/jdogo-spec).

## [Unreleased]

- **New package `@jdogo/mcp-proxy`** (in `mcp-proxy/`): `npx @jdogo/mcp-proxy -- <server>` puts JDogo in front of any MCP server. It follows spec 2.4 byte for byte: it passes all 37 shared sessions in `mcp_proxy_vectors.json`, and a real session through it and through the Java proxy gives identical bytes and the same savings report. It uses exact o200k counts (`js-tiktoken`), which is why it is a separate package: `jdogo` itself keeps no dependencies.
- The `spec/` pin moves to the spec 2.4 draft.

## [2.4.0] - 2026-12-03

Implements spec 2.3.0. Every change below comes from the December 2026 model benchmark: 5 current models answered 1,009 questions each, and a held-out set checked the results on data no prompt was tuned on.

- **Identical bytes in every SDK:** the compact writer now gives the same bytes as the other two SDKs on every shared vector: number spelling, `\b` and `\f` escapes, column forms chosen from all rows, the collapse guard, the ditto rule for whole floats, and a UTF-16 token estimate. The hub fuzzers byte-compare tables and re-encode decoded values.
- **Prompt layout:** ISO timestamps stay whole, so a model can compare them with the times a question names. Columns missing from 20% or more of the rows are written as named fields (`@:` hybrid rows). Prefix notes describe the column instead of asking the model to add text. Rows of tables of 20 or more are numbered by default; it helps small models count (Qwen3.8 Flash +5.6 points) and costs 5–10% more tokens. Turn it off with `formatPrompt(data, q, plainCsv, false)` or `formatQueryPrompt(q, data, { numberRows: false })`.
- **`ask()` (compute):** `is missing` and `is present` tell a missing field from a null one; min and max work on text and timestamps; a nested field can be named by its leaf (`city` for `customer.city`); the schema card counts nulls and missing fields apart; answer-format sentences such as "Respond with only the number" are removed before the model writes its expression. Counting with `ask()`: 250 of 250, against 223 when the model counts the rows.
- **Context for models:** `context.formatForModel(items)` and `context.CONTEXT_MODEL_INSTRUCTION` give a model the snapshot and its deltas without hashes and with operations as words. Same accuracy as JSON + JSON Patch (180 of 180) with 17% fewer tokens.
- **Shared vectors:** compute, legible, grounding (numbered rows), context (`modelView`) and instruction vectors from spec 2.3.0; the `spec/` pin moves to 2.3.0.

## [2.3.0] - 2026-12-03

- **Time columns (spec 2.2), opt-in:** `stringify(rows, "compact", { timeDeltas: true })` (or `docEncode(rows, { timeDeltas: true })`) writes columns of canonical UTC timestamps (`2026-11-01T08:05:51Z`, or with exactly three fraction digits) as `+t` / `+t3` differences in seconds or milliseconds. Decoding gives back the exact strings. Any other value in the column keeps it as text. Readers on spec 2.1 reject these documents, so turn it on once every reader is on 2.2. Off by default: output is unchanged.
- **Implements spec 2.2.0:** the `spec/` pin moves to 2.2.0, and the shared `time_vectors.json` (26 cases) runs in the test suite, as it does in Java and Python.

## [2.2.0] - 2026-12-02

- **`onReceipt(listener)`** calls `listener(receipt)` after every `optimize()`, for logging and metrics; it returns a function that removes the listener. Each listener gets its own copy, and a listener that throws is reported with `console.warn` instead of breaking `optimize()`. See [Logging and monitoring](https://jdogo.dev/docs/monitoring).

## [2.1.1] - 2026-12-01

- **The CLI stops quietly when its output pipe closes.** `jdogo compact big.json | head` crashed with an unhandled `EPIPE` error; it now exits with 0.
- **One version number.** The version lives only in `package.json`; `jdogo --version` reads it from there.
- **A new README**, which is also the npm page: why JDogo with the measured results, a quick start, the full API at a glance, and links to the docs on jdogo.dev. It listed a `cost` command that does not exist; the commands are `compact`, `decode`, `schemacard`, `eval`, `stats`, `diff` and `gbnf`.
- **Releases publish from GitHub Actions** through npm trusted publishing, with no stored token; re-running a release skips a version already on npm.

## [2.1.0] - 2026-12-01
Implements spec 2.1.
- `optimize()`: sends JDogo or JSON, whichever costs fewer tokens once the model's instruction is counted, never a lossy format; returns a receipt. `estimateTokens` stays within about 15% of o200k; pass `{ countTokens }` for exact counts.
- `ask()` returns the expression, the rows it used (`rowRefs`) and an independent `check`; `runCompute(expr, data, { withRefs: true })` and `verifyResult` for direct use.
- Reading: text is read as 1.x only when it carries a 1.x marker; other malformed text is an error. A leading byte-order mark is ignored; whitespace between values is ignored, as in JSON.
- Numbers: NaN and Infinity are written as `null`, out-of-range numbers are rejected, as in Java and Python.
- Context sync (experimental): snapshots, deltas and signed envelopes, byte for byte with Java and Python.
- `providers`: run OpenAI and Anthropic tool calls and return the exact SDK messages.
- `optimizePrompt` and `calculateSavings` write 2.x text with the instruction that describes it; 1.x only with mode `"v1"`.
- The npm package ships only `dist`, `bin`, the README and the license (75 kB).

## [2.0.0] - 2026-11-19
The 2.x document format: one header, rows of values, column forms for steps, prefixes, suffixes, constants, dictionaries and nested objects.
