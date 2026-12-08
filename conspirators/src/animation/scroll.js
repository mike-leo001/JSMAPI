import { gsap, ScrollTrigger, SplitText } from './gsap.js';

/**
 * Scroll choreography.
 *
 * Two kinds of animation, used deliberately:
 *   SCRUBBED  – only the globe/camera handoff and background composition
 *               between sections. These *are* the scroll: position = progress.
 *   TRIGGERED – typography, footage, annotations, form. They play once, at
 *               their own tempo, when they enter view. Text should never be
 *               half-revealed because a visitor paused mid-scroll.
 *
 * Globe state is written only to `state.scroll` (never to the intro's
 * properties), and DOM fades use wrappers the intro doesn't touch, so the two
 * systems compose instead of fighting.
 *
 * Every ScrollTrigger gets an `id`; buildScroll runs inside a gsap.matchMedia
 * context that reverts them all before any rebuild → no duplicates.
 */
export function buildScroll({ state, dom, layout: L, reduced, isMobile }) {
  const scrub = isMobile ? 0.6 : 1;

  /* ================= SCRUBBED: globe + atmosphere composition ================= */

  if (!reduced) {
    // EARTH / HERO — copy holds (CSS sticky) while the camera leans in slightly.
    gsap.timeline({
      defaults: { ease: 'none' },
      scrollTrigger: { id: 'hero:camera', trigger: dom.hero, start: 'top top', end: 'bottom bottom', scrub },
    })
      .fromTo(
        state.scroll,
        { cameraZ: 0, y: 0 },
        { cameraZ: L.heroScroll.cameraZ, y: L.heroScroll.y, immediateRender: false },
        0,
      )
      .to(dom.scrollCue, { opacity: 0, duration: 0.4 }, 0);
  }

  // HERO → MANIFESTO — globe rises and shrinks; space darkens.
  const toManifesto = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { id: 'manifesto:enter', trigger: dom.manifesto, start: 'top bottom', end: 'top 12%', scrub },
  });
  if (reduced) {
    toManifesto.fromTo(
      state.scroll,
      { visibility: 1, signal: 1 },
      { visibility: 0.35, signal: 0, immediateRender: false },
      0,
    );
  } else {
    toManifesto.fromTo(
      state.scroll,
      { x: 0, y: L.heroScroll.y, scale: 1, visibility: 1 },
      {
        x: L.manifesto.x,
        y: L.manifesto.y,
        scale: L.manifesto.scale,
        visibility: L.manifesto.visibility, // recede behind the copy
        ease: 'power1.inOut',
        immediateRender: false,
      },
      0,
    )
      // Signals go quiet first, so lines never cross the reading column.
      .fromTo(state.scroll, { signal: 1 }, { signal: 0, duration: 0.35, immediateRender: false }, 0);
  }
  toManifesto
    // Space stays behind the copy, just quieter so text reads first.
    .fromTo(state.scroll, { starfield: 1 }, { starfield: 0.6, immediateRender: false }, 0)
    .fromTo(dom.bgDark, { opacity: 0 }, { opacity: 1, immediateRender: false }, 0)
    .to(dom.heroCopy, reduced ? { opacity: 0, duration: 0.3 } : { opacity: 0, y: -40, duration: 0.3 }, 0)
    .to(dom.hud, { opacity: 0, duration: 0.25 }, 0);

  // MANIFESTO → INVITATION — leave the globe behind entirely.
  gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { id: 'invitation:enter', trigger: dom.invitation, start: 'top bottom', end: 'top 30%', scrub },
  })
    .fromTo(
      state.scroll,
      reduced ? { visibility: 0.35 } : { visibility: L.manifesto.visibility, y: L.manifesto.y },
      reduced
        ? { visibility: 0, immediateRender: false }
        : { visibility: 0, y: L.manifesto.y + L.invitation.y, ease: 'power2.in', immediateRender: false },
      0,
    )
    .fromTo(dom.bgInvite, { opacity: 0 }, { opacity: 1, immediateRender: false }, 0)
    .fromTo(state.scroll, { starfield: 0.6 }, { starfield: 0.45, immediateRender: false }, 0);

  /* ================= TRIGGERED: manifesto ================= */

  revealLines(dom.manifestoTitle, { reduced, start: 'top 82%', stagger: 0.12, duration: 1.3 });
  // Paragraphs contain nested highlights/annotations with their own tweens, so
  // they reveal as blocks (SplitText.revert() would rebuild their DOM).
  dom.paragraphs.forEach((p) =>
    gsap.from(p, {
      opacity: 0,
      ...(reduced ? {} : { y: 34 }),
      duration: reduced ? 0.6 : 1.2,
      ease: 'power3.out',
      scrollTrigger: { trigger: p, start: 'top 88%', once: true },
    }),
  );

  // Footage: the frame resolves like a projector warming up.
  gsap
    .timeline({ scrollTrigger: { id: 'manifesto:footage', trigger: dom.footage, start: 'top 80%', once: true } })
    .from(dom.footageFrame, reduced ? { opacity: 0, duration: 0.6 } : { opacity: 0, y: 50, duration: 1.4 })
    .from(dom.footageFallback, reduced ? { duration: 0 } : { scale: 1.18, duration: 2.6, ease: 'power2.out' }, 0)
    .from(dom.footageHud, { opacity: 0, duration: 0.4, ease: 'steps(4)' }, 0.8)
    .from(dom.footageCaption, { opacity: 0, duration: 0.8 }, 0.9);

  // Lazy-load + play/pause the real footage only while it's on screen.
  if (dom.video) {
    ScrollTrigger.create({
      id: 'manifesto:video',
      trigger: dom.footage,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: ({ isActive }) => toggleVideo(dom.video, isActive && !reduced),
    });
  }

  // Highlighter swipes run independently, a beat after their sentence appears.
  dom.highlights.forEach((bar) =>
    gsap.from(bar, {
      scaleX: 0,
      duration: reduced ? 0.01 : 0.9,
      delay: reduced ? 0 : 0.7,
      ease: 'power2.inOut',
      scrollTrigger: { trigger: bar, start: 'top 88%', once: true },
    }),
  );

  // Hand-drawn annotations: each draws on its own, slightly late, like a pen.
  dom.inlineAnnotations.forEach((path) =>
    gsap.from(
      path,
      reduced
        ? { opacity: 0, duration: 0.5, scrollTrigger: { trigger: path.closest('p'), start: 'top 75%', once: true } }
        : {
            drawSVG: 0,
            duration: 1.1,
            delay: 0.9,
            ease: 'power1.inOut',
            scrollTrigger: { trigger: path.closest('p'), start: 'top 75%', once: true },
          },
    ),
  );

  // Margin note is "written", then the arrow is drawn toward the text.
  gsap
    .timeline({ scrollTrigger: { id: 'manifesto:margin', trigger: dom.marginNote, start: 'top 82%', once: true } })
    .from(dom.marginNote, reduced ? { opacity: 0, duration: 0.6 } : { opacity: 0, x: -12, duration: 1, ease: 'power2.out' }, 0.4)
    .from(dom.bigAnnotations, reduced ? { opacity: 0, duration: 0.6 } : { drawSVG: 0, duration: 0.9, ease: 'power1.inOut' }, 0.9);

  // Collage documents drop onto the desk.
  gsap.from(dom.docs, {
    opacity: 0,
    ...(reduced ? {} : { y: 70, rotation: (i) => (i % 2 ? 9 : -9) }),
    duration: reduced ? 0.6 : 1.3,
    stagger: 0.18,
    ease: 'power3.out',
    scrollTrigger: { id: 'manifesto:collage', trigger: dom.collage, start: 'top 95%', once: true },
  });

  /* ================= TRIGGERED: invitation ================= */

  const invite = gsap.timeline({
    defaults: { ease: 'power3.out' },
    scrollTrigger: { id: 'invitation:reveal', trigger: dom.invitation, start: 'top 55%', once: true },
  });
  if (reduced) {
    invite.from(
      [dom.silhouetteLight, dom.silhouette, dom.invEyebrow, dom.invTitle, dom.invLede, ...dom.fields, dom.cta],
      { opacity: 0, duration: 0.6, stagger: 0.05 },
    );
  } else {
    const titleSplit = SplitText.create(dom.invTitle, { type: 'lines', mask: 'lines', linesClass: 'split-line' });
    invite
      .from(dom.silhouetteLight, { opacity: 0, scale: 0.55, duration: 2, ease: 'power2.out' }, 0)
      .from(dom.silhouetteLines, { drawSVG: 0, duration: 1.6, stagger: 0.14, ease: 'power1.inOut' }, 0.1)
      .from(dom.silhouetteFill, { opacity: 0, duration: 1.4, ease: 'sine.inOut' }, 0.7)
      .from(dom.silhouetteHatch, { opacity: 0, duration: 1.2, ease: 'sine.inOut' }, 1.2)
      .from(dom.invEyebrow, { opacity: 0, duration: 0.8, ease: 'none' }, 0.3)
      .from(titleSplit.lines, { yPercent: 115, duration: 1.2, stagger: 0.1, ease: 'expo.out' }, 0.4)
      .from(dom.invLede, { opacity: 0, y: 16, duration: 1 }, 0.7)
      .from(dom.fields, { opacity: 0, y: 26, duration: 0.9, stagger: 0.12 }, 0.85)
      .from(dom.cta, { opacity: 0, y: 18, duration: 0.9 }, 1.25)
      .from(dom.silhouetteRipples, { drawSVG: 0, duration: 0.6, stagger: 0.15, ease: 'power2.out' }, 1.5)
      .add(() => {
        titleSplit.revert();
        // The creator keeps "broadcasting": a slow, quiet loop.
        gsap.to(dom.silhouetteRipples, {
          opacity: 0.25,
          duration: 1.1,
          stagger: { each: 0.25, repeat: -1, yoyo: true },
          ease: 'sine.inOut',
        });
      });
  }
}

/** Line-by-line masked reveal that plays once and then restores natural flow. */
function revealLines(el, { reduced, start = 'top 85%', stagger = 0.08, duration = 1.1 }) {
  if (!el) return;
  if (reduced) {
    gsap.from(el, { opacity: 0, duration: 0.6, ease: 'none', scrollTrigger: { trigger: el, start, once: true } });
    return;
  }
  let played = false;
  SplitText.create(el, {
    type: 'lines',
    mask: 'lines',
    linesClass: 'split-line',
    autoSplit: true, // re-split on resize / font load until it has played
    onSplit(self) {
      if (played) return undefined;
      return gsap.from(self.lines, {
        yPercent: 110,
        duration,
        stagger,
        ease: 'expo.out',
        scrollTrigger: { trigger: el, start, once: true },
        onComplete: () => {
          played = true;
          self.revert();
        },
      });
    },
  });
}

function toggleVideo(video, play) {
  if (play) {
    if (!video.src && video.dataset.src) {
      video.addEventListener('canplay', () => video.classList.add('is-ready'), { once: true });
      video.addEventListener('error', () => video.remove(), { once: true }); // keep CSS fallback
      video.src = video.dataset.src;
    }
    video.play?.().catch(() => {});
  } else if (!video.paused) {
    video.pause();
  }
}
