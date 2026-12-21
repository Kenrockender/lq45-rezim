"""Menjalankan model notebook dan menulis hasilnya ke site/data sebagai JSON.

Logika model sama dengan "LQ45 - DTW dan Optimasi Portofolio.ipynb". Bedanya:
data diunduh sampai hari ini, dan selain tanggal uji 2026 setiap kuartal,
model juga menghitung rekomendasi untuk sesi bursa terakhir.

Jalankan: python pipeline/build.py
"""
import json
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import yfinance as yf
from dtaidistance import dtw_barycenter, dtw_ndim
from scipy.optimize import linprog, minimize
from scipy.spatial.distance import cdist
from sklearn.cluster import KMeans
from sklearn.metrics import silhouette_score

OUT = Path(__file__).resolve().parent.parent / "site" / "data"

H = 63
W = 5
ALPHA = 0.95
LAMBDA = 3
REGIMES = ["Bullish", "Sideways", "Bearish"]
INDEX = "^JKLQ45"

# ---------------------------------------------------------------- konstituen
members = set("""
ACES ADRO AKRA ANTM ASII BBCA BBNI BBRI BBTN BMRI BRPT BSDE BTPS CPIN CTRA ERAA
EXCL GGRM HMSP ICBP INCO INDF INKP INTP ITMG JPFA JSMR KLBF LPPF MNCN PGAS PTBA
PTPP PWON SCMA SMGR SRIL TBIG TKIM TLKM TOWR UNTR UNVR WIKA WSKT
""".split())

changes = [
    ("2020-08-03", "BRPT LPPF WSKT", "MDKA MIKA SMRA"),
    ("2021-02-01", "SCMA SRIL", "MEDC TPIA"),
    ("2021-08-02", "BTPS CTRA", "BRPT TINS"),
    ("2021-09-29", "SMRA", "BUKA"),
    ("2022-02-02", "ACES AKRA BSDE JSMR PWON", "AMRT BFIN EMTK HRUM WSKT"),
    ("2022-06-08", "WSKT", "GOTO"),
    ("2022-08-01", "GGRM PTPP TKIM", "ARTO BRIS INDY"),
    ("2023-02-01", "BFIN ERAA HMSP MIKA MNCN WIKA", "ACES AKRA ESSA SCMA SIDO SRTG"),
    ("2023-08-01", "JPFA TINS", "GGRM MAPI"),
    ("2024-02-01", "INDY SCMA TBIG TPIA", "MBMA MTEL PGEO PTMP"),
    ("2024-05-02", "EMTK PTMP", "AMMN ISAT"),
    ("2024-08-01", "SRTG", "JSMR"),
    ("2024-11-01", "GGRM HRUM", "ADMR SMRA"),
    ("2025-02-03", "BUKA INTP MTEL", "CTRA JPFA MAPA"),
    ("2025-08-01", "ESSA SIDO", "AADI SCMA"),
    ("2025-11-03", "ARTO BRIS JSMR MAPA SMRA", "BUMI DSSA EMTK HEAL NCKL"),
    ("2026-02-02", "ACES", "BREN"),
]

snapshots = {pd.Timestamp("2020-02-03"): sorted(members)}
for date, removed, added in changes:
    assert set(removed.split()) <= members
    assert members.isdisjoint(added.split())
    members = (members - set(removed.split())) | set(added.split())
    assert len(members) == 45
    snapshots[pd.Timestamp(date)] = sorted(members)

# Periode Agustus-Oktober 2026 menurut tabel Wikipedia "LQ45" (44 ticker tercantum).
# Perubahan Mei 2026 (BREN dan DSSA keluar) belum dicatat terpisah.
# PERLU DIVERIFIKASI dengan pengumuman BEI sebelum dipakai di skripsi.
august_2026 = set("""
AADI ADMR ADRO AKRA AMMN AMRT ANTM ASII BBCA BBNI BBRI BBTN BMRI BRPT BUMI CPIN
CUAN DEWA EMTK ESSA EXCL GOTO HRTA ICBP INCO INDF INDY INKP ISAT ITMG JPFA KLBF
MAPI MBMA MDKA MEDC PGAS PGEO PTBA SCMA TLKM UNTR UNVR WIFI
""".split())
snapshots[pd.Timestamp("2026-08-03")] = sorted(august_2026)
# Penggantian saham HSC berlaku 18 Nov 2026: MAPI diganti ERAA, NCKL diganti GGRM,
# satu saham lain diganti PWON (berita Kontan via MSN, 2026-11-17).
# NCKL tidak ada di tabel Wikipedia dan saham yang diganti PWON belum diketahui,
# jadi snapshot ini berisi 46 saham. Lengkapi setelah membaca pengumuman BEI.
snapshots[pd.Timestamp("2026-11-18")] = sorted((august_2026 - {"MAPI", "NCKL"}) | {"ERAA", "GGRM", "PWON"})
memberships = pd.Series(snapshots)

rate_changes = {
    "2019-10-24": 5.00, "2020-02-20": 4.75, "2020-03-19": 4.50,
    "2020-06-18": 4.25, "2020-07-16": 4.00, "2020-11-19": 3.75,
    "2021-02-18": 3.50, "2022-08-23": 3.75, "2022-09-22": 4.25,
    "2022-10-20": 4.75, "2022-11-17": 5.25, "2022-12-22": 5.50,
    "2023-01-19": 5.75, "2023-10-19": 6.00, "2024-04-24": 6.25,
    "2024-09-18": 6.00, "2025-01-15": 5.75, "2025-05-21": 5.50,
    "2025-07-16": 5.25, "2025-08-20": 5.00, "2025-09-17": 4.75,
    "2026-05-20": 5.25,
    # bi.go.id/id/statistik/indikator/bi-rate.aspx, dibaca 2026-12-21
    "2026-06-09": 5.50, "2026-06-18": 5.75, "2026-11-18": 6.00, "2026-12-16": 6.25,
}
bi_rate = pd.Series(rate_changes, dtype=float) / 100
bi_rate.index = pd.to_datetime(bi_rate.index)

timings = {}


def timed(name):
    class T:
        def __enter__(self):
            self.t = time.perf_counter()

        def __exit__(self, *a):
            timings[name] = round((time.perf_counter() - self.t) * 1000, 1)
    return T()


# ---------------------------------------------------------------- data
with timed("unduh_data_ms"):
    stocks = sorted(set().union(*memberships))
    symbols = [s + ".JK" for s in stocks]
    all_symbols = symbols + [INDEX, "GC=F", "IDR=X"]
    opts = dict(start="2019-11-01", auto_adjust=True, progress=False, timeout=30)
    raw = yf.download(all_symbols, threads=8, **opts)
    missing = raw["Close"].reindex(columns=all_symbols).isna().all()
    if missing.any():
        retries = yf.download(missing.index[missing].tolist(), threads=False, **opts)
        raw = raw.combine_first(retries)

close = raw["Close"]
if close.reindex(columns=[INDEX, "GC=F", "IDR=X"]).notna().sum().eq(0).any():
    raise SystemExit("Yahoo Finance belum mengembalikan seri indeks, emas, atau kurs.")
dates = close[INDEX].dropna().index
prices = close.reindex(index=dates, columns=symbols).set_axis(stocks, axis=1)
volume = raw["Volume"].reindex(index=dates, columns=symbols).set_axis(stocks, axis=1)
relative_volume = volume / volume.rolling(20).mean().replace(0, np.nan)

gold_fx = close[["GC=F", "IDR=X"]].shift(freq="D")
gold_fx = gold_fx.reindex(gold_fx.index.union(dates)).ffill().reindex(dates)
annual_rate = bi_rate.reindex(bi_rate.index.union(dates)).ffill().reindex(dates)
risk_free_daily = (1 + annual_rate.shift(1)) ** (1 / 252) - 1

assets = prices.assign(
    Emas=gold_fx.prod(axis=1, min_count=2),
    Kas=(1 + risk_free_daily.fillna(0)).cumprod(),
)
market = close.loc[dates, INDEX]
horizon_returns = assets.pct_change(H, fill_method=None)

test_day = dates[dates.year == 2026][0]
latest_day = dates[-1]
validation = dates[dates.year == 2025][::H]
validation = [d for d in validation if dates[dates.get_loc(d) + H].year == 2025]
test_days = list(dates[dates.get_loc(test_day)::H])
unavailable = prices.columns[prices.isna().all()].tolist()


def members_on(day):
    return memberships.loc[:day].iloc[-1]


def window(day, tickers):
    end = dates.get_loc(day)
    tickers = list(tickers)
    p = prices.iloc[end - H + 1:end + 1][tickers]
    v = relative_volume.loc[p.index, tickers]
    path = np.stack([(p / p.iloc[0] - 1).to_numpy().T, v.to_numpy().T], axis=-1)
    valid = np.isfinite(path).all(axis=(1, 2))
    return pd.Index(tickers)[valid], path[valid]


def matured(day):
    return dates.get_loc(day) + H < len(dates)


def forward(day, tickers):
    end = dates[dates.get_loc(day) + H]
    return prices.loc[end, tickers] / prices.loc[day, tickers] - 1


# ---------------------------------------------------------------- klaster
with timed("latih_klaster_ms"):
    month_end = dates.to_series().groupby(dates.to_period("M")).last()
    history_days = month_end[(month_end >= "2020-04-01") & (month_end < latest_day)].tolist()
    training_days = [d for d in history_days if d.year <= 2024]
    training = np.concatenate([window(d, members_on(d))[1] for d in training_days])
    mean = training.mean(axis=(0, 1))
    scale = training.std(axis=(0, 1))
    scale[scale == 0] = 1
    channel_weight = np.sqrt([0.5, 0.5])

    def transform(path):
        return np.ascontiguousarray((path - mean) / scale * channel_weight)

    def flat(path):
        return path.reshape(len(path), H * 2)

    def distance(left, right, metric="DTW"):
        if metric == "Euclidean":
            return cdist(flat(left), flat(right))
        n = len(left)
        if not n or not len(right):
            return np.empty((n, len(right)))
        return np.asarray(dtw_ndim.distance_matrix_fast(
            np.concatenate([left, right]), block=((0, n), (n, n + len(right))),
            window=W + 1, compact=True, parallel=False,
        )).reshape(n, len(right))

    x_train = transform(training)
    initial = np.random.default_rng(42).choice(len(x_train), 3, replace=False)
    euclidean = KMeans(n_clusters=3, init=flat(x_train[initial]), n_init=1).fit(flat(x_train))
    dtw_centers = x_train[initial].copy()
    for _ in range(25):
        d = distance(x_train, dtw_centers)
        labels = d.argmin(axis=1)
        updated = []
        for group, center in enumerate(dtw_centers):
            group_paths = x_train[labels == group]
            if len(group_paths):
                center = dtw_barycenter.dba_loop(group_paths, c=center.copy(), max_it=10, window=W + 1, use_c=True)
            else:
                center = x_train[d.min(axis=1).argmax()]
            updated.append(center)
        updated = np.stack(updated)
        if np.allclose(updated, dtw_centers, atol=1e-4):
            dtw_centers = updated
            break
        dtw_centers = updated

    centers = {"Euclidean": euclidean.cluster_centers_.reshape(3, H, 2), "DTW": dtw_centers}
    validation_paths = np.concatenate([window(d, members_on(d))[1] for d in validation])
    flat_threshold = np.quantile(abs(validation_paths[:, -1, 0]), 0.25)
    regime = {}
    raw_center_paths = {}
    for method, prototypes in centers.items():
        raw_centers = prototypes / channel_weight * scale + mean
        raw_center_paths[method] = raw_centers
        rows = []
        for price_path, volume_path in raw_centers.transpose(0, 2, 1):
            end_return = price_path[-1]
            slope = np.polyfit(np.arange(H), price_path, 1)[0]
            rising = np.diff(price_path, prepend=price_path[0]) > 0
            rising_volume = volume_path[rising].mean() if rising.any() else np.nan
            label = "Tanpa label"
            if end_return > flat_threshold and slope > 0 and rising_volume > 1:
                label = "Bullish"
            elif end_return < -flat_threshold and slope < 0:
                label = "Bearish"
            elif abs(end_return) <= flat_threshold:
                label = "Sideways"
            rows.append((end_return, slope, rising_volume, label))
        regime[method] = pd.DataFrame(rows, columns=["Return akhir", "Tren", "RV saat naik", "Rezim"])


def cluster_quality(day):
    _, paths = window(day, members_on(day))
    x = transform(paths)
    rows = []
    for metric in centers:
        pairwise = distance(x, x, metric)
        np.fill_diagonal(pairwise, 0)
        for method, prototypes in centers.items():
            groups = distance(x, prototypes, method).argmin(axis=1)
            active = np.unique(groups)
            sil, db = np.nan, np.nan
            if 1 < len(active) < len(x):
                sil = silhouette_score(pairwise, groups, metric="precomputed")
                assigned = distance(x, prototypes, metric)
                scatter = np.asarray([assigned[groups == g, g].mean() for g in active])
                gap = distance(prototypes[active], prototypes[active], metric)
                np.fill_diagonal(gap, np.inf)
                if (gap > 0).all():
                    db = ((scatter[:, None] + scatter) / gap).max(axis=1).mean()
            rows.append({"model": method, "jarak": metric, "silhouette": sil, "db": db, "aktif": int(len(active))})
    return rows


# ---------------------------------------------------------------- analog
with timed("bangun_bank_analog_ms"):
    analog_paths, analog_rows = [], []
    for day in history_days:
        if not matured(day):
            continue
        maturity = dates[dates.get_loc(day) + H]
        tickers, paths = window(day, members_on(day))
        returns = forward(day, tickers)
        valid = np.isfinite(returns).to_numpy()
        tickers = tickers[valid]
        next_tickers, next_paths = window(maturity, tickers)
        next_clusters = distance(transform(next_paths), dtw_centers).argmin(axis=1)
        next_regimes = pd.Series(regime["DTW"].loc[next_clusters, "Rezim"].to_numpy(), index=next_tickers)
        analog_paths.append(transform(paths[valid]))
        analog_rows.append(pd.DataFrame({
            "Selesai": maturity,
            "Return": returns.loc[tickers],
            "Rezim berikutnya": next_regimes.reindex(tickers),
        }))
    analog_paths = np.concatenate(analog_paths)
    analog_data = pd.concat(analog_rows, ignore_index=True)


def cash_forecast(day):
    return (1 + annual_rate.loc[day]) ** (H / 252) - 1


def neighbors(day):
    tickers, paths = window(day, members_on(day))
    x = transform(paths)
    clusters = distance(x, dtw_centers).argmin(axis=1)
    eclusters = distance(x, centers["Euclidean"], "Euclidean").argmin(axis=1)
    eligible = (analog_data["Selesai"] <= day).to_numpy()
    d = distance(x, analog_paths[eligible])
    nearest = np.argsort(d, axis=1, kind="stable")[:, :15]
    return tickers, clusters, np.flatnonzero(eligible)[nearest], np.take_along_axis(d, nearest, axis=1), eclusters, paths


def forecast(day, nearby, k):
    tickers, clusters, nearest, d = nearby[:4]
    idx = nearest[:, :k]
    weights = 1 / (d[:, :k] + 1e-5)
    returns = analog_data["Return"].to_numpy()[idx]
    regimes = analog_data["Rezim berikutnya"].to_numpy()[idx]
    expected = (weights * returns).sum(axis=1) / weights.sum(axis=1)
    vol = returns.std(axis=1, ddof=1)
    result = pd.DataFrame({
        "Rezim": regime["DTW"].loc[clusters, "Rezim"].to_numpy(),
        "Proyeksi return": expected,
        "ASR": (expected - cash_forecast(day)) / np.where(vol > 0, vol, np.nan),
    }, index=tickers)
    labeled = np.isin(regimes, REGIMES).sum(axis=1)
    for label in REGIMES:
        result[label] = (regimes == label).sum(axis=1) / np.where(labeled > 0, labeled, np.nan)
    return result


def realized(day, estimate):
    tickers = estimate.index
    end = dates[dates.get_loc(day) + H]
    next_tickers, paths = window(end, tickers)
    next_clusters = distance(transform(paths), dtw_centers).argmin(axis=1)
    result = estimate.assign(Realisasi=forward(day, tickers))
    result.loc[next_tickers, "Rezim aktual"] = regime["DTW"].loc[next_clusters, "Rezim"].to_numpy()
    return result


def forecast_metrics(result):
    error = (result["Proyeksi return"] - result["Realisasi"]).abs()
    valid = result["Rezim aktual"].isin(REGIMES) & result[REGIMES].notna().all(axis=1)
    actual = result.loc[valid, "Rezim aktual"].to_numpy()[:, None] == np.array(REGIMES)
    brier = ((result.loc[valid, REGIMES] - actual) ** 2).sum(axis=1)
    return {"mae": error.mean(), "brier": brier.mean(), "n_return": int(error.count()), "n_rezim": int(valid.sum())}


with timed("validasi_k_ms"):
    validation_neighbors = {d: neighbors(d) for d in validation}
    validation_scores = {}
    for kk in range(10, 16):
        evaluated = [realized(d, forecast(d, validation_neighbors[d], kk)) for d in validation]
        validation_scores[kk] = forecast_metrics(pd.concat(evaluated))
    k = min(validation_scores, key=lambda kk: validation_scores[kk]["mae"])
    validation_forecasts = {d: forecast(d, validation_neighbors[d], k) for d in validation}

# ---------------------------------------------------------------- optimasi
profiles = {
    "Aggressive": [(0.35, 0.00, 0.10, 0.00), (0.40, 0.00, 0.10, 0.20)],
    "Balanced": [(0.20, 0.10, 0.30, 0.00), (0.25, 0.10, 0.30, 0.20)],
    "Conservative": [(0.15, 0.30, 1.00, 0.00), (0.15, 0.50, 1.00, 0.20)],
}
benchmarks = ["Equal Weight", "Mean–Variance"]


def optimize(day, estimate, strategy, settings=None):
    past = horizon_returns.loc[:day].tail(504)
    current = prices.loc[day, members_on(day)].dropna().index
    if strategy == "Equal Weight":
        return pd.Series(1 / len(current), index=current)
    eligible = current.intersection(past.columns[past.count() >= H])
    cap, dmin, dmax, asr_min = settings or (1, 0, 1, 0)
    if strategy in profiles:
        selected = estimate[
            estimate["Rezim"].eq("Bullish")
            & estimate["Proyeksi return"].gt(cash_forecast(day))
            & estimate["ASR"].gt(asr_min)
        ].index
        eligible = eligible.intersection(selected)
    tickers = eligible.tolist()
    if strategy in profiles:
        tickers += ["Emas", "Kas"]
    scenarios = past[tickers].dropna()
    if not tickers or len(scenarios) < H:
        return None
    mu = scenarios.mean()
    if strategy in profiles:
        mu.loc[eligible] = estimate.loc[eligible, "Proyeksi return"]
        mu["Kas"] = cash_forecast(day)
    n = len(tickers)
    defensive = mu.index.isin(["Emas", "Kas"]).astype(float)
    bounds = [(0, 1 if f else cap) for f in defensive]
    limits = np.array([defensive, -defensive])
    limits_max = np.array([dmax, -dmin])
    ones = np.ones((1, n))
    if strategy == "Conservative":
        s = len(scenarios)
        result = linprog(
            np.r_[np.zeros(n), 1, np.full(s, 1 / (s * (1 - ALPHA)))],
            A_ub=np.vstack([
                np.c_[limits, np.zeros((2, s + 1))],
                np.r_[-mu, np.zeros(s + 1)],
                np.c_[-scenarios.to_numpy(), -np.ones(s), -np.eye(s)],
            ]),
            b_ub=np.r_[limits_max, -mu["Kas"], np.zeros(s)],
            A_eq=np.c_[ones, np.zeros((1, s + 1))], b_eq=[1],
            bounds=bounds + [(None, None)] + [(0, None)] * s, method="highs",
        )
    else:
        feasible = linprog(-mu if strategy == "Aggressive" else np.zeros(n),
                           A_ub=limits, b_ub=limits_max, A_eq=ones, b_eq=[1], bounds=bounds, method="highs")
        if strategy == "Aggressive" or not feasible.success:
            result = feasible
        else:
            cov = scenarios.cov().to_numpy()
            result = minimize(
                lambda w: LAMBDA * (w @ cov @ w) - mu.to_numpy() @ w,
                feasible.x, method="SLSQP", bounds=bounds,
                jac=lambda w: 2 * LAMBDA * cov @ w - mu.to_numpy(),
                constraints=[{"type": "eq", "fun": lambda w: w.sum() - 1},
                             {"type": "ineq", "fun": lambda w: limits_max - limits @ w}],
                options={"ftol": 1e-10},
            )
    if not result.success:
        return None
    weights = pd.Series(np.clip(result.x[:n], 0, 1), index=tickers)
    return weights / weights.sum()


def cvar(returns):
    losses = np.sort(-np.asarray(returns))[::-1]
    tail = len(losses) * (1 - ALPHA)
    w = np.clip(tail - np.arange(len(losses)), 0, 1)
    return losses @ w / tail


def performance(value):
    returns = value.pct_change(fill_method=None).dropna()
    if len(returns) < 2:
        return {"return": value.iloc[-1] / value.iloc[0] - 1}
    excess = returns - risk_free_daily.loc[returns.index]
    me, sd = excess.mean(), excess.std()
    down = np.sqrt(np.minimum(excess, 0).pow(2).mean())
    loss = cvar(returns)
    return {
        "return": value.iloc[-1] / value.iloc[0] - 1,
        "mdd": (1 - value / value.cummax()).max(),
        "cvar": loss,
        "sharpe": me / sd if sd > 0 else np.nan,
        "sortino": me / down if down > 0 else np.nan,
        "starr": me / loss if loss > 0 else np.nan,
    }


def simulate(plans):
    balance = 1.0
    valuation = assets.ffill()
    parts, records = [], []
    for day, target in plans.items():
        feasible = target is not None
        if target is None:
            target = pd.Series({"Kas": 1.0})
        start = dates.get_loc(day)
        hold = valuation.iloc[start:start + H + 1][target.index]
        value = balance * (hold.div(hold.iloc[0]) @ target)
        balance = value.iloc[-1]
        parts.append(value if not parts else value.iloc[1:])
        records.append({"Tanggal": day, "Layak": feasible, **performance(value)})
    return pd.concat(parts), pd.DataFrame(records).set_index("Tanggal")


with timed("tuning_profil_ms"):
    profile_score = {"Aggressive": ("return", 1), "Balanced": ("sharpe", 1), "Conservative": ("cvar", -1)}
    chosen, tuning = {}, []
    for profile, variants in profiles.items():
        metric, direction = profile_score[profile]
        scores = {}
        for settings in variants:
            plans = {d: optimize(d, validation_forecasts[d], profile, settings) for d in validation}
            _, report = simulate(plans)
            avg = report.loc[report["Layak"], metric].mean()
            cov_ = int(report["Layak"].sum())
            scores[settings] = (cov_, direction * avg if pd.notna(avg) else -np.inf)
            tuning.append({"profil": profile, "maks_saham": settings[0], "min_defensif": settings[1],
                           "maks_defensif": settings[2], "min_asr": settings[3], "periode_layak": cov_,
                           "metrik": metric, "rata_rata": avg})
        chosen[profile] = max(scores, key=scores.get)
    for row in tuning:
        row["terpilih"] = chosen[row["profil"]] == (row["maks_saham"], row["min_defensif"], row["maks_defensif"], row["min_asr"])


# ---------------------------------------------------------------- keluaran
def clean(obj):
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if isinstance(obj, (pd.Timestamp, datetime)):
        return obj.strftime("%Y-%m-%d")
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        return None if not np.isfinite(obj) else round(float(obj), 6)
    if isinstance(obj, np.bool_):
        return bool(obj)
    return obj


def curve_points(series):
    return [[d.strftime("%Y-%m-%d"), v] for d, v in series.items()]


def evaluate(day, kind):
    stage = {}
    t0 = time.perf_counter()
    nearby = neighbors(day)
    tickers, clusters, _, _, eclusters, paths = nearby
    stage["klaster_knn_ms"] = (time.perf_counter() - t0) * 1000
    t0 = time.perf_counter()
    est = forecast(day, nearby, k)
    stage["proyeksi_ms"] = (time.perf_counter() - t0) * 1000
    t0 = time.perf_counter()
    weights = {s: optimize(day, est, s, chosen.get(s)) for s in [*profiles, *benchmarks]}
    stage["optimasi_ms"] = (time.perf_counter() - t0) * 1000
    stage["total_ms"] = sum(stage.values())

    is_matured = matured(day)
    if is_matured:
        est = realized(day, est)

    rows = []
    for i, t in enumerate(tickers):
        r = est.loc[t]
        rows.append({
            "ticker": t, "rezim": r["Rezim"], "klaster_dtw": int(clusters[i]), "klaster_euc": int(eclusters[i]),
            "proyeksi": r["Proyeksi return"], "asr": r["ASR"],
            "p": [r["Bullish"], r["Sideways"], r["Bearish"]],
            "realisasi": r.get("Realisasi") if is_matured else None,
            "rezim_aktual": r.get("Rezim aktual") if is_matured else None,
            "lintasan": [round(float(v), 5) for v in paths[i, :, 0]],
            "rv": [round(float(v), 3) for v in paths[i, :, 1]],
        })

    start = dates.get_loc(day)
    held = dates[start:start + H + 1]
    sessions = len(held) - 1
    out_perf, out_curves = {}, {}
    if sessions >= 1:
        lq = market.loc[held] / market.loc[day]
        out_curves["LQ45"] = curve_points(lq)
        out_perf["LQ45"] = performance(lq)
        for s, w in weights.items():
            if w is None:
                continue
            value, _ = simulate({day: w})
            out_curves[s] = curve_points(value)
            out_perf[s] = performance(value)

    data = {
        "tanggal": day, "jenis": kind, "selesai": is_matured, "sesi_berjalan": sessions,
        "akhir_periode": held[-1], "kas_63": cash_forecast(day), "bi_rate": annual_rate.loc[day],
        "saham": rows,
        "bobot": {s: (None if w is None else {a: v for a, v in w.items() if v > 1e-6}) for s, w in weights.items()},
        "kinerja": out_perf, "kurva": out_curves,
        "kualitas": cluster_quality(day),
        "metrik_proyeksi": forecast_metrics(est) if is_matured else None,
        "latensi": stage,
    }
    return data


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "d").mkdir(exist_ok=True)
    plan = [(d, "validasi") for d in validation] + [(d, "uji") for d in test_days]
    if latest_day not in test_days:
        plan.append((latest_day, "terbaru"))
    index = []
    test_weights = {}
    for day, kind in plan:
        data = evaluate(day, kind)
        name = day.strftime("%Y-%m-%d")
        (OUT / "d" / f"{name}.json").write_text(json.dumps(clean(data), ensure_ascii=False), encoding="utf-8")
        index.append({"tanggal": name, "jenis": kind, "selesai": data["selesai"], "sesi": data["sesi_berjalan"]})
        if kind == "uji":
            test_weights[day] = data["bobot"]
        print(name, kind, round(data["latensi"]["total_ms"]), "ms")

    # Backtest bergulir 2026: penyesuaian bobot tiap 63 sesi sejak tanggal uji pertama.
    chain_curves, chain_perf, chain_rows = {}, {}, []
    lq = market.loc[test_day:] / market.loc[test_day]
    chain_curves["LQ45"] = curve_points(lq)
    chain_perf["LQ45"] = performance(lq)
    for s in [*profiles, *benchmarks]:
        plans = {d: (None if test_weights[d][s] is None else pd.Series(test_weights[d][s])) for d in test_days}
        value, report = simulate(plans)
        chain_curves[s] = curve_points(value)
        chain_perf[s] = performance(value)
        for d, r in report.iterrows():
            chain_rows.append({"strategi": s, "tanggal": d, "layak": r["Layak"], "return": r["return"]})

    backtest = {"mulai": test_day, "akhir": dates[-1], "kurva": chain_curves, "kinerja": chain_perf, "periode": chain_rows}
    (OUT / "backtest.json").write_text(json.dumps(clean(backtest), ensure_ascii=False), encoding="utf-8")

    meta = {
        "dibuat": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "data_awal": dates[0], "data_akhir": dates[-1], "tanggal": index,
        "saham_tanpa_data": unavailable, "k": k,
        "skor_validasi": [{"k": kk, **v} for kk, v in validation_scores.items()],
        "tuning": tuning,
        "rezim_pusat": {m: regime[m].assign(lintasan=[list(np.round(p[:, 0], 5)) for p in raw_center_paths[m]]).to_dict("records") for m in centers},
        "ambang_sideways": flat_threshold,
        "latensi_latih": timings,
        "parameter": {"H": H, "W": W, "alpha": ALPHA, "lambda": LAMBDA},
    }
    (OUT / "meta.json").write_text(json.dumps(clean(meta), ensure_ascii=False), encoding="utf-8")
    print("selesai", timings)


if __name__ == "__main__":
    main()
