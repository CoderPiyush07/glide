const test=require('node:test'),assert=require('node:assert');
const T=require('../src/tighten.js');
test('cuts long silence, keeps short pause',()=>{
 const r=T.analyze([{start:1000,end:3000,text:'hello world'},{start:3500,end:5000,text:'again'},{start:9000,end:11000,text:'done'}],14000);
 assert.ok(r.cuts.length>=2);assert.ok(r.savedMs>3000);
 assert.ok(r.keep.some(k=>k.start<=750&&k.end>=5250));
});
test('filler-only segment cut',()=>{
 assert.ok(T.isFiller('um uh'));assert.ok(!T.isFiller('um hello'));
 const r=T.analyze([{start:0,end:2000,text:'hello'},{start:3000,end:4000,text:'umm'},{start:6000,end:8000,text:'world'}],8000);
 assert.strictEqual(r.fillerCount,1);assert.ok(r.cuts.some(c=>/Filler/.test(c.reason)));
});
test('no speech = no cuts',()=>{const r=T.analyze([],10000);assert.strictEqual(r.savedMs,0);});
test('apply builds clip segments',()=>{const s=T.applyToClipSegments([{start:0,end:2000},{start:5000,end:8000}],[{speed:1.5}]);assert.strictEqual(s.length,2);assert.strictEqual(s[0].speed,1.5);});
