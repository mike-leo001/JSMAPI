import { gsap, SplitText } from './gsap.js';

/**
 * Cinematic entrance — one master timeline, five labelled phases that
 * deliberately overlap so the visitor can read the headline by ~2.8s.
 *
 *   reveal ──────────┐
 *        arrival ────┼─────────┐
 *              signal ─────────┼──┐
 *                   transmission ─┼─────┐
 *                          hero ──┴─────┴──▶  (~4.6s total, skippable)
 *
 * The timeline only tweens numbers on `state` (read by GlobeScene each tick)
 * and transform/opacity on DOM nodes.
 */
export function buildIntro({ state, dom, layout, reduced }) {
  const L = layout;
  const items = state.markers.items;
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } });

  if (reduced) return buildReducedIntro({ tl, state, dom, layout, items });

  const counter = { n: 0 };
  const titleSplit = SplitText.create(dom.heroTitle, {
    type: 'lines',
    mask: 'lines',
    linesClass: 'split-line',
  });
  const wordSplit = SplitText.create(dom.logoWord, { type: 'chars' });

  tl.addLabel('reveal', 0)
    .addLabel('arrival', 0.9)
    .addLabel('signal', 1.7)
    .addLabel('transmission', 2.25)
    .addLabel('hero', 2.15);

  /* ---------- PHASE 1 · REVEAL — Earth emerges from darkness ---------- */
  tl.fromTo(state.stars, { opacity: 0 }, { opacity: 1, duration: 2.2, ease: 'sine.inOut' }, 'reveal')
    .fromTo(state, { exposure: 0 }, { exposure: 1, duration: 2.4, ease: 'power2.inOut' }, 'reveal+=0.15')
    .fromTo(
      state.atmosphere,
      { opacity: 0 },
      { opacity: 1, duration: 2, ease: 'sine.inOut' },
      'reveal+=0.6',
    )
    // One continuous dolly covers "begins approaching" → "settles": slow
    // start, long deceleration — no visible hand-off between phases.
    .fromTo(
      state.camera,
      { z: L.intro.cameraZ },
      { z: L.hero.cameraZ, duration: 3.3, ease: 'power3.inOut' },
      'reveal',
    );

  /* ---------- PHASE 2 · ARRIVAL — globe settles into hero position ---------- */
  tl.fromTo(
    state.globe,
    { x: L.intro.globeX, y: L.intro.globeY, scale: L.hero.scale, tilt: L.intro.tilt, rotation: L.intro.rotation },
    {
      x: L.hero.globeX,
      y: L.hero.globeY,
      tilt: L.hero.tilt,
      rotation: L.hero.rotation,
      duration: 2.9,
      ease: 'power3.inOut',
    },
    'reveal+=0.35',
  )
    .fromTo(state.clouds, { opacity: 0 }, { opacity: 1, duration: 1.8, ease: 'sine.inOut' }, 'arrival')
    // Continuous rotation eases in as the arrival move finishes, so there's
    // no "start" jolt — the scene integrates this rate every tick.
    .fromTo(
      state.globe,
      { rotationSpeed: 0 },
      { rotationSpeed: L.rotationSpeed, duration: 2.2, ease: 'sine.in', immediateRender: false },
      'arrival+=0.9',
    );

  /* ---------- PHASE 3 · SIGNAL ACTIVATION — markers light up in sequence ---------- */
  items.forEach((item, i) => {
    const at = `signal+=${(i * 0.11).toFixed(2)}`;
    tl.fromTo(item, { visible: 0 }, { visible: 1, duration: 0.35, ease: 'power2.out' }, at).fromTo(
      item,
      { burst: 0 },
      { burst: 1, duration: 1.5, ease: 'expo.out' },
      at,
    );
  });
  tl.fromTo(state.markers, { pulse: 0 }, { pulse: 1, duration: 1.4, ease: 'sine.inOut' }, 'signal+=0.5').fromTo(
    counter,
    { n: 0 },
    {
      n: items.length,
      duration: items.length * 0.11 + 0.2,
      ease: 'none',
      onUpdate: () => {
        dom.signalCount.textContent = String(Math.round(counter.n)).padStart(2, '0');
      },
    },
    'signal',
  );

  /* ---------- PHASE 4 · TRANSMISSION — signals converge on the logo ---------- */
  tl.fromTo(state.transmission, { intensity: 0 }, { intensity: 1, duration: 0.5, ease: 'power1.out' }, 'transmission')
    .fromTo(state.transmission, { reach: 0 }, { reach: 1, duration: 1.15, ease: 'power2.inOut' }, 'transmission')
    // The logo "receives" the signals as they arrive
    .fromTo(dom.logo, { opacity: 0 }, { opacity: 1, duration: 0.01 }, 'transmission+=0.75')
    .fromTo(
      dom.logoFlash,
      { opacity: 0, scale: 0.2 },
      { opacity: 1, scale: 1.4, duration: 0.35, ease: 'power2.out', yoyo: true, repeat: 1 },
      'transmission+=0.95',
    )
    .from(dom.logoCore, { scale: 0, transformOrigin: '50% 50%', duration: 0.6, ease: 'power3.out' }, 'transmission+=0.85')
    // Waves open outward from the core: the voices have arrived.
    .from(dom.logoWaves, { drawSVG: '50% 50%', opacity: 0, duration: 0.7, stagger: 0.08, ease: 'power2.out' }, 'transmission+=1.0')
    .from(
      wordSplit.chars,
      { opacity: 0, yPercent: 60, duration: 0.6, stagger: 0.03, ease: 'power3.out' },
      'transmission+=1.0',
    )
    // Settle the lines into a quiet idle state once received
    .to(state.transmission, { intensity: 0.38, duration: 1.6, ease: 'sine.inOut' }, 'transmission+=1.9');

  /* ---------- PHASE 5 · HERO REVEAL — copy, gradient and interface ---------- */
  tl.fromTo(dom.bgAtmos, { opacity: 0 }, { opacity: 1, duration: 2.4, ease: 'sine.inOut' }, 'hero-=0.4')
    .fromTo(dom.heroEyebrow, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'none' }, 'hero')
    .set(dom.heroTitle, { opacity: 1 }, 'hero')
    .from(titleSplit.lines, { yPercent: 115, duration: 1.25, stagger: 0.1, ease: 'expo.out' }, 'hero+=0.05')
    .fromTo(
      dom.heroLede,
      { opacity: 0, y: 18 },
      { opacity: 1, y: 0, duration: 1.1, ease: 'power3.out' },
      'hero+=0.45',
    )
    .fromTo(
      dom.heroActions,
      { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 1, ease: 'power3.out' },
      'hero+=0.6',
    )
    .fromTo(dom.nav, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'none' }, 'hero+=0.9')
    .fromTo(
      dom.hudItems,
      { opacity: 0 },
      { opacity: 1, duration: 0.5, stagger: 0.12, ease: 'steps(3)' },
      'hero+=0.9',
    )
    .fromTo(dom.scrollCueInner, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'none' }, 'hero+=1.5');

  // Once played, restore the headline's natural text flow (responsive reflow)
  tl.eventCallback('onComplete', () => titleSplit.revert());

  return tl;
}

/** prefers-reduced-motion: no camera travel, no bursts — quick opacity only. */
function buildReducedIntro({ tl, state, dom, layout: L, items }) {
  gsap.set(state.camera, { z: L.hero.cameraZ });
  gsap.set(state.globe, {
    x: L.hero.globeX,
    y: L.hero.globeY,
    scale: L.hero.scale,
    tilt: L.hero.tilt,
    rotation: L.hero.rotation,
    rotationSpeed: L.rotationSpeed * 0.35,
  });
  items.forEach((item) => gsap.set(item, { visible: 1, burst: 1 }));
  gsap.set(state.markers, { pulse: 0 });
  gsap.set(state.transmission, { reach: 1, intensity: 0.3, flow: 0 });
  gsap.set(state.clouds, { drift: 0 });
  dom.signalCount.textContent = String(items.length).padStart(2, '0');

  tl.fromTo(state, { exposure: 0 }, { exposure: 1, duration: 0.8, ease: 'none' }, 0)
    .fromTo(state.stars, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'none' }, 0)
    .fromTo(state.atmosphere, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'none' }, 0)
    .fromTo(state.clouds, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'none' }, 0)
    .fromTo(
      [dom.bgAtmos, dom.logo, dom.nav, dom.heroEyebrow, dom.heroTitle, dom.heroLede, dom.heroActions, ...dom.hudItems, dom.scrollCueInner],
      { opacity: 0 },
      { opacity: 1, duration: 0.6, ease: 'none' },
      0.1,
    );
  return tl;
}
