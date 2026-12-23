import * as THREE from 'three';
import { solidMaterial } from './solid.js';

/** The traveler: a robe blown toward the singularity by gravity, and a cinnabar scarf */
export function buildTraveler(shared) {
  const g = new THREE.Group();
  const windV = /* glsl */ `
    void windPos(inout vec3 p){
      float h=1.-clamp(p.y/1.45,0.,1.);
      float w=h*h;
      float gust=.55+.45*sin(uTime*.9)+.25*sin(uTime*2.3+1.);
      p.z-=w*(.34+.14*gust+.07*sin(p.x*9.+uTime*3.1+p.y*4.));
      p.x+=w*.06*sin(p.z*7.+uTime*2.2+p.y*5.);
      p.y+=w*.10*gust*smoothstep(.1,-.5,p.z);
    }
    void windNormal(inout vec3 n,vec3 p){ float h=1.-clamp(p.y/1.45,0.,1.); n=normalize(n+vec3(0.,h*.35,0.)*-n.z); }`;
  const prof = [
    [0.5, 0.0],
    [0.485, 0.12],
    [0.44, 0.35],
    [0.385, 0.65],
    [0.335, 0.95],
    [0.3, 1.15],
    [0.285, 1.28],
    [0.235, 1.39],
    [0.135, 1.455],
    [0.125, 1.49],
    [0.168, 1.56],
    [0.178, 1.65],
    [0.155, 1.75],
    [0.095, 1.825],
    [0.0, 1.85],
  ];
  const curve = new THREE.CatmullRomCurve3(
    prof.map(([r, y]) => new THREE.Vector3(r, y, 0)),
    false,
    'catmullrom',
    0.5,
  ).getPoints(64);
  const body = new THREE.LatheGeometry(
    curve.map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)),
    72,
  );
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const a = Math.atan2(z, x),
      low = Math.max(0, 1 - y / 1.35);
    const fold = 1 + low * (0.1 * Math.sin(a * 9 + y * 1.3) + 0.06 * Math.sin(a * 17 - y * 2.1));
    x *= fold * (y < 1.42 ? 1.12 : 1);
    z *= fold * (y < 1.42 ? 0.78 : 1.06);
    if (y > 1.45) z -= 0.035;
    p.setXYZ(i, x, y, z);
  }
  body.computeVertexNormals();
  const cloth = solidMaterial(shared, {
    plain: true,
    wind: windV,
    params: { color: 0x15161b, roughness: 0.78, side: THREE.DoubleSide, envMapIntensity: 0.9 },
  });
  g.add(new THREE.Mesh(body, cloth));

  // Scarf: two strips of cloth
  const scarfV = /* glsl */ `
    void windNormal(inout vec3 n,vec3 p){ float s=p.x; n=normalize(vec3(.25*cos(s*3.-uTime*3.),1.,.15)); }
    void windPos(inout vec3 p){
      float s=p.x, v=p.y; float k=s/3.1;
      vec3 b=vec3(.05, 1.44, -.12);
      float w=uTime*3.0;
      vec3 c=b+vec3(0.,0.,-1.)*s*.94;
      c.y+=k*(.52+.12*sin(uTime*.8))+k*(.20*sin(s*2.7-w)+.07*sin(s*6.1-w*1.7));
      c.x+=k*(.24*sin(s*2.0-w*.8+1.3)+.08*sin(s*5.-w*1.5));
      float tw=.5*sin(s*1.7-w*.6)*k;
      p=c+vec3(cos(tw),sin(tw),0.)*v*(1.-k*.35);
    }`;
  const mkScarf = (len, wid, ox) => {
    const geo = new THREE.PlaneGeometry(len, wid, 90, 4);
    geo.translate(len / 2, 0, 0);
    const mat = solidMaterial(shared, {
      plain: true,
      wind: scarfV,
      params: { color: 0xc4200f, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x7a0d04, emissiveIntensity: 0.55 },
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.x = ox;
    m.frustumCulled = false;
    return m;
  };
  g.add(mkScarf(3.1, 0.2, 0.03), mkScarf(2.2, 0.16, -0.1));
  const wrap = new THREE.TorusGeometry(0.15, 0.058, 12, 40);
  wrap.rotateX(Math.PI / 2);
  wrap.scale(1.1, 1.25, 0.95);
  const wm = new THREE.Mesh(
    wrap,
    solidMaterial(shared, {
      plain: true,
      params: { color: 0xb01c0e, roughness: 0.75, emissive: 0x6a0b03, emissiveIntensity: 0.4 },
    }),
  );
  wm.position.set(0, 1.45, -0.01);
  g.add(wm);
  g.scale.setScalar(1.18);
  g.position.set(0, 0.6, 35.4);
  return g;
}
