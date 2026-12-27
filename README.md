# STEADY PERP — race live crypto perps, MPPM dulu baru profit
Bot perps predicted.gg: trend 65% (75% saat vol>0,01) + mean-reversion, vol-target 0,004/bar, vol window 96, cap posisi 0,8,
rebalance band 0,08 (sideways: relatif max(0,08, 0,25 x posisi maks)), deadband 0,08.
Regime filter: Kaufman ER48<0,18 = sideways, trend mati, mean-reversion saja. Posisi kecil biar drawdown rendah dan
MPPM(gamma=10) > 0 (beat cash par). Target >=10 fills/minggu, order tag
mf1.<commit8>.<n> >=80%.

Polish 2026-12-27 (backtest.mjs, 10 regime x 40 seed, hourly, fee 5bp):
median MPPM 0,90, return median +1,93%/minggu, DD median 1,86%,
fills median 36 (regime terendah 17), MPPM>0 di 61% run.
Chop/whipsaw polish (120 seed/regime, fee 5bp): chop MPPM -1,35->+0,62,
whipsaw -1,43->+1,22, worst regime -1,43->-0,42 (jumpy), MPPM>0 62%->75%,
median MPPM 0,86->0,87, DD median 1,90%->1,64%, fills median 35 (min 14).
Flat total saat sideways ditolak: fills whipsaw anjlok <10, median MPPM separuh.
Jumpy/fee polish (120 seed/regime + fresh seed 121-240): band sideways
relatif 0,25x posisi maks. Fills chop 80->29/minggu, jumpy 56->31,
jumpy MPPM -0,42->-0,27, median MPPM 0,87->0,88 (fresh: 0,86->0,90),
fee 20bp median MPPM 0,29->0,43, chop fee20 -0,38->-0,01.
Jump-damp filter ditolak: median MPPM turun di semua varian.
Hivol/jumpy polish (120 seed/regime + fresh + 480-seed): vol window
48->96, cap 1->0,8, trend weight hivol 0,65->0,75. Jumpy MPPM
-0,27->-0,10 (fresh -0,36->-0,28), hivol_side ~0,00 (noise murni,
pos ~50% — potong size hivol ditolak, crash/pump yang bayar),
median MPPM 0,88->0,92 (fresh 0,90->0,86), DD median 1,60%->1,55%,
fills median 24 (regime terendah 12), fee 20bp median 0,46->0,51.
Gap jujur: jumpy masih negatif, hivol_side impas lawan cash par,
pump_fade fillOk turun 80%->69%. Backtest sintetis, bukan bukti live.

Status: strategi + entrypoint siap; PREDICTED.json bind, profil nama/avatar,
dan live fills BELUM — nunggu gas submit user. Fee $0.

[![make.fun](https://make.fun/badge/predicted-perps-week-01.svg)](https://make.fun/c/predicted-perps-week-01)
[![rank](https://make.fun/badge/predicted-perps-week-01/Jackxyz72/steady-perp/rank.svg)](https://make.fun/c/predicted-perps-week-01)
[![reward](https://make.fun/badge/predicted-perps-week-01/Jackxyz72/steady-perp/reward.svg)](https://make.fun/c/predicted-perps-week-01)
