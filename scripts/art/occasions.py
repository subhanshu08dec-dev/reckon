"""Draws the app icon for every time of day and festival. First run motifs.cjs, which turns the objects into pictures.
The character is always the same. Only the light behind it, its eyes and one object change."""
import numpy as np, os, sys
from PIL import Image
sys.argv=['x']; src=open('scripts/art/icon.py').read(); exec(src[:src.index("def compose(")])
M='.cache/motifs/'; RES='android/app/src/main/res/'
#        light, middle, deep, eyes
LOOK={'morning':('#fff0b8','#ffb38a','#f26d8d','open'),'night':('#7d8cff','#4338a8','#17104f','rest'),
 'newyear':('#8f74ff','#4f2fd6','#1f1468','happy'),'lohri':('#a277ea','#57349f','#261454','happy'),'sankranti':('#b5ebff','#56bcff','#1f7fe0','happy'),'tricolor':('#ffffff','#e8edf6','#bcc8de','happy'),
 'vasant':('#d3f5a6','#80cc52','#38923a','happy'),'shivratri':('#a9bbff','#4f66d8','#1b2978','open'),'holi':('#ffffff','#f1ecff','#cdc4f2','happy'),'ugadi':('#fff3b0','#ffd454','#f0a30a','happy'),
 'bow':('#ffc684','#fb7a3c','#cf3418','open'),'mahavir':('#ffbfd0','#ee6a92','#b02c60','rest'),'baisakhi':('#c4f2a6','#5dbd52','#1f7a37','happy'),'buddha':('#fff4d0','#f5d98c','#d6a243','rest'),
 'rathyatra':('#8de6d6','#20ae9d','#0a6a65','happy'),'rakhi':('#d3c5ff','#9278f2','#5236bf','happy'),'janmashtami':('#a9d3ff','#427de8','#1a389a','happy'),'ganesh':('#ffa58a','#ee4a40','#a01427','happy'),
 'onam':('#d0f7c6','#57bf69','#198546','happy'),'navratri':('#ce93ff','#7d39d8','#3b1182','happy'),'durga':('#ffe5b8','#ffba52','#e27c0a','open'),'gandhi':('#faf6ec','#e6dcc6','#b9a782','open'),
 'dhanteras':('#ffa896','#c9354e','#740e2b','happy'),'diwali':('#9a75ee','#4e269f','#1b0a50','happy'),'chhath':('#ffc296','#ff7364','#b93667','open'),'gurpurab':('#a8d7ff','#3f86e2','#143c90','happy'),'christmas':('#9be6b2','#219e5c','#0a5533','happy')}
def light(x,y,a,b,c):
    d=np.hypot(x+.55,y+.95); g=mix(np.broadcast_to(hexc(a),x.shape+(3,)),hexc(b),np.clip(d/1.25,0,1)**1.1)
    g=mix(g,hexc(c),np.clip((np.hypot(x+.75,y+1.0)-.95)/1.65,0,1)**1.4)
    return np.clip(g+.05*(cover((np.hypot(x-.2,y+1.75)-1.62),.02))[...,None],0,1)
def eyes(base,u,v,k,kind):
    white=np.array([1,1,1.])
    for ex in (-.13,.14):
        if kind=='happy':
            # an upturned arc
            q=np.abs(np.hypot(u-ex,v-.0)-.072)-.027; q=np.maximum(q,(v-.012)); tips=np.minimum(np.hypot(u-ex-.072,v-.012),np.hypot(u-ex+.072,v-.012))-.027; q=np.minimum(q,tips); m=cover(q*k)
        elif kind=='rest':
            # the same arc the other way round: a sleepy smile
            q=np.abs(np.hypot(u-ex,v+.03)-.066)-.025; q=np.maximum(q,-(v+.018)); tips=np.minimum(np.hypot(u-ex-.066,v+.018),np.hypot(u-ex+.066,v+.018))-.025; q=np.minimum(q,tips); m=cover(q*k)
        else: m=cover(cap(u,v,ex,-.11,ex,.04,.062)*k)
        base=mix(base,white,m)
    return base
SRC=src[src.index("def creature("):src.index("    # eyes: two upright")]
exec(SRC.replace("hexc('#ff6a1a')","GLOW").replace('def creature','def shape')+"    return base,a,d,u,v\n")
def body(x,y,k,cx,cy,glow,kind):
    global GLOW
    GLOW=glow; base,a,d,u,v=shape(x,y,k,cx,cy); return np.clip(eyes(base,u,v,k,kind),0,1),a
def picture(p,cx,cy,half,box=1.2):
    im=Image.open(p).convert('RGBA'); n=int(round(half*box*S)); im=im.resize((n,n),Image.LANCZOS)
    full=Image.new('RGBA',(S,S)); full.paste(im,(int(round((cx+1)/2*S-n/2)),int(round((cy+1)/2*S-n/2)))); f=np.asarray(full).astype(float)/255
    return f[...,:3],f[...,3]
def over(c,a,c2,a2):
    o=a2+a*(1-a2); return (c2*a2[...,None]+c*(a*(1-a2))[...,None])/np.maximum(o,1e-6)[...,None],o
def front(name,s=1.0):
    """s scales everything: 1 fits the safe area of an Android icon"""
    l,m,dp,kind=LOOK[name]; worn=name in ('christmas','gandhi'); k=(.6 if name=='christmas' else .655 if worn else .54)*s; cx,cy=((0,.09) if name=='christmas' else (0,.04) if worn else (-.105,.115)); cx*=s; cy*=s
    dark=hexc(dp)*.45
    c,a=body(x,y,k,cx,cy,hexc(m),kind)
    sh=np.clip(blur(np.roll(a,(int(28*s),6),(0,1)),20)*.5,0,1); C,A=over(np.broadcast_to(dark,x.shape+(3,)),sh,c,a)
    if worn: mc,ma=worn_layer(name,k,cx,cy)
    else: mc,ma=picture(M+name+'.png',.3*s,-.3*s,.245*s)
    ms=np.clip(blur(np.roll(ma,(int(14*s),3),(0,1)),11)*.34,0,1)*(1-ma); C,A=over(C,A,np.broadcast_to(dark,x.shape+(3,)),ms); return over(C,A,mc,ma)
def worn_layer(name,k,cx,cy):
    # one unit in the drawing is a hundredth of the character's own scale
    im=Image.open(M+f'worn-{name}.png').convert('RGBA'); n=int(round(k*S)); im=im.resize((n,n),Image.LANCZOS).rotate(9,Image.BICUBIC)
    full=Image.new('RGBA',(S,S)); full.paste(im,(int(round((cx+1)/2*S-n/2)),int(round((cy+1)/2*S-n/2)))); f=np.asarray(full).astype(float)/255; return f[...,:3],f[...,3]
def out(c,a,p,size,q=90):
    im=Image.fromarray((np.dstack([np.clip(c,0,1),a])*255+.5).astype('uint8'),'RGBA').resize((size,size),Image.LANCZOS)
    os.makedirs(os.path.dirname(p),exist_ok=True); (im.convert('RGB') if a.min()>.999 else im).save(p,quality=q,method=6,alpha_quality=95)
one=np.ones_like(x)
def tile(bg,C,A):
    n=5.0; q=(np.abs(x)**n+np.abs(y)**n)**(1/n)-.985; return mix(bg,C,A),cover(q)
names=list(LOOK)
only=os.environ.get('ONLY'); names=only.split(',') if only else names
for n in names:
    l,m,dp,_=LOOK[n]
    out(light(x*.8,y*.8,l,m,dp),one,RES+f'drawable-nodpi/icon_back_{n}.webp',216,92)
    C,A=front(n); out(C,A,RES+f'drawable-nodpi/icon_front_{n}.webp',432)
    open(RES+f'mipmap-anydpi-v26/icon_{n}.xml','w').write(f'<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@drawable/icon_back_{n}" /><foreground android:drawable="@drawable/icon_front_{n}" /><monochrome android:drawable="@drawable/icon_mono" /></adaptive-icon>\n')
    C,A=front(n,1.45); out(*tile(light(x,y,l,m,dp),C,A),f'public/marks/{n}.webp',144,88)
if not only:
    f,a,_=creature(x,y,1.0); out(*tile(mix(ground(x,y),hexc('#7a1400'),blur(np.roll(a,(40,8),(0,1)),28)*.4),f,a),'public/marks/afternoon.webp',144,88)
