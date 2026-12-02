// stocks-race ZEON: EMA(8)/EMA(21) cross-up momentum bot, long only.
//
//   - Indicators, per symbol over its own closes: EMA(8) and EMA(21), each starting as the
//     mean of its first span of closes, then moving 2 / (span + 1) of the way to each new close.
//     They read every batch, a warm-up's (hello.warmup_bars) included; while warming up it sends
//     no order (the replay would reject every one, warmup).
//   - Entry, on a bar's close (filled at the next open): EMA(8) sits above EMA(21) (crossed
//     up) AND the fast-slow gap is at least 0.75 bp of the close, on a symbol it does not hold.
//     The gap is checked on the bar itself, not only on the crossing bar: at the crossing bar
//     the gap is near zero by definition, so requiring the gap there would reject most crosses.
//     Entries only 09:00-17:00 UTC, when the pools trade with the US session behind them.
//   - Exit, the whole position: worth at least 3% over its cost (take profit) or at least 1.5%
//     under it (stop loss), at the close. A sell the market refuses (no bar or a price past the
//     slippage cap at the next open) is sent again on the symbol's next bar while its reason still
//     holds.
//   - Stake: 25% of equity per symbol, capped by caps.max_weight_bps of equity and the cash this
//     reply has not spent yet; below fees.min_notional_quote_units it buys nothing. One position
//     per symbol, at most caps.max_open_positions.
//   - A reply carries the sells first, then the buys in universe order, at most
//     caps.max_orders_per_bar in all. Each order caps its slippage at MAX_SLIPPAGE_BPS = 500,
//     5% past the close it was decided on.
//   - The EMAs run in float64 on + - * / alone, each correctly rounded (IEEE 754), so the same
//     bars give the same orders, run after run. No wall clock, no environment, no randomness.

import { BPS, runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const FAST_BARS = 8;
const SLOW_BARS = 21;
/** Entry needs fast - slow at least this share of the close (0.75 bp). */
const MIN_GAP_BP = 0.75;
/** Take profit: worth 103% of its cost. */
const TP_NUM = 103n;
const TP_DEN = 100n;
/** Stop loss: worth 98.5% of its cost. */
const SL_NUM = 985n;
const SL_DEN = 1000n;
/** Entries only in this UTC hour window, [ENTRY_START_HOUR, ENTRY_END_HOUR). */
const ENTRY_START_HOUR = 9;
const ENTRY_END_HOUR = 17;
/** Stake per entry: a quarter of equity. */
const STAKE_BPS = 2500;
const MAX_SLIPPAGE_BPS = 500;

/** One EMA: the closes it has seen until it starts, then its value. */
interface Ema {
  span: number;
  warm: number[];
  value: number | null;
}

interface Series {
  fast: Ema;
  slow: Ema;
  /** fast - slow after the symbol's bar before this one, once both are set. */
  gap: number | null;
  /** The same after this bar. */
  now: number | null;
}

const series = new Map<string, Series>();

function step(e: Ema, close: number): void {
  if (e.value !== null) {
    e.value += (2 / (e.span + 1)) * (close - e.value);
    return;
  }
  e.warm.push(close);
  if (e.warm.length === e.span) e.value = e.warm.reduce((a, x) => a + x, 0) / e.span;
}

function push(bar: Bar): Series {
  let s = series.get(bar.symbol);
  if (s === undefined) {
    s = { fast: { span: FAST_BARS, warm: [], value: null }, slow: { span: SLOW_BARS, warm: [], value: null }, gap: null, now: null };
    series.set(bar.symbol, s);
  }
  const c = Number(bar.c);
  step(s.fast, c);
  step(s.slow, c);
  s.gap = s.now;
  s.now = s.fast.value !== null && s.slow.value !== null ? s.fast.value - s.slow.value : null;
  return s;
}

/** Whether a held position exits on this close: take profit or stop loss. */
function exits(state: BarsState, symbol: string, held: { qty: bigint; cost: bigint }): boolean {
  const value = state.value(symbol, held.qty);
  return value * TP_DEN >= held.cost * TP_NUM || value * SL_DEN <= held.cost * SL_NUM;
}

await runBars({
  onBatch(state, batch) {
    const bullish = new Set<string>();
    const fresh = new Set<string>();
    for (const bar of batch.bars) {
      const s = push(bar);
      fresh.add(bar.symbol);
      if (s.now === null) continue;
      if (s.now > 0) {
        const relGap = s.now / Number(bar.c);
        if (relGap >= MIN_GAP_BP / 10_000) bullish.add(bar.symbol);
      }
    }
    if (state.warmingUp) return [];
    const { caps, fees } = state.hello;
    const hour = Math.floor(batch.t / 3_600_000) % 24;
    const inWindow = hour >= ENTRY_START_HOUR && hour < ENTRY_END_HOUR;
    const sells: SellInput[] = [];
    const entries: string[] = [];
    for (const { symbol } of state.hello.symbols) {
      if (!fresh.has(symbol)) continue;
      const held = state.positions.get(symbol);
      if (held !== undefined) {
        if (exits(state, symbol, held)) sells.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      } else if (inWindow && bullish.has(symbol)) {
        entries.push(symbol);
      }
    }

    const orders: (SellInput | BuyInput)[] = sells.slice(0, caps.max_orders_per_bar);
    const stake = (BigInt(STAKE_BPS) * state.equity) / BPS;
    // A sell frees its slot only at the next open, so room counts positions being sold.
    let room = Math.min(state.hello.symbols.length, caps.max_open_positions) - state.positions.size;
    let cash = state.cash;
    for (const symbol of entries) {
      if (room <= 0 || orders.length >= caps.max_orders_per_bar) break;
      const byWeight = state.weightRoom(symbol);
      let slice = stake < byWeight ? stake : byWeight;
      if (cash < slice) slice = cash;
      if (slice === 0n || slice < BigInt(fees.min_notional_quote_units)) break;
      orders.push({ side: 'buy', symbol, notional_quote_units: slice, max_slippage_bps: MAX_SLIPPAGE_BPS });
      cash -= slice;
      room--;
    }
    return orders;
  },
});
