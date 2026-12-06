"""GLSL sources. Convention: gl_FragCoord.xy == (x, row) in numpy image space (row 0 = first uploaded row),
so no flips anywhere. All lighting math is linear float HDR."""

VS = """
#version 330
in vec2 in_pos;
void main(){ gl_Position = vec4(in_pos, 0.0, 1.0); }
"""

COMMON = """
#version 330
uniform vec2 uRes;
uniform float uTime;
uniform int uFrame;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), u.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i=0;i<5;i++){ s += a*vnoise(p); p = p*2.03 + vec2(17.1, 9.2); a *= 0.5; } return s; }
vec3 srgb2lin(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045, c)); }
vec3 lin2srgb(vec3 c){ c = max(c, 0.0); return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
"""

# ---------------------------------------------------------------- plate warp (refraction / distortion)
WARP = COMMON + """
uniform sampler2D uPlate;     // sRGB 8-bit plate
uniform vec4 uBlue;           // cx, cy, r, intensity
uniform vec4 uRed;
uniform vec4 uPurple;
uniform float uCharge;        // 0..1
uniform float uCA;            // chromatic aberration strength (px)
uniform vec4 uShock;          // cx, cy, radius, amplitude
uniform float uExposure;
out vec4 fragColor;
vec2 swirl(vec2 p, vec4 o){
  if(o.w <= 0.0) return p;
  vec2 d = p - o.xy; float r = length(d); float R = o.z * 2.6;
  float f = clamp(1.0 - r / R, 0.0, 1.0); f = f*f*(3.0-2.0*f) * smoothstep(o.z*0.6, o.z*1.1, r);
  float ang = min(o.w, 1.0) * f * (0.55 + 0.12*sin(uTime*4.1 - r*0.04));
  float pull = 1.0 + min(o.w, 1.0) * 0.16 * f;            // sample further out -> room pulled inward
  float c = cos(ang), s = sin(ang);
  return o.xy + mat2(c, -s, s, c) * d * pull;
}
vec2 shimmer(vec2 p, vec4 o){
  if(o.w <= 0.0) return p;
  vec2 d = p - o.xy; float r = length(d); float R = o.z * 3.2;
  float f = clamp(1.0 - r / R, 0.0, 1.0);
  vec2 n = vec2(fbm(p*0.018 - d/max(r,1.0)*uTime*2.2 + uTime*0.7), fbm(p*0.018 + 7.3 - d/max(r,1.0)*uTime*2.2)) - 0.5;
  return p + n * 9.0 * f * min(o.w,1.0) + d/max(r,1.0) * 3.0 * f * min(o.w,1.0);   // outward heat push + turbulence
}
vec2 lens(vec2 p, vec4 o, float k){
  if(o.w <= 0.0) return p;
  vec2 d = p - o.xy; float r = length(d); float R = o.z * (2.6 + 1.2*uCharge);
  float f = smoothstep(R, o.z*0.6, r);
  vec2 dir = d / max(r, 1.0);
  float bend = k * min(o.w,1.0) * (0.3 + 0.7*uCharge) * o.z * o.z / max(r, o.z*0.7) * 0.32;
  return p - dir * bend * f;     // gravitational-lens style: samples pulled toward the core
}
vec2 shock(vec2 p){
  if(uShock.w <= 0.0) return p;
  vec2 d = p - uShock.xy; float r = length(d); float w = 70.0 + uShock.z*0.08;
  float x = (r - uShock.z) / w;
  float prof = (abs(x) < 1.0) ? sin(x * 3.14159) * (1.0 - x*x) : 0.0;
  return p - d/max(r,1.0) * prof * uShock.w;
}
vec3 samplePlate(vec2 p){ p = clamp(p, vec2(0.5), uRes - 0.5); return srgb2lin(texture(uPlate, p / uRes).rgb); }
void main(){
  vec2 p = gl_FragCoord.xy;
  vec2 q = shock(shimmer(swirl(p, uBlue), uRed));
  vec3 col;
  if(uPurple.w > 0.0){
    vec2 dR = lens(q, uPurple, 1.0 + uCA*0.004), dG = lens(q, uPurple, 1.0), dB = lens(q, uPurple, 1.0 - uCA*0.004);
    vec2 dir = normalize(q - uPurple.xy + 1e-3);
    float caf = uCA * smoothstep(uPurple.z*4.0, uPurple.z*0.8, length(q - uPurple.xy));
    col = vec3(samplePlate(dR + dir*caf).r, samplePlate(dG).g, samplePlate(dB - dir*caf).b);
  } else col = samplePlate(q);
  fragColor = vec4(col * uExposure, 1.0);
}
"""

# ---------------------------------------------------------------- analytic orbs (emit rgb + absorb a)
ORBS = COMMON + """
uniform vec4 uBlue;    // cx, cy, r, intensity
uniform vec4 uRed;
uniform vec4 uPurple;
uniform float uCharge;
uniform float uPulse;  // RMS drive 0..1.5
uniform vec4 uPinch;   // cx, cy, radius, intensity  (fusion flash)
uniform vec4 uBurst;   // cx, cy, radius, intensity  (blast core glow)
out vec4 fragColor;
void blueOrb(vec2 p, vec4 o, inout vec3 e, inout float a){
  if(o.w <= 0.0) return;
  vec2 d = p - o.xy; float r = length(d) / o.z; float ang = atan(d.y, d.x);
  float sw = fbm(vec2(ang*2.0/3.14159*3.0 + 2.2/max(r,0.15) + uTime*3.5, r*3.0 - uTime*1.2));   // inward spiral texture
  float body = smoothstep(1.05, 0.55, r);
  vec3 cobalt = vec3(0.04, 0.22, 1.0);
  vec3 deep = vec3(0.01, 0.06, 0.55);
  e += mix(deep, cobalt, sw) * body * (0.9 + 1.4*sw*sw) * o.w;
  e += vec3(0.75, 0.88, 1.0) * exp(-pow(r/0.17, 2.0)) * 7.0 * o.w;          // white-hot centre
  e += cobalt * exp(-pow(r/0.42, 2.0)) * 1.2 * o.w;
  e += cobalt * exp(-pow((r-0.98)/0.12, 2.0)) * 1.1 * o.w;                  // rim
  e += vec3(0.04, 0.2, 1.0) * 0.55 / (1.0 + pow(r*1.5, 2.8)) * o.w;         // halo
  a = max(a, 0.0);
}
void redOrb(vec2 p, vec4 o, inout vec3 e){
  if(o.w <= 0.0) return;
  vec2 d = p - o.xy; float r = length(d) / o.z; float ang = atan(d.y, d.x);
  float fl = fbm(vec2(ang*3.0, r*3.5 - uTime*4.0));                        // outward flowing flames
  float body = smoothstep(1.05 + 0.35*fl, 0.5, r);
  vec3 crimson = vec3(1.0, 0.035, 0.05);
  vec3 dark = vec3(0.45, 0.0, 0.02);
  e += mix(dark, crimson, fl) * body * (0.9 + 1.5*fl*fl) * o.w;
  e += vec3(1.0, 0.75, 0.6) * exp(-pow(r/0.17, 2.0)) * 7.0 * o.w;
  e += crimson * exp(-pow(r/0.42, 2.0)) * 1.2 * o.w;
  e += crimson * exp(-pow((r-0.98)/0.14, 2.0)) * 1.0 * o.w;
  e += vec3(1.0, 0.04, 0.03) * 0.55 / (1.0 + pow(r*1.5, 2.8)) * o.w;
}
void purpleOrb(vec2 p, vec4 o, inout vec3 e, inout float a){
  if(o.w <= 0.0) return;
  vec2 d = p - o.xy; float r = length(d) / o.z; float ang = atan(d.y, d.x);
  float turb = fbm(vec2(ang*2.5 + uTime*2.0, r*4.0 - uTime*3.0 - uCharge*4.0));
  vec3 violet = vec3(0.50, 0.07, 1.0);
  float pulse = 1.0 + 0.35*uPulse;
  e += vec3(0.95, 0.88, 1.0) * exp(-pow(r/0.22, 2.0)) * (6.0 + 4.0*uCharge) * pulse * o.w;   // near-white centre
  float core = smoothstep(0.74, 0.2, r);
  e += mix(vec3(0.22, 0.02, 0.6), violet, turb) * core * (1.2 + 1.2*turb) * pulse * o.w;
  // black inner rim (absorbing band) between core and the outer violet aura
  float rim = exp(-pow((r - 0.84)/0.075, 2.0));
  a = max(a, rim * 0.93 * min(o.w, 1.0));
  float aura = smoothstep(1.5 + 0.5*turb, 0.95, r) * smoothstep(0.9, 1.0, r);
  e += violet * aura * (0.8 + 2.2*turb*turb) * pulse * o.w;
  e += vec3(0.38, 0.04, 1.0) * 0.6 / (1.0 + pow(r*1.2, 2.6)) * pulse * o.w;
}
void main(){
  vec2 p = gl_FragCoord.xy;
  vec3 e = vec3(0.0); float a = 0.0;
  blueOrb(p, uBlue, e, a);
  redOrb(p, uRed, e);
  purpleOrb(p, uPurple, e, a);
  if(uPinch.w > 0.0){
    float r = length(p - uPinch.xy) / uPinch.z;
    e += vec3(1.0, 0.95, 1.0) * (exp(-r*r*3.0) * 30.0 + exp(-pow((r-1.2)/0.08, 2.0)) * 6.0) * uPinch.w;
  }
  if(uBurst.w > 0.0){
    float r = length(p - uBurst.xy) / uBurst.z;
    e += vec3(0.75, 0.4, 1.0) * exp(-r*r) * 3.0 * uBurst.w + vec3(0.45, 0.05, 1.0) * 0.8 / (1.0 + r*r*3.0) * uBurst.w;
  }
  fragColor = vec4(e, a);
}
"""

# ---------------------------------------------------------------- composite to linear HDR
COMPOSITE = COMMON + """
uniform sampler2D uWarped;   // linear plate (already exposure-scaled)
uniform sampler2D uOrbs;     // emit rgb, absorb a
uniform sampler2D uCpu;      // emit rgb, absorb a (lightning, particles, shards)
uniform sampler2D uHand;     // feathered hand mask
uniform vec4 uL0; uniform vec3 uC0;   // spill lights: cx, cy, radius, intensity ; colour
uniform vec4 uL1; uniform vec3 uC1;
uniform vec4 uRing;          // shockwave rim light: cx, cy, radius, intensity
out vec4 fragColor;
vec3 spill(vec2 p, vec4 L, vec3 C, float hand){
  if(L.w <= 0.0) return vec3(0.0);
  float r = length(p - L.xy) / L.z;
  float onHand = hand * 1.0 / (1.0 + pow(r/2.2, 2.0));
  float room = 0.18 / (1.0 + pow(r/4.5, 2.0));
  return C * L.w * (onHand * 2.2 + room);
}
void main(){
  vec2 p = gl_FragCoord.xy; vec2 uv = p / uRes;
  vec3 plate = texture(uWarped, uv).rgb;
  vec4 o = texture(uOrbs, uv); vec4 c = texture(uCpu, uv);
  float hand = texture(uHand, uv).r;
  vec3 light = spill(p, uL0, uC0, hand) + spill(p, uL1, uC1, hand);
  vec3 lit = plate * (1.0 + light);
  float keep = (1.0 - o.a) * (1.0 - c.a);
  vec3 col = lit * keep + o.rgb * (1.0 - c.a) + c.rgb;
  if(uRing.w > 0.0){
    float r = length(p - uRing.xy);
    col += vec3(0.6, 0.3, 1.0) * exp(-pow((r - uRing.z)/22.0, 2.0)) * uRing.w;
  }
  fragColor = vec4(col, 1.0);
}
"""

# ---------------------------------------------------------------- bloom: threshold + dual Kawase
THRESH = COMMON + """
uniform sampler2D uSrc; uniform float uThr; uniform float uKnee;
out vec4 fragColor;
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 t = 1.0 / uRes;
  vec3 c = (texture(uSrc, uv + vec2(-0.5,-0.5)*t).rgb + texture(uSrc, uv + vec2(0.5,-0.5)*t).rgb +
            texture(uSrc, uv + vec2(-0.5,0.5)*t).rgb + texture(uSrc, uv + vec2(0.5,0.5)*t).rgb) * 0.25;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThr + uKnee, 0.0, 2.0*uKnee); soft = soft*soft / (4.0*uKnee + 1e-4);
  float w = max(soft, br - uThr) / max(br, 1e-4);
  fragColor = vec4(c * w, 1.0);
}
"""
KAWASE_DOWN = COMMON + """
uniform sampler2D uSrc; uniform vec2 uSrcRes;
out vec4 fragColor;
void main(){
  vec2 uv = gl_FragCoord.xy / uRes; vec2 h = 0.5 / uSrcRes;
  vec3 s = texture(uSrc, uv).rgb * 4.0;
  s += texture(uSrc, uv - h).rgb; s += texture(uSrc, uv + h).rgb;
  s += texture(uSrc, uv + vec2(h.x, -h.y)).rgb; s += texture(uSrc, uv - vec2(h.x, -h.y)).rgb;
  fragColor = vec4(s / 8.0, 1.0);
}
"""
KAWASE_UP = COMMON + """
uniform sampler2D uSrc; uniform vec2 uSrcRes; uniform sampler2D uAdd; uniform float uHasAdd;
out vec4 fragColor;
void main(){
  vec2 uv = gl_FragCoord.xy / uRes; vec2 h = 0.5 / uSrcRes;
  vec3 s = texture(uSrc, uv + vec2(-h.x*2.0, 0.0)).rgb;
  s += texture(uSrc, uv + vec2(-h.x, h.y)).rgb * 2.0;
  s += texture(uSrc, uv + vec2(0.0, h.y*2.0)).rgb;
  s += texture(uSrc, uv + vec2(h.x, h.y)).rgb * 2.0;
  s += texture(uSrc, uv + vec2(h.x*2.0, 0.0)).rgb;
  s += texture(uSrc, uv + vec2(h.x, -h.y)).rgb * 2.0;
  s += texture(uSrc, uv + vec2(0.0, -h.y*2.0)).rgb;
  s += texture(uSrc, uv + vec2(-h.x, -h.y)).rgb * 2.0;
  vec3 c = s / 12.0;
  if(uHasAdd > 0.5) c += texture(uAdd, uv).rgb;
  fragColor = vec4(c, 1.0);
}
"""

# ---------------------------------------------------------------- directional (radial) motion blur of a layer
RADIAL = COMMON + """
uniform sampler2D uSrc; uniform vec2 uCenter; uniform float uAmount;
out vec4 fragColor;
void main(){
  vec2 p = gl_FragCoord.xy;
  vec2 d = p - uCenter;
  vec4 acc = vec4(0.0); float wsum = 0.0;
  for(int i = 0; i < 16; i++){
    float t = float(i) / 15.0;
    vec2 q = uCenter + d * (1.0 - uAmount * t);
    float w = 1.0 - 0.6*t;
    acc += texture(uSrc, q / uRes) * w; wsum += w;
  }
  fragColor = acc / wsum;
}
"""

# ---------------------------------------------------------------- final: tonemap, grade, grain, flash / impact frames
FINAL = COMMON + """
uniform sampler2D uHdr; uniform sampler2D uBloom; uniform sampler2D uOrbs; uniform sampler2D uCpu; uniform sampler2D uWarped;
uniform float uBloomStr;
uniform float uPurpleGrade;   // 0..1 after the merge
uniform float uFlash;         // white flash amount
uniform float uImpact;        // 1 on inverted impact frames
uniform float uGrain;         // grain sigma (display units)
uniform int uMode;            // 0 = full composite, 1 = effects-only RGBA overlay
out vec4 fragColor;
float shoulder(float x){ float k = 0.72; return x < k ? x : k + (1.0 - k) * (1.0 - exp(-(x - k) / (1.0 - k))); }
vec3 tonemap(vec3 c){
  float m = max(c.r, max(c.g, c.b));
  if(m <= 1e-6) return vec3(0.0);
  vec3 t = c * (shoulder(m) / m);
  float wh = smoothstep(2.5, 14.0, m);                  // white-hot: only very hot energy desaturates to white
  return mix(t, vec3(shoulder(luma(c)*1.2 + 0.25*m)), wh * 0.8);
}
float gauss(vec2 p, float seed){ // approx gaussian from 4 hashes, deterministic
  float s = 0.0; for(int i=0;i<4;i++) s += hash12(p + vec2(float(i)*31.7 + seed*7.13, seed*3.1 + float(i)*11.3));
  return (s - 2.0) * 1.732;
}
void main(){
  vec2 p = gl_FragCoord.xy; vec2 uv = p / uRes;
  vec3 hdr = texture(uHdr, uv).rgb;
  vec3 bloom = texture(uBloom, uv).rgb * uBloomStr;
  vec4 o = texture(uOrbs, uv); vec4 c = texture(uCpu, uv);
  vec3 fx = o.rgb + c.rgb + bloom;
  float g = gauss(floor(p), float(uFrame));
  if(uMode == 1){
    vec3 t = tonemap(fx);
    float ae = clamp(max(t.r, max(t.g, t.b)), 0.0, 1.0);
    float ab = 1.0 - (1.0 - o.a) * (1.0 - c.a);
    float A = 1.0 - (1.0 - ae) * (1.0 - ab);
    vec3 col = t / max(A, 1e-4);
    col = lin2srgb(col) + g * uGrain * clamp(ae * 3.0, 0.0, 1.0);
    if(uImpact > 0.5 || uFlash > 0.0){ fragColor = vec4(0.0); }  // filled on CPU for these frames
    else fragColor = vec4(clamp(col, 0.0, 1.0), clamp(A, 0.0, 1.0));
    return;
  }
  vec3 col = tonemap(hdr + bloom);
  vec3 s = lin2srgb(col);
  float L = luma(s);
  // grade: cooler shadows, purple-tinted highlights after the merge
  s += vec3(-0.018, 0.0, 0.028) * pow(1.0 - L, 2.0);
  s += vec3(0.035, -0.012, 0.055) * pow(L, 2.0) * uPurpleGrade;
  // matching grain on the effects (weighted by how much of the pixel is effect)
  float fxl = luma(tonemap(fx));
  float w = clamp(fxl / (fxl + luma(col) * 0.35 + 0.03), 0.0, 1.0);
  s += g * uGrain * w;
  if(uImpact > 0.5){
    vec3 base = lin2srgb(texture(uWarped, uv).rgb * 1.15);
    float lumI = luma(base) * (1.0 - 0.9*c.a) + 0.35*clamp(luma(c.rgb), 0.0, 1.0);
    float Li = 1.0 - smoothstep(0.22, 0.5, lumI);        // inverted, hard anime contrast
    vec3 duo = mix(vec3(0.0), vec3(0.62, 0.22, 1.0), smoothstep(0.15, 0.6, Li));
    duo = mix(duo, vec3(1.0, 0.92, 1.0), smoothstep(0.75, 0.98, Li));
    s = duo;
  }
  s = mix(s, vec3(1.0, 0.99, 1.0), uFlash);
  fragColor = vec4(clamp(s, 0.0, 1.0), 1.0);
}
"""
