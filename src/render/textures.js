import * as THREE from 'three';
import { fsq, blit } from './gpu.js';
import { HEAD, LIB, VNOISE } from './glsl.js';

// Tileable noise (R/G: two independent fbm, B: ridged, A: white)
export function makeNoise(renderer, size = 512) {
  const target = new THREE.WebGLRenderTarget(size, size, {
    type: THREE.UnsignedByteType,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
    depthBuffer: false,
    anisotropy: 8,
  });
  const m = fsq(
    HEAD +
      LIB +
      /* glsl */ `
    in vec2 vUv; out vec4 o;
    vec2 g(vec2 i,float per,float s){ i=mod(i,per); float a=hash12(i+s*71.7)*TAU; return vec2(cos(a),sin(a)); }
    float pn(vec2 p,float per,float s){
      vec2 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.);
      return mix(mix(dot(g(i,per,s),f),dot(g(i+vec2(1,0),per,s),f-vec2(1,0)),u.x),
                 mix(dot(g(i+vec2(0,1),per,s),f-vec2(0,1)),dot(g(i+vec2(1,1),per,s),f-vec2(1,1)),u.x),u.y);
    }
    float f(vec2 uv,float s,bool ridge){
      float a=.5,v=0.,per=4.;
      for(int i=0;i<6;i++){ float n=pn(uv*per,per,s+float(i)); v+=a*(ridge?1.-abs(n)*2.6:n); a*=.54; per*=2.; }
      return v;
    }
    void main(){
      o=vec4(.5+f(vUv,1.,false)*.95,.5+f(vUv,9.,false)*.95,sat(f(vUv,21.,true)*.62),hash12(gl_FragCoord.xy));
    }`,
  );
  blit(renderer, m, target);
  renderer.setRenderTarget(null);
  m.dispose();
  return target.texture;
}

// Bake the nebula into a cube map so bent rays can look it up directly
export function makeSky(renderer, birth, size = 768) {
  const cube = new THREE.WebGLCubeRenderTarget(size, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uBirth: { value: birth } },
    vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `#define TAU 6.28318530718
    ${LIB}${VNOISE}
    uniform float uBirth; varying vec3 vD;
    void main(){
      vec3 d=normalize(vD);
      vec3 q=d*1.7; vec3 w=vec3(fbm(q+3.1),fbm(q+11.7),fbm(q+23.3))-.5;
      float n=fbm(d*2.4+w*2.6), m=fbm(d*4.6-w*3.2+7.), fine=fbm(d*11.+w*5.);
      vec3 ax=normalize(vec3(.42,.80,-.42));
      float bandD=dot(d,ax)+w.x*.35;
      float river=exp(-bandD*bandD*9.);
      vec3 c;
      if(uBirth<.5){
        // The eve of heat death: almost nothing left but cooling dust
        float dust=pow(sat((n-.40)*2.6),2.);
        float rift=sat((m-.42)*3.4);
        c=mix(vec3(.0016,.0021,.0036),vec3(.0042,.0048,.0070),exp(-abs(d.y)*3.));
        c+=dust*vec3(.0125,.0088,.0100)*(.25+river*1.5);
        c+=pow(rift,2.)*vec3(.0050,.0092,.0150)*(.25+river);
        c+=pow(sat((fine-.45)*2.8),2.)*river*vec3(.045,.026,.018);
        c*=mix(1.,.35,pow(sat((m-.5)*3.),1.5)*river);
      } else {
        // The first dawn
        float h=sat(d.y);
        c=mix(vec3(.105,.075,.135),vec3(.012,.026,.085),pow(h,.55));
        float cloud=pow(sat((n-.34)*2.1),1.7);
        c+=cloud*mix(vec3(.30,.10,.17),vec3(.05,.17,.27),smoothstep(.40,.62,m))*(.25+river*1.25);
        c+=pow(sat((fine-.38)*2.4),2.4)*river*vec3(.62,.40,.34);
        c+=pow(sat((m-.55)*4.),2.)*river*vec3(.10,.22,.30);
        c*=1.-.65*pow(sat((fine-.52)*4.),1.2)*river;
      }
      gl_FragColor=vec4(max(c,0.),1.);
    }`,
  });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat);
  scene.add(mesh);
  new THREE.CubeCamera(0.1, 100, cube).update(renderer, scene);
  mat.dispose();
  mesh.geometry.dispose();
  return cube.texture;
}

// Environment light for the PBR materials: a ring of accretion disk plus cold sky
export function makeEnv(renderer) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `${LIB}
    varying vec3 vD;
    void main(){
      vec3 d=normalize(vD);
      vec3 c=mix(vec3(.022,.026,.028),vec3(.052,.064,.070),sat(d.y));
      c+=vec3(.16,.085,.05)*exp(-abs(d.y)*9.);
      float w=exp(-pow((d.y-.12)*8.,2.));
      c+=heat(1.25+d.x*-.7)*w*pow(sat(abs(d.z)),3.)*(1.6-d.x*1.1);
      c+=vec3(.5,.62,.85)*pow(sat(dot(d,normalize(vec3(-.5,.75,.45)))),28.)*2.2;
      gl_FragColor=vec4(c,1.);
    }`,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), mat));
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(scene, 0.01).texture;
  pm.dispose();
  return env;
}
