"""Mixes the sounds of the Relax page into public/sounds. Usage: python3 scripts/art/sounds.py <campfire file> <folder with recordings>
The recordings are CC0 or under the Pixabay Content License, collected by github.com/remvze/moodist. The campfire is the owner's own file."""
import numpy as np, subprocess, sys, os, glob
from scipy.signal import butter, sosfilt, fftconvolve
SR=44100; rng=np.random.default_rng(7); FIRE,LIB=sys.argv[1:3]
def load(p,start=0,dur=None):
    r=subprocess.run(['ffmpeg','-v','error','-ss',str(start),'-i',p]+(['-t',str(dur)] if dur else [])+['-vn','-ac','2','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout
    return np.frombuffer(r,np.float32).reshape(-1,2).astype(np.float64).copy()
def rec(name,*a): return load(glob.glob(f'{LIB}/**/{name}.mp3',recursive=True)[0],*a)
def f(x,kind,hz,order=2): return sosfilt(butter(order,hz,kind,fs=SR,output='sos'),x,axis=0)
def rms(x): return np.sqrt((x**2).mean())
def level(x,db): return x/rms(x)*10**(db/20)
def fade(x,a=.05,b=.05):
    x=x.copy(); n=int(a*SR); m=int(b*SR); x[:n]*=np.sin(np.linspace(0,np.pi/2,n))[:,None]**2; x[-m:]*=np.cos(np.linspace(0,np.pi/2,m))[:,None]**2; return x
def long(x,secs,cross=2.5):
    """repeats a recording with soft overlaps"""
    n=int(secs*SR); c=int(cross*SR); up=np.sin(np.linspace(0,np.pi/2,c))[:,None]; out=x.copy()
    while len(out)<n: out=np.vstack([out[:-c],out[-c:]*up[::-1]+x[:c]*up,x[c:]])
    return out[:n]
def room(x,secs=2.2,wet=.5,hz=3500):
    n=int(secs*SR); ir=rng.normal(size=(n,2))*np.exp(-np.linspace(0,7,n))[:,None]; ir=f(ir,'low',hz); ir/=np.sqrt((ir**2).sum(0)); pad=np.vstack([x,np.zeros((n,2))])
    return pad*(1-wet)+np.stack([fftconvolve(pad[:,c],ir[:,c])[:len(pad)] for c in (0,1)],1)*wet
def put(base,x,at,gain=1):
    i=int(at*SR); n=min(len(x),len(base)-i); base[i:i+n]+=x[:n]*gain
def pan(x,p): return x*np.array([np.cos((p+1)*np.pi/4),np.sin((p+1)*np.pi/4)])*1.4
def save(name,x,lufs):
    x=f(x,'high',35); x=f(x,'low',9000,1)
    wav=f'/tmp/{name}.wav'; subprocess.run(['ffmpeg','-v','error','-y','-f','f64le','-ar',str(SR),'-ac','2','-i','-','-c:a','pcm_f32le',wav],input=x.tobytes())
    t=subprocess.run(['ffmpeg','-hide_banner','-i',wav,'-af','loudnorm=print_format=summary','-f','null','-'],capture_output=True,text=True).stderr; now=float(t.split('Input Integrated:')[1].split()[0])
    subprocess.run(['ffmpeg','-v','error','-y','-i',wav,'-af',f'volume={lufs-now}dB,alimiter=limit=0.55:attack=3:release=120:level=false','-c:a','libmp3lame','-b:a','96k','-joint_stereo','1',f'public/sounds/{name}.mp3'])
    print(name,round(len(x)/SR,1),'s',os.path.getsize(f'public/sounds/{name}.mp3')//1024,'KB')
T=62
# Campfire: the owner's recording. Less rumble, a second quieter copy off to the side, far crickets.
a=load(FIRE,.4); a=f(a,'high',90); a=a-.62*f(a,'low',420,1); fire=long(a,T); fire+=np.roll(fire,int(9.7*SR),0)[:,::-1]*np.array([.5,.25]); fire=level(fire,-28)+level(f(long(rec('crickets',4,50),T),'low',5200),-52)+level(f(long(rec('wind',4,50),T),'low',500),-44)
save('fire',fire,-24)
# Sea: slow waves, now and then a gull far away.
sea=level(f(long(rec('waves',2,70),T),'low',6500),-27); g=rec('seagulls'); g=f(f(g,'high',700),'low',4200)
for s,at,p,v in ((26,9,-.6,.8),(33,25,.5,.6),(29,43,-.2,.55)): put(sea,room(fade(pan(level(g[int(s*SR):int((s+4.5)*SR)],-33),p),.8,1.4),2.8,.62),at,v)
save('sea',sea,-24)
# Rain: even light rain, drops on a window, thunder so far away it is only felt.
rain=level(f(long(rec('light-rain',5,64),T),'low',6500),-28)+level(f(long(rec('rain-on-window'),T),'low',3200),-34); th=f(rec('thunder',17,15),'low',260); put(rain,fade(room(level(th,-33),3,.6,500),4,4),21,.5)
save('rain',rain,-25)
# Nature: a stream, wind in the leaves, birds behind them.
nature=level(f(long(rec('river',5,64),T),'low',5200),-31)+level(f(long(rec('wind-in-trees'),T),'low',3500),-36); b=room(f(f(long(rec('birds',20,60),T),'high',900),'low',6500),1.6,.45)[:len(nature)]; nature+=level(b,-34)
save('nature',nature,-25)
# Night: soft crickets, an owl in the distance, hardly any wind.
night=level(f(long(rec('crickets',6,64),T),'low',4600,3),-33)+level(f(long(rec('wind',10,60),T),'low',700),-37); o=f(rec('owl'),'low',1800)
for s,at,p,v in ((3,12,.5,1),(8.5,37,-.5,.8)): put(night,room(fade(pan(level(o[int(s*SR):int((s+3)*SR)],-36),p),.1,.6),3,.6),at,v)
save('night',night,-27)
# Calm: slow warm chords, a singing bowl and soft air, made here.
t=np.arange(int(T*SR))/SR; calm=np.zeros((len(t),2)); hz=lambda n:440*2**((n-69)/12)
for i,ch in enumerate(((45,52,57,61,64),(42,49,54,57,64),(38,45,50,57,61),(40,47,52,56,64))):
    c=T/4; mid=(i+.5)*c; d=np.abs((t-mid+T/2)%T-T/2); env=np.clip(1-d/(c*.95),0,1); env=np.sin(env*np.pi/2)**2
    for k,n in enumerate(ch):
        for side in (0,1):
            det=1+(side*2-1)*.0011*(k%3+1); ph=rng.random()*6.28; w=np.sin(2*np.pi*hz(n)*det*t+ph)+.28*np.sin(4*np.pi*hz(n)*det*t+ph*2)+.07*np.sin(6*np.pi*hz(n)*t)
            calm[:,side]+=w*env*(1+.18*np.sin(2*np.pi*(.07+.013*k)*t+k))*(.9 if k else 1.1)*(1-.11*k)
calm=f(level(calm,-27),'low',1500,1); bowl=f(rec('singing-bowl',0,20),'low',2500)
for at,v in ((2,.9),(32,.7)): put(calm,fade(level(bowl,-36),.4,6),at,v)
air=np.cumsum(rng.normal(size=(len(t),2)),0); air=f(f(air,'high',60),'low',420); calm+=level(air,-40)
save('calm',calm,-25)
