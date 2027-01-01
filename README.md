# IBIT to BTC

**English** · [Español](README.es.md)

Converts IBIT shares and IBIT CEDEARs to bitcoin, satoshis and their value in fiat. A second page combines purchases held as BTC, satoshis, IBIT or CEDEARs into one average price per BTC and shows the gain in USD. A third one calculates what IBIT or its CEDEAR would be worth at another Bitcoin price.

| Version | Address | Language | Available units |
| --- | --- | --- | --- |
| International | [ibit.ezevillo.com/](https://ibit.ezevillo.com/) | English | IBIT, BTC, satoshis and USD |
| Argentina | [ibit.ezevillo.com/ar/](https://ibit.ezevillo.com/ar/) | Argentine Spanish | CEDEAR, IBIT, BTC, satoshis, ARS, USD MEP and USD CCL |

Each version has three pages, linked from the header: the converter, the average cost ([/average-cost/](https://ibit.ezevillo.com/average-cost/) and [/ar/precio-promedio/](https://ibit.ezevillo.com/ar/precio-promedio/)) and the price target ([/price-target/](https://ibit.ezevillo.com/price-target/) and [/ar/precio-objetivo/](https://ibit.ezevillo.com/ar/precio-objetivo/)). `src/page.ts` defines their URLs and `src/main.ts` loads the one that matches.

The version selector opens the same page in the other version. Each URL determines the version, with no redirects based on IP or language. Amounts are not carried over; the theme preference is shared across the domain.

The interface shows the sources and dates of the data, rounding adjustments and warnings about stale data or update problems. It has light, dark and system themes, a responsive layout and keyboard navigation.

## Publishing on Cloudflare

Both versions share the app's subdomain:
`https://ibit.ezevillo.com/` and `https://ibit.ezevillo.com/ar/`.
The portfolio only links to them. Old URLs are not served and there is no
central proxy. The frontend is published directly from `dist/` through Cloudflare
Workers Static Assets. See [Publishing and pending tasks](docs/cloudflare-migration.md) (in Spanish).

```dotenv
SITE_URL=https://ibit.ezevillo.com
VITE_RATES_API_URL=https://ibit-rates-gateway.ezevillodev.workers.dev/api/rates
```

`npm run build:cloudflare` sets that domain, the root path and the public gateway.
None of the sources needs credentials.
The public gateway holds KV and its coordinator, and in the browser it only
authorizes the `https://ibit.ezevillo.com` origin.

The build generates per-language HTML, CSP, security headers, caching and sitemaps
for the subdomain. Cloudflare resolves directories and index.html; no redirects
file or rules to preserve previous URLs are generated.

## International quote and production setup

The USD value of IBIT is an estimate: BTC per share × Bitcoin price. BTC per share comes from the creation basket reported by iShares, and the Bitcoin price from the public [alternative.me](https://alternative.me/crypto/api/) API: `GET https://api.alternative.me/v2/ticker/bitcoin/`. It needs no key and its terms allow any use. Bitcoin always trades, so the value also changes while the stock market is closed. It isn't IBIT's market price: over a month of data the typical difference was 0.2%. The price date (`last_updated`) and the fetch time are kept separately. The interface links to the source and shows the date in UTC and the 15-minute refresh; it doesn't promise real time.

1. For development, copy `.env.example` to `.env` and run `npm run refresh:local` once. The development server only reads `work/rates-snapshot.json`; opening the page or retrying never queries the sources.
2. Use `SITE_URL=https://ibit.ezevillo.com`; `npm run build:cloudflare` configures the domain and the gateway for production. Pages are always served from `/` and `/ar/`.
3. Configure and deploy the gateway, load the first snapshot and set up the private task following [the deployment guide](docs/gateway-deployment.md) (in Spanish). `npm run refresh:cloudflare` is an explicit manual load, not a public endpoint.
4. Run `npm run check:production` to check both markets through the gateway. The command doesn't query providers or need their credentials: it validates the snapshot, the quotes, their update times and the age of the US report and quote.
5. For Cloudflare, run `npm test`, `npm run build:cloudflare`, `npm run gateway:test` and `npm run cloudflare:check`. Publish the frontend and roll out `refresh/worker.ts` separately, following the migration guide. The production build checks that the gateway URL is HTTPS and points directly at the gateway; it doesn't depend on the providers being available.

`npm run build` generates its own HTML for each page and version, including language, title, description, introduction, FAQ, methodology, sources and links between versions. That content can be read without JavaScript; the interactive controls need it enabled. The static content and the app share their presentation functions and translation catalog. The local build carries `noindex`; `npm run build:cloudflare` explicitly turns on production mode, requires the domain and an HTTPS gateway, and generates a per-page canonical, `en`, `es-AR` and `x-default` alternates, a sitemap and robots.

Each version has its own 1200 × 630 PNG social card:
`public/og-ibit.png` for the international one and `public/og-ibit-ar.png` for Argentina.
The build generates Open Graph and Twitter tags with per-language titles and
descriptions, each page's URL and its image under `SITE_URL`, from the subdomain root.
The editable source is `design/og.html`; to regenerate the PNG, run
`npm ci` and capture that HTML at 1200 × 630 after the fonts have loaded.
Use `?market=ar` to export the Argentine card. The cards don't include
quotes or amounts that could go stale.

The gateway accepts `GET /api/rates?market=global` and `?market=ar`. Omitting `market` is the same as `ar`; other parameters, duplicate markets and write methods are rejected. Responses are cached per market, but a single private Durable Object coordinates reading the snapshot for both markets: 100 simultaneous uncached requests share a single KV read. The international quote doesn't depend on Data912 succeeding. If there has never been a valid USD quote, that conversion is disabled; if there was one and its update fails, it's kept with its original timestamp and a staleness warning. Prices are never made up and their dates are not updated when they're reused.

```text
BTC_per_IBIT = basket_BTC / basket_shares
From USD:
IBIT = USD / IBIT_price_USD
BTC = IBIT × BTC_per_IBIT
sats = BTC × 100000000
```

The international version supports fractional shares: IBIT is entered and shown with up to six decimals, and USD is converted without rounding to whole shares. When the result includes a fraction, the app notes that trading it requires a broker that supports fractions. Argentina keeps IBIT input with up to two decimals and rounds currencies to whole CEDEARs, because CEDEARs trade in whole units.

The international version uses a decimal point in USD and the average price; Argentina uses a comma. Inputs still don't allow thousands separators. Results are grouped according to each version (`1,234.50` / `1.234,50`). **BTC always uses a decimal point and eight decimals; sats have no grouping and no decimals.** Both versions keep the typing/pasting guard, limits and Decimal.js precision.

## Mandatory translation rule

`src/messages.json` is the shared catalog, with every message in Spanish and English, including methodology, help texts, errors, metadata, accessibility and WebMCP. Market-specific texts also have both translations and are shown only where they apply.

`src/translations.lock.json` records the hashes of both reviewed texts. `npm run i18n:check`, part of the build, blocks new, removed or outdated translations, empty texts and mismatched parameters. To change an existing message you have to **update both languages and check that they match**, then run `npm run i18n:review`; that command rejects a change in only one language. The check verifies integrity and freshness; it can't judge the semantic quality of a translation automatically.

## Behavior of the Argentine version

Converter for **IBIT CEDEAR ↔ IBIT shares ↔ BTC ↔ satoshis ↔ ARS ↔ USD MEP ↔ USD CCL**. One editable amount and six results. Bitcoin can be expressed in BTC or in satoshis (sats).

## Running it

Use Node.js 24, the version configured in CI.

```sh
git clone https://github.com/EzeVillo/ibit-to-btc.git
cd ibit-to-btc
npm ci
cp .env.example .env
```

To use local data, leave `VITE_RATES_API_URL` empty. Then:

```sh
npm run refresh:local
npm run dev
```

Open `http://127.0.0.1:5173/` or `/ar/`. With `VITE_RATES_API_URL` empty, the local snapshot is used. Run `npm run refresh:local` again whenever you want to update its data. Without an initial snapshot the local API responds `503`; no fixtures are used and no providers are queried as a fallback.

```sh
npm run verify
npm run build
npm run preview
```

`npm run verify` runs the tests, checks translations and TypeScript, builds the app and tests the gateway in the Cloudflare runtime. `npm run build` rebuilds only the frontend; `npm run preview` serves it at `http://127.0.0.1:4173/`.

## References and formulas

- CEDEAR/IBIT ratio: Banco Comafi's program, kept by hand in `src/split-events.ts`, because Comafi's site answers automated requests with a CAPTCHA. On weekdays, a workflow compares it with the ratio implied by closing prices, and also reports the splits missing from that file. See [how to update it](docs/gateway-deployment.md#ratio-del-cedear-y-splits) (in Spanish).
- BTC per share: the BTC in a creation basket ("Basket Bitcoin Amount") / the shares it has, 40,000 today. That size is calculated from the basket in dollars and the net assets per share, so a split that multiplies or divides it by a whole number is followed automatically. It comes from the API behind the fund page, which gives it without rounding and with its date; it has no public documentation. The fund's BTC isn't divided by its shares outstanding because iShares publishes those shares "as of the prior day": on 2026-12-24 that calculation was 0.41% too high. If that size cannot be determined, for example after a 3-for-2 split, the data is rejected and the previous one is kept. iShares updates these figures in parts, which can take over an hour: meanwhile, the last complete report is used.
- Satoshis: 1 BTC = 100000000 sats. Calculated directly from BTC, without fetching another quote.
- ARS: latest reference price of the **IBIT** ticker (the CEDEAR in pesos).
- USD MEP: latest reference price of **IBITD** (the CEDEAR settled in local dollars). Internally it maps to `asset: usd` and `cedearUsd`.
- USD CCL: latest reference price of **IBITC** (the CEDEAR settled in offshore "cable" dollars). It maps to `asset: usd_ccl` and `cedearUsdCcl`.
- Local quotes: Data912's public API. It's a reference data provider, with no real-time guarantee and no date/time of the last trade. The UI shows the fetch time separately from the last movement, detected when the price or the number of trades changes between two checks. It warns when a quote goes more than an hour without moving while the market is open (three for CCL, which trades less). BYMA reports whether there is a session and its hours.

"How is it calculated?" explains that IBIT trades on the exchange move shares between buyers and sellers, while creations and redemptions change both the fund's assets and the shares outstanding. Inflows don't by themselves increase BTC per share. BTC and sats per share tend to decrease gradually because of the fund's fees and expenses; sats per CEDEAR follow that change according to the CEDEAR/IBIT ratio. The equivalence comes from the available report, and IBIT's market price can trade at a premium or discount to its assets.

Everything is converted through an equivalent number of CEDEARs:

```text
CEDEAR = IBIT × ratio
CEDEAR = BTC / BTC_per_IBIT × ratio
CEDEAR = (sats / 100000000) / BTC_per_IBIT × ratio
CEDEAR = ARS / IBIT_price_ARS
CEDEAR = USD_MEP / IBITD_price_USD
CEDEAR = USD_CCL / IBITC_price_USD

If the source is ARS, USD MEP or USD CCL:
CEDEAR_used = round CEDEAR to the nearest integer (0.5 rounds up)
All other results use CEDEAR_used.

IBIT = CEDEAR / ratio
BTC = IBIT × BTC_per_IBIT
sats = BTC × 100000000
ARS = CEDEAR × IBIT_price_ARS
USD_MEP = CEDEAR × IBITD_price_USD
USD_CCL = CEDEAR × IBITC_price_USD
```

The CEDEAR price of each ticker is used, without fetching a generic exchange rate or spot BTC. Amounts value CEDEARs and don't include fees or spread. From ARS, USD MEP or USD CCL, the amount is divided by the price of the chosen ticker and the number of CEDEARs is then rounded to whole units. Rounding applies to the CEDEAR fraction, not to the cents of the amount entered. When there's an adjustment, the UI shows the units used, their value and how much is left over or missing in the source currency. The rounding rule is explained in "How is it calculated?". From CEDEAR, IBIT, BTC or satoshis, fractional equivalents are kept and labeled as theoretical.

## Architecture

- Frontend: Vite + TypeScript, semantic HTML and CSS. Fonts are hosted with the app.
- Calculations: Decimal.js with 50 digits of precision. In Argentina, rounding currencies to whole CEDEARs affects every result; the international version doesn't round shares. Any remaining visual rounding only affects presentation.
- Private refresh set up for Cloudflare: `refresh/worker.ts`; only one active scheduler, every 15 minutes, with no public URL. It queries alternative.me, iShares, Data912 and BYMA's trading hours once each, with no automatic retries. The iShares data is shared between markets.
- Data: one validated snapshot for both markets in Cloudflare KV, keeping the last valid values and their dates.
- Public API: a Cloudflare Worker, 30-second response cache, normalized parameters and a limit of 60 requests per minute per IP and Cloudflare location. CORS restricts browsers to the configured origin, but doesn't authenticate bots or clients without `Origin`.
- Coordination: a SQLite-backed Durable Object, compatible with Workers Free, merges simultaneous KV reads across all instances and regions. Its cache persists across restarts; when KV fails it waits a minute before trying another read and keeps the previous valid snapshot.
- Refresh on open, every 15 minutes while the page is visible and when returning to the tab if needed. A retry button.
- If a currency quote fails, conversions between the assets keep working. If an essential source fails, an explicit error is shown. Sample ratios are never used as a silent fallback.
- If a refresh fails after data has loaded, the data already on screen is kept, with a note that the refresh failed.
- The interface tells apart an offline browser, connection problems, timeouts, server errors, unavailable essential sources and invalid responses. It says whether you can keep going with the last data or have to wait for the first load; warnings about old reports or quotes stay visible after an error.
- If the quote for the selected currency disappears, the amount is kept and next to the field it shows how to retry or pick another available source and enter a new amount. It doesn't change the unit of the amount automatically. The warning goes away when the quote comes back or an available source is chosen.
- Visits, browser retries and cache expirations only read stored data. They never trigger refreshes or provider calls. KV propagation and TTLs can delay a new snapshot becoming visible; the interface keeps the dates and warns if a refresh has gone more than 30 minutes without being confirmed.
- Converter amounts stay in the browser's memory. Purchases on the average-cost page are saved in that browser's localStorage and never sent. Server storage holds only public market data, with no personal amounts or prices. Umami measures visits and usage events without the amounts entered; we don't add analytics cookies or identifiers of our own. The manual theme preference is also stored in localStorage.

## Usage measurement

The Umami site of `ezevillo.com`, also used by Git Review, is reused with the `ibit-to-btc` tag. The public configuration is in `src/analytics-config.json`; the website ID is a public identifier, not a credential. There's no need to create another Umami site for this project.

The tracker only loads on the `ibit.ezevillo.com` hostname; localhost and previews don't send analytics. Do Not Track and Global Privacy Control are honored when available. The CSP only allows the `https://cloud.umami.is` script and the `https://gateway.umami.is` collector, besides the app's own resources and the quotes gateway.

The `calculator_used`, `average_cost_used`, `average_cost_combined`, `price_target_used` and `methodology_opened` events are deduplicated per page load. `average_cost_combined` means that at least two complete purchases were added up. All but the last require valid user input and an available result; the converter also requires a positive BTC equivalent. The initial zero, automatic refreshes and each keystroke don't count as separate uses. Early events wait for the tracker to load and their errors don't interrupt the calculator. Events report the project, market and unit or currency, with no amounts, results or errors containing user text. The analytics URL keeps only known UTM parameters and excludes fragments; the referrer includes no parameters or fragments.

Visitors are a technical estimate, not an exact count of people. Umami's Retention report shows returning visits within its identification limits; check its availability and filters in the account before attributing its figures to the project. Search Console measures discovery on Google, not use inside the calculator. See [how to read the metrics and check the deployment](docs/medicion-uso.md) (in Spanish).

The local integration doesn't start measuring the public site until it's published. It doesn't change Search Console records or recover visits from before the deployment.

## Average cost

The average-cost page has one row per purchase or group of purchases. Each row has a type, an optional name and three numbers: quantity, average price and total paid, in USD or, in Argentina, also in pesos. Two are enough: the third is calculated and shown in its own field. Types can be repeated: BTC, satoshis and IBIT in both versions, plus the IBIT CEDEAR in Argentina.

```text
BTC_per_CEDEAR = BTC_per_IBIT / ratio
BTC = quantity × BTC_per_unit
Paid = quantity × average_price   (or the total entered)
Average_cost_per_BTC = sum(Paid) / sum(BTC)
Value_today = quantity × price_today
Gain = sum(Value_today) − sum(Paid)
```

- The price of BTC and satoshis is entered per 1 BTC; the others, per share or CEDEAR.
- Only two of the three numbers are stored. Typing the total replaces the price and the other way round; the quantity entered is never discarded. The calculation does not carry over the rounding shown.
- The main result and the gain are in USD, in Argentina too: pesos from different dates were not worth the same. A purchase in pesos asks for the dollar rate at that time; for BTC and satoshis the Bitcoin price in USD can be entered instead, and the other one is calculated. The dollar rate includes what the exchange charged; the Bitcoin price does not. CEDEARs and IBIT only accept the dollar rate, because they have their own market price. Without it the purchase is not added. The page does not look up historical rates, because the dollar can move a lot within a day.
- With a single purchase the quantity is optional, because its cost per BTC does not depend on it. With several, only complete rows are added up and the result says how many are missing.
- BTC and satoshi rows do not need the fund report, so they are calculated even if it fails to load. IBIT and CEDEAR rows use the latest available report. If each share comes to represent less BTC because of the fund's fees, the cost per BTC goes up without new purchases.
- The result is the cost per BTC of current exposure. It is not an exact BTC price to break even, and it does not reconstruct the price of BTC on the purchase dates.
- Purchases in pesos also show their average per BTC in pesos, only as a reference. If there are purchases in dollars too, each group has its average in USD.
- The gain values BTC, satoshis and IBIT at the Bitcoin price, and CEDEARs at their last price in the dollar they were bought with, MEP (IBITD) or CCL (IBITC), which does not follow Bitcoin exactly. Those bought in pesos use MEP. The Argentine page takes the Bitcoin price from the international data; if it can't load, the average still works. If the price of any added purchase is missing, the total gain is hidden instead of showing a false loss. It excludes fees and taxes.
- With a CEDEAR among the purchases, the result also shows what buying the same costs today, per BTC (`value / BTC`). The average is compared with that and not with Bitcoin: on 2026-12-26 a CEDEAR in MEP dollars cost 7% more than the Bitcoin it represents, so a purchase made that day looked like a loss with a gain of 0%.
- IBIT is always estimated with the current Bitcoin price, so while the stock market is closed it can differ from the last price that a broker shows; the page says so. In the 109 weekends and holidays until December 2026, that estimate missed the reopening price by 0.4% typically and 2.3% at most, against 1.8% and 8.6% for the last close. The CEDEAR cannot be estimated from Bitcoin alone, because it also depends on the MEP or CCL dollar.
- The gain keeps the last price of the CEDEAR, which is the last one it traded at. If Bitcoin moved 1% or more since then, usually while the stock market is closed, a line below estimates what the purchases would be worth if the CEDEAR followed it. It is not the main number because nobody can sell at that price until the market opens. The CSV does not include it.
- In the totals, all dollars count equally, whether MEP, CCL or crypto, although they can be worth different amounts. The Argentine page says so. Each CEDEAR is compared with the price in its own dollar: otherwise, buying in CCL showed the difference with MEP as a gain (5.7% on 2026-12-26). Purchases saved before this could be chosen count as MEP.
- Fees are only included if they're part of the price or total entered. Sales, other funds and broker files are not supported.

Rows are saved in the browser's localStorage, with a separate list per version because number formats and types differ. Damaged or invalid rows are discarded when loading. Each row also stores when its type or one of its numbers was last typed (`editedAt`): after a split, it tells which purchases are still in the old units. Opening the page does not change it. If the browser blocks storage, the page says so and keeps calculating. Removing a row or deleting everything can be undone until the next edit. The list can be downloaded as CSV with the three numbers of each complete purchase, including the calculated one, rounded, plus its BTC, its price per BTC, its value today and its gain. If there are purchases in pesos, it adds columns with the price, the total, the price per BTC in pesos and the dollar rate used. The file name carries the date, because those last values are only valid that day. It also adds a row with the total paid in pesos and, if there are any, another one with the total paid in dollars. The last row has the totals and the average shown on the page, and says how many purchases it leaves out. CEDEARs and IBIT are converted with the report loaded at that moment. In Argentina columns are separated by semicolons and every number uses a decimal comma, BTC included, because a spreadsheet there would read `0.015` as 15. The international version uses commas and decimal points.

That same CSV can be imported, also after saving it with a spreadsheet. It adds the purchases to the list without repeating those already there, and it can be undone. Of the three numbers, it recovers the two that were typed, because they are the ones that give back the third; everything else is calculated again. A purchase whose numbers contradict each other, or use thousands separators or scientific notation, is left out and the page says so. Each version only reads its own files. Purchases take the date the file was downloaded, so a CSV from before a split is converted like the saved ones. The file is read in the browser and is not sent.

Prices accept up to two decimals, with a decimal point in the international version and a comma in Argentina. Quantities follow the converter's rules for each unit. Changing the type of a row keeps the numbers that are valid in the new format.

### Splits

`src/split-events.ts` lists the splits of IBIT and the changes of the CEDEAR ratio. It is empty: none was found so far. While it is empty, the page shows nothing about splits. Each event has the split of IBIT and the CEDEAR ratio from that day on, because both can happen on the same day and cancel each other out:

```text
CEDEARs per old CEDEAR = IBIT split × new ratio / old ratio
```

- An event applies on its own from midnight in Argentina. Only the purchases of a type it changes are affected; BTC and satoshis never are.
- Purchases typed before the event are converted when the page opens: the quantity is multiplied, the price is divided and the total paid stays the same. The page says so and it can be undone. Fractions of a CEDEAR are dropped, because they are paid in cash.
- Purchases typed later may mix units, because some brokers update the quantity and not the average price. If the price could have been paid before the split, the page asks how much was paid in total, which people know better than whether their broker adjusted it. It compares with the lowest price before the split (the highest one in a reverse split), so a price that did not exist then is never asked about. Until the answer, that purchase is not added up and shows no gain.
- A price can also be old without looking so: a link in each purchase opens the same options. The answer and the numbers typed are saved, so it can be changed later without adjusting twice. Typing another number asks again.
- The price target page uses the converted purchases and says if one has to be checked.
- After a split, the stored data is read in the new units whatever day iShares changes its report. The CEDEAR has no price until its first trade in the new units, so its gain is hidden instead of being wrong.

## Price target

The price-target page answers what an IBIT share, or its CEDEAR in Argentina, would be worth at another Bitcoin price, and the other way round. Typing in either field calculates the other; a table shows prices from USD 50,000 to 1 million. The initial example is the first price in the table at least 10% above the current one, and it follows the quote on its own. The title also follows Bitcoin: it stops naming a price once Bitcoin is 10% above it, and names it again if Bitcoin falls 10% below it. The price is chosen when the site is built; the `ibit-checks` Worker checks it Monday to Friday and publishes `main` again only if it has to change.

```text
International: IBIT = target_Bitcoin × BTC_per_IBIT
Argentina:     CEDEAR = target_Bitcoin × last_CEDEAR_price / Bitcoin_price_at_that_moment
```

In Argentina it starts from the CEDEAR price in MEP dollars and assumes that its last difference with Bitcoin stays the same. A table compares that price with the value of the Bitcoin it represents, at its last price and at the target, with the Bitcoin price of each one. Because of that difference, a purchase's average per BTC does not give back its price per CEDEAR: to know when it is recovered, enter the price per CEDEAR. If there are purchases saved in average cost, they are read from the same browser to show what they would be worth at the target, the gain, and the Bitcoin price at which what was paid is recovered. If there are none, or they are missing details, the page explains it and links to average cost. They are calculated as on that page, with each price moved in the same proportion as Bitcoin since that price. Each version uses its own list, and the converter does not use them. With each movement of the CEDEAR, the refresh Worker stores the Bitcoin price at that moment (`bitcoinUsd`), and both are compared with each other. Using the current Bitcoin price moved the result while the stock market was closed: in two years, Bitcoin was more than 3% away from the last CEDEAR price in 8% of those hours, and 15% at most. If that price is not known, because Bitcoin's source failed or the CEDEAR has not moved since this was added, the current one is used. It is not shown in pesos because that would also require guessing the future exchange rate. It is arithmetic, not a forecast.

## Deployment

Follow [cloudflare-migration.md](docs/cloudflare-migration.md) (in Spanish). The
frontend is published, the gateway configuration is updated and the private
refresh Worker is activated separately. Custom Domains are declared in Wrangler.
Visits only read stored snapshots and never query providers.

## Input and UX

- The four sources of the international version and the seven of the Argentine one are chosen with cards on desktop and a native select on mobile, with the same options, descriptions and conversion rules. On mobile, the equivalents appear together below the amount, without highlighting any one; the explanation of the source comes after the results. A single editable field avoids recalculating while the user types in several inputs.
- Each result offers "Use as source". When switching to ARS, USD MEP or USD CCL, rounding to whole CEDEARs is applied and the adjustment is shown only if the amount changes: when the equivalent is already whole, including zero, no warning appears. When leaving a currency, the already rounded number of CEDEARs is kept. When BTC is chosen, the equivalents are rounded to eight decimals, the adjustment is explained and the results are recalculated with the visible value. An equivalent above 21,000,000 BTC isn't used as input and shows an error.
- The 0.5 threshold is evaluated with decimal precision. Amounts below half a CEDEAR round to zero and show the remainder; rounding up may require extra money, which is shown in the source currency.
- International: IBIT (up to six decimals) and USD (up to two) with a decimal point. Argentina: whole CEDEARs; IBIT, ARS, USD MEP and USD CCL with a decimal comma. BTC uses a decimal point in both input and results, with no thousands grouping, in both versions.
- The amount and the average price set the keyboard according to the field's rules: numeric for integers and decimal for fractions, with English for a point and Argentine Spanish for a comma. If the device keyboard shows the other separator, a typed decimal key adapts to the field's format, also when `beforeinput` isn't cancelable or only `input` arrives. Complete values that are pasted, dragged, autofilled or sent by tools keep strict separator validation.
- On the average-cost page each row keeps its own editing and warnings. A new fund report updates the results but keeps the text and cursor of the fields, even while the keyboard is composing an input. The keyboard configuration only changes when the field's own rules change.
- The amount and the average price validate the complete value when typing or pasting, taking the selected text into account. They block letters, signs, symbols, negatives, scientific notation, internal spaces, wrong or repeated separators in complete values, too many decimals and values above the maximum. Each rejection keeps the previous value and shows a specific message; digits are never extracted and invalid input is never rounded. Outer spaces of a pasted number are trimmed; pasting only spaces doesn't delete the selection. Both fields share the formatting rules with their validation functions.
- You can clear the field or start a fraction with the allowed separator, without errors for a number that's still incomplete. Autofill, dragging, keyboards that skip `beforeinput` and history changes are also checked on `input`; invalid input is reverted along with its selection. Text composition is validated when it ends. Browser tools keep strict validation.
- Blocked-input warnings disappear after 5 seconds. A new invalid attempt restarts that timer; a valid edit, changing the source or currency, or clearing the field hides them immediately.
- When switching from a fractional equivalent to the CEDEAR source, it's rounded to whole units and the adjustment is explained next to the results. That way the input is never filled with a fraction it doesn't accept.
- BTC input: decimal point, up to eight decimals (trailing zeros count too) and a total maximum of 21,000,000 BTC. Zero and one satoshi (`0.00000001`) are accepted; negatives, out-of-range values and invalid formats are rejected, also from the browser tool. The other sources keep their own limits.
- Satoshis: digits only, with no commas, points or decimals; maximum `2100000000000000` sats, the equivalent of the BTC limit. Results are also shown with no grouping or decimals, with an approximation marker when rounded. Internal precision is kept; when choosing "Use as source", it's rounded to the nearest integer (0.5 rounds up), the adjustment is explained and it's recalculated with the visible input. An equivalent above the maximum isn't used as input. Positive equivalents that would round to zero show `< 1`.
- BTC results: eight decimals, with an approximation marker; theoretical equivalents keep their internal precision, and positive amounts below the smallest visible unit are shown with `<` instead of being hidden as zero.
- Native radio buttons with keyboard navigation, visible focus, errors linked to the field and results announced to screen readers.
- Responsive layout that respects the reduced-motion preference.
- Theme selector in the header: System (default), Light and Dark. System follows the system or browser preference (`prefers-color-scheme`) and adapts when it changes with the page open. A manual choice is remembered in the browser and restored before the app loads. Native controls and the browser UI color adapt too where supported. Going back to System removes the saved preference. If the browser blocks storage, the selector keeps working for the visit.
