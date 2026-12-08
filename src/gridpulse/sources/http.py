"""Polite HTTP: per-host throttling, Retry-After on 429, bounded retries."""

from __future__ import annotations

import logging
import time
from urllib.parse import urlparse

import requests

logger = logging.getLogger(__name__)
USER_AGENT = "GridPulse/0.1 (+https://github.com/Jigyashu789/gridpulse)"


class ThrottledSession:
    def __init__(self, min_interval_s: dict[str, float] | None = None, timeout_s: float = 60):
        self.session = requests.Session()
        self.session.headers["User-Agent"] = USER_AGENT
        self.min_interval_s = min_interval_s or {}
        self.timeout_s = timeout_s
        self._last_call: dict[str, float] = {}

    def _wait(self, key: str) -> None:
        interval = self.min_interval_s.get(key, 0.0)
        elapsed = time.monotonic() - self._last_call.get(key, -1e9)
        if elapsed < interval:
            time.sleep(interval - elapsed)

    def get_json(self, url: str, params: dict | None = None, retries: int = 4,
                 key: str | None = None):
        key = key or urlparse(url).netloc
        last_err: Exception | None = None
        for attempt in range(retries):
            self._wait(key)
            self._last_call[key] = time.monotonic()
            try:
                resp = self.session.get(url, params=params, timeout=self.timeout_s)
            except requests.RequestException as err:
                last_err = err
                time.sleep(2**attempt)
                continue
            if resp.status_code == 429:
                wait = float(resp.headers.get("Retry-After", 30 * (attempt + 1)))
                logger.warning("429 from %s, waiting %.0fs", key, wait)
                time.sleep(wait)
                continue
            if resp.status_code >= 500:
                last_err = RuntimeError(f"{resp.status_code} from {url}")
                time.sleep(2**attempt * 5)
                continue
            resp.raise_for_status()
            return resp.json()
        raise RuntimeError(f"GET {url} failed after {retries} attempts") from last_err
