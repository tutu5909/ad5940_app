#!/usr/bin/env python3
"""Reference results for the EIS analysis tests, computed with impedance.py.

    python3 -m venv venv && venv/bin/pip install impedance==1.7.1 pandas matplotlib altair
    venv/bin/python tools/eis-reference.py

Writes tests/fixtures/eis/reference.json: synthetic spectra with known values
and Gaussian noise (seeded), the impedance.py fit (weight_by_modulus) with 1
sigma errors and the impedance.py Lin-KK test (complex fit, c = 0.85) of each. The
app does not use impedance.py; only the tests compare with these numbers.
"""
import json
import pathlib

import impedance
import numpy as np
from impedance.models.circuits import CustomCircuit
from impedance.validation import linKK

# impedance.py builds its model as text; numpy 2 would print numbers as "np.float64(1.0)" there.
np.set_printoptions(legacy="1.25")

OUT = pathlib.Path(__file__).resolve().parent.parent / "tests/fixtures/eis/reference.json"

# id in the app, circuit, true values, start values, f_max, f_min, points per decade, relative noise
CASES = [
    ("randles", "R0-p(R1,C1)", [100, 10e3, 100e-9], [150, 7e3, 200e-9], 1e5, 1, 10, 0.003),
    ("randlesCpe", "R0-p(R1,CPE1)", [120, 5e3, 20e-6, 0.85], [100, 4e3, 30e-6, 0.8], 1e5, 0.1, 10, 0.005),
    ("randlesW", "R0-p(R1-W1,C1)", [80, 1e3, 300, 2e-6], [100, 2e3, 200, 1e-6], 1e5, 0.1, 10, 0.005),
    ("twoRc", "R0-p(R1,C1)-p(R2,C2)", [50, 1e3, 100e-9, 4e3, 10e-6], [40, 2e3, 200e-9, 3e3, 5e-6], 1e5, 0.1, 10, 0.005),
    ("rrc", "R0-p(R1,C1)", [1e3, 1e5, 1e-9], [1.1e3, 0.95e5, 1.1e-9], 1e5, 10, 7, 0.01),
    ("custom", "R0-p(R1-W1,CPE1)-L1", [50, 1e3, 200, 10e-6, 0.88, 20e-6], [60, 800, 300, 20e-6, 0.8, 10e-6], 1e5, 0.1, 10, 0.003),
    ("custom", "R0-p(R1-Wo1,C1)", [30, 500, 800, 2.0, 5e-6], [40, 400, 1000, 1.0, 4e-6], 1e5, 0.05, 10, 0.003),
    ("custom", "R0-p(R1-Ws1,C1)", [30, 500, 800, 2.0, 5e-6], [40, 400, 1000, 1.0, 4e-6], 1e5, 0.05, 10, 0.003),
]


def std_errors(code, p, f, z):
    """1 sigma errors from the impedance.py model. scipy's own covariance is
    computed without scaling and drops directions when a circuit holds both
    1e5 ohm and 1e-9 F, so the derivatives here are per relative change."""
    def res(q):
        d = (z - CustomCircuit(code, initial_guess=list(q)).predict(f, use_initial=True)) / np.abs(z)
        return np.hstack([d.real, d.imag])
    p = np.asarray(p)
    h = 1e-5
    J = np.column_stack([(res(p * (1 + h * e)) - res(p * (1 - h * e))) / (2 * h) for e in np.eye(len(p))])
    s2 = np.sum(res(p) ** 2) / (2 * len(f) - len(p))
    return np.sqrt(np.diag(s2 * np.linalg.inv(J.T @ J))) * p


def main():
    rng = np.random.default_rng(20261225)
    cases = []
    for cid, code, true, guess, f_max, f_min, ppd, noise in CASES:
        n = round(np.log10(f_max / f_min) * ppd) + 1
        f = np.array([float(f"{v:.6g}") for v in np.logspace(np.log10(f_max), np.log10(f_min), n)])
        z0 = CustomCircuit(code, initial_guess=true).predict(f, use_initial=True)
        z = z0 + np.abs(z0) * noise * (rng.standard_normal(n) + 1j * rng.standard_normal(n))
        z = np.array([complex(float(f"{v.real:.7g}"), float(f"{v.imag:.7g}")) for v in z])
        c = CustomCircuit(code, initial_guess=guess)
        # scipy's default derivative step (1.5e-8, absolute) is as large as a capacitance: use a relative one
        c.fit(f, z, weight_by_modulus=True, x_scale="jac", diff_step=1e-6, ftol=1e-14, xtol=1e-14, gtol=1e-14)
        M, mu, _, d_re, d_im = linKK(f, z, c=0.85, max_M=50, fit_type="complex")
        cases.append({
            "id": cid, "code": code, "true": true, "noise": noise,
            "f": f.tolist(), "re": z.real.tolist(), "im": z.imag.tolist(),
            "exact_re": z0.real.tolist(), "exact_im": z0.imag.tolist(),
            "fit": c.parameters_.tolist(), "se": std_errors(code, c.parameters_, f, z).tolist(),
            "kk": {"M": int(M), "mu": float(mu), "d_re": d_re.tolist(), "d_im": d_im.tolist()},
        })
        print(cid, code, c.parameters_, M, mu)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    rows = ",\n".join(json.dumps(c, ensure_ascii=False) for c in cases)
    OUT.write_text(f'{{"impedance.py": "{impedance.__version__}", "cases": [\n{rows}\n]}}\n')


if __name__ == "__main__":
    main()
