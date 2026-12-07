'use client';

import { useEffect } from 'react';

/**
 * Na telefonu tabele postaju kartice (CSS: table[data-stack]). Ovdje svaka ćelija dobija
 * naziv svoje kolone iz zaglavlja (data-label), pa kartica pokazuje "Kolona  vrijednost".
 * Tabela koja to ne želi dobija atribut data-nostack.
 */
export default function ResponsiveTables() {
    useEffect(() => {
        let frame = 0;
        const label = () => {
            document.querySelectorAll('.app-main table:not([data-nostack])').forEach((table) => {
                const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
                if (!heads.length) return;
                if (!table.hasAttribute('data-stack')) table.setAttribute('data-stack', '');
                table.querySelectorAll('tbody tr, tfoot tr').forEach((row) => {
                    [...row.children].forEach((cell, i) => {
                        const text = heads[i] || '';
                        if (cell.getAttribute('data-label') !== text) cell.setAttribute('data-label', text);
                    });
                });
            });
        };
        label();
        // samo dodavanje/brisanje elemenata; promjena atributa ne pokreće ponovo (nema petlje)
        const observer = new MutationObserver(() => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(label);
        });
        observer.observe(document.body, { childList: true, subtree: true });
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
        };
    }, []);
    return null;
}
