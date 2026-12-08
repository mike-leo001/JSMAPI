import { gsap, ScrollTrigger } from './gsap.js';
import { MARKER_SITES } from '../scene/state.js';

/**
 * Pointer → state. Input writes to `state.interaction` / marker `hover`
 * values; GSAP provides the easing (inertia, settle, hover), and the scene
 * picks it all up on the next tick. No extra animation loops.
 */
export function bindGlobeInteractions({ scene, state, dom, reduced }) {
  const { canvas, tooltip } = dom;
  const I = state.interaction;
  const items = state.markers.items;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  let lastT = 0;
  let vel = 0;

  const radPerPx = () => 3.4 / Math.max(canvas.clientWidth, 320);

  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    lastT = performance.now();
    vel = 0;
    gsap.killTweensOf(I, 'velocity,dragTilt');
    I.velocity = 0;
    gsap.to(I, { autoRotate: 0, duration: 0.5, ease: 'power2.out', overwrite: 'auto' });
    canvas.setPointerCapture?.(e.pointerId);
  }

  function onMove(e) {
    if (dragging) {
      const now = performance.now();
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      const dt = Math.max(now - lastT, 8) / 1000;
      const k = radPerPx();
      I.offset += dx * k;
      I.dragTilt = gsap.utils.clamp(-0.35, 0.35, I.dragTilt + dy * k * 0.5);
      vel = gsap.utils.interpolate(vel, (dx * k) / dt, 0.5);
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = now;
    }
    if (e.pointerType === 'mouse') scene.setPointer(e.clientX, e.clientY, !dragging);
  }

  function onUp() {
    if (!dragging) return;
    dragging = false;
    I.velocity = gsap.utils.clamp(-3, 3, vel);
    gsap.to(I, { velocity: 0, duration: reduced ? 0.5 : 2.2, ease: 'power3.out' });
    gsap.to(I, { dragTilt: 0, duration: reduced ? 0.5 : 1.8, ease: 'power3.inOut' });
    gsap.to(I, { autoRotate: 1, duration: 2, delay: 0.6, ease: 'sine.inOut' });
  }

  function onLeave() {
    scene.clearPointer();
  }

  scene.onHoverChange = (next, prev) => {
    if (prev !== -1) gsap.to(items[prev], { hover: 0, duration: 0.4, ease: 'power2.out', overwrite: 'auto' });
    if (next !== -1) {
      gsap.to(items[next], { hover: 1, duration: 0.35, ease: 'power2.out', overwrite: 'auto' });
      const site = MARKER_SITES[next];
      tooltip.querySelector('.marker-tip__tag').textContent = site.tag;
      tooltip.querySelector('.marker-tip__label').textContent = site.label;
    }
    tooltip.classList.toggle('is-visible', next !== -1);
    canvas.classList.toggle('is-hovering', next !== -1);
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', onLeave);

  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', onUp);
    canvas.removeEventListener('pointercancel', onUp);
    canvas.removeEventListener('pointerleave', onLeave);
    scene.onHoverChange = null;
    tooltip.classList.remove('is-visible');
  };
}

/** Any intent to interact fast-forwards the entrance — never hold people hostage. */
export function bindIntroSkip(intro) {
  const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
  const skip = () => {
    off();
    if (intro.progress() < 1) gsap.to(intro, { timeScale: 4, duration: 0.35, ease: 'power1.in' });
  };
  const off = () => events.forEach((e) => window.removeEventListener(e, skip));
  events.forEach((e) => window.addEventListener(e, skip, { passive: true }));
  return off;
}

/** HUD readouts (timecode + facing coordinates), driven by GSAP's ticker. */
export function bindHud({ scene, dom }) {
  const start = gsap.ticker.time;
  let frame = 0;
  const heroTrigger = ScrollTrigger.create({ id: 'hero:hud', trigger: dom.hero, start: 'top bottom', end: 'bottom top' });

  const update = (time) => {
    if (++frame % 3 || !heroTrigger.isActive) return;
    const t = time - start;
    const pad = (n) => String(Math.floor(n)).padStart(2, '0');
    dom.timecode.textContent = `${pad(t / 3600)}:${pad((t / 60) % 60)}:${pad(t % 60)}:${pad((t * 24) % 24)}`;
    if (scene) {
      const { lat, lon } = scene.getFacingCoordinates();
      const deg = (v, w) => String(Math.floor(Math.abs(v))).padStart(w, '0');
      const min = (v) => String(Math.floor((Math.abs(v) % 1) * 60)).padStart(2, '0');
      dom.coords.textContent = `${deg(lat, 2)}°${min(lat)}′${lat >= 0 ? 'N' : 'S'} · ${deg(lon, 3)}°${min(lon)}′${lon >= 0 ? 'E' : 'W'}`;
    }
  };
  gsap.ticker.add(update);
  return () => {
    gsap.ticker.remove(update);
    heroTrigger.kill();
  };
}

/** Contact form: client-side only — wire `conspirators:contact` to the real endpoint. */
export function bindForm({ dom, reduced }) {
  const { form, status, cta } = dom;
  const label = cta.querySelector('.cta__label');
  const email = form.querySelector('input[type="email"]');

  const onSubmit = (e) => {
    e.preventDefault();
    if (!email.checkValidity() || !email.value) {
      email.setAttribute('aria-invalid', 'true');
      status.textContent = 'We need a valid email address to reach you.';
      email.focus();
      return;
    }
    email.removeAttribute('aria-invalid');
    const data = Object.fromEntries(new FormData(form));
    form.dispatchEvent(new CustomEvent('conspirators:contact', { bubbles: true, detail: data }));

    cta.disabled = true;
    label.textContent = 'Sending…';
    gsap
      .timeline()
      .to(form.querySelectorAll('.field'), {
        opacity: 0.35,
        duration: reduced ? 0.2 : 0.5,
        stagger: reduced ? 0 : 0.06,
        ease: 'power2.out',
      })
      .add(() => {
        label.textContent = 'Sent';
        status.textContent = 'Thank you — we can’t wait to conspire together!';
        form.reset();
      }, reduced ? 0.3 : 1.1)
      .to(form.querySelectorAll('.field'), { opacity: 1, duration: 0.6 }, '+=1.2')
      .add(() => {
        cta.disabled = false;
        label.textContent = 'Start conspiring';
      });
  };

  const onInput = () => email.removeAttribute('aria-invalid');
  form.addEventListener('submit', onSubmit);
  email.addEventListener('input', onInput);
  return () => {
    form.removeEventListener('submit', onSubmit);
    email.removeEventListener('input', onInput);
  };
}
