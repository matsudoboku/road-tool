const test = require("node:test");
const assert = require("node:assert/strict");
const {roadPosition,roadSegments}=require("../plan.js");

test("左から右のS字で向きが戻り、弦長は曲線長より短い",()=>{
  const first={start:10,radius:20,length:20,side:-1};
  const parts=roadSegments(0,60,[first,{...first,start:30,side:1}]);
  assert.equal(parts.length,4);
  const end=parts[2].pos;
  assert.ok(end.x<0);
  assert.equal(parts[3].pos.a,0);
  assert.equal(Math.hypot(end.x,end.y+10).toFixed(3),"19.177");
  assert.equal(roadPosition(parts[0].pos,10).y,-10);
});
test("重複・範囲外の曲線を拒否",()=>{
  const c={start:10,radius:20,length:20,side:1};
  assert.throws(()=>roadSegments(0,50,[c,c]));
  assert.throws(()=>roadSegments(0,29,[c]));
});
