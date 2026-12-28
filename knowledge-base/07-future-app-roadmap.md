# 07 — Future app roadmap (phone + laptop, and other users)

Goal: turn the Google Sheet version into a real app on the phone and the laptop. Later, let other people use it with **their own** providers (their broker, their BNPL, their cards) and nothing of Ibrahim's inside the code.

## Guiding rules
1. **Code is generic; people are data.** No provider name (Thndr, Valu), amount or date is written in the code. They are rows in a per-user settings table (see [01](01-generic-product-spec.md) section 2, and [02](02-personal-profile.md) for the first user's values).
2. Keep the money rules from [03-data-model.md](03-data-model.md) exactly, and port the self-tests first.
3. Keep the privacy rules: login required, data encrypted in transit, keys never in Git (`.env` or a secrets store), personal data never in a public repository.
4. **No Microsoft services for Ibrahim's personal setup** (his rule). Choose Google or neutral/open tools.
5. Move one feature at a time; the Sheet keeps working until the app replaces it.

**Progress (2026-12-25):** Approach 2 (Apps Script web app) started. Steps 1 (Home, Add, Limits) 2 (Stocks, stock trades, withdraw helper, arrangeable Home, English only) and 3 (Plan & coach, auto-refresh, self-fixing form lists; 2026-12-26) are written and tested. Step 4 (2026-12-27: computed trade totals, price freshness + update, Back button, change/delete entries with an audit log) too. In the future app, auto-refresh becomes live updates from the database and the form-list sync disappears (no Google Form); change/delete becomes a normal database update with an audit table (same rule: keep the old version). Phase 9 (2026-12-27) adds delayed live prices with a per-day call budget; in the future app this becomes a server job per provider key (one call budget per key), and a paid licensed feed could make it a real "all stocks" refresh. The screens' layout and the `webApp…` server functions are a draft of the future app's screens and API, so they can be reused when moving to approach 4. Phase 10 (2026-12-27) adds the technical analyst: its engine is plain JavaScript functions that take price bars and return grades, checklists and plans (no sheet access), so it can move unchanged to a server job in the future app (one scan per market, shared by all users, then each user's holdings and risk rule applied); the Scanner tab becomes a database table / API, and the SVG chart can be replaced by a chart library. "Analyse any stock" (2026-12-27) becomes an API endpoint over the shared scan table plus an on-demand analysis; "Check my prices" becomes a data-quality job (compare providers daily, flag differences) with a manual correction stored per market, not per user.

## Recommended path (to be approved before building)

| Stage | What | Why |
|---|---|---|
| A. Stay on Sheets (now) | Use version 1; collect real data for 1–3 months | Find out what is really used before building an app |
| B. **PWA** (installable web app) | One codebase that runs on phone and laptop, can be installed to the home screen and works offline for quick entry | Cheapest way to get a real app on both devices |
| C. Backend + database | FastAPI (Python) + SQLite at first, PostgreSQL for many users. Scheduled jobs (prices, analysis, emails) run on the server | Matches the original spec; Python suits the analysis maths |
| D. Multi-user | Sign-up, per-user settings and providers, onboarding wizard | Lets anyone use it |
| E. Optional native apps | Capacitor or Flutter wrapper for the app stores, if needed | Only if the PWA is not enough |

Hosting options (free or cheap; decide later):
- Private: a home PC + Tailscale. Simple, but the PC must stay on.
- Cloud free tier with login (for example Google Cloud Run + Firestore/Cloud SQL, Fly.io, or Render).
- Recommendation for Ibrahim: Google Cloud (fits his "Google only" rule).

## Approaches compared (researched 2026-12-24; prices change, so re-check before building)

| # | Approach | Phone + laptop | Website link + login | Cost | Fit for many users |
|---|---|---|---|---|---|
| 1 | Keep Sheets + Looker Studio reports | Yes (browser) | No (each person needs their own copy) | Free | Low |
| 2 | **Apps Script Web App** (HtmlService) over each user's own Sheet | Yes (browser, add to home screen) | Yes (Google login) | Free | Medium. A public app with Gmail/Drive scopes needs Google's OAuth verification; unverified apps are capped at about 100 users. |
| 3 | No-code builders (Bubble, Glide, FlutterFlow, Adalo) | Yes | Yes | Free only for building. Publishing costs about $25–59 a month (Glide Basic $25, FlutterFlow Basic $39, Bubble Starter $59 billed yearly). | Medium; lock-in; complex analysis is hard |
| 4 | **Custom PWA on free tiers** | Yes (installable) | Yes | $0 to start. Optional domain about $10–15 a year. | **High** |
| 5 | Native store apps (Flutter / React Native) + the backend from #4 | Best feel | Plus the web version | Google Play $25 once; Apple $99 a year | High |
| 6 | Self-host (home PC or a VPS) | Yes | Yes | Home PC free (must stay on); VPS about $5–6 a month | Medium; you maintain the server |

Free-tier facts used (Dec 2026):
- **Supabase Free:** 50,000 monthly active users, 500 MB database, 2 projects. A project pauses after 1 week with no activity (a daily job keeps it awake). Pro costs $25 a month.
- **Firebase Spark:** no card needed; 1 GiB Firestore with 50k reads and 20k writes a day. Scheduled functions need the Blaze plan (card required; free quotas still apply; no automatic spending cap, so set budget alerts).
- **Cloud Run** always-free: 2M requests a month.
- **Cloudflare Pages** free: unlimited static requests; commercial use allowed. **Vercel Hobby** is non-commercial only.
- **Microsoft-owned services to avoid for Ibrahim:** GitHub (and GitHub Actions), Azure, VS Code cloud services. Use GitLab or Google Cloud Build for code and automation if needed.

### Stock data when the app has other users (most important)
- The EODHD free/personal plan covers **only your own money**. Showing its data to other people, even for free or behind a login, needs a **commercial licence** (quote from sales@eodhistoricaldata.com).
- Yahoo is unofficial and not allowed for an app other people use.
- Options:
  - (a) **Bring your own key:** each user signs up for their own free EODHD key and pastes it into the app. The prices are fetched with their key, for their own use. Confirm this with EODHD before launching.
  - (b) A paid licensed EGX source: EODHD commercial, egx.news (paid; RapidAPI / S3 delivery), ICE, or another licensed vendor.
- **Regulation:** giving stock recommendations to the public in Egypt may need a licence from the FRA (Financial Regulatory Authority). For other users, present the analysis as an educational tool, and get legal advice before going public. Personal data falls under Egypt's Personal Data Protection Law (Law 151 of 2020), so a privacy policy is needed.

Suggested order (**approved by Ibrahim 2026-12-24**, budget $0):
1. Approach 2 (free, Google-only; quick to get a website link).
2. Approach 4 (Cloudflare Pages + Supabase or Firebase, plus scheduled jobs). Start with bring-your-own-key for prices.
3. Approach 5 when store apps are needed.

Business model and data options: see [01 section 4b](01-generic-product-spec.md).

## Generic architecture

```
Phone / laptop (PWA, offline queue)
        │  HTTPS + login
        ▼
API (FastAPI) ── rules engine (money, budgets, portfolio, advice — ported from .gs with the same tests)
        │
        ├── Database (users, settings, providers, accounts, transactions, trades, prices, budgets, goals …)
        ├── Scheduler (prices after close, analysis, daily report, backups, reminders)
        └── Provider plug-ins
              ├── Market data: EODHD, Yahoo, … (interface already exists in Phase4.gs PRICE_PROVIDERS)
              ├── Brokers: manual / CSV import (Thndr), others later
              ├── Installment plans: generic "fixed N-month plan" (Valu is one config)
              ├── Notifications: email (Gmail), push notifications
              └── Faith filter: none / Shariah list + purification
```

## Personal vs generic: how the split maps into the app

| Generic (code + database tables) | Personal (rows for one user) |
|---|---|
| `installment_plan` with provider name, amount, months, due window | Valu, 7,220 × 21, days 1–3 |
| `broker` with market, fees, settlement days | Thndr, EGX, T+2 |
| `credit_card` with limit, statement day, due day | 97,600, 15th, 5th |
| `budget` rows | 2,500/week, 12,000/month, … |
| `investment_filter` with an exclude list and purification source | Shariah; no conventional banks or tobacco |
| `report_settings` with time, languages and channel | 23:00, en + ar, Gmail |
| `risk_settings` | 3%, 5% quick wins, 80% max |
| `goals` | Car 400–500k, 9 months |

## Migrating Ibrahim's data
1. Export from the nightly backup (CSV of Entries and Stocks, or .xlsx) in Drive "My Finance backups".
2. An importer maps the Entries columns to `transactions` and the Stock trade rows to `trades`, then rebuilds the holdings.
3. Account opening balances come from the Accounts tab column C; settings come from the Analysis, Coach, Budgets and My plan tabs.
4. Check: balances, net worth and portfolio P/L must match the Sheet exactly before switching.

## New features that become possible in an app
- Push notifications instead of email; a home-screen widget for "add expense".
- Offline entry that syncs later.
- Receipt photo, and an SMS/bank-notification parser (with consent).
- Login with Google, plus device biometrics.
- Many users, family sharing, and several cards or installment plans.
- CSV import from brokers and banks.

## Open choices (ask before building)
- PWA only, or native apps too?
- Where to host (Google Cloud vs a home PC)?
- Keep the Sheet as a read-only mirror after the move?
