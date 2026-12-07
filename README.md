# AAtrain Sports · Polymarket edition

A copy of [AAtrain Sports](https://23aatrain.github.io/prop-card/) where Polymarket is the only place prices come from:
https://23aatrain.github.io/aatrain-polymarket/

- `polymarket-only.js` (first script on every page): data loads live from prop-card; bet sheets keep Polymarket rows only;
  game lines (moneyline, spreads, totals, team totals, full game and 1H; NFL, CFB, CBB, NBA, NHL) come from Polymarket's public
  gamma API at its ask plus taker fee; sportsbook, Novig and Kalshi prices are removed; the NFL pre-game board is priced at
  Polymarket's player-prop markets.
- `tools/build_book.py` copies prop-card's pages and applies the per-page changes (settings in `book.json`).
  `.github/workflows/sync.yml` runs it every 3 hours.
- Not copied: prop-card's workflows (alerts, model runs), the golf DFS tracker and the Novig Maker lab. No UFC prices in the Line Shop.
