const assert = require("assert");
const { generateSchemaCard, createJDogoTool, compressDocuments } = require("./_internal");

async function runTest() {
  console.log("Running TypeScript Adapters & Tools Test...");

  const data = [
    { dept: "Engineering", salary: 150000, active: true },
    { dept: "Engineering", salary: 90000, active: true },
    { dept: "Sales", salary: 110000, active: false }
  ];

  // 1. generateSchemaCard
  const card = generateSchemaCard(data);
  assert.ok(card.includes("Table: 3 rows"), "Card must include table row count");
  assert.ok(card.includes("dept"), "Card must include dept column");
  assert.ok(card.includes("salary"), "Card must include salary column");

  // 2. createJDogoTool with default doc mode
  const docTool = createJDogoTool({
    name: "fetch_employees",
    description: "Returns company employees",
    execute: async (args) => {
      return data.filter(d => !args.dept || d.dept === args.dept);
    }
  });

  const res1 = await docTool.execute({ dept: "Sales" });
  assert.ok(res1.includes("@dept,salary,active"), "Tool output must be doc encoded");
  assert.ok(res1.includes("Sales,110000,false"), "Tool output must contain matching row");

  // 3. createJDogoTool with schema_card mode
  const schemaTool = createJDogoTool({
    name: "get_schema",
    description: "Returns schema card",
    mode: "schema_card",
    includeInstruction: true,
    execute: () => data
  });

  const res2 = await schemaTool.execute({});
  assert.ok(res2.includes("NEED_ROWS"), "Tool output must include routing instruction");
  assert.ok(res2.includes("Table: 3 rows"), "Tool output must include schema card");

  // 4. compressDocuments with LangChain documents
  const docs = [
    { pageContent: "System Architecture", metadata: { section: 1, public: true } },
    { pageContent: "Security Policies", metadata: { section: 2, public: false } }
  ];

  const compressed = compressDocuments(docs, { mode: "compact" });
  assert.ok(compressed.includes("@content,section,public"), "Compressed output must contain compact columns header");
  assert.ok(compressed.includes("System Architecture"), "Must retain content");

  // 5. compressDocuments with schema_card mode
  const cardDocs = compressDocuments(docs, { mode: "schema_card", includeInstruction: true });
  assert.ok(cardDocs.includes("NEED_ROWS"), "Card docs must include instruction");
  assert.ok(cardDocs.includes("Table: 2 rows"), "Card docs must have table summary");

  console.log("All TypeScript Adapter tests passed!");
}

runTest().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
