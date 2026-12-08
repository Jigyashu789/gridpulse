"""Energy-Charts (Fraunhofer ISE) client: day-ahead prices and generation mix.

Free, no key, but rate limited (about 2 requests/minute per endpoint), so requests are
throttled per endpoint and long ranges are fetched in chunks. Both the v2 envelope
(`data: [{timestamp, values: {series: value}}]`) and the v1 layout (`unix_seconds` + arrays)
are parsed, so a format change upstream degrades gracefully instead of breaking ingestion.

Data licence: CC BY 4.0 (Bundesnetzagentur | SMARD.de) for DE-LU; attribution to
Energy-Charts.info is required.
"""

from __future__ import annotations

import logging
import re
from datetime import date, timedelta

import numpy as np
import pandas as pd

from gridpulse.sources.http import ThrottledSession

logger = logging.getLogger(__name__)
BASE = "https://api.energy-charts.info"

# Operational emission factors, gCO2 per kWh produced (approximate, IPCC/UBA-style values).
EMISSION_FACTORS = {
    "lignite": 1100,
    "hard_coal": 900,
    "gas": 400,
    "oil": 800,
    "other_fossil": 700,
    "biomass": 0,  # treated as renewable for the operational factor
    "nuclear": 0,
    "wind_onshore": 0,
    "wind_offshore": 0,
    "solar": 0,
    "hydro": 0,
    "other": 300,
}


# --------------------------------------------------------------------------- parsing


def _to_utc_index(ts: list) -> pd.DatetimeIndex:
    if not ts:
        return pd.DatetimeIndex([], tz="UTC")
    if isinstance(ts[0], (int, float, np.integer, np.floating)):
        return pd.to_datetime(np.asarray(ts, dtype="int64"), unit="s", utc=True)
    return pd.DatetimeIndex(pd.to_datetime(pd.Series(ts), utc=True))


def parse_series_response(payload: dict) -> pd.DataFrame:
    """Return a UTC-indexed frame with one column per series, from a v2 or v1 payload."""
    if isinstance(payload, dict) and isinstance(payload.get("data"), list):  # v2 envelope
        rows = payload["data"]
        idx = _to_utc_index([r.get("timestamp") for r in rows])
        frame = pd.DataFrame([r.get("values") or {} for r in rows], index=idx)
        return frame.apply(pd.to_numeric, errors="coerce").sort_index()
    if isinstance(payload, dict) and "unix_seconds" in payload:  # v1
        idx = _to_utc_index(payload["unix_seconds"])
        cols: dict[str, list] = {}
        if "price" in payload:
            cols["price"] = payload["price"]
        for pt in payload.get("production_types", []):
            cols[pt["name"]] = pt["data"]
        frame = pd.DataFrame(cols, index=idx)
        return frame.apply(pd.to_numeric, errors="coerce").sort_index()
    raise ValueError(f"Unrecognised Energy-Charts payload with keys {list(payload)[:8]}")


def price_column(frame: pd.DataFrame) -> pd.Series:
    """Pick the price series from a parsed price payload, whatever it is called."""
    for col in frame.columns:
        if "price" in col.lower():
            return frame[col]
    if frame.shape[1] == 1:
        return frame.iloc[:, 0]
    raise ValueError(f"No price series among {list(frame.columns)}")


_CANON = [
    ("load", r"^load$|^load\b|^total load|grid load"),
    ("residual_load", r"residual load"),
    ("renewable_share", r"renewable share"),
    ("wind_offshore", r"wind offshore"),
    ("wind_onshore", r"wind onshore"),
    ("solar", r"solar"),
    ("lignite", r"lignite|brown coal"),
    ("hard_coal", r"hard coal"),
    ("gas", r"\bgas\b"),
    ("oil", r"\boil\b"),
    ("nuclear", r"nuclear"),
    ("biomass", r"biomass"),
    ("hydro", r"hydro"),
    ("cross_border", r"cross border|import|export"),
    ("other_fossil", r"others? fossil|fossil others?"),
    ("other", r"^others?$|other renewables|waste|geothermal"),
]


def canonical_generation(frame: pd.DataFrame) -> pd.DataFrame:
    """Map Energy-Charts production names (e.g. 'Fossil brown coal / lignite') to canonical
    columns and sum duplicates (several hydro types -> hydro)."""
    out: dict[str, pd.Series] = {}
    for col in frame.columns:
        name = re.sub(r"[_\-]+", " ", str(col)).lower().strip()
        if "consumption" in name:  # pumped-storage pumping is load, not generation
            continue
        for canon, pattern in _CANON:
            if re.search(pattern, name):
                prev = out.get(canon)
                out[canon] = frame[col] if prev is None else prev.add(frame[col], fill_value=0)
                break
    return pd.DataFrame(out, index=frame.index)


GENERATION_TYPES = [k for k in EMISSION_FACTORS]


def add_mix_metrics(gen: pd.DataFrame) -> pd.DataFrame:
    """Total generation, renewable share and production-based carbon intensity (g/kWh)."""
    gen = gen.copy()
    present = [c for c in GENERATION_TYPES if c in gen]
    produced = gen[present].clip(lower=0)
    total = produced.sum(axis=1)
    renewables = produced[[c for c in present if EMISSION_FACTORS[c] == 0 and c != "nuclear"]]
    gen["generation_total"] = total
    with np.errstate(divide="ignore", invalid="ignore"):
        gen["renewable_share_calc"] = (renewables.sum(axis=1) / total).where(total > 0)
        emissions = sum(produced[c] * EMISSION_FACTORS[c] for c in present)
        gen["carbon_intensity"] = (emissions / total).where(total > 0)
    return gen


def to_hourly(frame: pd.DataFrame) -> pd.DataFrame:
    """Day-ahead products moved to 15-minute resolution in Oct 2025; generation is 15-minute
    too. Everything is aggregated to hourly means for modelling."""
    if frame.empty:
        return frame
    return frame.resample("1h").mean()


# --------------------------------------------------------------------------- client


class EnergyChartsClient:
    def __init__(self, session: ThrottledSession | None = None, base: str = BASE):
        # Separate throttle keys per endpoint: the limit applies per endpoint.
        self.session = session or ThrottledSession(
            {"price": 31.0, "public_power": 31.0, "public_power_forecast": 31.0}
        )
        self.base = base
        self.licenses: dict[str, str] = {}  # bidding zone -> licence text sent with prices

    def _get(self, endpoint: str, params: dict) -> pd.DataFrame:
        last_err: Exception | None = None
        for path in (f"/v2/{endpoint}", f"/{endpoint}"):
            try:
                payload = self.session.get_json(self.base + path, params=params, key=endpoint)
                lic = _find_license(payload)
                if lic and "bzn" in params:
                    self.licenses[params["bzn"]] = lic
                frame = parse_series_response(payload)
                logger.info("%s %s -> %d rows, series=%s", path, params, len(frame),
                            list(frame.columns)[:12])
                return frame
            except Exception as err:  # try the other API version
                last_err = err
                logger.warning("%s failed (%s), trying fallback", path, err)
        raise RuntimeError(f"Energy-Charts {endpoint} failed") from last_err

    @staticmethod
    def _chunks(start: date, end: date, days: int):
        cur = start
        while cur <= end:
            nxt = min(cur + timedelta(days=days - 1), end)
            yield cur, nxt
            cur = nxt + timedelta(days=1)

    def prices(self, bzn: str, start: date, end: date, chunk_days: int = 31) -> pd.Series:
        parts = []
        for a, b in self._chunks(start, end, chunk_days):
            frame = self._get("price", {"bzn": bzn, "start": a.isoformat(), "end": b.isoformat()})
            parts.append(price_column(frame))
        s = pd.concat(parts).sort_index()
        s = s[~s.index.duplicated(keep="last")]
        return to_hourly(s.to_frame("price"))["price"]

    def generation(self, country: str, start: date, end: date, chunk_days: int = 7) -> pd.DataFrame:
        parts, failed = [], []
        for a, b in self._chunks(start, end, chunk_days):
            try:  # keep what is available: some countries lag or have gaps
                params = {"country": country, "start": a.isoformat(), "end": b.isoformat()}
                frame = self._get("public_power", params)
                parts.append(canonical_generation(frame))
            except RuntimeError as err:
                failed.append(f"{a}..{b}")
                logger.warning("generation %s %s..%s unavailable: %s", country, a, b, err)
        if not parts:
            raise RuntimeError(f"no generation data for {country} ({len(failed)} chunks failed)")
        gen = pd.concat(parts).sort_index()
        gen = gen[~gen.index.duplicated(keep="last")]
        return add_mix_metrics(to_hourly(gen))


OPEN_LICENSE_MARKERS = ("CC BY", "CC-BY", "creativecommons.org/licenses/by/")


def _find_license(payload) -> str | None:
    """Licence text from an Energy-Charts payload (top level or a v2 meta block)."""
    if isinstance(payload, dict):
        for key in ("license_info", "license", "licence"):
            if isinstance(payload.get(key), str):
                return payload[key]
        for v in payload.values():
            if isinstance(v, dict):
                found = _find_license(v)
                if found:
                    return found
    return None


def is_open_license(text: str | None) -> bool:
    return bool(text) and any(m.lower() in text.lower() for m in OPEN_LICENSE_MARKERS)
