"""Time-series store: one gzipped CSV per dataset, UTC index, idempotent upserts.

Data lives in the git repository and is updated by the scheduled GitHub Actions pipeline, so
every forecast is reproducible from the commit that produced it. The interface is small
(read / upsert / append_log) so a cloud database backend can replace it without touching
the pipeline.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd


class TimeSeriesStore:
    def __init__(self, directory: str | Path) -> None:
        self.dir = Path(directory)
        self.dir.mkdir(parents=True, exist_ok=True)

    def _path(self, name: str) -> Path:
        return self.dir / f"{name}.csv.gz"

    def exists(self, name: str) -> bool:
        return self._path(name).exists()

    def read(self, name: str) -> pd.DataFrame:
        path = self._path(name)
        if not path.exists():
            return pd.DataFrame(index=pd.DatetimeIndex([], tz="UTC", name="timestamp"))
        frame = pd.read_csv(path, index_col=0)
        frame.index = pd.to_datetime(frame.index, utc=True)
        frame.index.name = "timestamp"
        return frame.sort_index()

    def upsert(self, name: str, new: pd.DataFrame | pd.Series) -> pd.DataFrame:
        """Merge by timestamp; newer values win, NaNs never overwrite known values."""
        if isinstance(new, pd.Series):
            new = new.to_frame()
        new = new.copy()
        new.index = pd.to_datetime(new.index, utc=True)
        old = self.read(name)
        merged = new.combine_first(old) if not old.empty else new
        merged = merged.sort_index()
        merged.index.name = "timestamp"
        merged.to_csv(self._path(name), compression="gzip", float_format="%.4f")
        return merged

    def append_log(self, name: str, rows: pd.DataFrame) -> None:
        """Append-only log (e.g. every forecast ever published), deduplicated on all keys."""
        path = self._path(name)
        if path.exists():
            old = pd.read_csv(path)
            rows = pd.concat([old, rows], ignore_index=True)
        key_cols = [c for c in ("issued_at", "target_time") if c in rows]
        rows = rows.drop_duplicates(subset=key_cols or None, keep="last")
        rows.to_csv(path, index=False, compression="gzip", float_format="%.4f")

    def read_log(self, name: str) -> pd.DataFrame:
        path = self._path(name)
        if not path.exists():
            return pd.DataFrame()
        log = pd.read_csv(path)
        for col in ("issued_at", "target_time"):
            if col in log:
                log[col] = pd.to_datetime(log[col], utc=True)
        return log
