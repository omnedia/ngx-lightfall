import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, Inject, Input, OnChanges, OnDestroy, PLATFORM_ID, SimpleChanges, ViewChild, } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import * as THREE from 'three';

const VERT = `
precision highp float;
attribute vec3 position;
void main(){
  gl_Position = vec4(position, 1.0);
}
`;

const FRAG = `
#ifdef GL_ES
  #extension GL_OES_standard_derivatives : enable
  #endif
  precision highp float;
  precision mediump int;
  
  uniform float iTime;
  uniform vec3 iResolution;
  uniform vec4 iMouse;
  uniform float uWispDensity;
  uniform float uTiltScale;
  uniform float uFlowTime;
  uniform float uFogTime;
  uniform float uBeamXFrac;
  uniform float uBeamYFrac;
  uniform float uFlowSpeed;
  uniform float uVLenFactor;
  uniform float uHLenFactor;
  uniform float uFogIntensity;
  uniform float uFogScale;
  uniform float uWSpeed;
  uniform float uWIntensity;
  uniform float uFlowStrength;
  uniform float uDecay;
  uniform float uFalloffStart;
  uniform float uFogFallSpeed;
  uniform vec3 uColor;
  uniform float uFade;
  
  // Core beam/flare shaping and dynamics
  #define PI 3.14159265359
  #define TWO_PI 6.28318530718
  #define EPS 1e-6
  #define EDGE_SOFT (DT_LOCAL*4.0)
  #define DT_LOCAL 0.0038
  #define TAP_RADIUS 6
  #define R_H 150.0
  #define R_V 150.0
  #define FLARE_HEIGHT 16.0
  #define FLARE_AMOUNT 8.0
  #define FLARE_EXP 2.0
  #define TOP_FADE_START 0.1
  #define TOP_FADE_EXP 1.0
  #define FLOW_PERIOD 0.5
  #define FLOW_SHARPNESS 1.5
  
  // Wisps (animated micro-streaks) that travel along the beam
  #define W_BASE_X 1.5
  #define W_LAYER_GAP 0.25
  #define W_LANES 10
  #define W_SIDE_DECAY 0.5
  #define W_HALF 0.01
  #define W_AA 0.15
  #define W_CELL 20.0
  #define W_SEG_MIN 0.01
  #define W_SEG_MAX 0.55
  #define W_CURVE_AMOUNT 15.0
  #define W_CURVE_RANGE (FLARE_HEIGHT - 3.0)
  #define W_BOTTOM_EXP 10.0
  
  // Volumetric fog controls
  #define FOG_ON 1
  #define FOG_CONTRAST 1.2
  #define FOG_SPEED_U 0.1
  #define FOG_SPEED_V -0.1
  #define FOG_OCTAVES 5
  #define FOG_BOTTOM_BIAS 0.8
  #define FOG_TILT_TO_MOUSE 0.05
  #define FOG_TILT_DEADZONE 0.01
  #define FOG_TILT_MAX_X 0.35
  #define FOG_TILT_SHAPE 1.5
  #define FOG_BEAM_MIN 0.0
  #define FOG_BEAM_MAX 0.75
  #define FOG_MASK_GAMMA 0.5
  #define FOG_EXPAND_SHAPE 12.2
  #define FOG_EDGE_MIX 0.5
  
  // Horizontal vignette for the fog volume
  #define HFOG_EDGE_START 0.20
  #define HFOG_EDGE_END 0.98
  #define HFOG_EDGE_GAMMA 1.4
  #define HFOG_Y_RADIUS 25.0
  #define HFOG_Y_SOFT 60.0
  
  // Beam extents and edge masking
  #define EDGE_X0 0.22
  #define EDGE_X1 0.995
  #define EDGE_X_GAMMA 1.25
  #define EDGE_LUMA_T0 0.0
  #define EDGE_LUMA_T1 2.0
  #define DITHER_STRENGTH 1.0

    float g(float x){return x<=0.00031308?12.92*x:1.055*pow(x,1.0/2.4)-0.055;}
    float bs(vec2 p,vec2 q,float powr){
        float d=distance(p,q),f=powr*uFalloffStart,r=(f*f)/(d*d+EPS);
        return powr*min(1.0,r);
    }
    float bsa(vec2 p,vec2 q,float powr,vec2 s){
        vec2 d=p-q; float dd=(d.x*d.x)/(s.x*s.x)+(d.y*d.y)/(s.y*s.y),f=powr*uFalloffStart,r=(f*f)/(dd+EPS);
        return powr*min(1.0,r);
    }
    float tri01(float x){float f=fract(x);return 1.0-abs(f*2.0-1.0);}
    float tauWf(float t,float tmin,float tmax){float a=smoothstep(tmin,tmin+EDGE_SOFT,t),b=1.0-smoothstep(tmax-EDGE_SOFT,tmax,t);return max(0.0,a*b);} 
    float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+34.123);return fract(p.x*p.y);}
    float vnoise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        float a=h21(i),b=h21(i+vec2(1,0)),c=h21(i+vec2(0,1)),d=h21(i+vec2(1,1));
        vec2 u=f*f*(3.0-2.0*f);
        return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);
    }
    float fbm2(vec2 p){
        float v=0.0,amp=0.6; mat2 m=mat2(0.86,0.5,-0.5,0.86);
        for(int i=0;i<FOG_OCTAVES;++i){v+=amp*vnoise(p); p=m*p*2.03+17.1; amp*=0.52;}
        return v;
    }
    float rGate(float x,float l){float a=smoothstep(0.0,W_AA,x),b=1.0-smoothstep(l,l+W_AA,x);return max(0.0,a*b);}
    float flareY(float y){float t=clamp(1.0-(clamp(y,0.0,FLARE_HEIGHT)/max(FLARE_HEIGHT,EPS)),0.0,1.0);return pow(t,FLARE_EXP);}

    float vWisps(vec2 uv,float topF){
    float y=uv.y,yf=(y+uFlowTime*uWSpeed)/W_CELL;
    float dRaw=clamp(uWispDensity,0.0,2.0),d=dRaw<=0.0?1.0:dRaw;
    float lanesF=floor(float(W_LANES)*min(d,1.0)+0.5); // WebGL1-safe
    int lanes=int(max(1.0,lanesF));
    float sp=min(d,1.0),ep=max(d-1.0,0.0);
    float fm=flareY(max(y,0.0)),rm=clamp(1.0-(y/max(W_CURVE_RANGE,EPS)),0.0,1.0),cm=fm*rm;
    const float G=0.05; float xS=1.0+(FLARE_AMOUNT*W_CURVE_AMOUNT*G)*cm;
    float sPix=clamp(y/R_V,0.0,1.0),bGain=pow(1.0-sPix,W_BOTTOM_EXP),sum=0.0;
    for(int s=0;s<2;++s){
        float sgn=s==0?-1.0:1.0;
        for(int i=0;i<W_LANES;++i){
            if(i>=lanes) break;
            float off=W_BASE_X+float(i)*W_LAYER_GAP,xc=sgn*(off*xS);
            float dx=abs(uv.x-xc),lat=1.0-smoothstep(W_HALF,W_HALF+W_AA,dx),amp=exp(-off*W_SIDE_DECAY);
            float seed=h21(vec2(off,sgn*17.0)),yf2=yf+seed*7.0,ci=floor(yf2),fy=fract(yf2);
            float seg=mix(W_SEG_MIN,W_SEG_MAX,h21(vec2(ci,off*2.3)));
            float spR=h21(vec2(ci,off+sgn*31.0)),seg1=rGate(fy,seg)*step(spR,sp);
            if(ep>0.0){float spR2=h21(vec2(ci*3.1+7.0,off*5.3+sgn*13.0)); float f2=fract(fy+0.5); seg1+=rGate(f2,seg*0.9)*step(spR2,ep);}
            sum+=amp*lat*seg1;
        }
    }
    float span=smoothstep(-3.0,0.0,y)*(1.0-smoothstep(R_V-6.0,R_V,y));
    return uWIntensity*sum*topF*bGain*span;
}

void mainImage(out vec4 fc,in vec2 frag){
    vec2 C = vec2(iResolution.x * 0.5, 0.0); float invW=1.0/max(C.x,1.0);
    float sc=512.0/iResolution.x*.4;
    vec2 uv=(frag-C)*sc,off=vec2(uBeamXFrac*iResolution.x*sc,uBeamYFrac*iResolution.y*sc);
    vec2 uvc = uv - off;
    float a=0.0,b=0.0;
    float basePhase=1.5*PI+uDecay*.5; float tauMin=basePhase-uDecay; float tauMax=basePhase;
    float cx=clamp(uvc.x/(R_H*uHLenFactor),-1.0,1.0),tH=clamp(TWO_PI-acos(cx),tauMin,tauMax);
    for(int k=-TAP_RADIUS;k<=TAP_RADIUS;++k){
        float tu=tH+float(k)*DT_LOCAL,wt=tauWf(tu,tauMin,tauMax); if(wt<=0.0) continue;
        float spd=max(abs(sin(tu)),0.02),u=clamp((basePhase-tu)/max(uDecay,EPS),0.0,1.0),env=pow(1.0-abs(u*2.0-1.0),0.8);
        vec2 p=vec2((R_H*uHLenFactor)*cos(tu),0.0);
        a+=wt*bs(uvc,p,env*spd);
    }
    float yPix=uvc.y,cy=clamp(-yPix/(R_V*uVLenFactor),-1.0,1.0),tV=clamp(TWO_PI-acos(cy),tauMin,tauMax);
    for(int k=-TAP_RADIUS;k<=TAP_RADIUS;++k){
        float tu=tV+float(k)*DT_LOCAL,wt=tauWf(tu,tauMin,tauMax); if(wt<=0.0) continue;
        float yb=(-R_V)*cos(tu),s=clamp(yb/R_V,0.0,1.0),spd=max(abs(sin(tu)),0.02);
        float env=pow(1.0-s,0.6)*spd;
        float cap=1.0-smoothstep(TOP_FADE_START,1.0,s); cap=pow(cap,TOP_FADE_EXP); env*=cap;
        float ph=s/max(FLOW_PERIOD,EPS)+uFlowTime*uFlowSpeed;
        float fl=pow(tri01(ph),FLOW_SHARPNESS);
        env*=mix(1.0-uFlowStrength,1.0,fl);
        float yp=(-R_V*uVLenFactor)*cos(tu),m=pow(smoothstep(FLARE_HEIGHT,0.0,yp),FLARE_EXP),wx=1.0+FLARE_AMOUNT*m;
        vec2 sig=vec2(wx,1.0),p=vec2(0.0,yp);
        float mask=step(0.0,yp);
        b+=wt*bsa(uvc,p,mask*env,sig);
    }
    float sPix=clamp(yPix/R_V,0.0,1.0),topA=pow(1.0-smoothstep(TOP_FADE_START,1.0,sPix),TOP_FADE_EXP);
    float L=a+b*topA;
    float w=vWisps(vec2(uvc.x,yPix),topA);
    float fog=0.0;

    #if FOG_ON
        vec2 fuv=uvc*uFogScale;
        float mAct=step(1.0,length(iMouse.xy)),nx=((iMouse.x-C.x)*invW)*mAct;
        float ax = abs(nx);
        float stMag = mix(ax, pow(ax, FOG_TILT_SHAPE), 0.35);
        float st = sign(nx) * stMag * uTiltScale;
        st = clamp(st, -FOG_TILT_MAX_X, FOG_TILT_MAX_X);
        vec2 dir=normalize(vec2(st,1.0));
        fuv+=uFogTime*uFogFallSpeed*dir;
        vec2 prp=vec2(-dir.y,dir.x);
        fuv+=prp*(0.08*sin(dot(uvc,prp)*0.08+uFogTime*0.9));
        float n=fbm2(fuv+vec2(fbm2(fuv+vec2(7.3,2.1)),fbm2(fuv+vec2(-3.7,5.9)))*0.6);
        n=pow(clamp(n,0.0,1.0),FOG_CONTRAST);
        float pixW = 1.0 / max(iResolution.y, 1.0);
        
        #ifdef GL_OES_standard_derivatives
            float wL = max(fwidth(L), pixW);
        #else
            float wL = pixW;
        #endif
        
        float m0=pow(smoothstep(FOG_BEAM_MIN - wL, FOG_BEAM_MAX + wL, L),FOG_MASK_GAMMA);
        float bm=1.0-pow(1.0-m0,FOG_EXPAND_SHAPE); bm=mix(bm*m0,bm,FOG_EDGE_MIX);
        float yP=1.0-smoothstep(HFOG_Y_RADIUS,HFOG_Y_RADIUS+HFOG_Y_SOFT,abs(yPix));
        float nxF=abs((frag.x-C.x)*invW),hE=1.0-smoothstep(HFOG_EDGE_START,HFOG_EDGE_END,nxF); hE=pow(clamp(hE,0.0,1.0),HFOG_EDGE_GAMMA);
        float hW=mix(1.0,hE,clamp(yP,0.0,1.0));
        float bBias=mix(1.0,1.0-sPix,FOG_BOTTOM_BIAS);
        float browserFogIntensity = uFogIntensity;
        browserFogIntensity *= 1.8;
        float radialFade = 1.0 - smoothstep(0.0, 0.7, length(uvc) / 120.0);
        float safariFog = n * browserFogIntensity * bBias * bm * hW * radialFade;
        fog = safariFog;
    #endif

    float LF=L+fog;
    float dith=(h21(frag)-0.5)*(DITHER_STRENGTH/255.0);
    float tone=g(LF+w);
    vec3 col=tone*uColor+dith;
    float alpha=clamp(g(L+w*0.6)+dith*0.6,0.0,1.0);
    float nxE=abs((frag.x-C.x)*invW),xF=pow(clamp(1.0-smoothstep(EDGE_X0,EDGE_X1,nxE),0.0,1.0),EDGE_X_GAMMA);
    float scene=LF+max(0.0,w)*0.5,hi=smoothstep(EDGE_LUMA_T0,EDGE_LUMA_T1,scene);
    float eM=mix(xF,1.0,hi);
    col*=eM; alpha*=eM;
    col*=uFade; alpha*=uFade;
    
    fc=vec4(col,alpha);
}

void main(){
  vec4 fc;
  mainImage(fc, gl_FragCoord.xy);
  gl_FragColor = fc;
}
`;

@Component({
  selector: 'om-lightfall',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './ngx-lightfall.component.html',
  styleUrl: './ngx-lightfall.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NgxLightfallComponent implements AfterViewInit, OnDestroy, OnChanges {
  @ViewChild('mountRef', {static: false})
  mountRef!: ElementRef<HTMLDivElement>;

  @Input() className?: string;
  @Input() style?: { [key: string]: any };

  @Input() wispDensity = 1;
  @Input() dpr?: number;
  @Input() mouseSmoothTime = 0.0;
  @Input() mouseTiltStrength = 0.01;
  @Input() horizontalBeamOffset = 0.1;
  @Input() verticalBeamOffset = 0.0;
  @Input() flowSpeed = 0.35;
  @Input() verticalSizing = 2.0;
  @Input() horizontalSizing = 0.5;
  @Input() fogIntensity = 0.45;
  @Input() fogScale = 0.3;
  @Input() wispSpeed = 15.0;
  @Input() wispIntensity = 5.0;
  @Input() flowStrength = 0.25;
  @Input() decay = 1.1;
  @Input() falloffStart = 1.2;
  @Input() fogFallSpeed = 0.6;
  @Input() color = '#c379ff';

  private readonly isBrowser: boolean;

  private renderer?: THREE.WebGLRenderer;
  private scene?: THREE.Scene;
  private camera?: THREE.OrthographicCamera;
  private geometry?: THREE.BufferGeometry;
  private material?: THREE.RawShaderMaterial;
  private canvas?: HTMLCanvasElement;

  private uniforms?: { [key: string]: { value: any } };
  private hasFaded = false;

  private baseDpr = 1;
  private currentDpr = 1;
  private lastSize = {width: 0, height: 0, dpr: 0};
  private rect: DOMRect | null = null;

  private fpsSamples: number[] = [];
  private lastFpsCheck = 0;
  private emaDt = 16.7;
  private paused = false;
  private inView = true;

  private ro?: ResizeObserver;
  private io?: IntersectionObserver;

  private clock = new THREE.Clock();
  private prevTime = 0;
  private rafId = 0;
  private resizeRaf = 0;

  private mouseTarget = new THREE.Vector2(0, 0);
  private mouseSmooth = new THREE.Vector2(0, 0);

  private lastDprChange = 0;
  private readonly dprFloor = 0.6;
  private readonly lowerThresh = 50;
  private readonly upperThresh = 58;
  private readonly dprChangeCooldown = 2000;

  constructor(@Inject(PLATFORM_ID) platformId: object) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    this.initThree();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.isBrowser) return;

    if ('dpr' in changes && !changes['dpr'].firstChange && this.renderer) {
      this.destroyThree();
      this.initThree();
      return;
    }

    this.updateUniformsFromInputs();
  }

  ngOnDestroy(): void {
    if (!this.isBrowser) return;
    this.destroyThree();
  }

  private handleVisibilityChange = () => {
    if (!this.isBrowser) return;
    this.paused = document.hidden;
  };

  private handlePointerMove = (ev: PointerEvent | MouseEvent) => {
    this.updateMouse(ev.clientX, ev.clientY);
  };

  private handlePointerLeave = () => {
    this.mouseTarget.set(0, 0);
  };

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.paused = true;
  };

  private handleContextRestored = () => {
    this.paused = false;
    this.scheduleResize();
  };

  private initThree(): void {
    const mount = this.mountRef?.nativeElement;
    if (!mount) return;

    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: true,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      failIfMajorPerformanceCaveat: false,
      logarithmicDepthBuffer: false,
    });
    this.renderer = renderer;

    const baseDpr = Math.min(this.dpr ?? (window.devicePixelRatio || 1), 2);
    this.baseDpr = baseDpr;
    this.currentDpr = baseDpr;

    renderer.setPixelRatio(this.currentDpr);
    renderer.shadowMap.enabled = false;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 1);

    const canvas = renderer.domElement as HTMLCanvasElement;
    this.canvas = canvas;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    mount.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = scene;
    this.camera = camera;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]),
        3
      )
    );
    this.geometry = geometry;

    const uniforms: { [key: string]: { value: any } } = {
      iTime: {value: 0},
      iResolution: {value: new THREE.Vector3(1, 1, 1)},
      iMouse: {value: new THREE.Vector4(0, 0, 0, 0)},
      uWispDensity: {value: this.wispDensity},
      uTiltScale: {value: this.mouseTiltStrength},
      uFlowTime: {value: 0},
      uFogTime: {value: 0},
      uBeamXFrac: {value: this.horizontalBeamOffset},
      uBeamYFrac: {value: this.verticalBeamOffset},
      uFlowSpeed: {value: this.flowSpeed},
      uVLenFactor: {value: this.verticalSizing},
      uHLenFactor: {value: this.horizontalSizing},
      uFogIntensity: {value: this.fogIntensity},
      uFogScale: {value: this.fogScale},
      uWSpeed: {value: this.wispSpeed},
      uWIntensity: {value: this.wispIntensity},
      uFlowStrength: {value: this.flowStrength},
      uDecay: {value: this.decay},
      uFalloffStart: {value: this.falloffStart},
      uFogFallSpeed: {value: this.fogFallSpeed},
      uColor: {value: new THREE.Vector3(1, 1, 1)},
      uFade: {value: this.hasFaded ? 1 : 0},
    };
    this.uniforms = uniforms;
    this.updateUniformsFromInputs();

    const material = new THREE.RawShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms,
      transparent: false,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.material = material;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);

    this.clock = new THREE.Clock();
    this.prevTime = 0;
    this.lastFpsCheck = performance.now();
    this.fpsSamples = [];
    this.emaDt = 16.7;
    this.paused = false;
    this.inView = true;
    this.lastSize = {width: 0, height: 0, dpr: 0};
    this.rect = null;
    this.mouseTarget.set(0, 0);
    this.mouseSmooth.set(0, 0);

    this.setSizeNow();

    this.ro = new ResizeObserver(() => this.scheduleResize());
    this.ro.observe(mount);

    this.io = new IntersectionObserver(
      entries => {
        const visible = entries[0]?.isIntersecting ?? true;
        this.inView = visible;

        this.paused = !visible;

        if (visible) {
          this.clock.start();
          this.prevTime = this.clock.getElapsedTime();
        } else {
          this.clock.stop();
        }
      },
      {root: null, threshold: 0}
    );
    this.io.observe(mount);

    document.addEventListener('visibilitychange', this.handleVisibilityChange, {
      passive: true,
    });

    canvas.addEventListener('pointermove', this.handlePointerMove as any, {
      passive: true,
    });
    canvas.addEventListener('pointerdown', this.handlePointerMove as any, {
      passive: true,
    });
    canvas.addEventListener('pointerenter', this.handlePointerMove as any, {
      passive: true,
    });
    canvas.addEventListener('pointerleave', this.handlePointerLeave as any, {
      passive: true,
    });

    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    canvas.addEventListener(
      'webglcontextrestored',
      this.handleContextRestored,
      false
    );

    this.animate();
  }

  private destroyThree(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.resizeRaf) {
      cancelAnimationFrame(this.resizeRaf);
      this.resizeRaf = 0;
    }

    this.ro?.disconnect();
    this.io?.disconnect();

    if (this.isBrowser) {
      document.removeEventListener(
        'visibilitychange',
        this.handleVisibilityChange
      );
    }

    if (this.canvas) {
      this.canvas.removeEventListener(
        'pointermove',
        this.handlePointerMove as any
      );
      this.canvas.removeEventListener(
        'pointerdown',
        this.handlePointerMove as any
      );
      this.canvas.removeEventListener(
        'pointerenter',
        this.handlePointerMove as any
      );
      this.canvas.removeEventListener(
        'pointerleave',
        this.handlePointerLeave as any
      );
      this.canvas.removeEventListener(
        'webglcontextlost',
        this.handleContextLost
      );
      this.canvas.removeEventListener(
        'webglcontextrestored',
        this.handleContextRestored
      );

      const mount = this.mountRef?.nativeElement;
      if (mount && mount.contains(this.canvas)) {
        mount.removeChild(this.canvas);
      }
    }

    this.geometry?.dispose();
    this.material?.dispose();
    this.renderer?.dispose();

    this.renderer = undefined;
    this.scene = undefined;
    this.camera = undefined;
    this.geometry = undefined;
    this.material = undefined;
    this.canvas = undefined;
    this.uniforms = undefined;
  }

  private hexToRGB(hex: string): { r: number; g: number; b: number } {
    let c = (hex || '').trim();
    if (c[0] === '#') c = c.slice(1);
    if (c.length === 3) {
      c = c
        .split('')
        .map(x => x + x)
        .join('');
    }
    const n = parseInt(c, 16);
    const val = Number.isNaN(n) ? 0xffffff : n;
    return {
      r: ((val >> 16) & 255) / 255,
      g: ((val >> 8) & 255) / 255,
      b: (val & 255) / 255,
    };
  }

  private updateUniformsFromInputs(): void {
    if (!this.uniforms) return;
    const u = this.uniforms;

    if (u['uWispDensity']) u['uWispDensity'].value = this.wispDensity;
    if (u['uTiltScale']) u['uTiltScale'].value = this.mouseTiltStrength;
    if (u['uBeamXFrac']) u['uBeamXFrac'].value = this.horizontalBeamOffset;
    if (u['uBeamYFrac']) u['uBeamYFrac'].value = this.verticalBeamOffset;
    if (u['uFlowSpeed']) u['uFlowSpeed'].value = this.flowSpeed;
    if (u['uVLenFactor']) u['uVLenFactor'].value = this.verticalSizing;
    if (u['uHLenFactor']) u['uHLenFactor'].value = this.horizontalSizing;
    if (u['uFogIntensity']) u['uFogIntensity'].value = this.fogIntensity;
    if (u['uFogScale']) u['uFogScale'].value = this.fogScale;
    if (u['uWSpeed']) u['uWSpeed'].value = this.wispSpeed;
    if (u['uWIntensity']) u['uWIntensity'].value = this.wispIntensity;
    if (u['uFlowStrength']) u['uFlowStrength'].value = this.flowStrength;
    if (u['uDecay']) u['uDecay'].value = this.decay;
    if (u['uFalloffStart']) u['uFalloffStart'].value = this.falloffStart;
    if (u['uFogFallSpeed']) u['uFogFallSpeed'].value = this.fogFallSpeed;

    if (u['uColor']) {
      const {r, g, b} = this.hexToRGB(this.color || '#FFFFFF');
      (u['uColor'].value as THREE.Vector3).set(r, g, b);
    }
  }

  private setSizeNow(): void {
    if (!this.renderer || !this.canvas || !this.uniforms || !this.mountRef) {
      return;
    }
    const mount = this.mountRef.nativeElement;
    const w = mount.clientWidth || 1;
    const h = mount.clientHeight || 1;
    const pr = this.currentDpr;

    const last = this.lastSize;
    const sizeChanged =
      Math.abs(w - last.width) > 0.5 || Math.abs(h - last.height) > 0.5;
    const dprChanged = Math.abs(pr - last.dpr) > 0.01;
    if (!sizeChanged && !dprChanged) {
      return;
    }

    this.lastSize = {width: w, height: h, dpr: pr};

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    (this.uniforms['iResolution'].value as THREE.Vector3).set(
      w * pr,
      h * pr,
      pr
    );
    this.rect = this.canvas.getBoundingClientRect();

    if (!this.paused && this.scene && this.camera) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private scheduleResize(): void {
    if (!this.isBrowser) return;
    if (this.resizeRaf) cancelAnimationFrame(this.resizeRaf);
    this.resizeRaf = requestAnimationFrame(() => this.setSizeNow());
  }

  private updateMouse(clientX: number, clientY: number): void {
    if (!this.rect) return;
    const ratio = this.currentDpr;
    const x = clientX - this.rect.left;
    const y = clientY - this.rect.top;
    const hb = this.rect.height * ratio;
    this.mouseTarget.set(x * ratio, hb - y * ratio);
  }

  private adjustDprIfNeeded(now: number): void {
    const elapsed = now - this.lastFpsCheck;
    if (elapsed < 750) return;

    const samples = this.fpsSamples;
    if (samples.length === 0) {
      this.lastFpsCheck = now;
      return;
    }

    const avgFps =
      samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);

    const clamp = (v: number, lo: number, hi: number) =>
      Math.max(lo, Math.min(hi, v));

    let next = this.currentDpr;
    const base = this.baseDpr;

    if (avgFps < this.lowerThresh) {
      next = clamp(this.currentDpr * 0.85, this.dprFloor, base);
    } else if (avgFps > this.upperThresh && this.currentDpr < base) {
      next = clamp(this.currentDpr * 1.1, this.dprFloor, base);
    }

    if (
      Math.abs(next - this.currentDpr) > 0.01 &&
      now - this.lastDprChange > this.dprChangeCooldown
    ) {
      this.currentDpr = next;
      this.lastDprChange = now;
      this.setSizeNow();
    }

    this.fpsSamples = [];
    this.lastFpsCheck = now;
  }

  private animate = () => {
    if (!this.isBrowser) return;
    this.rafId = requestAnimationFrame(this.animate);

    if (
      this.paused ||
      !this.inView ||
      !this.renderer ||
      !this.scene ||
      !this.camera ||
      !this.uniforms
    ) {
      return;
    }

    const t = this.clock.getElapsedTime();
    const dt = Math.max(0, t - this.prevTime);
    this.prevTime = t;

    const dtMs = dt * 1000;
    this.emaDt = this.emaDt * 0.9 + dtMs * 0.1;
    const instFps = 1000 / Math.max(1, this.emaDt);
    this.fpsSamples.push(instFps);

    this.uniforms['iTime'].value = t;

    const cdt = Math.min(0.033, Math.max(0.001, dt));
    this.uniforms['uFlowTime'].value += cdt;
    this.uniforms['uFogTime'].value += cdt;

    if (!this.hasFaded) {
      const fadeDur = 1.0;
      const currentFade = this.uniforms['uFade'].value as number;
      const nextFade = Math.min(1, currentFade + cdt / fadeDur);
      this.uniforms['uFade'].value = nextFade;
      if (nextFade >= 1) {
        this.hasFaded = true;
      }
    }

    const tau = Math.max(1e-3, this.mouseSmoothTime);
    const alpha = 1 - Math.exp(-cdt / tau);
    this.mouseSmooth.lerp(this.mouseTarget, alpha);
    (this.uniforms['iMouse'].value as THREE.Vector4).set(
      this.mouseSmooth.x,
      this.mouseSmooth.y,
      0,
      0
    );

    this.renderer.render(this.scene, this.camera);

    this.adjustDprIfNeeded(performance.now());
  };
}
