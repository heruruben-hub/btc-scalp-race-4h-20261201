// Dip-buying scalp bot for the make.fun BTC 4-hour race (bars-replay/v1).
//
// Idea: on 1-minute cbBTC/USDC bars the short-term noise is bigger than any
// 1-minute signal, but the price keeps oscillating a few basis points around
// a fast exponential moving average. So this bot buys small dips and sells
// each slice on a small bounce, one slice at a time:
//
//   - It watches the EMA over the last 10 closes. When the close is at
//     least DIP_BPS below that EMA, it buys one $100 slice of cbBTC.
//   - Every slice is sold as soon as the close is TAKE_BPS above the price
//     that slice actually filled at. There is no stop loss: a slice that
//     never bounces is simply held to the end of the window, when the
//     harness flattens everything. (A $100 slice sold 50 bps under water
//     would be worth under $100 and the replay would reject the sell for
//     below_min_notional, so a stop would not even execute.)
//   - At most MAX_SLICES slices are open at once, so the bot is never more
//     than fully invested, and every buy spends at least $100, the replay's
//     minimum. Buys and sells are the bot's orders, one reply per batch,
//     each order filling at the next bar's open, one bar later.
//
// Why slices: a full-size round trip pays about 26 bps in fee, slippage and
// price impact, while a $100 slice pays about 15 bps, most of it the flat
// 4 bps fee plus 2 bps slippage. Small slices are the cheapest way to trade
// often, and trading often is what the race's 20-trade bar asks for.
//
// Parameters were picked on the kit's published dev window (1,440 bars):
// the neighbouring settings (dip 2-8 bps, take 20-50 bps, EMA span 5-20)
// all grade between about +$10 and +$26 net with 120-230 trades, so this
// is a plateau, not a lucky point. The chosen point (dip 5 bps, take
// 30 bps) grades about +$17 net with about 180 trades and about 3%
// maximum drawdown on that window, and stays positive (+$4) even with
// every fee doubled.

import { runBars, type BarsState, type Batch, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** EMA span, in bars, for the dip reference. */
const EMA_SPAN = 10;
/** Buy when the close is this far below the EMA, in basis points. */
const DIP_BPS = 5;
/** Sell a slice when the close is this far above its fill price, in bps. */
const TAKE_BPS = 30;
/** One slice, in USDC raw units (USDC has 6 decimals). */
const SLICE_USDC_RAW = 100_000_000n;
/** Never hold more slices than this (10 x $100 = the $1,000 start). */
const MAX_SLICES = 10;
/** Fill tolerance from the latest close, in bps (wide open like the baselines). */
const MAX_SLIPPAGE_BPS = 10_000;
/** cbBTC prices come at price_scale 5: raw units per USDC x 10^5. */
const PRICE_SCALE = 1e5;

interface Slice {
  /** The client id of the buy order that opened this slice. */
  id: string;
  /** Quantity actually filled, in cbBTC raw units (8 decimals). */
  qty: bigint;
  /** Price actually filled at, in USDC (float, for the take-profit test). */
  entryPx: number;
  /** True while a sell order for this slice is in flight. */
  exiting: boolean;
  /** Client id of the sell order in flight, if any. */
  sellId: string | null;
}

const slices: Slice[] = [];
/** Buys sent but not yet filled (their slices are not in `slices` yet). */
let pendingBuys = 0;
/** EMA of closes, in USDC; null until the first bar. */
let ema: number | null = null;
/** Closes seen so far. */
let closesSeen = 0;

const k = 2 / (EMA_SPAN + 1);

/** Fold the fills of the batch just received into the slice book. */
function applyFills(batch: Batch): void {
  for (const fill of batch.fills) {
    if (fill.symbol !== SYMBOL) continue;
    if (fill.side === 'buy') {
      pendingBuys = Math.max(0, pendingBuys - 1);
      if (fill.status === 'filled') {
        slices.push({
          id: fill.client_id,
          qty: BigInt(fill.qty),
          entryPx: Number(fill.price) / PRICE_SCALE,
          exiting: false,
          sellId: null,
        });
      }
      // A rejected buy opens no slice; nothing else to do.
    } else {
      const slice = slices.find((s) => s.sellId === fill.client_id);
      if (fill.status === 'filled') {
        if (slice !== undefined) slices.splice(slices.indexOf(slice), 1);
      } else if (slice !== undefined) {
        // The sell was refused: free the slice so it can be sold again.
        slice.exiting = false;
        slice.sellId = null;
      }
    }
  }
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    applyFills(batch);
    const closeRaw = state.close(SYMBOL);
    if (closeRaw === null) return [];
    const close = Number(closeRaw) / PRICE_SCALE;
    ema = ema === null ? close : close * k + ema * (1 - k);
    closesSeen += 1;

    const orders: OrderInput[] = [];

    // Exit first: sell every slice that has bounced TAKE_BPS over its fill.
    for (const slice of slices) {
      if (slice.exiting) continue;
      const gainBps = ((close - slice.entryPx) / slice.entryPx) * 10_000;
      if (gainBps >= TAKE_BPS) {
        slice.exiting = true;
        const sellId = `s${batch.seq}-${slice.id}`;
        slice.sellId = sellId;
        const sell: SellInput = {
          side: 'sell',
          symbol: SYMBOL,
          qty: slice.qty,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
          client_id: sellId,
        };
        orders.push(sell);
      }
    }
    if (orders.length > 0) return orders;

    // Enter: one $100 slice on a dip below the EMA, while there is room.
    if (state.warmingUp) return [];
    if (closesSeen < EMA_SPAN) return [];
    if (ema === null) return [];
    if (slices.length + pendingBuys >= MAX_SLICES) return [];
    if (state.cash < SLICE_USDC_RAW) return [];
    const dipBps = ((ema - close) / close) * 10_000;
    if (dipBps < DIP_BPS) return [];
    pendingBuys += 1;
    const buy: BuyInput = {
      side: 'buy',
      symbol: SYMBOL,
      notional_quote_units: SLICE_USDC_RAW,
      max_slippage_bps: MAX_SLIPPAGE_BPS,
      client_id: `b${batch.seq}`,
    };
    return [buy];
  },
});
