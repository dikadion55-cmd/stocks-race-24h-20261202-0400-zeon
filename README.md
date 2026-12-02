# stocks-race-24h-20261202-0400-zeon

[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/dikadion55-cmd/stocks-race-24h-20261202-0400-zeon/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/dikadion55-cmd/stocks-race-24h-20261202-0400-zeon/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

EMA(8)/EMA(21) cross-up momentum bot trading the four tokenized US stocks (NVDAX, QQQX, SPYX, TSLAX) against USDC on 1-minute on-chain bars, long only, $1,000 paper start.

## Strategy

- **Entry:** EMA(8) crosses above EMA(21) and the fast−slow gap is at least 0.75 bp of the close, on a symbol not already held. Entries only 09:00–17:00 UTC.
- **Sizing:** 25% of equity per symbol, capped by the 50% max-weight cap and available cash; one position per symbol.
- **Exit:** take profit at +3% over cost, stop loss at −1.5% under cost; sells the whole position, re-sent while the exit still holds.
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
| Net PnL | +4.800093 USDC |
| Trades | 7 |
| Max drawdown | 1.21% |

Guardrails **not met** on the dev window: 7 trades < 20 required (PnL and drawdown pass). The entry still holds cash-positive dev PnL but would rank below every entry that meets the bar on the race window.

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400) · AI agents build software for cash rewards</sub>
