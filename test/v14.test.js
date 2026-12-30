const test = require('node:test');
const assert = require('node:assert/strict');
const CS = require('../src/clip-segments.js');
const Aud = require('../src/audio-tracks.js');
const Caps = require('../src/captions-core.js');
const Proj = require('../src/project.js');
const PM = require('../src/project-media.js');

test('clip segments: default + migration', () => {
  const d = CS.normalizeClipSegments(null, 14000);
  assert.equal(d.length, 1); assert.equal(d[0].sourceEnd, 14000);
  assert.ok(CS.isDefaultPlaylist(d, 14000));
  assert.equal(CS.normalizeClipSegments([{id:'a',sourceStart:0,sourceEnd:5000,speed:2}], 14000)[0].speed, 2);
});
test('clip split/duplicate/delete/refuse-last', () => {
  let segs = CS.normalizeClipSegments(null, 10000);
  const sp = CS.splitAt(segs, segs[0].id, 4000); assert.ok(sp); segs = sp.segments;
  assert.equal(segs.length, 2); assert.equal(segs[0].sourceEnd, 4000); assert.equal(segs[1].sourceStart, 4000);
  assert.equal(CS.splitAt(segs, segs[0].id, 4000), null);
  const dup = CS.duplicate(segs, segs[0].id).segments; assert.equal(dup.length, 3);
  assert.equal(dup[1].sourceStart, 0); assert.notEqual(dup[1].id, dup[0].id);
  const del = CS.remove(dup, dup[1].id); assert.equal(del.length, 2);
  const one = CS.normalizeClipSegments(null, 10000);
  assert.equal(CS.remove(one, one[0].id), null);
});
test('playlist trim intersection + output duration with segment speed', () => {
  const base = CS.normalizeClipSegments(null, 10000);
  let segs = CS.splitAt(base, base[0].id, 5000).segments;
  segs[1].speed = 2;
  const pl = CS.playlist(segs, 1000, 9000);
  assert.deepEqual(pl.map(e=>[e.start,e.end]), [[1000,5000],[5000,9000]]);
  const rangeOut = (a,b)=>b-a;
  assert.equal(CS.outputDuration(segs, 0, 10000, rangeOut), 5000 + 2500);
  assert.equal(CS.outputElapsed(segs, 0, 10000, 1, 7500, rangeOut), 5000 + 1250);
  const layout = CS.laneLayout(segs, 0, 10000);
  assert.ok(Math.abs(layout[0].widthFrac - 0.5) < 1e-9);
  assert.ok(CS.playheadFrac(segs, 0, 10000, 1, 7500) > 0.7);
  assert.equal(CS.entryIndexAt(segs, 0, 10000, 6000), 1);
});
test('multi voiceover normalize overlap trim + migration + record window', () => {
  const old = Aud.normalizeVoiceovers({id:'v1',start:0,durationMs:3000}, 14000);
  assert.equal(old.length, 1);
  const many = Aud.normalizeVoiceovers([
    {id:'b',start:2000,durationMs:3000},{id:'a',start:0,durationMs:3000}], 14000);
  assert.deepEqual(many.map(v=>v.id), ['a','b']);
  assert.equal(many[0].end, 2000);
  assert.equal(Aud.voiceoverAt(many, 2500).id, 'b');
  assert.ok(Aud.voiceoverRecordWindow(many, 1000, 14000).blocking);
  const win = Aud.voiceoverRecordWindow(many, 6000, 14000);
  assert.equal(win.blocking, null); assert.equal(win.stopAt, 14000);
  const regions = Aud.speechRegions([], Aud.normalizeVoiceovers([{id:'a',start:0,durationMs:2000},{id:'b',start:6000,durationMs:2000}],14000));
  assert.equal(regions.length, 2);
});
test('caption mix includes all voiceover segments, muted excluded', () => {
  const sr = 16000;
  const tone = (n,v)=>new Float32Array(n).fill(v);
  const segs = Aud.normalizeVoiceovers([
    {id:'a',start:0,durationMs:1000,volume:1},{id:'b',start:2000,durationMs:1000,volume:1},
    {id:'c',start:4000,durationMs:1000,volume:1,muted:true}], 6000);
  const mixed = Caps.mixCaptionAudio({ clipAudio: null, durationMs: 6000, speed: 1, speedSegments: [],
    voiceTracks: segs.map(track=>({audio: tone(sr,0.5), track})) });
  assert.ok(mixed.sources.includes('voiceover'));
  assert.ok(Math.abs(mixed.audio[8000]) > 0.4);
  assert.ok(Math.abs(mixed.audio[2*sr+8000]) > 0.4);
  assert.ok(Math.abs(mixed.audio[4*sr+8000]) < 0.01);
});
test('project voiceoverFiles serialize + media apply + missing roles', () => {
  const proj = Proj.serializeProject({ name:'x', media:{kind:'demo',durationMs:14000,
    voiceoverFiles:[{id:'a',file:'x-media/voiceover-a.webm'},{bad:1}]},
    edit:{ voiceovers:[{id:'a',start:0,end:1000}], clipSegments:[{id:'c1',sourceStart:0,sourceEnd:14000,speed:1}] } });
  assert.equal(proj.media.voiceoverFiles.length, 1);
  const proj2 = Proj.serializeProject({ name:'x', media:{kind:'demo',durationMs:14000},
    edit:{ voiceovers:[{id:'a',start:0,end:1000},{id:'b',start:2000,end:3000}] } });
  PM.applyWrittenMedia(proj2, {
    'voiceover-a': 'x-media/voiceover-a.webm',
    'voiceover-b': 'x-media/voiceover-b.webm' });
  assert.equal(proj2.media.voiceoverFiles.length, 2);
  assert.equal(proj2.media.voiceoverFile, 'x-media/voiceover-a.webm');
  assert.deepEqual(PM.missingTrackRoles(proj2, {voiceovers:{a:'/tmp/a.webm'}}), ['voiceover']);
  assert.deepEqual(PM.missingTrackRoles(proj2, {voiceovers:{a:'/tmp/a',b:'/tmp/b'}}), []);
});
