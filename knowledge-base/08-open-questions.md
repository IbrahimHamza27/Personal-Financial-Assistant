# 08 — Open questions and to-dos

Tick an item and move it to the changelog when it is answered.

## Waiting for Ibrahim
- [ ] Install the **analysis update (stricter grades + 🔭 Next sessions)**: replace Phase10.gs and AppPage, deploy a new version, then tap Stocks → 🔍 Scan all stocks now (scanned stocks get the new card after a scan). Re-analyse PHAR and compare again.
- [ ] Open: should the app read company results (profit growth) one day? There is no free reliable EGX source known; for now it only reminds you to check results yourself.
- [ ] Install the **date fix** (App.gs only, deploy a new version) and confirm: a new expense from the app shows its date in Entries, and the old empty Date cells fill as soon as the app is opened. If a date picked in the app still comes out empty or wrong, send a screenshot of the Entries row.
- [ ] Install the new **Setup.gs** (Code.gs), run **Finance → Check & fix form link**, update the phone shortcut, and add the second email as a responder.
- [x] Approve the in-app screens plan (approved 2026-12-25; second account should also open the app).
- [ ] Install **App steps 1 + 2 + 3 and the 2026-12-26 fixes** (Setup.gs in Code.gs, Phase4.gs, App.gs, HTML file AppPage; deploy a new version), share the sheet + form as Editor with the second account, add the link to both phones' Home screens, and confirm it works (Home arrange, Add → Stock, Stocks screen, "Need cash from Thndr?", Plan screen, "Hanging out" saves, entries from the Google Form show up by themselves).
- [x] Build **App step 2** (Stocks + withdraw helper, arrange Home, English only) — written 2026-12-25.
- [x] Build **App step 3** (Plan & coach screen) — written 2026-12-26.
- [ ] Confirm the real cause of the "not an option" error is gone after installing (assumed: the old saved form was not the one linked to Entries, or the lists were never updated).
- [ ] Install **App step 4 (2026-12-27 fixes)**: replace Code.gs (Setup.gs), Phase4.gs, Phase5.gs, App.gs, AppPage; deploy a new version; run Finance → Update form lists once. Then confirm: selling from the app works; a sell in the Google Form changes the shares in the app; prices update (Stocks → 🔄 Update prices now); Back button; change/delete an entry.
- [ ] Install **Phase 10 (technical analyst)**: add the new file Phase10.gs; replace Phase4.gs, Phase5.gs, App.gs and AppPage; run **setupPhase10** once; deploy a new version. Then confirm: the Scanner tab fills, the app's Stocks screen shows grade chips and the 🔍 Technical analyst card, and the daily email shows the new short / turnaround / long sections.
- [ ] Install **Analyse a stock + Check my prices** (same files as Phase 10: Phase4.gs, Phase10.gs, App.gs, AppPage; deploy a new version). Then: Stocks → 🔎 Analyse a stock → type e.g. "SWDY"; Stocks → ✔️ Check my prices after 18:00 or on Friday, compare with Mubasher or egx.com.eg, then tap "It matches the official close" (or correct the price).
- [ ] Install the **2026-12-27 sell + price-budget fixes** (replace Phase4.gs, Phase9.gs, App.gs; deploy a new version). Then confirm selling from the app works and that, on a trading day, prices for your stocks arrive in the evening without "20/20 calls used" before 18:00.
- [ ] Unknown: has **setupPhase9** been run (15-minute live price trigger)? Without it there are no live prices during the day.
- [ ] Unknown: at what time EODHD publishes the EGX daily close (assumed by 18:00–22:00).
- [ ] Assumption: renaming a linked form question also renames its column in Entries (the code accepts near-match titles anyway).
- [ ] Confirm: does the Mubasher stock page show the same close as the EGX website (official closing-auction price)? If not, use the EGX website for the check.
- [ ] Unknown: at what time Yahoo publishes the day's EGX daily close (assumed by ~18:00); before that the check may say "Yahoo has no price for that day".
- [ ] Unknown: does Yahoo's 2-year history exist for every EGX code? If not, "Analyse a stock" uses only the saved prices (or says no prices found).
- [ ] Watch: if Yahoo and the official close often differ by more than 0.5% (closing auction vs last trade), raise the tolerance.
- [ ] Assumption to review: the liquidity rule (at least 1,000,000 EGP traded a day) — lower it if good small stocks are being left out.
- [ ] Watch: if the daily email gets too long, Gmail cuts it ("[Message clipped]  View entire message"); if that happens, shorten the analysis part of the email.
- [ ] Unknown: does Yahoo's 12:30 scan reach all ~100 stocks reliably? The scan says "got N of M"; missing stocks use the last saved closing prices.
- [ ] Unknown: does EGX30 history keep loading from EODHD? Without it the "strength vs market" checks compare with the median stock instead.
- [ ] Install **Phase 9 (live prices)**: add the new file Phase9.gs, replace Phase4.gs, App.gs and AppPage; run **setupPhase9** once; deploy a new version. Then confirm the Stocks screen shows "Prices updated …" and "Next automatic update …" on a trading day.
- [ ] Unknown: does the EODHD free plan give **live (delayed) EGX prices**? The code tries once and switches it off for the day if refused; Yahoo is tried first anyway.
- [ ] Ramadan hours (market closes 13:30): live updates after 13:30 just repeat the close — harmless with Yahoo; may add a Ramadan setting later.
- [ ] If Yahoo stops working for a long time: consider a paid EGX source (oanor from ~€24/month gives many stocks per call) — only with Ibrahim's OK, budget is $0.
- [ ] If prices still stay old after "Update prices now": check Investments → Test price connection (EODHD key and its 20 calls a day) and that the daily price trigger exists.
- [ ] Optional: clear old "My price" values on the Stocks tab (column G) — they are now only used for stocks with no automatic price.
- [ ] Confirm the phone's Back button works inside the Google web-app page on his phone (assumed from Google's documented history API; there is a fallback).
- [ ] **Internet bill:** next renewal date (type it on My plan → Subscriptions & recurring bills, "Next renewal" column).
- [ ] Confirm the install of **Phase 6, 7 and 8** and of the latest **23:00 / quick-wins** update (replace Phase3/5/6/8, run setupPhase3 → setupPhase5 → setupPhase8, reload).
- [ ] Confirm the first 23:00 daily email arrived.
- [ ] Check the Arabic stock names on the Stocks and Market tabs.
- [ ] Credit card: real statement amounts and minimum payment, entered each month.
- [ ] Valu opening balance: is it 21 × 7,220 = 151,620, or have some installments been paid?
- [ ] My plan settings that are optional: inflation %, money-market yield, murabaha rate.
- [ ] Ask for the full user-guide walkthrough when he's ready (the HTML guide exists).

## Known limits (tell users; may fix in the future app)
- The form has no login restriction, so anyone with the link can submit. Keep the links private.
- Prices during the day are about 15 minutes delayed and only for stocks you hold (Phase 9); everything else is end-of-day. EODHD gives 20 calls a day (1 call per stock, no "all stocks" call on the free plan); the Yahoo backup is unofficial.
- News is not read automatically.
- The technical analyst reads only prices and volume (no company results, news or valuation), so its grades describe the chart, not the business. Apps Script stops any run after 6 minutes, so the scan keeps the heavy "past signals" test to stocks with a setup today.
- Apps Script triggers can be 1–2 minutes late.
- Deleting Entries rows directly in the sheet shifts the trade sequence numbers (use the app's Delete instead; it corrects this).
- Purification % comes from egxbot.com (Dec 2026), which says it is "not a fatwa".

## Future decisions
- [x] App approach: 2 now → 4 later; budget $0 (2026-12-24).
- [ ] Back end for approach 4: Supabase + Cloudflare vs Firebase (Google).
- [ ] Prices of the paid tier; which features are free vs paid (draft in [01 §4b](01-generic-product-spec.md)).
- [ ] Get a commercial EODHD quote (or another licensed vendor) before offering paid option B.
- [ ] Payment gateway and business registration before charging users.
- [ ] Ask EODHD to confirm that "each user brings their own free key" is allowed.
- [ ] Legal check (FRA licence for advice to the public; privacy policy) before opening the app to others.
- The future app's platform and hosting (see [07](07-future-app-roadmap.md)).
- Whether to make zakat an optional module for other users (Ibrahim: no).
