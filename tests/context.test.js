// Context sync: byte-for-byte with the Java module (context_vectors.json), plus tamper and edge cases.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { context: cx, docDecode } = require("../dist/index.js");

const V = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "spec", "fixtures", "context_vectors.json"), "utf8"));
const KEY = V.hmacKeyUtf8;

for (const c of V.cases) {
  const v1 = cx.snapshot("ctx-" + c.name, "acme", 1, 1700000000000, docDecode(c.state));
  assert.strictEqual(cx.snapshotToWire(v1), c.snapshot, c.name + " snapshot");
  const d = cx.diff(v1, docDecode(c.next));
  assert.strictEqual(cx.deltaToWire(d), c.delta, c.name + " delta");
  assert.strictEqual(cx.encodeValue(cx.apply(v1, d).state), c.applied, c.name + " applied");
  assert.strictEqual(cx.encodeEnvelope(d, "billing-svc", KEY), c.envelope, c.name + " envelope");
  assert.strictEqual(cx.formatForModel([v1, d]), c.modelView, c.name + " model view");

  const back = cx.snapshotFromWire(c.snapshot);
  assert.strictEqual(cx.encodeValue(back.state), c.state);
  assert.strictEqual(cx.encodeValue(cx.apply(back, cx.deltaFromWire(c.delta)).state), c.applied);
  assert.ok(cx.verifySignature(cx.decodeEnvelope(c.envelope), KEY));
}

const v1 = cx.createSnapshot("t1", "c1", { balance: 100, owner: "ana" }, 1, 1);
const wire = cx.snapshotToWire(v1);
assert.throws(() => cx.snapshotFromWire(wire.replace("balance=100", "balance=999")), /hash/);
assert.throws(() => cx.snapshotFromWire(wire.slice(0, wire.lastIndexOf("@end"))), /@end/);

const d = cx.diff(v1, { balance: 50, owner: "ana" });
const signed = cx.encodeEnvelope(d, "svc", KEY);
assert.ok(cx.verifySignature(cx.decodeEnvelope(signed), KEY));
assert.ok(!cx.verifySignature(cx.decodeEnvelope(signed), "x".repeat(32)));
const stripped = signed.replace(/^@signature .*\n/m, "");
assert.ok(cx.verifyDigest(cx.decodeEnvelope(stripped)));
assert.ok(!cx.verifySignature(cx.decodeEnvelope(stripped), KEY), "stripped signature must fail");
assert.ok(!cx.verifySignature(cx.decodeEnvelope(signed.replace("@context c1 @tenant t1", "@context c2 @tenant t1")), KEY));
assert.ok(!cx.verifyDigest(cx.decodeEnvelope(signed.replace("@digest SHA-256:", "@digest MD5:"))));

const v2 = cx.apply(v1, d);
assert.throws(() => cx.apply(v2, d), /base version/);
assert.throws(() => cx.createSnapshot("t1 @version 9", "c1", {}));
assert.deepStrictEqual(cx.splitPath('a."b.c".d'), ["a", "b.c", "d"]);
assert.strictEqual(cx.joinPath(["a", "b.c", "x=y"]), 'a."b.c"."x=y"');
for (const bad of ["a..b", "a.", ""]) assert.throws(() => cx.splitPath(bad));
const typed = cx.createSnapshot("t1", "c1", { n: 1, s: "1", l: [1, "x"], m: { a: null }, e: "@end" }, 1, 1);
assert.deepStrictEqual(cx.snapshotFromWire(cx.snapshotToWire(typed)).state, typed.state);
assert.ok(cx.sseEvent(d).startsWith("event: DELTA_PUBLISHED\nid: t1:c1:2\ndata: !JDOGO/2 @mode DELTA"));

console.log(`Context sync matches Java on ${V.cases.length} shared vectors; tamper checks pass.`);
