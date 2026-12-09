# BTC Ledger v2: buy-and-hold with a guard

[![Bounty](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/sintajojoo/btc-ledger-v2/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/sintajojoo/btc-ledger-v2/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Entry for the [make.fun bounty "BTC Ledger: Trade 3 Assets, Keep the Most BTC"](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4).

## What it is

A single `main.ts` (Node 22+, TypeScript, BigInt exact) that trades ETH, SOL and
RAY against BTC on 15-minute candles, one decision per line over stdin/stdout.
Buy-and-hold with a guard: buy 34/33/33% on step 0, hold, and exit only when
a 5% trailing stop per asset or a 3% global equity-drawdown guard trips.
No re-entry, no rotation, no hardcoded schedule. Fully deterministic — no
network, no randomness, no clock; every decision is a pure function of the
candles seen so far. See `STRATEGY.md` for the full reasoning, including an
honest statement of what this bot is not: it is a protected buy-and-hold,
not a challenger to the board's 1.4295 rotation edge.

## How it trades

- **Entry:** buy 34% ETH, 33% SOL, 33% RAY on the first line of each asset
  (step 0). No warmup, no trend filter.
- **Exit:** sell 100% when the close falls more than 5% below the position
  peak, or when the global guard trips.
- **Global guard:** an internal ledger mirror tracks equity; if equity drops
  more than 3% below its peak, sell everything. The guard then disarms and
  only re-arms once equity recovers to at least 99% of its peak — this fixes
  the permanent lockout in v1's guard.
- **Dust-aware:** a position worth under 0.1% of equity counts as not held,
  so sell-100% residue from double-flooring cannot corrupt position
  tracking.

## Local grade (dev window, 1–4 Dec 2026)

- **Score: 1.0552 BTC** (final 1.0817 BTC, worst drawdown 2.45%), 3 trades
  (ETH 1, SOL 1, RAY 1, all at step 0), 0 rejected out of 864 decisions,
  fee 0.0063 BTC.
- Reproduced byte-for-byte twice with `grade-local` (same score and action
  log); L1 regrade reproduced. Runtime under 1 s for the 864-line window.
- The score is identical to naive buy-and-hold (1.0552 BTC) on this window,
  as it should be: no exit triggered in dev. For comparison: v1 scored
  1.0641 BTC on the same window, pure hold 1.0000 BTC, 1-candle momentum
  baseline 0.6209 BTC.

Dev is a single regime; the final window (11–14 Dec 2026) is a new 72-hour
regime, so this dev score is not a promise about the final. v2 trades 0.9%
of dev score against v1 to remove v1's 48-hour blind spot and its guard
lockout; across four synthetic regimes it averages 1.0004 vs v1's 0.9844,
with a better worst case (0.9333 vs 0.9213).
