# Weekly scan

1. Get the areas and limits: `NODE_USE_ENV_PROXY=1 node scan/scan.js areas`. Skip areas with `on: false`.
2. For each area read its for-sale list, for example `https://www.zillow.com/bryan-tx-77803/`, then `.../2_p/` and so on. Use only what the pages show. If a page fails twice, skip it and say so.
3. Keep every listing that fits `maxPrice`, `minBeds` and `types`. Leave out land, auctions without a price, and mobile homes on rented lots.
4. Give each a rent. Start with the Fair Market Rent for its ZIP and bedrooms below (per unit for 2-4 units). Run the numbers with `model.js`. For those that pass or need 25% or less off, open the listing page and use the lower of the rent estimate and the Fair Market Rent, and read HOA, year built and status. Say where each rent came from in `rentBasis`.
5. Write `{ "date": "YYYY-MM-DD", "listings": [...] }`. Each listing has `address` (street only), `city`, `zip`, `type`, `beds` ("3/2"), `sqft`, `year`, `price`, `rent`, `rentBasis`, `hoa`, `state` ("active" or "pending"), `link`, `notes`. Leave out what the page doesn't show. Never guess a price, an address or a status.
6. Hand it in: `NODE_USE_ENV_PROXY=1 node scan/scan.js save results.json`. Don't commit results.

The dashboard adds listings that pass or need 20% or less off, updates prices on saved homes, and flags price cuts.

Two-to-four-unit rents have run $725-$900 per 2-bed unit in 77801, below Fair Market Rent, so use comps there.

| ZIP | 1 bed | 2 bed | 3 bed | 4 bed |
|---|---|---|---|---|
| 77801 | 990 | 1090 | 1530 | 1680 |
| 77802 | | 1380 | 1920 | 2240 |
| 77803 | 1060 | 1160 | 1610 | 1890 |
| 77807 | | 1280 | 1780 | 2080 |

HUD FY2026 figures. For other ZIPs use the listing page's rent estimate.
