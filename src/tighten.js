// AI Tighten (v0.18): local silence + filler cut from Whisper segment
// timestamps. Pure math, no model/network. Preview first, apply is undoable.
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GlideTighten=factory();})(typeof self!=='undefined'?self:this,function(){
'use strict';
var FILLERS={um:1,umm:1,uh:1,uhh:1,er:1,erm:1,hmm:1,hm:1,ah:1,eh:1};
function isFiller(text){var w=String(text||'').toLowerCase().replace(/[^a-z\s]/g,' ').split(/\s+/).filter(Boolean);return w.length>0&&w.length<=3&&w.every(function(x){return FILLERS[x];});}
function analyze(segments,duration,opts){
 opts=opts||{};var minGap=opts.minGapMs||700,pad=opts.padMs==null?250:opts.padMs;
 var segs=(segments||[]).filter(function(s){return s&&isFinite(s.start)&&isFinite(s.end)&&s.end>s.start;})
  .map(function(s){return{start:Math.max(0,s.start),end:Math.min(duration,s.end),text:s.text||'',filler:isFiller(s.text)};})
  .sort(function(a,b){return a.start-b.start;});
 var speech=segs.filter(function(s){return !s.filler;});
 if(!speech.length)return{cuts:[],keep:[{start:0,end:duration}],savedMs:0,fillerCount:0};
 var keep=[],cuts=[];
 speech.forEach(function(s){
   var a=Math.max(0,s.start-pad),b=Math.min(duration,s.end+pad);
   if(keep.length&&a<=keep[keep.length-1].end)keep[keep.length-1].end=Math.max(keep[keep.length-1].end,b);
   else keep.push({start:a,end:b});
 });
 // Only cut gaps >= minGap; merge keep ranges across shorter gaps.
 var merged=[keep[0]];
 for(var i=1;i<keep.length;i++){var prev=merged[merged.length-1],cur=keep[i];
   if(cur.start-prev.end<minGap)prev.end=cur.end;else merged.push(cur);}
 keep=merged;
 var cursor=0;
 keep.forEach(function(k){if(k.start>cursor)cuts.push({start:cursor,end:k.start,reason:cursor===0?'Leading silence':'Silence'});cursor=k.end;});
 if(cursor<duration)cuts.push({start:cursor,end:duration,reason:'Trailing silence'});
 var fillerCount=segs.filter(function(s){return s.filler;}).length;
 // Label cuts containing filler segments.
 cuts.forEach(function(c){if(segs.some(function(s){return s.filler&&s.start>=c.start&&s.end<=c.end;}))c.reason='Filler / silence';});
 var saved=cuts.reduce(function(a,c){return a+(c.end-c.start);},0);
 return{cuts:cuts,keep:keep,savedMs:saved,fillerCount:fillerCount};
}
function applyToClipSegments(keep,existing){
 var base=(existing&&existing[0])||{};
 return keep.map(function(k,i){return{id:'clip-tighten-'+(i+1)+'-'+Date.now().toString(36),sourceStart:Math.round(k.start),sourceEnd:Math.round(k.end),speed:base.speed||1,trackId:base.trackId||'track-video'};});
}
return{analyze:analyze,isFiller:isFiller,applyToClipSegments:applyToClipSegments};
});
