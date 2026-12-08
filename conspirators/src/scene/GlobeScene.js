import * as THREE from 'three';
import { MARKER_SITES } from './state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
// Sun from the left and slightly in front: the terminator falls across the
// right of the disc, so Europe/Africa slide into night with their city lights.
const SUN = new THREE.Vector3(-0.82, 0.22, 0.53).normalize();
const TEXTURE_BASE = `${import.meta.env.BASE_URL}textures/earth/`;

/** lat/lon → unit-sphere position matching THREE.SphereGeometry's UV layout. */
export function latLonToVector3(lat, lon, radius = 1) {
  const phi = ((lon + 180) * Math.PI) / 180;
  const theta = ((90 - lat) * Math.PI) / 180;
  return new THREE.Vector3(
    -Math.cos(phi) * Math.sin(theta) * radius,
    Math.cos(theta) * radius,
    Math.sin(phi) * Math.sin(theta) * radius,
  );
}

const surfaceVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosW = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/*
 * Earth surface, shaded in linear space and tone-mapped (ACES) like a camera.
 *   uDay   – NASA Blue Marble colour (sRGB)
 *   uNight – NASA Black Marble city lights (sRGB)
 *   uData  – R: elevation (bump)  G: roughness (≈0 over water)  B: clouds
 */
const earthFragment = /* glsl */ `
  uniform sampler2D uDay;
  uniform sampler2D uNight;
  uniform sampler2D uData;
  uniform vec3 uSun;
  uniform float uExposure;
  uniform float uMono;

  // Black-and-white grade: luminance with a gentle S-curve for a silver-print look.
  vec3 monochrome(vec3 c, float amount) {
    float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    y = mix(y, smoothstep(0.0, 1.0, y), 0.35);
    return mix(c, vec3(y), amount);
  }
  uniform float uCloudShift;
  uniform float uBump;
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;

  vec3 bumpNormal(vec3 n) {
    vec2 dx = dFdx(vUv);
    vec2 dy = dFdy(vUv);
    // Sample a blurrier mip: the height map is 8-bit JPEG, so full-res
    // derivatives read as stair-stepped "embossing" instead of terrain.
    float h = texture2D(uData, vUv, 2.0).r;
    float dBx = texture2D(uData, vUv + dx * 2.0, 2.0).r - h;
    float dBy = texture2D(uData, vUv + dy * 2.0, 2.0).r - h;
    vec3 sx = dFdx(vPosW);
    vec3 sy = dFdy(vPosW);
    vec3 r1 = cross(sy, n);
    vec3 r2 = cross(n, sx);
    float det = dot(sx, r1);
    vec3 grad = sign(det) * (dBx * r1 + dBy * r2) * uBump;
    return normalize(abs(det) * n - grad);
  }

  void main() {
    vec3 n0 = normalize(vNormalW);
    vec3 v = normalize(cameraPosition - vPosW);
    vec4 data = texture2D(uData, vUv);
    float water = 1.0 - smoothstep(0.04, 0.16, data.g);
    vec3 n = mix(bumpNormal(n0), n0, water); // oceans stay smooth

    float sunGeo = dot(n0, uSun);
    float ndl = max(dot(n, uSun), 0.0);
    float day = smoothstep(-0.08, 0.22, sunGeo);

    // Albedo: Blue Marble oceans are too saturated — deepen them toward the
    // near-black navy you actually see from orbit.
    vec3 albedo = texture2D(uDay, vUv).rgb;
    float luma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
    albedo = mix(vec3(luma), albedo, 0.78); // Blue Marble is graded hot; orbit is muted
    albedo = mix(albedo, albedo * vec3(0.10, 0.17, 0.30), water);

    // Cloud shadows: sample the cloud layer slightly "up-sun".
    vec2 shadowUv = vUv + vec2(uCloudShift - 0.0016 * uSun.x, 0.0010 * uSun.y);
    float cloudShadow = texture2D(uData, shadowUv).b;
    float shadow = 1.0 - 0.45 * smoothstep(0.2, 0.9, cloudShadow);

    vec3 sunCol = vec3(1.0, 0.97, 0.92) * 2.6;
    vec3 col = albedo * sunCol * ndl * shadow;

    // Sun glint on water: Fresnel-weighted GGX-ish lobe.
    vec3 h = normalize(uSun + v);
    float ndh = max(dot(n, h), 0.0);
    float rough = mix(0.32, 0.7, smoothstep(0.0, 0.5, data.g));
    float a2 = rough * rough * rough * rough;
    float d = a2 / (3.14159 * pow(ndh * ndh * (a2 - 1.0) + 1.0, 2.0));
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    col += sunCol * min(d, 6.0) * fres * ndl * water * shadow * 0.22;

    // Twilight: the terminator glows warm where sunlight grazes the air.
    float twilight = smoothstep(-0.18, 0.0, sunGeo) * (1.0 - smoothstep(0.0, 0.2, sunGeo));
    col += albedo * vec3(1.0, 0.42, 0.16) * twilight * 0.35;

    // City lights on the night side, dimmed under clouds.
    vec3 lights = max(texture2D(uNight, vUv).rgb - vec3(0.010, 0.012, 0.025), 0.0);
    float cloudHere = texture2D(uData, vUv + vec2(uCloudShift, 0.0)).b;
    col += lights * vec3(1.0, 0.78, 0.48) * 2.6 * (1.0 - day) * (1.0 - 0.75 * cloudHere);

    // Aerial perspective: blue Rayleigh haze thickens toward the limb.
    float nv = max(dot(n0, v), 0.0);
    float haze = pow(1.0 - nv, 2.4);
    vec3 sky = vec3(0.16, 0.38, 1.0);
    col = mix(col, sky * (0.12 + 0.9 * max(sunGeo, 0.0)), haze * 0.62 * smoothstep(-0.25, 0.35, sunGeo));

    gl_FragColor = vec4(col * uExposure, 1.0);
    #include <tonemapping_fragment>
    gl_FragColor.rgb = monochrome(gl_FragColor.rgb, uMono);
    #include <colorspace_fragment>
  }
`;

const cloudFragment = /* glsl */ `
  uniform sampler2D uData;
  uniform vec3 uSun;
  uniform float uOpacity;
  uniform float uExposure;
  uniform float uMono;

  // Black-and-white grade: luminance with a gentle S-curve for a silver-print look.
  vec3 monochrome(vec3 c, float amount) {
    float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    y = mix(y, smoothstep(0.0, 1.0, y), 0.35);
    return mix(c, vec3(y), amount);
  }
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    float c = smoothstep(0.12, 0.95, texture2D(uData, vUv).b);
    vec3 n = normalize(vNormalW);
    vec3 v = normalize(cameraPosition - vPosW);
    float sunGeo = dot(n, uSun);
    float lit = smoothstep(-0.12, 0.35, sunGeo);
    vec3 col = vec3(1.0) * 3.0 * max(sunGeo, 0.0) * 0.9 + vec3(1.0, 0.5, 0.25) * 0.18 *
      (smoothstep(-0.15, 0.0, sunGeo) * (1.0 - smoothstep(0.0, 0.18, sunGeo)));
    // Clouds thin out optically at the limb, like real cloud tops.
    float edge = smoothstep(0.0, 0.35, max(dot(n, v), 0.0));
    float alpha = c * uOpacity * (0.15 + 0.85 * lit) * mix(0.6, 1.0, edge) * 0.92;
    gl_FragColor = vec4(col * uExposure, alpha);
    #include <tonemapping_fragment>
    gl_FragColor.rgb = monochrome(gl_FragColor.rgb, uMono);
    #include <colorspace_fragment>
  }
`;

const atmosphereVertex = /* glsl */ `
  varying vec3 vNormalV;
  varying vec3 vNormalW;
  void main() {
    vNormalV = normalize(normalMatrix * normal);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/*
 * The thin blue line: back faces of a shell ~2.5% above the surface. View-space
 * normal z runs from 0 (shell edge) to about -0.22 (Earth's limb), so the glow
 * is brightest against the planet and fades to space within a few pixels.
 */
const atmosphereFragment = /* glsl */ `
  uniform vec3 uSun;
  uniform float uOpacity;
  uniform float uExposure;
  uniform float uMono;

  // Black-and-white grade: luminance with a gentle S-curve for a silver-print look.
  vec3 monochrome(vec3 c, float amount) {
    float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
    y = mix(y, smoothstep(0.0, 1.0, y), 0.35);
    return mix(c, vec3(y), amount);
  }
  varying vec3 vNormalV;
  varying vec3 vNormalW;
  void main() {
    float k = clamp(-vNormalV.z / 0.22, 0.0, 1.0);
    float i = pow(k, 2.2);
    float s = dot(normalize(vNormalW), uSun);
    float lit = smoothstep(-0.35, 0.25, s);
    vec3 col = mix(vec3(1.0, 0.38, 0.12), vec3(0.22, 0.48, 1.0), smoothstep(-0.12, 0.3, s));
    gl_FragColor = vec4(col * i * lit * 2.2 * uOpacity * uExposure, 1.0);
    #include <tonemapping_fragment>
    gl_FragColor.rgb = monochrome(gl_FragColor.rgb, uMono);
    #include <colorspace_fragment>
  }
`;


/*
 * Starfield as seen from orbit: no twinkle (no air), a steep magnitude
 * distribution (a few bright stars, thousands of faint ones) and a denser
 * band along the galactic plane.
 */
const starVertex = /* glsl */ `
  attribute float aSize;
  attribute float aBright;
  uniform float uPixelRatio;
  varying float vBright;
  void main() {
    vBright = aBright;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = projectionMatrix * mv;
  }
`;

const starFragment = /* glsl */ `
  uniform float uOpacity;
  varying float vBright;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p) * 2.0;
    float core = smoothstep(1.0, 0.0, r);
    float a = mix(core, core * core, 0.5) * vBright * uOpacity;
    if (a < 0.002) discard;
    gl_FragColor = vec4(vec3(1.0), a);
  }
`;

/* Faint diffuse glow of the Milky Way on a far inside-out sphere. */
const milkyWayVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const milkyWayFragment = /* glsl */ `
  uniform vec3 uGalNormal;
  uniform float uOpacity;
  varying vec3 vDir;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.07; a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    float lat = dot(d, uGalNormal);
    float band = exp(-lat * lat / 0.022);
    float clouds = fbm(d * 3.2);
    float dust = smoothstep(0.42, 0.68, fbm(d * 6.0 + 7.3)); // dark dust lanes
    float glow = band * (0.35 + 0.9 * clouds) * (1.0 - 0.6 * dust * band);
    gl_FragColor = vec4(vec3(0.9, 0.92, 1.0) * glow * 0.14 * uOpacity, 1.0);
  }
`;

/**
 * GlobeScene owns every Three.js object and renders once per GSAP tick.
 * It contains no tweens and no requestAnimationFrame: GSAP drives time,
 * the scene only *reads* `state` and draws.
 */
export class GlobeScene {
  constructor({ canvas, overlay, receiver, tooltip, state, quality }) {
    this.canvas = canvas;
    this.overlay = overlay;
    this.receiver = receiver;
    this.tooltip = tooltip;
    this.state = state;
    this.quality = quality;

    this.spin = 0; // integrated rotation (auto-rotate + drag inertia)
    this.flowTime = 0; // integrated signal-packet clock
    this.elapsed = 0;
    this.size = { w: 1, h: 1 };
    this.receiverPoint = { x: 0, y: 0 };
    this.pointer = { x: 0, y: 0, active: false, dirty: false };
    this.hovered = -1;
    this.onHoverChange = null;
    this.lastZoom = -1;
    this.lastVis = 1;
    this.clearedWhileHidden = false;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality.antialias,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Filmic response, like a camera pointed at a sunlit planet.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);

    this.#buildStars();
    this.#buildGlobe();
    this.#buildMarkers();
    this.#buildOverlay();

    this.raycaster = new THREE.Raycaster();
    this.tmpV = new THREE.Vector3();
    this.tmpN = new THREE.Vector3();
    this.tmpC = new THREE.Vector3();

    this.resize();
  }

  /* ------------------------------------------------------------------ build */

  #buildStars() {
    const count = this.quality.stars;
    // Galactic plane, tilted across the frame behind the globe.
    const galNormal = new THREE.Vector3(0.5, 0.85, 0.1).normalize(); // band runs diagonally through the view
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const bright = new Float32Array(count);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.randomDirection();
      // ~45% of stars crowd toward the galactic band
      if (Math.random() < 0.45) {
        v.addScaledVector(galNormal, -v.dot(galNormal) * (0.85 + Math.random() * 0.15)).normalize();
      }
      v.multiplyScalar(90 + Math.random() * 60);
      pos.set([v.x, v.y, v.z], i * 3);
      // Steep magnitude falloff: most stars barely visible, a handful bright
      const m = Math.pow(Math.random(), 7);
      bright[i] = Math.min(1, 0.3 + 0.5 * Math.pow(Math.random(), 2.0) + m * 0.9);
      size[i] = 1.7 + m * 3.6 + Math.random() * 0.8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aBright', new THREE.BufferAttribute(bright, 1));
    this.starMaterial = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uPixelRatio: { value: 1 } },
      vertexShader: starVertex,
      fragmentShader: starFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.stars = new THREE.Points(geo, this.starMaterial);
    this.stars.renderOrder = -2;
    this.scene.add(this.stars);

    this.milkyWayMaterial = new THREE.ShaderMaterial({
      uniforms: { uGalNormal: { value: galNormal }, uOpacity: { value: 0 } },
      vertexShader: milkyWayVertex,
      fragmentShader: milkyWayFragment,
      side: THREE.BackSide,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.milkyWay = new THREE.Mesh(new THREE.SphereGeometry(170, 48, 24), this.milkyWayMaterial);
    this.milkyWay.renderOrder = -3;
    this.scene.add(this.milkyWay);
  }

  #buildGlobe() {
    const seg = this.quality.segments;
    this.globeRoot = new THREE.Group(); // position + scale (scroll + layout)
    this.tiltGroup = new THREE.Group(); // axial tilt + drag tilt
    this.spinGroup = new THREE.Group(); // rotation around the axis
    this.globeRoot.add(this.tiltGroup);
    this.tiltGroup.add(this.spinGroup);
    this.tiltGroup.rotation.z = 0.18;
    this.scene.add(this.globeRoot);

    const textures = this.#loadTextures();
    const common = { uSun: { value: SUN }, uMono: { value: 1 } };
    this.monoUniform = common.uMono;

    this.earthMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uSun: common.uSun,
        uExposure: { value: 0 },
        uMono: common.uMono,
        uDay: { value: textures.day },
        uNight: { value: textures.night },
        uData: { value: textures.data },
        uCloudShift: { value: 0 },
        uBump: { value: this.quality.bump },
      },
      vertexShader: surfaceVertex,
      fragmentShader: earthFragment,
    });
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(1, seg, seg / 2), this.earthMaterial);
    this.spinGroup.add(this.earth);

    // Clouds: a separate shell so they parallax and drift over the surface.
    this.cloudMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uSun: common.uSun,
        uData: { value: textures.data },
        uOpacity: { value: 0 },
        uExposure: { value: 0 },
        uMono: common.uMono,
      },
      vertexShader: surfaceVertex,
      fragmentShader: cloudFragment,
      transparent: true,
      depthWrite: false,
    });
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(1.006, seg, seg / 2), this.cloudMaterial);
    this.spinGroup.add(this.clouds);

    this.atmosphereMaterial = new THREE.ShaderMaterial({
      uniforms: { uSun: common.uSun, uOpacity: { value: 0 }, uExposure: { value: 0 }, uMono: common.uMono },
      vertexShader: atmosphereVertex,
      fragmentShader: atmosphereFragment,
      side: THREE.BackSide,
      // Additive colour, but leave destination alpha untouched so the glow
      // never punches opaque black into the transparent canvas.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      transparent: true,
      depthWrite: false,
    });
    this.atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.025, seg, seg / 2),
      this.atmosphereMaterial,
    );
    this.tiltGroup.add(this.atmosphere); // doesn't need to spin
  }

  /**
   * NASA-derived maps. TextureLoader hands back each Texture immediately and
   * fills it in when decoded; `ready` resolves once all three are on the GPU.
   */
  #loadTextures() {
    const size = this.quality.earthTexture;
    const loader = new THREE.TextureLoader();
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const pending = [];
    const load = (name, srgb) => {
      let done;
      pending.push(new Promise((resolve) => (done = resolve)));
      // Errors resolve too: never block the page on a missing texture.
      const tex = loader.load(`${TEXTURE_BASE}${name}_${size}.jpg`, done, undefined, done);
      tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = aniso;
      tex.wrapS = THREE.RepeatWrapping; // cloud shadows sample across the seam
      return tex;
    };
    const textures = {
      day: load('earth_day', true),
      night: load('earth_night', true),
      data: load('earth_bump_roughness_clouds', false),
    };
    this.ready = Promise.all(pending).then(() => {
      // Upload now so the first visible frame doesn't hitch.
      if (!this.disposed) Object.values(textures).forEach((t) => this.renderer.initTexture(t));
    });
    return textures;
  }

  #buildMarkers() {
    const gold = new THREE.Color(0xe8bf2c); // brand gold
    const ringGeo = new THREE.RingGeometry(0.86, 1, 64);
    const dotGeo = new THREE.CircleGeometry(1, 24);
    const hitGeo = new THREE.SphereGeometry(0.045, 8, 8);
    const beaconGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 1),
    ]);
    const Z = new THREE.Vector3(0, 0, 1);

    const ringMat = () =>
      new THREE.MeshBasicMaterial({
        color: gold,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
      });

    this.markers = MARKER_SITES.map((site, i) => {
      const normal = latLonToVector3(site.lat, site.lon).normalize();
      const group = new THREE.Group();
      group.position.copy(normal).multiplyScalar(1.008);
      group.quaternion.setFromUnitVectors(Z, normal);

      const dot = new THREE.Mesh(
        dotGeo,
        new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
      );
      dot.position.z = 0.002;
      const halo = new THREE.Mesh(dotGeo, ringMat());
      const burst = new THREE.Mesh(ringGeo, ringMat());
      const pulses = [new THREE.Mesh(ringGeo, ringMat()), new THREE.Mesh(ringGeo, ringMat())];
      const beacon = new THREE.Line(
        beaconGeo,
        new THREE.LineBasicMaterial({ color: gold, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
      );
      const hit = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
      hit.userData.index = i;

      group.add(halo, burst, ...pulses, beacon, dot, hit);
      this.spinGroup.add(group);
      return { site, normal, group, dot, halo, burst, pulses, beacon, hit };
    });
    this.hitTargets = this.markers.map((m) => m.hit);
  }

  #buildOverlay() {
    // Transmission lines live in SVG so they can travel *out of* the WebGL
    // canvas to the DOM logo. Positions are updated in the same tick.
    this.overlay.replaceChildren();
    this.txLines = this.markers.map(() => {
      const g = document.createElementNS(SVG_NS, 'g');
      const base = document.createElementNS(SVG_NS, 'path');
      const signal = document.createElementNS(SVG_NS, 'path');
      const head = document.createElementNS(SVG_NS, 'circle');
      base.setAttribute('class', 'tx-base');
      signal.setAttribute('class', 'tx-signal');
      head.setAttribute('class', 'tx-head');
      head.setAttribute('r', '2.2');
      for (const p of [base, signal]) p.setAttribute('pathLength', '1');
      g.append(base, signal, head);
      this.overlay.append(g);
      return { g, base, signal, head };
    });
  }

  /* ----------------------------------------------------------------- public */

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxDpr));
    this.starMaterial.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.overlay.setAttribute('viewBox', `0 0 ${w} ${h}`);
    this.measureReceiver();
  }

  measureReceiver() {
    if (!this.receiver) return;
    const r = this.receiver.getBoundingClientRect();
    const c = this.canvas.getBoundingClientRect();
    this.receiverPoint = { x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top };
  }

  /** Lat/lon currently facing the camera — feeds the HUD readout. */
  getFacingCoordinates() {
    const r = this.spinGroup.rotation.y;
    let lon = ((Math.PI / 2 - r) * 180) / Math.PI - 180;
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    const lat = (this.tiltGroup.rotation.x * 180) / Math.PI;
    return { lat, lon };
  }

  setPointer(clientX, clientY, active = true) {
    const c = this.canvas.getBoundingClientRect();
    this.pointer.x = ((clientX - c.left) / c.width) * 2 - 1;
    this.pointer.y = -((clientY - c.top) / c.height) * 2 + 1;
    this.pointer.active = active;
    this.pointer.dirty = true;
  }

  clearPointer() {
    this.pointer.active = false;
    this.pointer.dirty = true;
  }

  /** GSAP ticker callback: (time in s, deltaTime in ms). */
  tick = (time, deltaTime) => {
    const dt = Math.min(deltaTime / 1000, 1 / 20); // clamp after tab switches
    this.elapsed = time;
    const s = this.state;
    const vis = s.scroll.visibility;

    // Integrate rotation. GSAP tweens the *rates*; the scene integrates them.
    this.spin += (s.globe.rotationSpeed * s.interaction.autoRotate + s.interaction.velocity) * dt;
    this.flowTime += dt * s.transmission.flow;

    // Section transitions fade the whole WebGL layer as one composited
    // opacity (cheap, and no dark "ghost" disc while fading).
    if (vis !== this.lastVis) {
      this.canvas.style.opacity = vis < 0.999 ? vis.toFixed(3) : '';
      this.lastVis = vis;
    }

    if (vis <= 0.001) {
      // Globe fully transitioned away: skip GPU work entirely.
      if (!this.clearedWhileHidden) {
        this.renderer.clear();
        this.overlay.style.visibility = 'hidden';
        this.clearedWhileHidden = true;
      }
      return;
    }
    this.clearedWhileHidden = false;

    // Camera
    const cam = s.camera;
    this.camera.position.set(cam.x, cam.y, cam.z + s.scroll.cameraZ);
    this.camera.lookAt(cam.x, cam.y, 0);
    if (cam.zoom !== this.lastZoom) {
      this.camera.zoom = cam.zoom;
      this.camera.updateProjectionMatrix();
      this.lastZoom = cam.zoom;
    }

    // Globe transform (layout + scroll layers composed)
    this.globeRoot.position.set(s.globe.x + s.scroll.x, s.globe.y + s.scroll.y, 0);
    this.globeRoot.scale.setScalar(s.globe.scale * s.scroll.scale);
    this.tiltGroup.rotation.x = s.globe.tilt + s.interaction.dragTilt;
    this.spinGroup.rotation.y = s.globe.rotation + this.spin + s.interaction.offset;
    this.clouds.rotation.y = (this.clouds.rotation.y + s.clouds.drift * dt) % (Math.PI * 2);
    this.earthMaterial.uniforms.uCloudShift.value = -this.clouds.rotation.y / (Math.PI * 2);

    // Materials
    this.earthMaterial.uniforms.uExposure.value = s.exposure;
    this.cloudMaterial.uniforms.uExposure.value = s.exposure;
    this.atmosphereMaterial.uniforms.uExposure.value = s.exposure;
    this.atmosphereMaterial.uniforms.uOpacity.value = s.atmosphere.opacity;
    this.cloudMaterial.uniforms.uOpacity.value = s.clouds.opacity;
    this.starMaterial.uniforms.uOpacity.value = s.stars.opacity;
    this.milkyWayMaterial.uniforms.uOpacity.value = s.stars.opacity;
    this.monoUniform.value = s.mono;
    this.atmosphere.visible = s.atmosphere.opacity > 0.001;

    this.#updateMarkers(time);

    this.scene.updateMatrixWorld();
    this.#updateHover();
    this.#updateOverlay(this.flowTime, vis);

    this.renderer.render(this.scene, this.camera);
  };

  /* ---------------------------------------------------------------- updates */

  #updateMarkers(time) {
    const ms = this.state.markers;
    for (let i = 0; i < this.markers.length; i++) {
      const m = this.markers[i];
      const it = ms.items[i];
      const v = it.visible;
      m.group.visible = v > 0.001;
      if (!m.group.visible) continue;

      const k = ms.scale * (1 + it.hover * 0.5);
      m.dot.scale.setScalar(0.014 * k * (0.5 + 0.5 * v));
      m.dot.material.opacity = v;
      m.halo.scale.setScalar(0.03 * k);
      m.halo.material.opacity = v * (0.16 + 0.2 * it.hover);

      // One-off activation burst (GSAP drives `burst` 0 → 1)
      const b = it.burst;
      m.burst.scale.setScalar(0.014 + 0.14 * b * k);
      m.burst.material.opacity = v * Math.min(b * 12, 1) * Math.pow(1 - b, 1.6) * 0.95;

      // Idle radar pulses: procedural from time, amplitude owned by GSAP
      for (let p = 0; p < m.pulses.length; p++) {
        const phase = (time * 0.42 + i * 0.173 + p * 0.5) % 1;
        m.pulses[p].scale.setScalar((0.016 + 0.07 * phase) * k);
        m.pulses[p].material.opacity = v * ms.pulse * Math.pow(1 - phase, 2) * 0.75;
      }

      const tx = this.state.transmission.intensity;
      m.beacon.scale.z = 0.02 + 0.12 * tx * v;
      m.beacon.material.opacity = v * (0.25 + 0.6 * tx);
    }
  }

  #facing(index) {
    // How much a marker faces the camera: 1 = centre of disc, 0 = on the limb
    const m = this.markers[index];
    m.group.getWorldPosition(this.tmpV);
    this.tmpN.copy(this.tmpV).sub(this.globeRoot.position).normalize();
    this.tmpC.copy(this.camera.position).sub(this.tmpV).normalize();
    return this.tmpN.dot(this.tmpC);
  }

  #project(index) {
    this.markers[index].group.getWorldPosition(this.tmpV);
    this.tmpV.project(this.camera);
    return {
      x: (this.tmpV.x * 0.5 + 0.5) * this.size.w,
      y: (-this.tmpV.y * 0.5 + 0.5) * this.size.h,
    };
  }

  #updateHover() {
    if (this.pointer.dirty || this.pointer.active) {
      let next = -1;
      if (this.pointer.active) {
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const hit = this.raycaster.intersectObjects(this.hitTargets, false)[0];
        if (hit) {
          const i = hit.object.userData.index;
          if (this.state.markers.items[i].visible > 0.5 && this.#facing(i) > 0.2) next = i;
        }
      }
      this.pointer.dirty = false;
      if (next !== this.hovered) {
        const prev = this.hovered;
        this.hovered = next;
        this.onHoverChange?.(next, prev);
      }
    }

    if (this.tooltip && this.hovered !== -1) {
      const p = this.#project(this.hovered);
      this.tooltip.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    }
  }

  #updateOverlay(time, vis) {
    const tx = this.state.transmission;
    const strength = tx.intensity * this.state.scroll.signal * vis;
    const on = strength > 0.004;
    this.overlay.style.visibility = on ? 'visible' : 'hidden';
    if (!on) return;

    const R = this.receiverPoint;
    for (let i = 0; i < this.markers.length; i++) {
      const line = this.txLines[i];
      const it = this.state.markers.items[i];
      const face = Math.max(0, Math.min(1, (this.#facing(i) - 0.05) / 0.35));
      const a = strength * it.visible * face;
      if (a < 0.01) {
        line.g.style.opacity = '0';
        continue;
      }
      const p = this.#project(i);
      const dy = Math.max(60, p.y - R.y);
      const d =
        `M${p.x.toFixed(1)},${p.y.toFixed(1)} ` +
        `C${p.x.toFixed(1)},${(p.y - dy * 0.55).toFixed(1)} ` +
        `${(R.x + (p.x - R.x) * 0.18).toFixed(1)},${(R.y + dy * 0.28).toFixed(1)} ` +
        `${R.x.toFixed(1)},${R.y.toFixed(1)}`;
      line.base.setAttribute('d', d);
      line.signal.setAttribute('d', d);
      line.head.setAttribute('cx', p.x.toFixed(1));
      line.head.setAttribute('cy', p.y.toFixed(1));
      line.g.style.opacity = a.toFixed(3);
      // Lines "travel" toward the receiver as reach goes 0 → 1
      line.base.style.strokeDashoffset = (1 - tx.reach).toFixed(4);
      // Signal packets ride the line once it has arrived
      const phase = (time * 0.32 + i * 0.137) % 1;
      line.signal.style.strokeDashoffset = (-phase * 1.12 + 0.06).toFixed(4);
      line.signal.style.opacity = tx.reach.toFixed(3);
    }
  }

  destroy() {
    this.disposed = true;
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        for (const u of Object.values(m.uniforms || {})) u.value?.dispose?.();
        m.dispose();
      }
    });
    this.renderer.dispose();
    this.overlay.replaceChildren();
  }
}
