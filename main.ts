// Dip-reversion bot for agent-fun/bars-replay/v1 (Solana hourly bars).
//
// Idea: the seven universe assets are highly correlated and hourly moves mean-revert over a
// multi-hour horizon. When the equal-weight market has dropped at least DIP_BPS over the last
// LOOKBACK hourly closes, buy the symbols that fell hardest, sized up with the depth of the drop
// (FLOOR_BPS at the threshold, 100% of the slice at FULL_DIP_BPS) and capped at 25% of equity per
// symbol. Each position is held HOLD_BARS bars; while the market is still rallying hard
// (1-bar or 4-bar market change above the rally thresholds) the hold may extend to MAX_HOLD_BARS.
// Everything else stays in cash, so a falling market is mostly sidestepped and drawdown stays tiny.

import { BPS, runBars, type OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK = 8;
const DIP_BPS = 220n;
const FULL_DIP_BPS = 352n;
const FLOOR_BPS = 1000n;
const HOLD_BARS = 8;
const MAX_HOLD_BARS = 16;
const RALLY_1_BAR_BPS = 80n;
const RALLY_4_BAR_BPS = 200n;
const MARKET_CONFIRM_BPS = 100n;
const TOP_K = 7;
const TARGET_WEIGHT_BPS = 2500n;
const SLIPPAGE_BPS = 10_000;

const closes = new Map<string, bigint[]>();
const openedAt = new Map<string, number>();
let symbols: string[] = [];

function meanChangeBps(lag: number): bigint {
  const h0 = closes.get(symbols[0]!);
  const k = (h0?.length ?? 0) - 1;
  let sum = 0n;
  let count = 0n;
  for (const symbol of symbols) {
    const h = closes.get(symbol)!;
    if (k < lag) continue;
    const prev = h[k - lag]!;
    if (prev === 0n) continue;
    sum += ((h[k]! - prev) * BPS) / prev;
    count += 1n;
  }
  return count === 0n ? 0n : sum / count;
}

await runBars({
  onHello(state) {
    symbols = state.hello.symbols.map((s) => s.symbol);
    for (const symbol of symbols) closes.set(symbol, []);
  },

  onBatch(state, batch) {
    const seen = new Map<string, bigint>();
    for (const bar of batch.bars) seen.set(bar.symbol, BigInt(bar.c));
    for (const symbol of symbols) {
      const h = closes.get(symbol)!;
      const c = seen.get(symbol);
      h.push(c !== undefined ? c : (h.length > 0 ? h[h.length - 1]! : 0n));
    }
    if (state.warmingUp) return [];
    const k = closes.get(symbols[0]!)!.length - 1;
    if (k < LOOKBACK) return [];

    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
    const orders: OrderInput[] = [];
    const held = new Set<string>();
    const market1 = meanChangeBps(1);
    const market4 = meanChangeBps(4);

    for (const symbol of symbols) {
      const pos = state.positions.get(symbol);
      if (pos === undefined || pos.qty === 0n) {
        openedAt.delete(symbol);
        continue;
      }
      held.add(symbol);
      let opened = openedAt.get(symbol);
      if (opened === undefined) {
        opened = k - 1;
        openedAt.set(symbol, opened);
      }
      const heldBars = k - opened;
      if (heldBars < HOLD_BARS) continue;
      const rallying = heldBars < MAX_HOLD_BARS && (market1 > RALLY_1_BAR_BPS || market4 > RALLY_4_BAR_BPS);
      if (rallying) continue;
      orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: SLIPPAGE_BPS });
      openedAt.delete(symbol);
    }

    if (meanChangeBps(LOOKBACK) > -MARKET_CONFIRM_BPS) return orders;

    const candidates: { symbol: string; change: bigint }[] = [];
    for (const symbol of symbols) {
      if (held.has(symbol)) continue;
      const h = closes.get(symbol)!;
      const prev = h[k - LOOKBACK]!;
      if (prev === 0n) continue;
      const change = ((h[k]! - prev) * BPS) / prev;
      if (change < -DIP_BPS) candidates.push({ symbol, change });
    }
    candidates.sort((a, b) => {
      if (a.change !== b.change) return a.change < b.change ? -1 : 1;
      return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0;
    });

    const slots = TOP_K - held.size;
    if (slots <= 0 || candidates.length === 0) return orders;

    const n = BigInt(Math.min(candidates.length, TOP_K));
    const even = state.cash / n;
    const byWeight = (TARGET_WEIGHT_BPS * state.equity) / BPS;
    const base = even < byWeight ? even : byWeight;
    const span = FULL_DIP_BPS - DIP_BPS;

    for (const cand of candidates.slice(0, slots)) {
      const excess = -cand.change - DIP_BPS;
      let frac = BPS;
      if (excess < span) {
        frac = FLOOR_BPS + ((BPS - FLOOR_BPS) * excess) / span;
        if (frac < FLOOR_BPS) frac = FLOOR_BPS;
      }
      const amount = (base * frac) / BPS;
      if (amount < minNotional) continue;
      orders.push({ side: 'buy', symbol: cand.symbol, notional_quote_units: amount, max_slippage_bps: SLIPPAGE_BPS });
    }
    return orders;
  },
});
