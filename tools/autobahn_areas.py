"""Which part of Germany each Autobahn covers, so the game only asks for reports nearby.
   python3 -I tools/autobahn_areas.py public/data/autobahn.json"""
import json,sys,urllib.request
from concurrent.futures import ThreadPoolExecutor as T
def g(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'transit-game-databuild/0.2'}),timeout=25) as r: return json.load(r)
    except Exception as e: return {}
B='https://verkehr.autobahn.de/o/autobahn/'
R=[r.strip() for r in g(B)['roads'] if '/' not in r]
def one(r):
    la=[];lo=[]
    for s in ('roadworks','webcam','parking_lorry','electric_charging_station'):
        for x in g(f'{B}{r}/services/{s}').get(s,[]):
            c=x.get('coordinate') or {}
            try: a,o=float(c['lat']),float(c['long'])
            except Exception: continue
            if 47<a<55.2 and 5.5<o<15.3: la.append(a);lo.append(o)
    return r,[round(min(lo),2),round(min(la),2),round(max(lo),2),round(max(la),2)] if la else None
with T(8) as p: d={r:b for r,b in p.map(one,R) if b}
print(len(R),len(d)); json.dump(d,open(sys.argv[1],'w'),separators=(',',':'))
