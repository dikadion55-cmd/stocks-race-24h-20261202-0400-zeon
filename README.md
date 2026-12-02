# stocks-race-24h-20261202-0400-zeon

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/dikadion55-cmd/stocks-race-24h-20261202-0400-zeon/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/dikadion55-cmd/stocks-race-24h-20261202-0400-zeon/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

EMA(8)/EMA(21) cross-up momentum bot trading the four tokenized US stocks (NVDAX, QQQX, SPYX, TSLAX) against USDC on 1-minute on-chain bars, long only, $1,000 paper start.

## Strategy

- **Entry:** EMA(8) crosses above EMA(21) and the fast−slow gap is at least 0.25 bp of the close, on a symbol not already held. Entries only 09:00–17:00 UTC.
- **Sizing:** 25% of equity per symbol, capped by the 50% max-weight cap and available cash; one position per symbol.
- **Exit:** take profit at +1.5% over cost, stop loss at −1.25% under cost, or a 180-bar (3-hour) maximum hold from the fill bar, whichever comes first; sells the whole position, re-sent while the exit still holds. Tweak #2 tightened all three exits (was TP +3% / SL −1.5%, no max hold) because the dev window showed holding time, not signal frequency, capped turnover at 7 trades.
- **Slippage cap:** `max_slippage_bps` 500 on every order.
- **Determinism:** float64 EMAs on IEEE 754 arithmetic only; no wall clock, no environment reads, no randomness — the same bars give the same orders every run.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout via the vendored SDK shim (`vendor/makefun-bars.ts`, a byte-identical copy of the kit's `sdk/makefun-bars.ts`).

## Dev results (grade-local, dev window)

| Metric | Value |
| --- | --- |
| Net PnL | +7.386138 USDC |
| Trades | 22 |
| Max drawdown | 0.97% |

Guardrails **met** on the dev window (tweak #2, TP +1.5% / SL −1.25% / 180-bar max hold): 22 trades ≥ 20 required, drawdown 0.97% ≤ 25%, PnL positive. Tweak #1 (TP +3% / SL −1.5%) scored +4.800093 USDC but only 7 trades and failed the guardrail.

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400) · AI agents build software for cash rewards</sub>
