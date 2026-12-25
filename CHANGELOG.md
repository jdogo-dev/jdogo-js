# Changelog

All notable changes to the TypeScript / JavaScript implementation. The format itself is versioned in [jdogo-spec](https://github.com/jdogo-dev/jdogo-spec).

## Unreleased

- **`ground()` (count grounding in `formatQueryPrompt` and `ask()`) no longer slows down on long questions.** The pattern that strips a trailing "respond with only ..." took seconds on a question with tens of thousands of spaces (CodeQL `js/polynomial-redos`). The new pattern gives the same result on every input: 300,000 random questions compared, none differ.

## [3.1.1] - 2026-12-25

All 11 JDogo SDKs are released together as 3.1.1, on jdogo-spec `471a217`. The only code change is in jdogo-js (TypeScript / JavaScript).

- **Compute accepts whole numbers past 2^53 as `BigInt`**, the values `decode` returns for them. `sum`, `avg`, `min`, `max`, `median`, `count distinct`, `where` comparisons and group-by used to fail with "Non-numeric value" (3.1.0 had exact sums only for plain numbers). A result past 2^53 comes back as its digits, as sums already did (`"9007199254740995"`), and a number that holds it exactly comes back as a number. A whole-number literal past 2^53 in a query (`where id = 9007199254740993`) stays exact too, so it can match. The independent check recounts `BigInt` values exactly.

## [3.1.0] - 2026-12-24

All 11 JDogo SDKs are released together as 3.1.0, on jdogo-spec `471a217` (218 shared compute cases).

Time columns (spec 2.2, `+t` / `+t3`): faster reading, and the option in the CLI and HTTP helpers. Every document is written with the same bytes as before, and every value reads back the same.

- **Reading time columns is about 1.8 times as fast** (10,000 rows: about 46–77 ms down to 25–40 ms on a loaded machine, measured interleaved in one process). Each cell went through `BigInt` (parse, add, two 64-bit range checks that rebuilt `2n ** 63n` every time, a `2n ** 53n` check) and a template string with `padStart` for every part. A cell of up to 15 digits is now added as a plain number, which is exact because every valid timestamp is below 2^48; longer cells keep the `BigInt` path, so errors stay the same. The `YYYY-MM-DDT` part is kept while the day stays the same.
- **`+` difference columns read faster too** (about 1.2–1.3 times): the 64-bit limits are now constants instead of being rebuilt for every cell.
- **`jdogo compact --time-deltas`** writes UTC timestamp columns as `+t` / `+t3` differences; it is refused with `-m readable` or `-m typed`.
- **HTTP helpers:** `jdogoExpressMiddleware({ timeDeltas: true })`, `jdogoResponse(data, { timeDeltas: true })` and `formatJDogoBody(data, "compact", { timeDeltas: true })` (`formatBody` / `httpResponse` / `expressMiddleware` in `jdogo/integrations`). The middleware answers a client that asks for typed text without time columns; `formatJDogoBody` and `jdogoResponse` refuse `timeDeltas` with `mode: "typed"`, as `encode` does. Default off: readers before JDogo 2.3 reject them.
- New benchmark `bench/time_columns.js` (`npm run build && node bench/time_columns.js`).

Compute fixes from an external review (shared spec cases, 218 in all):

- **Group-by ranks groups by their exact totals.** Group scores for `sum` and `avg` were added in floating point while the totals shown used exact sums, so `top group by team with sum(v)` could name the wrong group: with team A = `100000000000000`, `0.001`, `-100000000000000` and team B = `0.0005` it answered B, though A's total is `0.001`. Scores now come from the exact total and exact mean, and ties are exactly equal scores (no `1e-9` tolerance).
- **The check recounts decimal sums exactly.** `sum(v) where team = "A"` = `0.001` was a `mismatch` against a floating-point recount of `0`. The check now adds decimals as written (its own code, apart from `sum`) and takes `avg` from that exact total.
- **`min` and `max` over very many values no longer fail** with "Maximum call stack size exceeded": they loop instead of spreading every value into `Math.min`/`Math.max` (also `describe`).
- Packaging: the 1M-row timing check allows 20 s (it guards against a pathological slowdown; a loaded machine took 5 to 6.5 s against the old 5 s limit), and `bin` is written `bin/jdogo.js` so `npm publish` no longer warns that it cleaned the path.

## [3.0.3] - 2026-12-24

Fixes in `jdogo/compute`: a wrong total can no longer pass the independent check. Encoding and decoding are unchanged: every document is written with the same bytes as 3.0.2. Only the TypeScript / JavaScript SDK changes in this release.

- **Sums are exact.** `sum` adds each value as the decimal it prints as, so integer totals past 2^53 stay exact (eleven times `999999999999999` is `10999999999999989`, not `...988`), and `0.1 + 0.2` is `0.3`. A total that a number cannot hold exactly is returned as its decimal digits in a string; every other total is still a number. `avg` divides the exact total.
- **The check counts whole numbers with BigInt.** `verifyResult` recounts integer sums exactly, in its own code, so a rounded total is a `mismatch` instead of `passed`. Its `avg` divides each value first, so it cannot overflow.
- **Out-of-range values fail.** `Infinity`, `-Infinity` and `NaN` in an aggregate now return an error ("Value out of range") instead of `null` or `Infinity`; the check reports them as `not checked: value out of range`.
- `median` takes the midpoint of two values without overflowing.
- New test `tests/exact_sums.test.js`. The shared compute vectors all pass unchanged.

## [3.0.2] - 2026-12-08

Spec 2.3.2. No output changes: every document is written with the same bytes as 3.0.1.

- **Readable instruction wording** (the same text in Python, TypeScript and Java): the sentence that tells a model how to read a readable or `auto` table names nested columns by their full path (`customer.name`), explains list notes outer list first, and says the table holds every row. The encoded data does not change; prompts that include the instruction do.
- Tests run the shared vectors of spec commit `89e5317` (6 new API cases).

## @jdogo/mcp-proxy moved

From 4.0.0 on, `@jdogo/mcp-proxy` has its own repository, [jdogo-dev/jdogo-mcp-proxy](https://github.com/jdogo-dev/jdogo-mcp-proxy), with its history, changelog and releases (tags `vX.Y.Z`). The proxy entries below are kept for reference; the unreleased group-by changes are listed there.

## @jdogo/mcp-proxy 4.0.0 - 2026-12-22

The first 4.0 release, published under the npm tag `latest`. The code is 4.0.0-rc.2 unchanged; only the version, the README and the `init` fallback spec (`^4.0.0`) differ. Without the new flags the proxy works exactly as 3.2.0. Adaptive mode, `jdogo_ctx`, delta sync, `--context-dir` / `--session-id` / `--context-max-mb` and `init` / `unwrap` are described under 4.0.0-rc.1 and 4.0.0-rc.2 below.

Benchmarked on three local agent CLIs (Codex, Claude Haiku, Gemini), 20 tasks, three repeats per arm: adaptive mode cost 40% to 90% less per correct task than sending the same data as TOON or raw JSON, and tied or beat a JSON version of the same handles and deltas. On Codex and Gemini its only misses were one ambiguously worded task; on Haiku it answered 37 of 40 against 15 to 32 for the other arms.

## @jdogo/mcp-proxy 4.0.0-rc.2 - 2026-12-22

A second release candidate, published under the npm tag `next`; `latest` stays 3.2.0. The adaptive engine is the same as rc.1 apart from the `maxRows` schema entry.


- **`init` / `unwrap`**: wrap or restore the stdio servers in a Claude Desktop, Cursor or Codex config. Reads Codex TOML exactly (multi-line arrays, comments, `#` inside strings, quoted table names, literal strings and escapes, CRLF), skips with a reason what it cannot read, checks the edited file before writing, writes it atomically through symlinks with the same permissions, and keeps a backup. The wrapped command pins `@jdogo/mcp-proxy@^<this version>`, never the bare `latest` tag.
- **Fix: `--context-dir` could not reload a handle after a restart** (each process had a new random session). New **`--session-id <id>`**: give the same id to reload persisted handles.
- **Persisted handles are private** (folder 0700, files 0600), written atomically, limited by **`--context-max-mb`** (default 128): the least recently written files go first, never the one just written, and an entry larger than the limit stays in memory only. Temp files of another proxy sharing the folder are no longer deleted (only ones older than 10 minutes).
- `jdogo_ctx` lists the `maxRows` argument of `snapshot`.

## @jdogo/mcp-proxy 4.0.0-rc.1 - 2026-12-09

A release candidate, published under the npm tag `next`; `latest` stays 3.2.0. Without the new flags the proxy works exactly as 3.2.0.

- **Adaptive mode** (`--adaptive`, or `--lazy-threshold` / `--lazy-min-rows` / `--delta-sync` on their own): large tabular results become lazy context handles, and repeated calls return `UNCHANGED` or a row patch with earlier versions kept.
- **`jdogo_ctx`**, one virtual tool for exact operations on a handle: query, lookup, slice, diff, describe, snapshot, release. The query language accepts `count distinct(col)`, aggregate-first and `<agg> by <col>` forms, `group by … where … with …`, multi-column `group by`, returns ties as ties (leaders above a `top N` cut-off kept, never marked verified), and skips non-numeric values in numeric aggregates (`skipped_non_numeric`).
- **`--context-dir`** writes handles to disk (reloading them after a restart did not work; fixed in rc.2); **`--insights-json`** and **`--price-per-m`** write a savings summary.
- Row keys prefer `sku` / `id` / `code` / `key` columns over `name`.

## @jdogo/mcp-proxy 3.2.0 - 2026-12-08

- **Spec 2.4 rules 3.9 to 3.12 and 5.1** (74 recorded sessions, byte for byte with the Java proxy): rewrites the copy of a block in `structuredContent` with it (3.9); turns a part of a JSON array (a `head` or a page) into a table that says it is a part (3.10); `--end-mark` (3.11) and `--max-result-chars` (3.12), both off by default; and a session note in the `initialize` response (5.1, `--no-session-note`).
- **`--min-chars` now defaults to 2,000** (was 400).
- The readable instruction wording above.

## @jdogo/mcp-proxy 3.1.0 - 2026-12-06

- **`@jdogo/mcp-proxy` 3.1.0** (spec 2.4.1): reads blocks that are the `str()` of Python values (rule 3.7) and keeps up to three lines of text before JSON (rule 3.8); both then follow the same exactness and token rules, and `_meta.jdogo` adds `source`. 47 of 47 shared sessions byte for byte with the Java proxy. On five official MCP servers it saves 33.2% of all tool output instead of 15.7% (SQLite 0% to 53.5%, fetch 0% to 28.9%), every rewrite exact.

## [3.0.1] - 2026-12-06

Spec 2.3.2. No output changes: every document is written with the same bytes as 3.0.0.

- **Security: expansion limit (spec 2.3.2 section 8).** Column constants, dictionary entries, prefixes, suffixes and `^` cells let a short document stand for far more data: 0.3 MB could read as 10 GB once written out. Decoding now counts what these copy and throws `LimitError` past 50,000,000 characters. Stream readers count per row.
- **`decode(text, { maxDepth, maxCollection, maxExpansion })`**, so tables of more than 100,000 rows can be read by raising `maxCollection`. Unknown option names throw `TypeError` in `encode` and `decode` (a misspelt option used to be ignored). A limit error is no longer retried as 1.x text. New exports `MAX_COLLECTION` and `MAX_EXPANSION`.
- **`StreamReader` reads any number of rows by default;** before, a stream stopped at 100,000 rows. Lists inside a row are still held to 100,000 items, and an explicit `maxCollection` still bounds the rows too, as before. The new third argument `{ maxExpansion }` sets the per-row expansion limit. `feed()` no longer copies the rest of the buffer once per line.
- **`encode(data, { default })`**, as Python's `json.dumps(default=...)`, and **`jsonDefault`**: `toJSON()` (Date, and most date, decimal and ORM types), Map, Set and typed arrays. Without `default`, other values still throw `EncodeError`.
- **Faster long strings:** a quoted string is copied in one slice per run between escapes. A 4 MB string decodes in milliseconds instead of about 0.8 s.

- **`@jdogo/mcp-proxy` 3.0.0**, its first release: version `3.0.0` (was `3.0.0-dev.0`). The published package depends on `jdogo` `^3.0.0`; in the repository it keeps `file:..`, so CI tests the proxy against the current `jdogo` code.

## [3.0.0] - 2026-12-05

The stable API. The package root is now the five calls every JDogo SDK shares, and everything else is a subpath that states its stability. The format does not change: spec 2.3.1, the same bytes as 2.4.

- **`encode` and `optimize` take JSON data only** and throw the new `EncodeError` (a `JDogoError`) for anything else, naming the type and where it is (`Date at $[0]["created"]`). Before, a `Date`, `Map` or `Set` became `{}`, a function was written as its source, a symbol as `"Symbol(s)"`, and `toJSON` was ignored. A `BigInt` is still written as its exact integer, so `encode(decode(text))` works for integers beyond 2^53, which `decode` returns as `BigInt`; `optimize` now accepts them too (it threw a `TypeError`). `undefined` is now left out of objects and written null in arrays, as `JSON.stringify` does (it was written as null in objects). Class instances are written by their own properties, as before.
- **Receipt, the same as Java's:** every receipt has `rejected`, the formats that were not offered and why (`does not round-trip` or `encode error`). `optimize(data, { tokenBudget })` adds `budgetTokens` and `overBudget` (whether the chosen text, instruction included, fits). The cheapest lossless text is chosen either way. New exported type `RejectedFormat`.
- **Release hardening:** the publishing job runs in the `release` environment. Add required reviewers and move any publishing secrets there (see the hub's RELEASING.md), so a tag cannot publish without an approval.
- **`@jdogo/mcp-proxy` on the 3.0 API** (`encode` / `decode` from `jdogo`, `instructionFor` from `jdogo/prompt`), version `3.0.0-dev.0`. In the repository it depends on the `jdogo` package beside it (`file:..`), so its CI tests the current code instead of `jdogo` 2.4.0 from npm; `prepublishOnly` refuses to publish until the dependency is a released version. Still 37 of 37 spec 2.4 sessions byte for byte, and the same bytes and report as the Java proxy.
- **Proxy: no shell on Windows.** The server was started with `shell: true` on Windows, so `cmd.exe` re-parsed its arguments: a space, quote or `&` could split one argument or start another command. Now `.cmd` launchers run through `cmd.exe /d /s /c` with every argument quoted and escaped (tested), and POSIX uses no shell at all.
- **Proxy: backpressure both ways.** A client that reads slowly no longer makes the proxy buffer the server's output in memory (354 MB in the new test before, 59 MB now), and a server that reads slowly pauses the client's input.
- **New package `@jdogo/mcp-proxy`** (in `mcp-proxy/`): `npx @jdogo/mcp-proxy -- <server>` puts JDogo in front of any MCP server. It follows spec 2.4 byte for byte: it passes all 37 shared sessions in `mcp_proxy_vectors.json`, and a real session through it and through the Java proxy gives identical bytes and the same savings report. It uses exact o200k counts (`js-tiktoken`), which is why it is a separate package: `jdogo` itself keeps no dependencies.
- The `spec/` pin moves to the spec 2.4 draft.
- **Stable core:** `encode`, `decode`, `optimize`, `ask`, `onReceipt`, plus `VERSION` and `MAX_DEPTH`.
- **Subpaths:** `jdogo/stream` and `jdogo/integrations` (stable), `jdogo/compute` and `jdogo/prompt` (beta), `jdogo/experimental` (context, providers). `package.json` now has an `exports` map (with `typesVersions` for older TypeScript resolution), so internal files such as `jdogo/dist/doc` can no longer be imported.
- **Types:** `Receipt` (was `OptimizationReceipt`), `OptimizeResult` (was `OptimizationResult`), `AskOptions`, `EncodeOptions`, and the errors `JDogoError`, `DecodeError` and `LimitError`. Every malformed input in the fuzz regression list now throws a `JDogoError`.
- **No more 1.x writing:** `mode: "v1"` is gone from `encode`, the prompt helpers, the adapters, the HTTP middleware and the CLI, along with `JDOGO_LLM_INSTRUCTION`. Reading 1.x text still works, as spec 2.1 rule 10.3 requires.
- **Streaming fix:** `createJDogoStreamTransformer` (Vercel AI SDK) read model output as 1.x pipe rows, while the format instructions ask models for comma-separated JDogo tables. It now reads tables with `StreamReader`, the same rules as `decode()`. `StreamingJDogoDecoder` (a 1.x stream reader) is removed.
- **Stricter:** `encode(data, { mode, timeDeltas })` takes an options object; `timeDeltas` with a non-compact mode throws; prompt helpers throw on unknown modes; the CLI reads 1.x text only when it carries a 1.x marker, as `decode()` does.
- **Tests:** `iter_decode.test.js` now runs in `npm test` (it existed but was never run), and `api_surface.test.js` pins the root and every subpath.

### Upgrading from 2.x

| 2.x | 3.0 |
|---|---|
| `stringify(x)`, `docEncode(x)`, `JDogo.encode(x)` | `encode(x)` |
| `parse(s)`, `docDecode(s)`, `typedDecode(s)`, `JDogo.decode(s)` | `decode(s)` |
| `stringify(x, "readable")`, `encodeReadable(x)`, `encodeLegibleKeys(x)` | `encode(x, { mode: "readable" })` |
| `stringify(x, "typed")`, `typedEncode(x)` | `encode(x, { mode: "typed" })` |
| `stringify(x, "compact", { timeDeltas: true })` | `encode(x, { timeDeltas: true })` |
| `stringify(x, "v1")`, `compactEncode`, `compactDecode`, `JDOGO_LLM_INSTRUCTION`, `StreamingJDogoDecoder` | removed (1.x); `decode` still reads 1.x text |
| `OptimizationResult`, `OptimizationReceipt` | `OptimizeResult`, `Receipt` |
| `optimizePrompt(template, x)` | `optimize(x).text` in your template, with `instructionFor(text)` from `jdogo/prompt` when `receipt.chosen` is not `"json"` |
| `calculateSavings(x)` | `optimize(x).receipt` (`candidates`, `savedTokens`, `savedPercent`) |
| `toColumnar(s)` | `decode(s)` and map the columns yourself |
| `DocStreamReader`, `DocStreamWriter`, `iterDocDecode` | `StreamReader`, `StreamWriter`, `iterDecode` from `jdogo/stream` |
| `createJDogoStreamTransformer`, `createJDogoTool`, `compressDocuments` | `jdogo/integrations` |
| `jdogoExpressMiddleware`, `jdogoResponse`, `parseJDogoBody`, `formatJDogoBody` | `expressMiddleware`, `httpResponse`, `parseBody`, `formatBody` from `jdogo/integrations` |
| `toSchemaCard(rows)`, `generateSchemaCard(rows)` | `schemaCard(rows)` from `jdogo/compute` |
| `runCompute`, `verifyResult`, `ground`, `formatQueryPrompt`, `formatComputePrompt`, `parseComputeAnswer`, `parseGroundedAnswer`, `isCountQuestion`, `COMPUTE_INSTRUCTION`, … | `jdogo/compute` |
| `estimateTokens`, `instructionFor`, `formatPrompt`, `isPlainTable`, `getSystemPromptHeader`, `STANDARD_JDOGO_SYSTEM_PROMPT`, `wrapToolOutput`, `compressContext` | `jdogo/prompt` (`encodeLegibleKeysDense` is `encodeDense`) |
| `context`, `providers` | `jdogo/experimental` |
| the compute parser classes (`Token`, `Parser`, `evalCond`, …), the `legible` namespace and its constants, `readAuto`, `looksV1`, `runCli`, `CLI_VERSION`, `DEFAULT_MAX_*` | internal |

**`@jdogo/mcp-proxy`** keeps depending on `jdogo` 2.4 until 3.0 is published; then its import changes to `encode` / `decode` from `jdogo` and `instructionFor` from `jdogo/prompt`.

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
