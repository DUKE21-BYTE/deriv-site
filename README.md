# Deriv Companion — third-party analysis & trading desk

Location: `C:\Users\Dell\deriv bots\deriv-site`

A simple, Vercel-ready companion site built around Deriv synthetic indices. The browser connects directly to Deriv's **public** tick feed. Your account token lives only in backend environment variables. There is no token dialog and no long-lived server socket, so the same code runs as Vercel serverless functions.

## Deploy to Vercel

1. Push this folder to a Git repository.
2. In Vercel: **New Project → Import** that repo. Framework: **Other**. Build command: none. Output: leave default (`public` is served automatically).
3. Add Environment Variables in **Project Settings → Environment Variables**:

| Variable | Purpose | Example |
|---|---|---|
| `DERIV_APP_ID` | Public app id used by Deriv's API | `1089` |
| `DERIV_DEMO_TOKEN` | Secret demo account token | `your_demo_token` |
| `DERIV_REAL_TOKEN` | Secret real account token | `your_real_token` |
| `ALLOW_REAL_TRADING` | Must be `1` to enable real orders | `0` |
| `MAX_STAKE` | Backend-enforced maximum per order | `5` |

4. Deploy. Local testing: `copy .env.example .env`, fill values, run `node server.js`, open <http://localhost:3000>.

## Why this architecture

- **Public ticks in the browser** — market data needs no credentials, so the browser opens a short WebSocket to Deriv's public feed. There is nothing secret to protect there.
- **Secrets only in the backend** — `/api/account` and `/api/trade` read the token from `process.env`. The browser never sees it, and it is never logged or stored.
- **Serverless-friendly** — each API call opens a short-lived Deriv connection, does one job, and closes. No SSE streams, no persistent WebSocket server, no sessions.

`api/config.js`, `api/account.js`, `api/analyze.js`, `api/trade.js`, `api/bot.js` are the Vercel functions. `lib/` holds shared logic. `public/` is the site.

## What each feature is for

| Feature | Purpose |
|---|---|
| **Markets** | Lists synthetic indices. Click one to watch it live. |
| **Analysis** | Shows price, digit frequencies, market regime and the best *currently firing* rule, with adjusted win rate, confidence and EV. |
| **Small-edge scan** | Runs all rules across all markets and ranks what is live by payout-adjusted EV, so you can compare without switching pages. |
| **Trade** | Places a one-tick digital contract through the backend token. Confirmation and a server-side stake cap are enforced. |
| **Signals** | Private browser log of entry points that passed your filters — for review and discipline, not a win record. |
| **Strategies** | Saves simple rules and includes community presets: Even/Odd Fibonacci, 100-tick digit analyzer, 5-tick Rise/Fall, Digit Differs anti-martingale and 5-tick Over/Under. Each preset carries stake mode, ladder cap, target and stop. |
| **Bots** | Imports Deriv Bot XML (or builds one from a strategy) and runs it in the browser tab on public ticks. Entries call the backend `/api/trade` using the env token. Close the tab to stop. |
| **Reports** | Order counts, stakes and payout totals from this browser — a discipline check. |
| **Cashier** | Explains that money movement stays on Deriv and links to the official cashier. |
| **Settings** | Filters and payouts. Each control changes what is shown or how EV is calculated; none of them change the market. |

The About page in the site contains the same explanations in plain language.

## The "edge" — honest version

Synthetic indices are random-number-driven. There is no durable edge to discover. What the tool does find is **short-window deviation**: a rule that, on past ticks, won more often than its theoretical chance *and* stayed positive in both halves of the window. Shrinkage stops tiny samples from looking brilliant, the z-score measures how strong the evidence is, and EV converts the win rate into expectation at **your** payout.

That gives you a small, measurable reason to enter — and, more importantly, a consistent rule for *not* entering. That's the discipline benefit. It is not a forecast; past ticks say nothing reliable about the next one. Test on Demo, keep stakes small, and stop after a fixed number of trades.

## What cannot be done with an API key

- **Deposits and withdrawals** — Deriv's cashier is an authenticated, regulated flow on Deriv's domain. A third-party site cannot move money with an API token.
- **A literal deriv.com clone** — CFDs, multipliers, KYC, full account management and white-label brokerage require a commercial agreement with Deriv.
- **Guaranteed profits** — no entry filter can create one on RNG markets.

## Files

```
api/       config, account, analyze, trade, bot (Vercel functions)
lib/       engine, deriv, bot, http (shared logic)
public/    index.html, styles.css, app.js, engine.js (browser copy)
server.js  local development server
vercel.json
```
