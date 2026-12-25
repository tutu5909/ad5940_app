#!/usr/bin/env python3
"""Reference data for the peak analysis tests: curves with known peaks.

    venv/bin/python tools/peaks-reference.py      (needs numpy and scipy)

Writes tests/fixtures/peaks/reference.json:
- cv_reversible: reversible couple, planar diffusion. The semi-integral of the
  current is m = m_lim / (1 + exp(-F (E - E0) / RT)) for any waveform (Bard,
  Faulkner, Electrochemical Methods, 2nd ed., section 6.7), so the current is
  its semi-derivative (Gruenwald-Letnikov / G1 algorithm, Oldham), here on a
  0.05 mV grid. Plus a constant double-layer current, a leak and noise.
- cv_surface: a layer on the electrode (section 14.3): symmetric peaks, known charge.
- dpv, swv: peaks of a reversible couple in differential pulse voltammetry (Parry,
  Osteryoung, Anal. Chem. 37 (1965) 1634; Bard, Faulkner, section 7.3.4) on a
  sloping, curved background. Equal shapes for both: only the analysis is tested.
- calibration: scipy.stats.linregress.
The seeds are fixed.
"""
import json
import pathlib

import numpy as np
import scipy
from scipy.integrate import quad
from scipy.optimize import minimize_scalar
from scipy.signal import fftconvolve
from scipy.stats import linregress

OUT = pathlib.Path(__file__).resolve().parent.parent / "tests/fixtures/peaks/reference.json"
f = 96485.33212 / (8.314462618 * 298.15) / 1000  # F/RT in 1/mV


def triangle(points, step):
    out = [points[0]]
    for a, b in zip(points, points[1:]):
        n = round(abs(b - a) / step)
        out += [a + (b - a) * k / n for k in range(1, n + 1)]
    return np.array(out)


def rnd(a, d=5):
    return [round(float(v), d) for v in a]


def cv_reversible(rng, points, E0, noise):
    fine, step, rate = 0.05, 2.0, 50.0
    E = triangle(points, fine)
    m = 1 / (1 + np.exp(-f * (E - E0)))
    m = m - m[0]
    w = np.ones(len(E))
    w[1:] = np.cumprod((np.arange(1, len(E)) - 1.5) / np.arange(1, len(E)))
    i = fftconvolve(w, m)[: len(E)]
    k = round(step / fine)
    n1 = round(abs(points[1] - points[0]) / fine)
    n2 = n1 + round(abs(points[2] - points[1]) / fine)
    i *= 30000 / np.abs(i[:n1]).max()  # nA
    d = np.sign(points[1] - points[0])  # +1: oxidation first
    first, back = int(np.argmax(d * i[:n1])), n1 + int(np.argmin(d * i[n1:n2]))
    sweep = np.sign(np.gradient(E))
    total = i + 800 * sweep + 0.5 * E
    I = total[::k] + noise * rng.standard_normal(len(total[::k]))
    t = np.arange(len(E))[::k] * fine / rate
    return {"rate_mV_s": rate, "E": rnd(E[::k], 3), "I": rnd(I, 2), "t_s": rnd(t, 5),
            "E_first": E[first], "i_first": i[first], "E_back": E[back], "i_back_zero": i[back], "isp": i[n1]}


def cv_surface(rng):
    rate, step, E0, ip = 100.0, 1.0, 50.0, 5000.0
    E = triangle([-300, 400, -300], step)
    s = np.where(np.arange(len(E)) <= 700, 1, -1)
    x = np.exp(f * (E - E0 - 5 * s))
    I = s * (4 * ip * x / (1 + x) ** 2 + 600) + 0.3 * E + 10 * rng.standard_normal(len(E))
    q = 4 * ip / f / rate  # nA s = nC
    return {"rate_mV_s": rate, "E": rnd(E, 3), "I": rnd(I, 2), "t_s": rnd(np.arange(len(E)) * step / rate),
            "Epa": E0 + 5, "Epc": E0 - 5, "ip": ip, "charge_nC": q}


def pulse_shape(E, Ep, dE):
    P, s = np.exp(f * (E - Ep)), np.exp(f * dE / 2)
    return P / ((s + P) * (1 + P * s))


def pulse(rng, peaks, dE, noise, sign=1, step=5.0, slope=0.6, bend=0.0006):
    E = np.arange(-200, 600.01, step)
    if sign < 0:
        E = E[::-1]
    scale = [ip / float(pulse_shape(np.array(Ep), Ep, dE)) for Ep, ip in peaks]
    clean = sum(k * pulse_shape(E, Ep, dE) for k, (Ep, _) in zip(scale, peaks))
    background = 400 + slope * (E + 200) + bend * (E + 200) ** 2
    I = sign * (clean + background) + noise * rng.standard_normal(len(E))
    truth = [{"E": Ep, "height": sign * ip, "area": sign * quad(lambda e: k * float(pulse_shape(np.array(e), Ep, dE)), Ep - 600, Ep + 600, limit=200)[0]} for k, (Ep, ip) in zip(scale, peaks)]
    return {"E": rnd(E, 3), "I": rnd(I, 2), "peaks": truth}


def calibration(rng):
    x = np.array([0, 5, 10, 20, 50, 100.0])
    y = np.array([float(f"{v:.5g}") for v in 12 + 8.5 * x + 6 * rng.standard_normal(len(x))])
    r = linregress(x, y)
    s = np.sqrt(np.sum((y - r.intercept - r.slope * x) ** 2) / (len(x) - 2))
    return {"x": x.tolist(), "y": y.tolist(), "slope": r.slope, "intercept": r.intercept, "r2": r.rvalue**2,
            "slope_se": r.stderr, "intercept_se": r.intercept_stderr, "s": s, "lod": 3.3 * s / r.slope, "loq": 10 * s / r.slope}


def main():
    rng = np.random.default_rng(20261226)
    doc = {
        "scipy": scipy.__version__,
        "cv_reversible": cv_reversible(rng, [0, 600, -200, 0], 230, 60),
        "cv_reduction_first": cv_reversible(rng, [400, -200, 500, 400], 100, 60),
        "cv_surface": cv_surface(rng),
        "dpv": pulse(rng, [(50, 3000), (330, 1800)], 50, 12),
        "dpv_reduction": pulse(rng, [(120, 2500)], 50, 12, sign=-1),
        "swv": pulse(rng, [(200, 40)], 50, 0.5, slope=0.1, bend=0.0),
        # A weak peak on a strongly bent background: a straight baseline must give too little.
        "swv_bent": pulse(rng, [(200, 40)], 50, 1.5),
        "dpv_overlap": pulse(rng, [(100, 3000), (220, 2000)], 50, 10),
        "calibration": calibration(rng),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("{\n" + ",\n".join(f"{json.dumps(k)}: {json.dumps(v, default=float)}" for k, v in doc.items()) + "\n}\n")
    for k, v in doc.items():
        print(k, {a: b for a, b in v.items() if a not in ("E", "I", "t_s")} if isinstance(v, dict) else v)


if __name__ == "__main__":
    main()
