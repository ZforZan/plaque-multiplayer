/* ------------------------------------------------------------------
   materials.js
   Paints the textures on the graphics card and builds the materials.
------------------------------------------------------------------- */
import * as THREE from "three";
import { $ } from "./base.js";
import { GLSL } from "./shaders.js";

/* One set of values that every surface in the artery shares. Changing
   Shared.uDim.value dims the whole world, because all shaders read it. */
export const Shared = {
  uTime:       { value: 0 },
  uLamp:       { value: new THREE.Vector3() },
  uLampPower:  { value: 1 },
  uFlashPos:   { value: new THREE.Vector3() },
  uFlashColor: { value: new THREE.Vector3() },
  uFlow:       { value: new THREE.Vector3(0, 0, -1) },
  uFogBright:  { value: new THREE.Vector3(0.165, 0.026, 0.017) },
  uFogDark:    { value: new THREE.Vector3(0.010, 0.0012, 0.0030) },
  uFog:        { value: 0.0150 },
  uDim:        { value: 1 },
  uFade:       { value: 0 },
  uSurge:      { value: 0 },
  uWaveS:      { value: -99 },
  uWiden:      { value: 0 },
  uScale:      { value: 600 }   // turns world size into pixels for dots
};

/* The paintings. Each one is drawn once while the game loads:
     1. a big shader paints colour and height into a precise target
     2. that is copied into a normal texture
     3. the slope of the height becomes the normal map
   The shaders for step 1 are heavy, so they are all compiled at the same time. */
export const Textures = {
  /* Create the empty textures, so materials can already point to them. */
  prepare(renderer, size, sharp) {
    this.renderer = renderer;
    const best = Math.min(sharp, renderer.capabilities.getMaxAnisotropy());
    const target = n => new THREE.WebGLRenderTarget(n, n, {
      depthBuffer: false, generateMipmaps: true, anisotropy: best,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping
    });
    const precise = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
    const material = (code, uniforms = {}) => new THREE.ShaderMaterial({
      vertexShader: GLSL.bakeVertex, fragmentShader: code, uniforms, depthTest: false, depthWrite: false, toneMapped: false
    });
    this.list = [["wall", GLSL.paintWall, size, 0.105], ["plaque", GLSL.paintPlaque, size, 0.075],
                 ["clot", GLSL.paintClot, size, 0.058], ["noise", GLSL.paintNoise, size / 2, 0]].map(([name, code, n, bump]) => {
      const job = { n, bump, material: material(GLSL.noise + code + GLSL.bakeMain), map: target(n), normal: bump ? target(n) : null };
      this[name] = bump ? { map: job.map.texture, normal: job.normal.texture } : job.map.texture;
      return job;
    });
    this.copy = material(GLSL.bakeCopy, { uFrom: { value: null } });
    this.bump = material(GLSL.bakeBump, { uFrom: { value: null }, uSize: { value: size }, uBump: { value: 1 } });

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quads = [...this.list.map(j => j.material), this.copy, this.bump].map(m => {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
      q.frustumCulled = false; this.scene.add(q); return q;
    });
    this.rough = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false, type: precise ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping
    });
    renderer.setRenderTarget(this.rough);
    const ready = renderer.compileAsync(this.scene, this.camera);
    renderer.setRenderTarget(null);
    return ready;
  },

  draw(material, target) {
    this.quads.forEach(q => { q.visible = q.material === material; });
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
  },

  paint() {
    for (const job of this.list) {
      this.rough.setSize(job.n, job.n);
      this.draw(job.material, this.rough);
      this.copy.uniforms.uFrom.value = this.bump.uniforms.uFrom.value = this.rough.texture;
      this.draw(this.copy, job.map);
      if (!job.normal) continue;
      this.bump.uniforms.uSize.value = job.n; this.bump.uniforms.uBump.value = job.bump;
      this.draw(this.bump, job.normal);
    }
    this.quads.forEach(q => { q.material.dispose(); q.geometry.dispose(); });
    this.rough.dispose();
  }
};

/* A material for surfaces inside the artery. It always gets the shared values. */
export function arteryMaterial(vertex, fragment, uniforms = {}, options = {}) {
  return new THREE.ShaderMaterial(Object.assign({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: Object.assign({}, Shared, uniforms)
  }, options));
}

/* A simple coloured, wet material for loose objects. */
export function objectMaterial(color, o = {}) {
  return arteryMaterial(GLSL.objectVertex, GLSL.objectFragment, {
    uColor: { value: new THREE.Color(color) },
    uGloss: { value: o.gloss ?? 40 },
    uWet:   { value: o.wet ?? 0.4 },
    uSoft:  { value: o.soft ?? 0.45 },
    uSelf:  { value: o.self ?? 0 },
    uAlpha: { value: o.alpha ?? 1 }
  }, {
    transparent: (o.alpha ?? 1) < 1,
    depthWrite: (o.alpha ?? 1) >= 1,
    side: o.side ?? THREE.FrontSide
  });
}

/* A see-through light. "shape" is GLSL that sets a (0 to 1) and may change c. */
export function glowMaterial(color, shape, uniforms = {}, options = {}) {
  return new THREE.ShaderMaterial(Object.assign({
    vertexShader: GLSL.glowVertex,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uTime, uPower, uDim;
      ${Object.keys(uniforms).map(n => `uniform ${uniforms[n].type || "float"} ${n};`).join(" ")}
      varying vec3 vP, vN; varying vec2 vUv; varying float vFade;
      void main() {
        vec3 c = uColor; float a = 1.0;
        vec3 V = normalize(cameraPosition - vP);
        float edge = 1.0 - abs(dot(normalize(vN), V));
        ${shape}
        gl_FragColor = vec4(c * max(a, 0.0) * uPower * mix(0.5, 1.0, uDim), 1.0);
        #include <colorspace_fragment>
      }`,
    uniforms: Object.assign({
      uColor: { value: new THREE.Color(color) }, uPower: { value: 1 },
      uTime: Shared.uTime, uDim: Shared.uDim
    }, uniforms),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, toneMapped: false
  }, options));
}
