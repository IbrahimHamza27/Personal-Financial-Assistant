# 03 — Data model and money rules (generic)

These rules are the "heart" of the app. Any future version (phone app, laptop app, multi-user) must keep them exactly, and the self-tests protect them.

## Entities

| Entity | Key fields | Notes |
|---|---|---|
| **User** | id, name, currency, minor unit, time zone, languages, report time | Multi-user app only |
| **Account** | id, user, name, kind (`asset` / `debt`), type (cash, bank, broker cash, credit card, installment plan, loan, funds & gold), opening balance | Balance is always **calculated**, never typed (except the opening balance) |
| **Category** | name, need/want, active | Editable list |
| **Usual item** | name, category, usual amount?, usual channel? | Shown as "Category › Item" |
| **Income source** | name | Salary, Gift, Bonus, Refund, Dividend, Other |
| **Transaction** | date (always filled: the day picked, or the day it was logged), type, amount, category/item, channel (paid with), from-account, to-account, source, lender, must-have flag, note | One row per entry |
| **Stock trade** | date, side (Buy / Sell / Start holding), code, shares, price, total amount, fees | Moves money between broker cash and shares |
| **Holding** (calculated) | code, shares, average cost, realized P/L | Built by replaying trades in order |
| **Price bar** | code, date, open, high, low, close, volume, source | Daily |
| **Live quote** | code, price, previous close, time, day, source | Today only; replaced by the day's closing bar once it loads |
| **Market list entry** | code, name (en/local), index, sector, filter flag, included?, purification % | |
| **Budget** | name (All spending / category / item), period (weekly, monthly), limit | |
| **Recurring bill** | name, amount, every, next date, paid with, keep/review/cancel, form key | |
| **Credit card** | account, limit, statement day, due day, statement amounts | |
| **Installment plan** | account, provider, monthly amount, months, first date, due window, paid flags | |
| **Planned purchase** | name, price, priority, urgency, done | |
| **Goal** | name, min, max, months, priority, saved | |
| **Fund / gold holding** | type, name, units or grams, value, purpose (emergency / goal / long-term) | |
| **Settings** | risk %, quick-win risk %, max share, big move %, fee %, unusual %, saving goal, target mix, inflation, yields | Per user |
| **Snapshot** | date, net worth, portfolio value, etc. | Nightly history |

## Transaction types and their effect

| Type | Money in | Money out | Counts as income? | Counts as spending? |
|---|---|---|---|---|
| Expense | — | channel account (cash / bank / credit card increases debt) | No | **Yes** |
| Income | destination account | — | **Yes** | No |
| Transfer | to-account | from-account | **No** | **No** |
| Loan received | destination account | "Loans I owe" debt increases | **No** | No |
| Stock trade Buy | shares | broker cash | No | No |
| Stock trade Sell | broker cash | shares | No (profit is tracked as realized P/L) | No |
| Start holding | shares (opening position) | — | No | No |

Paying a debt (credit card, installment, loan) is a **Transfer** to that debt account, so it lowers the debt. It is never extra spending: the card purchases were already counted as spending.

## Balance formulas
- Asset account: `balance = opening + money in − money out`
- Debt account: `balance = opening + money out (new debt) − money in (payments)`
- Net worth = assets − debts + stock market value + funds and gold value

## Budget rules
1. A normal expense counts in **every** matching budget: All spending (weekly and monthly), its category, and its item.
2. An item counts in its main category's budget ("Eating out › Company restaurant" counts in Eating out).
3. **Must-have / urgent** expenses count in totals but **not** in limits.
4. **Recurring bills** count in **monthly** limits only, never weekly.
5. Week = Sunday–Saturday (local); month = calendar month.
6. Warning levels: 50%, 80%, 100%.

## Saving and coach rules
- Saved = income − spending − installments (installment plan and loan repayments).
- Credit card payments are not subtracted (the purchases were already counted).
- Unusual = a category at least 30% and at least 300 above its 3-month average.

## Portfolio rules
- Average cost includes fees. A sell keeps the average and realizes the profit: `(sell price − avg) × shares − fees`.
- Withdrawal plan: broker cash first, then sell starting from the lowest technical score (0–100, the average of the short- and long-term grades from the technical analyst, read from the Scanner tab or calculated on the spot if a stock is missing there). Shares are rounded up to cover the amount after fees, with settlement T+N noted.
- Technical grades: score = weighted share of checks passed (✅ = full weight, ➖ neutral (no clear signal or not enough data) = half, ❌ = 0), rounded to 0–100; A ≥ 80, B 65–79, C 50–64, D 35–49, F < 35. Prices from a Yahoo scan are used only for that analysis and are never saved as official closing prices.
- Price bar source: the provider that saved it (e.g. EODHD, Yahoo) or "You (official)" when the user corrected it or confirmed it matches the official close (= "confirmed official"; automatic loads never overwrite it). Price check: a saved close "matches" (second opinion only, not official) a second source when they differ by at most 0.5% for the same date. A user correction changes close (and high/low if needed, keeping the adjusted-close ratio); a missing day can be added only for the latest trading day.
- "What should I do?" for any stock: no data → excluded by the filter → old prices (more than 7 days behind the market) → short-term idea rules → long-term idea rules → too little trading → Watch (a grade ≥ 65) → Avoid (both < 50) → Wait.
- Free money ("could invest now") = broker cash + cash/bank − dues (card + installment) − the rest of this month's budget − planned purchases. It is never negative.

## Advice rules (educational)
- Hold / Add / Reduce comes from a score built from trend, moving averages, RSI, volume, support/resistance and strength vs the index, plus a confidence level.
- Position size = (total × risk %) ÷ (price − stop), capped by the max share and by free money.
- Quick-win setups need reward ≥ 2× risk, risk ≤ 10% of the price, the stop at least 1 ATR away, and a 28-day give-up date.
- A switch is "better" only if the current holding is weak (score ≤ 0), the new idea is not Low confidence, and its upside beats the holding's after 2× fees.
- Never use money needed for dues; always add a disclaimer; never claim certainty.

## Money storage
- All calculations use **whole minor units** (piasters). Rounding happens only on display.
- In a database: `INTEGER amount_minor` + currency, or `DECIMAL(14,2)`. Never `FLOAT`.
