"""GridPulse Feed: rates, cheapest windows, evcc format and the index."""

import json

import pandas as pd

from gridpulse.feed import build_feed, cheapest_windows, feed_rates, write_feed, write_feed_index

TZ = "Europe/Berlin"


def _inputs():
    idx = pd.date_range("2026-12-27T23:00Z", periods=24, freq="1h")
    prices = pd.DataFrame({"price": [50.0 + (i % 6) * 10 for i in range(24)]}, index=idx)
    fc_idx = pd.date_range("2026-12-28T23:00Z", periods=24, freq="1h")
    fc = {"issued_at": "2026-12-28T13:00:00+00:00", "market_day": "2026-12-29",
          "hours": [{"time": t.isoformat(), "p10": 5.0, "p50": 20.0 + i, "p90": 40.0}
                    for i, t in enumerate(fc_idx)]}
    # overlap: one forecast hour that is already published must not override it
    prices.loc[fc_idx[0]] = 99.0
    return prices, fc


def test_rates_prefer_published_and_convert_to_kwh():
    prices, fc = _inputs()
    rates = feed_rates(prices, fc, TZ)
    assert rates[0]["start"] == "2026-12-27T23:00:00Z" and rates[0]["value"] == 0.05
    first_fc_hour = next(r for r in rates if r["start"] == "2026-12-28T23:00:00Z")
    assert first_fc_hour["type"] == "published" and first_fc_hour["value"] == 0.099
    fcs = [r for r in rates if r["type"] == "forecast"]
    assert len(fcs) == 23 and fcs[0]["p10"] == 0.005 and fcs[0]["p90"] == 0.04
    starts = [r["start"] for r in rates]
    assert starts == sorted(starts) and len(set(starts)) == len(starts)


def test_cheapest_windows_are_future_and_consecutive():
    prices, fc = _inputs()
    rates = feed_rates(prices, fc, TZ)
    wins = cheapest_windows(rates, pd.Timestamp("2026-12-28T13:00Z"))
    assert [w["hours"] for w in wins] == [1, 2, 3, 4]
    for w in wins:
        assert pd.Timestamp(w["start"]) >= pd.Timestamp("2026-12-28T13:00Z")
        assert pd.Timestamp(w["end"]) - pd.Timestamp(w["start"]) == pd.Timedelta(hours=w["hours"])
    assert wins[0]["includes_forecast"]  # forecast hours at 0.021 beat published ones here


def test_build_and_write(tmp_path):
    prices, fc = _inputs()
    feed = build_feed(prices, fc, TZ, "DE-LU", "Germany–Luxembourg", "https://x.test")
    assert feed["unit"] == "EUR/kWh" and feed["estimated"] is False
    assert feed["evcc_url"] == "https://x.test/feed/v1/DE-LU.evcc.json"
    write_feed(feed, tmp_path)
    evcc = json.loads((tmp_path / "DE-LU.evcc.json").read_text())
    assert set(evcc[0]) == {"start", "end", "value"} and len(evcc) == len(feed["rates"])
    write_feed_index(tmp_path, [{"zone": "DE-LU", "name": "DE"}, {"zone": "NL", "name": "NL"}])
    idx = json.loads((tmp_path / "index.json").read_text())
    assert [m["zone"] for m in idx["markets"]] == ["DE-LU"]  # NL has no feed file


def test_estimated_flag_passes_through():
    prices, fc = _inputs()
    fc["estimated"] = {"missing_price_hours": 48}
    assert build_feed(prices, fc, TZ, "DE-LU", "DE")["estimated"] is True
