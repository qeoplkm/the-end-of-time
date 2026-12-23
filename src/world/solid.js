import * as THREE from 'three';
import { HAZE } from '../render/glsl.js';

/**
 * One material for all stone and metal in the scene:
 * - SHARD: every shard carries its own pivot, offset and spin; uBroken[group] drives collapse and repair
 * - procedural engraving: minute marks, gold inlay, weathering
 * - underwater extinction, and aerial perspective that matches the sky
 */
export function solidMaterial(
  shared,
  { chunked = false, wind = null, metal = false, dial = false, plain = false, params = {} } = {},
) {
  const m = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.6,
    metalness: 0,
    envMapIntensity: 1,
    ...params,
  });
  m.defines = {
    ...(chunked && { CHUNKED: 1 }),
    ...(metal && { GOLD: 1 }),
    ...(dial && { DIAL: 1 }),
    ...(plain && { PLAIN: 1 }),
    ...(wind && { WIND: 1 }),
  };
  m.customProgramCacheKey = () => JSON.stringify(m.defines) + (wind || '');
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      uBroken: shared.uBroken,
      uMend: shared.uMend,
      uPulse: shared.uPulse,
      uTime: shared.uTime,
      uClock: shared.uClock,
      uNoise: shared.uNoise,
      uSky0: shared.uSky0,
      uSky1: shared.uSky1,
      uBirth: shared.uBirth,
      uHaze: shared.uHaze,
      uHazeDir: shared.uHazeDir,
      uGlow: m.userData.uGlow || (m.userData.uGlow = { value: 0 }),
      uBH: shared.uBH,
    });
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vWP; varying vec4 vSurf; varying vec3 vOP; varying float vK;
        uniform float uTime, uClock;
        #ifdef CHUNKED
          attribute vec3 aPivot; attribute vec3 aOff; attribute vec4 aSpin; attribute vec4 aSurf; attribute float aDelay;
          uniform float uBroken[13];
          mat3 rotA(vec3 a,float t){ float s=sin(t),c=cos(t),o=1.-c;
            return mat3(o*a.x*a.x+c,o*a.x*a.y+a.z*s,o*a.z*a.x-a.y*s, o*a.x*a.y-a.z*s,o*a.y*a.y+c,o*a.y*a.z+a.x*s, o*a.z*a.x+a.y*s,o*a.y*a.z-a.x*s,o*a.z*a.z+c); }
        #endif
        ${wind || ''}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `#include <beginnormal_vertex>
        #ifdef CHUNKED
          float kRaw=uBroken[int(aSurf.w+.5)];
          float kk=clamp(kRaw*1.7-aDelay*.7,0.,1.); kk=kk*kk*(3.-2.*kk);
          float bob=sin(uTime*.42+aDelay*31.);
          mat3 cR=rotA(aSpin.xyz, kk*(aSpin.w*.55+aSpin.w*uTime*.11+bob*.06));
          objectNormal=cR*objectNormal;
        #endif
        #ifdef WIND
          windNormal(objectNormal, position);
        #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vOP=position; vSurf=vec4(0.); vK=0.;
        #ifdef CHUNKED
          vSurf=aSurf; vK=kk;
          transformed=aPivot+cR*(position-aPivot)*(1.-kk*clamp(abs(aSpin.w)*.13-.05,0.,.58))+kk*(aOff+aOff*bob*.10+vec3(0.,bob*.12,0.));
        #endif
        #ifdef WIND
          windPos(transformed);
        #endif
        vWP=(modelMatrix*vec4(transformed,1.)).xyz;`,
      );

    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec3 vWP; varying vec4 vSurf; varying vec3 vOP; varying float vK;
        uniform sampler2D uNoise; uniform samplerCube uSky0,uSky1; uniform float uPulse[13],uMend[13]; uniform float uGlow,uClock;
        ${HAZE}
        float gGold, gGroove, gH;
        float ln(float d,float w,float fw){ return 1.-smoothstep(w-fw,w+fw,abs(d)); }
        vec4 tri(vec3 p,vec3 n){ vec3 w=pow(abs(n),vec3(4.)); w/=w.x+w.y+w.z;
          return texture2D(uNoise,p.zy)*w.x+texture2D(uNoise,p.xz)*w.y+texture2D(uNoise,p.xy)*w.z; }
        vec3 bump(vec3 N,vec3 P,float h,float amt){
          vec3 dx=dFdx(P),dy=dFdy(P); vec3 r1=cross(dy,N),r2=cross(N,dx); float det=dot(dx,r1);
          vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(det)*N-g*amt); }
        `,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        gGold=0.; gGroove=0.; gH=0.;
        vec3 oN=normalize(cross(dFdx(vOP),dFdy(vOP)));
        vec4 nA=tri(vOP*.085,oN), nB=tri(vOP*.37+.3,oN);
        float grain=nA.r*.6+nB.g*.4;
        #ifdef GOLD
          gGold=1.;
        #endif
        #ifdef CHUNKED
          if(vSurf.z>2.5&&vSurf.z<3.5) gGold=1.;
          float seam=(vSurf.z>1.5&&vSurf.z<2.5)?uMend[int(vSurf.w+.5)]:0.; // Kintsugi: what was broken is mended with gold
        #endif
        #ifdef DIAL
        if(vSurf.z<.5){
          float a=vSurf.x, r=vSurf.y, fr=fwidth(r)*.8+.004;
          float m60=a*60./6.28318530718; float t60=abs(fract(m60)-.5); float d60=(.5-t60)*6.2832/60.*r;
          float m300=a*300./6.28318530718; float d300=(.5-abs(fract(m300)-.5))*6.2832/300.*r;
          float rings=ln(r-21.62,.035,fr)+ln(r-22.0,.02,fr)+ln(r-24.98,.02,fr)+ln(r-25.36,.05,fr);
          float tk60=ln(d60,.055,fr)*step(25.0,r)*step(r,25.36);
          float tk300=ln(d300,.018,fr)*step(21.62,r)*step(r,22.0);
          // Star ornaments between the numerals
          float hA=a*12./6.28318530718; float hs=(fract(hA)-.5)*6.2832/12.*r; vec2 st=vec2(hs,r-23.5);
          float star=ln(abs(st.x)*abs(st.y)*9.+dot(st,st)*.42,.17,fr*.8);
          float circ=ln(length(st)-.92,.022,fr);
          gGold=clamp(rings+tk60+tk300+star+circ,0.,1.);
          gGroove=gGold;
        }
        #endif
        float wear=smoothstep(.62,.40,nB.r+nA.g*.4-.16);
        gGold*=mix(1.,.0,wear*(1.-step(.99,gGold)*0.35)*
        #ifdef GOLD
          .06
        #else
          .85
        #endif
        );
        vec3 stone=mix(vec3(.022,.022,.022),vec3(.112,.104,.092),smoothstep(.32,.74,grain));
        stone=mix(stone,vec3(.034,.050,.052),smoothstep(.5,.72,nA.b)*.6);
        #ifdef CHUNKED
          if(vSurf.z>1.5&&vSurf.z<2.5) stone=mix(vec3(.10,.085,.075),vec3(.24,.21,.19),nB.r);
        #endif
        vec3 gold=mix(vec3(.80,.51,.22),vec3(1.,.75,.41),smoothstep(.3,.7,nB.g));
        #ifdef PLAIN
          stone=diffuseColor.rgb;
        #endif
        #ifdef CHUNKED
          gGold=max(gGold,seam);
        #endif
        diffuseColor.rgb=mix(stone,gold,gGold);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        float wet=1.-smoothstep(.0,1.3,vWP.y);
        float roughnessFactor=mix(mix(.34,.82,smoothstep(.35,.70,grain)),mix(.20,.36,nB.b),gGold);
        roughnessFactor=mix(roughnessFactor,.14,wet*.7);
        #ifdef PLAIN
          roughnessFactor=roughness;
        #endif`,
      )
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor=gGold;`)
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        #ifndef PLAIN
        { float px=length(fwidth(vOP)); float keep=1.-smoothstep(.10,.55,px);
          gH=(nB.r*.16+nA.b*.10+texture2D(uNoise,vOP.xy*1.1+vOP.z).r*.045)*(1.-gGold*.6)*keep-gGroove*.05*keep;
          normal=bump(normal,-vViewPosition,gH,1.); }
        #endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        { float fr=1.-abs(dot(normal,normalize(vViewPosition))); totalEmissiveRadiance+=mix(vec3(1.,.50,.17),vec3(1.,.82,.56),fr)*uGlow*(.20+1.4*fr*fr)*gGold; }
        #ifdef CHUNKED
        { float pl=uPulse[int(vSurf.w+.5)];
          float vein=smoothstep(.66,.90,nB.b)*smoothstep(.45,.6,nA.r);
          if(vSurf.z>1.5&&vSurf.z<2.5) totalEmissiveRadiance+=vec3(1.,.58,.26)*(pl*2.6+seam*.075)+vec3(.9,.16,.03)*vein*.55*vK;
          totalEmissiveRadiance+=vec3(1.,.74,.44)*gGold*(pl*1.8+(vSurf.z<.5?.16+.10*sin(uClock*.7+vSurf.x*3.):0.)); }
        #endif`,
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        { vec3 vd=vWP-cameraPosition; float dist=length(vd); vd/=dist;
          if(vWP.y<0.){ float under=-vWP.y*(1.+.8/max(-vd.y,.12)*.35);
            outgoingLight=mix(mix(vec3(.0015,.0035,.0045),vec3(.03,.035,.06),uBirth),outgoingLight*vec3(.42,.72,.80),exp(-under*.42)); }
          vec3 fd=normalize(vec3(vd.x,max(vd.y,0.)*.6+.015,vd.z));
          vec3 fogC=mix(textureLod(uSky0,fd,4.).rgb,textureLod(uSky1,fd,4.).rgb,uBirth)*1.2+haze(fd);
          float fa=1.-exp(-pow(dist*mix(.0037,.0036,uBirth),1.8));
          outgoingLight=mix(outgoingLight,fogC,fa); }
        #include <opaque_fragment>`,
      );
  };
  return m;
}
