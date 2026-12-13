#!/usr/bin/env python3
"""Local, read-only Kite Connect server for the Option Lens web app."""

import csv
import gzip
import hashlib
import html
import io
import json
import math
import os
import re
import statistics
import threading
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time as datetime_time, timedelta
from email.utils import parsedate_to_datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parent
KITE_API = "https://api.kite.trade"
KITE_LOGIN = "https://kite.zerodha.com/connect/login"
KITE_API_KEY = os.environ.get("ZERODHA_API_KEY", "").strip()
KITE_API_SECRET = os.environ.get("ZERODHA_API_SECRET", "").strip()
KITE_ACCESS_TOKEN = ""
INSTRUMENT_CACHE = {"by_exchange": {}}
OUTLOOK_CACHE = {"expires_at": 0.0, "data": None}
FO_ANALYSIS_CACHE = {"key": None, "expires_at": 0.0, "data": None}
INSTRUMENT_CACHE_LOCK = threading.Lock()
INDIA_TZ = ZoneInfo("Asia/Kolkata")
DERIVATIVE_EXCHANGES = ("NFO", "BFO")
INDEX_UNDERLYING_ALIASES = {
    "NIFTY": ("NSE", "NIFTY 50"),
    "BANKNIFTY": ("NSE", "NIFTY BANK"),
    "FINNIFTY": ("NSE", "NIFTY FIN SERVICE"),
    "MIDCPNIFTY": ("NSE", "NIFTY MID SELECT"),
    "NIFTYNXT50": ("NSE", "NIFTY NEXT 50"),
    "SENSEX": ("BSE", "SENSEX"),
    "BANKEX": ("BSE", "BANKEX"),
}
NEWS_FEEDS = (
    ("BBC World", "https://feeds.bbci.co.uk/news/world/rss.xml", False),
    ("BBC Business", "https://feeds.bbci.co.uk/news/business/rss.xml", False),
    ("Economic Times Markets", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms", True),
    ("The Hindu BusinessLine", "https://www.thehindubusinessline.com/feeder/default.rss", True),
)
NEWS_CACHE = {"key": None, "expires_at": 0.0, "data": None}
NEWS_CACHE_LOCK = threading.Lock()
CATEGORY_TERMS = {
    "india_equities": (
        "nifty", "sensex", "bank nifty", "nse", "bse", "fii", "fpi",
        "indian stock", "indian share", "indian equity", "india stock market",
        "india share market", "indian market",
    ),
    "india_macro": (
        "rbi", "reserve bank of india", "sebi", "rupee", "inr",
        "indian inflation", "india inflation", "india gdp", "indian economy",
        "india budget", "indian budget", "india exports", "indian exports",
        "india imports", "indian imports", "indian bonds",
    ),
    "rates_and_inflation": (
        "federal reserve", "fed rate", "fed rates", "fed decision", "fed policy",
        "fomc", "rate cut", "rate hike", "interest rate", "interest rates",
        "treasury yield", "treasury yields", "us bond yield", "us bond yields",
        "us inflation", "us cpi", "ecb rate", "bank of japan rate",
    ),
    "commodities": (
        "crude oil", "brent crude", "oil prices", "oil price", "opec",
        "natural gas prices", "lng prices", "gold price", "gold prices",
        "bullion prices", "silver prices", "gold futures", "silver futures",
    ),
    "global_markets": (
        "wall street", "nasdaq", "dow jones", "s&p 500", "us stocks",
        "us stock market", "us market", "us markets", "asian stocks", "asian markets",
        "global stocks", "global markets", "global equities", "stock futures",
    ),
    "trade_and_geopolitics": (
        "trade war", "trade deal", "trade pact", "trade agreement", "tariff",
        "sanction", "export ban", "supply chain", "strait of hormuz",
        "red sea shipping", "oil supply", "shipping route",
    ),
}
INDIA_CONTEXT_TERMS = (
    "india", "indian", "modi", "rbi", "reserve bank", "sebi", "rupee", "inr",
)
INDIA_ECONOMIC_TERMS = (
    "economy", "economic", "gdp", "inflation", "cpi", "budget", "tax",
    "trade", "export", "import", "bond", "bank", "market", "stock", "share",
    "investment", "investor", "manufacturing", "fiscal", "monetary", "policy",
)
INDIAN_FINANCIAL_SECURITY_TERMS = (
    "stock", "stocks", "share", "shares", "ipo", "ncd", "ncds",
    "debenture", "debentures", "f&o", "futures", "options",
    "index outlook", "investor complaints", "earnings", "dividend", "listing",
)
COMMODITY_MOVEMENT_TERMS = (
    "price", "prices", "futures", "bull", "bear", "return", "returns",
    "rise", "rises", "rally", "fall", "falls", "down", "up", "rebound",
    "retreat", "slump", "gain", "loses", "record", "outlook", "recovery",
    "demand", "sell-off", "surge",
)
CATEGORY_LABELS = {
    "india_equities": "Indian equities",
    "india_macro": "India / economy & policy",
    "rates_and_inflation": "Global rates / inflation",
    "commodities": "Commodities",
    "global_markets": "Global markets",
    "trade_and_geopolitics": "Trade / supply chains",
}


class KiteAPIError(Exception):
    """A safe-to-display Kite API failure."""


class NewsFeedError(Exception):
    """A safe-to-display RSS fetch or parsing failure."""


def ema_series(values, period):
    if not values:
        return []
    multiplier = 2 / (period + 1)
    result = [values[0]]
    for value in values[1:]:
        result.append((value * multiplier) + (result[-1] * (1 - multiplier)))
    return result


def rsi_series(values, period=14):
    result = [None] * len(values)
    if len(values) <= period:
        return result

    changes = [values[index] - values[index - 1] for index in range(1, len(values))]
    average_gain = sum(max(change, 0) for change in changes[:period]) / period
    average_loss = sum(max(-change, 0) for change in changes[:period]) / period

    def rsi_value(gain, loss):
        if loss == 0:
            return 100.0 if gain > 0 else 50.0
        relative_strength = gain / loss
        return 100 - (100 / (1 + relative_strength))

    result[period] = rsi_value(average_gain, average_loss)
    for index in range(period + 1, len(values)):
        change = changes[index - 1]
        average_gain = ((average_gain * (period - 1)) + max(change, 0)) / period
        average_loss = ((average_loss * (period - 1)) + max(-change, 0)) / period
        result[index] = rsi_value(average_gain, average_loss)
    return result


def classify_regime(close, ema20, ema50, rsi):
    if close > ema20 > ema50 and 50 <= rsi <= 70:
        return "bullish"
    if close < ema20 < ema50 and 30 <= rsi <= 50:
        return "bearish"
    return "neutral"


def candle_pattern(candle):
    open_price, high, low, close = candle[1:5]
    candle_range = high - low
    if candle_range <= 0:
        return "Flat range"
    body_ratio = abs(close - open_price) / candle_range
    if body_ratio <= 0.1:
        return "Doji-like"
    if close > open_price:
        return "Strong bullish candle" if body_ratio >= 0.7 else "Bullish candle"
    if close < open_price:
        return "Strong bearish candle" if body_ratio >= 0.7 else "Bearish candle"
    return "Doji-like"


def _kite_request(path, params=None, form=None, raw=False):
    if not KITE_API_KEY or not KITE_API_SECRET or not KITE_ACCESS_TOKEN:
        raise KiteAPIError("Connect your Zerodha account through Kite login first.")

    url = f"{KITE_API}{path}"
    if params:
        url = f"{url}?{urlencode(params)}"
    body = urlencode(form).encode("utf-8") if form is not None else None
    request = Request(
        url,
        data=body,
        headers={
            "X-Kite-Version": "3",
            "Authorization": f"token {KITE_API_KEY}:{KITE_ACCESS_TOKEN}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST" if body is not None else "GET",
    )
    try:
        with urlopen(request, timeout=15) as response:
            payload = response.read()
    except HTTPError as error:
        error_body = error.read(2048).decode("utf-8", errors="replace")
        try:
            details = json.loads(error_body)
            if details.get("error_type") == "TokenException":
                raise KiteAPIError("Your Kite session has expired. Reconnect your Zerodha account.") from None
            message = details.get("message")
        except (json.JSONDecodeError, AttributeError):
            message = None
        if message:
            raise KiteAPIError(f"Kite Connect: {message}") from None
        raise KiteAPIError(f"Kite Connect returned HTTP {error.code}.") from None
    except (URLError, TimeoutError):
        raise KiteAPIError("Could not reach Kite Connect. Check your internet connection and try again.") from None

    if raw:
        return payload
    try:
        response_data = json.loads(payload)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise KiteAPIError("Kite Connect returned an unreadable response.") from None
    if response_data.get("status") != "success":
        raise KiteAPIError(response_data.get("message") or "Kite Connect request failed.")
    return response_data.get("data", {})


def _instrument_rows(exchange):
    with INSTRUMENT_CACHE_LOCK:
        cache_entry = INSTRUMENT_CACHE["by_exchange"].get(exchange)
        if cache_entry and cache_entry["expires_at"] > time.time():
            return cache_entry["rows"]

        payload = _kite_request(f"/instruments/{exchange}", raw=True)
        if payload[:2] == b"\x1f\x8b":
            try:
                payload = gzip.decompress(payload)
            except (OSError, EOFError):
                raise KiteAPIError(f"Could not decompress the {exchange} instrument list from Kite Connect.") from None
        try:
            rows = list(csv.DictReader(io.StringIO(payload.decode("utf-8"))))
        except (UnicodeDecodeError, csv.Error):
            raise KiteAPIError(f"Could not read the {exchange} instrument list from Kite Connect.") from None
        if not rows:
            raise KiteAPIError(f"Kite Connect returned an empty {exchange} instrument list.")
        INSTRUMENT_CACHE["by_exchange"][exchange] = {
            "expires_at": time.time() + 86400,
            "rows": rows,
        }
        return rows


def _nifty_instrument_token():
    for row in _instrument_rows("NSE"):
        if (
            row.get("exchange") == "NSE"
            and row.get("tradingsymbol") == "NIFTY 50"
            and row.get("segment") == "INDICES"
        ):
            return row["instrument_token"]
    raise KiteAPIError("NIFTY 50 was not found in the Kite NSE instrument list.")


def _cash_instrument(exchange, symbol, cash_rows):
    matches = [
        row for row in cash_rows.get(exchange, [])
        if row.get("exchange") == exchange
        and row.get("tradingsymbol", "").upper() == symbol.upper()
        and (row.get("segment") == "INDICES" or row.get("instrument_type") == "EQ")
    ]
    return matches[0] if matches else None


def _resolve_option_underlying(contract, cash_rows):
    derivative_exchange = contract.get("exchange", "")
    preferred_exchange = "BSE" if derivative_exchange == "BFO" else "NSE"
    other_exchange = "NSE" if preferred_exchange == "BSE" else "BSE"
    tradingsymbol = contract.get("tradingsymbol", "").upper()

    for prefix, (exchange, cash_symbol) in sorted(
        INDEX_UNDERLYING_ALIASES.items(), key=lambda entry: len(entry[0]), reverse=True
    ):
        if tradingsymbol.startswith(prefix):
            instrument = _cash_instrument(exchange, cash_symbol, cash_rows)
            if instrument:
                return prefix, exchange, instrument

    for exchange in (preferred_exchange, other_exchange):
        symbols = sorted(
            {
                row.get("tradingsymbol", "")
                for row in cash_rows.get(exchange, [])
                if row.get("exchange") == exchange
                and (row.get("segment") == "INDICES" or row.get("instrument_type") == "EQ")
                and row.get("tradingsymbol")
            },
            key=len,
            reverse=True,
        )
        for symbol in symbols:
            if tradingsymbol.startswith(symbol.upper()):
                instrument = _cash_instrument(exchange, symbol, cash_rows)
                if instrument:
                    return symbol, exchange, instrument

    name = contract.get("name", "").strip()
    if name:
        for exchange in (preferred_exchange, other_exchange):
            instrument = _cash_instrument(exchange, name, cash_rows)
            if instrument:
                return name, exchange, instrument
    return None


def _derivative_catalog():
    today = datetime.now(INDIA_TZ).date().isoformat()
    cash_rows = {exchange: _instrument_rows(exchange) for exchange in ("NSE", "BSE")}
    groups = {}
    contracts_by_expiry = {}

    for exchange in DERIVATIVE_EXCHANGES:
        for contract in _instrument_rows(exchange):
            expiry = contract.get("expiry", "")
            if (
                contract.get("exchange") != exchange
                or contract.get("segment") != f"{exchange}-OPT"
                or contract.get("instrument_type") not in ("CE", "PE")
                or not expiry
                or expiry < today
            ):
                continue
            underlying = _resolve_option_underlying(contract, cash_rows)
            if not underlying:
                continue
            symbol, underlying_exchange, cash_instrument = underlying
            key = (exchange, symbol)
            group = groups.setdefault(key, {
                "exchange": exchange,
                "symbol": symbol,
                "underlyingExchange": underlying_exchange,
                "underlyingSymbol": cash_instrument["tradingsymbol"],
                "instrumentToken": cash_instrument["instrument_token"],
                "label": cash_instrument.get("name") or cash_instrument["tradingsymbol"],
                "expiries": set(),
            })
            group["expiries"].add(expiry)
            contracts_by_expiry.setdefault((exchange, symbol, expiry), []).append(contract)

    underlyings = []
    for group in groups.values():
        group["expiries"] = sorted(group["expiries"])
        group["key"] = f"{group['exchange']}:{group['symbol']}"
        underlyings.append(group)
    underlyings.sort(key=lambda item: (item["exchange"], item["label"].casefold(), item["symbol"]))
    return underlyings, contracts_by_expiry


def fetch_derivatives_universe():
    underlyings, _ = _derivative_catalog()
    return {
        "underlyings": [
            {key: value for key, value in item.items() if key != "instrumentToken"}
            for item in underlyings
        ]
    }


def _as_datetime(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _historical_analogs(closes, ema20_values, ema50_values, rsi_values, direction):
    if direction == "neutral":
        return {
            "count": 0,
            "nextSessionUpPct": 0.0,
            "averageNextSessionPct": 0.0,
            "medianNextSessionPct": 0.0,
        }

    start = max(50, len(closes) - 253)
    returns = []
    for index in range(start, len(closes) - 1):
        rsi = rsi_values[index]
        if rsi is None:
            continue
        regime = classify_regime(closes[index], ema20_values[index], ema50_values[index], rsi)
        if regime == direction:
            returns.append((closes[index + 1] / closes[index] - 1) * 100)

    if not returns:
        return {
            "count": 0,
            "nextSessionUpPct": 0.0,
            "averageNextSessionPct": 0.0,
            "medianNextSessionPct": 0.0,
        }
    return {
        "count": len(returns),
        "nextSessionUpPct": (sum(value > 0 for value in returns) / len(returns)) * 100,
        "averageNextSessionPct": statistics.mean(returns),
        "medianNextSessionPct": statistics.median(returns),
    }


def _build_outlook(candles, instrument_name="NIFTY 50"):
    if len(candles) < 60:
        raise KiteAPIError(f"Kite returned fewer than 60 daily candles for {instrument_name}.")

    closes = [float(candle[4]) for candle in candles]
    ema20_values = ema_series(closes, 20)
    ema50_values = ema_series(closes, 50)
    rsi_values = rsi_series(closes)
    last_index = len(candles) - 1
    rsi = rsi_values[last_index]
    if rsi is None:
        raise KiteAPIError(f"There is not enough history to calculate RSI for {instrument_name}.")

    close = closes[last_index]
    ema20 = ema20_values[last_index]
    ema50 = ema50_values[last_index]
    direction = classify_regime(close, ema20, ema50, rsi)
    if direction == "bullish":
        reason = "The close is above the 20-day EMA, the 20-day EMA is above the 50-day EMA, and RSI is between 50 and 70."
    elif direction == "bearish":
        reason = "The close is below the 20-day EMA, the 20-day EMA is below the 50-day EMA, and RSI is between 30 and 50."
    else:
        reason = "The close, EMA ordering, and RSI do not all meet the bullish or bearish filter; the rules therefore classify this as mixed."

    five_session_change = (closes[-1] / closes[-6] - 1) * 100
    last_candle = candles[-1]
    india_now = datetime.now(INDIA_TZ)
    candle_date = _as_datetime(last_candle[0]).astimezone(INDIA_TZ).date()
    if candle_date == india_now.date() and india_now.time() < datetime_time(15, 30) and len(candles) > 60:
        raise KiteAPIError("The latest daily candle is still forming. Refresh after the market closes to analyze completed sessions.")

    historical_analogs = _historical_analogs(closes, ema20_values, ema50_values, rsi_values, direction)
    return {
        "asOf": candle_date.strftime("%d %b %Y"),
        "close": close,
        "ema20": ema20,
        "ema50": ema50,
        "rsi": rsi,
        "direction": direction,
        "reason": reason,
        "fiveSessionChangePct": five_session_change,
        "recentCandles": [
            {
                "date": _as_datetime(candle[0]).astimezone(INDIA_TZ).date().isoformat(),
                "open": float(candle[1]),
                "high": float(candle[2]),
                "low": float(candle[3]),
                "close": float(candle[4]),
            }
            for candle in candles[-5:]
        ],
        "lastCandle": {"pattern": candle_pattern(last_candle)},
        "historicalAnalogs": historical_analogs,
        "lookbackSessions": len(candles),
    }


def _quote_number(value, field_name):
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise KiteAPIError(f"Kite returned an invalid {field_name} quote.") from None
    if not math.isfinite(number):
        raise KiteAPIError(f"Kite returned an invalid {field_name} quote.")
    return number


def _intraday_trend(candles, instrument_name):
    if len(candles) < 20:
        return {
            "direction": "neutral",
            "asOf": None,
            "message": f"Not enough recent 5-minute candles to classify {instrument_name}'s intraday trend.",
        }

    closes = [float(candle[4]) for candle in candles]
    rsi = rsi_series(closes)[-1]
    if rsi is None:
        return {
            "direction": "neutral",
            "asOf": None,
            "message": f"Not enough recent 5-minute candles to calculate RSI for {instrument_name}.",
        }

    direction = classify_regime(closes[-1], ema_series(closes, 9)[-1], ema_series(closes, 20)[-1], rsi)
    as_of = _as_datetime(candles[-1][0]).astimezone(INDIA_TZ).strftime("%d %b %Y, %H:%M IST")
    return {
        "direction": direction,
        "asOf": as_of,
        "lastPrice": closes[-1],
        "rsi": rsi,
        "message": f"5-minute EMA 9/20 and RSI (14) filter, as of {as_of}.",
    }


def _combined_direction(daily_direction, intraday_direction):
    if daily_direction in ("bullish", "bearish") and daily_direction == intraday_direction:
        return daily_direction
    return "neutral"


def _option_candidates(contracts, exchange, side, spot):
    matching = [
        contract for contract in contracts
        if contract.get("instrument_type") == side
    ]
    near_atm = sorted(
        matching,
        key=lambda contract: abs(_quote_number(contract.get("strike"), "option strike") - spot),
    )[:7]
    if not near_atm:
        return []

    quote_keys = [
        f"{exchange}:{contract['tradingsymbol']}"
        for contract in near_atm
    ]
    quote_data = _kite_request(
        "/quote",
        params=[("i", quote_key) for quote_key in quote_keys],
    )
    candidates = []
    for contract, quote_key in zip(near_atm, quote_keys):
        quote = quote_data.get(quote_key)
        if not quote:
            continue
        depth = quote.get("depth") or {}
        bids = depth.get("buy") or []
        asks = depth.get("sell") or []
        oi_value = quote.get("oi")
        if oi_value is None:
            oi_value = quote.get("open_interest")
        if (
            not bids
            or not asks
            or bids[0].get("price") is None
            or asks[0].get("price") is None
            or oi_value is None
            or quote.get("last_price") is None
            or quote.get("volume") is None
        ):
            continue
        bid = _quote_number(bids[0].get("price"), "bid")
        ask = _quote_number(asks[0].get("price"), "ask")
        last_price = _quote_number(quote.get("last_price"), "option premium")
        volume = _quote_number(quote.get("volume"), "option volume")
        open_interest = _quote_number(oi_value, "option open interest")
        if bid <= 0 or ask < bid or last_price <= 0 or volume <= 0 or open_interest <= 0:
            continue
        midpoint = (bid + ask) / 2
        candidates.append({
            "symbol": contract["tradingsymbol"],
            "side": side,
            "expiry": contract["expiry"],
            "strike": _quote_number(contract.get("strike"), "option strike"),
            "lotSize": int(contract["lot_size"]),
            "lastPrice": last_price,
            "bid": bid,
            "ask": ask,
            "spreadPct": ((ask - bid) / midpoint) * 100 if midpoint else 0,
            "volume": int(volume),
            "openInterest": int(open_interest),
            "quoteAsOf": quote.get("timestamp") or quote.get("last_trade_time"),
        })
    candidates.sort(
        key=lambda candidate: (
            candidate["spreadPct"],
            -candidate["openInterest"],
            -candidate["volume"],
            abs(candidate["strike"] - spot),
        )
    )
    return candidates[:3]


def fetch_derivatives_analysis(exchange, symbol, expiry):
    cache_key = (exchange, symbol, expiry)
    if (
        FO_ANALYSIS_CACHE["key"] == cache_key
        and FO_ANALYSIS_CACHE["expires_at"] > time.time()
        and FO_ANALYSIS_CACHE["data"]
    ):
        return FO_ANALYSIS_CACHE["data"]

    underlyings, contracts_by_expiry = _derivative_catalog()
    underlying = next(
        (item for item in underlyings if item["exchange"] == exchange and item["symbol"] == symbol),
        None,
    )
    if not underlying or expiry not in underlying["expiries"]:
        raise KiteAPIError("Choose an underlying and expiry from the current Kite F&O list.")

    contracts = contracts_by_expiry.get((exchange, symbol, expiry), [])
    if not contracts:
        raise KiteAPIError("No current option contracts were found for that expiry.")

    underlying_key = f"{underlying['underlyingExchange']}:{underlying['underlyingSymbol']}"
    spot_quotes = _kite_request("/quote/ohlc", params=[("i", underlying_key)])
    spot_quote = spot_quotes.get(underlying_key)
    if not spot_quote or "last_price" not in spot_quote:
        raise KiteAPIError(f"Kite has no current quote for {underlying['label']}.")
    spot = _quote_number(spot_quote["last_price"], "underlying")
    if spot <= 0:
        raise KiteAPIError(f"Kite returned no usable current price for {underlying['label']}.")

    now = datetime.now(INDIA_TZ)
    daily_start = (now.date() - timedelta(days=500)).strftime("%Y-%m-%d")
    daily_data = _kite_request(
        f"/instruments/historical/{underlying['instrumentToken']}/day",
        params={"from": f"{daily_start} 00:00:00", "to": f"{now.date()} 23:59:59"},
    )
    daily_candles = daily_data.get("candles", [])
    if daily_candles and _as_datetime(daily_candles[-1][0]).astimezone(INDIA_TZ).date() == now.date() and now.time() < datetime_time(15, 30):
        daily_candles = daily_candles[:-1]
    daily = _build_outlook(daily_candles, underlying["label"])

    intraday_start = (now.date() - timedelta(days=7)).strftime("%Y-%m-%d")
    intraday_data = _kite_request(
        f"/instruments/historical/{underlying['instrumentToken']}/5minute",
        params={"from": f"{intraday_start} 00:00:00", "to": now.strftime("%Y-%m-%d %H:%M:%S")},
    )
    intraday = _intraday_trend(intraday_data.get("candles", []), underlying["label"])
    direction = _combined_direction(daily["direction"], intraday["direction"])

    option_side = "CE" if direction == "bullish" else "PE" if direction == "bearish" else None
    candidates = _option_candidates(contracts, exchange, option_side, spot) if option_side else []
    result = {
        "underlying": {
            key: value for key, value in underlying.items() if key != "instrumentToken"
        },
        "spot": spot,
        "spotQuoteAsOf": spot_quote.get("timestamp") or spot_quote.get("last_trade_time"),
        "expiry": expiry,
        "daily": daily,
        "intraday": intraday,
        "direction": direction,
        "optionSide": option_side,
        "candidates": candidates,
        "candidateNote": (
            "Candidates are ranked from the nearest strikes with two-sided quotes, positive volume and open interest, "
            "then ordered by spread, open interest and volume. This is a market-data screen, not a buy instruction."
        ),
    }
    FO_ANALYSIS_CACHE.update({
        "key": cache_key,
        "expires_at": time.time() + 15,
        "data": result,
    })
    return result


def fetch_nifty_outlook():
    if OUTLOOK_CACHE["data"] and OUTLOOK_CACHE["expires_at"] > time.time():
        return OUTLOOK_CACHE["data"]

    instrument_token = _nifty_instrument_token()
    india_now = datetime.now(INDIA_TZ)
    start_date = (india_now.date() - timedelta(days=500)).strftime("%Y-%m-%d")
    end_date = india_now.strftime("%Y-%m-%d")
    data = _kite_request(
        f"/instruments/historical/{instrument_token}/day",
        params={"from": f"{start_date} 00:00:00", "to": f"{end_date} 23:59:59"},
    )
    candles = data.get("candles", [])
    if candles and len(candles[-1]) >= 5:
        candle_date = _as_datetime(candles[-1][0]).astimezone(INDIA_TZ).date()
        if candle_date == india_now.date() and india_now.time() < datetime_time(15, 30):
            candles = candles[:-1]
    outlook = _build_outlook(candles)
    OUTLOOK_CACHE["data"] = outlook
    OUTLOOK_CACHE["expires_at"] = time.time() + 120
    return outlook


def morning_news_window(now=None):
    now = now or datetime.now(INDIA_TZ)
    if now.tzinfo is None:
        now = now.replace(tzinfo=INDIA_TZ)
    local_now = now.astimezone(INDIA_TZ)
    cutoff = local_now.replace(hour=9, minute=0, second=0, microsecond=0)
    window_end = cutoff if local_now >= cutoff else local_now.replace(second=0, microsecond=0)
    return cutoff - timedelta(days=1), window_end, local_now >= cutoff


def _feed_item_value(item, field):
    for element in item.iter():
        if element.tag.rsplit("}", 1)[-1].lower() == field.lower():
            return (element.text or "").strip()
    return ""


def _feed_item_link(item):
    for element in item.iter():
        if element.tag.rsplit("}", 1)[-1].lower() == "link":
            link = (element.text or "").strip() or element.attrib.get("href", "")
            if link.startswith("https://"):
                return link
    return ""


def _feed_item_time(item):
    raw_value = (
        _feed_item_value(item, "pubDate")
        or _feed_item_value(item, "published")
        or _feed_item_value(item, "updated")
    )
    if not raw_value:
        return None
    try:
        value = parsedate_to_datetime(raw_value)
    except (TypeError, ValueError, OverflowError):
        try:
            value = datetime.fromisoformat(raw_value.replace("Z", "+00:00"))
        except ValueError:
            return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=INDIA_TZ)
    return value.astimezone(INDIA_TZ)


def _contains_any(title, terms):
    lowered = title.casefold()
    return any(re.search(r"\b" + re.escape(term) + r"\b", lowered) for term in terms)


def _headline_categories(title, finance_feed=False):
    categories = [
        category
        for category, terms in CATEGORY_TERMS.items()
        if _contains_any(title, terms)
    ]
    if _contains_any(title, INDIA_CONTEXT_TERMS) and _contains_any(title, INDIA_ECONOMIC_TERMS):
        categories.append("india_macro")
    if finance_feed and _contains_any(title, INDIAN_FINANCIAL_SECURITY_TERMS):
        categories.append("india_equities")
    if (
        finance_feed
        and _contains_any(title, ("gold", "silver", "bullion"))
        and _contains_any(title, COMMODITY_MOVEMENT_TERMS)
    ):
        categories.append("commodities")
    return list(dict.fromkeys(categories))


def _fetch_news_feed(source, feed_url, finance_feed, window_start, window_end):
    request = Request(feed_url, headers={"User-Agent": "OptionLens/1.0 RSS reader"})
    try:
        with urlopen(request, timeout=10) as response:
            payload = response.read(1_000_001)
    except (HTTPError, URLError, TimeoutError):
        raise NewsFeedError(f"{source} feed could not be reached.") from None
    if len(payload) > 1_000_000:
        raise NewsFeedError(f"{source} feed response was too large.")
    if b"<!DOCTYPE" in payload.upper() or b"<!ENTITY" in payload.upper():
        raise NewsFeedError(f"{source} feed contained unsupported XML declarations.")
    try:
        root = ET.fromstring(payload)
    except ET.ParseError:
        raise NewsFeedError(f"{source} feed returned invalid XML.") from None

    stories = []
    for item in root.iter():
        if item.tag.rsplit("}", 1)[-1].lower() not in ("item", "entry"):
            continue
        title = _feed_item_value(item, "title")
        published = _feed_item_time(item)
        link = _feed_item_link(item)
        if not title or not published or not link or not window_start <= published <= window_end:
            continue
        categories = _headline_categories(title, finance_feed=finance_feed)
        if not categories:
            continue
        stories.append({
            "title": title[:240],
            "source": source,
            "url": link,
            "publishedAt": published.isoformat(timespec="minutes"),
            "categories": categories,
        })
    return stories


def fetch_morning_news(force=False):
    now = datetime.now(INDIA_TZ)
    window_start, window_end, is_final = morning_news_window(now)
    cache_key = (window_start.isoformat(), window_end.isoformat())
    with NEWS_CACHE_LOCK:
        if (
            not force
            and NEWS_CACHE["key"] == cache_key
            and NEWS_CACHE["expires_at"] > time.time()
            and NEWS_CACHE["data"]
        ):
            return NEWS_CACHE["data"]

    stories = []
    errors = []
    successful_feeds = 0
    with ThreadPoolExecutor(max_workers=len(NEWS_FEEDS)) as executor:
        futures = {
            executor.submit(
                _fetch_news_feed,
                source,
                feed_url,
                finance_feed,
                window_start,
                window_end,
            ): source
            for source, feed_url, finance_feed in NEWS_FEEDS
        }
        for future, source in futures.items():
            try:
                stories.extend(future.result())
                successful_feeds += 1
            except NewsFeedError as error:
                errors.append(str(error))
    if successful_feeds == 0:
        raise NewsFeedError("All configured news feeds are currently unavailable.")

    deduplicated = {}
    for story in stories:
        key = story["title"].casefold()
        if key not in deduplicated:
            deduplicated[key] = story
    ordered_stories = sorted(
        deduplicated.values(),
        key=lambda story: story["publishedAt"],
        reverse=True,
    )
    theme_counts = {}
    for story in ordered_stories:
        for category in story["categories"]:
            theme_counts[category] = theme_counts.get(category, 0) + 1

    result = {
        "windowStart": window_start.isoformat(timespec="minutes"),
        "windowEnd": window_end.isoformat(timespec="minutes"),
        "isFinal": is_final,
        "fetchedAt": now.isoformat(timespec="minutes"),
        "items": ordered_stories[:40],
        "totalMatched": len(ordered_stories),
        "truncated": len(ordered_stories) > 40,
        "themeCounts": theme_counts,
        "feedErrors": errors,
        "sources": [source for source, _, _ in NEWS_FEEDS],
    }
    with NEWS_CACHE_LOCK:
        NEWS_CACHE.update({
            "key": cache_key,
            "expires_at": time.time() + (86400 if is_final else 60),
            "data": result,
        })
    return result


def exchange_request_token(request_token):
    checksum = hashlib.sha256(
        f"{KITE_API_KEY}{request_token}{KITE_API_SECRET}".encode("utf-8")
    ).hexdigest()
    form = urlencode({
        "api_key": KITE_API_KEY,
        "request_token": request_token,
        "checksum": checksum,
    }).encode("utf-8")
    request = Request(
        f"{KITE_API}/session/token",
        data=form,
        headers={
            "X-Kite-Version": "3",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=15) as response:
            payload = json.loads(response.read())
    except (HTTPError, URLError, TimeoutError, json.JSONDecodeError, UnicodeDecodeError):
        raise KiteAPIError("Kite could not complete login. Please start the official login flow again.") from None
    if payload.get("status") != "success" or not payload.get("data", {}).get("access_token"):
        raise KiteAPIError("Kite did not return an access token. Please sign in again.")
    return payload["data"]["access_token"]


class AppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
            "connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
        )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def log_message(self, format_string, *args):
        # Never log query strings: Kite's callback contains a short-lived request token.
        safe_path = urlsplit(self.path).path
        print(f"{self.address_string()} - {self.command} {safe_path}")

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_callback_page(self, status, message):
        body = (
            "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width'>"
            "<title>Kite connection</title><p>"
            + html.escape(message)
            + "</p><p><a href='/'>Return to Option Lens</a></p>"
        ).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        global KITE_ACCESS_TOKEN
        parsed = urlsplit(self.path)

        if parsed.path == "/api/status":
            self._send_json(200, {
                "configured": bool(KITE_API_KEY and KITE_API_SECRET),
                "connected": bool(KITE_ACCESS_TOKEN),
            })
            return

        if parsed.path == "/api/news/morning":
            try:
                force_refresh = parse_qs(parsed.query).get("force", [""])[0] == "1"
                self._send_json(200, fetch_morning_news(force=force_refresh))
            except NewsFeedError as error:
                self._send_json(502, {"error": str(error)})
            return

        if parsed.path in ("/api/market/derivatives", "/api/market/derivatives/analysis"):
            if not KITE_ACCESS_TOKEN:
                self._send_json(401, {"error": "Connect your Zerodha account through Kite login first."})
                return
            if parsed.path == "/api/market/derivatives":
                try:
                    self._send_json(200, fetch_derivatives_universe())
                except KiteAPIError as error:
                    status = 401 if "session has expired" in str(error).lower() else 502
                    if status == 401:
                        KITE_ACCESS_TOKEN = ""
                        OUTLOOK_CACHE.update({"expires_at": 0.0, "data": None})
                        FO_ANALYSIS_CACHE.update({"key": None, "expires_at": 0.0, "data": None})
                    self._send_json(status, {"error": str(error)})
                return

            query = parse_qs(parsed.query)
            exchange = query.get("exchange", [""])[0].upper()
            symbol = query.get("symbol", [""])[0].upper()
            expiry = query.get("expiry", [""])[0]
            if (
                exchange not in DERIVATIVE_EXCHANGES
                or not re.fullmatch(r"[A-Z0-9&._-]{1,32}", symbol)
                or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", expiry)
            ):
                self._send_json(400, {"error": "Choose a listed F&O underlying and expiry."})
                return
            try:
                self._send_json(200, fetch_derivatives_analysis(exchange, symbol, expiry))
            except KiteAPIError as error:
                status = 401 if "session has expired" in str(error).lower() else 502
                if status == 401:
                    KITE_ACCESS_TOKEN = ""
                    FO_ANALYSIS_CACHE.update({"key": None, "expires_at": 0.0, "data": None})
                self._send_json(status, {"error": str(error)})
            return

        if parsed.path == "/kite/login":
            if not KITE_API_KEY or not KITE_API_SECRET:
                self._send_callback_page(503, "Kite API credentials are not configured on this local server.")
                return
            login_url = f"{KITE_LOGIN}?{urlencode({'v': '3', 'api_key': KITE_API_KEY})}"
            self.send_response(302)
            self.send_header("Location", login_url)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return

        if parsed.path == "/kite/callback":
            query = parse_qs(parsed.query)
            if query.get("status", [""])[0] != "success":
                self._send_callback_page(400, "Zerodha login was not completed.")
                return
            request_token = query.get("request_token", [""])[0]
            if not request_token or not KITE_API_KEY or not KITE_API_SECRET:
                self._send_callback_page(400, "The Kite login callback is incomplete.")
                return
            try:
                KITE_ACCESS_TOKEN = exchange_request_token(request_token)
                OUTLOOK_CACHE.update({"expires_at": 0.0, "data": None})
                FO_ANALYSIS_CACHE.update({"key": None, "expires_at": 0.0, "data": None})
            except KiteAPIError as error:
                self._send_callback_page(502, str(error))
                return
            self.send_response(303)
            self.send_header("Location", "/?kite=connected")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return

        if parsed.path == "/api/market/nifty":
            if not KITE_ACCESS_TOKEN:
                self._send_json(401, {"error": "Connect your Zerodha account through Kite login first."})
                return
            try:
                outlook = fetch_nifty_outlook()
            except KiteAPIError as error:
                status = 401 if "session has expired" in str(error).lower() else 502
                if status == 401:
                    KITE_ACCESS_TOKEN = ""
                    OUTLOOK_CACHE.update({"expires_at": 0.0, "data": None})
                    FO_ANALYSIS_CACHE.update({"key": None, "expires_at": 0.0, "data": None})
                self._send_json(status, {"error": str(error)})
                return
            self._send_json(200, outlook)
            return

        super().do_GET()

    def do_POST(self):
        global KITE_ACCESS_TOKEN
        if urlsplit(self.path).path == "/api/disconnect":
            KITE_ACCESS_TOKEN = ""
            OUTLOOK_CACHE.update({"expires_at": 0.0, "data": None})
            FO_ANALYSIS_CACHE.update({"key": None, "expires_at": 0.0, "data": None})
            self._send_json(200, {"connected": False})
            return
        self._send_json(404, {"error": "Unknown local app endpoint."})


def main():
    port = int(os.environ.get("PORT", "8000"))
    server = ThreadingHTTPServer(("127.0.0.1", port), AppHandler)
    server.daemon_threads = True
    print(f"Option Lens running at http://127.0.0.1:{port}")
    print("Local only: the server is bound to 127.0.0.1 and does not accept network connections.")
    if not KITE_API_KEY or not KITE_API_SECRET:
        print("Kite API credentials are not configured; market data will remain disconnected.")
    scheduler = threading.Thread(target=_news_morning_scheduler, daemon=True)
    scheduler.start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Option Lens.")
    finally:
        server.server_close()


def _news_morning_scheduler():
    while True:
        now = datetime.now(INDIA_TZ)
        next_cutoff = now.replace(hour=9, minute=0, second=0, microsecond=0)
        if next_cutoff <= now:
            next_cutoff += timedelta(days=1)
        time.sleep((next_cutoff - now).total_seconds())
        try:
            fetch_morning_news(force=True)
            print("Morning RSS snapshot fetched for 09:00 IST.")
        except NewsFeedError as error:
            print(f"Morning RSS snapshot unavailable: {error}")


if __name__ == "__main__":
    main()
