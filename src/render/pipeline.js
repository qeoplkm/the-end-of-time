import * as THREE from 'three';
import { fsq, blit, rt } from './gpu.js';
import { HEAD, LIB, HAZE } from './glsl.js';
import { makeBlackHole } from './blackhole.js';

const STARS = /* glsl */ `
uniform samplerCube uSky0,uSky1; uniform float uClock;
vec3 stars(vec3 d,float birth){
  vec3 c=vec3(0.);
  for(int i=0;i<3;i++){
    float N=34.+float(i)*46.; vec3 id=floor(d*N);
    vec3 h=hash33(id+float(i)*19.7);
    float dens=mix(.055,.44,birth);
    if(h.x>dens) continue;
    vec3 h2=hash33(id*1.31+4.7);
    vec3 s=normalize(id+.5+(h2-.5)*.62);
    float a=length(d-s); float sig=.00062+.00050*pow(h2.y,8.);
    float b=pow(h2.z,9.)*9.+.10+.35*h2.x*birth; b*=.8+.2*sin(uClock*(1.+h.y*3.)+h.z*40.);
    vec3 dying=mix(vec3(1.,.36,.16),vec3(1.,.80,.62),h.z), young=mix(vec3(.55,.74,1.3),vec3(1.2,.86,.66),pow(h.z,2.));
    c+=mix(dying,young,birth)*b*exp(-a*a/(sig*sig));
  }
  return c;
}
vec3 skyAll(vec3 d,float lod){
  d=normalize(d);
  vec3 s=mix(textureLod(uSky0,d,lod).rgb,textureLod(uSky1,d,lod).rgb,uBirth);
  float horizon=smoothstep(-.01,.16,d.y);
  s+=stars(d,uBirth)*mix(.05,1.,horizon)*mix(1.,.85,uBirth);
  return s+haze(vec3(d.x,max(d.y,0.),d.z));
}`;

export class Pipeline {
  constructor(renderer, scene, camera, shared, parts) {
    Object.assign(this, { renderer, scene, camera, shared, parts });
    this.bh = makeBlackHole(shared);
    this.bhM = makeBlackHole(shared);
    this.mirrorCam = new THREE.PerspectiveCamera();
    const mrt = (o) =>
      new THREE.WebGLRenderTarget(4, 4, {
        count: 3,
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        ...o,
      });
    this.tBH = mrt();
    this.tBHm = mrt();
    this.tMirror = rt(4, 4, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const depth = new THREE.DepthTexture(4, 4, THREE.FloatType);
    this.tBack = rt(4, 4, { depthBuffer: true, samples: 4, depthTexture: depth });
    this.tFront = rt(4, 4, { depthBuffer: true, samples: 4 });
    this.tScene = rt(4, 4);
    this.tRayA = rt(4, 4);
    this.tRayB = rt(4, 4);
    this.mips = Array.from({ length: 7 }, () => [rt(4, 4), rt(4, 4)]);
    this.tStreakA = rt(4, 4);
    this.tStreakB = rt(4, 4);

    const sky = {
      uSky0: shared.uSky0,
      uSky1: shared.uSky1,
      uClock: shared.uClock,
      uBirth: shared.uBirth,
      uHaze: shared.uHaze,
      uHazeDir: shared.uHazeDir,
    };
    this.uM = {
      t0: { value: null },
      t1: { value: null },
      uInvProj: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      ...sky,
    };
    this.compMirror = fsq(
      HEAD +
        LIB +
        HAZE +
        STARS +
        /* glsl */ `
      in vec2 vUv; out vec4 o; uniform sampler2D t0,t1; uniform mat4 uInvProj,uCamWorld;
      void main(){ vec4 c=uInvProj*vec4(vUv*2.-1.,1.,1.); vec3 d=normalize(mat3(uCamWorld)*(c.xyz/c.w));
        vec4 k=texture(t0,vUv); vec3 b=texture(t1,vUv).xyz; o=vec4(min(skyAll(d+b,0.)*k.a+k.rgb,vec3(30.)),1.); }`,
      this.uM,
    );

    this.uC = {
      t0: { value: null },
      t1: { value: null },
      t2: { value: null },
      tBack: { value: null },
      tDepth: { value: null },
      tFront: { value: null },
      uInvProj: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uNF: { value: new THREE.Vector3() },
      uPhoton: { value: new THREE.Vector4() },
      uAspect: { value: 1 },
      ...sky,
    };
    this.comp = fsq(
      HEAD +
        LIB +
        HAZE +
        STARS +
        /* glsl */ `
      in vec2 vUv; out vec4 o; uniform sampler2D t0,t1,t2,tBack,tFront; uniform highp sampler2D tDepth; uniform mat4 uInvProj,uCamWorld; uniform vec3 uNF; uniform vec4 uPhoton; uniform float uAspect;
      float behind(vec2 uv){ float z=texture(tDepth,clamp(uv,0.,1.)).r*2.-1.; return max(2.*uNF.x*uNF.y/(uNF.y+uNF.x-z*(uNF.y-uNF.x))-uNF.z,0.); }
      float bendK(float db){ return min((db/(uNF.z+db))/(60./(uNF.z+60.)),1.6); }
      float inside(vec2 u){ vec2 e=smoothstep(vec2(0.),vec2(.004),u)*smoothstep(vec2(0.),vec2(.004),1.-u); return e.x*e.y; }
      void main(){
        vec4 c=uInvProj*vec4(vUv*2.-1.,1.,1.); vec3 d=normalize(mat3(uCamWorld)*(c.xyz/c.w));
        vec4 k=texture(t0,vUv); vec3 b=texture(t1,vUv).xyz; vec3 s=texture(t2,vUv).xyz;
        vec3 col=vec3(0.);
        // Far things are sampled with the full deflection; things near the plane of the hole barely bend, so they are layered on top
        float ok=smoothstep(.5,1.,s.z);
        float dA=behind(vUv+s.xy); vec2 uA=vUv+s.xy*bendK(dA); float wA=smoothstep(3.,18.,behind(uA))*inside(uA)*ok;
        vec4 A=texture(tBack,uA)*wA;
        col=A.a>.999?A.rgb:skyAll(d+b,0.)*(1.-A.a)+A.rgb;
        float dB=behind(vUv), wB=1.-smoothstep(3.,18.,dB); 
        if(wB>0.){ vec4 B=texture(tBack,vUv+s.xy*bendK(dB)*ok)*wB; col=col*(1.-B.a)+B.rgb; }
        col=col*k.a+k.rgb;
        vec4 fr=texture(tFront,vUv);
        col=col*(1.-fr.a)+fr.rgb;
        o=vec4(max(col,0.),fr.a);
      }`,
      this.uC,
    );

    this.uDown = { t: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } };
    this.down = fsq(
      HEAD +
        /* glsl */ `
      in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 uPx; uniform float uFirst;
      vec3 s(float x,float y){ return min(texture(t,vUv+vec2(x,y)*uPx).rgb,vec3(40.)); }
      vec3 k(vec3 a,vec3 b,vec3 c,vec3 d){ vec3 m=(a+b+c+d)*.25; if(uFirst>.5) m/=1.+max(m.r,max(m.g,m.b))*.35; return m; }
      void main(){
        vec3 a=s(-2.,2.),b=s(0.,2.),c=s(2.,2.),d=s(-2.,0.),e=s(0.,0.),f=s(2.,0.),g=s(-2.,-2.),h=s(0.,-2.),i=s(2.,-2.),j=s(-1.,1.),l=s(1.,1.),m=s(-1.,-1.),n=s(1.,-1.);
        o=vec4(k(j,l,m,n)*.5+(k(a,b,d,e)+k(b,c,e,f)+k(d,e,g,h)+k(e,f,h,i))*.125,1.); }`,
      this.uDown,
    );
    this.uUp = { t: { value: null }, tBase: { value: null }, uPx: { value: new THREE.Vector2() }, uW: { value: 1 } };
    this.up = fsq(
      HEAD +
        /* glsl */ `
      in vec2 vUv; out vec4 o; uniform sampler2D t,tBase; uniform vec2 uPx; uniform float uW;
      void main(){ vec3 c=texture(t,vUv).rgb*4.; vec2 p=uPx;
        c+=(texture(t,vUv+vec2(p.x,0)).rgb+texture(t,vUv-vec2(p.x,0)).rgb+texture(t,vUv+vec2(0,p.y)).rgb+texture(t,vUv-vec2(0,p.y)).rgb)*2.;
        c+=texture(t,vUv+p).rgb+texture(t,vUv-p).rgb+texture(t,vUv+vec2(p.x,-p.y)).rgb+texture(t,vUv+vec2(-p.x,p.y)).rgb;
        o=vec4(texture(tBase,vUv).rgb+c/16.*uW,1.); }`,
      this.uUp,
    );
    this.uStreak = { t: { value: null }, uD: { value: 0 } };
    this.streak = fsq(
      HEAD +
        /* glsl */ `in vec2 vUv; out vec4 o; uniform sampler2D t; uniform float uD;
      void main(){ vec3 c=vec3(0.); float w=0.; for(int i=-7;i<=7;i++){ float k=exp(-float(i*i)*.045); vec3 s=texture(t,vUv+vec2(float(i)*uD,0.)).rgb; c+=max(s-.25,0.)*k; w+=k; } o=vec4(c/w,1.); }`,
      this.uStreak,
    );

    this.uRay = {
      t: { value: null },
      uC: { value: new THREE.Vector2() },
      uK: { value: 0.2 },
      uAspect: { value: 1 },
      uFirst: { value: 1 },
      uR: { value: 0.3 },
      uFrame: shared.uFrame,
    };
    this.ray = fsq(
      HEAD +
        LIB +
        /* glsl */ `
      in vec2 vUv; out vec4 o; uniform sampler2D t; uniform vec2 uC; uniform float uK,uAspect,uFirst,uR,uFrame;
      void main(){ vec2 d=uC-vUv; vec3 c=vec3(0.); float w=0.; float j=ign(gl_FragCoord.xy+uFrame*5.588);
        for(int i=0;i<14;i++){ float f=(float(i)+j)/14.; vec2 p=vUv+d*f*uK; vec3 s=texture(t,p).rgb;
          if(uFirst>.5){ float q=length((p-uC)*vec2(uAspect,1.)); s=min(max(s-.35,0.),vec3(7.))*(1.-smoothstep(uR*.55,uR,q)); }
          float k=1.-f*.55; c+=s*k; w+=k; }
        o=vec4(c/w,1.); }`,
      this.uRay,
    );

    this.uF = {
      t: { value: null },
      tB: { value: null },
      tR: { value: null },
      tS: { value: null },
      uT: { value: 0 },
      uExp: { value: 1 },
      uFlash: { value: 0 },
      uFade: { value: 0 },
      uBirth: shared.uBirth,
      uCA: { value: 1 },
      uRes: { value: new THREE.Vector2() },
      uFreeze: { value: 0 },
    };
    this.final = fsq(
      HEAD +
        LIB +
        /* glsl */ `
      in vec2 vUv; out vec4 o; uniform sampler2D t,tB,tR,tS; uniform float uT,uExp,uFlash,uFade,uBirth,uCA,uFreeze; uniform vec2 uRes;
      vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v; vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.4329510)+.238081; v=a/b;
        return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
      void main(){
        vec2 c=vUv-.5; float r2=dot(c,c); vec2 ca=c*r2*.010*uCA;
        vec3 col=vec3(texture(t,vUv-ca).r,texture(t,vUv).g,texture(t,vUv+ca).b);
        vec3 bl=texture(tB,vUv).rgb;
        col+=bl*.034; col+=texture(tR,vUv).rgb*mix(vec3(.24,.29,.40),vec3(.26),uBirth); col+=texture(tS,vUv).rgb*vec3(.55,.80,1.2)*.055;
        col*=uExp;
        float lum=dot(col,vec3(.2126,.7152,.0722));
        col=mix(col,vec3(lum)*vec3(.86,.96,1.10),uFreeze*.55);
        col=aces(col*1.18);
        // Very light split tone: cool shadows, warm highlights
        float l=dot(col,vec3(.299,.587,.114)); col*=mix(vec3(.93,1.0,1.07),vec3(1.02,1.0,.975),smoothstep(0.,.55,l));
        col*=1.-smoothstep(.10,.62,r2*1.25)*.62;
        col=mix(col,vec3(1.,.975,.94),uFlash);
        col=pow(max(col,0.),vec3(1./2.2));
        float g=hash12(gl_FragCoord.xy+fract(uT)*vec2(311.7,173.3))-.5; col+=g*.030*(1.-l*.6);
        o=vec4(col*(1.-uFade),1.);
      }`,
      this.uF,
    );

    // In the reflection, the shadow of the hole hides what is behind it
    this.occluder = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 24),
      new THREE.MeshBasicMaterial({ colorWrite: false }),
    );
    this.occluder.renderOrder = -5;
    this.occluder.visible = false;
    scene.add(this.occluder);
  }

  resize(w, h, bhScale) {
    this.w = w;
    this.h = h;
    for (const t of [this.tBack, this.tFront, this.tScene]) t.setSize(w, h);
    this.tBH.setSize(Math.ceil(w * bhScale), Math.ceil(h * bhScale));
    this.tBHm.setSize(Math.ceil(w * 0.26), Math.ceil(h * 0.26));
    this.bh.uniforms.uSize.value.set(this.tBH.width, this.tBH.height);
    this.bhM.uniforms.uSize.value.set(this.tBHm.width, this.tBHm.height);
    this.tMirror.setSize(Math.ceil(w * 0.5), Math.ceil(h * 0.5));
    let a = w,
      b = h;
    this.mips.forEach((m) => {
      a = Math.max(2, Math.ceil(a / 2));
      b = Math.max(2, Math.ceil(b / 2));
      m[0].setSize(a, b);
      m[1].setSize(a, b);
    });
    this.tRayA.setSize(w / 4, h / 4);
    this.tRayB.setSize(w / 4, h / 4);
    this.tStreakA.setSize(w / 8, h / 8);
    this.tStreakB.setSize(w / 8, h / 8);
    this.uF.uRes.value.set(w, h);
  }

  setupMirror() {
    const c = this.camera,
      m = this.mirrorCam,
      e = c.matrixWorld.elements;
    const pos = new THREE.Vector3().setFromMatrixPosition(c.matrixWorld),
      fwd = new THREE.Vector3(-e[8], -e[9], -e[10]),
      up = new THREE.Vector3(e[4], e[5], e[6]);
    m.position.set(pos.x, -pos.y, pos.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(m.position.x + fwd.x, m.position.y - fwd.y, m.position.z + fwd.z);
    m.updateMatrixWorld();
    m.near = c.near;
    m.far = c.far;
    m.projectionMatrix.copy(c.projectionMatrix);
    m.projectionMatrixInverse.copy(c.projectionMatrixInverse);
  }

  bhUniforms(mat, cam) {
    const u = mat.uniforms;
    u.uInvProj.value.copy(cam.projectionMatrixInverse);
    u.uCamWorld.value.copy(cam.matrixWorld);
    u.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    u.uViewProj.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  }

  render() {
    const { renderer: r, scene, camera: c, shared, parts } = this,
      { water, sand } = parts;
    const bhPos = shared.uBH.value;
    r.autoClear = false;
    r.setClearColor(0x000000, 0);
    const camPos = c.position,
      hz = shared.uHazeDir.value;
    hz.set(bhPos.x - camPos.x, 0, bhPos.z - camPos.z).normalize();
    c.near = 0.1;
    c.far = 5000;
    c.updateProjectionMatrix();

    // 1  Mirrored world
    this.setupMirror();
    const m = this.mirrorCam;
    this.bhUniforms(this.bhM, m);
    this.bhM.uniforms.uSteps.value = 72;
    blit(r, this.bhM, this.tBHm);
    this.uM.t0.value = this.tBHm.textures[0];
    this.uM.t1.value = this.tBHm.textures[1];
    this.uM.uInvProj.value.copy(m.projectionMatrixInverse);
    this.uM.uCamWorld.value.copy(m.matrixWorld);
    water.mesh.visible = water.floor.visible = false;
    this.occluder.visible = true;
    this.occluder.position.copy(bhPos);
    this.occluder.scale.setScalar(Math.max(0.01, 2.45 * shared.uRs.value * shared.uMass.value));
    r.setRenderTarget(this.tMirror);
    r.clear();
    blit(r, this.compMirror, this.tMirror);
    // Oblique near plane: keep only what is above the water
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02).applyMatrix4(m.matrixWorldInverse),
      P = m.projectionMatrix.elements;
    const cp = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const q = new THREE.Vector4(
      (Math.sign(cp.x) + P[8]) / P[0],
      (Math.sign(cp.y) + P[9]) / P[5],
      -1,
      (1 + P[10]) / P[14],
    );
    cp.multiplyScalar(2 / cp.dot(q));
    P[2] = cp.x;
    P[6] = cp.y;
    P[10] = cp.z + 1;
    P[14] = cp.w;
    sand.ru.uPx.value = (this.h * 0.5) / (2 * Math.tan((c.fov * Math.PI) / 360));
    sand.ru.uMirror.value = 1;
    sand.points.geometry.setDrawRange(0, sand.N >> 2);
    r.setRenderTarget(this.tMirror);
    r.render(scene, m);
    water.uniforms.tRefl.value = this.tMirror.texture;
    water.uniforms.uMirrorVP.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix)
      .multiply(m.matrixWorldInverse);
    water.mesh.visible = water.floor.visible = true;
    this.occluder.visible = false;

    // 2  Geodesic pass for the main view
    this.bhUniforms(this.bh, c);
    blit(r, this.bh, this.tBH);

    // 3  Split the scene at the plane of the hole; gravity bends the back layer
    const fwd = new THREE.Vector3();
    c.getWorldDirection(fwd);
    const dBH = Math.max(1, new THREE.Vector3().subVectors(bhPos, camPos).dot(fwd)),
      split = dBH + 2.2;
    sand.ru.uPx.value = this.h / (2 * Math.tan((c.fov * Math.PI) / 360));
    sand.ru.uMirror.value = 0;
    sand.ru.uFocus.value = THREE.MathUtils.clamp(dBH * 0.82, 14, 80);
    sand.points.geometry.setDrawRange(0, Infinity);
    c.near = split;
    c.far = 5000;
    c.updateProjectionMatrix();
    r.setRenderTarget(this.tBack);
    r.clear();
    r.render(scene, c);
    c.near = 0.1;
    c.far = split;
    c.updateProjectionMatrix();
    r.setRenderTarget(this.tFront);
    r.clear();
    r.render(scene, c);
    c.far = 5000;
    c.updateProjectionMatrix();

    // 4  Composite
    const C = this.uC;
    C.t0.value = this.tBH.textures[0];
    C.t1.value = this.tBH.textures[1];
    C.t2.value = this.tBH.textures[2];
    C.tBack.value = this.tBack.texture;
    C.tDepth.value = this.tBack.depthTexture;
    C.tFront.value = this.tFront.texture;
    C.uInvProj.value.copy(c.projectionMatrixInverse);
    C.uCamWorld.value.copy(c.matrixWorld);
    C.uNF.value.set(split, 5000, dBH);
    blit(r, this.comp, this.tScene);

    // 5  Bloom pyramid
    let src = this.tScene.texture,
      sw = this.w,
      sh = this.h;
    this.mips.forEach((mp, i) => {
      this.uDown.t.value = src;
      this.uDown.uPx.value.set(1 / sw, 1 / sh);
      this.uDown.uFirst.value = i === 0 ? 1 : 0;
      blit(r, this.down, mp[0]);
      src = mp[0].texture;
      sw = mp[0].width;
      sh = mp[0].height;
    });
    let acc = this.mips[6][0].texture;
    const W = [1.0, 1.0, 1.05, 1.1, 1.15, 1.2];
    for (let i = 5; i >= 0; i--) {
      const s = this.mips[i + 1][0];
      this.uUp.t.value = acc;
      this.uUp.tBase.value = this.mips[i][0].texture;
      this.uUp.uPx.value.set(1 / s.width, 1 / s.height);
      this.uUp.uW.value = W[i];
      blit(r, this.up, this.mips[i][1]);
      acc = this.mips[i][1].texture;
    }
    // 6  Anamorphic streak
    this.uStreak.t.value = this.mips[2][0].texture;
    this.uStreak.uD.value = 0.006;
    blit(r, this.streak, this.tStreakA);
    this.uStreak.t.value = this.tStreakA.texture;
    this.uStreak.uD.value = 0.026;
    blit(r, this.streak, this.tStreakB);
    // 7  Light shafts through the gaps in the broken ring
    const sp = bhPos.clone().project(c);
    const R = this.uRay;
    R.uC.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    R.uAspect.value = this.w / this.h;
    R.uR.value = ((15 * shared.uRs.value) / 2 / dBH / Math.tan((c.fov * Math.PI) / 360)) * 0.62;
    R.t.value = this.mips[1][0].texture;
    R.uK.value = 0.86;
    R.uFirst.value = 1;
    blit(r, this.ray, this.tRayA);
    R.t.value = this.tRayA.texture;
    R.uK.value = 0.075;
    R.uFirst.value = 0;
    blit(r, this.ray, this.tRayB);

    const F = this.uF;
    F.t.value = this.tScene.texture;
    F.tB.value = acc;
    F.tR.value = this.tRayB.texture;
    F.tS.value = this.tStreakB.texture;
    blit(r, this.final, null);
  }
}
