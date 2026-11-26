const assert = require("assert");
const { StreamingJDogoDecoder } = require("../dist/index.js");

console.log("=== Testing StreamingJDogoDecoder ===");

// 1. Chunked streaming test
{
  const decoder = new StreamingJDogoDecoder();
  const chunks = [
    "@id,name,score,active\n1|Alice",
    "|98.5|true\n2|Bob|85.0",
    "|false\n3|Charlie|92.2|true\n"
  ];

  const results = [];
  for (const chunk of chunks) {
    const rows = decoder.feed(chunk);
    results.push(...rows);
  }
  results.push(...decoder.end());

  assert.strictEqual(results.length, 3);
  assert.deepStrictEqual(results[0], { id: 1, name: "Alice", score: 98.5, active: true });
  assert.deepStrictEqual(results[1], { id: 2, name: "Bob", score: 85.0, active: false });
  assert.deepStrictEqual(results[2], { id: 3, name: "Charlie", score: 92.2, active: true });
  console.log("✓ Feed chunk-by-chunk passed");
}

// 2. AsyncGenerator decodeStream test
(async () => {
  async function* mockStream() {
    yield "@sku,price,tags\n";
    yield "A100|150|[tech,sale]\n";
    yield "B200|49.99|[]\n";
  }

  const items = [];
  for await (const row of StreamingJDogoDecoder.decodeStream(mockStream())) {
    items.push(row);
  }

  assert.strictEqual(items.length, 2);
  assert.deepStrictEqual(items[0], { sku: "A100", price: 150, tags: ["tech", "sale"] });
  assert.deepStrictEqual(items[1], { sku: "B200", price: 49.99, tags: [] });
  console.log("✓ AsyncGenerator decodeStream passed");
  console.log("ALL STREAMING TESTS PASSED!");
})();

// Document-format stream writer and reader (DocStreamWriter / DocStreamReader).
{
  const { DocStreamReader, DocStreamWriter, docDecode } = require("../dist/index.js");
  const assert = require("assert");
  const rows = [
    { "a,b": "007", n: "", t: true, x: "a\nb", k: 1.5 },
    { "a,b": "007", n: "null", t: true, x: "ok", k: 0 },
    { "a,b": "007", t: true, k: 2.25 },
  ];
  const w = new DocStreamWriter();
  let wire = w.header(["a,b", "n", "t", "x", "k"]);
  for (const r of rows) wire += w.row(r);
  assert.deepStrictEqual(docDecode(wire), rows);
  // Fed one character at a time, CRLF line endings included.
  const reader = new DocStreamReader();
  const got = [];
  for (const ch of wire.replace(/\n/g, "\r\n")) got.push(...reader.feed(ch));
  got.push(...reader.end());
  assert.deepStrictEqual(got, rows);
  assert.throws(() => w.row({ zz: 1 }), /not columns/);
  const one = new DocStreamWriter();
  one.header(["a"]);
  assert.throws(() => one.row({}), /one-column/);
  assert.throws(() => new DocStreamReader().feed("@=a\n1\n"), /tables/);
  console.log("DocStreamWriter / DocStreamReader tests passed");
}
