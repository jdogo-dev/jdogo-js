// Sums stay exact, and the checker cannot pass a rounded or out-of-range total (jdogo 3.0.3).
const assert = require("assert");
const { runCompute, verifyResult } = require("./_internal");

const rows = (vals) => vals.map((v) => ({ v }));
const run = (expr, data) => {
  const res = runCompute(expr, data);
  return { res, verified: res.ok ? verifyResult(expr, data, res.value) : null };
};

// Eleven 15-digit values: the total passes 2^53, so a float sum is off by one.
{
  const data = rows(Array(11).fill(999999999999999));
  const want = (999999999999999n * 11n).toString(); // reference: BigInt
  const { res, verified } = run("sum(v)", data);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.value, want, `exact total, got ${res.value}`);
  assert.strictEqual(verified, "passed");
  // the rounded float total the old code returned must not pass
  assert.match(verifyResult("sum(v)", data, 10999999999999988), /^mismatch/);
}

// Totals a number holds exactly stay numbers, so existing results keep their type.
{
  assert.strictEqual(run("sum(v)", rows([1, 2, 3])).res.value, 6);
  assert.strictEqual(run("sum(v)", rows([1e21, 1e21])).res.value, 2e21);
  assert.strictEqual(run("sum(v)", rows([])).res.value, 0);
  assert.strictEqual(run("sum(v)", rows([-5, 5])).res.value, 0);
}

// Decimals add as written: 0.1 + 0.2 is 0.3, and the checker still passes it.
{
  const { res, verified } = run("sum(v)", rows([0.1, 0.2]));
  assert.strictEqual(res.value, 0.3);
  assert.strictEqual(verified, "passed");
  const big = run("sum(v)", rows([1e16, 0.5]));
  assert.strictEqual(big.res.value, "10000000000000000.5");
  assert.strictEqual(big.verified, "passed");
  assert.strictEqual(run("sum(v)", rows([-1.25, 0.25])).res.value, -1);
}

// Integer sums whose float version would cancel wrongly.
{
  const data = rows([9007199254740991, 2, -9007199254740991]);
  const { res, verified } = run("sum(v)", data);
  assert.strictEqual(res.value, 2);
  assert.strictEqual(verified, "passed");
}

// Overflow: values that are not finite fail instead of returning null or Infinity.
{
  for (const bad of [Infinity, -Infinity, NaN]) {
    for (const agg of ["sum", "avg", "min", "max", "median"]) {
      const { res } = run(`${agg}(v)`, rows([1, bad]));
      assert.strictEqual(res.ok, false, `${agg} with ${bad} must fail`);
      assert.match(res.error, /out of range/);
    }
  }
  // two finite values whose sum passes the double range are still summed exactly
  const { res, verified } = run("sum(v)", rows([1e308, 1e308]));
  assert.strictEqual(res.value, "2" + "0".repeat(308));
  assert.strictEqual(verified, "passed");
  const avg = run("avg(v)", rows([1e308, 1e308]));
  assert.strictEqual(avg.res.value, 1e308);
  assert.strictEqual(avg.verified, "passed");
}

// avg and median use the exact total and do not overflow on the midpoint.
{
  assert.strictEqual(run("avg(v)", rows([0.1, 0.2])).res.value, 0.15);
  assert.strictEqual(run("median(v)", rows([1.7e308, 1.7e308])).res.value, 1.7e308);
  const { res, verified } = run("avg(v)", rows(Array(11).fill(999999999999999)));
  assert.strictEqual(res.value, 999999999999999);
  assert.strictEqual(verified, "passed");
}

// with a filter
{
  const data = [...rows(Array(11).fill(999999999999999)).map((r) => ({ ...r, k: "a" })), { v: 1, k: "b" }];
  const { res, verified } = run('sum(v) where k = "a"', data);
  assert.strictEqual(res.value, "10999999999999989");
  assert.strictEqual(verified, "passed");
}

// Group-by ranks groups by their exact totals, and the checker recounts decimal sums exactly.
{
  const data = [
    { team: "A", v: 100000000000000 }, { team: "A", v: 0.001 }, { team: "A", v: -100000000000000 }, { team: "B", v: 0.0005 },
  ];
  assert.strictEqual(run("top 1 group by team with sum(v)", data).res.value, "A");
  assert.strictEqual(run("bottom 1 group by team with sum(v)", data).res.value, "B");
  assert.deepStrictEqual(run("rank group by team with sum(v)", data).res.value, ["A", "B"]);
  assert.deepStrictEqual(run("top 2 group by team with sum(v)", data).res.value, ["A", "B"]);
  assert.strictEqual(run("top 1 group by team with avg(v)", data).res.value, "B"); // 0.001/3 < 0.0005
  const s = run('sum(v) where team = "A"', data);
  assert.strictEqual(s.res.value, 0.001);
  assert.strictEqual(s.verified, "passed");
  const a = run('avg(v) where team = "A"', data);
  assert.strictEqual(a.verified, "passed");
  // a wrong decimal total is still caught
  assert.match(verifyResult('sum(v) where team = "A"', data, 0), /^mismatch/);
}

// min and max over more values than a call can take as arguments.
{
  const many = rows(Array.from({ length: 300000 }, (_, i) => i - 7));
  assert.strictEqual(run("min(v)", many).res.value, -7);
  assert.strictEqual(run("max(v)", many).res.value, 299992);
}

console.log("✓ exact sums: totals past 2^53 exact, decimals as written, out-of-range values fail, checker exact");
