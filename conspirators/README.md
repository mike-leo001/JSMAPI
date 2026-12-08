# Conspirators — landing page

A landing page for Conspirators, a creator and influencer marketing agency for climate communication. It has a photoreal Three.js Earth, and GSAP orchestrates the motion.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # → dist/
npm run preview
```

## Architecture

The page has **one animation loop**, the GSAP ticker. Three.js never runs its own `requestAnimationFrame`.

```
GSAP timelines / ScrollTrigger / pointer input
            │  tween plain numbers
            ▼
     sceneState (src/scene/state.js)
            │  read every tick
            ▼
GlobeScene.tick()  ← gsap.ticker.add(scene.tick)
```

| Concern | Owner |
| --- | --- |
| Earth, clouds, atmosphere, stars, markers, camera, rendering | `src/scene/GlobeScene.js` (Three.js) |
| Intro: 5 labelled phases (reveal → arrival → signal → transmission → hero) | `src/animation/intro.js` |
| Scroll: Hero → Manifesto → Invitation | `src/animation/scroll.js` |
| Drag/inertia, marker hover, intro skip, HUD, form | `src/animation/interactions.js` |
| Wiring, `gsap.matchMedia`, refresh, cleanup | `src/animation/orchestrator.js` |
| Breakpoint presets (globe position, camera, rotation speed) | `src/animation/layout.js` |
| Simple hovers | CSS |

Each part of `sceneState` has a single owner, so tweens never fight:

- **The intro** owns `globe`, `camera`, `markers` and `transmission`.
- **Scroll** owns only `state.scroll` (an additive offset).
- **Pointer input** owns only `state.interaction`.
- **The scene** integrates spin and signal flow itself.

`gsap.matchMedia()` (`isDesktop` / `isMobile` / `reduced`) rebuilds everything when a breakpoint or the motion preference changes, and it reverts every tween, ScrollTrigger and SplitText on the way out. ScrollTriggers have ids. In dev, run `__conspirators.app.triggers()` in the console to list them.

`prefers-reduced-motion` gets an opacity-only intro, no scrubbed camera moves, and slower rotation.

## Earth rendering

The Earth uses custom shaders with ACES tone mapping:

- A black-and-white grade (`sceneState.mono`: 1 = monochrome, 0 = natural colour; tweenable).
- Day/night blend with city lights.
- Warm twilight at the terminator.
- Ocean specular glint.
- Bump mapping.
- A separate cloud shell that casts shadows.
- A Rayleigh-style limb haze and an atmosphere shell.

Deep space is a separate 2D canvas behind the whole page (`src/scene/Starfield.js`): stars in three brightness classes, a Milky Way band with dust lanes, drawn once per viewport width. GSAP only sets its opacity (intro fade, then dimmed per section via `state.scroll.starfield`).

Phones and tablets get 2K textures and a lower pixel ratio. Desktop gets 4K.

**Texture credit:** NASA Visible Earth: Blue Marble (day) and Black Marble (night lights). The files are the packaged versions from the three.js examples (MIT): `public/textures/earth/`.

## Placeholders to replace

- **Logo:** the header mark is a placeholder (a gold core with broadcast arcs). Swap in the official SVG, keep the `#receiver` element at the point where transmission lines should converge, and keep the `.logo__core` and `.logo__wave` classes if you want the intro reveal.
- **Footage:** the manifesto figure lazy-loads `/media/manifesto-footage.mp4` (add it at `public/media/`), with an illustrated fallback until the file exists.
- **Form:** there is no backend yet. Submitting dispatches a bubbling `conspirators:contact` `CustomEvent` from the form, with the field values in `event.detail`. Hook your endpoint or CRM there.
- **Fonts:** Fraunces, JetBrains Mono and Caveat (Google Fonts) stand in. The live site's brand fonts couldn't be verified.
- **Marker pins** (`MARKER_SITES` in `src/scene/state.js`): city-level pins inferred from public work on conspirators.co. Confirm them with the team.
- **Copy:** adapted from conspirators.co. Review the stat card source and the quote attribution before launch.

## Budget

- JS is about 700 KB minified (about 190 KB gzip), mostly Three.js and GSAP.
- Textures are about 3 MB at 4K and about 0.8 MB at 2K, with one set loaded per device class.
- The intro starts when fonts and textures are ready, or after 2.5 s, whichever comes first.
