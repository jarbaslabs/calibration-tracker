# Independent check of the control chart calculator (control.js) with numpy + scipy.
# Run: uvx --with numpy --with scipy python scripts/control-validate.py /tmp/example.txt > test/control-py.json
import sys, json, numpy as np
from scipy import stats, integrate, special
F = stats.norm.cdf
def d2(n): return integrate.quad(lambda x: 1-(1-F(x))**n-F(x)**n, -np.inf, np.inf, epsabs=1e-13, epsrel=1e-13)[0]
def d3(n):
    # E[R^2] = 2 * int int_{r>0} [1 - F(x+r)^n - (1-F(x))^n + (F(x+r)-F(x))^n] dr dx  (range of n standard normals)
    g = lambda r, x: 1 - F(x+r)**n - (1-F(x))**n + (F(x+r)-F(x))**n
    e2 = 2*integrate.dblquad(g, -9, 9, 0, 18, epsabs=1e-12, epsrel=1e-12)[0]
    return float(np.sqrt(e2 - d2(n)**2))
def c4(m): return float(np.sqrt(2/(m-1))*np.exp(special.gammaln(m/2)-special.gammaln((m-1)/2)))
def consts(n):
    a, b, c = d2(n), d3(n), c4(n)
    return dict(d2=a, d3=b, c4=c, A2=3/(a*np.sqrt(n)), D3=max(0.0, 1-3*b/a), D4=1+3*b/a,
                A3=3/(c*np.sqrt(n)), B3=max(0.0, 1-3*np.sqrt(1-c*c)/c), B4=1+3*np.sqrt(1-c*c)/c)
def we(x, cl, sig):
    # Western Electric rules 1-4 on one chart; returns {rule: [1-based indices flagged]} (point completing the pattern).
    z = (np.asarray(x)-cl)/sig; out = {1: [], 2: [], 3: [], 4: []}
    for i in range(len(z)):
        if abs(z[i]) > 3: out[1].append(i+1)
        for s in (1, -1):
            if i >= 2 and s*z[i] > 2 and sum(s*z[j] > 2 for j in range(i-2, i+1)) >= 2: out[2].append(i+1)
            if i >= 4 and s*z[i] > 1 and sum(s*z[j] > 1 for j in range(i-4, i+1)) >= 4: out[3].append(i+1)
            if i >= 7 and all(s*z[j] > 0 for j in range(i-7, i+1)): out[4].append(i+1)
    return {k: sorted(set(v)) for k, v in out.items()}
def xbar(rows, kind):
    rows = [np.array(r, float) for r in rows]; n = len(rows[0]); k = consts(n)
    means = np.array([r.mean() for r in rows]); xbb = means.mean()
    if kind == 'r':
        disp = np.array([r.max()-r.min() for r in rows]); cb = disp.mean(); sigma = cb/k['d2']
        ucl, lcl = xbb + k['A2']*cb, xbb - k['A2']*cb; ducl, dlcl = k['D4']*cb, k['D3']*cb
    else:
        disp = np.array([r.std(ddof=1) for r in rows]); cb = disp.mean(); sigma = cb/k['c4']
        ucl, lcl = xbb + k['A3']*cb, xbb - k['A3']*cb; ducl, dlcl = k['B4']*cb, k['B3']*cb
    rule1d = [i+1 for i, v in enumerate(disp) if v > ducl or v < dlcl]
    return dict(cl=xbb, ucl=ucl, lcl=lcl, dcl=cb, ducl=ducl, dlcl=dlcl, sigma=sigma,
                rules=we(means, xbb, (ucl-xbb)/3), drule1=rule1d)
def imr(x):
    x = np.array(x, float); mr = np.abs(np.diff(x)); mrb = mr.mean(); sigma = mrb/d2(2); m = x.mean()
    k = consts(2)
    return dict(cl=m, ucl=m+3*sigma, lcl=m-3*sigma, dcl=mrb, ducl=k['D4']*mrb, dlcl=0.0, sigma=sigma,
                rules=we(x, m, sigma), drule1=[i+2 for i, v in enumerate(mr) if v > k['D4']*mrb])
ex = [[float(v) for v in l.split()] for l in open(sys.argv[1]).read().strip().split('\n')]
ind = [10.2,9.8,10.1,10.4,9.9,10.0,10.3,9.7,10.1,10.2,10.0,9.9,10.5,10.1,9.8,10.0,10.2,10.3,9.9,10.1,11.4,10.6,10.7,10.5,10.8,10.6,10.9,10.7,10.6,10.8]
small = [[1.2,1.5],[1.1,1.4],[1.6,1.3],[1.2,1.2],[1.9,1.7],[1.3,1.1],[1.4,1.5],[1.0,1.3]]
out = dict(consts={n: consts(n) for n in range(2, 26)},
           ex_r=xbar(ex, 'r'), ex_s=xbar(ex, 's'), ex_imr=imr([v for r in ex for v in r]), ind=imr(ind),
           small_r=xbar(small, 'r'), small_s=xbar(small, 's'))
print(json.dumps(out, default=float, indent=1))
