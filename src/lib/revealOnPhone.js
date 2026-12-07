/** Telefon/tablet: detalj je ispod liste, pa ga nakon izbora stavke dovedi na ekran. */
export function revealOnPhone(getElement) {
    if (typeof window === 'undefined' || !window.matchMedia('(max-width: 1100px)').matches) return;
    requestAnimationFrame(() => getElement()?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
}
