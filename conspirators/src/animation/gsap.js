/**
 * Single place where GSAP and its plugins are registered.
 * Every module imports gsap from here so plugins are registered exactly once.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';

gsap.registerPlugin(ScrollTrigger, SplitText, DrawSVGPlugin);

gsap.defaults({ ease: 'power3.out', duration: 1 });

// Mobile browsers fire resize when the URL bar shows/hides; refreshing on that
// causes jumps mid-scroll. The canvas is sized to 100lvh so it doesn't care.
ScrollTrigger.config({ ignoreMobileResize: true });

// The globe never needs catch-up frames after a tab switch.
gsap.ticker.lagSmoothing(500, 33);

export { gsap, ScrollTrigger, SplitText, DrawSVGPlugin };
