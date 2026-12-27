// Multi-regime backtest mirroring src/strategy.ts PARAMS (keep in sync).
// 10 regimes x 40 seeds, hourly bars, 48h warmup + 7d scored, fee 5bp default.
// Usage: node backtest.mjs [chop|final|base|grid|fills|chosen]
// Multi-regime harness for STEADY PERP. Hourly bars, 7 days scored after 48h warmup.
function mulberry(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function gauss(rnd){let u=0,v=0;while(!u)u=rnd();while(!v)v=rnd();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)}
const REGIMES={
 uptrend:{drift:0.0012,vol:0.006}, downtrend:{drift:-0.0012,vol:0.007},
 chop:{drift:0,vol:0.005,mr:0.08}, whipsaw:{drift:0,vol:0.009,mr:0.15,flip:24},
 lowvol_grind:{drift:0.0004,vol:0.0025}, hivol_side:{drift:0,vol:0.014},
 crash:{drift:-0.004,vol:0.016,until:72,then:{drift:0.0008,vol:0.008}},
 vrecovery:{drift:-0.003,vol:0.012,until:60,then:{drift:0.003,vol:0.01}},
 pump_fade:{drift:0.004,vol:0.012,until:60,then:{drift:-0.0025,vol:0.01}},
 jumpy:{drift:0.0002,vol:0.004,jump:0.03,jumpP:0.02},
};
function gen(name,seed){
 const R=REGIMES[name],rnd=mulberry(seed*7919+name.length*131);
 let logp=Math.log(100),anchor=logp;const bars=[];
 for(let i=0;i<48+168;i++){
  const ph=(R.until&&i>=48+R.until)?R.then:R;
  let drift=ph.drift,vol=ph.vol;
  if(R.flip)drift=(Math.floor(i/R.flip)%2? -1:1)*0.0016;
  let r=drift+vol*gauss(rnd);
  if(R.mr)r+= -R.mr*(logp-anchor);
  if(R.jump&&rnd()<R.jumpP)r+=(rnd()<0.5?-1:1)*R.jump*(0.5+rnd());
  logp+=r;bars.push(Math.exp(logp));
 }
 return bars;
}
function signals(c,p){
 const n=c.length,sma=k=>c.slice(-k).reduce((a,b)=>a+b,0)/Math.min(k,n);
 const rets=[];for(let i=Math.max(1,n-(p.volWin||48));i<n;i++)rets.push(Math.log(c[i]/c[i-1]));
 const vol=Math.sqrt(rets.reduce((a,r)=>a+r*r,0)/rets.length)||0.01;
 const trend=Math.tanh((sma(12)/sma(48)-1)/Math.max(vol,1e-4)*p.trendK);
 const z=(c[n-1]-sma(24))/(sma(24)*vol*Math.sqrt(24)+1e-9);
 const mr=-Math.tanh(z*p.mrK);
 // Kaufman ER48 sideways filter (mirror strategy.ts): ER<erTh -> MR only.
 let er=1;
 if(p.erWin){const w=Math.min(p.erWin,n-1);let path=0;
  for(let i=n-w;i<n;i++)path+=Math.abs(Math.log(c[i]/c[i-1]));
  er=path>0?Math.abs(Math.log(c[n-1]/c[n-1-w]))/path:0;}
 const sideways=!!(p.erWin&&er<p.erTh);
 const wT=p.wTrendHivol!=null&&vol>(p.hivolTh||0.01)?p.wTrendHivol:p.wTrend;
 const raw=sideways?mr:wT*trend+(1-wT)*mr;
 let target=Math.max(-1,Math.min(1,raw))*Math.min(p.cap,p.volTarget/vol);
 if(sideways&&p.sideScale)target*=p.sideScale;
 const dead=sideways&&p.deadSide!=null?p.deadSide:p.dead;
 if(Math.abs(raw)<dead)target=0;
 // Jump filter: a recent outsized bar (|ret|>jumpTh in last jumpWin bars)
 // means jump risk is live; damp target instead of chasing/fading at full size.
 if(p.jumpTh){let mx=0;for(let i=Math.max(1,n-(p.jumpWin||12));i<n;i++)mx=Math.max(mx,Math.abs(Math.log(c[i]/c[i-1])));
  if(mx>p.jumpTh)target*=(p.jumpDamp??0.5);}
 return {target,sideways,vol};
}
function run(bars,p,feeBp=5){
 let eq=1,peak=1,dd=0,fills=0,prev=0,turn=0;const rs=[];
 for(let i=48;i<bars.length-1;i++){
  const sig=signals(bars.slice(0,i+1),p); let pos=sig.target;
  let band=sig.sideways&&p.rebalSide!=null?p.rebalSide:p.rebal;
  if(sig.sideways&&p.rebalSideRel)band=Math.max(p.rebal,p.rebalSideRel*Math.min(p.cap,p.volTarget/sig.vol));
  if(Math.abs(pos-prev)<band)pos=prev; // rebalance band: cuts fee churn
  const r=Math.log(bars[i+1]/bars[i]);
  const cost=Math.abs(pos-prev)*feeBp/1e4;
  const pr=pos*r-cost; rs.push(pr); eq*=Math.exp(pr);
  if(Math.abs(pos-prev)>0.02)fills++;
  turn+=Math.abs(pos-prev); prev=pos; peak=Math.max(peak,eq); dd=Math.max(dd,1-eq/peak);
 }
 // MPPM gamma=10, hourly bars annualized (8760)
 const g=10,m=rs.reduce((a,r)=>a+Math.exp((1-g)*r),0)/rs.length;
 // MPPM_ann = ln(mean exp((1-g)r)) / ((1-g)*dt_years), dt=1/8760 (hourly)
 const M=Math.log(m)/((1-g)/8760);
 return {ret:(eq-1)*100,dd:dd*100,fills,turn,mppm:M};
}
const SEEDS=40;
function evaluate(p,feeBp=5,seeds=null){
 const per={};let all=[];
 for(const name of Object.keys(REGIMES)){
  const res=[];for(const s of (seeds||Array.from({length:SEEDS},(_,i)=>i+1)))res.push(run(gen(name,s),p,feeBp));
  const med=a=>a.slice().sort((x,y)=>x-y)[a.length>>1];
  per[name]={ret:med(res.map(r=>r.ret)),dd:med(res.map(r=>r.dd)),fills:med(res.map(r=>r.fills)),mppm:med(res.map(r=>r.mppm)),
    worstMppm:Math.min(...res.map(r=>r.mppm)),posRate:res.filter(r=>r.mppm>0).length/res.length,
    fillOk:res.filter(r=>r.fills>=10).length/res.length};
  all.push(...res);
 }
 const med=a=>a.slice().sort((x,y)=>x-y)[a.length>>1];
 return {per,medMppm:med(all.map(r=>r.mppm)),medRet:med(all.map(r=>r.ret)),medDD:med(all.map(r=>r.dd)),
  medFills:med(all.map(r=>r.fills)),posRate:all.filter(r=>r.mppm>0).length/all.length,
  worstRegimeMppm:Math.min(...Object.values(per).map(x=>x.mppm)),
  minRegimePos:Math.min(...Object.values(per).map(x=>x.posRate))};
}
const base={wTrend:0.65,trendK:0.5,mrK:0.7,volTarget:0.008,cap:1,dead:0,rebal:0}; // pre-polish params
if(process.argv[2]==='hivol'){
 const prev={...base,volTarget:0.004,rebal:0.08,dead:0.08,erWin:48,erTh:0.18,rebalSideRel:0.25}; // d377875
 const cand={...prev,volWin:96,cap:0.8,wTrendHivol:0.75,hivolTh:0.01};
 const sets=[['120',Array.from({length:120},(_,i)=>i+1)],['fresh121-240',Array.from({length:120},(_,i)=>i+121)],['s241-480',Array.from({length:240},(_,i)=>i+241)]];
 for(const[sn,seeds]of sets)for(const fee of[5,20])for(const[nm,p]of[['prev-d377875',prev],['hivol-polish',cand]]){
  const e=evaluate(p,fee,seeds);
  console.log(sn,'fee'+fee,nm,JSON.stringify({medMppm:+e.medMppm.toFixed(3),worst:+e.worstRegimeMppm.toFixed(3),hivol:+e.per.hivol_side.mppm.toFixed(3),hivolPos:+e.per.hivol_side.posRate.toFixed(2),jumpy:+e.per.jumpy.mppm.toFixed(3),jumpyPos:+e.per.jumpy.posRate.toFixed(2),medRet:+e.medRet.toFixed(2),medDD:+e.medDD.toFixed(2),medFills:e.medFills,minFills:Math.min(...Object.values(e.per).map(x=>x.fills)),pos:+e.posRate.toFixed(3)}));
 }
 const e=evaluate(cand,5,sets[0][1]);
 for(const[k,v]of Object.entries(e.per))console.log('hivol-polish-120',k,JSON.stringify({ret:+v.ret.toFixed(2),dd:+v.dd.toFixed(2),fills:v.fills,mppm:+v.mppm.toFixed(3),pos:+v.posRate.toFixed(2),fillOk:+v.fillOk.toFixed(2)}));
} else if(process.argv[2]==='jumpy'){
 const cur={...base,volTarget:0.004,rebal:0.08,dead:0.08,erWin:48,erTh:0.18}; // 3dd80d8
 const train=Array.from({length:40},(_,i)=>i+1),oos=Array.from({length:80},(_,i)=>i+41),all=Array.from({length:120},(_,i)=>i+1);
 const summ=(nm,p,seeds,fee=5)=>{const e=evaluate(p,fee,seeds);
  console.log(nm,'fee'+fee,JSON.stringify({medMppm:+e.medMppm.toFixed(3),worst:+e.worstRegimeMppm.toFixed(3),
   jumpy:+e.per.jumpy.mppm.toFixed(3),jumpyPos:+e.per.jumpy.posRate.toFixed(2),jumpyFills:e.per.jumpy.fills,
   chop:+e.per.chop.mppm.toFixed(3),chopFills:e.per.chop.fills,whip:+e.per.whipsaw.mppm.toFixed(3),
   medRet:+e.medRet.toFixed(2),medDD:+e.medDD.toFixed(2),medFills:e.medFills,
   minFills:Math.min(...Object.values(e.per).map(x=>x.fills)),pos:+e.posRate.toFixed(3)}));return e;};
 summ('cur3dd80d8-train40',cur,train);summ('cur3dd80d8-oos80',cur,oos);
 console.log('--- sideways fills cut: rebalSide/deadSide/sideScale (train40) ---');
 for(const rebalSide of [0.1,0.12,0.14,0.16,0.2])summ('rebalSide'+rebalSide,{...cur,rebalSide},train);
 for(const deadSide of [0.12,0.16,0.2,0.25])summ('deadSide'+deadSide,{...cur,deadSide},train);
 for(const sideScale of [0.8,0.65,0.5])summ('sideScale'+sideScale,{...cur,sideScale},train);
 for(const rebalSide of [0.12,0.14])for(const deadSide of [0.12,0.16])
  summ('rs'+rebalSide+'-ds'+deadSide,{...cur,rebalSide,deadSide},train);
 console.log('--- jump filter (train40) ---');
 for(const jumpWin of [6,12,24])for(const jumpTh of [0.015,0.02,0.025,0.03])for(const jumpDamp of [0,0.3,0.5])
  summ('jump w'+jumpWin+' th'+jumpTh+' d'+jumpDamp,{...cur,jumpWin,jumpTh,jumpDamp},train);
 console.log('--- global rebal / volTarget (train40) ---');
 for(const rebal of [0.1,0.12])summ('rebal'+rebal,{...cur,rebal},train);
 for(const volTarget of [0.003,0.0035])summ('vt'+volTarget,{...cur,volTarget},train);
} else if(process.argv[2]==='jumpy2'){
 // combos passed as JSON in argv[3]: [{nm,p:{...overrides}}]
 const cur={...base,volTarget:0.004,rebal:0.08,dead:0.08,erWin:48,erTh:0.18};
 const off=+(process.argv[4]||0);const train=Array.from({length:40},(_,i)=>i+1+off),oos=Array.from({length:80},(_,i)=>i+41+off),all=Array.from({length:120},(_,i)=>i+1+off);
 const summ=(nm,p,seeds,fee=5)=>{const e=evaluate(p,fee,seeds);
  console.log(nm,'fee'+fee,JSON.stringify({medMppm:+e.medMppm.toFixed(3),worst:+e.worstRegimeMppm.toFixed(3),
   jumpy:+e.per.jumpy.mppm.toFixed(3),jumpyPos:+e.per.jumpy.posRate.toFixed(2),jumpyFills:e.per.jumpy.fills,
   chop:+e.per.chop.mppm.toFixed(3),chopFills:e.per.chop.fills,whip:+e.per.whipsaw.mppm.toFixed(3),whipFills:e.per.whipsaw.fills,
   hivol:+e.per.hivol_side.mppm.toFixed(3),medRet:+e.medRet.toFixed(2),medDD:+e.medDD.toFixed(2),medFills:e.medFills,
   minFills:Math.min(...Object.values(e.per).map(x=>x.fills)),pos:+e.posRate.toFixed(3)}));return e;};
 for(const c of JSON.parse(process.argv[3])){
  const p={...cur,...c.p};
  summ(c.nm+'-train40',p,train);summ(c.nm+'-oos80',p,oos);summ(c.nm+'-all120',p,all);
  for(const fee of [10,20])summ(c.nm+'-oos80',p,oos,fee);
  const e=evaluate(p,5,all);
  for(const[k,v]of Object.entries(e.per))console.log(c.nm+'-120',k,JSON.stringify({ret:+v.ret.toFixed(2),dd:+v.dd.toFixed(2),fills:v.fills,mppm:+v.mppm.toFixed(3),pos:+v.posRate.toFixed(2),fillOk:+v.fillOk.toFixed(2)}));
 }
} else if(process.argv[2]==='chop'){
 const prev={...base,wTrend:0.65,volTarget:0.004,rebal:0.05,dead:0.08}; // 7479669
 const cand={...prev,rebal:0.08,erWin:48,erTh:0.18};
 const sets=[['train40',Array.from({length:40},(_,i)=>i+1)],['oos80',Array.from({length:80},(_,i)=>i+41)],['all120',Array.from({length:120},(_,i)=>i+1)]];
 for(const[sn,seeds]of sets)for(const[nm,p]of[['prev7479669',prev],['chopER',cand]]){
  const e=evaluate(p,5,seeds);
  console.log(sn,nm,JSON.stringify({medMppm:+e.medMppm.toFixed(3),worst:+e.worstRegimeMppm.toFixed(3),chop:+e.per.chop.mppm.toFixed(3),whip:+e.per.whipsaw.mppm.toFixed(3),medRet:+e.medRet.toFixed(2),medDD:+e.medDD.toFixed(2),medFills:e.medFills,minFills:Math.min(...Object.values(e.per).map(x=>x.fills)),pos:+e.posRate.toFixed(3)}));
 }
 for(const fee of [5,10,20])for(const[nm,p]of[['prev7479669',prev],['chopER',cand]]){
  const e=evaluate(p,fee,sets[1][1]);
  console.log('fee',fee,nm,JSON.stringify({medMppm:+e.medMppm.toFixed(3),worst:+e.worstRegimeMppm.toFixed(3),chop:+e.per.chop.mppm.toFixed(3),whip:+e.per.whipsaw.mppm.toFixed(3),pos:+e.posRate.toFixed(3)}));
 }
 const e=evaluate(cand,5,sets[2][1]);
 for(const[k,v]of Object.entries(e.per))console.log('chopER-120',k,JSON.stringify({ret:+v.ret.toFixed(2),dd:+v.dd.toFixed(2),fills:v.fills,mppm:+v.mppm.toFixed(3),pos:+v.posRate.toFixed(2),fillOk:+v.fillOk.toFixed(2)}));
} else if(process.argv[2]==='final'){
 const cand={...base,wTrend:0.65,volTarget:0.004,rebal:0.05};
 for(const [nm,p] of [['final',cand],['final+dead08',{...cand,dead:0.08}],['w55',{...cand,wTrend:0.55}],['vt003',{...cand,volTarget:0.003}],['vt005',{...cand,volTarget:0.005}]]){
  const e=evaluate(p);
  console.log(nm,JSON.stringify({medMppm:+e.medMppm.toFixed(3),worst:+e.worstRegimeMppm.toFixed(3),medRet:+e.medRet.toFixed(2),medDD:+e.medDD.toFixed(2),medFills:e.medFills,minFills:Math.min(...Object.values(e.per).map(x=>x.fills)),pos:+e.posRate.toFixed(2)}));
 }
 const e=evaluate(cand);
 for(const[k,v]of Object.entries(e.per))console.log('final',k,JSON.stringify({ret:+v.ret.toFixed(2),dd:+v.dd.toFixed(2),fills:v.fills,mppm:+v.mppm.toFixed(3),pos:+v.posRate.toFixed(2),fillOk:+v.fillOk.toFixed(2)}));
} else if(process.argv[2]==='fills'){
 for(const rebal of [0.03,0.05,0.07,0.1]){
  const p={...base,wTrend:0.65,volTarget:0.004,rebal};
  const e=evaluate(p);
  const minF=Math.min(...Object.values(e.per).map(x=>x.fills));
  console.log('rebal',rebal,JSON.stringify({medMppm:+e.medMppm.toFixed(3),worst:+e.worstRegimeMppm.toFixed(3),medDD:+e.medDD.toFixed(2),medFills:e.medFills,minRegimeFills:minF,pos:+e.posRate.toFixed(2)}),
   Object.entries(e.per).map(([k,v])=>k+':'+v.fills).join(' '));
 }
} else if(process.argv[2]==='chosen'){
 const chosen={...base,wTrend:0.65,volTarget:0.004,rebal:0.1};
 const alt={...base,wTrend:0.5,volTarget:0.004,rebal:0.1};
 for(const fee of [2,5,10,20]){
  for(const [nm,p] of [['base',base],['chosen65',chosen],['alt50',alt]]){
   const e=evaluate(p,fee);
   console.log('fee',fee,nm,JSON.stringify({medMppm:+e.medMppm.toFixed(3),worst:+e.worstRegimeMppm.toFixed(3),medRet:+e.medRet.toFixed(2),medDD:+e.medDD.toFixed(2),fills:e.medFills,pos:+e.posRate.toFixed(2)}));
  }
 }
 const e=evaluate(chosen);
 for(const[k,v]of Object.entries(e.per))console.log('chosen',k,JSON.stringify({ret:+v.ret.toFixed(2),dd:+v.dd.toFixed(2),fills:v.fills,mppm:+v.mppm.toFixed(3),pos:+v.posRate.toFixed(2),fillOk:+v.fillOk.toFixed(2)}));
} else if(process.argv[2]==='base'){
 const e=evaluate(base);
 console.log('BASE',JSON.stringify({medMppm:+e.medMppm.toFixed(3),medRet:+e.medRet.toFixed(2),medDD:+e.medDD.toFixed(2),medFills:e.medFills,posRate:+e.posRate.toFixed(2),worstRegimeMppm:+e.worstRegimeMppm.toFixed(3)}));
 for(const[k,v]of Object.entries(e.per))console.log(k,JSON.stringify({ret:+v.ret.toFixed(2),dd:+v.dd.toFixed(2),fills:v.fills,mppm:+v.mppm.toFixed(3),pos:+v.posRate.toFixed(2),fillOk:+v.fillOk.toFixed(2)}));
} else {
 // grid
 let best=[];
 for(const wTrend of [0.5,0.65,0.8,1.0])
 for(const volTarget of [0.004,0.006,0.008,0.012])
 for(const cap of [0.5,0.75,1.0])
 for(const rebal of [0,0.05,0.1])
 for(const dead of [0,0.08]){
  const p={...base,wTrend,volTarget,cap,rebal,dead};
  const e=evaluate(p);
  if(e.medFills<10)continue;
  // score: median MPPM + worst-regime MPPM, penalize DD
  const score=e.medMppm+0.5*e.worstRegimeMppm-0.05*e.medDD;
  best.push({p,score,medMppm:e.medMppm,worst:e.worstRegimeMppm,medRet:e.medRet,medDD:e.medDD,fills:e.medFills,pos:e.posRate});
 }
 best.sort((a,b)=>b.score-a.score);
 for(const b of best.slice(0,12))console.log(JSON.stringify({p:b.p,score:+b.score.toFixed(3),medMppm:+b.medMppm.toFixed(3),worstRegime:+b.worst.toFixed(3),medRet:+b.medRet.toFixed(2),medDD:+b.medDD.toFixed(2),fills:b.fills,posRate:+b.pos.toFixed(2)}));
 console.log('--- base for comparison ---');
 const e=evaluate(base);console.log(JSON.stringify({medMppm:+e.medMppm.toFixed(3),worstRegime:+e.worstRegimeMppm.toFixed(3),medRet:+e.medRet.toFixed(2),medDD:+e.medDD.toFixed(2),fills:e.medFills,posRate:+e.posRate.toFixed(2)}));
}
