import { gsap, ScrollTrigger } from './gsap.js';
import { getLayout } from './layout.js';
import { buildIntro } from './intro.js';
import { buildScroll } from './scroll.js';
import { bindForm, bindGlobeInteractions, bindHud, bindIntroSkip } from './interactions.js';

/**
 * The single entry point for motion on the page.
 *
 *  ┌──────────── gsap.ticker (the ONE rAF loop) ────────────┐
 *  │  tweens / timelines / ScrollTriggers update `state`     │
 *  │  → GlobeScene.tick() reads `state`, renders Three.js    │
 *  │  → HUD readouts                                         │
 *  └─────────────────────────────────────────────────────────┘
 *
 * Everything time-based is created inside one gsap.matchMedia() context, keyed
 * on breakpoint + reduced-motion. When a condition flips, GSAP reverts every
 * tween, ScrollTrigger and SplitText created in it, and we rebuild cleanly —
 * no duplicate triggers, no orphaned listeners.
 */
export function createOrchestrator({ scene, starfield, state, dom }) {
  const root = document.documentElement;
  root.classList.add('app-ready');

  let introPlayed = false;
  const mm = gsap.matchMedia();

  if (scene) gsap.ticker.add(scene.tick);
  const tickStars = () => starfield.update(state);
  gsap.ticker.add(tickStars);

  mm.add(
    {
      isMobile: '(max-width: 767px)',
      isDesktop: '(min-width: 768px)',
      reduced: '(prefers-reduced-motion: reduce)',
    },
    (context) => {
      const { isMobile, reduced } = context.conditions;
      const layout = getLayout({ isMobile });

      const intro = buildIntro({ state, dom, layout, reduced });
      intro.call(() => {
        introPlayed = true;
        root.classList.add('intro-done');
      });

      buildScroll({ state, dom, layout, reduced, isMobile });

      // Rebuilds (breakpoint change) and deep links skip straight to the end.
      const arrivedMidPage = window.scrollY > window.innerHeight * 0.3;
      let unbindSkip = null;
      if (introPlayed || arrivedMidPage) {
        intro.progress(1);
      } else {
        intro.play();
        unbindSkip = bindIntroSkip(intro);
      }

      const unbind = [
        unbindSkip,
        scene && bindGlobeInteractions({ scene, state, dom, reduced }),
        bindHud({ scene, dom }),
        bindForm({ dom, reduced }),
      ];

      return () => unbind.forEach((fn) => fn?.());
    },
  );

  /* -------- layout sync: keep WebGL + ScrollTrigger measurements fresh -------- */

  const onResize = () => {
    scene?.resize();
    starfield.resize();
  };
  const onRefresh = () => scene?.measureReceiver();
  const refresh = () => ScrollTrigger.refresh();

  window.addEventListener('resize', onResize);
  ScrollTrigger.addEventListener('refresh', onRefresh);
  // Late assets can shift layout: web fonts, images, the footage poster.
  window.addEventListener('load', refresh, { once: true });
  document.fonts?.addEventListener?.('loadingdone', refresh);

  return {
    /** Live ScrollTrigger ids — handy for spotting duplicates while developing. */
    triggers: () => ScrollTrigger.getAll().map((t) => t.vars.id || '(anon)'),
    destroy() {
      mm.revert();
      if (scene) gsap.ticker.remove(scene.tick);
      gsap.ticker.remove(tickStars);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('load', refresh);
      ScrollTrigger.removeEventListener('refresh', onRefresh);
      document.fonts?.removeEventListener?.('loadingdone', refresh);
    },
  };
}
