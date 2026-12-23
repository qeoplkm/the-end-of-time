// Shared GLSL: noise, colour temperature, sky
export const HEAD = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D; precision highp samplerCube;
#define PI 3.14159265359
#define TAU 6.28318530718
`;

export const LIB = /* glsl */ `
float sat(float x){ return clamp(x,0.,1.); }
vec3 sat(vec3 x){ return clamp(x,0.,1.); }
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float hash13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec3 hash33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }

// Colour temperature: ember -> amber -> bone -> ice blue. Doppler shift just slides along this line
vec3 heat(float x){
  vec3 c=mix(vec3(.10,.007,.003),vec3(.74,.075,.016),smoothstep(.05,.38,x));
  c=mix(c,vec3(1.,.33,.085),smoothstep(.32,.62,x));
  c=mix(c,vec3(1.,.72,.43),smoothstep(.55,.88,x));
  c=mix(c,vec3(1.,.95,.90),smoothstep(.82,1.08,x));
  c=mix(c,vec3(.60,.80,1.18),smoothstep(1.05,1.5,x));
  return c;
}
`;

export const VNOISE = /* glsl */ `
float vn(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(hash13(i),hash13(i+vec3(1,0,0)),f.x),mix(hash13(i+vec3(0,1,0)),hash13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash13(i+vec3(0,0,1)),hash13(i+vec3(1,0,1)),f.x),mix(hash13(i+vec3(0,1,1)),hash13(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<7;i++){ s+=a*vn(p); p=p*2.03+vec3(17.1,9.2,5.7); a*=.5; } return s; }
`;

// Haze at the horizon, lit from the hole. Far water and sky share it, so sea and sky meet without a seam
export const HAZE = /* glsl */ `
uniform vec3 uHazeDir; uniform float uBirth; uniform float uHaze;
vec3 haze(vec3 d){
  vec2 h=normalize(d.xz+1e-5);
  float a=dot(h,uHazeDir.xz)*.5+.5;
  float band=exp(-abs(d.y)*mix(11.,6.,uBirth));
  vec3 end=vec3(.060,.030,.021)*pow(a,14.)*band+vec3(.0055,.0070,.0105)*band;
  vec3 dawn=vec3(1.05,.46,.24)*pow(a,3.5)*band*.62+vec3(.30,.16,.20)*band*.5;
  return mix(end,dawn,uBirth)*uHaze;
}`;
