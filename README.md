# Option Lens

A mobile-first, installable web app with a read-only Zerodha Kite Connect integration for Indian market context and NSE/BSE F&O screening. It works without a build step or external JavaScript dependencies.

## Publish a public GitHub Pages demo

The GitHub Pages build contains only the static app, its analysis journal, and a public RSS headline snapshot. It deliberately omits the Python server and disables Zerodha access; never publish broker credentials or a broker-connected backend here. A public GitHub repository makes its source files visible.

1. Create a **public** repository on GitHub (for example, `option-lens`).
2. From this project directory, initialize and push the source to the repository. Replace the example owner with your GitHub username:

   ```sh
   git init -b main
   git add .
   git commit -m "Prepare Option Lens for GitHub Pages"
   git remote add origin https://github.com/YOUR-USERNAME/option-lens.git
   git push -u origin main
   ```

3. In the repository, open **Settings → Pages → Build and deployment**, then select **GitHub Actions** as the source.
4. Open **Actions → Publish Option Lens to GitHub Pages** and run the workflow once. After it completes, GitHub shows the public `github.io` URL in the workflow deployment.

The workflow also runs at `03:30 UTC` (09:00 IST) each day and republishes the RSS snapshot. GitHub scheduled workflows can be delayed, so this is not a guaranteed exact-time or real-time feed. You can manually run the workflow to refresh it. The published UI and news remain public; the analysis journal is kept in each visitor's browser.

## Morning news service

The per-user macOS LaunchAgent at `~/Library/LaunchAgents/com.optionlens.morning-news.plist` is installed and starts the RSS service at login. It binds only to `127.0.0.1`, requires no broker credentials, and runs its 09:00 IST refresh while the Mac is awake. Confirm it is loaded with:

```sh
launchctl print "gui/$(id -u)/com.optionlens.morning-news"
```

Stop the service with `launchctl bootout "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.optionlens.morning-news.plist"` and restart it with `launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.optionlens.morning-news.plist"`. If the Mac is asleep or powered off at 09:00, the refresh occurs after it wakes; the RSS source may no longer retain every headline from the requested time window.

## Connect Zerodha locally

The LaunchAgent does not contain Kite credentials. To use the NIFTY outlook and F&O screening:

1. Create a Kite Connect app in the [Zerodha developer console](https://developers.kite.trade/), and set its redirect URL to exactly `http://127.0.0.1:8000/kite/callback`.
2. Stop the LaunchAgent using the command above.
3. In macOS's default zsh terminal, from this project directory, enter your API credentials without echoing them or saving them in shell history, then start the server:

```sh
read -s "ZERODHA_API_KEY?Kite API key: "; export ZERODHA_API_KEY
read -s "ZERODHA_API_SECRET?Kite API secret: "; export ZERODHA_API_SECRET
printf '\n'
python3 server.py
```

Open `http://127.0.0.1:8000` and choose **Connect Zerodha**. Zerodha's official login page handles your account login; the API secret stays in the server environment. The access token is kept in server memory only and is cleared when the server stops or you disconnect. Kite sessions expire daily and require a new login. Kite Connect API access/subscription is separate from having a trading account. Do not put credentials in the web app, source files, screenshots, or chat.

The server is intended for single-user local testing. The mobile PWA can be installed from the local browser, but its broker connection works only when the local backend is available on the same device. Phone-to-computer access or public deployment needs a properly secured HTTPS backend and is not configured here. The public GitHub Pages build cannot access Kite data and does not display a live F&O shortlist.

No news MCP server was available or specified in this workspace, so the morning brief uses direct RSS feeds rather than MCP. It reads recent headlines from BBC World, BBC Business, Economic Times Markets, and The Hindu BusinessLine, then filters for Indian equity, RBI/SEBI, India-linked economic/policy, and selected global market drivers (major indices, central-bank rates, oil, and trade/supply-chain risk linked to India). General world news and unrelated business headlines are excluded. It filters the IST window from 09:00 the previous day through 09:00 today; a background task refreshes the 09:00 snapshot if this server stays running. If the server is stopped at 09:00, the brief is fetched when the app is next opened and may be incomplete because RSS feeds expose only a limited set of recent headlines. RSS is syndicated news, not real-time market data. Topic tags use headline keyword matching, not article sentiment analysis, and do not automatically change the technical bias.

## What it does

- Fetches NIFTY 50 daily candles from Kite Connect and computes EMA 20, EMA 50, and RSI (14).
- Labels a simple daily trend filter bullish, bearish, or neutral/mixed and explains which conditions matched.
- Loads current NFO and BFO option instruments, mapped to supported NSE/BSE index and equity underlyings, from Kite's instrument lists.
- Provides a selectable F&O screen using completed daily candles and the latest available 5-minute candles for the chosen underlying; it requires a local Kite connection.
- Only when daily and 5-minute trend filters agree, checks nearby CE or PE contracts and displays up to three quote-backed candidates with last price, bid/ask, spread, volume, open interest, and lot size.
- Screens only contracts with two-sided quotes and positive volume/open interest, ranking them by spread, open interest, and volume. Instrument lists are cached locally for up to 24 hours; analysis/quote output is cached for 15 seconds.
- Shows the Indian-market headline snapshot beside the technical watch as context only; headlines are not scored for sentiment and do not alter the chart-based label.
- Compares the same filter against prior sessions from roughly the most recent year and reports the frequency and average of next-session index closes. At least 10 historical matches are required to show a frequency.
- Classifies the latest completed daily candle by its open-to-close body as a basic reading aid.
- Retains the manual options scenario calculator and local analysis journal.
- Saves up to 100 analysis snapshots in the browser's local storage on the current device.
- Caches the app shell for offline use after the first successful load.

## Important limitations

This is educational market context, not investment advice, a trade recommendation, or a reliable prediction. The F&O screen produces a small market-data watchlist only when the daily and latest available 5-minute filters agree. It does not provide entry, stop, target, exit, profit-booking, or order instructions. It does not calculate implied volatility or option Greeks, assess your finances or risk tolerance, or verify live breakout conditions. Quotes may be delayed or unavailable outside market hours; confirm contract details, prices, liquidity, and risk independently. Options can expire worthless. The historical analog count is descriptive, not a probability that the next session will move in that direction. Headline keywords are relevance tags, not sentiment analysis, and do not affect the technical label. There is no order placement, profit booking, or price alert. The app does not read holdings or account balances.

Journal entries are stored locally in the browser and are not encrypted, synced, or backed up. Do not use shared devices for sensitive notes.
