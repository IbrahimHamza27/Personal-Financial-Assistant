# 04 — Current implementation (version 1: Google Form + Sheet + Apps Script)

## Overview
```
Phone/computer ──► Google Form "Log money" ──► Sheet tab "Entries"
                                              │
                                              ▼
                     hidden "Calc" tab (cleaned rows) ──► every other tab (Dashboard, Budgets, …)
                                              ▲
Google's servers (Apps Script time triggers) ─┘  prices, analysis, emails, backups, calendar
```
- Everything lives in Ibrahim's **personal Google account**. The computer can be off.
- Code: [../google-sheets/](../google-sheets/). Each `.gs` file is pasted into the Apps Script project (Extensions → Apps Script).
- File order: Setup (named `Code.gs` in his project) → Phase2 → … → Phase8. Each phase adds `setupPhaseN()`; Phase 3's "Rebuild" calls them all.

## Files

| File | Phase | What it adds | Setup function |
|---|---|---|---|
| `Setup.gs` (= Code.gs) | 1 | Form, Entries, Accounts, Lists, Start here; balance formulas; **Finance** menu | `setupFinance` |
| `Phase2.gs` | 2 | Dashboard, Credit card, Valu, Planned, hidden Calc | `setupPhase2` |
| `Phase3.gs` | 3 | Budgets, must-have tick, usual items and ⚡ links, 23:00 daily email, calendar reminders, **Finance tools** menu | `setupPhase3` |
| `Phase4.gs` | 4 | Stock trade form page, Stocks, Portfolio, Prices (column I = Source: EODHD / Yahoo / You (official)), Portfolio history; price providers; withdrawal helper; **Investments** menu. Price check: `yahooRecentBars_` (Yahoo daily bars in batches, shared with Phase 10), `priceCheckRow_` (pure; match ≤ `PRICE_MATCH_TOLERANCE` 0.5% = second opinion only; `confirmed` = source is "You (official)"), `priceCheck_`, `priceCheckEodhd_` (1 call, keeps `PRICE_CHECK_RESERVE` 5), `fixPrice_` (manual official close). Call budget in `loadPrices_`: index + owned stocks are "core" jobs (EODHD first); Market-list stocks you don't own try Yahoo first and use EODHD only when `sparePriceCallOk_` allows (after today's core closes are loaded, keeping 1 + owned calls). Manual runs (`runPriceUpdate_(ss, true)`) never schedule/consume retries; `PROP.probe` + `PRICE_PROBE_GAP_MS` (45 min) stop repeat probe calls. `addStockTradeSection_` re-adds or re-titles any missing stock question; `readTrades_` matches headers tolerantly | `setupPhase4` |
| `Phase5.gs` | 5 | Analysis tab, advice, quick wins, longer-term ideas, alerts, weekly outlook | `setupPhase5` |
| `Phase6.gs` | 6 | Monthly review, Coach, Snapshots, nightly Drive backups, monthly email | `setupPhase6` |
| `Phase7.gs` | 7 | Market tab (EGX30 + EGX70, 103 stocks), Islamic filter, purification, dividends, sector tip, Yahoo backup | `setupPhase7` |
| `Phase8.gs` | 8 | My plan: emergency fund, goals (car), mix, funds & gold, affordability, subscriptions & recurring bills, inflation, projection | `setupPhase8` |
| `Phase9.gs` | 9 | Live prices during the trading day + EODHD call budget: `livePriceTick` (15-min trigger), `liveRefresh_`, `livePlan_`, `liveGrid_`, `liveDue_`, `liveNextText_`, `liveQuotes_`, `liveInfo_` (for the app), `liveRefreshIfOpen_` (manual button), `liveCatchUp_` (weekend), `testLiveMath`. All names start with `live…` / `LIVE_P9` | `setupPhase9` |
| `Phase10.gs` | 10 | The technical analyst. All names start with `ta…` / `tech…` / `TA`. Indicators as series (`taSma_`, `taEma_`, `taRsi_`, `taAtr_`, `taMacd_`, `taAdx_`, `taStoch_`, `taBoll_`, `taObv_`, `taCmf_`, pivots, divergences, candles); `taAnalyse_` (setup, trade plan, turnaround signs, past-signal backtest `taBacktest_`); `taFinish_` (short/long checklists → scores → grades A–F, long cap `taLongCap_`, confidence, liquidity, stage 2); ceilings/floors `taCeilings_` / `taFloors_` (pivots + averages + 10-day high/low); 🔭 next-sessions outlook `taOutlook_` (lean `taNearScore_`, ATR ranges, pivot points, track record) stored as `outlook` in the details JSON; `taNotes_` / `taNoteList_` (data-date and technical-only notes on every analysis); `taMood_` (breadth + EGX30); `techAdvice_` (called at the end of Phase 5 `buildAdvice_` → `advice.tech`: holdings' actions via `taHoldingDecision_`, ideas short/turn/long); `techBlocks_` (text blocks for the Analysis tab, email and app); `writeScannerTab_` / `techReadScanner_` / `techDetail_` (Scanner tab, col W = details JSON for the app); `techScores_` (0–100 score for the withdrawal plan, used by Phase 5 `latestScores_`); `techScanNow_` (Yahoo last 5 days merged over the Prices history, not saved), `techScanAuto_`, `techScan` (trigger), `scanStocksNow` (menu), **analyse any stock:** `taShortOk_` / `taLongOk_` (idea rules shared with `techAdvice_`), `TA_VERDICT`, `taVerdict_`, `taVerdictFromDetail_`, `taStockNames_`, `taFindStock_`, `techAnalyseOne_` (scan result if present, else 2 years of Yahoo + saved prices, analysed on the spot), `testTechMath` | `setupPhase10` |
| `App.gs` | App 1–2 | Web app server: `doGet`, `showAppLink`; page calls `webAppData` (incl. Home card order), `webAppSave` (incl. Stock trade + sell check + portfolio refresh), `webAppSaveLimit`, `webAppAddOption`, `webAppSaveLayout` (Home order in UserProperties `MY_MONEY_HOME_ORDER`), `webAppStocks` (reads Portfolio + Analysis tabs), `webAppWithdrawPlan` (uses Phase4 `planWithdrawalSteps_`), `webAppPlan` (read-only: Phase 8 `planData_` + Phase 6 `coachData_`, each in try/catch; returns `problem` text if one fails), `webAppAfford` (Phase 8 `affordCheck_`, writes nothing). `webAppSave` retries once after `syncFormLists_` when a choice is missing (`e.missingChoice`) and returns `pending: true` if the row did not reach Entries in time. All names start with `webApp…`; `webAppEnglish_` strips Arabic from text shown in the app. **App 4:** `webAppPrepareEntry_` + `webAppTradeTotal_` (trade Amount = shares × price ∓ fees, piasters, fees < 5%); `webAppBuildWithRepair_` (missing choice → `syncFormLists_` + `addStockTradeSection_(ss, form)` for trades, retry once); `webAppStocks` recalculates (`refreshPortfolio_`) then `webAppStocksRead_` adds `prices` freshness (`webAppPriceFreshness_` vs `latestTradingDay_`) and `holding.stale`; `webAppUpdatePrices` (runs `runPriceUpdate_`); `webAppEntries(month)`, `webAppEditEntry`, `webAppDeleteEntry` (row + timestamp check under a lock, log on hidden tab "Deleted & changed entries", delete shifts the `LAST_REPORTED_TRADE_ROW` bookmark). **Phase 10:** `webAppStocksRead_` adds `scan` (`techReadScanner_`) and `holding.tech` (that stock's Scanner row); `webAppScanNow` (runs `techScanAuto_`); `webAppStockDetail(code)` (now `techAnalyseOne_`, works for any stock); `webAppAnalyseStock(query)`; `webAppStocksRead_` adds `names` (for suggestions); `webAppFillEmptyDates_` (run at the start of `webAppData`; pure part `webAppEmptyDates_`: empty Entries Date cells get the timestamp's day in the column's format); app saves always write the Date answer. `webAppPriceCheck(extraCode)`, `webAppPriceCheckEodhd({code, date})`, `webAppFixPrice({code, date, price})` | Deploy as Web app (no setup function) |
| `AppPage.html` | App 1–4, 10 | The phone screen (HTML file named exactly `AppPage`; it can't be `App` because the script file already uses that name), English only: Home (cards arrangeable with ↑/↓; Latest entries by date, tappable; 📋 See all entries), Add (incl. 📈 Stock buy/sell: shares, price, optional fees, live total — no total box), Limits, Stocks (price freshness + 🔄 Update prices now, holdings with Short/Long grade chips and 🔍 Why?, P/L, vs EGX30, 🔍 Technical analyst card, "Need cash from Thndr?"), Stocks → Scanner (view `scanner`, filter chips) and Stocks → stock detail (view `detail`, `state.detailCode` kept in the history state; SVG chart of price + 20/50-day averages + stop/target lines, plan, checklists, levels, indicators), Stocks → 🔎 Analyse a stock (input + datalist; choices chips; opens the detail view with the 🧭 What should I do? card) and Stocks → ✔️ Check my prices (view `check`: per-stock saved close/source/match, Mubasher link, EODHD check, Correct this price), Plan (coach, tips, next pound, emergency fund, goals, mix, subscriptions, inflation, "Can I afford it?"), All entries (by month) and Change this entry (save / delete). Screen changes go through `go()`/`goBack()` and `google.script.history` so the phone's Back button works. Auto re-reads the data (on return to the app after 3 s, every 30 s while open, opening Home/Limits; never while typing/arranging/editing); Stocks re-reads when Entries row count changes or after 60 s; after a slow save it re-reads every 3 s (max ~1 min) until `data.rows` reaches the `waitFor` row returned by `webAppSave`; header shows "Updated HH:MM" and "↻ Update" | — |

## Web app ("My Money")
- Deploy: Apps Script → Deploy → New deployment → Web app; **Execute as: User accessing the web app**; **Who has access: Anyone with Google account**. The /exec link is shown by Finance → Open my app (link).
- After editing App.gs/AppPage.html: Deploy → Manage deployments → ✏️ → Version: New version → Deploy (same link).
- Each user needs Editor access to the sheet and the form. First open shows Google's "unverified app" screen (Advanced → Go to).
- Reads only existing sheet results: Accounts (F balances), Portfolio B5–B13, Budgets rows 6–15 / B18–B25 / A28:A43, Credit card B4–B17, Valu B2–B3 + rows 6–26, Calc rows for spending totals (Sunday-start weeks, piasters).
- Saves: entries via the form (choices checked against the form's own list; today = no date answer; future dates rejected; waits up to about 17 s for the new Entries row under a script lock; a missing choice → update the form lists and retry once). Limits write Budgets A–C (max 10 rows). New categories → Lists A; new usual items → Lists D–G; then `syncFormLists_` on the app's form.
- Safety: page text is set with textContent (no HTML injection); names may not start with = + - @; amounts are whole piasters with a maximum.

## Tabs
- Start here, Accounts, Lists, Entries, Deleted & changed entries (hidden; created by the app's change/delete)
- Dashboard, Calc (hidden), Credit card, Valu, Planned
- Budgets
- Stocks, Portfolio, Prices, Portfolio history
- Analysis, Market, Scanner (Phase 10: every stock graded; rows tagged Mine / Short idea / Turnaround / Long idea; column W hidden = details for the app)
- Monthly review, Coach, Snapshots
- My plan

Yellow cells = the user types; other cells are automatic.

## Menus
- **Finance:** Set up / repair; Update form lists; Show my form link; Check & fix form link (`fixFormLink`: keeps the form linked to Entries, copies stray "Form Responses" rows into Entries by column title without duplicates, closes the stray form, hides the old tab as "Old responses (copied)"); Open my app (link) (`showAppLink`, only when App.gs is installed).
- **Form lists (Setup.gs):** `updateFormLists` updates every form from `financeForms_` (the form linked to Entries first, then the FORM_ID form if different) through `syncFormLists_(ss, form, isMain)`; `getExistingForm_` prefers the linked form (`linkedForm_`), then FORM_ID (`formFromProperty_`); `financeSpreadsheet_` = active sheet or the SPREADSHEET_ID property.
- **Form safety (Setup.gs):** `getExistingForm_` retries 3×; `getOrCreateForm_` adopts the form already linked to Entries and never silently creates a second form if the saved form can't be opened.
- **Finance tools:** Send today's summary email now; Update form lists + quick links; Refresh calendar reminders; Rebuild Phase 2 + 3 tabs; Update monthly review + coach; Email me the monthly review now; Back up now; Update my plan now; self-tests.
- **Investments:** Update prices now; Recalculate portfolio; Test price connection; Update live prices now (trading hours) and Run the live price self-test (Phase 9); Run market analysis now; Send me the weekly outlook now; Update the Market list now; Scan all stocks now (technical analyst) and Run the technical analyst self-test (Phase 10); self-tests.

## Schedule (Cairo time, on Google's servers)

| When | Job |
|---|---|
| Every 15 min (Phase 9 `livePriceTick`; exits at once outside 10:00–18:00) | Trading days: live prices for held stocks at 10:30, 11:00 … 14:00 and 14:45 (Yahoo free first; EODHD only for the rest, per `livePlan_`: keeps 1 + 2×(held stocks) calls for 18:00 and one manual press, then shares the rest equally per stock, spread evenly over the 9 times). Fri/Sat/holidays: catch-up at 11:00 and 17:00 (`loadPrices_` without probe + portfolio + analysis, no alert emails). |
| About 18:00, Sun–Thu (trading days) | Load prices (EODHD first, then Yahoo backup). If missing, retry every 2 hours (≈20:00, 22:00). Then the analysis runs (incl. the Phase 10 final analysis → Scanner tab) and alerts are sent. |
| 12:30 and 15:00, trading days (Phase 10 `techScan`) | Technical scan of every stock with free Yahoo prices (last 5 days merged over the Prices history, not saved): 12:30 = provisional live scan (no alert emails), 15:00 = after-the-close scan (alerts on). Rewrites Analysis + Scanner tabs. |
| 22:00 daily | Scheduler books the exact 23:00 report |
| 23:00 daily (±1–2 min) | **Daily report email** (every day, weekend included) |
| About 23:00 daily | Nightly job: plan refresh, snapshot, Drive backup ("My Finance backups", keeps 30) |
| Saturday 10:00 | Weekly outlook email |
| 1st of month 09:00 | Monthly review email |
| 09:00 | Calendar reminders: card and Valu (5 days and 1 day before), subscriptions (3 days before) |

## Key settings and where they are
- `EODHD_API_KEY`, `PRICE_PROVIDER`, `BACKUP_PRICE_PROVIDER`, `INDEX_SYMBOL`: Apps Script → Project Settings → Script properties (never in the sheet).
- Risk settings: Analysis tab, rows 6–10 (risk, max share, fee, big move, quick-win risk).
- Budgets: Budgets tab, rows 6–15.
- Usual items: Lists tab, columns D–H.
- Your own stop/target: Stocks tab, columns O and P.
- "My price": Stocks tab column G — only used for a stock with no automatic price yet (the newest automatic close always wins).
- Withdrawal helper: Portfolio tab "NEED CASH FROM THNDR?", cell B33.
- Saving goal and need/want categories: Coach tab.
- Goals, funds and gold, subscriptions: My plan tab.

## Calc columns
A date, B type, C amount, D category, E paid with, F from, G to, I must-have, J main category, K recurring bill (written by Phase 8).

## Data sources
- **EODHD** free plan: 20 calls a day (reset 02:00 Cairo) and 1 year of history. It covers EGX tickers (`.EGX`) and the EGX30 index. Every stock costs 1 call per request (end-of-day and live alike, even with several stocks in one request); bulk downloads cost 100 calls, so none on the free plan.
- **Live prices (Phase 9):** Yahoo chart `meta.regularMarketPrice` (`.CA`, about 15 min delayed) first; EODHD `real-time/{CODE}.EGX?s=…` for the rest. Stored in script properties `LIVE_PRICES` (today only) and `LIVE_STATE` (last update, source, slots used, `eodhdOff` when refused). Used by `refreshPortfolio_` (Portfolio "Price date" column shows "live HH:mm") until today's closing price loads.
- **Yahoo** chart endpoint (`.CA`): unofficial backup with no key; it may stop at any time.
- GOOGLEFINANCE: EGX is not supported (tested: #N/A).
- oanor: only 50 free calls in total (not per day; paid from about €24/month), so not used. Its quote/screener can return many EGX stocks in one call — the best paid option if ever needed.
- Twelve Data: lists EGX (XCAI) but Egyptian stocks need the Pro plan (checked 2026-12-27 via its stocks list: access "Pro"), so not free.
- Alpha Vantage (25/day), Financial Modeling Prep, Finnhub, Marketstack: free tiers focus on US markets or are too small; no verified free EGX coverage.
- borsa: a self-hosted wrapper that needs a computer that stays on, so not used.
- Thndr: no public API, so trades are entered manually.

## How to install or update (summary; full steps in the User Guide)
1. Replace or add the changed `.gs` files in Apps Script (keep the file names). **Never paste the same file twice**, because that causes "already declared" errors.
2. Run the phase's `setupPhaseN` once and allow the permissions.
3. Reload the sheet.
4. Run the self-tests from the menus.

## Testing method (for the assistant)
- `python -m pip install esprima mini-racer`.
- Concatenate the files in order, then stub Utilities, PropertiesService, SpreadsheetApp and `notify_`.
- Run `testPortfolioMath`, `testAdvisorMath`, `testCoachMath`, `testMarketMath`, `testPlanMath`, `testLiveMath` and `testTechMath`. Expect 0 failures.
- Phase 10 full chain: replace the sheet readers (`readStocks_`, `readPrices_`, `readTrades_`, `readOwnLevels_`, `readAnalysisSettings_`, `marketInfo_`, `dividendsByCode_`, `readHolidays_`) with fake data (≈30 random-walk stocks of 300 trading days), use fake sheets whose ranges accept any formatting call, then run `buildAdvice_` → `writeAnalysisTab_` → `analysisEmailSection_` → `writeScannerTab_` → `techReadScanner_` / `techDetail_`, and check for "undefined"/"NaN" in the output.
- Also check that no global name is declared in two files (parse every `.gs` with esprima).
- App screens: copy AppPage.html into a temp file with a stub `google.script.run` / `google.script.history` and fake data, open it as file:/// at phone width (390 px).
- Uninstall the packages and delete the temp files afterwards.

## Known gotchas
- Phase 2's `buildCalcTab_` clears Calc column K, so Phase 3 and Phase 8 rewrite it after a rebuild.
- The form has **no login restriction** (personal accounts can't require login through the script), so keep the links private.
- Deleting rows in Entries shifts the trade `seq` numbers used for "trades since last report" (the app's Delete corrects the bookmark; deleting directly in the sheet does not).
- Calc row i = Entries row i, so the app's entry row numbers come straight from Calc.
- Apps Script time triggers can be 1–2 minutes late.
- A Phase 10 scan reads ~100 stocks from Yahoo in batches of 25 (`UrlFetchApp.fetchAll`) and must finish inside Apps Script's 6-minute limit; the past-signal backtest runs only for stocks with a setup today to keep it fast.
- Yahoo has little EGX30 (`^CASE30`) history, so the scan only adds today's index bar on top of the Prices history; without index history the strength comparisons use the median stock instead of EGX30.
- Formula text must not start with "=" inside explanation cells.
