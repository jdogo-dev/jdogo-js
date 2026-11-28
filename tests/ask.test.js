const assert = require("assert");
const { ask, formatRoutingPrompt } = require("../dist");

console.log("=== Testing JDogo ask(question, data, llm) Pipeline (TypeScript / JS) ===");

const SAMPLE_DATA = [
  { dept: "Engineering", salary: 150000, active: true },
  { dept: "Engineering", salary: 90000, active: true },
  { dept: "Legal", salary: 180000, active: false },
  { dept: "Sales", salary: 120000, active: true }
];

async function runTests() {
  // Test 1: Compute Route
  {
    const calls = [];
    const mockLlm = async (prompt) => {
      calls.push(prompt);
      return {
        content: 'count where dept = "Engineering"',
        tokens: { prompt_tokens: 120, completion_tokens: 8, total_tokens: 128 }
      };
    };

    const res = await ask("How many engineers?", SAMPLE_DATA, mockLlm);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(calls[0], formatRoutingPrompt("How many engineers?", SAMPLE_DATA));
    assert.strictEqual(res.route, "compute");
    assert.strictEqual(res.answer, 2);
    assert.strictEqual(res.fallbackUsed, false);
    assert.strictEqual(res.expression, 'count where dept = "Engineering"');
    assert.strictEqual(res.tokens.total_tokens, 128);
  }

  // Test 2: NEED_ROWS Route
  {
    const prompts = [];
    const mockLlm = async (prompt) => {
      prompts.push(prompt);
      if (prompts.length === 1) {
        return { content: "NEED_ROWS", tokens: { prompt_tokens: 100, total_tokens: 102 } };
      }
      return { content: "Engineering has 2 active members.", tokens: { prompt_tokens: 500, total_tokens: 520 } };
    };

    const res = await ask("Which department has the most active users?", SAMPLE_DATA, mockLlm);
    assert.strictEqual(prompts.length, 2);
    assert.strictEqual(prompts[0], formatRoutingPrompt("Which department has the most active users?", SAMPLE_DATA));
    assert(prompts[1].includes("Data (4 rows):"));
    assert.strictEqual(res.route, "rows");
    assert.strictEqual(res.answer, "Engineering has 2 active members.");
    assert.strictEqual(res.fallbackUsed, true);
    assert.strictEqual(res.fallbackReason, "need_rows");
    assert.strictEqual(res.tokens.total_tokens, 622);
  }

  // Test 3: Unparseable Reply Falls Back
  {
    const prompts = [];
    const mockLlm = (prompt) => {
      prompts.push(prompt);
      if (prompts.length === 1) {
        return "We need to count the rows.";
      }
      return "Total is 4.";
    };

    const res = await ask("Count users", SAMPLE_DATA, mockLlm);
    assert.strictEqual(prompts.length, 2);
    assert.strictEqual(res.route, "rows");
    assert.strictEqual(res.fallbackUsed, true);
    assert.strictEqual(res.fallbackReason, "unparseable");
    assert.strictEqual(res.answer, "Total is 4.");
  }

  // Test 4: Execution Error on Data Falls Back
  {
    const prompts = [];
    const mockLlm = async (prompt) => {
      prompts.push(prompt);
      if (prompts.length === 1) {
        return 'count where nonexistent = "foo"';
      }
      return "Fallback answer 42";
    };

    const res = await ask("Count unknown", SAMPLE_DATA, mockLlm);
    assert.strictEqual(prompts.length, 2);
    assert.strictEqual(res.route, "rows");
    assert.strictEqual(res.fallbackUsed, true);
    assert.strictEqual(res.fallbackReason, "execution_error");
    assert.strictEqual(res.answer, "Fallback answer 42");
  }

  // Test 5: Fallback Disabled
  {
    const prompts = [];
    const mockLlm = async (prompt) => {
      prompts.push(prompt);
      return "NEED_ROWS";
    };

    const res = await ask("Need rows question", SAMPLE_DATA, mockLlm, { fallbackEnabled: false });
    assert.strictEqual(prompts.length, 1);
    assert.strictEqual(res.answer, null);
    assert.strictEqual(res.fallbackUsed, false);
    assert.strictEqual(res.fallbackReason, "need_rows");
  }

  // Test 5b: Group-By Query Falls Back by Default
  {
    const prompts = [];
    const mockLlm = async (prompt) => {
      prompts.push(prompt);
      if (prompts.length === 1) {
        return "group by dept with count";
      }
      return "Engineering has 2 members.";
    };

    const res = await ask("Which department has the most users?", SAMPLE_DATA, mockLlm);
    assert.strictEqual(prompts.length, 2);
    assert.strictEqual(res.route, "rows");
    assert.strictEqual(res.fallbackUsed, true);
    assert.strictEqual(res.fallbackReason, "group_by_disabled");
    assert.strictEqual(res.answer, "Engineering has 2 members.");
  }

  // Test 5c: Group-By Query Runs When allowGroupBy is true
  {
    const prompts = [];
    const mockLlm = async (prompt) => {
      prompts.push(prompt);
      return "group by dept with count";
    };

    const res = await ask("Which department has the most users?", SAMPLE_DATA, mockLlm, { allowGroupBy: true });
    assert.strictEqual(prompts.length, 1);
    assert.strictEqual(res.route, "compute");
    assert.strictEqual(res.fallbackUsed, false);
    assert.strictEqual(res.fallbackReason, null);
    assert.strictEqual(res.answer, "Engineering");
  }

  // Test 6: Prompt Byte-Identity to stored E8 items
  {
    const fs = require("fs");
    const path = require("path");
    const itemsPath = path.resolve(__dirname, "../../../review/routing/items_e8.json");
    if (fs.existsSync(itemsPath)) {
      const items = JSON.parse(fs.readFileSync(itemsPath, "utf-8")).test_cases;
      for (const it of items.slice(0, 5)) {
        const sentPrompts = [];
        const mockLlm = async (p) => {
          sentPrompts.push(p);
          return "NEED_ROWS";
        };
        await ask(it.question, it.data, mockLlm, { fallbackEnabled: false });
        assert.strictEqual(sentPrompts[0], formatRoutingPrompt(it.question, it.data), `Byte mismatch on ${it.id}`);
      }
    }
  }

  // Test 7: Grounded Compute Row Refs and Check
  {
    const dataWithIds = [
      { id: "USR-101", dept: "Engineering", salary: 150000, active: true },
      { id: "USR-102", dept: "Engineering", salary: 90000, active: true },
      { id: "USR-103", dept: "Legal", salary: 180000, active: false },
      { id: "USR-104", dept: "Sales", salary: 120000, active: true },
    ];
    const res = await ask("How many engineers?", dataWithIds, () => 'count where dept = "Engineering"');
    assert.strictEqual(res.route, "compute");
    assert.strictEqual(res.answer, 2);
    assert.strictEqual(res.matchedRows, 2);
    assert.deepStrictEqual(res.rowRefs, ["USR-101", "USR-102"]);
    assert.strictEqual(res.check, "passed");

    // Fallback index when no id column exists
    const dataNoIds = [
      { dept: "Engineering", salary: 150000 },
      { dept: "Legal", salary: 180000 },
      { dept: "Engineering", salary: 90000 },
    ];
    const res2 = await ask("How many engineers?", dataNoIds, () => 'count where dept = "Engineering"');
    assert.strictEqual(res2.route, "compute");
    assert.strictEqual(res2.answer, 2);
    assert.strictEqual(res2.matchedRows, 2);
    assert.deepStrictEqual(res2.rowRefs, [0, 2]);
    assert.strictEqual(res2.check, "passed");
  }

  console.log("✓ ALL ask() TESTS PASSED IN TYPESCRIPT / JS!");
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
