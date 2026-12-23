import * as THREE from 'three';
import { fsq, blit } from '../render/gpu.js';
import { HEAD, LIB } from '../render/glsl.js';

/** The sands of time: GPGPU particles. Gravity, orbit, curl noise, pointer and shockwaves are all integrated in position/velocity textures */
export function buildSand(shared, size) {
  const mk = () =>
    new THREE.WebGLRenderTarget(size, size, {
      count: 2,
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    });
  let a = mk(),
    b = mk();
  const u = {
    tPos: { value: null },
    tVel: { value: null },
    uDt: { value: 0 },
    uT: { value: 0 },
    uFlow: shared.uFlow,
    uBirth: shared.uBirth,
    uBurst: { value: 0 },
    uSuck: { value: 0 },
    uInit: { value: 1 },
    uBH: shared.uBH,
    uDisk: shared.uDisk,
    uRayO: { value: new THREE.Vector3() },
    uRayD: { value: new THREE.Vector3(0, 0, -1) },
    uMouse: { value: 0 },
    uShock: { value: new THREE.Vector4(0, 0, 0, -1) },
    uShockA: { value: 0 },
    uAttract: { value: new THREE.Vector4() },
    uRestored: shared.uRestored,
  };
  const sim = fsq(
    HEAD +
      LIB +
      /* glsl */ `
  in vec2 vUv; layout(location=0) out vec4 oP; layout(location=1) out vec4 oV;
  uniform sampler2D tPos,tVel; uniform float uDt,uT,uFlow,uBirth,uBurst,uSuck,uInit,uMouse,uShockA,uRestored; uniform vec3 uBH,uRayO,uRayD; uniform mat3 uDisk; uniform vec4 uShock,uAttract;
  // Integer hash: none of the stripes a float hash leaves
  vec3 pcg(uvec3 v){ v=v*1664525u+1013904223u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; v^=v>>16u; v.x+=v.y*v.z; v.y+=v.z*v.x; v.z+=v.x*v.y; return vec3(v>>8u)/16777216.; }
  vec3 flowN(vec3 p){ // cheap divergence-free turbulence
    vec3 s=vec3(0.); float a=1.; 
    for(int i=0;i<3;i++){
      s+=a*vec3(sin(p.z*1.1+p.y*.7+uT*.13)+cos(p.y*1.7-uT*.11), sin(p.x*1.3+p.z*.8-uT*.12)+cos(p.z*1.5+uT*.10), sin(p.y*1.2+p.x*.9+uT*.09)+cos(p.x*1.6-uT*.14));
      p=p.yzx*2.03+vec3(1.7,3.1,5.3); a*=.52; }
    return s*.5; }
  void spawn(vec3 h,vec3 h2,float kind,out vec3 p,out vec3 v){
    float ang=h.x*TAU;
    if(kind<.50){ float r=mix(20.6,27.2,h.y); p=uBH+vec3(cos(ang)*r,sin(ang)*r,(h.z-.5)*2.6); v=vec3(0.); if(p.y<.2){ p.y=.2+h.z*2.; } }
    else if(kind<.80){ float r=mix(9.,78.,sqrt(h.y)); p=vec3(cos(ang)*r,.05+h.z*.4,sin(ang)*r); v=vec3(0.,1.,0.); }
    else { float r=mix(6.,85.,sqrt(h.y)); p=vec3(cos(ang)*r,h.z*46.,sin(ang)*r); v=vec3(0.); }
    if(uBirth>.5&&kind<.80){ float r=1.5+pow(h.y,.62)*25.; vec3 l=vec3(cos(ang)*r,(h.z-.5)*(.5+2.6*exp(-r*.2)),sin(ang)*r); p=uBH+l*uDisk; v=vec3(0.); }
    if(uFlow<-.2&&kind<.80){ float r=3.6+h.y*3.; vec3 l=vec3(cos(ang)*r,(h.z-.5)*.4,sin(ang)*r); p=uBH+l*uDisk; v=vec3(0.); }
  }
  void main(){
    vec4 P=texture(tPos,vUv), V=texture(tVel,vUv);
    uvec3 id=uvec3(uvec2(gl_FragCoord.xy),uint(uT*60.));
    vec3 h=pcg(id), h2=pcg(id+uvec3(7919u,104729u,31u));
    if(uInit>.5){ float seed=pcg(id+uvec3(3u,5u,77u)).x; vec3 p,v; spawn(h,h2,seed,p,v); 
      // Spread them in advance so the very first frame already has a full vortex
      if(seed<.8){ float k=pow(h2.x,1.4); vec3 q=p-uBH; vec3 l=uDisk*q; float ang=h.x*TAU+k*7.; float r=mix(length(q),5.,k); p=mix(p,uBH+vec3(cos(ang)*r,l.y*(1.-k)*(1.-k),sin(ang)*r)*uDisk,smoothstep(0.,.6,k)); }
      oP=vec4(p,h2.y); oV=vec4(v,seed); return; }
    vec3 p=P.xyz, v=V.xyz; float life=P.w, kind=V.w; float dt=uDt;
    vec3 n=vec3(0,1,0)*uDisk; vec3 q=p-uBH; float r=length(q); vec3 qn=q/max(r,.01); float hgt=dot(q,n);
    vec3 orb=normalize(cross(qn,n)+1e-5);
    vec3 cn=flowN(p*.085);
    vec3 f=vec3(0.); float rate=2.0;
    if(kind<.80){
      float near=smoothstep(27.,9.,r);
      vec3 inf=-qn*(.7+12./(r+1.5)+uSuck*26.);
      vec3 swirl=orb*mix(.9,19./sqrt(max(r,2.)),near*near);
      vec3 flat_=-n*hgt*.75*near;
      f=inf+swirl+flat_+cn*mix(1.5,.55,near);
      if(kind>=.50){ float low=1.-smoothstep(3.,13.,p.y); f=mix(f,vec3(-q.x,0.,-q.z)/max(length(q.xz),1.)*.9+vec3(0.,1.6+fract(kind*91.)*2.0,0.)+cn*.9,low); }
      float rt=1.5+pow(fract(kind*157.3),.62)*25.; float wob=(fract(kind*61.7)-.5)*(.6+2.4*exp(-rt*.16));
      vec3 gal=orb*(9./sqrt(r+1.))*1.05-n*(hgt-wob)*1.1+cn*.45+qn*clamp((rt-r)*.35,-5.,5.);
      f=mix(f,gal,uBirth);
    } else { f=cn*.55+vec3(0.,.16,0.)-qn*(4.5/(r+4.)+uSuck*20.); }
    f*=uFlow*mix(.68,1.32,fract(kind*211.3)); // each grain has its own flow rate, so they never move in sheets
    float mob=.12+.88*min(abs(uFlow),1.);
    v+=(f-v)*(1.-exp(-dt*rate));
    // Pointer: your line of sight is a clock hand that stirs time
    { vec3 w=p-uRayO; float t=max(dot(w,uRayD),0.); vec3 c=w-uRayD*t; float d=length(c); float R=.9+t*.058; float g=exp(-d*d/(R*R));
      v+=(normalize(c+1e-4)*16.+cross(uRayD,c/max(d,.01))*22.)*g*uMouse*dt*mob; }
    { float d=length(p-uShock.xyz); float band=exp(-pow((d-uShock.w)/2.6,2.)); v+=normalize(p-uShock.xyz+1e-4)*band*uShockA*dt; }
    if(uAttract.w>0.){ vec3 w=uAttract.xyz-p; float d=length(w); float g=exp(-d*d/90.)*uAttract.w; v+=(normalize(w+1e-4)*48.+cross(vec3(0,0,1),normalize(w+1e-4))*20.)*g*dt; }
    v+=qn*uBurst*(34.+70.*h.x*h.x)*dt*4.;
    p+=v*dt;
    if(p.y<.03){ p.y=.03; v.y=abs(v.y)*.3; }
    life-=dt*abs(uFlow)*mix(.030,.075,fract(kind*37.7))*mix(1.,.55,uBirth);
    bool dead=life<0.||(uFlow>0.&&r<3.7&&uBirth<.5&&kind<.80)||r>130.||(uFlow<-.2&&r>34.&&kind<.80);
    if(dead){ spawn(h,h2,kind,p,v); life=.55+.45*h2.y; }
    oP=vec4(p,life); oV=vec4(v,kind);
  }`,
    u,
  );

  const N = size * size,
    geo = new THREE.BufferGeometry();
  const ref = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    ref[i * 3] = ((i % size) + 0.5) / size;
    ref[i * 3 + 1] = (Math.floor(i / size) + 0.5) / size;
    ref[i * 3 + 2] = Math.random();
  }
  // Shuffle, so the spread stays even when the draw count is cut
  for (let i = N - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    for (let k = 0; k < 3; k++) {
      const t = ref[i * 3 + k];
      ref[i * 3 + k] = ref[j * 3 + k];
      ref[j * 3 + k] = t;
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(ref, 3));
  const ru = {
    tPos: { value: null },
    tVel: { value: null },
    uBH: shared.uBH,
    uPx: { value: 900 },
    uBirth: shared.uBirth,
    uFocus: { value: 60 },
    uAlpha: { value: 1 },
    uGain: shared.uGain,
    uMirror: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: ru,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */ `
    ${LIB}
    uniform sampler2D tPos,tVel; uniform vec3 uBH; uniform float uPx,uBirth,uFocus,uAlpha,uGain,uMirror; varying vec3 vC; varying float vS;
    void main(){
      vec4 P=texture2D(tPos,position.xy), V=texture2D(tVel,position.xy); float seed=position.z, kind=V.w;
      vec4 mv=viewMatrix*vec4(P.xyz,1.); float d=-mv.z;
      gl_Position=projectionMatrix*mv;
      float r=length(P.xyz-uBH);
      float sz=(kind<.80?mix(.030,.085,pow(seed,6.)):mix(.03,.10,pow(seed,8.)))*uPx/max(d,.5);
      float coc=abs(1./max(d,.5)-1./uFocus)*uPx*.050; // soft focus close to the camera
      float s=sqrt(sz*sz+coc*coc);
      float px=max(s,1.25); float e=(sz*sz)/(px*px);
      vec3 toCam=normalize(cameraPosition-P.xyz); float mu=dot(normalize(V.xyz+1e-4),toCam);
      float hot=smoothstep(23.,5.5,r);
      vec3 cEnd=mix(vec3(.62,.50,.42)*.19, heat(.66+hot*.30+mu*.50)*(.55+hot*1.1)*pow(1.+mu*.4,2.),smoothstep(0.,.55,hot));
      if(kind>=.80) cEnd=vec3(.55,.62,.78)*.15;
      vec3 cDawn=mix(mix(vec3(1.25,.80,.46),vec3(.50,.76,1.3),smoothstep(2.,16.,r)),vec3(1.25,.50,.60),step(.80,fract(seed*17.3)))*(kind<.80?1.5:.7);
      vC=mix(cEnd*uGain,cDawn,uBirth)*e*uAlpha*smoothstep(0.,.10,P.w)*smoothstep(1.,.93,P.w);
      vC*=smoothstep(.6,3.,d)*(1.+4.*step(.985,seed))*mix(smoothstep(4.6,7.5,r),1.,uBirth);
      if(uMirror>.5) vC*=1.6;
      vS=px; gl_PointSize=min(px*1.35,90.);
      if(P.y<=.031) gl_Position=vec4(2.,2.,2.,1.);
    }`,
    fragmentShader: `varying vec3 vC; varying float vS;
    void main(){ vec2 c=gl_PointCoord*2.-1.; float d=dot(c,c); if(d>1.) discard;
      float soft=exp(-d*3.2), disc=smoothstep(1.,.80,d)*(.55+.45*d); float k=mix(soft,disc,smoothstep(5.,14.,vS)); gl_FragColor=vec4(vC*k,1.); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 10;
  return {
    points,
    u,
    ru,
    N,
    step(renderer, dt) {
      u.uDt.value = dt;
      u.uT.value += dt;
      u.tPos.value = a.textures[0];
      u.tVel.value = a.textures[1];
      blit(renderer, sim, b);
      [a, b] = [b, a];
      u.uInit.value = 0;
      ru.tPos.value = a.textures[0];
      ru.tVel.value = a.textures[1];
    },
  };
}
