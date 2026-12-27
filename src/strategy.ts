// Steady MPPM(gamma=10) bot: small vol-targeted trend+mean-reversion blend.
// Goal: beat cash par (MPPM>0), >=10 fills/week, low drawdown. No secrets in repo.
// Polished 2026-12-27: 10 regimes x 40 seeds (backtest.mjs). Vol target halved
// 0.008->0.004, rebalance band 0.05, deadband 0.08: median DD 3.26%->1.86%,
// worst-regime MPPM -3.02->-1.40, fills 104->36/week (min regime 17, syarat >=10).
// Chop/whipsaw polish 2026-12-27: Kaufman efficiency ratio ER48<0.18 = sideways,
// trend component OFF, mean-reversion only; rebalance band 0.05->0.08.
// Pure-flat sideways was tested and rejected (fills collapsed below 10 in
// whipsaw, median MPPM halved). 120 seeds/regime: chop MPPM -1.35->+0.62,
// whipsaw -1.43->+1.22, worst regime -1.43->-0.42, MPPM>0 62%->75%,
// median MPPM 0.86->0.87, median DD 1.90%->1.64%, fills median 35 (min 14).
// Jumpy/fee polish 2026-12-27: sideways rebalance band is now relative,
// max(0.08, 0.25 x max-position) — chop (big positions, low vol) gets a wide
// band, hivol/whipsaw keep the tight one. 120 seeds/regime, fee 5bp:
// chop fills 80->29/wk, jumpy fills 56->31, jumpy MPPM -0.42->-0.27,
// median MPPM 0.87->0.88, MPPM>0 75%->75%, min-regime fills 14->13.
// Fee 20bp (OOS): median MPPM 0.29->0.43, chop -0.38->-0.01.
// Fresh seeds 121-240 confirm: median 0.86->0.90, worst -0.47->-0.36,
// chop fills 79->29, fee20 median 0.29->0.43.
// Rejected: jump-damp filter (median MPPM fell in every variant),
// fixed sideways band 0.14 (min-regime fills 11, pump_fade fillOk 82%->66%).
// Hivol/jumpy polish 2026-12-27: vol window 48->96 (jump-inflated vol no
// longer whipsaws position size), cap 1->0.8, trend weight 0.65->0.75 when
// vol>0.01 (fading strong hivol moves with MR is the bleed; sideways ER
// filter still protects hivol_side). 120 seeds/regime fee 5bp: jumpy MPPM
// -0.27->-0.10 (fresh -0.36->-0.28; 480-seed halves -0.33->-0.25,
// -0.30->-0.23), hivol_side ~0.00 both sets (pure noise, pos ~50%),
// median MPPM 0.88->0.92 (fresh 0.90->0.86), median DD 1.60%->1.55%,
// fills median 25->24 (min regime 12). Fee 20bp median 0.46->0.51.
// Rejected: hivol size cuts volPow/hivolScale (hivol median unmoved,
// crash/pump paid for it), robustVol (jumpy fresh -0.79, fee-fragile),
// tail damp, smooth, erTh 0.22+ (hivol_side turns negative).
export interface Bar { t:number; close:number }
export const PARAMS={wTrend:0.65,wTrendHivol:0.75,hivolTh:0.01,trendK:0.5,mrK:0.7,volTarget:0.004,volWin:96,cap:0.8,dead:0.08,rebal:0.08,rebalSideRel:0.25,erWin:48,erTh:0.18};
export function signals(bars:Bar[],p=PARAMS){
  const c=bars.map(b=>b.close), n=c.length;
  const sma=(k:number)=>c.slice(-k).reduce((a,b)=>a+b,0)/Math.min(k,n);
  const rets=c.slice(1).map((v,i)=>Math.log(v/c[i]));
  const vol=Math.sqrt(rets.slice(-p.volWin).reduce((a,r)=>a+r*r,0)/Math.max(1,Math.min(p.volWin,rets.length)))||0.01;
  const trend=Math.tanh((sma(12)/sma(48)-1)/Math.max(vol,1e-4)*p.trendK);
  const z=(c[n-1]-sma(24))/(sma(24)*vol*Math.sqrt(24)+1e-9);
  const mr=-Math.tanh(z*p.mrK);
  // Kaufman efficiency ratio: |net move| / path length over erWin bars.
  // Low ER = sideways chop/whipsaw: trend signal is noise there, kill it.
  const w=Math.min(p.erWin,n-1); let path=0;
  for(let i=n-w;i<n;i++)path+=Math.abs(Math.log(c[i]/c[i-1]));
  const er=path>0?Math.abs(Math.log(c[n-1]/c[n-1-w]))/path:0;
  const sideways=er<p.erTh;
  const wT=vol>p.hivolTh?p.wTrendHivol:p.wTrend; // hivol: trust trend more, fade less
  const raw=sideways?mr:wT*trend+(1-wT)*mr;
  let target=Math.max(-1,Math.min(1,raw))*Math.min(p.cap,p.volTarget/vol);
  if(Math.abs(raw)<p.dead)target=0; // deadband: no position on noise
  return {trend,mr,vol,er,sideways,target};
}
// Rebalance band: hold current position unless target moves past the band
// (fee churn cut). Sideways band scales with max position size so low-vol
// chop churns far less while hivol regimes keep the tight 0.08 band.
export function rebalance(current:number,target:number,p=PARAMS,ctx?:{sideways:boolean,vol:number}){
  let band=p.rebal;
  if(ctx?.sideways)band=Math.max(p.rebal,p.rebalSideRel*Math.min(p.cap,p.volTarget/ctx.vol));
  return Math.abs(target-current)<band?current:target;
}
export function orderTag(commit8:string,n:number){return `mf1.${commit8}.${n}`;}
