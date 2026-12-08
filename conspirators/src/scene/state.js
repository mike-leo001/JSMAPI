/**
 * sceneState — the single contract between GSAP and Three.js.
 *
 * GSAP only ever tweens plain numbers on this object. GlobeScene reads it once
 * per frame (inside GSAP's ticker) and applies it to cameras, meshes, uniforms
 * and the SVG transmission overlay. Nothing else mutates Three.js objects.
 *
 * Values are split into independent layers so that timelines never fight over
 * the same property:
 *   - `globe`, `camera`, `markers`, ... → owned by the entrance timeline
 *   - `scroll`                            → owned by ScrollTrigger timelines
 *   - `interaction`                       → owned by pointer input (+ GSAP easing)
 * The scene composes them: final = base (+|×) scroll (+) interaction.
 */
// Where the work has happened, per conspirators.co (/work, /why-us).
// Pins are city-level; confirm or extend with the team before launch.
export const MARKER_SITES = [
  { id: 'nyc', label: 'New York, NY', tag: 'HQ · TED Countdown creator day', lat: 40.71, lon: -74.0 },
  { id: 'chicago', label: 'Chicago, IL', tag: 'Cofounder base', lat: 41.88, lon: -87.63 },
  { id: 'toronto', label: 'Toronto, ON', tag: 'Quilt · launch partnerships', lat: 43.65, lon: -79.38 },
  { id: 'dc', label: 'Washington, DC', tag: 'EDF · Inflation Reduction Act', lat: 38.9, lon: -77.04 },
  { id: 'la', label: 'Los Angeles, CA', tag: 'Yellow Dot Studios', lat: 34.05, lon: -118.24 },
  { id: 'london', label: 'London, UK', tag: 'Mission2025 · Climate Spring', lat: 51.51, lon: -0.13 },
];

export function createSceneState() {
  return {
    // Space & background
    stars: { opacity: 0 },
    exposure: 0, // Earth "emerges from darkness": 0 = black, 1 = lit
    mono: 1, // colour grade: 1 = black & white, 0 = natural colour (tweenable)

    globe: {
      x: 0,
      y: 0,
      scale: 1,
      tilt: 0.38, // radians, axial lean toward camera
      rotation: -1.9, // radians around Y, accumulates
      rotationSpeed: 0, // radians / second
    },

    camera: {
      x: 0,
      y: 0,
      z: 14,
      zoom: 1,
    },

    atmosphere: { opacity: 0 },
    clouds: { opacity: 0, drift: 0.004 }, // drift: radians/s relative to the ground

    markers: {
      scale: 1, // global multiplier
      pulse: 0, // 0..1 amplitude of idle radar pulses
      items: MARKER_SITES.map(() => ({ visible: 0, burst: 0, hover: 0 })),
    },

    transmission: {
      intensity: 0, // 0..1 line + signal brightness
      reach: 0, // 0..1 how far the lines have travelled toward the receiver
      flow: 1, // speed multiplier for signal packets (0 = static, reduced motion)
    },

    // Scroll layer (ScrollTrigger timelines write here only)
    scroll: {
      starfield: 1, // per-section dimming of the deep-space layer
      x: 0,
      y: 0,
      scale: 1,
      cameraZ: 0, // additive dolly
      visibility: 1, // multiplies everything rendered in WebGL
      signal: 1, // multiplies transmission-line strength
    },

    // Interaction layer (pointer input writes here)
    interaction: {
      autoRotate: 1, // multiplier on rotationSpeed; eased to 0 while dragging
      offset: 0, // radians added directly while dragging
      velocity: 0, // radians / second of release inertia (GSAP eases it to 0)
      dragTilt: 0,
    },
  };
}
