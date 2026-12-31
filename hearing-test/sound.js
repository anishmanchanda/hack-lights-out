// Shared by the page and the machine check. Throwaway.
const DIRS=[-80,-40,0,40,80];
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function stepsBuffer(ctx,r){ // four footsteps: a heel thud and a scrape, no two alike
  const sr=ctx.sampleRate,b=ctx.createBuffer(1,sr*1.5,sr),d=b.getChannelData(0);
  for(let k=0;k<4;k++){const at=Math.floor((.05+.34*k)*sr),f=70+r()*50,sc=.35+r()*.4;let lp=0;
    for(let i=0;i<.16*sr&&at+i<d.length;i++){const t=i/sr,w=r()*2-1;lp+=.45*(w-lp);
      d[at+i]+=Math.sin(2*Math.PI*f*t)*Math.exp(-t*45)*.6+lp*Math.exp(-t*(30+r()*2))*sc+(t<.006?w*.5:0)}}
  return b}
function play(ctx,deg,r,gain,when){const s=ctx.createBufferSource();s.buffer=stepsBuffer(ctx,r);
  const p=new PannerNode(ctx,{panningModel:'HRTF',distanceModel:'linear',rolloffFactor:0,positionX:Math.sin(deg*Math.PI/180),positionY:0,positionZ:-Math.cos(deg*Math.PI/180)});
  const g=ctx.createGain();g.gain.value=gain;s.connect(g).connect(p).connect(ctx.destination);s.start(when);return s}
function crowd(ctx,r,secs,rms){ // crowd-like: many slowly swelling voices' worth of filtered noise, different in each ear
  const sr=ctx.sampleRate,b=ctx.createBuffer(2,sr*secs,sr);
  for(let c=0;c<2;c++){const d=b.getChannelData(c);let a=0,z=0,e=0;const ph=r()*6;
    for(let i=0;i<d.length;i++){const w=r()*2-1;a+=.25*(w-a);z+=.02*(a-z);const v=(a-z)*(1+.4*Math.sin(ph+i/sr*9)+.3*Math.sin(i/sr*3.1+c));d[i]=v;e+=v*v}
    const k=rms/Math.sqrt(e/d.length);for(let i=0;i<d.length;i++)d[i]*=k}
  return b}
const STEP_RMS=.075;
