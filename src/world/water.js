import * as THREE from 'three';
import { fsq, blit, rt } from '../render/gpu.js';
import { HEAD, LIB, HAZE } from '../render/glsl.js';

const DOMAIN = 170; // side length of the water the wave equation covers

/** Mirror sea: planar reflection plus ripples from a live wave equation */
export function buildWater(shared) {
  const N = 640;
  const opts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat };
  let a = rt(N, N, opts),
    b = rt(N, N, opts);
  const drops = Array.from({ length: 10 }, () => new THREE.Vector4());
  const queue = [];
  const sim = fsq(
    HEAD +
      /* glsl */ `
    in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec4 uDrops[10]; uniform float uD;
    void main(){
      vec2 e=vec2(1./${N}.,0.);
      vec4 c=texture(t,vUv);
      float l=texture(t,vUv-e.xy).r, r=texture(t,vUv+e.xy).r, d=texture(t,vUv-e.yx).r, u=texture(t,vUv+e.yx).r;
      float v=c.g+((l+r+d+u)*.25-c.r)*1.65; v*=.9925;
      float h=(c.r+v)*.9985;
      vec2 w=(vUv-.5)*uD;
      for(int i=0;i<10;i++){ vec4 q=uDrops[i]; if(q.w==0.) continue; float s=length(w-q.xy)/q.z; h+=q.w*(1.-s*s)*exp(-s*s*1.6); }
      vec2 m=smoothstep(vec2(0.),vec2(.05),vUv)*smoothstep(vec2(0.),vec2(.05),1.-vUv);
      h*=mix(.9,1.,m.x*m.y);
      o=vec4(clamp(h,-2.,2.),clamp(v,-2.,2.),(r-l),(u-d));
    }`,
    { t: { value: null }, uDrops: { value: drops }, uD: { value: DOMAIN } },
  );

  const u = {
    tRefl: { value: null },
    uMirrorVP: { value: new THREE.Matrix4() },
    tRip: { value: null },
    uNoise: shared.uNoise,
    uTime: shared.uClock,
    uSky0: shared.uSky0,
    uSky1: shared.uSky1,
    uBirth: shared.uBirth,
    uHaze: shared.uHaze,
    uHazeDir: shared.uHazeDir,
    uD: { value: DOMAIN },
    uBH: shared.uBH,
    uGain: shared.uGain,
    uFrame: shared.uFrame,
    uMouseW: { value: new THREE.Vector4() },
  };
  const geo = new THREE.CircleGeometry(2600, 96);
  geo.rotateX(-Math.PI / 2);
  const vs = `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;

  // The black of the deep: laid down first, so the sunken clock can show through
  const floor = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      depthWrite: false,
      depthTest: false,
      uniforms: u,
      vertexShader: vs,
      fragmentShader: `varying vec3 vW; uniform float uBirth; void main(){ gl_FragColor=vec4(mix(vec3(.0015,.0035,.0045),vec3(.03,.035,.06),uBirth),1.); }`,
    }),
  );
  floor.renderOrder = -10;
  floor.frustumCulled = false;

  const mat = new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: vs,
    transparent: true,
    depthWrite: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.SrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    fragmentShader: /* glsl */ `
    #define TAU 6.28318530718
    ${LIB}${HAZE}
    varying vec3 vW; uniform sampler2D tRefl,tRip,uNoise; uniform samplerCube uSky0,uSky1; uniform mat4 uMirrorVP;
    uniform float uTime,uD,uGain,uFrame; uniform vec3 uBH;
    void main(){
      vec3 V=cameraPosition-vW; float dist=length(V); V/=dist;
      vec2 x=vW.xz;
      vec2 big=(texture2D(uNoise,x*.0085+uTime*vec2(.0022,.0014)).rg-.5);
      vec2 mid=(texture2D(uNoise,x*.031-uTime*vec2(.0046,-.0031)).gr-.5);
      vec2 sml=(texture2D(uNoise,x*.127+uTime*vec2(.0120,.0085)).rg-.5);
      vec2 tiny=(texture2D(uNoise,x*.47-uTime*vec2(.021,.030)).gr-.5);
      float gust=smoothstep(.38,.66,texture2D(uNoise,x*.0042+uTime*.0007).r); // The surface only wrinkles where the wind passes
      float amp=mix(.35,1.35,gust)*mix(1.,1.25,uBirth);
      vec2 n=big*.050+mid*.060*amp+sml*.062*amp+tiny*.030*amp;
      vec2 ruv=x/uD+.5; vec2 rip=vec2(0.); float rh=0.;
      if(all(greaterThan(ruv,vec2(0.)))&&all(lessThan(ruv,vec2(1.)))){ vec4 r=texture2D(tRip,ruv); rip=r.zw; rh=r.r; }
      n+=rip*1.15;
      n/=1.+dist*.0055;
      vec3 Nn=normalize(vec3(-n.x,1.,-n.y));
      float ndv=max(dot(Nn,V),0.);
      float F=mix(.085,1.,pow(1.-ndv,3.6));

      vec4 mc=uMirrorVP*vec4(vW,1.); vec2 uv=mc.xy/mc.w;
      // Project the normal onto the screen, stretched along the view direction, to draw long paths of light
      vec3 R=normalize(vec3(V.x,0.,V.z)); vec2 fwd=-R.xz, side=vec2(-fwd.y,fwd.x);
      float nf=dot(n,fwd), ns=dot(n,side);
      vec2 off=vec2(ns*.85,nf*1.55);
      float rough=.012+.050*gust+length(rip)*.10; float jit=ign(gl_FragCoord.xy+uFrame*5.588);
      vec3 refl=vec3(0.); float tw=0.;
      for(int i=0;i<7;i++){ float s=(float(i)+jit)/7.-.5; float w=exp(-s*s*5.);
        vec2 q=uv+off+vec2(s*rough*.18,s*rough*1.9); refl+=w*min(textureLod(tRefl,clamp(q,.001,.999),1.+rough*14.).rgb,vec3(14.)); tw+=w; }
      refl/=tw;

      // Specular glitter from tiny facets
      vec3 L=normalize(uBH-vW); vec3 Nf=normalize(vec3(-(n.x+tiny.x*.22+sml.x*.10),1.,-(n.y+tiny.y*.22+sml.y*.10)));
      vec3 H=normalize(L+V); float sp=pow(max(dot(Nf,H),0.),900.)*smoothstep(170.,20.,dist);
      vec3 glint=heat(mix(.72,1.0,uBirth))*sp*3.2*min(uGain,2.);

      vec3 col=refl*F*mix(vec3(.90,.97,1.),vec3(1.),F)+glint;
      col+=vec3(.010,.022,.026)*max(rh,0.)*.6;
      float keep=(1.-F)*.86;                        // What shows through the surface
      vec3 vd=-V; vec3 fd=normalize(vec3(vd.x,.012,vd.z));
      vec3 fogC=mix(textureLod(uSky0,fd,4.).rgb,textureLod(uSky1,fd,4.).rgb,uBirth)*1.2+haze(fd);
      float fa=1.-exp(-pow(dist*mix(.0036,.0032,uBirth),1.9));
      gl_FragColor=vec4(mix(col,fogC,fa),keep*(1.-fa));
    }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;

  let acc = 0;
  return {
    mesh,
    floor,
    uniforms: u,
    drop(x, z, radius, amp) {
      if (Math.abs(x) < DOMAIN / 2 && Math.abs(z) < DOMAIN / 2) queue.push([x, z, radius, amp]);
    },
    step(renderer, dt) {
      acc = Math.min(acc + dt, 0.05);
      let k = 0;
      while (acc > 1 / 75 && k < 3) {
        acc -= 1 / 75;
        k++;
        for (let i = 0; i < 10; i++) {
          const q = queue.shift();
          q ? drops[i].set(...q) : drops[i].set(0, 0, 1, 0);
        }
        sim.uniforms.t.value = a.texture;
        blit(renderer, sim, b);
        [a, b] = [b, a];
      }
      u.tRip.value = a.texture;
    },
  };
}
