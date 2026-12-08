/**
 * Deep-space backdrop: a 2D canvas behind the whole page (not just the hero),
 * drawn once per viewport size. It holds no animation loop: GSAP's ticker
 * calls `update(state)`, which only sets the layer's opacity.
 *
 * Space as seen from orbit: no twinkle, a steep brightness distribution
 * (thousands of faint stars, a handful of bright ones) and the Milky Way as
 * a diagonal band of unresolved glow, dust lanes and crowded faint stars.
 */
export class Starfield {
  constructor({ canvas, maxDpr = 2 }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.maxDpr = maxDpr;
    this.lastOpacity = -1;
    this.width = 0;
    this.draw();
  }

  /** Seeded PRNG so a redraw (resize) keeps the same sky. */
  #rng(seed = 1977) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  resize() {
    // Mobile URL-bar show/hide changes only the height: keep the same sky.
    if (window.innerWidth === this.width) return;
    this.draw();
  }

  draw() {
    const w = window.innerWidth;
    const h = Math.max(window.innerHeight, document.documentElement.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    this.width = w;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const rand = this.#rng();
    const gauss = () => (rand() + rand() + rand() + rand() - 2) / 2; // ~N(0, 0.58)

    // Milky Way axis: lower-left → upper-right, passing behind the globe.
    const ax = { x: -0.1 * w, y: 1.05 * h };
    const bx = { x: 1.1 * w, y: -0.05 * h };
    const len = Math.hypot(bx.x - ax.x, bx.y - ax.y);
    const ux = (bx.x - ax.x) / len;
    const uy = (bx.y - ax.y) / len;
    const nx = -uy;
    const ny = ux;
    const bandWidth = Math.min(w, h) * 0.2;
    const onBand = (t, off) => ({ x: ax.x + ux * t * len + nx * off, y: ax.y + uy * t * len + ny * off });

    // 1. Unresolved glow: many soft, overlapping blobs.
    ctx.globalCompositeOperation = 'lighter';
    const blobs = Math.round(len / 5);
    for (let i = 0; i < blobs; i++) {
      const p = onBand(rand(), gauss() * bandWidth * 0.9);
      const r = bandWidth * (0.35 + rand() * 0.9);
      const a = 0.006 + rand() * 0.012;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(225, 230, 240, ${a})`);
      g.addColorStop(1, 'rgba(225, 230, 240, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }

    // 2. Dust lanes: carve darker filaments along the core of the band.
    ctx.globalCompositeOperation = 'destination-out';
    const lanes = Math.round(len / 9);
    for (let i = 0; i < lanes; i++) {
      const p = onBand(rand(), gauss() * bandWidth * 0.35);
      const r = bandWidth * (0.12 + rand() * 0.3);
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      g.addColorStop(0, `rgba(0, 0, 0, ${0.25 + rand() * 0.35})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }

    // 3. Stars. Density scales with viewport area.
    ctx.globalCompositeOperation = 'lighter';
    const count = Math.round((w * h) / 380);
    for (let i = 0; i < count; i++) {
      let x;
      let y;
      if (rand() < 0.4) {
        const p = onBand(rand(), gauss() * bandWidth * 1.1);
        x = p.x;
        y = p.y;
      } else {
        x = rand() * w;
        y = rand() * h;
      }
      if (x < -4 || y < -4 || x > w + 4 || y > h + 4) continue;

      // Three magnitude classes: ~1% bright, ~7% medium, the rest faint.
      const k = rand();
      const bright = k < 0.01;
      const r = bright ? 1.1 + rand() * 0.7 : k < 0.08 ? 0.65 + rand() * 0.35 : 0.3 + rand() * 0.3;
      const a = bright ? 0.85 + rand() * 0.15 : k < 0.08 ? 0.5 + rand() * 0.3 : 0.14 + Math.pow(rand(), 1.5) * 0.36;
      // Subtle stellar colour, nearly grey to suit the black-and-white Earth.
      const tint = rand();
      const c = tint < 0.15 ? '220, 228, 255' : tint > 0.9 ? '255, 240, 222' : '255, 255, 255';

      if (bright) {
        const glow = r * 4.5;
        const g = ctx.createRadialGradient(x, y, 0, x, y, glow);
        g.addColorStop(0, `rgba(${c}, ${a * 0.3})`);
        g.addColorStop(1, `rgba(${c}, 0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x - glow, y - glow, glow * 2, glow * 2);
      }
      ctx.fillStyle = `rgba(${c}, ${a})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** GSAP ticker callback: intro fade × per-section dimming. */
  update = (state) => {
    const o = Math.round(state.stars.opacity * state.scroll.starfield * 1000) / 1000;
    if (o !== this.lastOpacity) {
      this.canvas.style.opacity = String(o);
      this.lastOpacity = o;
    }
  };
}
