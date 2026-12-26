import { h } from './dom.ts';
import { frames, reducedMotion } from './motion.ts';

/** Colours from the edge of the flame to its heart. */
export const FIRES = {
  study: ['#3a10b8', '#a62bff', '#ff5ce1', '#fff0fd'],
  practice: ['#8f1500', '#ff4a0f', '#ffb01f', '#fffbe0'],
  cold: ['#23232b', '#3b3b47', '#6b6b7a', '#b9b9c6'],
} as const;
export type FireName = keyof typeof FIRES;

const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
/**
 * A drawn flame, not a film of one: a few clear layers with sharp, moving tongues, to suit a character made of ink.
 * All of it is worked out by the graphics chip. `heat` says how tall and how bright it burns.
 */
const FRAGMENT = `precision highp float;
uniform vec2 size, head; uniform float radius, time, heat, burst; uniform vec3 c0, c1, c2, c3;
float hash(vec2 p){p=fract(p*vec2(127.31,311.73));p+=dot(p,p+34.23);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.56+noise(p*2.03+7.1)*.29+noise(p*4.1+3.7)*.15;}
// One lick: round at the root, thin at the tip, bending on its own.
float lick(vec2 p,float x0,float tall,float wide,float seed){
  float y=p.y+.6-x0*x0*.62, k=y/tall;
  if(k<0.||k>1.) return -1.;
  float bend=(noise(vec2(time*.55+seed,seed*3.1))-.5)*1.25*k*k + sin(time*2.3+seed*4.-k*3.4)*.15*k;
  float w=wide*2.2*pow(k,.46)*pow(1.-k,.92);
  return 1.-abs(p.x-x0*(1.-k*.42)-bend)/max(w,.001);
}
float join(float a,float b){float h=clamp(.5+.5*(a-b)/.34,0.,1.);return mix(b,a,h)+.34*h*(1.-h);}
void main(){
  vec2 p=(gl_FragCoord.xy-head)/radius;
  float tall=mix(1.3,4.05,heat)+burst*.9, live=.8+.2*noise(vec2(time*1.3,4.));
  float rise=time*(1.3+heat*.8);
  float warp=fbm(vec2(p.x*1.3+3.,p.y*.8-rise*.75))-.5;
  vec2 q=p+vec2(warp*.62,0.)*smoothstep(-.4,1.6,p.y);
  float f=lick(q,0.,tall*live,.98,1.);
  f=join(f,lick(q,-.5,tall*(.72+.22*noise(vec2(time*.9,11.))),.66,2.3));
  f=join(f,lick(q,.54,tall*(.66+.26*noise(vec2(time*1.05,23.))),.64,5.1));
  f=join(f,lick(q,-.92,tall*(.36+.24*noise(vec2(time*1.2,37.))),.44,7.7));
  f=join(f,lick(q,.96,tall*(.38+.22*noise(vec2(time*1.1,41.))),.42,9.2));
  float k=clamp((p.y+.4)/tall,0.,1.);
  f-=(fbm(vec2(p.x*2.1+warp,p.y*1.15-rise))-.36)*1.15*k;
  f-=(1.-smoothstep(0.,.06,heat))*3.;
  float edge=.03+k*.04;
  float a0=smoothstep(0.,edge,f), a1=smoothstep(.2,.2+edge*1.6,f), a2=smoothstep(.52,.52+edge*2.4,f), a3=smoothstep(.82,1.2,f)*(.35+heat*.65);
  vec3 col=mix(c0,c1,a1); col=mix(col,c2,a2); col=mix(col,c3,a3);
  float al=a0*mix(.78,1.,a1);
  // light in the air around it
  float d=length((p-vec2(0.,tall*.16))*vec2(1.,.8));
  float glow=(exp(-d*1.05)*.9+exp(-d*d*.32)*.3)*(.1+heat*.62+burst*.5)*(.93+.07*noise(vec2(time*5.,0.)));
  vec2 rim=gl_FragCoord.xy/size; glow*=smoothstep(0.,.3,rim.x)*smoothstep(0.,.3,1.-rim.x)*smoothstep(0.,.22,rim.y)*smoothstep(0.,.2,1.-rim.y);
  vec3 light=mix(c0,c1,.7)*glow;
  // embers
  float spark=0.;
  for(int i=0;i<13;i++){
    float s=float(i), sp=.13+hash(vec2(s,2.))*.15, life=fract(time*sp+hash(vec2(s,5.)));
    vec2 e=vec2((hash(vec2(s,9.))-.5)*2.3+sin(life*6.+s)*.28, -.3+life*(tall+1.5));
    float r=mix(.05,.014,life)*(.6+hash(vec2(s,3.))), z=length(p-e);
    spark+=(smoothstep(r,r*.45,z)+.22*exp(-z*z/(r*r*9.)))*sin(3.14159*life)*step(hash(vec2(s,7.)),.25+heat);
  }
  vec3 rgb=mix(light,col,al)+mix(c1,c2,.6)*spark*(1.-al)*smoothstep(0.,.12,heat);
  float alpha=clamp(al+glow*.9+spark*smoothstep(0.,.12,heat),0.,1.);
  gl_FragColor=vec4(min(rgb,vec3(1.)),alpha);
}`;
const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export class Fire {
  readonly el = h('canvas', { class: 'blaze', 'aria-hidden': 'true' });
  private want = 0; private heat = 0; private flash = 0; private now = FIRES.study.map(rgb); private to = this.now;
  private halt: (() => void) | null = null;
  private readonly draw: ((t: number) => void) | null;

  /** `x`, `y` (0 to 1, from the top left) is the middle of the head, `radius` its half width as a share of the canvas width. */
  constructor(private at: { x: number; y: number; radius: number }, name: FireName = 'study', heat = 0) {
    this.want = this.heat = heat; this.now = this.to = FIRES[name].map(rgb);
    this.draw = this.setUp();
    if (!this.draw) return;
    if (reducedMotion()) { new ResizeObserver(() => { this.fit(); this.draw!(3); }).observe(this.el); return; }
    // Thirty pictures a second are plenty for fire and spare the battery.
    let since = 0;
    this.halt = frames((dt, t) => {
      since += dt;
      if (since < 0.03) return;
      const step = Math.min(since, 0.1);
      since = 0;
      this.heat += (this.want - this.heat) * (1 - Math.exp(-step * 2.4)); this.flash *= Math.exp(-step * 2.6);
      this.now = this.now.map((c, i) => c.map((v, j) => v + (this.to[i][j] - v) * (1 - Math.exp(-step * 5))));
      this.fit(); this.draw!(t);
    });
  }
  /** 0 is out, 1 is as hot as it gets. */
  burn(heat: number, name?: FireName): void { this.want = heat; if (name) this.to = FIRES[name].map(rgb); if (reducedMotion()) { this.heat = heat; this.now = this.to; this.draw?.(3); } }
  /** One quick flare, for starting and for goals. */
  flare(): void { this.flash = 1; }
  stop(): void { this.halt?.(); this.halt = null; this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); }

  private gl: WebGLRenderingContext | null = null;
  private fit(): void {
    const k = Math.min(devicePixelRatio, 1.25), w = Math.round(this.el.clientWidth * k), hh = Math.round(this.el.clientHeight * k);
    if (w && (this.el.width !== w || this.el.height !== hh)) { this.el.width = w; this.el.height = hh; this.gl!.viewport(0, 0, w, hh); }
  }
  private setUp(): ((t: number) => void) | null {
    const gl = this.gl = this.el.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
    if (!gl) return null;
    const part = (type: number, text: string): WebGLShader => { const s = gl.createShader(type)!; gl.shaderSource(s, text); gl.compileShader(s); return s; };
    const p = gl.createProgram()!;
    gl.attachShader(p, part(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(p, part(gl.FRAGMENT_SHADER, FRAGMENT)); gl.linkProgram(p);
    // Building the program takes the phone a while. It does that by itself, and the fire comes in when it is done, instead of everything waiting for it.
    const aside = reducedMotion() ? null : gl.getExtension('KHR_parallel_shader_compile');
    let draw: ((t: number) => void) | null = null, dead = false;
    this.el.style.opacity = '0';
    return (t) => {
      if (dead || (!draw && aside && !gl.getProgramParameter(p, aside.COMPLETION_STATUS_KHR))) return;
      if (!draw) {
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { dead = true; return; }
        draw = this.begin(gl, p);
        this.el.style.transition = 'opacity .3s'; this.el.style.opacity = '';
      }
      draw(t);
    };
  }
  private begin(gl: WebGLRenderingContext, p: WebGLProgram): (t: number) => void {
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(p, 'a'), 2, gl.FLOAT, false, 0, 0);
    const u = Object.fromEntries(['size', 'head', 'radius', 'time', 'heat', 'burst', 'c0', 'c1', 'c2', 'c3'].map((n) => [n, gl.getUniformLocation(p, n)]));
    return (t) => {
      const { width: w, height: hh } = this.el;
      gl.uniform2f(u.size, w, hh); gl.uniform2f(u.head, w * this.at.x, hh * (1 - this.at.y)); gl.uniform1f(u.radius, w * this.at.radius);
      gl.uniform1f(u.time, t % 1000); gl.uniform1f(u.heat, this.heat); gl.uniform1f(u.burst, this.flash);
      this.now.forEach((c, i) => gl.uniform3f(u[`c${i}`], c[0], c[1], c[2]));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  }
}
