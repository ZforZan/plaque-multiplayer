/* ------------------------------------------------------------------
   shaders.js
   The WebGL2 part of the game: GLSL code that runs on the graphics card.

   1. Noise functions.
   2. "Bake" shaders that paint every texture once, while loading.
      The game has no image files. All surfaces are drawn by this code.
   3. The lighting shared by everything inside the artery.
   4. One small vertex and fragment shader for each kind of surface.
------------------------------------------------------------------- */
import { TAU, clamp } from "/shared/numbers.js";
import { $ } from "./base.js";
import { Shared } from "./materials.js";

export const GLSL = {};

/* ---------- 1. Noise. It repeats, so the textures tile without seams. ---------- */
GLSL.noise = /* glsl */`
  uvec3 pcg3d(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return v;
  }
  vec3 hash3(ivec2 p, int seed) {
    uvec3 h = pcg3d(uvec3(uint(p.x), uint(p.y), uint(seed)));
    return vec3(h & 0x00ffffffu) / 16777216.0;
  }
  ivec2 wrapCell(ivec2 p, ivec2 per) { return ((p % per) + per) % per; }

  float gnoise(vec2 x, ivec2 per, int seed) {
    ivec2 i = ivec2(floor(x)); vec2 f = fract(x);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 a = hash3(wrapCell(i, per), seed).xy * 2.0 - 1.0;
    vec2 b = hash3(wrapCell(i + ivec2(1, 0), per), seed).xy * 2.0 - 1.0;
    vec2 c = hash3(wrapCell(i + ivec2(0, 1), per), seed).xy * 2.0 - 1.0;
    vec2 d = hash3(wrapCell(i + ivec2(1, 1), per), seed).xy * 2.0 - 1.0;
    return mix(mix(dot(a, f), dot(b, f - vec2(1, 0)), u.x),
               mix(dot(c, f - vec2(0, 1)), dot(d, f - vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 x, ivec2 per, int octaves, int seed) {
    float a = 0.5, s = 0.0;
    for (int k = 0; k < octaves; k++) {
      s += a * gnoise(x, per, seed + k); x *= 2.0; per *= 2; a *= 0.5;
    }
    return s;
  }
  /* x: distance to the nearest cell centre, y: distance to the cell border, z: random id */
  vec3 voronoi(vec2 x, ivec2 per, int seed) {
    ivec2 n = ivec2(floor(x)); vec2 f = fract(x);
    ivec2 mg = ivec2(0); vec2 mr = vec2(0.0); float md = 8.0, id = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      ivec2 g = ivec2(i, j); vec3 h = hash3(wrapCell(n + g, per), seed);
      vec2 r = vec2(g) + h.xy - f; float d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; id = h.z; }
    }
    float bd = 8.0;
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
      ivec2 g = mg + ivec2(i, j);
      vec2 r = vec2(g) + hash3(wrapCell(n + g, per), seed).xy - f;
      if (dot(mr - r, mr - r) > 0.00001) bd = min(bd, dot(0.5 * (mr + r), normalize(r - mr)));
    }
    return vec3(sqrt(md), bd, id);
  }
  /* Soft round bumps that melt into each other. 1 on top, about 0 in the creases. */
  float bumps(vec2 x, ivec2 per, int seed, float melt) {
    ivec2 n = ivec2(floor(x)); vec2 f = fract(x);
    float sum = 0.0;
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
      ivec2 g = ivec2(i, j); vec3 h = hash3(wrapCell(n + g, per), seed);
      vec2 r = vec2(g) + h.xy - f;
      sum += exp(-melt * dot(r, r) * (0.75 + 0.6 * h.z));
    }
    return clamp(1.0 + log(sum) / melt * 1.35, 0.0, 1.0);
  }
`;

/* ---------- 2. Texture painting ---------- */
GLSL.bakeVertex = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

/* Pass 1: a painting. Colour goes in rgb and height goes in alpha. */
GLSL.bakeMain = /* glsl */`
  varying vec2 vUv;
  void main() { float h = height(vUv); gl_FragColor = vec4(albedo(vUv, h), h); }
`;

/* Pass 2: a plain copy into a texture that is fast to read. */
GLSL.bakeCopy = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D uFrom;
  void main() { gl_FragColor = clamp(texture2D(uFrom, vUv), 0.0, 1.0); }
`;

/* Pass 3: the slope of the height, stored as a normal map. */
GLSL.bakeBump = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D uFrom;
  uniform float uSize, uBump;
  void main() {
    vec2 e = vec2(1.0 / uSize, 0.0);
    float dx = texture2D(uFrom, vUv + e.xy).a - texture2D(uFrom, vUv - e.xy).a;
    float dy = texture2D(uFrom, vUv + e.yx).a - texture2D(uFrom, vUv - e.yx).a;
    gl_FragColor = vec4(normalize(vec3(-vec2(dx, dy) * 0.5 * uSize * uBump, 1.0)) * 0.5 + 0.5, 1.0);
  }
`;

/* The artery lining: long wet folds. On top of them is a faint pattern of
   endothelial cells, which are long and thin and line up with the flow. */
GLSL.paintWall = /* glsl */`
  vec3 cells(vec2 uv) {
    vec2 w = vec2(gnoise(uv * 8.0, ivec2(8), 41), gnoise(uv * 8.0, ivec2(8), 47)) * 0.035;
    return voronoi((uv + w) * vec2(34.0, 12.0), ivec2(34, 12), 5);
  }
  float folds(vec2 uv) {
    vec2 w = vec2(fbm(uv * vec2(3.0, 2.0), ivec2(3, 2), 3, 7), 0.0) * 0.16;
    float a = fbm((uv + w) * vec2(6.0, 1.0), ivec2(6, 1), 5, 11);
    float b = 1.0 - abs(fbm((uv + w) * vec2(11.0, 2.0), ivec2(11, 2), 4, 23)) * 4.2;
    return clamp(0.46 + a * 0.66 + b * 0.24, 0.0, 1.0);
  }
  float height(vec2 uv) {
    vec3 c = cells(uv);
    return folds(uv) * 0.86 + smoothstep(0.0, 0.22, c.y) * 0.016 + exp(-c.x * c.x * 14.0) * 0.016;
  }
  vec3 albedo(vec2 uv, float h) {
    vec3 c = cells(uv);
    float f = folds(uv), t = fbm(uv * 5.0 + 2.0, ivec2(5), 4, 33);
    vec3 deep = vec3(0.070, 0.006, 0.010), mid = vec3(0.250, 0.030, 0.028), high = vec3(0.480, 0.128, 0.098);
    vec3 col = mix(deep, mid, smoothstep(0.20, 0.62, f));
    col = mix(col, high, smoothstep(0.55, 0.98, f) * 0.75);
    col = mix(col, vec3(0.210, 0.020, 0.052), smoothstep(0.05, 0.35, t) * 0.55);
    col *= 0.86 + 0.14 * smoothstep(0.0, 0.18, c.y);
    float vessel = 1.0 - smoothstep(0.0, 0.020, abs(fbm(uv * vec2(4.0, 3.0) + 7.0, ivec2(4, 3), 5, 37)));
    return mix(col, vec3(0.40, 0.020, 0.030), vessel * 0.40);
  }
`;

/* The fatty plaque: soft yellow lumps in three sizes. */
GLSL.paintPlaque = /* glsl */`
  vec2 melt(vec2 uv) {
    return uv + vec2(fbm(uv * 4.0, ivec2(4), 3, 3), fbm(uv * 4.0, ivec2(4), 3, 9)) * 0.10;
  }
  float height(vec2 uv) {
    vec2 q = melt(uv);
    float big = bumps(q * 5.0, ivec2(5), 61, 5.0);
    float mid = bumps(q * 11.0, ivec2(11), 67, 6.0);
    float small = bumps(uv * 27.0, ivec2(27), 73, 6.0);
    float wrinkle = 1.0 - abs(fbm(q * vec2(7.0, 12.0), ivec2(7, 12), 3, 79)) * 3.6;
    return clamp(big * 0.50 + mid * 0.27 + small * 0.07 + wrinkle * 0.14, 0.0, 1.0);
  }
  vec3 albedo(vec2 uv, float h) {
    float t = fbm(uv * 3.0, ivec2(3), 4, 83);
    vec3 shade = vec3(0.330, 0.095, 0.006), body = vec3(0.800, 0.415, 0.022), light = vec3(1.000, 0.715, 0.130);
    vec3 col = mix(shade, body, smoothstep(0.18, 0.60, h));
    col = mix(col, light, smoothstep(0.55, 0.95, h + t * 0.30));
    float vein = 1.0 - smoothstep(0.0, 0.024, abs(fbm(uv * 4.0 + 4.0, ivec2(4), 5, 91)));
    return mix(col, vec3(0.52, 0.085, 0.040), vein * 0.38);
  }
`;

/* The clot: a red net of rounded ropes around dark holes. */
GLSL.paintClot = /* glsl */`
  vec2 bend(vec2 uv) {
    return uv + vec2(gnoise(uv * 7.0, ivec2(7), 13), gnoise(uv * 7.0, ivec2(7), 17)) * 0.055;
  }
  float rope(float d, float w) { float x = clamp(d / w, 0.0, 1.0); return sqrt(1.0 - x * x); }
  float height(vec2 uv) {
    vec2 q = bend(uv);
    float a = rope(voronoi(q * 7.0, ivec2(7), 101).y, 0.33);
    float b = rope(voronoi(q * 16.0, ivec2(16), 107).y, 0.22) * 0.50;
    float knots = bumps(q * 23.0, ivec2(23), 109, 6.0) * 0.16;
    float m = max(a, b);
    return clamp(m * 0.80 + knots * m + 0.02, 0.0, 1.0);
  }
  vec3 albedo(vec2 uv, float h) {
    float t = fbm(uv * 6.0, ivec2(6), 3, 127);
    vec3 col = mix(vec3(0.010, 0.0008, 0.002), vec3(0.170, 0.012, 0.016), smoothstep(0.08, 0.60, h));
    col = mix(col, vec3(0.360, 0.046, 0.036), smoothstep(0.55, 1.0, h));
    return col * (0.90 + t * 0.9);
  }
`;

/* Helper texture. r: soft noise, g: crack lines, b: fine crack lines, a: cloudy noise. */
GLSL.paintNoise = /* glsl */`
  float height(vec2 uv) { return 0.5 + fbm(uv * 4.0, ivec2(4), 5, 131); }
  vec3 albedo(vec2 uv, float h) {
    vec2 w = vec2(gnoise(uv * 9.0, ivec2(9), 137), gnoise(uv * 9.0, ivec2(9), 139)) * 0.06;
    return vec3(0.5 + fbm(uv * 12.0, ivec2(12), 4, 149),
                clamp(voronoi((uv + w) * 6.0, ivec2(6), 151).y * 2.0, 0.0, 1.0),
                clamp(voronoi((uv + w) * 15.0, ivec2(15), 157).y * 2.0, 0.0, 1.0));
  }
`;

/* ---------- 3. Shared lighting ---------- */
GLSL.light = /* glsl */`
  uniform vec3 uLamp;          // soft light carried by the Angel cell
  uniform float uLampPower;
  uniform vec3 uFlashPos;      // one moving light for shots, bursts and the halo
  uniform vec3 uFlashColor;
  uniform vec3 uFlow;          // direction of the blood flow near the camera
  uniform vec3 uFogBright;     // colour of the distance looking upstream
  uniform vec3 uFogDark;       // colour of the distance looking downstream
  uniform float uFog, uDim, uFade, uTime, uSurge, uWaveS;

  float arrivingWave(float s) { float d = (s - uWaveS) / 13.0; return exp(-d * d); }

  vec3 lit(vec3 albedo, vec3 N, vec3 P, float gloss, float wet, float soft) {
    vec3 toEye = cameraPosition - P;
    float dist = length(toEye);
    vec3 V = toEye / max(dist, 0.001);

    /* 1. The Angel cell's own lamp, a little above and beside the camera. */
    vec3 toLamp = uLamp - P;
    float lampDist = length(toLamp);
    vec3 L = toLamp / max(lampDist, 0.001);
    float reach = uLampPower / (1.25 + lampDist * lampDist * 0.0080);
    float diffuse = max(0.0, (dot(N, L) + soft) / (1.0 + soft));
    vec3 H = normalize(L + V);
    float shine = pow(max(dot(N, H), 0.0), gloss) * wet * reach;

    /* 2. Warm light that comes down the artery and rakes across the folds. */
    float along = -dot(N, uFlow);
    float rake = smoothstep(-0.30, 0.85, along);
    vec3 half2 = V - uFlow;
    float len2 = length(half2);
    float shine2 = pow(max(dot(N, half2 / max(len2, 0.05)), 0.0), gloss * 0.7) * wet * smoothstep(0.25, 1.1, len2) / (1.0 + dist * 0.05);

    /* 3. Light that leaks through thin wet edges. */
    float edge = pow(1.0 - max(dot(N, V), 0.0), 3.0);

    vec3 col = albedo * (vec3(0.120, 0.032, 0.036)
             + vec3(1.0, 0.50, 0.32) * rake * 0.52
             + vec3(1.0, 0.88, 0.76) * diffuse * reach * 1.45);
    col += vec3(1.0, 0.80, 0.66) * (shine * 0.85 + shine2 * 0.30);
    col += albedo * vec3(1.0, 0.30, 0.20) * edge * 0.60;

    vec3 toFlash = uFlashPos - P;
    float fd = dot(toFlash, toFlash);
    float fn = max(0.0, (dot(N, toFlash) * inversesqrt(fd + 0.01) + 0.4) / 1.4);
    col += (albedo + 0.02) * uFlashColor * fn / (1.0 + fd * 0.035);
    return col;
  }

  vec3 distanceFog(vec3 col, vec3 P, float amount) {
    vec3 d = P - cameraPosition;
    float dist = length(d);
    float up = 0.5 - 0.5 * dot(d / max(dist, 0.001), uFlow);
    vec3 fog = mix(uFogDark, uFogBright, smoothstep(0.15, 1.0, up));
    float f = 1.0 - exp(-pow(dist * uFog, 1.7));
    return mix(col, fog, f * amount);
  }

  /* Danger zone and knock-out look: lose colour and get darker. */
  vec3 grade(vec3 col) {
    float grey = dot(col, vec3(0.35, 0.5, 0.15));
    return mix(col, vec3(grey) * vec3(1.04, 0.94, 0.96), uFade) * uDim;
  }
`;

GLSL.output = /* glsl */`
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
`;

/* ---------- 4. Surfaces ---------- */

/* Everything attached to the artery stores its centre line, its direction
   from that line and its distance along the artery. The shader rebuilds the
   position, so the whole tube can beat and widen without touching the CPU. */
GLSL.tubeHead = /* glsl */`
  attribute vec3 aCenter, aDir, aTan;
  attribute vec2 aRs;          // x: artery radius, y: distance along the artery
  uniform float uWiden, uWaveS;
  varying vec3 vP, vN, vT, vU;
  varying vec2 vUv, vTube;
  float beat(float s) { float d = (s - uWaveS) / 13.0; return exp(-d * d); }
  void placeOnTube(float rho, float dRhoS, float dRhoT) {
    vec3 around = cross(aTan, aDir);
    vec3 p = aCenter + aDir * rho;
    vP = p;
    vT = aTan; vU = around;
    vN = normalize(-aDir + aTan * dRhoS + around * dRhoT);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

GLSL.wallVertex = GLSL.tubeHead + /* glsl */`
  uniform sampler2D uMap;
  float fold(vec2 q) { return (textureLod(uMap, q * vec2(0.5, 0.25) + 0.37, 3.0).a - 0.45) * 2.6; }
  void main() {
    vUv = uv; vTube = aRs.yx;
    float R = aRs.x * (1.0 + uWiden + 0.022 * beat(aRs.y));
    vec2 e = vec2(0.10, 0.0);
    float du = (fold(uv + e.xy) - fold(uv - e.xy)) / (0.2 * 12.56);
    float dv = (fold(uv + e.yx) - fold(uv - e.yx)) / (0.2 * 12.60);
    placeOnTube(R - max(fold(uv), -0.4), -dv, -du);
  }
`;
GLSL.wallFragment = GLSL.light + /* glsl */`
  uniform sampler2D uMap, uNormal;
  varying vec3 vP, vN, vT, vU;
  varying vec2 vUv, vTube;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    vec3 n = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
    float big = texture2D(uMap, vUv * vec2(0.5, 0.25) + 0.37).a;
    vec3 N = normalize(vU * n.x + vT * n.y + vN * n.z);
    vec3 albedo = tex.rgb * (0.50 + 1.05 * big);
    vec3 col = lit(albedo, N, vP, 52.0, 0.10 + 0.34 * tex.a, 0.30);
    col += albedo * vec3(1.0, 0.25, 0.18) * arrivingWave(vTube.x) * 0.70;
    gl_FragColor = vec4(grade(distanceFog(col, vP, 1.0)), 1.0);
    ${GLSL.output}
  }
`;

/* Shape of the plaque. The same formula is in artery.js for collisions. */
GLSL.plaqueShape = /* glsl */`
  uniform float uPlaqueS, uPlaqueLength, uPlaqueWidth, uPlaqueHeight, uTear, uLift;
  uniform sampler2D uMap, uNoise;
  attribute float aAngle;      // angle measured from the middle of the plaque
  varying float vTear, vBody;
  vec2 plaqueUv(float s, float a) { return vec2(a * 0.62, s * 0.060); }
  float tearShape(float s, float a) {
    float n = textureLod(uNoise, vec2(a * 0.5, s * 0.045), 0.0).r - 0.5;
    vec2 q = vec2((s - uPlaqueS - 3.5) / 9.0, (a + 0.05) / 0.46);
    return 1.0 - smoothstep(0.35, 1.0, length(q) + n * 0.7);
  }
  float body(float s, float a) {
    return (1.0 - smoothstep(0.30, 1.0, abs(s - uPlaqueS) / uPlaqueLength)) *
           (1.0 - smoothstep(0.22, 1.0, abs(a) / uPlaqueWidth));
  }
  float rise(float s, float a) {
    float b = body(s, a);
    float lump = textureLod(uMap, plaqueUv(s, a), 1.0).a;
    float h = uPlaqueHeight * b * (0.58 + 0.72 * lump);
    float t = tearShape(s, a) * uTear;
    h -= t * uPlaqueHeight * 0.78;
    h += uLift * (1.0 + 7.0 * uTear * smoothstep(0.02, 0.4, t) * (1.0 - smoothstep(0.4, 0.8, t)));
    return h - 0.5;
  }
`;
GLSL.plaqueVertex = GLSL.tubeHead + GLSL.plaqueShape + /* glsl */`
  void main() {
    float s = aRs.y, e = 0.35;
    float R = aRs.x * (1.0 + uWiden + 0.022 * beat(s));
    float h = rise(s, aAngle);
    float ds = (rise(s + e, aAngle) - rise(s - e, aAngle)) / (2.0 * e);
    float da = (rise(s, aAngle + e / R) - rise(s, aAngle - e / R)) / (2.0 * e);
    vUv = plaqueUv(s, aAngle);
    vTear = tearShape(s, aAngle) * uTear;
    vBody = body(s, aAngle);
    vTube = vec2(s, aAngle);
    placeOnTube(R - h, -ds, -da);
  }
`;
GLSL.plaqueFragment = GLSL.light + /* glsl */`
  uniform sampler2D uMap, uNormal, uNoise;
  varying vec3 vP, vN, vT, vU;
  varying vec2 vUv, vTube;
  varying float vTear, vBody;
  void main() {
    vec4 tex = texture2D(uMap, vUv);
    vec3 n = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
    vec3 N = normalize(vU * n.x + vT * n.y + vN * n.z);
    float wound = smoothstep(0.10, 0.55, vTear);
    vec3 albedo = tex.rgb;
    float seep = smoothstep(0.30, 0.02, vBody + (tex.a - 0.5) * 0.18);
    albedo = mix(albedo, vec3(0.260, 0.030, 0.022), seep * 0.92);
    albedo = mix(albedo, mix(vec3(0.74, 0.30, 0.05), vec3(0.34, 0.03, 0.02), tex.a), wound);
    vec3 col = lit(albedo, N, vP, 64.0, 0.10 + 0.42 * tex.a, 0.50);
    col += albedo * vec3(1.0, 0.45, 0.2) * arrivingWave(vTube.x) * 0.35;
    gl_FragColor = vec4(grade(distanceFog(col, vP, 0.92)), 1.0);
    ${GLSL.output}
  }
`;

/* The fibrous cap: a thin skin over the plaque. It cracks as Cap Strength falls. */
GLSL.capFragment = GLSL.light + /* glsl */`
  uniform sampler2D uNoise;
  uniform float uCap, uBite, uHalo;
  varying vec3 vP, vN, vT, vU;
  varying vec2 vUv, vTube;
  varying float vTear, vBody;
  void main() {
    if (vBody < 0.02 || vTear > 0.30) discard;
    vec4 n1 = texture2D(uNoise, vUv * 1.15), n2 = texture2D(uNoise, vUv * 2.3 + 0.4);
    float weak = 1.0 - uCap;
    float spread = smoothstep(1.0 - weak * 1.25, 1.12 - weak * 1.1, n2.a * 0.55 + vBody * 0.5);
    float wide = mix(0.015, 0.17, weak) * spread;
    float crack = (1.0 - smoothstep(wide * 0.45, wide + 0.02, n1.g)) * spread;
    float fine = (1.0 - smoothstep(wide * 0.5, wide * 0.9 + 0.02, n1.b)) * spread * smoothstep(0.25, 0.7, weak);
    crack = clamp(crack + fine * 0.8, 0.0, 1.0);

    vec3 V = normalize(cameraPosition - vP);
    float edge = pow(1.0 - abs(dot(vN, V)), 2.5);
    vec3 skin = lit(vec3(0.70, 0.42, 0.33), vN, vP, 110.0, 0.80, 0.5);
    float alpha = (0.09 + edge * 0.50) * smoothstep(0.02, 0.22, vBody) * (0.45 + 0.55 * uCap);

    vec3 hot = mix(vec3(0.42, 0.02, 0.01), vec3(1.35, 0.24, 0.05), uBite * 0.8 + 0.2 * uSurge);
    vec3 col = mix(skin, hot, crack);
    alpha = max(alpha, crack * 0.95);

    /* Halo Guard: a sheet of gold light over the cap */
    float ring = 0.5 + 0.5 * sin(length(vTube - vec2(92.0, 0.0)) * 1.1 - uTime * 5.0);
    float grid = smoothstep(0.10, 0.0, n1.g) * 0.8 + ring * 0.35;
    col = mix(col, vec3(2.3, 1.20, 0.16), uHalo * clamp(0.45 + grid * 0.6, 0.0, 1.0));
    alpha = max(alpha, uHalo * clamp(0.16 + 0.55 * grid + edge * 0.6, 0.0, 0.92));

    gl_FragColor = vec4(grade(distanceFog(col, vP, 0.92)), clamp(alpha, 0.0, 1.0));
    ${GLSL.output}
  }
`;

/* The clot. It closes like a ring; uOpen is the radius that is still free. */
GLSL.clotVertex = GLSL.tubeHead + /* glsl */`
  uniform float uClotS, uClotLength, uOpen, uOffset, uOffsetAngle, uGrow;
  uniform sampler2D uMap;
  attribute float aAngle;
  varying float vRing;
  vec2 clotUv(float s, float a) { return vec2(a * ${(6 / TAU).toFixed(6)}, s * 0.078); }
  float ringShape(float s) { return 1.0 - smoothstep(0.26, 1.0, abs(s - uClotS) / uClotLength); }
  float inner(float s, float a, float R) {
    float k = ringShape(s) * uGrow;
    float d = a - uOffsetAngle, side = uOffset * sin(d);
    float open = uOffset * cos(d) + sqrt(max(uOpen * uOpen - side * side, 0.01));
    float lump = textureLod(uMap, clotUv(s, a), 1.5).a;
    return mix(R + 0.6, open, k) - (lump - 0.30) * 1.55 * smoothstep(0.0, 0.3, k) * clamp(uOpen * 0.22, 0.25, 1.0);
  }
  void main() {
    float s = aRs.y, e = 0.4;
    float R = aRs.x * (1.0 + uWiden + 0.022 * beat(s));
    float rho = inner(s, aAngle, R);
    float ds = (inner(s + e, aAngle, R) - inner(s - e, aAngle, R)) / (2.0 * e);
    float ea = e / max(rho, 1.0);
    float da = (inner(s, aAngle + ea, R) - inner(s, aAngle - ea, R)) / (2.0 * e);
    vUv = clotUv(s, aAngle); vTube = vec2(s, aAngle); vRing = ringShape(s) * uGrow;
    placeOnTube(rho, ds, da);
  }
`;
GLSL.clotFragment = GLSL.light + /* glsl */`
  uniform sampler2D uMap, uNormal;
  uniform float uHalo, uHurt;
  varying vec3 vP, vN, vT, vU;
  varying vec2 vUv, vTube;
  varying float vRing;
  void main() {
    if (vRing < 0.004) discard;
    vec4 tex = texture2D(uMap, vUv);
    vec3 n = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
    vec3 N = normalize(vU * n.x + vT * n.y + vN * n.z);
    vec3 col = lit(tex.rgb, N, vP, 60.0, 0.30 * smoothstep(0.45, 1.0, tex.a), 0.18);
    col += tex.rgb * vec3(1.0, 0.2, 0.12) * (arrivingWave(vTube.x) * 0.5 + uHurt * 1.6);
    float sheen = smoothstep(0.35, 0.9, tex.a) * (0.65 + 0.35 * sin(vTube.x * 0.9 + vTube.y * 5.0 - uTime * 4.0));
    col += vec3(1.25, 0.78, 0.22) * sheen * uHalo;
    gl_FragColor = vec4(grade(distanceFog(col, vP, 0.95)), 1.0);
    ${GLSL.output}
  }
`;

/* Loose objects: red cells, calcium, medical tools. */
GLSL.objectVertex = /* glsl */`
  attribute float aTag;
  attribute vec3 color;
  varying vec3 vP, vN, vTint, vLocal;
  varying float vTag;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = m * instanceMatrix;
    #endif
    vec4 w = m * vec4(position, 1.0);
    vP = w.xyz; vN = normalize(mat3(m) * normal);
    vTint = color; vTag = aTag; vLocal = position;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
GLSL.objectFragment = GLSL.light + /* glsl */`
  uniform vec3 uColor;
  uniform float uGloss, uWet, uSoft, uSelf, uAlpha;
  varying vec3 vP, vN, vTint, vLocal;
  varying float vTag;
  void main() {
    vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 albedo = uColor * vTint;
    vec3 col = lit(albedo, N, vP, uGloss, uWet, uSoft) + albedo * uSelf;
    float edge = pow(1.0 - abs(dot(N, normalize(cameraPosition - vP))), 2.0);
    gl_FragColor = vec4(grade(distanceFog(col, vP, 1.0)), mix(uAlpha, 1.0, edge * step(uAlpha, 0.99)));
    ${GLSL.output}
  }
`;

/* Devil cells: a dark body with embers inside and spikes that sway. */
GLSL.devilVertex = /* glsl */`
  attribute float aTag;        // 0 on the body, up to 1 at the tip of a spike
  attribute vec3 aState;       // x: hit flash, y: charging, z: random seed
  uniform float uTime, uSway;
  varying vec3 vP, vN, vState, vLocal;
  varying float vTag;
  void main() {
    vec3 p = position;
    float sway = sin(uTime * 7.0 + aState.z * 40.0 + position.x * 3.0 + position.y * 4.0);
    p += normal * 0.03 * sway * (1.0 - aTag);
    p += vec3(sway, cos(uTime * 6.0 + aState.z * 23.0 + position.z * 4.0), sway * 0.5) * aTag * aTag * uSway;
    p *= 1.0 + aState.y * 0.14 * sin(uTime * 40.0);
    vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
    vP = w.xyz; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vTag = aTag; vState = aState; vLocal = position;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
GLSL.devilFragment = GLSL.light + /* glsl */`
  uniform vec3 uBody, uRim, uEmber;
  varying vec3 vP, vN, vState, vLocal;
  varying float vTag;
  void main() {
    vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
    float edge = 1.0 - max(dot(N, V), 0.0);
    vec3 col = lit(uBody * (1.0 - vTag * 0.6), N, vP, 40.0, 0.35, 0.2);
    float pulse = 0.65 + 0.35 * sin(uTime * 5.0 + vState.z * 30.0);
    float ember = smoothstep(0.55, 0.0, vTag) * (0.35 + 0.65 * smoothstep(0.75, 0.15, edge));
    col += uEmber * ember * (pulse + vState.y * 2.5);
    col += uRim * pow(edge, 2.2) * 1.15;
    col = mix(col, vec3(2.2, 1.8, 1.4), vState.x * 0.6);
    gl_FragColor = vec4(grade(distanceFog(col, vP, 0.72)), 1.0);
    ${GLSL.output}
  }
`;

/* Fibrin strands spun by Weavers. They sag, sway and grow from one end. */
GLSL.strandVertex = /* glsl */`
  attribute vec4 aStrand;      // x: how much is spun, y: hit flash, z: seed, w: fade
  uniform float uTime;
  varying vec3 vP, vN;
  varying vec4 vStrand;
  varying float vAlong;
  void main() {
    float t = position.z * aStrand.x;
    mat4 m = instanceMatrix;
    float len = length(m[2].xyz);
    float bow = 4.0 * t * (1.0 - t);
    float thick = 1.0 + 0.32 * sin(t * 31.0 + aStrand.z * 50.0) + 0.22 * sin(t * 67.0) + 2.2 * pow(abs(t * 2.0 - 1.0), 5.0);
    vec3 p = vec3(position.xy * thick, t);
    vec4 w = m * vec4(p, 1.0);
    vec3 sag = vec3(sin(aStrand.z * 40.0), cos(aStrand.z * 57.0), 0.0);
    w.xyz += sag * bow * len * (0.10 + 0.018 * sin(uTime * 3.0 + aStrand.z * 20.0));
    w.xyz += normalize(m[0].xyz) * sin(t * 19.0 + aStrand.z * 90.0) * 0.10 * bow;
    vP = w.xyz; vN = normalize(mat3(m) * vec3(normal.xy, 0.0));
    vStrand = aStrand; vAlong = t;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
GLSL.strandFragment = GLSL.light + /* glsl */`
  varying vec3 vP, vN;
  varying vec4 vStrand;
  varying float vAlong;
  void main() {
    if (vStrand.w < 0.01) discard;
    vec3 N = normalize(vN);
    float edge = pow(1.0 - abs(dot(N, normalize(cameraPosition - vP))), 1.6);
    vec3 col = lit(vec3(0.62, 0.085, 0.060), N, vP, 60.0, 0.7, 0.5);
    col += vec3(1.0, 0.30, 0.20) * edge * 0.75 + vec3(0.16, 0.02, 0.015);
    float tip = smoothstep(0.10, 0.0, abs(vAlong - vStrand.x)) * step(vStrand.x, 0.99);
    col += vec3(1.0, 0.35, 0.9) * tip;
    col = mix(col, vec3(2.6, 2.0, 1.1), vStrand.y);
    gl_FragColor = vec4(grade(distanceFog(col, vP, 0.85)), vStrand.w);
    ${GLSL.output}
  }
`;

/* Pure light: bolts, slashes, shock waves, glows. Added on top of the picture. */
GLSL.glowVertex = /* glsl */`
  attribute float aFade;
  varying vec3 vP, vN;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    mat4 m = modelMatrix;
    #ifdef USE_INSTANCING
      m = m * instanceMatrix;
    #endif
    vec4 w = m * vec4(position, 1.0);
    vP = w.xyz; vN = normalize(mat3(m) * normal); vUv = uv; vFade = aFade;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

/* Sparks: round dots whose size and colour come from the CPU. */
GLSL.sparkVertex = /* glsl */`
  attribute vec4 aColor;
  attribute float aSize;
  uniform float uScale;
  varying vec4 vColor;
  void main() {
    vec4 v = viewMatrix * vec4(position, 1.0);
    vColor = aColor;
    gl_PointSize = aSize * uScale / max(0.3, -v.z);
    gl_Position = projectionMatrix * v;
  }
`;
GLSL.sparkFragment = /* glsl */`
  varying vec4 vColor;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float d = dot(q, q);
    if (d > 1.0 || vColor.a < 0.004) discard;
    float a = (1.0 - d); a *= a;
    gl_FragColor = vec4(vColor.rgb * a * vColor.a, 1.0);
    #include <colorspace_fragment>
  }
`;

/* Tiny specks floating in the plasma. They wrap around the camera, so a few
   hundred of them fill the whole artery and show how fast you are moving. */
GLSL.dustVertex = /* glsl */`
  uniform float uScale, uTime;
  uniform vec3 uDrift;
  varying float vA;
  void main() {
    vec3 box = vec3(26.0);
    vec3 p = mod(position * box + uDrift - cameraPosition, box) - box * 0.5;
    float d = length(p);
    vA = smoothstep(13.0, 7.0, d) * smoothstep(0.8, 2.2, d);
    vec4 v = viewMatrix * vec4(p + cameraPosition, 1.0);
    gl_PointSize = min(5.0, 0.055 * uScale / max(0.5, -v.z));
    gl_Position = projectionMatrix * v;
  }
`;
GLSL.dustFragment = /* glsl */`
  uniform float uDim;
  varying float vA;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float a = max(0.0, 1.0 - dot(q, q)) * vA * 0.30 * uDim;
    gl_FragColor = vec4(vec3(1.0, 0.62, 0.42) * a, 1.0);
  }
`;

/* The Angel cell's own arms: soft gold with light running through them. */
GLSL.angelFragment = GLSL.light + /* glsl */`
  uniform float uPower;
  varying vec3 vP, vN, vTint, vLocal;
  varying float vTag;
  void main() {
    vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
    float face = abs(dot(N, V)), edge = pow(1.0 - face, 1.5);
    float run = pow(0.5 + 0.5 * sin(vTag * 22.0 - uTime * 7.0 + vLocal.x * 30.0), 3.0);
    float tip = smoothstep(0.92, 1.0, vTag);
    vec3 col = mix(vec3(0.30, 0.075, 0.004), vec3(0.90, 0.34, 0.020), edge);
    col += vec3(1.0, 0.56, 0.12) * run * smoothstep(0.1, 0.9, vTag) * (0.35 + uPower * 0.9);
    col += vec3(1.0, 0.50, 0.10) * smoothstep(0.35, 1.0, vTag) * 0.22;
    col += vec3(1.9, 1.35, 0.62) * tip * (0.55 + uPower * 1.7);
    float alpha = clamp(0.58 + edge * 0.5 + run * 0.12 + tip, 0.0, 1.0) * smoothstep(-0.02, 0.35, vTag + 0.12);
    gl_FragColor = vec4(grade(col), alpha);
    ${GLSL.output}
  }
`;

/* ---------- Story surfaces ---------- */

/* The outside of the heart. The lower part squeezes when it beats. */
GLSL.heartVertex = /* glsl */`
  attribute float aFat;
  uniform float uSqueeze;
  varying vec3 vP, vN, vLocal;
  varying float vFat;
  void main() {
    float low = smoothstep(1.1, -1.2, position.y);
    vec3 p = position * vec3(1.0 - 0.075 * uSqueeze * low, 1.0 - 0.045 * uSqueeze * low, 1.0 - 0.075 * uSqueeze * low);
    float a = 0.10 * uSqueeze * low; p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
    vec4 w = modelMatrix * vec4(p, 1.0);
    vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vLocal = position; vFat = aFat;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
GLSL.heartFragment = GLSL.light + /* glsl */`
  uniform sampler2D uMap, uNormal, uNoise;
  uniform float uKind;         // 0 muscle, 1 artery, 2 great vessel
  varying vec3 vP, vN, vLocal;
  varying float vFat;
  void main() {
    vec3 N = normalize(vN), q = vLocal * 0.36, w = abs(N); w = pow(w, vec3(3.0)); w /= w.x + w.y + w.z;
    vec3 t = texture2D(uMap, q.zy).rgb * w.x + texture2D(uMap, q.xz).rgb * w.y + texture2D(uMap, q.xy).rgb * w.z;
    vec3 nx = texture2D(uNormal, q.zy).xyz * 2.0 - 1.0, ny = texture2D(uNormal, q.xz).xyz * 2.0 - 1.0, nz = texture2D(uNormal, q.xy).xyz * 2.0 - 1.0;
    N = normalize(N + (vec3(0.0, nx.y, nx.x) * w.x + vec3(ny.x, 0.0, ny.y) * w.y + vec3(nz.x, nz.y, 0.0) * w.z) * 0.55);
    float n = texture2D(uNoise, vLocal.xy * 0.31 + vLocal.z * 0.17).a;
    vec3 col;
    if (uKind < 0.5) {
      float fat = smoothstep(0.42, 0.72, vFat + (n - 0.5) * 0.9);
      vec3 muscle = t * vec3(1.05, 0.72, 0.70) + vec3(0.030, 0.001, 0.002);
      col = lit(mix(muscle, vec3(0.62, 0.315, 0.060) * (0.55 + 0.6 * n), fat * 0.80), N, vP, 60.0, 0.26, 0.40);
    } else if (uKind < 1.5) {
      col = lit(vec3(0.42, 0.018, 0.016), N, vP, 70.0, 0.45, 0.40);
      col += vec3(0.9, 0.16, 0.08) * vFat * (0.18 + uSurge * 0.8);
    } else col = lit(mix(vec3(0.36, 0.060, 0.052), vec3(0.50, 0.225, 0.165), n * 0.7), N, vP, 50.0, 0.28, 0.40);
    gl_FragColor = vec4(grade(col), 1.0);
    ${GLSL.output}
  }
`;

/* The surgeon's balloon, in the same tube coordinates as the artery. */
GLSL.balloonVertex = GLSL.tubeHead + /* glsl */`
  uniform float uSize, uMiddle, uHalf, uHead;
  void main() {
    float s = min(aRs.y, uHead), x = clamp((s - uMiddle) / uHalf, -1.0, 1.0);
    float shape = pow(max(0.0, 1.0 - pow(abs(x), 3.2)), 0.55);
    float rho = max(0.30, uSize * shape);
    vUv = uv; vTube = vec2(s, 0.0);
    placeOnTube(rho, 0.0, 0.0);
    vN = normalize(aDir + aTan * x * abs(x) * 0.8 * step(0.4, uSize));
  }
`;
GLSL.balloonFragment = GLSL.light + /* glsl */`
  uniform float uSolid;
  varying vec3 vP, vN, vT, vU;
  varying vec2 vUv, vTube;
  void main() {
    vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
    float edge = pow(1.0 - abs(dot(N, V)), 1.7);
    vec3 col = lit(mix(vec3(0.42, 0.62, 0.72), vec3(0.72, 0.75, 0.76), uSolid), N, vP, 90.0, 0.9, 0.5) + vec3(0.55, 0.80, 0.95) * edge * 0.55;
    gl_FragColor = vec4(grade(distanceFog(col, vP, 0.7)), mix(0.20 + edge * 0.65, 1.0, uSolid));
    ${GLSL.output}
  }
`;

/* The stent: a metal mesh that starts folded and opens with the balloon. */
GLSL.stentVertex = GLSL.tubeHead + /* glsl */`
  attribute vec3 aOffset;
  uniform float uSize, uShift;
  void main() {
    vec3 p = aCenter + aTan * uShift + aDir * uSize + aOffset;
    vP = p; vN = normalize(aOffset); vT = aTan; vU = cross(aTan, aDir); vUv = uv; vTube = aRs.yx;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;
GLSL.stentFragment = GLSL.light + /* glsl */`
  varying vec3 vP, vN, vT, vU;
  varying vec2 vUv, vTube;
  void main() {
    vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
    vec3 col = lit(vec3(0.44, 0.46, 0.49), N, vP, 28.0, 1.5, 0.3) + vec3(0.65, 0.75, 0.85) * pow(1.0 - abs(dot(N, V)), 3.0) * 0.5;
    gl_FragColor = vec4(grade(distanceFog(col, vP, 0.7)), 1.0);
    ${GLSL.output}
  }
`;
