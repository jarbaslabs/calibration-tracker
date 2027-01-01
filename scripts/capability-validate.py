import sys, json, numpy as np
from scipy import stats, integrate, special
def d2(n): return integrate.quad(lambda x: 1-(1-stats.norm.cdf(x))**n-stats.norm.cdf(x)**n, -np.inf, np.inf, epsabs=1e-13, epsrel=1e-13)[0]
def c4(m): return np.sqrt(2/(m-1))*np.exp(special.gammaln(m/2)-special.gammaln((m-1)/2))
def idx(mean, sg, L, U):
    up = None if U is None else (U-mean)/(3*sg); lo = None if L is None else (mean-L)/(3*sg)
    p = None if (U is None or L is None) else (U-L)/(6*sg)
    k = min(x for x in (up,lo) if x is not None)
    tail = (0 if U is None else stats.norm.sf((U-mean)/sg)) + (0 if L is None else stats.norm.cdf((L-mean)/sg))
    return dict(p=p,k=k,up=up,lo=lo,ppm=tail*1e6,zbench=stats.norm.isf(tail))
def run(rows, L, U, T, method):
    x = np.concatenate([np.array(r,float) for r in rows]); n=len(x); m=x.mean(); s=x.std(ddof=1)
    if method=='mr': sw = np.mean(np.abs(np.diff(x)))/d2(2)
    elif method=='rbar': sw = np.mean([max(r)-min(r) for r in rows])/d2(len(rows[0]))
    else:
        d = sum(len(r)-1 for r in rows); sp = np.sqrt(sum(((np.array(r)-np.mean(r))**2).sum() for r in rows)/d); sw = sp/c4(d+1)
    w = idx(m, sw, L, U); o = idx(m, s, L, U)
    z = stats.norm.ppf(0.975); se = np.sqrt(1/(9*n)+w['k']**2/(2*(n-1)))
    cpm=None
    if T is not None:
        tau=np.sqrt(((x-T)**2).sum()/(n-1)); half=min(np.inf if U is None else U-T, np.inf if L is None else T-L); cpm=half/(3*tau)
    return dict(n=n,mean=m,s=s,sw=sw,w=w,o=o,cpm=cpm,ci=[w['k']-z*se,w['k']+z*se])
ex=[[float(v) for v in l.split()] for l in open(sys.argv[1]).read().strip().split('\n')]
ind=[10.2,9.8,10.1,10.4,9.9,10.0,10.3,9.7,10.1,10.2,10.0,9.9,10.5,10.1,9.8,10.0,10.2,10.3,9.9,10.1]
one=[0.42,0.38,0.51,0.47,0.40,0.36,0.55,0.44,0.39,0.48,0.41,0.50,0.37,0.45,0.43,0.52,0.46,0.40,0.38,0.49,0.44,0.41,0.47,0.53,0.39,0.42,0.45,0.48,0.36,0.50,0.43,0.46,0.41,0.44,0.40,0.49,0.47,0.38,0.52,0.45]
uneq=[[5.01,5.03,4.99],[5.02,5.00],[4.98,5.01,5.02,5.00],[5.04,5.02,5.03],[5.00]]
out=dict(d2=[d2(n) for n in range(2,26)], c4={m:c4(m) for m in (2,5,10,101)},
 ex_pooled=run(ex,9.95,10.05,10.0,'pooled'), ex_rbar=run(ex,9.95,10.05,10.0,'rbar'),
 ind=run([ind],9.0,11.0,None,'mr'), one=run([one],None,0.70,None,'mr'), uneq=run(uneq,4.95,5.06,5.0,'pooled'))
print(json.dumps(out, default=float))
