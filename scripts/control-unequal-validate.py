# Independent check of unequal subgroup sizes in control.js (Minitab Rbar/Sbar methods, MVLUE weights) with numpy + scipy.
# Run: uvx --with numpy --with scipy python scripts/control-unequal-validate.py > test/control-unequal-py.json
import json, numpy as np
from scipy import stats, integrate, special
F = stats.norm.cdf
def d2(n): return integrate.quad(lambda x: 1-(1-F(x))**n-F(x)**n, -np.inf, np.inf, epsabs=1e-13, epsrel=1e-13)[0]
def d3(n):
    g = lambda r, x: 1 - F(x+r)**n - (1-F(x))**n + (F(x+r)-F(x))**n
    e2 = 2*integrate.dblquad(g, -9, 9, 0, 18, epsabs=1e-12, epsrel=1e-12)[0]
    return float(np.sqrt(e2 - d2(n)**2))
def c4(m): return float(np.sqrt(2/(m-1))*np.exp(special.gammaln(m/2)-special.gammaln((m-1)/2)))
def we(x, cl, sig):
    z = (np.asarray(x)-cl)/np.asarray(sig); out = {1: [], 2: [], 3: [], 4: []}
    for i in range(len(z)):
        if abs(z[i]) > 3: out[1].append(i+1)
        for s in (1, -1):
            if i >= 2 and s*z[i] > 2 and sum(s*z[j] > 2 for j in range(i-2, i+1)) >= 2: out[2].append(i+1)
            if i >= 4 and s*z[i] > 1 and sum(s*z[j] > 1 for j in range(i-4, i+1)) >= 4: out[3].append(i+1)
            if i >= 7 and all(s*z[j] > 0 for j in range(i-7, i+1)): out[4].append(i+1)
    return {k: sorted(set(v)) for k, v in out.items()}
def chart(rows, kind):
    rows = [np.array(r, float) for r in rows]; n = np.array([len(r) for r in rows])
    cl = np.concatenate(rows).mean(); means = np.array([r.mean() for r in rows])
    if kind == 'r':
        disp = np.array([r.max()-r.min() for r in rows]); a = np.array([d2(m) for m in n]); b = np.array([d3(m) for m in n])
        w = a**2/b**2; sigma = (w*disp/a).sum()/w.sum()
        dcl, ducl, dlcl = a*sigma, (a+3*b)*sigma, np.maximum(0, (a-3*b)*sigma)
    else:
        disp = np.array([r.std(ddof=1) for r in rows]); c = np.array([c4(m) for m in n])
        w = c**2/(1-c**2); sigma = (w*disp/c).sum()/w.sum(); e = np.sqrt(1-c**2)
        dcl, ducl, dlcl = c*sigma, (c+3*e)*sigma, np.maximum(0, (c-3*e)*sigma)
    zone = sigma/np.sqrt(n)
    return dict(cl=cl, sigma=sigma, ucl=list(cl+3*zone), lcl=list(cl-3*zone), dcl=list(dcl), ducl=list(ducl), dlcl=list(dlcl),
                rules=we(means, cl, zone), drule1=[i+1 for i, v in enumerate(disp) if v > ducl[i] or (dlcl[i] > 0 and v < dlcl[i])])
# Case A: 12 subgroups of 5 with one part scrapped here and there (5,4,5 ...), shaft diameters in mm.
A = [[10.01,10.02,10.00,9.99,10.01],[10.00,10.03,10.01,10.02],[9.98,10.00,10.01,10.00,10.02],[10.02,10.01,9.99,10.00,10.01],
     [10.01,10.00,10.02],[10.00,9.99,10.01,10.02,10.00],[10.03,10.02,10.04,10.03,10.05],[10.00,10.01,9.98,10.00],
     [10.02,10.00,10.01,10.01,9.99],[9.99,10.01,10.00,10.02,10.01],[10.04,10.05,10.03,10.06],[10.01,10.00,10.02,9.99,10.00]]
# Case B: sizes 2 to 8 mixed, with a shift up from subgroup 9 (run rules).
B = [[5.1,4.9],[5.0,5.2,4.8],[4.9,5.1,5.0,5.2],[5.0,4.8,5.1,4.9,5.0,5.2],[5.1,5.0],[4.9,5.0,5.1,5.0,4.8,5.2,5.0,5.1],[5.0,5.1,4.9],
     [5.2,5.0,4.9,5.1],[5.3,5.4,5.2,5.3,5.5],[5.4,5.3],[5.3,5.5,5.4,5.2,5.4,5.3],[5.4,5.3,5.5],[5.5,5.3,5.4,5.4],[5.3,5.4,5.6,5.3,5.4]]
# Case C: subgroups of 12 and 9 (X-bar S territory) with one wide subgroup.
C = [[20.1,20.3,19.9,20.0,20.2,20.1,19.8,20.0,20.2,20.1,20.0,19.9],[20.0,20.2,20.1,19.9,20.0,20.1,20.3,20.0,19.8],
     [20.1,20.0,20.2,19.9,20.1,20.0,20.2,20.1,20.0,19.9,20.1,20.0],[19.2,20.9,20.4,19.5,21.0,19.6,20.8,19.3,20.5],
     [20.0,20.1,19.9,20.2,20.0,20.1,19.9,20.0,20.1,20.2,20.0,19.9],[20.1,20.0,20.2,20.1,19.9,20.0,20.1,20.2,20.0]]
out = {name: dict(rows=rows, r=chart(rows, 'r'), s=chart(rows, 's')) for name, rows in (('A', A), ('B', B), ('C', C))}
print(json.dumps(out, default=float, indent=1))
