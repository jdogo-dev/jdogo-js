const assert = require("assert");
const { StreamReader, StreamWriter, iterDecode } = require("../dist/api/stream");
const { docEncode } = require("./_internal");

console.log("=== Testing jdogo/stream ===");

// 1. Chunked streaming: rows come out as soon as each line is complete
{
  const reader = new StreamReader();
  const chunks = [
    "@id,name,score,active\n1,Alice",
    ",98.5,true\n2,Bob,85.5",
    ",false\n3,Charlie,92.2,true\n"
  ];

  const results = [];
  for (const chunk of chunks) {
    results.push(...reader.feed(chunk));
  }
  results.push(...reader.end());

  assert.strictEqual(results.length, 3);
  assert.deepStrictEqual(results[0], { id: 1, name: "Alice", score: 98.5, active: true });
  assert.deepStrictEqual(results[1], { id: 2, name: "Bob", score: 85.5, active: false });
  assert.deepStrictEqual(results[2], { id: 3, name: "Charlie", score: 92.2, active: true });
  assert.strictEqual(typeof StreamWriter, "function");
  assert.strictEqual(typeof iterDecode, "function");
  console.log("✓ Feed chunk-by-chunk passed");
}

// 2. Async decodeStream over the text encode() writes, split at awkward places
(async () => {
  const rows = [{ sku: "A100", price: 150, tags: ["tech", "sale"] }, { sku: "B200", price: 49.99, tags: [] }];
  const text = docEncode(rows);
  async function* mockStream() {
    for (let i = 0; i < text.length; i += 5) yield text.slice(i, i + 5);
  }

  const items = [];
  for await (const row of StreamReader.decodeStream(mockStream())) {
    items.push(row);
  }

  assert.deepStrictEqual(items, rows);
  console.log("✓ AsyncGenerator decodeStream passed");
  console.log("ALL STREAMING TESTS PASSED!");
})();

// Document-format stream writer and reader (DocStreamWriter / DocStreamReader).
{
  const { DocStreamReader, DocStreamWriter, docDecode } = require("./_internal");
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
