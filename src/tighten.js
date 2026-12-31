// AI Tighten (v0.18.1): conservative local silence cut from Whisper segment
// timestamps. Defaults: only gaps >1.5s, 500ms padding kept around speech,
// filler words kept unless explicitly enabled. Pure math, preview first.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GlideTighten=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
var FILLERS={um:1,umm:1,uh:1,uhh:1,er:1,erm:1,hmm:1,hm:1,ah:1,eh:1};
var DEFAULTS={minGapMs:1500,padMs:500,cutFillers:false,strength:50};
function isFiller(text){var w=String(text||'').toLowerCase().replace(/[^a-z\s]/g,' ').split(/\s+/).filter(Boolean);return w.length>0&&w.length<=3&&w.every(function(x){return FILLERS[x];});}
// Strength 0 (gentle) -> 50 (default) -> 100 (aggressive).
function strengthParams(strength){
 var s=Math.max(0,Math.min(100,isFinite(strength)?strength:DEFAULTS.strength));
 if(s<=50)return{minGapMs:Math.round(2500-(s/50)*1000),padMs:Math.round(700-(s/50)*200)};
 return{minGapMs:Math.round(1500-((s-50)/50)*800),padMs:Math.round(500-((s-50)/50)*250)};
}
function analyze(segments,duration,opts){
 opts=opts||{};
 var fromStrength=strengthParams(opts.strength);
 var minGap=opts.minGapMs==null?fromStrength.minGapMs:opts.minGapMs;
 var pad=opts.padMs==null?fromStrength.padMs:opts.padMs;
 var cutFillers=opts.cutFillers===true;
 var segs=(segments||[]).filter(function(s){return s&&isFinite(s.start)&&isFinite(s.end)&&s.end>s.start;})
  .map(function(s){return{start:Math.max(0,s.start),end:Math.min(duration,s.end),text:s.text||'',filler:isFiller(s.text)};})
  .sort(function(a,b){return a.start-b.start;});
 var speech=cutFillers?segs.filter(function(s){return !s.filler;}):segs;
 if(!speech.length)return{cuts:[],keep:[{start:0,end:duration}],savedMs:0,fillerCount:0,minGapMs:minGap,padMs:pad,cutFillers:cutFillers};
 var keep=[];
 speech.forEach(function(s){
   var a=Math.max(0,s.start-pad),b=Math.min(duration,s.end+pad);
   if(keep.length&&a<=keep[keep.length-1].end)keep[keep.length-1].end=Math.max(keep[keep.length-1].end,b);
   else keep.push({start:a,end:b});
 });
 // Only cut gaps > minGap; merge keep ranges across shorter gaps.
 var merged=[keep[0]];
 for(var i=1;i<keep.length;i++){var prev=merged[merged.length-1],cur=keep[i];
   if(cur.start-prev.end<=minGap)prev.end=cur.end;else merged.push(cur);}
 keep=merged;
 // Leading/trailing: only trim when longer than minGap, else keep whole edge.
 if(keep[0].start<=minGap)keep[0].start=0;
 if(duration-keep[keep.length-1].end<=minGap)keep[keep.length-1].end=duration;
 var cuts=[],cursor=0;
 keep.forEach(function(k){if(k.start>cursor)cuts.push({start:cursor,end:k.start,reason:cursor===0?'Leading silence':'Silence'});cursor=k.end;});
 if(cursor<duration)cuts.push({start:cursor,end:duration,reason:'Trailing silence'});
 var fillerCount=cutFillers?segs.filter(function(s){return s.filler;}).length:0;
 if(cutFillers)cuts.forEach(function(c){if(segs.some(function(s){return s.filler&&s.start>=c.start&&s.end<=c.end;}))c.reason='Filler / silence';});
 var saved=cuts.reduce(function(a,c){return a+(c.end-c.start);},0);
 return{cuts:cuts,keep:keep,savedMs:saved,fillerCount:fillerCount,minGapMs:minGap,padMs:pad,cutFillers:cutFillers};
}
function applyToClipSegments(keep,existing){
 var base=(existing&&existing[0])||{};
 return keep.map(function(k,i){return{id:'clip-tighten-'+(i+1)+'-'+Date.now().toString(36),sourceStart:Math.round(k.start),sourceEnd:Math.round(k.end),speed:base.speed||1,trackId:base.trackId||'track-video'};});
}
return{analyze:analyze,isFiller:isFiller,applyToClipSegments:applyToClipSegments,strengthParams:strengthParams,DEFAULTS:DEFAULTS};
});
