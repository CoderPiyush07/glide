const test=require('node:test'),assert=require('node:assert');
const T=require('../src/tighten.js');
test('defaults conservative: >1.5s gaps, 500ms pad, filler kept',()=>{
 assert.deepStrictEqual(T.DEFAULTS,{minGapMs:1500,padMs:500,cutFillers:false,strength:50});
 assert.deepStrictEqual(T.strengthParams(50),{minGapMs:1500,padMs:500});
 // 1.2s pause between lines must NOT be cut at default
 const r=T.analyze([{start:1000,end:3000,text:'hello world'},{start:4200,end:6000,text:'again'}],7000);
 assert.strictEqual(r.cuts.length,0);
 // 4s gap is cut, with 500ms padding kept each side
 const r2=T.analyze([{start:1000,end:3000,text:'hello'},{start:7000,end:9000,text:'done'}],10000);
 assert.strictEqual(r2.cuts.length,1);
 assert.strictEqual(r2.keep[0].end,3500);assert.strictEqual(r2.keep[1].start,6500);
});
test('screenshot case: 24s take no longer loses 8.5s',()=>{
 // speech spread over 24s with normal pauses
 const segs=[[1000,4000],[5200,9000],[10200,14000],[15200,19000],[20200,23000]].map(([a,b])=>({start:a,end:b,text:'talking here'}));
 const r=T.analyze(segs,24000);
 assert.ok(r.savedMs<2000,'saved '+r.savedMs);
});
test('filler kept by default, cut only when enabled',()=>{
 assert.ok(T.isFiller('um uh'));assert.ok(!T.isFiller('um hello'));
 const segs=[{start:0,end:2000,text:'hello'},{start:3000,end:4000,text:'umm'},{start:6000,end:8000,text:'world'}];
 const off=T.analyze(segs,8000);
 assert.strictEqual(off.fillerCount,0);
 assert.ok(off.keep.some(k=>k.start<=3000&&k.end>=4000));
 const on=T.analyze(segs,8000,{cutFillers:true});
 assert.strictEqual(on.fillerCount,1);assert.ok(on.cuts.some(c=>/Filler/.test(c.reason)));
});
test('strength slider mapping gentle/default/aggressive',()=>{
 assert.deepStrictEqual(T.strengthParams(0),{minGapMs:2500,padMs:700});
 assert.deepStrictEqual(T.strengthParams(100),{minGapMs:700,padMs:250});
 const segs=[{start:0,end:2000,text:'hello'},{start:4000,end:6000,text:'world'}];
 assert.strictEqual(T.analyze(segs,6000,{strength:0}).cuts.length,0);
 assert.ok(T.analyze(segs,6000,{strength:100}).cuts.length>=1);
});
test('no speech = no cuts',()=>{const r=T.analyze([],10000);assert.strictEqual(r.savedMs,0);});
test('apply builds clip segments',()=>{const s=T.applyToClipSegments([{start:0,end:2000},{start:5000,end:8000}],[{speed:1.5}]);assert.strictEqual(s.length,2);assert.strictEqual(s[0].speed,1.5);});
