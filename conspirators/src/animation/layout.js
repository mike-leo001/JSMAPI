/**
 * Composition presets in world units. The camera looks down -Z at the origin
 * (fov 32°), so at z≈6.4 the visible half-height is ~1.8 units.
 * Each preset describes where the globe *rests* for a section; timelines tween
 * between them and never hard-code positions themselves.
 */
export function getLayout({ isMobile }) {
  if (isMobile) {
    return {
      intro: { cameraZ: 17, globeX: 0, globeY: 0.1, tilt: 0.7, rotation: -1.6 },
      hero: { cameraZ: 7.4, globeX: 0, globeY: 1.0, scale: 0.8, tilt: 0.38, rotation: -0.8 },
      heroScroll: { cameraZ: -0.5, y: 0.12 },
      manifesto: { x: 0.55, y: 0.95, scale: 0.4, visibility: 0.22 },
      invitation: { y: 2.2 },
      rotationSpeed: 0.022,
    };
  }
  return {
    intro: { cameraZ: 16, globeX: 0.35, globeY: -0.15, tilt: 0.7, rotation: -1.6 },
    hero: { cameraZ: 6.4, globeX: 1.3, globeY: -0.05, scale: 1, tilt: 0.38, rotation: -0.8 },
    heroScroll: { cameraZ: -0.7, y: 0.08 },
    manifesto: { x: 0.9, y: 1.18, scale: 0.28, visibility: 0.42 }, // recede: photoreal globe competes with copy
    invitation: { y: 2.1 },
    rotationSpeed: 0.02,
  };
}
