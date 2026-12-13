const STORAGE_KEY = "option-lens-journal-v1";
const form = document.querySelector("#analysis-form");
const errorMessage = document.querySelector("#form-error");
const resultCard = document.querySelector("#result-card");
const resultStatus = document.querySelector("#result-status");
const resultTitle = document.querySelector("#result-title");
const resultCopy = document.querySelector("#result-copy");
const resultDetails = document.querySelector("#result-details");
const analyzeTab = document.querySelector("#analyze-tab");
const journalTab = document.querySelector("#journal-tab");
const nextSessionTab = document.querySelector("#next-session-tab");
const analyzeView = document.querySelector("#analyze-view");
const journalView = document.querySelector("#journal-view");
const nextSessionView = document.querySelector("#next-session-view");
const journalList = document.querySelector("#journal-list");
const journalEmpty = document.querySelector("#journal-empty");
const journalCount = document.querySelector("#journal-count");
const clearJournalButton = document.querySelector("#clear-journal");
const journalError = document.querySelector("#journal-error");
const marketTab = document.querySelector("#market-tab");
const marketView = document.querySelector("#market-view");
const brokerStatus = document.querySelector("#broker-status");
const brokerHelp = document.querySelector("#broker-help");
const connectIndicator = document.querySelector("#connect-indicator");
const connectButton = document.querySelector("#connect-button");
const disconnectButton = document.querySelector("#disconnect-button");
const marketError = document.querySelector("#market-error");
const marketResult = document.querySelector("#market-result");
const refreshOutlookButton = document.querySelector("#refresh-outlook");
const refreshNewsButton = document.querySelector("#refresh-news");
const newsWindow = document.querySelector("#news-window");
const newsMessage = document.querySelector("#news-message");
const newsError = document.querySelector("#news-error");
const newsThemes = document.querySelector("#news-themes");
const newsItems = document.querySelector("#news-items");
const newsEmpty = document.querySelector("#news-empty");
const nextSessionTitle = document.querySelector("#next-session-title");
const nextSessionStatus = document.querySelector("#next-session-status");
const nextSessionSummary = document.querySelector("#next-session-summary");
const nextSessionSnapshot = document.querySelector("#next-session-snapshot");
const nextSessionDataNote = document.querySelector("#next-session-data-note");
const weekChart = document.querySelector("#week-chart");
const nextSessionNewsStatus = document.querySelector("#next-news-status");
const nextSessionNewsThemes = document.querySelector("#next-news-themes");
const nextSessionNewsItems = document.querySelector("#next-news-items");
const foUnderlyingSelect = document.querySelector("#fo-underlying");
const foExpirySelect = document.querySelector("#fo-expiry");
const foAnalyzeButton = document.querySelector("#fo-analyze");
const foUniverseStatus = document.querySelector("#fo-universe-status");
const foError = document.querySelector("#fo-error");
const foCandidatesStatus = document.querySelector("#fo-candidates-status");
const foCandidatesList = document.querySelector("#fo-candidates-list");

let latestAnalysis = null;
let latestMarketOutlook = null;
let latestFoAnalysis = null;
let latestMorningNews = null;
let foUniverse = [];
let staticDeployment = false;
let deploymentReady;

const NEWS_CATEGORY_LABELS = {
  india_equities: "Indian equities",
  india_macro: "India / economy & policy",
  rates_and_inflation: "Rates / inflation",
  commodities: "Commodities",
  global_markets: "Global markets",
  trade_and_geopolitics: "Trade / supply chains",
};

function readJournal() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((item) => item && typeof item.id === "string") : [];
  } catch (error) {
    console.error("Could not read the local analysis journal.", error);
    journalError.textContent = "Could not read the journal from this device. Check browser storage and try again.";
    journalError.hidden = false;
    return [];
  }
}

function formatRupees(value) {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatPoints(value) {
  return value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function setMarketError(message) {
  marketError.textContent = message;
  marketError.hidden = !message;
}

function disableFoControls(message) {
  foUniverse = [];
  latestFoAnalysis = null;
  foUnderlyingSelect.replaceChildren(new Option("Connect Kite to load instruments", ""));
  foExpirySelect.replaceChildren(new Option("Choose an underlying first", ""));
  foUnderlyingSelect.disabled = true;
  foExpirySelect.disabled = true;
  foAnalyzeButton.disabled = true;
  foUniverseStatus.textContent = message;
}

function handleExpiredKiteSession() {
  connectIndicator.classList.remove("connected");
  connectIndicator.classList.add("disconnected");
  brokerStatus.textContent = "Kite session expired";
  brokerHelp.textContent = "Kite sessions expire daily. Reconnect using the button below.";
  connectButton.hidden = false;
  disconnectButton.hidden = true;
  refreshOutlookButton.hidden = true;
  marketResult.hidden = true;
  latestMarketOutlook = null;
  disableFoControls("Kite session expired; reconnect from the Outlook tab.");
  renderNextSession();
}

async function loadDeploymentMode() {
  try {
    const response = await fetch("./deployment.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not read the app deployment settings.");
    const settings = await response.json();
    staticDeployment = settings.staticSite === true;
  } catch (error) {
    console.error("Could not read the app deployment settings.", error);
    staticDeployment = true;
  }
}

async function loadBrokerStatus() {
  try {
    await deploymentReady;
    if (staticDeployment) {
      connectIndicator.classList.remove("connected");
      connectIndicator.classList.add("disconnected");
      brokerStatus.textContent = "Public demo · broker connection disabled";
      brokerHelp.textContent = "This GitHub Pages version has no private broker backend. No Zerodha account data or orders are available here.";
      connectButton.hidden = true;
      disconnectButton.hidden = true;
      refreshOutlookButton.hidden = true;
      disableFoControls("The public GitHub Pages demo cannot access your Kite instruments or market data.");
      renderNextSession();
      return;
    }

    const response = await fetch("/api/status", { cache: "no-store" });
    if (!response.ok) throw new Error("Local server did not return a connection status.");
    const status = await response.json();
    connectIndicator.classList.toggle("connected", status.connected);
    connectIndicator.classList.toggle("disconnected", !status.connected);

    if (!status.configured) {
      brokerStatus.textContent = "Kite API credentials not configured";
      brokerHelp.textContent = "Create a Kite Connect app, then set ZERODHA_API_KEY and ZERODHA_API_SECRET in your local server environment. See README.md in the project folder.";
      connectButton.hidden = true;
      disconnectButton.hidden = true;
      refreshOutlookButton.hidden = true;
      disableFoControls("Configure Kite Connect locally to load F&O instruments.");
      renderNextSession();
      return;
    }

    if (!status.connected) {
      brokerStatus.textContent = "Zerodha not connected";
      brokerHelp.textContent = "Sign in through Zerodha's official Kite login. The app reads market data only and cannot place orders.";
      connectButton.hidden = false;
      disconnectButton.hidden = true;
      refreshOutlookButton.hidden = true;
      disableFoControls("Connect Zerodha to load current NSE/BSE F&O instruments.");
      renderNextSession();
      return;
    }

    brokerStatus.textContent = "Zerodha connected · read-only";
    brokerHelp.textContent = "Your Kite access token is held in the local server's memory and is not sent to this page.";
    connectButton.hidden = true;
    disconnectButton.hidden = false;
    refreshOutlookButton.hidden = false;
    await Promise.all([loadMarketOutlook(), loadFoUniverse()]);
  } catch (error) {
    console.error("Could not check the local Kite connection.", error);
    connectIndicator.classList.remove("connected");
    connectIndicator.classList.add("disconnected");
    brokerStatus.textContent = "Local Kite server unavailable";
    brokerHelp.textContent = "Start the app with `python3 server.py` and open http://127.0.0.1:8000. Do not use the static preview server for broker features.";
    connectButton.hidden = true;
    disconnectButton.hidden = true;
    refreshOutlookButton.hidden = true;
    disableFoControls("Local Kite server unavailable; start it from the project folder.");
    renderNextSession();
  }
}

function renderMarketOutlook(data) {
  latestMarketOutlook = data;
  const direction = data.direction;
  const title = direction === "bullish" ? "Bullish tilt" : direction === "bearish" ? "Bearish tilt" : "Neutral / mixed";
  const directionElement = document.querySelector("#market-direction");
  directionElement.textContent = title;
  directionElement.className = `market-direction ${direction}`;
  document.querySelector("#market-date").textContent = `As of ${data.asOf}`;
  document.querySelector("#market-reason").textContent = data.reason;
  document.querySelector("#market-close").textContent = formatPoints(data.close);
  document.querySelector("#market-ema20").textContent = formatPoints(data.ema20);
  document.querySelector("#market-ema50").textContent = formatPoints(data.ema50);
  document.querySelector("#market-rsi").textContent = data.rsi.toFixed(1);
  const fiveDay = data.fiveSessionChangePct;
  const fiveDayElement = document.querySelector("#market-five-day");
  fiveDayElement.textContent = `${fiveDay > 0 ? "+" : ""}${fiveDay.toFixed(2)}%`;
  fiveDayElement.className = fiveDay > 0 ? "positive-value" : fiveDay < 0 ? "negative-value" : "";
  document.querySelector("#market-candle").textContent = data.lastCandle.pattern;

  const historyElement = document.querySelector("#market-history");
  const historyNote = document.querySelector("#market-history-note");
  if (data.historicalAnalogs.count >= 10) {
    const rate = data.historicalAnalogs.nextSessionUpPct;
    historyElement.textContent = `${rate.toFixed(0)}% up · ${data.historicalAnalogs.count} similar sessions`;
    const average = data.historicalAnalogs.averageNextSessionPct;
    historyNote.textContent = `Of those prior sessions, the next close was higher ${rate.toFixed(0)}% of the time; the average next-session change was ${average > 0 ? "+" : ""}${average.toFixed(2)}%. One-year sample, before costs.`;
  } else {
    historyElement.textContent = "Not enough comparable sessions";
    historyNote.textContent = `Only ${data.historicalAnalogs.count} prior sessions met this filter in the lookback period. No frequency is shown unless there are at least 10 examples.`;
  }
  marketResult.hidden = false;
}

function addThemeChip(container, label) {
  const chip = document.createElement("span");
  chip.className = "theme-chip";
  chip.textContent = label;
  container.append(chip);
}

function renderMorningNews(data) {
  latestMorningNews = data;
  const start = new Date(data.windowStart);
  const end = new Date(data.windowEnd);
  const fetched = new Date(data.fetchedAt);
  const ist = { timeZone: "Asia/Kolkata" };
  const dateOptions = { ...ist, dateStyle: "medium", timeStyle: "short" };
  const endText = end.toLocaleString("en-IN", dateOptions);
  newsWindow.textContent = `${data.isFinal ? "09:00 IST snapshot" : "Updating through"} · ${start.toLocaleString("en-IN", dateOptions)} – ${endText} · fetched ${fetched.toLocaleTimeString("en-IN", { ...ist, hour: "2-digit", minute: "2-digit" })} IST`;

  newsMessage.hidden = false;
  newsMessage.classList.toggle("warning", data.feedErrors.length > 0);
  const headlineCount = data.truncated
    ? `Showing ${data.items.length} of ${data.totalMatched} matching headlines`
    : `${data.totalMatched} matching headlines`;
  newsMessage.textContent = data.feedErrors.length
    ? `${headlineCount}. Some sources could not be refreshed: ${data.feedErrors.join(" ")}`
    : `${headlineCount} from ${data.sources.length} configured RSS sources.`;

  newsThemes.replaceChildren();
  const themeEntries = Object.entries(data.themeCounts).sort((left, right) => right[1] - left[1]);
  for (const [category, count] of themeEntries) {
    addThemeChip(newsThemes, `${NEWS_CATEGORY_LABELS[category] || category} · ${count}`);
  }
  newsThemes.hidden = themeEntries.length === 0;

  newsItems.replaceChildren();
  for (const item of data.items) {
    const article = document.createElement("article");
    article.className = "news-item";
    const top = document.createElement("div");
    top.className = "news-item-top";
    const source = document.createElement("span");
    source.textContent = item.source;
    const timestamp = document.createElement("time");
    timestamp.dateTime = item.publishedAt;
    timestamp.textContent = new Date(item.publishedAt).toLocaleTimeString("en-IN", {
      ...ist,
      hour: "2-digit",
      minute: "2-digit",
    });
    top.append(source, timestamp);

    const link = document.createElement("a");
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = item.title;
    article.append(top, link);

    if (item.categories.length) {
      const tags = document.createElement("div");
      tags.className = "news-item-themes";
      for (const category of item.categories) {
        addThemeChip(tags, NEWS_CATEGORY_LABELS[category] || category);
      }
      article.append(tags);
    }
    newsItems.append(article);
  }
  newsEmpty.hidden = data.items.length > 0;
  renderNextSession();
}

function renderNextSessionNews() {
  nextSessionNewsItems.replaceChildren();
  nextSessionNewsThemes.replaceChildren();

  if (!latestMorningNews) {
    nextSessionNewsStatus.textContent = "The headline snapshot is not available yet. Try refreshing the news from the Outlook tab.";
    nextSessionNewsThemes.hidden = true;
    return;
  }

  const data = latestMorningNews;
  const fetched = new Date(data.fetchedAt);
  const fetchedText = Number.isNaN(fetched.getTime())
    ? "fetch time unavailable"
    : `${fetched.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST`;
  nextSessionNewsStatus.textContent = data.items.length
    ? `${data.totalMatched} relevant headlines · snapshot fetched ${fetchedText}. Headline relevance is not a bullish/bearish score.`
    : `No relevant headlines in the available snapshot · fetched ${fetchedText}. No headlines does not imply a neutral market.`;

  const themeEntries = Object.entries(data.themeCounts).sort((left, right) => right[1] - left[1]);
  for (const [category, count] of themeEntries) {
    addThemeChip(nextSessionNewsThemes, `${NEWS_CATEGORY_LABELS[category] || category} · ${count}`);
  }
  nextSessionNewsThemes.hidden = themeEntries.length === 0;

  for (const item of data.items.slice(0, 3)) {
    const article = document.createElement("article");
    article.className = "next-news-item";
    const link = document.createElement("a");
    link.href = item.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = item.title;
    const source = document.createElement("span");
    source.textContent = item.source;
    article.append(link, source);
    nextSessionNewsItems.append(article);
  }
}

async function loadFoUniverse() {
  foError.hidden = true;
  foUniverseStatus.textContent = "Loading current NSE/BSE F&O instruments from Kite…";
  foUnderlyingSelect.disabled = true;
  foExpirySelect.disabled = true;
  foAnalyzeButton.disabled = true;
  let kiteSessionExpired = false;
  try {
    const response = await fetch("/api/market/derivatives", { cache: "no-store" });
    const payload = await response.json();
    if (response.status === 401) {
      kiteSessionExpired = true;
      handleExpiredKiteSession();
    }
    if (!response.ok) throw new Error(payload.error || "Could not load the current F&O instrument list.");
    if (!Array.isArray(payload.underlyings)) {
      throw new Error("Kite returned an invalid F&O instrument list.");
    }

    foUniverse = payload.underlyings;
    const placeholder = new Option(
      foUniverse.length ? "Select an index or equity" : "No current option underlyings found",
      "",
    );
    foUnderlyingSelect.replaceChildren(placeholder);
    for (const underlying of foUniverse) {
      const option = new Option(
        `${underlying.label} · ${underlying.symbol} (${underlying.exchange})`,
        underlying.key,
      );
      foUnderlyingSelect.append(option);
    }
    foUnderlyingSelect.disabled = foUniverse.length === 0;
    foUniverseStatus.textContent = foUniverse.length
      ? `${foUniverse.length} current NSE/BSE option underlyings loaded. Instrument list is refreshed by Kite daily.`
      : "Kite returned no current option underlyings.";
    updateFoExpiries();
  } catch (error) {
    console.error("Could not load the F&O universe.", error);
    foError.textContent = error.message || "Could not load F&O instruments. Try again after checking Kite Connect.";
    foError.hidden = false;
    if (!kiteSessionExpired) {
      foUniverseStatus.textContent = "F&O instrument list unavailable.";
      disableFoControls(foUniverseStatus.textContent);
      renderNextSession();
    }
  }
}

function updateFoExpiries() {
  const selectedKey = foUnderlyingSelect.value;
  const selectedUnderlying = foUniverse.find((underlying) => underlying.key === selectedKey);
  const placeholder = new Option(
    selectedUnderlying ? "Select expiry" : "Choose an underlying first",
    "",
  );
  foExpirySelect.replaceChildren(placeholder);
  if (selectedUnderlying) {
    for (const expiry of selectedUnderlying.expiries) {
      foExpirySelect.append(new Option(expiry, expiry));
    }
  }
  foExpirySelect.disabled = !selectedUnderlying;
  foAnalyzeButton.disabled = !selectedUnderlying || !foExpirySelect.value;
  latestFoAnalysis = null;
  renderNextSession();
}

async function loadFoAnalysis() {
  const selectedKey = foUnderlyingSelect.value;
  const expiry = foExpirySelect.value;
  if (!selectedKey || !expiry) {
    foError.textContent = "Select an underlying and expiry first.";
    foError.hidden = false;
    return;
  }

  const [exchange, symbol] = selectedKey.split(":");
  if (!exchange || !symbol) {
    foError.textContent = "The selected F&O instrument is invalid. Reload the instrument list.";
    foError.hidden = false;
    return;
  }

  foAnalyzeButton.disabled = true;
  foAnalyzeButton.textContent = "Loading chart and quotes…";
  foError.hidden = true;
  latestFoAnalysis = null;
  renderNextSession();
  foCandidatesStatus.textContent = "Comparing daily and 5-minute charts, then checking near-the-money quotes…";
  try {
    const params = new URLSearchParams({ exchange, symbol, expiry });
    const response = await fetch(`/api/market/derivatives/analysis?${params}`, { cache: "no-store" });
    const payload = await response.json();
    if (response.status === 401) handleExpiredKiteSession();
    if (!response.ok) throw new Error(payload.error || "Could not analyze this F&O selection.");
    latestFoAnalysis = payload;
    renderNextSession();
  } catch (error) {
    console.error("Could not analyze the selected F&O instrument.", error);
    foError.textContent = error.message || "Could not analyze this selection. Refresh and try again.";
    foError.hidden = false;
    foCandidatesStatus.textContent = "No candidate list is available because this analysis did not complete.";
  } finally {
    foAnalyzeButton.disabled = !foUnderlyingSelect.value || !foExpirySelect.value;
    foAnalyzeButton.textContent = "Analyze selection";
  }
}

function renderWeekChart(candles, instrumentName) {
  weekChart.replaceChildren();
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 360 176");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${instrumentName} candlesticks for the last five completed trading sessions`);

  const highs = candles.map((candle) => candle.high);
  const lows = candles.map((candle) => candle.low);
  const maxPrice = Math.max(...highs);
  const minPrice = Math.min(...lows);
  const priceRange = maxPrice - minPrice || 1;
  const chartTop = 16;
  const chartBottom = 126;
  const priceY = (price) => chartBottom - ((price - minPrice) / priceRange) * (chartBottom - chartTop);

  for (const value of [0.25, 0.5, 0.75]) {
    const y = chartTop + (chartBottom - chartTop) * value;
    const gridLine = document.createElementNS(svg.namespaceURI, "line");
    gridLine.setAttribute("x1", "30");
    gridLine.setAttribute("x2", "350");
    gridLine.setAttribute("y1", String(y));
    gridLine.setAttribute("y2", String(y));
    gridLine.setAttribute("class", "chart-grid");
    svg.append(gridLine);
  }

  candles.forEach((candle, index) => {
    const x = 56 + index * 64;
    const wick = document.createElementNS(svg.namespaceURI, "line");
    wick.setAttribute("x1", String(x));
    wick.setAttribute("x2", String(x));
    wick.setAttribute("y1", String(priceY(candle.high)));
    wick.setAttribute("y2", String(priceY(candle.low)));
    wick.setAttribute("class", "chart-wick");

    const body = document.createElementNS(svg.namespaceURI, "rect");
    const openY = priceY(candle.open);
    const closeY = priceY(candle.close);
    body.setAttribute("x", String(x - 9));
    body.setAttribute("y", String(Math.min(openY, closeY)));
    body.setAttribute("width", "18");
    body.setAttribute("height", String(Math.max(2, Math.abs(openY - closeY))));
    body.setAttribute("rx", "1");
    body.setAttribute("class", candle.close >= candle.open ? "chart-candle-up" : "chart-candle-down");

    const label = document.createElementNS(svg.namespaceURI, "text");
    const candleDate = new Date(`${candle.date}T12:00:00+05:30`);
    label.textContent = candleDate.toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
    });
    label.setAttribute("x", String(x));
    label.setAttribute("y", "151");
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("class", "chart-date");
    svg.append(wick, body, label);
  });

  const highLabel = document.createElementNS(svg.namespaceURI, "text");
  highLabel.textContent = formatPoints(maxPrice);
  highLabel.setAttribute("x", "4");
  highLabel.setAttribute("y", String(chartTop + 4));
  highLabel.setAttribute("class", "chart-price");
  const lowLabel = document.createElementNS(svg.namespaceURI, "text");
  lowLabel.textContent = formatPoints(minPrice);
  lowLabel.setAttribute("x", "4");
  lowLabel.setAttribute("y", String(chartBottom + 4));
  lowLabel.setAttribute("class", "chart-price");
  svg.append(highLabel, lowLabel);
  weekChart.append(svg);
}

function renderNextSession() {
  renderNextSessionNews();
  nextSessionSnapshot.hidden = true;
  nextSessionDataNote.textContent = "";
  nextSessionStatus.className = "watch-status";
  foCandidatesList.replaceChildren();

  if (!latestFoAnalysis) {
    nextSessionTitle.textContent = "Choose an F&O underlying";
    nextSessionStatus.textContent = staticDeployment ? "PUBLIC DEMO" : "WAITING";
    nextSessionSummary.textContent = staticDeployment
      ? "The public GitHub Pages demo shows headlines only. Use the local app with Kite connected to load current NSE/BSE F&O instruments, charts, and option quotes."
      : "Connect Zerodha, select an index or F&O equity and expiry, then analyze its daily and 5-minute charts.";
    nextSessionDataNote.textContent = "No option side or contract shortlist is shown until chart and quote data are available.";
    foCandidatesStatus.textContent = "Analyze a connected underlying to check current option quotes.";
    return;
  }

  renderFoAnalysis(latestFoAnalysis);
}

function renderFoAnalysis(data) {
  const candles = data.daily.recentCandles;
  const candlesAreValid = Array.isArray(candles)
    && candles.length === 5
    && candles.every((candle) => (
      typeof candle.date === "string"
      && ["open", "high", "low", "close"].every((key) => Number.isFinite(candle[key]))
      && candle.high >= Math.max(candle.open, candle.close)
      && candle.low <= Math.min(candle.open, candle.close)
    ));

  if (!candlesAreValid || !Number.isFinite(data.daily.fiveSessionChangePct)) {
    nextSessionTitle.textContent = `${data.underlying.label} chart data incomplete`;
    nextSessionStatus.textContent = "REFRESH NEEDED";
    nextSessionSummary.textContent = "The market response did not include five valid completed daily candles. Refresh the selection before using this screen.";
    nextSessionDataNote.textContent = "No directional watch is generated from incomplete chart data.";
    return;
  }

  const direction = data.direction;
  const dailyDirection = data.daily.direction;
  const intradayDirection = data.intraday.direction;
  const change = data.daily.fiveSessionChangePct;
  const high = Math.max(...candles.map((candle) => candle.high));
  const low = Math.min(...candles.map((candle) => candle.low));
  renderWeekChart(candles, data.underlying.label);

  if (direction === "bullish") {
    nextSessionTitle.textContent = `Bullish watch · ${data.underlying.label}`;
    nextSessionStatus.textContent = "BULLISH";
    nextSessionStatus.className = "watch-status bullish";
    nextSessionSummary.textContent = `The daily filter and latest 5-minute filter both lean higher. The screen checked ${data.optionSide} contracts for ${data.expiry}; candidates are a watchlist, not a buy instruction.`;
  } else if (direction === "bearish") {
    nextSessionTitle.textContent = `Bearish watch · ${data.underlying.label}`;
    nextSessionStatus.textContent = "BEARISH";
    nextSessionStatus.className = "watch-status bearish";
    nextSessionSummary.textContent = `The daily filter and latest 5-minute filter both lean lower. The screen checked ${data.optionSide} contracts for ${data.expiry}; candidates are a watchlist, not a buy instruction.`;
  } else {
    nextSessionTitle.textContent = `Mixed — no option side · ${data.underlying.label}`;
    nextSessionStatus.textContent = "NO DIRECTION";
    nextSessionStatus.className = "watch-status mixed";
    nextSessionSummary.textContent = `Daily filter: ${dailyDirection}. Latest 5-minute filter: ${intradayDirection}. Because they do not align, no CE or PE shortlist is produced.`;
  }

  document.querySelector("#next-session-change").textContent = `${change > 0 ? "+" : ""}${change.toFixed(2)}%`;
  document.querySelector("#next-session-range").textContent = `${formatPoints(low)}–${formatPoints(high)}`;
  document.querySelector("#next-session-spot").textContent = formatPoints(data.spot);
  document.querySelector("#next-session-filter").textContent = dailyDirection === "neutral"
    ? "Mixed / neutral"
    : `${dailyDirection[0].toUpperCase()}${dailyDirection.slice(1)}`;
  document.querySelector("#next-session-intraday").textContent = intradayDirection === "neutral"
    ? "Mixed / insufficient"
    : `${intradayDirection[0].toUpperCase()}${intradayDirection.slice(1)}`;
  document.querySelector("#next-session-date").textContent = data.daily.asOf;
  document.querySelector("#next-session-intraday-date").textContent = data.intraday.asOf || "Unavailable";
  nextSessionSnapshot.hidden = false;
  nextSessionDataNote.textContent = `Underlying quote as of ${data.spotQuoteAsOf || "time unavailable"}. Daily readings use completed candles; the intraday timestamp identifies the latest available 5-minute candle. News headlines are context only and do not alter this chart-based screen.`;

  if (direction === "neutral") {
    foCandidatesStatus.textContent = "No shortlist: the daily and 5-minute trend filters do not align.";
  } else if (!data.candidates.length) {
    foCandidatesStatus.textContent = `No ${data.optionSide} contracts met the quote, volume, and open-interest checks for this expiry.`;
  } else {
    foCandidatesStatus.textContent = data.candidateNote;
    for (const candidate of data.candidates) {
      const article = document.createElement("article");
      article.className = "fo-candidate";
      const heading = document.createElement("div");
      heading.className = "fo-candidate-heading";
      const symbol = document.createElement("strong");
      symbol.textContent = candidate.symbol;
      const expiry = document.createElement("span");
      expiry.textContent = `${candidate.side} · ${candidate.expiry}`;
      heading.append(symbol, expiry);

      const details = document.createElement("div");
      details.className = "fo-candidate-metrics";
      const metrics = [
        ["Strike", formatPoints(candidate.strike)],
        ["LTP", formatRupees(candidate.lastPrice)],
        ["Bid / ask", `${formatRupees(candidate.bid)} / ${formatRupees(candidate.ask)}`],
        ["Spread", `${candidate.spreadPct.toFixed(2)}%`],
        ["Volume", candidate.volume.toLocaleString("en-IN")],
        ["Open interest", candidate.openInterest.toLocaleString("en-IN")],
        ["Lot size", candidate.lotSize.toLocaleString("en-IN")],
      ];
      for (const [label, value] of metrics) {
        const metric = document.createElement("div");
        const name = document.createElement("span");
        name.textContent = label;
        const reading = document.createElement("strong");
        reading.textContent = value;
        metric.append(name, reading);
        details.append(metric);
      }
      article.append(heading, details);
      foCandidatesList.append(article);
    }
  }
}

async function loadMorningNews() {
  refreshNewsButton.disabled = true;
  refreshNewsButton.textContent = "Refreshing…";
  newsError.hidden = true;
  try {
    await deploymentReady;
    const newsUrl = staticDeployment ? "./news.json" : "/api/news/morning?force=1";
    const response = await fetch(newsUrl, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Could not load the morning news feeds.");
    renderMorningNews(payload);
  } catch (error) {
    console.error("Could not load the morning news feeds.", error);
    newsError.textContent = error.message || "Could not load the morning news feeds. Try again later.";
    newsError.hidden = false;
  } finally {
    refreshNewsButton.disabled = false;
    refreshNewsButton.textContent = "Refresh";
  }
}

async function loadMarketOutlook() {
  refreshOutlookButton.disabled = true;
  refreshOutlookButton.textContent = "Loading NIFTY daily data…";
  setMarketError("");
  try {
    const response = await fetch("/api/market/nifty", { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) {
      if (response.status === 401) {
        handleExpiredKiteSession();
      }
      throw new Error(payload.error || "Could not retrieve NIFTY historical data.");
    }
    renderMarketOutlook(payload);
  } catch (error) {
    console.error("Could not load the NIFTY outlook.", error);
    setMarketError(error.message || "Could not retrieve NIFTY data. Try again after checking your Kite Connect access.");
  } finally {
    refreshOutlookButton.disabled = false;
    refreshOutlookButton.textContent = "Refresh NIFTY outlook";
  }
}

function formValues() {
  const data = new FormData(form);
  return {
    spot: Number(data.get("spot")),
    ema20: Number(data.get("ema20")),
    ema50: Number(data.get("ema50")),
    rsi: Number(data.get("rsi")),
    side: data.get("side"),
    premium: Number(data.get("premium")),
    lots: Number(data.get("lots")),
    lotSize: Number(data.get("lotSize")),
    stopPercent: Number(data.get("stopPercent")),
    targetPercent: Number(data.get("targetPercent")),
  };
}

function validate(values) {
  if ([...new FormData(form).values()].some((value) => value === "")) {
    return "Complete every field before analyzing your inputs.";
  }
  const positiveValues = ["spot", "ema20", "ema50", "premium", "lots", "lotSize", "stopPercent", "targetPercent"];
  if (positiveValues.some((key) => !Number.isFinite(values[key]) || values[key] <= 0)) {
    return "Enter a value greater than zero in every field. Check the current lot size with your broker or exchange.";
  }
  if (!Number.isFinite(values.rsi) || values.rsi < 0 || values.rsi > 100) {
    return "RSI must be a number from 0 to 100.";
  }
  if (!Number.isInteger(values.lots) || !Number.isInteger(values.lotSize)) {
    return "Lots and units per lot must be whole numbers.";
  }
  if (values.stopPercent >= 100) {
    return "Stop percentage must be less than 100%.";
  }
  if (values.targetPercent > 500) {
    return "Target percentage must be 500% or less.";
  }
  if (values.side !== "call" && values.side !== "put") {
    return "Choose a valid option side.";
  }
  return "";
}

function evaluate(values) {
  const bullish = values.spot > values.ema20
    && values.ema20 > values.ema50
    && values.rsi >= 50
    && values.rsi <= 70;
  const bearish = values.spot < values.ema20
    && values.ema20 < values.ema50
    && values.rsi >= 30
    && values.rsi <= 50;
  const direction = bullish ? "bullish" : bearish ? "bearish" : "mixed";
  const sideAligned = (direction === "bullish" && values.side === "call")
    || (direction === "bearish" && values.side === "put");
  const units = values.lots * values.lotSize;
  const stop = values.premium * (1 - values.stopPercent / 100);
  const target = values.premium * (1 + values.targetPercent / 100);

  return {
    ...values,
    direction,
    sideAligned,
    units,
    stop,
    target,
    plannedLoss: (values.premium - stop) * units,
    targetGain: (target - values.premium) * units,
    premiumExposure: values.premium * units,
  };
}

function renderResult(result) {
  latestAnalysis = result;
  const matched = result.sideAligned;
  resultCard.classList.toggle("has-result", matched);
  resultCard.classList.toggle("no-match", !matched);
  resultCard.classList.remove("empty-result");
  resultStatus.textContent = matched ? "RULES ALIGNED" : "NO ALIGNMENT";
  resultTitle.textContent = matched
    ? `${result.direction === "bullish" ? "Bullish" : "Bearish"} conditions match your ${result.side === "call" ? "call" : "put"} scenario`
    : "Your scenario does not match the filter";
  resultCopy.textContent = matched
    ? "The entered readings meet this simple technical screen. This is not a buy or sell instruction; confirm market conditions and contract details independently."
    : "The entered readings do not meet the selected trend and option-side filter. This screen does not forecast price or suggest placing a trade.";

  const directionLabel = result.direction === "mixed"
    ? "Mixed / no trend match"
    : `${result.direction[0].toUpperCase()}${result.direction.slice(1)} trend`;
  resultDetails.innerHTML = `
    <div class="metric"><span>Technical filter</span><strong>${directionLabel}</strong></div>
    <div class="metric"><span>Option scenario</span><strong>${result.side === "call" ? "Call (CE)" : "Put (PE)"}</strong></div>
    <div class="metric"><span>Planned stop premium</span><strong>${formatRupees(result.stop)}</strong></div>
    <div class="metric"><span>Planned target premium</span><strong>${formatRupees(result.target)}</strong></div>
    <div class="metric loss"><span>Estimated stop loss · gross</span><strong>${formatRupees(result.plannedLoss)}</strong></div>
    <div class="metric"><span>Estimated target gain · gross</span><strong>${formatRupees(result.targetGain)}</strong></div>
    <div class="metric exposure"><span>Total premium exposure</span><strong>${formatRupees(result.premiumExposure)}</strong></div>
    <p class="result-footnote">Scenario only: ${result.units.toLocaleString("en-IN")} units at ${formatRupees(result.premium)} premium. An options buyer can lose the full ${formatRupees(result.premiumExposure)} premium. Stops can slip; amounts exclude charges and taxes. No live quote or order is involved.</p>
    <button class="save-button" id="save-analysis" type="button">Save this snapshot to journal</button>
  `;
  resultDetails.hidden = false;
  document.querySelector("#save-analysis").addEventListener("click", saveAnalysis);
}

function saveAnalysis() {
  if (!latestAnalysis) return;
  const entries = readJournal();
  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    side: latestAnalysis.side,
    direction: latestAnalysis.direction,
    sideAligned: latestAnalysis.sideAligned,
    spot: latestAnalysis.spot,
    rsi: latestAnalysis.rsi,
    premium: latestAnalysis.premium,
    plannedLoss: latestAnalysis.plannedLoss,
    targetGain: latestAnalysis.targetGain,
    units: latestAnalysis.units,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([entry, ...entries].slice(0, 100)));
    journalError.hidden = true;
    document.querySelector("#save-analysis").textContent = "Saved on this device";
    document.querySelector("#save-analysis").disabled = true;
    renderJournal();
  } catch (error) {
    console.error("Could not save the analysis journal.", error);
    errorMessage.textContent = "Could not save to this device. Check available browser storage and try again.";
    errorMessage.hidden = false;
  }
}

function renderJournal() {
  const entries = readJournal();
  journalCount.textContent = String(entries.length);
  journalEmpty.hidden = entries.length > 0;
  clearJournalButton.hidden = entries.length === 0;
  journalList.replaceChildren();

  for (const entry of entries) {
    const article = document.createElement("article");
    article.className = "journal-item";
    const date = new Date(entry.createdAt);
    const formattedDate = Number.isNaN(date.getTime())
      ? "Date unavailable"
      : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    const head = document.createElement("div");
    head.className = "journal-item-head";
    const title = document.createElement("strong");
    title.textContent = `${entry.direction === "mixed" ? "Mixed" : entry.direction[0].toUpperCase() + entry.direction.slice(1)} · ${entry.side === "call" ? "Call" : "Put"}${entry.sideAligned ? " · Aligned" : " · Not aligned"}`;
    const time = document.createElement("time");
    time.dateTime = entry.createdAt;
    time.textContent = formattedDate;
    head.append(title, time);

    const readings = document.createElement("p");
    readings.textContent = `Spot ${formatRupees(entry.spot)} · RSI ${entry.rsi} · Premium ${formatRupees(entry.premium)}`;
    const amounts = document.createElement("p");
    amounts.className = "journal-numbers";
    amounts.textContent = `Planned stop loss ${formatRupees(entry.plannedLoss)} · Target gain ${formatRupees(entry.targetGain)} · ${entry.units} units`;
    article.append(head, readings, amounts);
    journalList.append(article);
  }
}

function showView(view) {
  const isMarket = view === "market";
  const isNextSession = view === "next-session";
  const isAnalyze = view === "analyze";
  marketView.hidden = !isMarket;
  nextSessionView.hidden = !isNextSession;
  analyzeView.hidden = !isAnalyze;
  journalView.hidden = isMarket || isNextSession || isAnalyze;
  marketTab.classList.toggle("active", isMarket);
  nextSessionTab.classList.toggle("active", isNextSession);
  analyzeTab.classList.toggle("active", isAnalyze);
  journalTab.classList.toggle("active", !isMarket && !isNextSession && !isAnalyze);
  marketTab.setAttribute("aria-selected", String(isMarket));
  nextSessionTab.setAttribute("aria-selected", String(isNextSession));
  analyzeTab.setAttribute("aria-selected", String(isAnalyze));
  journalTab.setAttribute("aria-selected", String(!isMarket && !isNextSession && !isAnalyze));
  if (view === "journal") renderJournal();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  errorMessage.hidden = true;
  const values = formValues();
  const validationError = validate(values);
  if (validationError) {
    errorMessage.textContent = validationError;
    errorMessage.hidden = false;
    return;
  }
  renderResult(evaluate(values));
});

analyzeTab.addEventListener("click", () => showView("analyze"));
journalTab.addEventListener("click", () => showView("journal"));
marketTab.addEventListener("click", () => showView("market"));
nextSessionTab.addEventListener("click", () => showView("next-session"));
foUnderlyingSelect.addEventListener("change", updateFoExpiries);
foExpirySelect.addEventListener("change", () => {
  latestFoAnalysis = null;
  foAnalyzeButton.disabled = !foUnderlyingSelect.value || !foExpirySelect.value;
  renderNextSession();
});
foAnalyzeButton.addEventListener("click", loadFoAnalysis);
refreshOutlookButton.addEventListener("click", loadMarketOutlook);
refreshNewsButton.addEventListener("click", loadMorningNews);
disconnectButton.addEventListener("click", async () => {
  disconnectButton.disabled = true;
  try {
    const response = await fetch("/api/disconnect", { method: "POST" });
    if (!response.ok) throw new Error("Could not clear the local Kite session.");
    marketResult.hidden = true;
    latestMarketOutlook = null;
    disableFoControls("Reconnect Zerodha to load current NSE/BSE F&O instruments.");
    renderNextSession();
    await loadBrokerStatus();
  } catch (error) {
    console.error("Could not disconnect the local Kite session.", error);
    setMarketError("Could not disconnect this app from the local Kite session. Stop the local server to clear it.");
  } finally {
    disconnectButton.disabled = false;
  }
});
document.querySelector("#back-to-analyze").addEventListener("click", () => showView("analyze"));
clearJournalButton.addEventListener("click", () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
    renderJournal();
  } catch (error) {
    console.error("Could not clear the local analysis journal.", error);
    journalError.textContent = "Could not clear the journal from this device. Check browser storage and try again.";
    journalError.hidden = false;
  }
});

renderJournal();
renderNextSession();
deploymentReady = loadDeploymentMode();
loadBrokerStatus();
loadMorningNews();

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Could not register the offline app worker.", error);
    });
  });
}
