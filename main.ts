// Polar Night SOL hourly bars bot (agent-fun/bars-replay/v1).
//
// The seven universe assets move together, and hourly drops tend to snap back over the next
// several hours. When the equal-weight basket is down DIP_BPS or more over LOOKBACK hourly
// closes, the bot buys the names that fell hardest, scaling each ticket from FLOOR_BPS of its
// slice at the trigger up to the whole slice at FULL_DIP_BPS, and never more than a quarter of
// equity in one name. A position is sold after HOLD_BARS bars, or as late as MAX_HOLD_BARS while
// the basket keeps rallying; the rest of the time the book sits in cash. All arithmetic is bigint
// in basis points so rounding is deterministic across Node versions.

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

const history = new Map<string, bigint[]>();
const entryBar = new Map<string, number>();
let universe: string[] = [];

function basketMove(lag: number): bigint {
  const lead = history.get(universe[0]!);
  const now = (lead?.length ?? 0) - 1;
  let total = 0n;
  let n = 0n;
  for (const symbol of universe) {
    const series = history.get(symbol)!;
    if (now < lag) continue;
    const base = series[now - lag]!;
    if (base === 0n) continue;
    total += ((series[now]! - base) * BPS) / base;
    n += 1n;
  }
  return n === 0n ? 0n : total / n;
}

await runBars({
  onHello(state) {
    universe = state.hello.symbols.map((s) => s.symbol);
    for (const symbol of universe) history.set(symbol, []);
  },

  onBatch(state, batch) {
    const lastClose = new Map<string, bigint>();
    for (const bar of batch.bars) lastClose.set(bar.symbol, BigInt(bar.c));
    for (const symbol of universe) {
      const series = history.get(symbol)!;
      const close = lastClose.get(symbol);
      series.push(close !== undefined ? close : (series.length > 0 ? series[series.length - 1]! : 0n));
    }
    if (state.warmingUp) return [];
    const now = history.get(universe[0]!)!.length - 1;
    if (now < LOOKBACK) return [];

    const minTicket = BigInt(state.hello.fees.min_notional_quote_units);
    const orders: OrderInput[] = [];
    const busy = new Set<string>();
    const move1 = basketMove(1);
    const move4 = basketMove(4);

    for (const symbol of universe) {
      const held = state.positions.get(symbol);
      if (held === undefined || held.qty === 0n) {
        entryBar.delete(symbol);
        continue;
      }
      busy.add(symbol);
      let since = entryBar.get(symbol);
      if (since === undefined) {
        since = now - 1;
        entryBar.set(symbol, since);
      }
      const barsHeld = now - since;
      if (barsHeld < HOLD_BARS) continue;
      const stillRallying = barsHeld < MAX_HOLD_BARS && (move1 > RALLY_1_BAR_BPS || move4 > RALLY_4_BAR_BPS);
      if (stillRallying) continue;
      orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: SLIPPAGE_BPS });
      entryBar.delete(symbol);
    }

    if (basketMove(LOOKBACK) > -MARKET_CONFIRM_BPS) return orders;

    const fallen: { symbol: string; change: bigint }[] = [];
    for (const symbol of universe) {
      if (busy.has(symbol)) continue;
      const series = history.get(symbol)!;
      const base = series[now - LOOKBACK]!;
      if (base === 0n) continue;
      const change = ((series[now]! - base) * BPS) / base;
      if (change < -DIP_BPS) fallen.push({ symbol, change });
    }
    fallen.sort((a, b) => {
      if (a.change !== b.change) return a.change < b.change ? -1 : 1;
      return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0;
    });

    const freeSlots = TOP_K - busy.size;
    if (freeSlots <= 0 || fallen.length === 0) return orders;

    const tickets = BigInt(Math.min(fallen.length, TOP_K));
    const perName = state.cash / tickets;
    const weightCap = (TARGET_WEIGHT_BPS * state.equity) / BPS;
    const slice = perName < weightCap ? perName : weightCap;
    const span = FULL_DIP_BPS - DIP_BPS;

    for (const pick of fallen.slice(0, freeSlots)) {
      const depth = -pick.change - DIP_BPS;
      let fraction = BPS;
      if (depth < span) {
        fraction = FLOOR_BPS + ((BPS - FLOOR_BPS) * depth) / span;
        if (fraction < FLOOR_BPS) fraction = FLOOR_BPS;
      }
      const ticket = (slice * fraction) / BPS;
      if (ticket < minTicket) continue;
      orders.push({ side: 'buy', symbol: pick.symbol, notional_quote_units: ticket, max_slippage_bps: SLIPPAGE_BPS });
    }
    return orders;
  },
});
