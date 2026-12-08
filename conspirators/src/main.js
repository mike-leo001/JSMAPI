import './styles.css';
import { queryDom } from './dom.js';
import { createSceneState } from './scene/state.js';
import { GlobeScene } from './scene/GlobeScene.js';
import { Starfield } from './scene/Starfield.js';
import { createOrchestrator } from './animation/orchestrator.js';

const dom = queryDom();
const state = createSceneState();

const coarse = window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
const quality = coarse
  ? { maxDpr: 1.5, antialias: false, segments: 96, earthTexture: 2048, bump: 0.05 }
  : { maxDpr: 2, antialias: true, segments: 160, earthTexture: 4096, bump: 0.08 };

// Deep space sits behind the whole page and needs no WebGL.
const starfield = new Starfield({ canvas: dom.starfield, maxDpr: quality.maxDpr });

let scene = null;
try {
  scene = new GlobeScene({
    canvas: dom.canvas,
    overlay: dom.overlay,
    receiver: dom.receiver,
    tooltip: dom.tooltip,
    state,
    quality,
  });
} catch (err) {
  // No WebGL: the page still works — CSS fallback + all DOM choreography.
  console.warn('[conspirators] WebGL unavailable, using static fallback.', err);
  document.documentElement.classList.add('no-webgl');
}

// Start once fonts (for line splitting) and the Earth maps are ready — the
// reveal begins from black, so this wait reads as part of the opening shot.
// Capped so a slow connection never holds the page hostage.
const assetsReady = Promise.race([
  Promise.all([document.fonts?.ready, scene?.ready]),
  new Promise((resolve) => setTimeout(resolve, 2500)),
]);

let app;
assetsReady.then(() => {
  app = createOrchestrator({ scene, starfield, state, dom });
  if (import.meta.env.DEV) window.__conspirators = { app, scene, starfield, state };
});

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    app?.destroy();
    scene?.destroy();
  });
}
