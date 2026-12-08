import { localYmd, toNum } from '@/lib/format';

/** Kretanje robe iz vaganja/otkupa: zajedničko za stranicu materijala i karticu komitenta. */

export const PERIODS = [
    { value: '30', label: '30 dana' },
    { value: '90', label: '90 dana' },
    { value: 'year', label: 'Ova godina' },
    { value: 'all', label: 'Sve' },
];

export const DIRECTIONS = [
    { value: 'in', label: 'Ulaz' },
    { value: 'out', label: 'Izlaz' },
];

// vaga (IN/OUT, zatvoreno) i otkup/maloprodaja (POS/POS_OUT, završeno); stornirano se ne računa
export const DIRECTION_OF = { IN: 'in', POS: 'in', OUT: 'out', POS_OUT: 'out' };
export const SOURCE = { IN: 'Vaga', POS: 'Otkup', OUT: 'Vaga', POS_OUT: 'Maloprodaja' };
export const isDone = (t) => ['zatvoren', 'completed'].includes(String(t.status || '').toLowerCase());
export const partnerOf = (t) => t.supplier?.name || t.driver || 'Bez komitenta';
export const partnerKey = (t) => t.supplierId || `p:${partnerOf(t).toLowerCase()}`;

/** Kartica komitenta: firma po ID-u, fizičko lice po imenu. */
export function partnerHref({ supplierId, name }) {
    if (supplierId) return `/sourcing/suppliers/${supplierId}`;
    return name && name !== 'Bez komitenta' ? `/sourcing/suppliers/osoba?ime=${encodeURIComponent(name)}` : null;
}

export function periodStart(period) {
    const d = new Date();
    if (period === 'year') return `${d.getFullYear()}-01-01`;
    if (period === 'all') return null;
    d.setDate(d.getDate() - Number(period));
    return localYmd(d);
}

/** Zbir kretanja po ključu (komitent ili materijal), najveća količina prva. */
export function groupMoves(moves, keyOf, describe) {
    const map = new Map();
    for (const t of moves) {
        const key = keyOf(t);
        const g = map.get(key) || { key, ...describe(t), count: 0, kg: 0, km: 0, last: t.date };
        g.count += 1;
        g.kg += toNum(t.net);
        g.km += toNum(t.total);
        if (new Date(t.date) > new Date(g.last)) g.last = t.date;
        map.set(key, g);
    }
    return [...map.values()].sort((a, b) => b.kg - a.kg);
}
