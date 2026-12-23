import * as THREE from 'three';
import { fsq } from './gpu.js';
import { HEAD, LIB } from './glsl.js';

/**
 * Schwarzschild black hole: integrates a null geodesic for every pixel.
 * Writes three targets (MRT):
 *   0  accretion disk radiance rgb + transmittance
 *   1  ray deflection (exit direction - original), used to look up the sky at full resolution
 *   2  screen-space shift, used to bend the solid geometry behind the hole as well
 */
export function makeBlackHole(shared) {
  const u = {
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uViewProj: { value: new THREE.Matrix4() },
    uCam: { value: new THREE.Vector3() },
    uSteps: { value: 110 },
    uSize: { value: new THREE.Vector2(1, 1) },
    uBH: shared.uBH,
    uRs: shared.uRs,
    uDisk: shared.uDisk,
    uMass: shared.uMass,
    uDiskT: shared.uDiskT,
    uGain: shared.uGain,
    uBirth: shared.uBirth,
    uNoise: shared.uNoise,
    uDiskScale: shared.uDiskScale,
    uCore: shared.uCore,
    uFrame: shared.uFrame,
  };
  const mat = fsq(
    HEAD +
      LIB +
      /* glsl */ `
  in vec2 vUv;
  layout(location=0) out vec4 oDisk; layout(location=1) out vec4 oBend; layout(location=2) out vec4 oShift;
  uniform mat4 uInvProj,uCamWorld,uViewProj; uniform vec3 uCam,uBH; uniform float uRs,uMass,uDiskT,uGain,uBirth,uDiskScale,uCore,uFrame;
  uniform mat3 uDisk; uniform sampler2D uNoise; uniform highp ivec2 uSize; uniform int uSteps;
  const float R=10.5; const float RIN=2.35; const float ROUT=8.2;

  float streaks(float a,float lr){
    float k=a/TAU;
    float n =textureLod(uNoise,vec2(k*2.,lr*.62),1.).r*.50;
    n+=textureLod(uNoise,vec2(k*3.+.3,lr*1.9),1.).g*.32;
    n+=textureLod(uNoise,vec2(k*7.+.7,lr*5.6),2.).r*.18;
    return n;
  }
  float pattern(float ang,float r){
    float lr=log(r+.15), w=1.75*pow(r,-1.5), T=16.;
    float p=uDiskT/T, f0=fract(p), f1=fract(p+.5), b=abs(2.*f0-1.);
    float o0=floor(p)*2.399, o1=floor(p+.5)*2.399+1.7;
    float n0=streaks(ang-w*f0*T-lr*1.6+o0,lr), n1=streaks(ang-w*f1*T-lr*1.6+o1,lr+.37);
    float n=mix(n0,n1,b);
    return .5+(n-.5)*mix(1.,1.38,1.-abs(b*2.-1.)); // make up for contrast lost in the blend
  }

  void disk(vec3 q,vec3 dir,inout vec3 col,inout float tr){
    vec3 l=uDisk*q; float r=length(l.xz)/uDiskScale;
    float rin=mix(RIN,.35,uBirth), rout=mix(ROUT,9.6,uBirth);
    if(r<rin*.88||r>rout) return;
    float ang=atan(l.z,l.x);
    float n=pattern(ang,r);
    float edge=smoothstep(rin*.90,rin*1.16,r)*(1.-smoothstep(rout*.42,rout,r+(n-.5)*4.5));
    float fil=smoothstep(.30,.72,n);
    float dens=edge*mix(fil*fil*1.25+.10,fil,.35);
    vec3 vl=vec3(-l.z,0.,l.x)/max(length(l.xz),1e-3);
    vec3 vw=vl*uDisk;
    float beta=.58/sqrt(max(r,1.)); float mu=dot(vw,-dir);
    float g=sqrt(1.-beta*beta)/(1.-beta*mu);
    g*=sqrt(max(1.-.8/max(r,1.),.05))*1.16;
    float T=1.22*pow(r/RIN,-.60);
    float x=T*g*(.80+.36*n);
    vec3 e=heat(x)*pow(g,3.1)*1.75*pow(r/RIN,-1.15)*(.16+1.7*fil*fil);
    float tau=dens*1.9;
    if(uBirth>.001){
      // After rebirth: two spiral arms and young stars
      float arm=.5+.5*cos(2.*(ang-uDiskT*.10+2.7*log(r+.2)));
      float a2=pow(arm,2.2)*(.35+1.4*fil);
      vec3 young=mix(vec3(.42,.66,1.15),vec3(1.10,.46,.58),smoothstep(.52,.72,textureLod(uNoise,l.xz*.055+.2,1.).g));
      vec3 g2=mix(vec3(1.25,.92,.62),young,smoothstep(.8,4.2,r));
      vec3 ee=g2*(a2*2.6+.10)*exp(-r*.30)*1.9;
      float knots=pow(textureLod(uNoise,l.xz*.21,0.).b,9.)*a2*7.;
      ee+=young*knots*exp(-r*.22);
      float ed=(1.-smoothstep(5.,9.6,r))*smoothstep(.2,.9,r);
      e=mix(e,ee,uBirth); tau=mix(tau,(a2*.7+.06)*ed,uBirth);
    }
    tau/=max(abs(dot(dir,vec3(0,1,0)*uDisk)),.20);
    float a=1.-exp(-tau);
    col+=tr*e*a*uGain; tr*=1.-a*mix(.94,.45,uBirth);
  }

  vec3 rayDir(vec2 uv){ vec4 c=uInvProj*vec4(uv*2.-1.,1.,1.); return normalize(mat3(uCamWorld)*(c.xyz/c.w)); }

  // Returns false if the ray falls past the horizon; p and v are position and direction on leaving the field
  bool trace(vec3 rd,float j,out vec3 col,out float tr,out vec3 p,out vec3 v){
    p=(uCam-uBH)/uRs; v=rd; col=vec3(0.); tr=1.;
    float b=dot(p,rd), c=dot(p,p)-R*R, D=b*b-c;
    if(c>0.) p+=rd*(-b-sqrt(max(D,0.)));
    vec3 L=cross(p,v); float h2=dot(L,L); bool cap=false;
    vec3 nrm=vec3(0,1,0)*uDisk;
    for(int i=0;i<uSteps;i++){
      float r2=dot(p,p), r=sqrt(r2);
      if(r<1.02*uMass){ cap=true; break; }
      if(r>R*1.001&&dot(p,v)>0.) break;
      float dt=clamp(r*.085,.03,.72)*j;
      float fade=1.-smoothstep(R*.42,R*.98,r);
      v+=-1.5*uMass*h2*p/(r2*r2*r)*fade*dt;
      vec3 np=p+v*dt;
      float y0=dot(p,nrm), y1=dot(np,nrm);
      // Thin glow above and below the disk, integrated analytically along each step so it never bands
      const float H=.17;
      float e0=exp(-abs(y0)/H), e1=exp(-abs(y1)/H), dy=abs(y1-y0);
      float g=(y0*y1<0.)?H*(2.-e0-e1)/max(dy,1e-4):(dy>1e-3?H*abs(e0-e1)/dy:e0);
      float rm=length(mix(p,np,.5));
      float inn=smoothstep(1.5,3.2,rm)*(1.-smoothstep(3.,9.5,rm));
      vec3 vel=normalize(cross(p,nrm)+1e-5); float mu=clamp(dot(vel,-normalize(v)),-1.,1.);
      col+=tr*heat(.62+mu*.30)*g*dt*inn*.40*pow(1.+mu*.45,2.4)*uGain*(1.-uBirth);
      if(y0*y1<0.) disk(mix(p,np,y0/(y0-y1)),normalize(v),col,tr);
      if(uCore>0.) col+=tr*vec3(1.18,.90,.62)*uCore*dt*.055/(rm*rm*rm*.9+.012);
      p=np;
      if(tr<.004) break;
    }
    if(cap) tr=0.;
    col=min(col,vec3(60.));
    return !cap;
  }

  void main(){
    oDisk=vec4(0,0,0,1); oBend=vec4(0); oShift=vec4(0,0,1,0);
    vec3 rd=rayDir(vUv), o=(uCam-uBH)/uRs;
    float b=dot(o,rd), c=dot(o,o)-R*R;
    if(b*b-c<0.||(c>0.&&b>0.)) return;
    float j=.965+.07*ign(gl_FragCoord.xy+uFrame*5.588);
    vec3 col,p,v; float tr; bool esc=trace(rd,j,col,tr,p,v);
    // The photon ring is one pixel wide: shoot extra rays near the critical impact parameter
    float imp=length(cross(o,rd)), px=length(fwidth(rd))*length(o);
    if(uMass>.5&&abs(imp-2.62*uMass)<max(px*2.2,.05)){
      vec2 e=1./vec2(uSize); vec3 c2,p2,v2; float t2; vec3 s=min(col,vec3(6.)); float t=tr;
      const vec2 O[7]=vec2[7](vec2(.36,.14),vec2(-.29,.36),vec2(-.36,-.21),vec2(.21,-.36),vec2(.07,.43),vec2(-.07,-.07),vec2(.43,-.14));
      for(int i=0;i<7;i++){ trace(rayDir(vUv+O[i]*e*1.25),1.,c2,t2,p2,v2); s+=min(c2,vec3(6.)); t+=t2; }
      col=s/8.; tr=t/8.;
    }
    oDisk=vec4(col,tr);
    if(!esc) return;
    vec3 ed=normalize(v);
    oBend=vec4(ed-rd,0.);
    vec4 q=uViewProj*vec4(uBH+(p+ed*20.)*uRs,1.);
    if(q.w>.1) oShift=vec4(clamp(q.xy/q.w*.5+.5-vUv,-2.,2.),1.,0.); else oShift=vec4(0,0,0,0);
  }`,
    u,
  );
  return mat;
}
