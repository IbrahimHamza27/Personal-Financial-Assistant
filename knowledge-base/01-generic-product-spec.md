# 01 — Generic product spec (for any user)

This describes **what** the app does, not **whose** money it is. Words in *italics with "e.g."* are examples from the first user. In a multi-user app each of them is a setting.

## 1. Purpose
A private personal-finance assistant that:
- logs spending and income in under 10 seconds from a phone,
- shows the whole financial picture on one dashboard (phone and computer),
- tracks debts (credit cards, installment plans, loans),
- tracks a stock portfolio with daily market analysis and educational advice,
- coaches the user on budgets, saving and goals,
- emails a daily report.

## 2. Configurable building blocks ("providers")

| Concept | What it means | Settings per user | First user's example |
|---|---|---|---|
| Currency and time zone | All money and dates | currency code, minor unit (piasters, cents), time zone | EGP, Africa/Cairo |
| **Money accounts** | Places that hold money | name, kind (asset or debt), opening balance | Cash, Bank (debit card), Thndr cash, Funds & gold |
| **Payment channels** | How an expense is paid | list | Cash, Debit card, Credit card |
| **Investment hub / broker** | Where salary lands and stocks are held | name, market, fees, settlement days | Thndr (EGX), T+2 |
| **Credit card(s)** | Revolving debt | limit, statement day, due day, safe-usage % (default 30%) | 1 card |
| **Installment plan(s) (BNPL)** | Fixed monthly debt | provider name, amount, number of months, first date, due window | Valu, 21 months |
| **Loans** | Money borrowed, owed back | lender, amount | "Loans I owe" |
| Income sources | Editable list | names | Salary, Gift from parents, Bonus, Refund, Dividend, Other |
| Categories | Editable list | names, need/want flag | Food & groceries, Eating out, Transport… |
| **Usual items** | Things bought often, under a category | item, category, usual amount and channel (optional) | "Eating out › Company restaurant" |
| Recurring bills / subscriptions | Bills that renew | name, amount, every (month / 3 months / year), next date, keep/review/cancel | Internet |
| Budgets | Limits | name (all spending, category or item), period (weekly/monthly), amount | weekly and monthly totals |
| Stock market | Exchange and trading days | exchange, trading days, hours, holidays, index | EGX, Sun–Thu, EGX30 / EGX70 |
| Market-data provider | Prices | provider, API key, call limit, backup provider | EODHD (main) and Yahoo (unofficial backup) |
| **Investment filter** | Which stocks or products can be suggested | none / exclude list / Shariah filter, with purification % | Shariah: no conventional banks or tobacco |
| Report | Daily email | time, language(s), channel | 23:00, English + Arabic, own email |
| Risk settings | Advice sizing | risk per trade, quick-win risk, max share of one stock, big-move alert, fee | see personal profile |
| Goals | Saving targets | name, min/max amount, months, priority | e.g. a car |
| Target mix | Long-term split | stocks / money-market fund / gold %, rebalance band | |

## 3. Features (all built in version 1)

### F1 — Quick entry
- One form with these types: **Expense, Income, Transfer, Loan received, Stock trade**.
- Order of fields: amount → type → channel/source → category → save. The date defaults to today.
- A "**Must-have / urgent**" tick: the expense counts in totals but not against budget limits.
- Usual items appear as "Category › Item". Each has a ⚡ prefilled quick link where the user types only the amount.
- New categories, items and budgets can be added by typing a name in the sheet; the form updates itself.
- **App screens (web app):** the same quick entry inside an app-like page (Home with cards each user can reorder, Add incl. stock buy/sell, Limits, Stocks with a "need cash from my broker" plan, Plan with coach tips, goals, emergency fund, mix, subscriptions and a "Can I afford it?" check), installable to the phone's Home screen. After saving, it shows what is left this week / month. Categories, usual items and limits can be added from the app; the entry form's lists update themselves. The app refreshes its numbers by itself, so entries made elsewhere appear without pressing anything. Several people (e.g. the user's second account) can use it if the data is shared with them. Stock trades are typed as shares × price (+ optional broker fees); the total is computed, never typed. The user can see how fresh stock prices are and update them; the newest automatic price always beats a manual one. All entries can be listed by month and changed or deleted (a copy of the old entry is always kept). The phone's Back button moves between screens.

### F2 — Dashboard
- Net worth (including stocks, funds and gold), balance per account, and this week / this month spending.
- Income vs expense, spending by category and by channel.
- Credit card status, installment-plan progress, and dues in the next 30 days.
- Readable on a phone.

### F3 — Credit card
- Limit, owed, available = limit − owed, usage %.
- Statement and due dates; statement amounts are entered by the user.
- A warning above the safe-usage % and when the due date is within 5 days.

### F4 — Installment plan (generic BNPL)
- The schedule is generated automatically (N months), each month marked paid or unpaid, with the total left and months left.

### F5 — Planned purchases (wishlist)
- Price, priority and urgency. Planned money is reserved before "money you could invest".

### F6 — Budgets, limits and warnings
- Weekly, monthly and per-category/per-item limits, each showing spent, left, % used, days left and allowed per day.
- Warnings at 50% / 80% / 100%.
- Credit card usage above the safe %, and card or installment due within 5 days.
- "Cash won't cover dues" warning.
- Every normal expense counts in **both** the weekly and the monthly totals.
- Recurring bills count in **monthly** limits only, never weekly.
- Calendar reminders: card and installment due dates 5 days and 1 day before; subscriptions 3 days before.

### F7 — Daily report email
- Sent every day at a fixed time, including weekends.
- Contents: today's entries, how each expense moved the weekly and monthly totals, budgets, recurring bills, dues, warnings, the stocks section and the dashboard as a PDF.
- On non-trading days the stocks part reuses the last trading day and says "based on market data of day X".

### F8 — Portfolio tracker
- Holdings are entered manually (no scraping of the broker): code, shares, average price, start date.
- Buy, sell and start-holding trades. Deposits and withdrawals are transfers.
- Average cost, realized and unrealized profit/loss, allocation per stock, a daily value history, and comparison with the market index.
- "Money you could invest now" = free cash minus dues, the rest of this month's budget and planned items.
- **Withdrawal helper:** "I need X". It uses broker cash first, then suggests selling the weakest-trend stock first, with the number of shares.
- Stock codes show English and local-language names.

### F9 — Market data agent (scheduled)
- Runs on the cloud on trading days after the close, retrying later if prices are missing. The user's computer can be off.
- The provider is behind an interface (swappable). It respects call limits by refreshing the user's stocks and the index first, then rotating the rest.
- Covers a whole market list (e.g. the main index plus the mid-cap index) filtered by the investment filter.
- **Prices during the day:** on trading days the stocks the user holds get a delayed live price every 30 minutes (free source first, the keyed provider only within a call budget that always keeps the closing-price run safe). The user sees "last updated" and "next automatic update" and can update manually. On market-closed days the remaining calls catch up the rest of the list and refresh the analysis. Analysis always uses closing prices.

### F10 — Daily analysis and advice (educational)
- Market overview, index trend, and how each holding moved.
- Per holding: Hold / Consider adding / Consider reducing / Watch / Review, plus confidence (High / Medium / Low), stop-loss, target and reasoning.
- Indicators, each explained in plain words: trend, moving averages 20/50/200, RSI, support/resistance, volume, ATR, and strength vs the index.
- **Quick wins** (days to 4 weeks): breakout, bounce from support, oversold rebound, pullback in an uptrend. Each has a stop, a target with reward ≥ 2× risk, a "give up by" date, a position size and a comparison with the weakest holding.
- **Longer-term ideas** (1–12 months): up to 3, always shown, each with a switch analysis ("is this better than what I own?").
- A performance review: win/loss, what worked, and tips.
- Alerts: stop-loss hit, target reached, big daily move.
- A weekly outlook email.
- Bilingual (English and the user's language), with a disclaimer that this is analysis, not licensed advice, and never a certainty.
- Never suggests investing money needed for dues.

### F10b — Technical analyst (educational)
- Scans every stock in the market list (main index + second index) a few times a day with free delayed prices, plus a final run on the official closing prices.
- Two grades per stock, A–F: **short-term** (days to 4 weeks; momentum checklist: EMA20, MACD, RSI, Stochastic, ADX, money flow, OBV, room to the nearest ceiling — resistance, a moving average above the price or the 10-day high — 1-month strength, market mood, candle pattern, which needs above-usual volume to count) and **long-term** (months; trend checklist: 200-day average, 50/200 cross — neutral when the 50-day is falling — 200-day slope, distance from the 1-year high/low, 6-month strength, strength rank, swings, 3-month OBV — neutral when the price fell over 5% — liquidity; capped at C when the stock is below its 200-day average and stepping down). Every check shows ✅/❌/➖ with its real number.
- **Next sessions (1 day – 2 weeks):** a lean (up / sideways / down from 5 very-short signals), the usual price range for 1, 5 and 10 sessions (from ATR, a range not a prediction), next-session pivot levels, "close above / below" scenarios and the lean's track record on that stock vs all days.
- Every analysis states its limits: technical only (no company results or news) and a warning when a newer closing price should exist but is not loaded yet.
- Setups that create a short-term idea: breakout, squeeze, pullback, bounce, MACD cross, turnaround (7 early "turning" signs; half size). Each idea has entry, stop-loss, two targets, reward/risk, give-up date, size from the user's risk rule, "past signals" on that stock (information only) and a switch check vs the weakest holding.
- Long-term ideas: strong long grade, healthy uptrend ("stage 2"), near the 1-year high, top 20% strength, liquid.
- Market mood (share of stocks above their 50-day average + index trend): a bad mood makes the rules stricter and halves the risk.
- Each holding gets an action: Sell / Take some profit / Reduce / Buy more / Hold — raise your stop / Hold, with the reason.
- A Scanner list of every stock, filters (Mine, Short, Turnaround, Long, All) and a detail screen with a chart, plan and checklists.
- **Analyse any stock:** type a code or part of a name (any stock, owned or not) → chart, grades and a "What should I do?" verdict using the same rules as the daily ideas.
- **Check my prices:** each saved closing price with its date and source, compared with a second free source (match within 0.5% — shown as a "second opinion", never as official), a link to a public quote page (e.g. Mubasher), an optional check with the main provider, an "It matches the official close" button (the user's confirmation marks the price ✅ confirmed official) and a manual "correct this price" with the official close.
- The faith filter (F11) and the liquidity rule apply to every idea.

### F11 — Faith filter (optional)
- Excluded sectors, allowed exceptions (e.g. Islamic banks), and a purification % per stock, applied to the dividends received.

### F12 — Monthly review and coach
- Where the money went, compared with last month and the 3-month average.
- Unusual spending (default +30%), the biggest expenses, budgets kept or broken, and a needs / wants / savings split (50/30/20).
- Coach tips from the user's own data in both languages: credit card in full, emergency fund, saving before investing, small cash leaks, and more.
- A monthly email on the 1st.

### F13 — Plan and consultant
- Where the next unit of money goes: emergency fund first, then goals by priority, then the target mix.
- Goals with the amount needed per month and their status. For the top goal, options A–F with numbers (wait, cheaper, financing, etc.).
- A "Can I afford it?" check (pay now, card in full, or installments).
- Funds and gold holdings, and a subscriptions review.
- Real return after inflation, and a net-worth projection.

### F14 — Backups
- A nightly copy to the user's own cloud drive (spreadsheet values, .xlsx and CSV). The last 30 are kept.

## 4. Non-functional requirements
- **Privacy:** private to the user; no public exposure without login; no secrets in code (keys in secure properties or `.env`).
- **Money:** stored as whole numbers in the minor unit (piasters/cents) for calculations, never floating point.
- **Honesty:** never invent numbers; label estimates; give confidence levels, not certainties.
- **Beginner-friendly:** plain language, a glossary, and click-by-click setup.
- **Bilingual output** where configured.
- **Works with the device off:** scheduled jobs run in the cloud.
- **Tested:** self-tests for the money, portfolio, advisor, coach, market and plan calculations.

## 4b. Product tiers and stock data (for the multi-user app; decided 2026-12-24, prices TBD)

| Tier | Features | Stock data |
|---|---|---|
| **Free** | F1–F7, F12 basics: entry, dashboard, cards, installment plans, budgets, daily report, simple analysis | Not needed. If the user enables stocks, they paste their own free data key. |
| **Paid** | F8–F11, F13 and advanced coach: portfolio, daily market analysis, quick wins, ideas, consultant, plan | Choice per user: **(A) own free key** (in-app step-by-step guide + a "Data key" settings field) or **(B) licensed data supplied by the app owner** (included in the paid price) |

Rules:
- Data keys are stored encrypted per user and never shown in logs.
- The app falls back gracefully when a user's free key hits its daily limit.
- Option B requires the owner to hold a commercial/redistribution licence from the data vendor.
- Paid advice to the public may need an FRA licence in Egypt, so it is framed as an educational tool until legal advice is received.
- A privacy policy is required (Egypt Personal Data Protection Law 151/2020).
- Payments go through an Egyptian payment gateway (e.g. Paymob, Fawry; to be chosen); this needs a registered business.

## 5. Out of scope (by design)
- Scraping or reverse-engineering a broker app, or asking for broker passwords.
- Automatic trading.
- Zakat calculator (first user's choice; could be an optional module for others).
- Real-time (tick-by-tick) prices. Delayed live prices (~15 min) exist only for the user's holdings; the analysis uses closing prices.
