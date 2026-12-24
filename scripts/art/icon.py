# The icon, lit like a real object: a glossy black plus-shaped creature on warm glass.
import numpy as np, sys
from PIL import Image, ImageFilter
S=1024
def grid(n=S): 
    y,x=np.mgrid[0:n,0:n]; return (x+.5)/n*2-1,(y+.5)/n*2-1
def cap(x,y,ax,ay,bx,by,r):
    px,py=x-ax,y-ay; vx,vy=bx-ax,by-ay; t=np.clip((px*vx+py*vy)/(vx*vx+vy*vy),0,1); return np.hypot(px-vx*t,py-vy*t)-r
def smin(a,b,k): h=np.clip(k-np.abs(a-b),0,None)/k; return np.minimum(a,b)-h*h*k/4
def rot(x,y,d): a=np.radians(d); return x*np.cos(a)+y*np.sin(a),-x*np.sin(a)+y*np.cos(a)
def cover(d,px=2/S): return np.clip(.5-d/px,0,1)
def blur(a,s): 
    from numpy.fft import rfft2,irfft2,fftfreq,rfftfreq
    p=int(s*3)+1; b=np.pad(a,p,mode='edge'); fy=fftfreq(b.shape[0])[:,None]; fx=rfftfreq(b.shape[1])[None]; r=irfft2(rfft2(b)*np.exp(-2*(np.pi*s)**2*(fx**2+fy**2)),b.shape); return r[p:-p,p:-p]
def mix(a,b,t): return a+(b-a)*t[...,None]
hexc=lambda h: np.array([int(h[i:i+2],16)/255 for i in (1,3,5)])
def ground(x,y):
    d=np.hypot(x+.55,y+.95); c=mix(np.broadcast_to(hexc('#ffc24a'),x.shape+(3,)),hexc('#ff7a1a'),np.clip(d/1.25,0,1)**1.1)
    c=mix(c,hexc('#e8330f'),np.clip((np.hypot(x+.75,y+1.0)-.95)/1.65,0,1)**1.4)
    # a soft arc of light behind, as if through glass
    return np.clip(c+ .07*(cover((np.hypot(x-.2,y+1.75)-1.62),.02))[...,None],0,1)
def creature(x,y,k=1.0,cx=0,cy=.04):
    """returns colour, alpha, and the distance field"""
    u,v=rot((x-cx)/k,(y-cy)/k,-9)
    d=smin(cap(u,v,0,-.42,0,.42,.225),cap(u,v,-.42,0,.42,0,.225),.15)
    r=.235; t=np.clip(-d/r,0,1); hgt=r*np.sqrt(np.clip(1-(1-t)**2,0,1))*1.05
    hgt=blur(hgt,7); gy,gx=np.gradient(hgt,2/S/k); nz=1/np.sqrt(gx**2+gy**2+1); nx,ny=-gx*nz,-gy*nz
    base=np.broadcast_to(hexc('#121113'),x.shape+(3,)).copy()
    # sky light from above, warm bounce from the ground, a crisp window of light, a thin rim
    base+=(np.clip(-ny,0,1)**2.2*.30)[...,None]*np.array([1,.97,.95]); base+=(np.clip(ny,0,1)**2.0*.34)[...,None]*hexc('#ff6a1a')
    l=np.array([-.42,-.66,.62]); l/=np.linalg.norm(l); h=(l+np.array([0,0,1])); h/=np.linalg.norm(h)
    s=np.clip(nx*h[0]+ny*h[1]+nz*h[2],0,1); base+=(blur((s>.985).astype(float),5)*.0+s**60*.55)[...,None]
    base+=(np.exp(-((-d-.018)/.012)**2)*np.clip(-ny*.8-nx*.5+.15,0,1)*.55)[...,None]
    a=cover(d*k)
    # eyes: two upright capsules, one a touch higher
    for ex,ey,w in ((-.125,-.035,.062),(.135,-.035,.062)):
        e=cap(u,v,ex,ey-.075,ex,ey+.075,w); m=cover(e*k)
        base=mix(base,np.array([1,1,1.]),m); base=mix(base,hexc('#ffd9b8'),m*np.clip((v-ey-.03)/.12,0,1)*.55)
    return np.clip(base,0,1),a,d
x,y=grid()
def save(c,a,p,size):
    i=Image.fromarray((np.dstack([np.clip(c,0,1),a])*255+.5).astype('uint8'),'RGBA').resize((size,size),Image.LANCZOS); i.save(p)
def compose(k,radius):
    c=ground(x,y); f,a,d=creature(x,y,k)
    sh=blur(np.roll(a,(46,10),(0,1)),34)*.42+blur(np.roll(a,(14,3),(0,1)),9)*.22; c=mix(c,hexc('#7a1400'),sh); c=mix(c,f,a)
    if radius:
        n=5.0; q=(np.abs(x)**n+np.abs(y)**n)**(1/n)-.995; al=cover(q)
        lit=np.clip(-(x*.45+y*.9)+.25,0,1.3); c=np.clip(c+(np.exp(-((-q-.008)/.007)**2)*(.18+.75*lit))[...,None]+(np.exp(-np.clip(-q,0,1)/.05)*.10*lit)[...,None],0,1)
        c=mix(c,hexc('#8a1c00'),np.exp(-np.clip(-q,0,1)/.05)*np.clip(y*.9+x*.3-.2,0,1)*.45)
        return c,al
    return c,np.ones_like(x)
c,a=compose(1.06,1); save(c,a,'public/icons/icon-512.png',512); save(c,a,'public/icons/icon-192.png',192); None
c,a=compose(.88,0); save(c,a,'public/icons/maskable-512.png',512)
R='android/app/src/main/res/drawable-nodpi/'
save(ground(x*.8,y*.8),np.ones_like(x),R+'icon_back.png',432)
f,a,_=creature(x,y,.655); sh=blur(np.roll(a,(28,6),(0,1)),20)*.5*(1-a); aa=a+sh*(1-a); col=(f*a[...,None]+hexc('#7a1400')*(sh*(1-a))[...,None])/np.maximum(aa,1e-6)[...,None]; save(col,aa,R+'icon_front.png',432)
_,a,_=creature(x,y,.655); u,v=rot(x/.655,(y-.04)/.655,-9); 
for ex in(-.125,.135): a=a*(1-cover(cap(u,v,ex,-.11,ex,.04,.062)*.655))
save(np.ones(x.shape+(3,)),a,R+'icon_mono.png',432)
