const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateStations } = require("../ip-stations.js");

const a = { ipNo: "IP.2", tl: "15.000" };
const b = { ipNo: "3", tl: "20.000", cl: "31.416" };
const run = (distance, curve = b, spacing = "20") =>
  calculateStations(a, curve, distance, "125", spacing, true);

test("前のECから次のBC・MC・ECへ進み、通常測点も含めて単距を計算", () => {
  const { gap, bc, mc, end, rows } = run("100");
  assert.deepEqual([gap, bc, mc, end], [65000,190000,205708,221416]);
  assert.deepEqual(rows[4], {point:"No.9+10.000", tankyo:"10.000", tsuikyo:"190.000", note:"BC.3"});
  assert.equal(rows.length,9);
});
test("直線0mと通常測点の一致を重複させない", () => {
  assert.equal(run("35").rows[0].note, "EC.2 / BC.3");
  const matches = run("50").rows.filter(row => row.tsuikyo === "140.000");
  assert.equal(matches.length,1);
  assert.equal(matches[0].note,"BC.3");
});
test("丸め前のCLに基づく登録CL/2を優先し、ECにはCL全長を使用", () => {
  const result = run("100", {...b, cl:"31.415", cl2:"15.707"});
  assert.equal(result.mc,205707);
  assert.equal(result.end,221415);
});
test("重なり、同じIP、間隔0、登録値の矛盾を拒否", () => {
  assert.throws(() => run("34.999"), /重なり/);
  assert.throws(() => run("100",a), /異なる/);
  assert.throws(() => run("100",b,"0"), /間隔/);
  assert.throws(() => run("100",{...b,cl2:"30"}), /一致/);
});
