const assert = require("assert");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execSync } = require("child_process");

const {
  getSystemPromptHeader,
  wrapToolOutput,
  compressContext,
  formatQueryPrompt,
  parseGroundedAnswer,
  isJDogoMediaType,
  formatJDogoBody,
  parseJDogoBody,
  jdogoResponse
} = require("../dist/index");

console.log("Running TypeScript AI & Middleware & CLI tests...");

// 1. AI tests
const header = getSystemPromptHeader();
assert(header.includes("FORMAT SPECIFICATION: JDOGO"), "Header must include specification");

const qCount = "How many active users are there? Respond with only the count.";
const testUsers = [{ id: 1, name: "Alice", active: true }, { id: 2, name: "Bob", active: false }];

// Default call (grounded=false)
const defaultPrompt = formatQueryPrompt(qCount, testUsers);
assert(defaultPrompt.includes("Respond with only the count"), "Default must not ground");

// Grounded call
const groundedPrompt = formatQueryPrompt(qCount, testUsers, { grounded: true });
assert(groundedPrompt.includes("Data (2 rows):"), "Must include 2 rows");
assert(groundedPrompt.includes("@id,name,active"), "Must include header");
assert(groundedPrompt.includes("First list the id of every matching row, separated by commas. Then write a final line exactly: Count: <number>"), "Must use refined grounding instruction");
assert(!groundedPrompt.includes("Respond with only the count"), "Must remove trailing directive");

// Byte-identical data block
const dataUngrounded = defaultPrompt.slice(0, defaultPrompt.indexOf("\n\nQuestion:"));
const dataGrounded = groundedPrompt.slice(0, groundedPrompt.indexOf("\n\nQuestion:"));
assert.strictEqual(dataUngrounded, dataGrounded, "Data block must be byte-identical");

// Edge-case questions
assert(formatQueryPrompt("How many orders were paid?", testUsers, { grounded: true }).includes("Count: <number>"));
assert(formatQueryPrompt("How many users are valid?", testUsers, { grounded: true }).includes("Count: <number>"));
assert(formatQueryPrompt("Count the FAILED transactions.", testUsers, { grounded: true }).includes("Count: <number>"));
assert(formatQueryPrompt("Number of items in Hardware?", testUsers, { grounded: true }).includes("Count: <number>"));
assert(!formatQueryPrompt("What is the phone number of user 1?", testUsers, { grounded: true }).includes("Count: <number>"));
assert(!formatQueryPrompt("What is the order number of the last row?", testUsers, { grounded: true }).includes("Count: <number>"));
assert(!formatQueryPrompt("Which users are in Legal?", testUsers, { grounded: true }).includes("Count: <number>"));
assert(!formatQueryPrompt("List the ids of users in Legal.", testUsers, { grounded: true }).includes("Count: <number>"));

// Ground max rows
const largeUsers = Array.from({ length: 201 }, (_, i) => ({ id: i + 1, name: `User_${i}` }));
assert(!formatQueryPrompt(qCount, largeUsers, { grounded: true }).includes("Count: <number>"), "Table > 200 rows must not ground");

// Table without id
const noIdData = [{ name: "Alpha", val: 1 }, { name: "Beta", val: 2 }];
assert(!formatQueryPrompt(qCount, noIdData, { grounded: true }).includes("Count: <number>"), "Table without id must not ground");

// Explicit idColumn
const customIdData = [{ sku: "SKU-1", val: 1 }, { sku: "SKU-2", val: 2 }];
assert(formatQueryPrompt(qCount, customIdData, { grounded: true, idColumn: "sku" }).includes("First list the sku of every matching row"), "Must use custom id column");
assert.throws(() => formatQueryPrompt(qCount, customIdData, { grounded: true, idColumn: "missing" }), /not found in data/);

// Parser tests
const p1 = parseGroundedAnswer("**Count: 7**");
assert.strictEqual(p1.count, 7);

const p2 = parseGroundedAnswer("TX_1, TX_2\nCount: 2");
assert.deepStrictEqual(p2.ids, ["TX_1", "TX_2"]);
assert.strictEqual(p2.consistent, true);

const p3 = parseGroundedAnswer("TX_1, TX_2\nCount: 3");
assert.strictEqual(p3.count, 3);
assert.strictEqual(p3.consistent, false);

const p4 = parseGroundedAnswer("I think 5");
assert.strictEqual(p4.count, null);

const p5 = parseGroundedAnswer("Matching IDs: TX_1, TX_2\n\nCount: 2");
assert.deepStrictEqual(p5.ids, ["TX_1", "TX_2"]);
assert.strictEqual(p5.consistent, true);

// Fix 1: Question-aware encoding byte-for-byte parity with formatPrompt
const { encodeLegibleKeys, formatPrompt } = require("../dist/legible");
const people = [];
for (let i = 1; i <= 30; i++) {
  people.push({ id: i, email: "person" + String.fromCharCode(97 + i % 26) + i + "@acme.io" });
}
const qQuoted = "Find the person where email is persone4@acme.io. What is their id?";
assert(encodeLegibleKeys(people) !== encodeLegibleKeys(people, qQuoted), "Must differ with and without question");
assert.strictEqual(formatQueryPrompt(qQuoted, people, { grounded: false }), formatPrompt(people, qQuoted));

// Fix 3: Cross-language shared grounding vectors byte-for-byte conformance
const vectorsPath = path.resolve(__dirname, "../spec/fixtures/grounding_vectors.json");
assert(fs.existsSync(vectorsPath), "grounding_vectors.json must exist");
const groundingVectors = JSON.parse(fs.readFileSync(vectorsPath, "utf-8"));
assert(groundingVectors.length > 0, "vectors must not be empty");

for (const vec of groundingVectors) {
  const name = vec.name;
  if ("answer_text" in vec) {
    const res = parseGroundedAnswer(vec.answer_text);
    const expected = vec.parsed;
    assert.strictEqual(res.count, expected.count, `${name} count`);
    assert.deepStrictEqual(res.ids, expected.ids, `${name} ids`);
    assert.strictEqual(res.consistent, expected.consistent, `${name} consistent`);
  } else if ("error" in vec) {
    const opts = vec.options || {};
    assert.throws(() => {
      formatQueryPrompt(vec.question, vec.data, {
        grounded: opts.grounded,
        idColumn: opts.id_column,
        groundMaxRows: opts.ground_max_rows,
      });
    }, /not found in data/, `${name} should throw`);
  } else {
    const opts = vec.options || {};
    const prompt = formatQueryPrompt(vec.question, vec.data, {
      grounded: opts.grounded,
      idColumn: opts.id_column,
      groundMaxRows: opts.ground_max_rows,
      numberRows: opts.number_rows,
    });
    assert.strictEqual(prompt, vec.prompt, `${name} prompt mismatch`);
  }
}
console.log("✓ All grounding_vectors.json conformance vectors passed byte-for-byte in TypeScript");

const toolOut = wrapToolOutput([{ id: 1, name: "Alpha" }, { id: 2, name: "Beta" }]);
assert(toolOut.includes("@id,name"), "Tool output must include header");
assert(toolOut.includes("1,Alpha"), "Tool output must include row"); // default: the measured prompt layout
assert(wrapToolOutput([{ id: 1, name: "Alpha" }, { id: 2, name: "Beta" }], undefined, "v1").includes("1|Alpha"), "v1 keeps the pipe format");

const toolOutAuto = wrapToolOutput([{ id: 1, name: "Alpha" }, { id: 2, name: "Beta" }], undefined, "auto");
assert(toolOutAuto.includes("@id,name"), "Auto output must include header");
assert(toolOutAuto.includes("1,Alpha"), "Auto output must include comma row");

const largeData = Array.from({ length: 100 }, (_, i) => ({ id: i, text: `Item long content description ${i}` }));
const truncated = wrapToolOutput(largeData, 20);
assert(truncated.includes("TRUNCATED"), "Should be truncated when exceeding token limit");

const truncatedAuto = wrapToolOutput(largeData, 20, "auto");
assert(truncatedAuto.includes("TRUNCATED"), "Auto should be truncated when exceeding token limit");
assert(truncatedAuto.includes("@id,text"), "Auto truncated must include header");

const ctx = compressContext([{ pageContent: "Sample doc snippet", metadata: { source: "web" } }], "compact"); // the 2.x document with the system header
assert(ctx.includes("[CONTEXT DATA]:"), "Context block header must be present");
assert(ctx.includes("Sample doc snippet"), "Doc snippet must be encoded");

const ctxAuto = compressContext([{ pageContent: "Sample doc snippet", metadata: { source: "web" } }], "auto");
assert(ctxAuto.includes("Data (1 row):"), "Context block counted header must be present");
assert(ctxAuto.includes("@content,source"), "Auto context must include header");
assert(ctxAuto.includes("Sample doc snippet,web"), "Auto context must include row");

// 2. Middleware tests
assert(isJDogoMediaType("application/jdogo"));
assert(isJDogoMediaType("application/jdogo+compact; charset=utf-8"));
assert(isJDogoMediaType("application/jdogo+typed"));
assert(!isJDogoMediaType("application/json"));
assert(!isJDogoMediaType(null));

const testData = [{ server: "us-east-1", ping: 12 }, { server: "eu-central-1", ping: 18 }];
const formatted = formatJDogoBody(testData);
assert(formatted.includes("@server,ping"));
const parsed = parseJDogoBody(formatted, "application/jdogo");
assert.deepStrictEqual(parsed, testData);

// 3. CLI execution tests
const binPath = path.resolve(__dirname, "../bin/jdogo.js");
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jdogo-ts-test-"));
const sampleJsonPath = path.join(tmpDir, "sample.json");
const sampleJdogoPath = path.join(tmpDir, "sample.jdogo");
const decodedJsonPath = path.join(tmpDir, "decoded.json");

fs.writeFileSync(sampleJsonPath, JSON.stringify(testData, null, 2), "utf-8");

// compact command
execSync(`node "${binPath}" compact "${sampleJsonPath}" -o "${sampleJdogoPath}"`);
const jdogoContent = fs.readFileSync(sampleJdogoPath, "utf-8");
assert(jdogoContent.includes("@server,ping"));
assert(jdogoContent.includes("us-east-1,12"));  // 2.x document: cells separated by ","

// decode command
execSync(`node "${binPath}" decode "${sampleJdogoPath}" -o "${decodedJsonPath}"`);
const decodedObj = JSON.parse(fs.readFileSync(decodedJsonPath, "utf-8"));
assert.deepStrictEqual(decodedObj, testData);

// stats command
const statsOutput = execSync(`node "${binPath}" stats "${sampleJsonPath}"`).toString();
assert(statsOutput.includes("JDOGO EFFICIENCY & SAVINGS REPORT"));
assert(statsOutput.includes("PROJECTED ANNUAL LLM INFERENCE COST REDUCTION"));

// diff command
const sameDiff = execSync(`node "${binPath}" diff "${sampleJsonPath}" "${sampleJsonPath}"`).toString();
assert(sameDiff.includes("100% IDENTICAL"));

// gbnf command
const gbnfPath = path.join(tmpDir, "grammar.gbnf");
execSync(`node "${binPath}" gbnf "${sampleJsonPath}" -o "${gbnfPath}"`);
const gbnfContent = fs.readFileSync(gbnfPath, "utf-8");
assert(gbnfContent.includes("root ::="));
assert(gbnfContent.includes("@server,ping"));

// Cleanup
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log("All TypeScript AI, Middleware, and CLI tests passed successfully!");
