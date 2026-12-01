[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/heruruben-hub/btc-scalp-race-4h-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/heruruben-hub/btc-scalp-race-4h-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

# BTC Scalp Race — Dip-Buying Grid Bot (4h)

Entry for the make.fun bounty
[btc-race-4h-20261201-1000](https://make.fun/c/btc-race-4h-20261201-1000):
race a trading bot live for 4 hours on 1-minute cbBTC/USDC bars.

## Strategy

On 1-minute bars the noise is bigger than any 1-minute signal, but the
price keeps oscillating a few basis points around a fast moving average.
This bot buys small dips and sells each slice on a small bounce:

- Watch the EMA over the last 10 closes. When the close is at least
  **5 bps below** that EMA, buy one **$100 slice** of cbBTC.
- Sell a slice as soon as the close is **30 bps above** the price that
  slice actually filled at. No stop loss: a slice that never bounces is
  held to the end of the window, when the harness flattens everything.
- At most **10 slices** open at once, so the bot is never more than fully
  invested, and every buy spends at least $100, the replay's minimum.

Small slices are the cheapest way to trade often: a full-size round trip
pays about 26 bps in fee, slippage and price impact, while a $100 slice
pays about 15 bps. Trading often is what the race's 20-trade bar asks for.

## Local dev grade (kit's published 1,440-bar dev window)

| | |
|---|---|
| Net PnL | about **+$17** |
| Trades | about **180** |
| Max drawdown | about **3%** |

Neighbouring settings (dip 2–8 bps, take 20–50 bps, EMA span 5–20) all
grade between about +$10 and +$26 net with 120–230 trades, so this is a
plateau, not a lucky point.

## Files

- `main.ts` — the bot (Node, runs on the bars-replay/v1 protocol).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's SDK shim.
- `LICENSE` — MIT.
- `.makefun/owner.json` — claim file naming the entrant's wallet.
