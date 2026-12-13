import io
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

import server


class IndicatorTests(unittest.TestCase):
    def test_rsi_is_neutral_for_flat_prices(self):
        values = server.rsi_series([100.0] * 20)
        self.assertEqual(values[14], 50.0)
        self.assertEqual(values[-1], 50.0)

    def test_regime_requires_price_ema_order_and_rsi(self):
        self.assertEqual(server.classify_regime(120, 115, 110, 60), "bullish")
        self.assertEqual(server.classify_regime(90, 95, 100, 40), "bearish")
        self.assertEqual(server.classify_regime(120, 115, 110, 75), "neutral")

    def test_historical_analogs_measure_the_following_close(self):
        closes = [100 + index * 0.2 for index in range(55)]
        ema20 = [close - 1 for close in closes]
        ema50 = [close - 2 for close in closes]
        rsi = [60.0] * len(closes)

        result = server._historical_analogs(closes, ema20, ema50, rsi, "bullish")

        self.assertEqual(result["count"], 4)
        self.assertEqual(result["nextSessionUpPct"], 100)
        self.assertGreater(result["averageNextSessionPct"], 0)

    def test_outlook_includes_five_latest_candles_for_the_next_session_chart(self):
        start = datetime(2026, 1, 1, tzinfo=server.INDIA_TZ)
        candles = []
        for index in range(65):
            close = 100 + index
            candles.append([
                (start + timedelta(days=index)).isoformat(),
                close - 0.5,
                close + 1,
                close - 1,
                close,
                1000,
            ])

        result = server._build_outlook(candles)

        self.assertEqual(len(result["recentCandles"]), 5)
        self.assertEqual(result["recentCandles"][0]["date"], (start + timedelta(days=60)).date().isoformat())
        self.assertEqual(result["recentCandles"][-1]["close"], 164.0)
        self.assertEqual(result["recentCandles"][-1]["high"], 165.0)

    def test_candle_body_classification_does_not_infer_a_reversal(self):
        candle = ["2026-01-01T00:00:00+0530", 100, 102, 98, 100.2, 1000]
        self.assertEqual(server.candle_pattern(candle), "Doji-like")

    @patch("server.urlopen")
    def test_kite_login_uses_the_documented_sha256_checksum(self, open_url):
        response = open_url.return_value.__enter__.return_value
        response.read.return_value = b'{"status":"success","data":{"access_token":"session-token"}}'
        with patch.object(server, "KITE_API_KEY", "public-key"), patch.object(
            server, "KITE_API_SECRET", "private-secret"
        ):
            access_token = server.exchange_request_token("one-time-token")

        request = open_url.call_args.args[0]
        expected = server.hashlib.sha256(
            b"public-keyone-time-tokenprivate-secret"
        ).hexdigest()
        self.assertEqual(access_token, "session-token")
        self.assertIn(f"checksum={expected}".encode(), request.data)

    def test_morning_news_window_ends_at_09_ist(self):
        before_cutoff = datetime(2026, 12, 13, 8, 30, tzinfo=server.INDIA_TZ)
        after_cutoff = datetime(2026, 12, 13, 10, 0, tzinfo=server.INDIA_TZ)

        start, end, final = server.morning_news_window(before_cutoff)
        self.assertEqual(end, before_cutoff)
        self.assertEqual(start, datetime(2026, 12, 12, 9, 0, tzinfo=server.INDIA_TZ))
        self.assertFalse(final)

        start, end, final = server.morning_news_window(after_cutoff)
        self.assertEqual(start, datetime(2026, 12, 12, 9, 0, tzinfo=server.INDIA_TZ))
        self.assertEqual(end, datetime(2026, 12, 13, 9, 0, tzinfo=server.INDIA_TZ))
        self.assertTrue(final)

    @patch("server.urlopen")
    def test_news_feed_keeps_headline_link_and_topic_tags_only(self, open_url):
        payload = (
            b"<rss><channel><item>"
            b"<title>US Federal Reserve rate decision affects global markets</title>"
            b"<link>https://news.example/story</link>"
            b"<pubDate>Sun, 13 Dec 2026 08:30:00 +0530</pubDate>"
            b"<description>Full article text is not retained</description>"
            b"</item></channel></rss>"
        )
        open_url.return_value.__enter__.return_value.read.return_value = payload
        start = datetime(2026, 12, 12, 9, 0, tzinfo=server.INDIA_TZ)
        end = datetime(2026, 12, 13, 9, 0, tzinfo=server.INDIA_TZ)

        items = server._fetch_news_feed("BBC Business", "https://feed.example/rss", False, start, end)

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["url"], "https://news.example/story")
        self.assertIn("rates_and_inflation", items[0]["categories"])
        self.assertNotIn("Full article text is not retained", items[0].values())

    def test_topic_keywords_do_not_match_inside_unrelated_words(self):
        self.assertEqual(
            server._headline_categories("Blast at Serbia explosives factory kills 11"),
            [],
        )

    def test_india_macro_and_policy_headlines_are_relevant(self):
        categories = server._headline_categories("RBI proposes new rules for wilful defaulters")
        self.assertIn("india_macro", categories)

        categories = server._headline_categories("India-Canada trade pact targets higher exports")
        self.assertIn("india_macro", categories)
        self.assertIn("trade_and_geopolitics", categories)

    def test_global_headlines_need_a_clear_indian_market_driver(self):
        self.assertIn(
            "rates_and_inflation",
            server._headline_categories("Federal Reserve rate decision puts pressure on bond yields"),
        )
        self.assertIn(
            "commodities",
            server._headline_categories("Brent crude oil jumps on Strait of Hormuz shipping risk"),
        )
        self.assertIn(
            "commodities",
            server._headline_categories("Gold’s structural bull run remains intact", finance_feed=True),
        )
        self.assertEqual(
            server._headline_categories("Gold gets lighter on wallet, heavier on brides", finance_feed=True),
            [],
        )
        self.assertIn(
            "global_markets",
            server._headline_categories("US Market Outlook: indices resume slide", finance_feed=True),
        )
        self.assertNotIn(
            "india_equities",
            server._headline_categories("US Market Outlook: indices resume slide", finance_feed=True),
        )
        self.assertEqual(
            server._headline_categories("Family of slain chef calls for unity across US"),
            [],
        )
        self.assertEqual(
            server._headline_categories("US government shutdown debate enters third week"),
            [],
        )

    def test_financial_feed_keeps_security_headlines_but_not_general_business(self):
        self.assertIn(
            "india_equities",
            server._headline_categories("Titan Company to raise funds through NCDs", finance_feed=True),
        )
        self.assertEqual(
            server._headline_categories("Fashion report highlights regional preferences", finance_feed=True),
            [],
        )


if __name__ == "__main__":
    unittest.main()
