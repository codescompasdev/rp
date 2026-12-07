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
        id: 'vaga',
        title: 'Vaga',
        icon: Scale,
        bg: '#e8f0ff',
        fg: '#1f55d6',
        roles: ['owner', 'worker'],
        items: [
            { name: 'Vaganje', path: '/gate', icon: Scale, desc: 'Mjerenja, zatvaranje i štampa' },
            { name: 'Najave prijema', path: '/gate/announcements', icon: CalendarClock, desc: 'Ko dolazi i kada' },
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
            { name: 'Fizička lica', path: '/gate/walk-in', icon: HandCoins, desc: 'Otkup od građana, isplata' },
            { name: 'Pravna lica', path: '/gate/walk-in-legal', icon: Building2, desc: 'Otkup od firmi (dobavljača)' },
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
            { name: 'Materijali i stanje', path: '/inventory', icon: Boxes, desc: 'Katalog, cijene i stanje' },
            { name: 'Analiza i knjiženje', path: '/inventory/transactions', icon: ArrowLeftRight, desc: 'Ulazi, izlazi, konverzije' },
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
            { name: 'Dobavljači', path: '/sourcing/suppliers', icon: Factory, desc: 'Partneri i njihove isporuke' },
            { name: 'Narudžbe', path: '/sourcing/contracts', icon: ClipboardList, desc: 'Kupovina i prodaja po planu' },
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
            { name: 'Prodaja na malo', path: '/gate/retail', icon: Store, desc: 'Prodaja bez vage, naplata' },
            { name: 'Prodajni nalozi', path: '/sales', icon: PackageCheck, roles: ['owner'], desc: 'Nalozi i izdavanje robe' },
        ],
    },
    {
        id: 'pregled',
        title: 'Pregled',
        icon: LayoutDashboard,
        bg: '#eef1ff',
        fg: '#3445c2',
        roles: ['owner'],
        items: [
            { name: 'Pregled poslovanja', path: '/dashboard', icon: LayoutDashboard, desc: 'Brojke, tok robe i narudžbe' },
            { name: 'Analitika ulaz/izlaz', path: '/reports', icon: BarChart3, desc: 'Kretanje po danima i štampa' },
        ],
    },
    {
        id: 'admin',
        title: 'Administracija',
        short: 'Admin',
        icon: ShieldCheck,
        bg: '#f0f0ee',
        fg: '#3a3f47',
        roles: ['owner'],
        items: [
            { name: 'Korisnici', path: '/system/users', icon: Users, desc: 'Pristup, uloge i PIN' },
            { name: 'Kontakt poruke', path: '/system/messages', icon: Mail, desc: 'Upiti sa web stranice' },
            { name: 'Dnevnik radnji', path: '/system/logs', icon: History, desc: 'Ko je šta radio i kada' },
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
