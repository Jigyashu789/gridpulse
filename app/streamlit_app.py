"""GridPulse dashboard — reads the artifacts the scheduled pipeline commits to the repo.

    streamlit run app/streamlit_app.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import altair as alt
import pandas as pd
import streamlit as st

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from gridpulse.config import load_settings  # noqa: E402
from gridpulse.dashboard import forecast_frame, load_json, plan_job, recent_market  # noqa: E402
from gridpulse.storage import TimeSeriesStore  # noqa: E402

st.set_page_config(page_title="GridPulse — day-ahead power prices", page_icon="⚡",
                   layout="wide")

_all = load_settings()
settings = _all.for_market(st.sidebar.selectbox("Market", _all.zones))
TZ = settings.market.timezone
ARTIFACTS = settings.path(settings.model.dir)
REPORTS = settings.path(settings.data.reports_dir)
DATA = settings.path(settings.data.dir)

# Fall back to the bundled synthetic demo if the live pipeline has not published yet.
if not (ARTIFACTS / "latest_forecast.json").exists() and (ROOT / "demo").exists():
    ARTIFACTS, REPORTS, DATA = ROOT / "demo/artifacts", ROOT / "demo/reports", ROOT / "demo/data"
    st.warning("Showing synthetic demo data — the live pipeline has not published yet.")


@st.cache_data(ttl=600)
def load_all(art: str, rep: str, data: str):
    store = TimeSeriesStore(Path(data))
    return (load_json(Path(art) / "latest_forecast.json"),
            load_json(Path(rep) / "backtest.json"),
            load_json(Path(art) / "monitoring.json"),
            store.read("prices"), store.read("generation"),
            _csv(Path(rep) / "backtest_predictions.csv.gz", index_col=0, parse_dates=True),
            _csv(Path(rep) / "backtest_decisions.csv"),
            _csv(Path(art) / "live_accuracy.csv"))


def _csv(path: Path, **kw) -> pd.DataFrame:
    return pd.read_csv(path, **kw) if path.exists() else pd.DataFrame()


fc_json, bt, mon, prices, gen, bt_pred, bt_dec, live_acc = load_all(
    str(ARTIFACTS), str(REPORTS), str(DATA))

st.title("⚡ GridPulse")
st.caption(f"Day-ahead electricity price forecasts for {settings.market.bidding_zone} and "
           "cost-optimal scheduling of flexible loads. Data: Energy-Charts (Fraunhofer ISE, "
           "CC BY 4.0), Open-Meteo (CC BY 4.0).")

if fc_json is None:
    st.error("No forecast has been published yet. Run `gridpulse daily` or the GitHub workflow.")
    st.stop()

fc = forecast_frame(fc_json)
local = fc.index.tz_convert(TZ)

c1, c2, c3, c4 = st.columns(4)
c1.metric("Market day", fc_json["market_day"])
c2.metric("Avg forecast price", f"{fc['p50'].mean():.1f} €/MWh")
cheap, dear = fc["p50"].idxmin().tz_convert(TZ), fc["p50"].idxmax().tz_convert(TZ)
c3.metric("Cheapest hour", f"{cheap:%H:%M}", f"{fc['p50'].min():.1f} €/MWh",
          delta_color="off")
c4.metric("Peak hour", f"{dear:%H:%M}", f"{fc['p50'].max():.1f} €/MWh", delta_color="off")

tab_fc, tab_sched, tab_perf, tab_mkt = st.tabs(
    ["Forecast", "Load scheduler", "Model performance", "Market (last 14 days)"])

with tab_fc:
    df = fc.reset_index().assign(time=local.tz_localize(None))
    band = alt.Chart(df).mark_area(opacity=0.25).encode(
        x=alt.X("time:T", title=f"Hour ({TZ})"), y=alt.Y("p10:Q", title="€/MWh"), y2="p90:Q")
    line = alt.Chart(df).mark_line(strokeWidth=2.5).encode(
        x="time:T", y="p50:Q", tooltip=["time:T", "p10:Q", "p50:Q", "p90:Q"])
    naive = alt.Chart(df).mark_line(strokeDash=[4, 4], opacity=0.6).encode(
        x="time:T", y="naive:Q")
    st.altair_chart(band + line + naive, use_container_width=True)
    st.caption("Line: P50 forecast · shaded: P10–P90 range · dashed: same hour yesterday.")
    b = fc_json.get("briefing") or {}
    if b.get("text"):
        st.subheader("Briefing")
        st.write(b["text"])
        st.caption(f"Written by: {b.get('source', 'template')}")

with tab_sched:
    st.write("Plan a flexible load (EV fleet charging, a batch process, a heat pump buffer) "
             "for the forecast day. The comparison is the same energy run as one block from "
             "08:00.")
    a, b_, c = st.columns(3)
    energy = a.number_input("Energy needed (MWh)", 0.1, 500.0, 4.0, 0.5)
    power = b_.number_input("Max power (MW)", 0.1, 100.0, 1.0, 0.1)
    window = c.slider("Allowed window (local hours)", 0, 24, (0, 24))
    contiguous = st.toggle("Must run as one uninterrupted block", value=False)
    risk = st.toggle("Plan on the pessimistic (P90) forecast", value=False)
    hours_avail = window[1] - window[0]
    if energy > power * hours_avail:
        st.error(f"{energy} MWh does not fit in {hours_avail} h at {power} MW.")
    else:
        res = plan_job(fc, TZ, energy, power, window[0], window[1], contiguous, risk)
        s = res["summary"]
        m1, m2, m3 = st.columns(3)
        m1.metric("Optimised cost", f"€{s['cost_optimal_eur']:,.2f}")
        m2.metric("08:00 routine cost", f"€{s['cost_baseline_eur']:,.2f}")
        m3.metric("Saving", f"€{s['saving_eur']:,.2f}", f"{s['saving_pct']:.1f}%")
        ch = res["chart"].reset_index()
        ch["time"] = ch["time"].dt.tz_convert(TZ).dt.tz_localize(None)
        long = ch.melt("time", ["optimal_mw", "routine_mw"], var_name="plan", value_name="MW")
        bars = alt.Chart(long).mark_bar(opacity=0.7).encode(
            x=alt.X("time:T", title=f"Hour ({TZ})"), y="MW:Q", color="plan:N",
            xOffset="plan:N")
        price = alt.Chart(ch).mark_line(color="#888").encode(
            x="time:T", y=alt.Y("price_p50:Q", title="€/MWh"))
        st.altair_chart(alt.layer(bars, price).resolve_scale(y="independent"),
                        use_container_width=True)
        if s.get("co2_optimal_t") is not None:
            st.caption(f"Estimated emissions: {s['co2_optimal_t']:.2f} t CO₂ vs "
                       f"{s['co2_baseline_t']:.2f} t for the routine (proxy: yesterday's "
                       "hourly grid carbon intensity).")

with tab_perf:
    summ = (bt or {}).get("summary") or {}
    if summ.get("days"):
        p1, p2, p3, p4 = st.columns(4)
        p1.metric("Backtest MAE", f"{summ['mae_model']:.2f} €/MWh")
        p2.metric("Naive MAE", f"{min(summ['mae_naive24'], summ['mae_snaive']):.2f} €/MWh")
        p3.metric("Skill vs naive", f"{100 * summ['skill_vs_best_naive']:.0f}%")
        p4.metric("P10–P90 coverage", f"{100 * summ['coverage_p10_p90']:.0f}%", "target 80%",
                  delta_color="off")
        st.caption(f"Rolling-origin backtest over {summ['days']} market days, weekly "
                   "retraining, generated " + bt["generated_at"][:10])
        if not bt_pred.empty:
            last = bt_pred.tail(24 * 14).reset_index().rename(columns={"index": "time"})
            last["time"] = pd.to_datetime(last.iloc[:, 0], utc=True).dt.tz_convert(TZ) \
                .dt.tz_localize(None)
            long = last.melt("time", [c for c in ("y", "p50", "naive24") if c in last],
                             var_name="series", value_name="€/MWh")
            st.altair_chart(alt.Chart(long).mark_line().encode(
                x="time:T", y="€/MWh:Q", color="series:N"), use_container_width=True)
        d = summ.get("decision")
        if d:
            st.write(f"**Decision value** ({d['job']}): scheduling on the forecast saved "
                     f"€{d['saving_vs_routine_eur']:,.0f} ({d['saving_vs_routine_pct']:.1f}%) "
                     f"over {d['days']} days against an 08:00 routine, capturing "
                     f"{100 * d['savings_capture']:.0f}% of the perfect-foresight saving.")
    else:
        st.info("Backtest report not generated yet.")
    st.subheader("Live monitoring")
    if mon and mon.get("live", {}).get("status") == "ok":
        lv, dr = mon["live"], mon.get("drift", {})
        st.write(f"Last {lv['window_days']} days: MAE {lv['mae']:.2f} €/MWh over {lv['hours']} "
                 f"hours, P10–P90 coverage {100 * lv['coverage_p10_p90']:.0f}%"
                 + (f" (naive MAE {lv['mae_naive']:.2f})." if "mae_naive" in lv else "."))
        if dr.get("alert"):
            st.error(f"Drift alert: {dr['reason']}")
        if not live_acc.empty:
            st.line_chart(live_acc.set_index("day")[["mae", "mae_naive"]])
    else:
        st.info("Live scores appear once published forecasts can be compared with actual prices.")

with tab_mkt:
    mk = recent_market(prices, gen)
    if mk.empty:
        st.info("No market data yet.")
    else:
        mk = mk.copy()
        mk.index = mk.index.tz_convert(TZ).tz_localize(None)
        st.line_chart(mk[["price"]], y_label="€/MWh")
        extra = [c for c in ("wind_onshore", "solar", "load") if c in mk]
        if extra:
            st.area_chart(mk[extra], y_label="MW")
        if "carbon_intensity" in mk:
            st.line_chart(mk[["carbon_intensity"]], y_label="g CO₂/kWh")
