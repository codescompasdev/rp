import gsap from 'gsap';

// GSAP animacije samo kad korisnik nije isključio animacije u sistemu (pristupačnost).
export function motionOk() {
    return typeof window !== 'undefined' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Lagani ulaz elemenata: blago podizanje + fade, jedan za drugim. */
export function revealIn(targets, options = {}) {
    if (!motionOk() || !targets) return;
    gsap.fromTo(targets, { y: 10, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.35, ease: 'power2.out', stagger: 0.03, clearProps: 'transform,opacity,visibility', ...options });
}

/** Trešnja za pogrešan unos (npr. PIN). */
export function shake(target) {
    if (!motionOk() || !target) return;
    gsap.fromTo(target, { x: -10 }, { x: 0, duration: 0.5, ease: 'elastic.out(1, 0.3)', clearProps: 'transform' });
}

export { gsap };
