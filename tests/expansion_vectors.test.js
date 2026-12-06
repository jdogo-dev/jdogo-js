// Spec 2.3.2 section 8: the expansion limit (expansion_vectors.json), the public decode() limits and the
// stream reader's row limit.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const jdogo = require("jdogo");
const { StreamReader, iterDecode } = require("jdogo/stream");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "expansion_vectors.json"), "utf8"));
const textOf = (c) => (c.repeat ? c.text + ("\n" + c.repeat.line).repeat(c.repeat.count) : c.text);

(async () => {
  assert.ok(V.cases.length >= 30);
  for (const c of V.cases) {
    const opts = { maxExpansion: c.options ? c.options.maxExpansion : jdogo.MAX_EXPANSION };
    if ("expected" in c) assert.deepStrictEqual(jdogo.decode(textOf(c), opts), c.expected, c.name);
    else assert.throws(() => jdogo.decode(textOf(c), opts), (e) => e instanceof jdogo.LimitError && /expansion/.test(e.message), c.name);
  }
  const bomb = V.cases.find((c) => c.name === "constant_bomb_default_limit");
  assert.strictEqual(jdogo.decode(textOf(bomb), { maxExpansion: 60_000_000 }).length, 50_001);

  // Public limits: more than 100,000 rows with maxCollection raised; unknown options are an error.
  const big = "@a" + "\n1".repeat(150_000);
  assert.throws(() => jdogo.decode(big), jdogo.LimitError);
  assert.strictEqual(jdogo.decode(big, { maxCollection: 200_000 }).length, 150_000);
  assert.throws(() => jdogo.decode("[[[1]]]", { maxDepth: 2 }), jdogo.LimitError);
  assert.throws(() => jdogo.decode("1", { maxCollectionSize: 5 }), TypeError);
  assert.throws(() => jdogo.encode(1, { timedeltas: true }), TypeError);

  // Streaming: any number of rows; the expansion limit applies per row.
  const text = "@b,a=" + "x".repeat(1000) + "\n1".repeat(200_000);
  let n = 0;
  for await (const _row of StreamReader.decodeStream([text])) n++;
  assert.strictEqual(n, 200_000);
  n = 0;
  for (const _row of iterDecode(text)) n++;
  assert.strictEqual(n, 200_000);
  await assert.rejects(async () => { for await (const _r of StreamReader.decodeStream([text], 64, undefined, { maxExpansion: 999 })); }, jdogo.LimitError);
  await assert.rejects(async () => { for await (const _r of StreamReader.decodeStream(["@a\n1\n2\n3"], 64, 2)); }, jdogo.LimitError);

  // A long quoted string reads fast (one slice per run between escapes).
  const long = '"' + "a".repeat(4_000_000) + '\\n"';
  const t = Date.now();
  assert.strictEqual(jdogo.decode(long).length, 4_000_001);
  assert.ok(Date.now() - t < 1000, "a 4 MB string should decode in well under a second");
  console.log(`✓ ${V.cases.length} expansion_vectors.json cases, decode limits, stream rows and long strings`);
})().catch((e) => { console.error(e); process.exit(1); });
