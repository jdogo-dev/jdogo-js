// Spec 2.2 '+t' / '+t3': canonical UTC timestamps stored as differences, opt-in with { timeDeltas: true }.
const assert = require("assert");
const jdogo = require("./_internal");
const { parseTimestamp, formatTimestamp } = jdogo.doc;

const enc = (v) => jdogo.encode(v, { timeDeltas: true });
const dec = (s) => jdogo.docDecode(s);

// Date.toISOString is the oracle: it is exact for years 0001-9999 (it pads to four digits there).
const iso = (ms, millis) => {
  const s = new Date(ms).toISOString();
  return millis ? s : s.slice(0, 19) + "Z";
};

console.log("=== Time deltas (spec 2.2) ===");

// Default output is unchanged.
{
  const rows = [0, 1, 2, 3, 4].map((i) => ({ id: i, ts: `2026-11-01T08:0${i}:00Z` }));
  assert.ok(!jdogo.encode(rows).includes("+t"));
}

// The exact documents, as in the spec.
{
  const rows = [{ k: 1, ts: "2026-11-01T08:05:51Z" }, { k: 2, ts: "2026-11-01T08:09:50Z" }];
  assert.strictEqual(enc(rows), "@k,ts+t\n1,1793520351\n2,239");
  assert.deepStrictEqual(dec(enc(rows)), rows);
  const ms = [{ t: "1970-01-01T00:00:00.000Z" }, { t: "1970-01-01T00:00:01.500Z" }];
  assert.strictEqual(enc(ms), "@t+t3\n0\n1500");
  assert.deepStrictEqual(dec(enc(ms)), ms);
}

// Values are Unix time, for random instants across the whole range.
{
  const lo = new Date("0001-01-01T00:00:00.000Z").getTime();
  const hi = new Date("9999-12-31T23:59:59.999Z").getTime();
  let seed = 1;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const samples = [lo, hi, 0, -1];
  for (let i = 0; i < 20000; i++) samples.push(Math.floor(lo + rnd() * (hi - lo)));
  for (const ms of samples) {
    assert.deepStrictEqual(parseTimestamp(iso(ms, true)), [3, ms], iso(ms, true));
    assert.deepStrictEqual(parseTimestamp(iso(ms, false)), [0, Math.floor(ms / 1000)]);
    assert.strictEqual(formatTimestamp(3, ms), iso(ms, true));
    assert.strictEqual(formatTimestamp(0, Math.floor(ms / 1000)), iso(ms, false));
  }
}

// Random tables round-trip.
{
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const millis of [false, true]) {
    for (let k = 0; k < 200; k++) {
      let t = Date.UTC(2026, 0, 1);
      const rows = [];
      const n = 2 + Math.floor(rnd() * 39);
      for (let i = 0; i < n; i++) {
        t += Math.floor(-1e9 + rnd() * 1.1e10);
        rows.push({ i, at: iso(t, millis), note: ["a", "b, c", null][Math.floor(rnd() * 3)] });
      }
      const doc = enc(rows);
      assert.ok(doc.split("\n")[0].includes(millis ? "at+t3" : "at+t"), doc);
      assert.deepStrictEqual(dec(doc), rows);
    }
  }
}

// Keyed maps and lists of objects.
{
  const v = { u1: { seen: "2026-01-01T00:00:00Z", n: 1 }, u2: { seen: "2026-01-01T00:01:00Z", n: 2 } };
  assert.ok(enc(v).startsWith("@{}seen+t"), enc(v));
  assert.deepStrictEqual(dec(enc(v)), v);
  const orders = [0, 1, 2].map((i) => ({ id: i, events: [0, 1, 2].map((j) => ({ at: `2026-01-0${i + 1}T10:00:0${j}Z`, n: j })) }));
  assert.ok(enc(orders).includes("at+t"));
  assert.deepStrictEqual(dec(enc(orders)), orders);
}

// Non-canonical values keep the column as text.
const NON_CANONICAL = [
  "2026-02-29T00:00:00Z", "2026-11-31T00:00:00Z", "2026-11-01T24:00:00Z", "2016-12-31T23:59:60Z",
  "0000-01-01T00:00:00Z", "2026-11-01T08:05:51z", "2026-11-01T08:05:51+00:00", "2026-11-01 08:05:51Z",
  "2026-11-01T08:05:51.12Z", "2026-11-01T08:05:51.123456Z", "２026-11-01T08:05:51Z",
];
for (const bad of NON_CANONICAL) {
  const rows = [{ ts: "2026-01-01T00:00:00Z" }, { ts: bad }, { ts: "2026-01-02T00:00:00Z" }];
  assert.ok(!enc(rows).includes("+t"), bad);
  assert.deepStrictEqual(dec(enc(rows)), rows);
}
for (const col of [
  ["2026-01-01T00:00:00Z", "2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00Z"],
  ["2026-01-01T00:00:00Z", null, "2026-01-02T00:00:00Z"],
  ["2026-01-01T00:00:00Z", 5, "2026-01-02T00:00:00Z"],
]) {
  const rows = col.map((ts) => ({ ts }));
  assert.ok(!enc(rows).includes("+t"));
  assert.deepStrictEqual(dec(enc(rows)), rows);
}
{
  const rows = [{ ts: "2026-01-01T00:00:00Z" }, { k: 1 }, { ts: "2026-01-02T00:00:00Z" }];
  assert.deepStrictEqual(dec(enc(rows)), rows);
}

// Readers accept an absent cell and reject bad columns.
assert.deepStrictEqual(dec("@k,ts+t\n1,100\n2,\n3,1"), [
  { k: 1, ts: "1970-01-01T00:01:40Z" }, { k: 2 }, { k: 3, ts: "1970-01-01T00:01:41Z" }]);
for (const doc of [
  "@ts+t\n253402300800", "@ts+t\n-62135596801", "@ts+t3\n253402300800000", "@ts+t\n~", "@ts+t\n1\n^",
  "@ts+t\n1.5", "@ts+t\nabc", "@ts^x+t\n1", "@ts+t+\n1", "@ts+t^x\n1", "@ts+t4\n1", "@ts+tx\n1",
  "@ts+t\n9223372036854775807",
]) {
  assert.throws(() => dec(doc), undefined, doc);
}

// The decoder's fast path (Number arithmetic, a cached day) gives the same text across day, year and leap-day
// boundaries, before 1970, and at both ends of the range; cells too long for it take the 64-bit path.
{
  for (const millis of [false, true]) {
    const rows = [];
    let t = new Date(0).setUTCFullYear(1, 0, 1); // 0001-01-01 (Date.UTC reads year 1 as 1901)
    const steps = [0, 1000, 999000, 86399000, 86400000, 365 * 86400000, 59 * 86400000 + 3600000];
    for (let i = 0; i < 400; i++) {
      t += steps[i % steps.length] + (i % 3) * 86400000 * 97;
      rows.push({ t: iso(t + (millis ? i % 1000 : 0), millis) });
    }
    rows.push({ t: millis ? "1969-12-31T23:59:59.999Z" : "1969-12-31T23:59:59Z" });
    rows.push({ t: millis ? "2024-02-29T23:59:59.999Z" : "2024-02-29T23:59:59Z" });
    rows.push({ t: millis ? "2024-03-01T00:00:00.000Z" : "2024-03-01T00:00:00Z" });
    rows.push({ t: millis ? "9999-12-31T23:59:59.999Z" : "9999-12-31T23:59:59Z" });
    rows.push({ t: millis ? "0001-01-01T00:00:00.000Z" : "0001-01-01T00:00:00Z" });
    assert.deepStrictEqual(dec(enc(rows)), rows);
  }
  assert.deepStrictEqual(dec("@t+t\n0\n0000000000000000086400"), [{ t: "1970-01-01T00:00:00Z" }, { t: "1970-01-02T00:00:00Z" }]);
  assert.throws(() => dec("@t+t\n253402300799\n1"), /timestamp out of range/);
  assert.throws(() => dec("@t+t3\n0\n9223372036854775808"), /integer out of range/);
  assert.throws(() => dec("@t+t3\n0\n9007199254740993"), /timestamp out of range/);
}

// The CLI flag and the HTTP helpers write the same text as encode(..., { timeDeltas: true }).
{
  const { execFileSync } = require("child_process");
  const fs = require("fs");
  const os = require("os");
  const path = require("path");
  const rows = [{ k: 1, ts: "2026-11-01T08:05:51Z" }, { k: 2, ts: "2026-11-01T08:09:50Z" }];
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "jdogo-td-")), "rows.json");
  fs.writeFileSync(file, JSON.stringify(rows));
  const bin = path.join(__dirname, "..", "bin", "jdogo.js");
  assert.strictEqual(execFileSync(process.execPath, [bin, "compact", file, "--time-deltas"], { encoding: "utf8" }).trim(), enc(rows));
  assert.ok(!execFileSync(process.execPath, [bin, "compact", file], { encoding: "utf8" }).includes("+t"));
  assert.throws(() => execFileSync(process.execPath, [bin, "compact", file, "-m", "typed", "--time-deltas"], { stdio: "pipe" }));
  fs.rmSync(path.dirname(file), { recursive: true });

  assert.strictEqual(jdogo.formatJDogoBody(rows, "compact", { timeDeltas: true }), enc(rows));
  assert.strictEqual(jdogo.formatJDogoBody(rows), jdogo.encode(rows));
  assert.throws(() => jdogo.formatJDogoBody(rows, "typed", { timeDeltas: true }), /compact/);

  let sent;
  const res = { headers: {}, json: null, setHeader(k, v) { this.headers[k] = v; }, send(b) { sent = b; return this; } };
  res.json = () => {};
  jdogo.jdogoExpressMiddleware({ timeDeltas: true })({ headers: { accept: "application/jdogo" } }, res, () => {});
  res.json(rows);
  assert.strictEqual(sent, enc(rows));
  const res2 = { ...res, headers: {}, json: () => {} };
  jdogo.jdogoExpressMiddleware({ timeDeltas: true })({ headers: { accept: "application/jdogo+typed" } }, res2, () => {});
  res2.json(rows);
  assert.ok(sent.startsWith("!JDOGO/2") && !sent.includes("+t"), sent);
}

console.log("Time deltas: all passed");
