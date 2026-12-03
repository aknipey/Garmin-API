"""Small, dependency-free statistics toolkit (no numpy needed)."""
from __future__ import annotations

import math
import random
from typing import Callable, Sequence


def mean(xs: Sequence[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def median(xs: Sequence[float]) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def stdev(xs: Sequence[float]) -> float | None:
    if len(xs) < 2:
        return None
    m = sum(xs) / len(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))


def quantile(xs: Sequence[float], q: float) -> float | None:
    if not xs:
        return None
    s = sorted(xs)
    pos = (len(s) - 1) * q
    lo, hi = math.floor(pos), math.ceil(pos)
    return s[lo] + (s[hi] - s[lo]) * (pos - lo)


def pearson(x: Sequence[float], y: Sequence[float]) -> float | None:
    n = len(x)
    if n < 4:
        return None
    mx, my = sum(x) / n, sum(y) / n
    sxx = sum((a - mx) ** 2 for a in x)
    syy = sum((b - my) ** 2 for b in y)
    if sxx <= 1e-12 or syy <= 1e-12:
        return None
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    return max(-1.0, min(1.0, sxy / math.sqrt(sxx * syy)))


def ranks(xs: Sequence[float]) -> list[float]:
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    r = [0.0] * len(xs)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        avg = (i + j) / 2 + 1
        for k in range(i, j + 1):
            r[order[k]] = avg
        i = j + 1
    return r


def spearman(x: Sequence[float], y: Sequence[float]) -> float | None:
    return pearson(ranks(x), ranks(y))


def _phi(z: float) -> float:
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def p_value(r: float | None, n: int) -> float | None:
    """Two-sided p-value via Fisher z (approximate, assumes independence)."""
    if r is None or n < 5:
        return None
    r = max(-0.9999, min(0.9999, r))
    z = math.atanh(r) * math.sqrt(n - 3)
    return 2 * (1 - _phi(abs(z)))


def linreg(x: Sequence[float], y: Sequence[float]) -> tuple[float, float, float] | None:
    """Returns (slope, intercept, r2)."""
    n = len(x)
    if n < 3:
        return None
    mx, my = sum(x) / n, sum(y) / n
    sxx = sum((a - mx) ** 2 for a in x)
    if sxx <= 1e-12:
        return None
    sxy = sum((a - mx) * (b - my) for a, b in zip(x, y))
    slope = sxy / sxx
    icpt = my - slope * mx
    r = pearson(x, y)
    return slope, icpt, (r * r if r is not None else 0.0)


def residualize(y: Sequence[float], controls: Sequence[Sequence[float]]) -> list[float]:
    """Residuals of y after OLS on the control columns (with intercept)."""
    if not controls:
        m = sum(y) / len(y)
        return [v - m for v in y]
    rows = [[1.0] + [c[i] for c in controls] for i in range(len(y))]
    beta = ols(rows, list(y), lam=1e-9, penalize_first=False)
    if beta is None:
        m = sum(y) / len(y)
        return [v - m for v in y]
    return [y[i] - sum(b * v for b, v in zip(beta, rows[i])) for i in range(len(y))]


def partial_corr(x: Sequence[float], y: Sequence[float], controls: Sequence[Sequence[float]]) -> float | None:
    if len(x) < 6:
        return None
    return pearson(residualize(x, controls), residualize(y, controls))


def solve(a: list[list[float]], b: list[float]) -> list[float] | None:
    """Gaussian elimination with partial pivoting."""
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(m[r][col]))
        if abs(m[piv][col]) < 1e-12:
            return None
        m[col], m[piv] = m[piv], m[col]
        for r in range(n):
            if r != col:
                f = m[r][col] / m[col][col]
                if f:
                    for c in range(col, n + 1):
                        m[r][c] -= f * m[col][c]
    return [m[i][n] / m[i][i] for i in range(n)]


def ols(rows: list[list[float]], y: list[float], lam: float = 0.0, penalize_first: bool = True) -> list[float] | None:
    k = len(rows[0])
    xtx = [[0.0] * k for _ in range(k)]
    xty = [0.0] * k
    for r, yv in zip(rows, y):
        for i in range(k):
            xty[i] += r[i] * yv
            for j in range(k):
                xtx[i][j] += r[i] * r[j]
    for i in range(k):
        if i > 0 or penalize_first:
            xtx[i][i] += lam
    return solve(xtx, xty)


def standardize(col: Sequence[float]) -> list[float]:
    m = sum(col) / len(col)
    sd = stdev(col) or 1.0
    return [(v - m) / sd for v in col]


def ridge_standardized(cols: dict[str, list[float]], y: list[float], lam: float = 2.0) -> dict | None:
    """Ridge regression on z-scored features -> comparable 'relative contribution' betas."""
    names = [k for k, v in cols.items() if (stdev(v) or 0) > 1e-9]
    if len(y) < len(names) + 5 or not names:
        return None
    zs = {k: standardize(cols[k]) for k in names}
    ys = standardize(y)
    rows = [[zs[k][i] for k in names] for i in range(len(y))]
    beta = ols(rows, ys, lam=lam)
    if beta is None:
        return None
    pred = [sum(b * v for b, v in zip(beta, r)) for r in rows]
    ss_res = sum((a - b) ** 2 for a, b in zip(ys, pred))
    ss_tot = sum(a * a for a in ys) or 1.0
    return {"coefficients": dict(zip(names, beta)), "r2": max(0.0, 1 - ss_res / ss_tot), "n": len(y)}


def block_bootstrap_ci(
    x: Sequence[float],
    y: Sequence[float],
    fn: Callable[[list[float], list[float]], float | None],
    block: int = 4,
    iters: int = 400,
    seed: int = 7,
    alpha: float = 0.10,
) -> tuple[float, float] | None:
    """Moving-block bootstrap CI: respects autocorrelation in weekly time series."""
    n = len(x)
    if n < 8:
        return None
    rng = random.Random(seed)
    block = max(1, min(block, n // 2))
    starts = n - block + 1
    vals: list[float] = []
    for _ in range(iters):
        idx: list[int] = []
        while len(idx) < n:
            s = rng.randrange(starts)
            idx.extend(range(s, s + block))
        idx = idx[:n]
        v = fn([x[i] for i in idx], [y[i] for i in idx])
        if v is not None:
            vals.append(v)
    if len(vals) < iters * 0.5:
        return None
    return quantile(vals, alpha / 2), quantile(vals, 1 - alpha / 2)


def bootstrap_mean_diff(a: Sequence[float], b: Sequence[float], iters: int = 400, seed: int = 11, alpha: float = 0.10):
    if len(a) < 3 or len(b) < 3:
        return None
    rng = random.Random(seed)
    diffs = []
    for _ in range(iters):
        sa = [a[rng.randrange(len(a))] for _ in a]
        sb = [b[rng.randrange(len(b))] for _ in b]
        diffs.append(sum(sa) / len(sa) - sum(sb) / len(sb))
    return quantile(diffs, alpha / 2), quantile(diffs, 1 - alpha / 2)


def cohens_d(a: Sequence[float], b: Sequence[float]) -> float | None:
    if len(a) < 2 or len(b) < 2:
        return None
    sa, sb = stdev(a) or 0, stdev(b) or 0
    pooled = math.sqrt(((len(a) - 1) * sa ** 2 + (len(b) - 1) * sb ** 2) / (len(a) + len(b) - 2))
    if pooled < 1e-12:
        return None
    return (sum(a) / len(a) - sum(b) / len(b)) / pooled


def terciles(x: Sequence[float], y: Sequence[float]) -> list[dict] | None:
    """Mean outcome within low / mid / high thirds of the feature."""
    if len(x) < 9:
        return None
    order = sorted(range(len(x)), key=lambda i: x[i])
    n = len(order)
    out = []
    for label, sl in (("Low", order[: n // 3]), ("Mid", order[n // 3: 2 * n // 3]), ("High", order[2 * n // 3:])):
        out.append({
            "bin": label,
            "x_lo": x[sl[0]], "x_hi": x[sl[-1]],
            "mean": sum(y[i] for i in sl) / len(sl),
            "n": len(sl),
        })
    return out
