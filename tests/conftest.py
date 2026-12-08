import pandas as pd
import pytest

from gridpulse.synthetic import make_market


@pytest.fixture(scope="session")
def market() -> pd.DataFrame:
    return make_market(days=120, end="2026-11-30", seed=3)
