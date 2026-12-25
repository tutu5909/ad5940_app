#!/usr/bin/env python3
"""Reference results for the EIS analysis tests, computed with impedance.py.

    python3 -m venv venv && venv/bin/pip install impedance==1.7.1 pandas
    venv/bin/python tools/eis-reference.py

Writes tests/fixtures/eis/reference.json: synthetic spectra with known values
and Gaussian noise (seeded), the impedance.py fit (weight_by_modulus, 1 sigma
errors) and the impedance.py Lin-KK test (complex fit, c = 0.85) of each. The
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
        # x_scale: without it scipy stops early on values as small as a capacitance
        c.fit(f, z, weight_by_modulus=True, x_scale="jac", ftol=1e-14, xtol=1e-14, gtol=1e-14)
        M, mu, _, d_re, d_im = linKK(f, z, c=0.85, max_M=50, fit_type="complex")
        cases.append({
            "id": cid, "code": code, "true": true, "noise": noise,
            "f": f.tolist(), "re": z.real.tolist(), "im": z.imag.tolist(),
            "exact_re": z0.real.tolist(), "exact_im": z0.imag.tolist(),
            "fit": c.parameters_.tolist(), "se": c.conf_.tolist(),
            "kk": {"M": int(M), "mu": float(mu), "d_re": d_re.tolist(), "d_im": d_im.tolist()},
        })
        print(cid, code, c.parameters_, c.conf_, M, mu)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    rows = ",\n".join(json.dumps(c, ensure_ascii=False) for c in cases)
    OUT.write_text(f'{{"impedance.py": "{impedance.__version__}", "cases": [\n{rows}\n]}}\n')


if __name__ == "__main__":
    main()
