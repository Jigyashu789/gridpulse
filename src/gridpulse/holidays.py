"""National public holidays for the supported markets (no external dependency). Holidays
behave like Sundays: lower demand, lower prices. Only nationwide holidays are included."""

from __future__ import annotations

from datetime import date, timedelta
from functools import lru_cache


def easter_sunday(year: int) -> date:
    """Anonymous Gregorian algorithm (Meeus/Jones/Butcher)."""
    a = year % 19
    b, c = divmod(year, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7  # noqa: E741
    m = (a + 11 * h + 22 * l) // 451
    month, day = divmod(h + l - 7 * m + 114, 31)
    return date(year, month, day + 1)


# Offsets from Easter Sunday and fixed (month, day) dates per calendar.
_EASTER = {
    "DE": (-2, 1, 39, 50),          # Good Friday, Easter Monday, Ascension, Whit Monday
    "NL": (-2, 1, 39, 50),          # Good Friday is widely observed in business
    "BE": (1, 39, 50),
    "AT": (1, 39, 50, 60),          # + Corpus Christi
    "FR": (1, 39, 50),
    "CH": (-2, 1, 39, 50),          # Good Friday, Easter Monday, Ascension, Whit Monday
    "CZ": (-2, 1),
    "DK": (-3, -2, 1, 39, 50),      # Maundy Thursday, Good Friday, Easter Monday, ...
    "HU": (-2, 1, 50),
    "IT": (1,),
    "NO": (-3, -2, 1, 39, 50),
    "PL": (1, 60),                  # Easter Monday, Corpus Christi
    "SE": (-2, 1, 39),
    "SI": (1,),
}
_FIXED = {
    "DE": ((1, 1), (5, 1), (10, 3), (12, 25), (12, 26)),
    "NL": ((1, 1), (4, 27), (12, 25), (12, 26)),            # King's Day
    "BE": ((1, 1), (5, 1), (7, 21), (8, 15), (11, 1), (11, 11), (12, 25)),
    "AT": ((1, 1), (1, 6), (5, 1), (8, 15), (10, 26), (11, 1), (12, 8), (12, 25), (12, 26)),
    "FR": ((1, 1), (5, 1), (5, 8), (7, 14), (8, 15), (11, 1), (11, 11), (12, 25)),
    "CH": ((1, 1), (1, 2), (8, 1), (12, 25), (12, 26)),
    "CZ": ((1, 1), (5, 1), (5, 8), (7, 5), (7, 6), (9, 28), (10, 28), (11, 17), (12, 24),
           (12, 25), (12, 26)),
    "DK": ((1, 1), (6, 5), (12, 24), (12, 25), (12, 26), (12, 31)),
    "HU": ((1, 1), (3, 15), (5, 1), (8, 20), (10, 23), (11, 1), (12, 24), (12, 25), (12, 26)),
    "IT": ((1, 1), (1, 6), (4, 25), (5, 1), (6, 2), (8, 15), (11, 1), (12, 8), (12, 25),
           (12, 26)),
    "NO": ((1, 1), (5, 1), (5, 17), (12, 25), (12, 26)),
    "PL": ((1, 1), (1, 6), (5, 1), (5, 3), (8, 15), (11, 1), (11, 11), (12, 24), (12, 25),
           (12, 26)),
    "SE": ((1, 1), (1, 6), (5, 1), (6, 6), (12, 24), (12, 25), (12, 26), (12, 31)),
    "SI": ((1, 1), (1, 2), (2, 8), (4, 27), (5, 1), (5, 2), (6, 25), (8, 15), (10, 31),
           (11, 1), (12, 25), (12, 26)),
}
CALENDARS = tuple(_FIXED)


@lru_cache(maxsize=256)
def national_holidays(year: int, calendar: str = "DE") -> frozenset[date]:
    cal = calendar.upper()
    if cal not in _FIXED:
        return frozenset()
    easter = easter_sunday(year)
    days = {easter + timedelta(days=o) for o in _EASTER[cal]}
    days |= {date(year, m, d) for m, d in _FIXED[cal]}
    if cal == "NL" and date(year, 4, 27).weekday() == 6:  # King's Day moves to Saturday
        days.discard(date(year, 4, 27))
        days.add(date(year, 4, 26))
    if cal == "NL" and year % 5 == 0:  # Liberation Day is a day off every fifth year
        days.add(date(year, 5, 5))
    if cal == "SE":  # Midsummer Eve: the Friday between 19 and 25 June
        days.add(next(date(year, 6, d) for d in range(19, 26) if date(year, 6, d).weekday() == 4))
    return frozenset(days)


def german_holidays(year: int) -> frozenset[date]:
    return national_holidays(year, "DE")


def is_holiday(d: date, calendar: str = "DE") -> bool:
    return d in national_holidays(d.year, calendar)
