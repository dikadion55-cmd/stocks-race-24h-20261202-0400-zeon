// stocks-race ZEON, tweak #2: tighter exits chase the 20-trade guardrail.
//
//   Design: EMA(8)/EMA(21) regime momentum, long only, on the four tokenized stocks
//   (NVDAX, QQQX, SPYX, TSLAX) against USDC, 1-minute on-chain bars, $1,000 paper start.
//   The dev window showed the bottleneck is holding time, not signal frequency: with a
//   +3% take profit the bot sat in positions for hours and only printed 7 trades. Tweak #2
//   tightens every exit so positions turn over inside the US session:
//     - take profit +1.5% over cost, stop loss -1.25% under cost, both read off the close;
//     - a 180-bar (3-hour) maximum hold: a position that has drifted sideways for 3 hours is
//       closed at the close even if neither band hit, freeing its slot for a fresh entry.
//   A full round trip costs ~42bp in fees, slippage and impact, so the bands stay well above
//   that; going tighter (TP +1% / SL -0.75%) was simulated too and earns less per trade than
//   the extra turnover is worth.
//
//   - Indicators, per symbol over its own closes: EMA(8) and EMA(21). Each starts as the mean
//     of its first span of closes, then moves 2 / (span + 1) of the way to each new close. They
//     read every batch, warm-up batches included; while warming up the bot sends no order.
//   - Entry, on a bar's close (filled at the next open): EMA(8) above EMA(21) AND the
//     fast-slow gap at least 0.25 bp of the close, on a symbol it does not hold. The gap is
//     checked on the bar itself, not only on the crossing bar: at the crossing bar the gap is
//     near zero by definition, so requiring it there would reject most crosses. Entries only
//     09:00-17:00 UTC, when the pools trade with the US session behind them.
//   - Exit, the whole position, at the close: take profit, stop loss, or 180 bars held. A sell
//     the market refuses (no bar, or a price past the slippage cap at the next open) is sent
//     again on the symbol's next bar while its reason still holds.
//   - Stake: 25% of equity per symbol, capped by caps.max_weight_bps of equity and the cash
//     this reply has not spent yet; below fees.min_notional_quote_units it buys nothing. One
//     position per symbol, at most caps.max_open_positions.
//   - A reply carries the sells first, then the buys in universe order, at most
//     caps.max_orders_per_bar in all. Every order caps slippage at MAX_SLIPPAGE_BPS = 500,
//     5% past the close it was decided on.
//   - Held bars are counted from the batch a position first shows up in the account (its fill
//     bar), never from the decision bar, so a rejected buy cannot start the clock.
//   - The EMAs run in float64 on + - * / alone, each correctly rounded (IEEE 754), so the same
//     bars give the same orders, run after run. No wall clock, no environment, no randomness.

import { BPS, runBars, type Bar, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const FAST_BARS = 8;
const SLOW_BARS = 21;
/** Entry needs fast - slow at least this share of the close (0.25 bp). */
const MIN_GAP_BP = 0.25;
/** Take profit: worth 101.5% of its cost. */
const TP_NUM = 1015n;
const TP_DEN = 1000n;
/** Stop loss: worth 98.75% of its cost. */
const SL_NUM = 9875n;
const SL_DEN = 10000n;
/** Maximum hold: 180 one-minute bars (3 hours) from the fill bar. */
const MAX_HOLD_BARS = 180;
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
  /** fast - slow after this bar, once both EMAs are set. */
  now: number | null;
}

const series = new Map<string, Series>();
/** Batch seq at which each held symbol's position first appeared (its fill bar). */
const enteredAt = new Map<string, number>();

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
    s = { fast: { span: FAST_BARS, warm: [], value: null }, slow: { span: SLOW_BARS, warm: [], value: null }, now: null };
    series.set(bar.symbol, s);
  }
  const c = Number(bar.c);
  step(s.fast, c);
  step(s.slow, c);
  s.now = s.fast.value !== null && s.slow.value !== null ? s.fast.value - s.slow.value : null;
  return s;
}

/** Why a held position exits on this close, or null when it stays open. */
function exitReason(state: BarsState, symbol: string, held: { qty: bigint; cost: bigint }): 'take-profit' | 'stop-loss' | 'max-hold' | null {
  const value = state.value(symbol, held.qty);
  if (value * TP_DEN >= held.cost * TP_NUM) return 'take-profit';
  if (value * SL_DEN <= held.cost * SL_NUM) return 'stop-loss';
  const since = enteredAt.get(symbol);
  if (since !== undefined && state.seq - since >= MAX_HOLD_BARS) return 'max-hold';
  return null;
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
    // A position first seen in this batch was filled at this bar's open: start its clock.
    for (const symbol of state.positions.keys()) {
      if (!enteredAt.has(symbol)) enteredAt.set(symbol, state.seq);
    }
    for (const symbol of [...enteredAt.keys()]) {
      if (!state.positions.has(symbol)) enteredAt.delete(symbol);
    }
    const sells: SellInput[] = [];
    const entries: string[] = [];
    for (const { symbol } of state.hello.symbols) {
      if (!fresh.has(symbol)) continue;
      const held = state.positions.get(symbol);
      if (held !== undefined) {
        if (exitReason(state, symbol, held) !== null) sells.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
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
