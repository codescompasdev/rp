import {
    ArrowLeftRight,
    BarChart3,
    Boxes,
    Building2,
    CalendarClock,
    ClipboardList,
    Factory,
    HandCoins,
    History,
    LayoutDashboard,
    Mail,
    PackageCheck,
    Scale,
    ShieldCheck,
    Store,
    Truck,
    Users,
} from 'lucide-react';

/**
 * Moduli aplikacije (kao aplikacije na početnoj). Svaki modul ima svoje kartice u gornjoj traci.
 * roles: ko vidi modul/karticu (owner = vlasnik/admin/manager, worker = radnik).
 * Middleware i backend i dalje provjeravaju pristup.
 */
export const NAV_GROUPS = [
    {
        id: 'pregled',
        title: 'Pregled',
        icon: LayoutDashboard,
        bg: '#eef1ff',
        fg: '#3445c2',
        roles: ['owner'],
        items: [
            { name: 'Pregled poslovanja', path: '/dashboard', icon: LayoutDashboard },
            { name: 'Analitika ulaz/izlaz', path: '/reports', icon: BarChart3 },
        ],
    },
    {
        id: 'vaga',
        title: 'Vaga',
        icon: Scale,
        bg: '#e8f0ff',
        fg: '#1f55d6',
        roles: ['owner', 'worker'],
        items: [
            { name: 'Vaganje', path: '/gate', icon: Scale },
            { name: 'Najave prijema', path: '/gate/announcements', icon: CalendarClock },
        ],
    },
    {
        id: 'otkup',
        title: 'Otkup',
        icon: HandCoins,
        bg: '#e6f5ec',
        fg: '#137147',
        roles: ['owner', 'worker'],
        items: [
            { name: 'Fizička lica', path: '/gate/walk-in', icon: HandCoins },
            { name: 'Pravna lica', path: '/gate/walk-in-legal', icon: Building2 },
        ],
    },
    {
        id: 'skladiste',
        title: 'Skladište',
        icon: Boxes,
        bg: '#fdf2e2',
        fg: '#a35e0a',
        roles: ['owner', 'worker'],
        items: [
            { name: 'Materijali i stanje', path: '/inventory', icon: Boxes },
            { name: 'Analiza i knjiženje', path: '/inventory/transactions', icon: ArrowLeftRight },
        ],
    },
    {
        id: 'nabava',
        title: 'Nabava',
        icon: Factory,
        bg: '#e4f4f2',
        fg: '#0d6f66',
        roles: ['owner', 'worker'],
        items: [
            { name: 'Dobavljači', path: '/sourcing/suppliers', icon: Factory },
            { name: 'Narudžbe', path: '/sourcing/contracts', icon: ClipboardList },
        ],
    },
    {
        id: 'prodaja',
        title: 'Prodaja',
        icon: Truck,
        bg: '#fbede6',
        fg: '#a8492a',
        roles: ['owner', 'worker'],
        items: [
            { name: 'Prodaja na malo', path: '/gate/retail', icon: Store },
            { name: 'Prodajni nalozi', path: '/sales', icon: PackageCheck, roles: ['owner'] },
        ],
    },
    {
        id: 'admin',
        title: 'Administracija',
        icon: ShieldCheck,
        bg: '#f0f0ee',
        fg: '#3a3f47',
        roles: ['owner'],
        items: [
            { name: 'Korisnici', path: '/system/users', icon: Users },
            { name: 'Kontakt poruke', path: '/system/messages', icon: Mail },
            { name: 'Dnevnik radnji', path: '/system/logs', icon: History },
        ],
    },
];

export function visibleNavGroups(role) {
    return NAV_GROUPS
        .filter((group) => !group.roles || group.roles.includes(role))
        .map((group) => ({
            ...group,
            items: group.items.filter((item) => !item.roles || item.roles.includes(role)),
        }))
        .filter((group) => group.items.length > 0);
}

/** Najduže poklapanje putanje → aktivni modul i kartica (npr. /gate/walk-in ne aktivira i /gate). */
export function findActiveNav(pathname) {
    const path = String(pathname || '');
    let best = null;
    NAV_GROUPS.forEach((group) => {
        group.items.forEach((item) => {
            const matches = path === item.path || path.startsWith(`${item.path}/`);
            if (matches && (!best || item.path.length > best.item.path.length)) {
                best = { group, item };
            }
        });
    });
    return best;
}
