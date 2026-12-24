"""Works out the dates of Indian festivals from the positions of the sun and the moon (Meeus, Astronomical
Algorithms) for New Delhi, and writes them to public/festivals.json. Run: python3 scripts/art/festivals.py"""
import math, json, sys
from datetime import date, datetime, timedelta
LAT, LON = 28.61, 77.21
sin=lambda d: math.sin(math.radians(d)); cos=lambda d: math.cos(math.radians(d))
def jd(d, hour_ist): return (d-date(2000,1,1)).days + 2451544.5 + (hour_ist-5.5)/24
def century(j): return (j+70/86400-2451545)/36525  # terrestrial time
def sun(j):
    T=century(j); L=280.46646+36000.76983*T+.0003032*T*T; M=357.52911+35999.05029*T-.0001537*T*T
    C=(1.914602-.004817*T)*sin(M)+(.019993-.000101*T)*sin(2*M)+.000289*sin(3*M)
    return (L+C-.00569-.00478*sin(125.04-1934.136*T))%360
MOON=[(0,0,1,0,6288774),(2,0,-1,0,1274027),(2,0,0,0,658314),(0,0,2,0,213618),(0,1,0,0,-185116),(0,0,0,2,-114332),(2,0,-2,0,58793),(2,-1,-1,0,57066),(2,0,1,0,53322),(2,-1,0,0,45758),(0,1,-1,0,-40923),(1,0,0,0,-34720),(0,1,1,0,-30383),(2,0,0,-2,15327),(0,0,1,2,-12528),(0,0,1,-2,10980),(4,0,-1,0,10675),(0,0,3,0,10034),(4,0,-2,0,8548),(2,1,-1,0,-7888),(2,1,0,0,-6766),(1,0,-1,0,-5163),(1,1,0,0,4987),(2,-1,1,0,4036),(2,0,2,0,3994),(4,0,0,0,3861),(2,0,-3,0,3665),(0,1,-2,0,-2689),(2,0,-1,2,-2602),(2,-1,-2,0,2390),(1,0,1,0,-2348),(2,-2,0,0,2236),(0,1,2,0,-2120),(0,2,0,0,-2069),(2,-2,-1,0,2048),(2,0,1,-2,-1773),(2,0,0,2,-1595),(4,-1,-1,0,1215),(0,0,2,2,-1110)]
def moon(j):
    T=century(j); L=218.3164477+481267.88123421*T-.0015786*T*T; D=297.8501921+445267.1114034*T-.0018819*T*T; M=357.5291092+35999.0502909*T; N=134.9633964+477198.8675055*T+.0087414*T*T; F=93.272095+483202.0175233*T-.0036539*T*T; E=1-.002516*T
    s=sum(k*(E**abs(m))*sin(d*D+m*M+n*N+f*F) for d,m,n,f,k in MOON)+3958*sin(119.75+131.849*T)+1962*sin(L-F)+318*sin(53.09+479264.29*T)
    return (L+s/1e6-.00478*sin(125.04-1934.136*T))%360
def ayan(j): return 23.85306+1.39722*(j-2451545)/36525  # Lahiri
def tithi(j): return int(((moon(j)-sun(j))%360)//12)+1     # 1..15 bright, 16..30 dark
def nak(j): return int(((moon(j)-ayan(j))%360)//(360/27))+1
def rise_set(d):
    j=jd(d,12); n=(d-date(d.year,1,1)).days+1; l=sun(j); dec=math.degrees(math.asin(sin(23.437)*sin(l)))
    ra=math.degrees(math.atan2(cos(23.437)*sin(l),cos(l)))%360; L=(280.46646+36000.76983*century(j))%360; eq=((L-.0057-ra+180)%360-180)*4
    H=math.degrees(math.acos((sin(-.833)-sin(LAT)*sin(dec))/(cos(LAT)*cos(dec)))); noon=12+(82.5-LON)/15-eq/60
    return noon-H/15, noon+H/15
def zero(f,a,b):
    for _ in range(50):
        m=(a+b)/2
        if (f(a)<0)!=(f(m)<0): b=m
        else: a=m
    return (a+b)/2
wrap=lambda x:(x+180)%360-180
def new_moons(y):
    out=[]; j=jd(date(y-1,11,15),0); end=jd(date(y+1,3,1),0); f=lambda t: wrap(moon(t)-sun(t))
    while j<end:
        if f(j)<0<=f(j+1) and f(j+1)-f(j)<90: out.append(zero(f,j,j+1))
        j+=1
    return out
def months(y):
    """Lunar months counted from new moon: (name 1=Chaitra..12=Phalguna, start, end), without leap months."""
    n=new_moons(y); out=[]
    for a,b in zip(n,n[1:]):
        ra,rb=[int(((sun(t)-ayan(t))%360)//30) for t in (a,b)]
        if ra!=rb: out.append(((ra+1)%12+1,a,b))
    return out
def days(a,b):
    d=datetime(2000,1,1)+timedelta(days=a-2451544.5+5.5/24); d=d.date()
    while jd(d,0)<b+1: yield d; d+=timedelta(days=1)
def find(y,month,t,when,last=False):
    """The day on which tithi `t` rules at the given moment. Dark half (t>15) belongs to the month's second half."""
    for name,a,b in months(y):
        if name!=month: continue
        hits=[]
        for d in days(a,b):
            r,s=rise_set(d); L=s-r; N=24-L
            h={'rise':r+.02,'morning':r+2.4,'noon':(r+s)/2,'after':r+L*.7,'dusk':s+N*.08,'midnight':s+N/2}[when]
            j=jd(d,h)
            if abs(j-a-(t-.5)*.984)<3 and tithi(j)==t: hits.append(d)
        if not hits: # skipped at that moment: the day during which it runs
            for d in days(a,b):
                if any(tithi(jd(d,h/2))==t and abs(jd(d,h/2)-a-(t-.5)*.984)<3 for h in range(10,48)): hits.append(d); break
        for d in (hits[-1:] if last else hits[:1]):
            if d.year==y: return d
def sankranti(y,deg,cut):
    """The day the sun enters a sign, or the next day if that happens after `cut` (hours, or 'set')."""
    j=jd(date(y,1 if deg==270 else 4,8),0); f=lambda t: wrap(sun(t)-ayan(t)-deg); t=zero(f,j,j+12)
    m=datetime(2000,1,1)+timedelta(days=t-2451544.5+5.5/24); return m.date()+timedelta(days=(m.hour+m.minute/60)>(rise_set(m.date())[1] if cut=='set' else cut))
def onam(y):
    """Star Shravana while the sun is in Leo."""
    for hour in (0,2.5,6):
        for k in range(45):
            d=date(y,8,14)+timedelta(days=k); j=jd(d,rise_set(d)[0]+hour)
            if 120<=(sun(j)-ayan(j))%360<150.9 and nak(j)==22: return d
D=timedelta(days=1)
def year(y):
    sk=sankranti(y,270,'set'); dv=find(y,7,30,'dusk')
    o={'newyear':date(y,1,1),'lohri':sk-D,'sankranti':sk,'republic':date(y,1,26),'vasant':find(y,11,5,'noon'),'shivratri':find(y,11,29,'midnight'),'holi':find(y,12,15,'dusk')+D,
     'ugadi':find(y,1,1,'rise'),'ramnavami':find(y,1,9,'noon'),'mahavir':find(y,1,13,'rise'),'baisakhi':date(y,4,14),'buddha':find(y,2,15,'rise'),'rathyatra':find(y,4,2,'rise'),
     'independence':date(y,8,15),'rakhi':find(y,5,15,'morning'),'janmashtami':find(y,5,23,'rise'),'ganesh':find(y,6,4,'noon'),'onam':onam(y),'navratri':find(y,7,1,'rise'),'durga':find(y,7,8,'rise'),
     'dussehra':find(y,7,10,'after'),'gandhi':date(y,10,2),'dhanteras':dv and find(y,7,28,'dusk'),'diwali':dv,'chhath':find(y,8,6,'rise'),'gurpurab':find(y,8,15,'rise'),'christmas':date(y,12,25)}
    return o
def save():
    days={}
    for y in range(2026,2037):
        for n,d in year(y).items():
            if d>=date(2026,12,24): days.setdefault(d.isoformat(),n)
    json.dump({'about':'Made by scripts/art/festivals.py. A picture has the name of its day unless listed under art.','art':{'republic':'tricolor','independence':'tricolor','ramnavami':'bow','dussehra':'bow'},'days':dict(sorted(days.items()))},open('public/festivals.json','w'),indent=0)
if __name__=='__main__':
    known={2025:dict(vasant='02-02',shivratri='02-26',holi='03-14',ugadi='03-30',ramnavami='04-06',mahavir='04-10',buddha='05-12',rathyatra='06-27',rakhi='08-09',janmashtami='08-16',ganesh='08-27',onam='09-05',navratri='09-22',dussehra='10-02',dhanteras='10-18',diwali='10-20',chhath='10-27',gurpurab='11-05',sankranti='01-14'),
     2026:dict(vasant='01-23',shivratri='02-15',holi='03-04',ugadi='03-19',ramnavami='03-26',mahavir='03-31',buddha='05-01',rathyatra='07-16',rakhi='08-28',janmashtami='09-04',ganesh='09-14',onam='08-26',navratri='10-11',durga='10-19',dussehra='10-20',dhanteras='11-06',diwali='11-08',chhath='11-15',gurpurab='11-24',sankranti='01-14'),
     2027:dict(sankranti='01-15',vasant='02-11',shivratri='03-06',holi='03-22',ugadi='04-07',ramnavami='04-15',rathyatra='07-05',rakhi='08-17',janmashtami='08-25',ganesh='09-04',onam='09-12',navratri='09-30',durga='10-07',dussehra='10-09',dhanteras='10-27',diwali='10-29',chhath='11-04'),
     2028:dict(sankranti='01-15',vasant='01-31',shivratri='02-23',holi='03-11',ugadi='03-27',ramnavami='04-03',mahavir='04-07',rathyatra='06-24',rakhi='08-05',janmashtami='08-13',ganesh='08-23',onam='09-01',navratri='09-19',dussehra='09-27',diwali='10-17',chhath='10-23'),
     2029:dict(sankranti='01-14',vasant='01-19',shivratri='02-11',holi='03-01',ugadi='04-14',ramnavami='04-22',mahavir='04-26',rathyatra='07-13',onam='08-22',rakhi='08-23',janmashtami='09-01',ganesh='09-11',navratri='10-08',dussehra='10-16',diwali='11-05',chhath='11-11'),
     2030:dict(sankranti='01-14',vasant='02-07',shivratri='03-02',holi='03-20',ugadi='04-03',ramnavami='04-12',mahavir='04-16',rathyatra='07-02',rakhi='08-13',janmashtami='08-21',ganesh='09-01',onam='09-09',navratri='09-28',dussehra='10-06',diwali='10-26',chhath='11-01')}
    same=diff=0
    for y,k in known.items():
        o=year(y)
        for n,v in k.items():
            got=o[n] and o[n].strftime('%m-%d')
            if got==v: same+=1
            else: diff+=1; print(y,n,'published',v,'computed',got)
    print('match',same,'differ',diff)
    save()
    for y in range(2027,2037):
        miss=[n for n,d in year(y).items() if d is None]
        if miss: print(y,'missing',miss)
