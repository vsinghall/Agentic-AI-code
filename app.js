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
const analyzeView = document.querySelector("#analyze-view");
const journalView = document.querySelector("#journal-view");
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

let latestAnalysis = null;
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
      return;
    }

    if (!status.connected) {
      brokerStatus.textContent = "Zerodha not connected";
      brokerHelp.textContent = "Sign in through Zerodha's official Kite login. This app requests historical index candles only; it cannot place orders.";
      connectButton.hidden = false;
      disconnectButton.hidden = true;
      refreshOutlookButton.hidden = true;
      return;
    }

    brokerStatus.textContent = "Zerodha connected · read-only";
    brokerHelp.textContent = "Your Kite access token is held in the local server's memory and is not sent to this page.";
    connectButton.hidden = true;
    disconnectButton.hidden = false;
    refreshOutlookButton.hidden = false;
    await loadMarketOutlook();
  } catch (error) {
    console.error("Could not check the local Kite connection.", error);
    connectIndicator.classList.remove("connected");
    connectIndicator.classList.add("disconnected");
    brokerStatus.textContent = "Local Kite server unavailable";
    brokerHelp.textContent = "Start the app with `python3 server.py` and open http://127.0.0.1:8000. Do not use the static preview server for broker features.";
    connectButton.hidden = true;
    disconnectButton.hidden = true;
    refreshOutlookButton.hidden = true;
  }
}

function renderMarketOutlook(data) {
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
        connectIndicator.classList.remove("connected");
        connectIndicator.classList.add("disconnected");
        brokerStatus.textContent = "Kite session expired";
        brokerHelp.textContent = "Kite sessions expire daily. Reconnect using the button below.";
        connectButton.hidden = false;
        disconnectButton.hidden = true;
        refreshOutlookButton.hidden = true;
        marketResult.hidden = true;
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
  const isAnalyze = view === "analyze";
  marketView.hidden = !isMarket;
  analyzeView.hidden = !isAnalyze;
  journalView.hidden = isMarket || isAnalyze;
  marketTab.classList.toggle("active", isMarket);
  analyzeTab.classList.toggle("active", isAnalyze);
  journalTab.classList.toggle("active", !isMarket && !isAnalyze);
  marketTab.setAttribute("aria-selected", String(isMarket));
  analyzeTab.setAttribute("aria-selected", String(isAnalyze));
  journalTab.setAttribute("aria-selected", String(!isMarket && !isAnalyze));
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
refreshOutlookButton.addEventListener("click", loadMarketOutlook);
refreshNewsButton.addEventListener("click", loadMorningNews);
disconnectButton.addEventListener("click", async () => {
  disconnectButton.disabled = true;
  try {
    const response = await fetch("/api/disconnect", { method: "POST" });
    if (!response.ok) throw new Error("Could not clear the local Kite session.");
    marketResult.hidden = true;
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
