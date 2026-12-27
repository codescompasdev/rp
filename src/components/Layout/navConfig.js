import {
    ArrowLeftRight,
    BarChart3,
    Boxes,
    Briefcase,
    Building2,
    Bell,
    BellRing,
    CalendarClock,
    CircleDot,
    Coins,
    ClipboardList,
    Factory,
    FileCheck,
    FileSpreadsheet,
    Folder,
    Fuel,
    HandCoins,
    History,
    LayoutDashboard,
    Mail,
    Map,
    Package,
    PackageCheck,
    Recycle,
    Scale,
    ShieldCheck,
    ShoppingCart,
    Star,
    Store,
    TrendingUp,
    Truck,
    UserRound,
    Users,
    Warehouse,
    Wrench,
} from 'lucide-react';

/**
 * Sve stranice aplikacije. roles: ko vidi stranicu (owner = vlasnik/admin/manager, worker = radnik, fleet = voditelj parka).
 * Middleware i backend i dalje provjeravaju pristup; meni samo sakriva.
 */
export const PAGES = {
    '/gate': { name: 'Vaganje', icon: Scale, desc: 'Mjerenja, zatvaranje i štampa' },
    '/gate/announcements': { name: 'Najave prijema', icon: CalendarClock, desc: 'Ko dolazi i kada' },
    '/gate/walk-in': { name: 'Fizička lica', icon: HandCoins, desc: 'Otkup od građana, isplata' },
    '/gate/walk-in-legal': { name: 'Pravna lica', icon: Building2, desc: 'Otkup od firmi (dobavljača)' },
    '/inventory': { name: 'Materijali i stanje', icon: Boxes, desc: 'Katalog, cijene i stanje' },
    '/inventory/transactions': { name: 'Analiza i knjiženje', icon: ArrowLeftRight, desc: 'Ulazi, izlazi, konverzije' },
    '/sourcing/suppliers': { name: 'Dobavljači', icon: Factory, desc: 'Partneri i njihove isporuke' },
    '/sourcing/contracts': { name: 'Narudžbe', icon: ClipboardList, desc: 'Kupovina i prodaja po planu' },
    '/gate/retail': { name: 'Prodaja na malo', icon: Store, desc: 'Prodaja bez vage, naplata' },
    '/sales': { name: 'Prodajni nalozi', icon: PackageCheck, desc: 'Nalozi i izdavanje robe', roles: ['owner'] },
    '/dashboard': { name: 'Pregled poslovanja', icon: LayoutDashboard, desc: 'Brojke, tok robe i narudžbe', roles: ['owner'] },
    '/reports': { name: 'Analitika ulaz/izlaz', icon: BarChart3, desc: 'Kretanje po danima i štampa', roles: ['owner'] },
    '/reports/margins': { name: 'Zarada po materijalu', icon: TrendingUp, desc: 'Otkup vs prodaja, razlika po mjesecu', roles: ['owner'] },
    '/reports/export': { name: 'Izvoz za knjigovodstvo', icon: FileSpreadsheet, desc: 'Mjesečni Excel ulaza, izlaza i isplata', roles: ['owner'] },
    '/fleet': { name: 'Pregled i karta', icon: Map, desc: 'Gdje su kamioni i šta traži pažnju', roles: ['owner', 'fleet'] },
    '/fleet/vozila': { name: 'Vozila', icon: Truck, desc: 'Karton svakog kamiona', roles: ['owner', 'fleet'] },
    '/fleet/vozaci': { name: 'Vozači', icon: UserRound, desc: 'Ko vozi, telefon i dokumenti', roles: ['owner', 'fleet'] },
    '/fleet/gorivo': { name: 'Gorivo', icon: Fuel, desc: 'Sipanja i potrošnja', roles: ['owner', 'fleet'] },
    '/fleet/servis': { name: 'Servisi i kvarovi', icon: Wrench, desc: 'Nalozi od prijave do gotovog', roles: ['owner', 'fleet'] },
    '/fleet/dijelovi': { name: 'Dijelovi', icon: Package, desc: 'Magacin dijelova', roles: ['owner', 'fleet'] },
    '/fleet/nabavka': { name: 'Nabavka dijelova', icon: ShoppingCart, desc: 'Šta je naručeno i kad stiže', roles: ['owner', 'fleet'] },
    '/fleet/gume': { name: 'Gume', icon: CircleDot, desc: 'Koja guma je na kom kamionu', roles: ['owner', 'fleet'] },
    '/fleet/dobavljaci': { name: 'Dobavljači i radionice', icon: Store, desc: 'Od koga kupujemo dijelove', roles: ['owner', 'fleet'] },
    '/fleet/registracije': { name: 'Registracije i dokumenti', icon: FileCheck, desc: 'Šta i kada ističe', roles: ['owner', 'fleet'] },
    '/fleet/obavjestenja': { name: 'Obavještenja', icon: Bell, desc: 'Kada i šta da javi', roles: ['owner', 'fleet'] },
    '/fleet/troskovi': { name: 'Troškovi', icon: Coins, desc: 'Koliko košta svaki kamion', roles: ['owner', 'fleet'] },
    '/system/users': { name: 'Korisnici', icon: Users, desc: 'Pristup, uloge i PIN', roles: ['owner'] },
    '/system/messages': { name: 'Kontakt poruke', icon: Mail, desc: 'Upiti sa web stranice', roles: ['owner'] },
    '/system/logs': { name: 'Dnevnik radnji', icon: History, desc: 'Ko je šta radio i kada', roles: ['owner'] },
    '/system/alerts': { name: 'Upozorenja', icon: BellRing, desc: 'Pravila i obavještenja vlasniku', roles: ['owner'] },
    '/system/modules': { name: 'Uredi module', icon: LayoutDashboard, desc: 'Grupisanje stranica u meniju', roles: ['owner'], hidden: true },
};

/** Ikone i boje koje vlasnik bira za svoj modul (čuvaju se kao ključ). */
export const MODULE_ICONS = {
    Scale, HandCoins, Boxes, Factory, Truck, LayoutDashboard, ShieldCheck,
    Coins, Store, Warehouse, Recycle, Briefcase, Wrench, Folder, Star,
};

export const MODULE_COLORS = {
    blue: ['#e8f0ff', '#1f55d6'],
    green: ['#e6f5ec', '#137147'],
    amber: ['#fdf2e2', '#a35e0a'],
    teal: ['#e4f4f2', '#0d6f66'],
    rust: ['#fbede6', '#a8492a'],
    indigo: ['#eef1ff', '#3445c2'],
    rose: ['#fdebef', '#b4234d'],
    gray: ['#f0f0ee', '#3a3f47'],
};

export const DEFAULT_MODULES = [
    { id: 'vaga', title: 'Vaga', icon: 'Scale', color: 'blue', items: ['/gate', '/gate/announcements'] },
    { id: 'otkup', title: 'Otkup', icon: 'HandCoins', color: 'green', items: ['/gate/walk-in', '/gate/walk-in-legal'] },
    { id: 'skladiste', title: 'Skladište', icon: 'Boxes', color: 'amber', items: ['/inventory', '/inventory/transactions'] },
    { id: 'nabava', title: 'Nabava', icon: 'Factory', color: 'teal', items: ['/sourcing/suppliers', '/sourcing/contracts'] },
    { id: 'prodaja', title: 'Prodaja', icon: 'Truck', color: 'rust', items: ['/gate/retail', '/sales'] },
    { id: 'vozni-park', title: 'Vozni park', icon: 'Truck', color: 'blue', items: ['/fleet', '/fleet/vozila', '/fleet/vozaci', '/fleet/gorivo'] },
    { id: 'odrzavanje', title: 'Održavanje', icon: 'Wrench', color: 'amber', items: ['/fleet/servis', '/fleet/dijelovi', '/fleet/nabavka', '/fleet/gume', '/fleet/dobavljaci'] },
    { id: 'rokovi', title: 'Rokovi i troškovi', icon: 'Coins', color: 'rose', items: ['/fleet/registracije', '/fleet/obavjestenja', '/fleet/troskovi'] },
    { id: 'pregled', title: 'Pregled', icon: 'LayoutDashboard', color: 'indigo', items: ['/dashboard', '/reports', '/reports/margins', '/reports/export'] },
    { id: 'admin', title: 'Administracija', icon: 'ShieldCheck', color: 'gray', items: ['/system/users', '/system/messages', '/system/logs', '/system/alerts'] },
];

// voditelj parka vidi samo ono što ga izričito navodi; ostale stranice bez uloge su za sve radnike
const canSee = (page, role) => !page.hidden && (!role || (page.roles ? page.roles.includes(role) : role !== 'fleet'));

/**
 * Moduli (zadani ili od vlasnika) → grupe za meni, sa stranicama koje uloga smije vidjeti.
 * Stranica koju vlasnik nije stavio ni u jedan modul ide u "Ostalo", da nikad ne nestane iz menija.
 */
export function buildNavGroups(modules, role) {
    const used = new Set();
    let list = Array.isArray(modules) && modules.length ? modules : DEFAULT_MODULES;
    // modul dodan u novoj verziji ulazi i u meni koji je vlasnik ranije sačuvao
    const placed = new Set(list.flatMap((mod) => mod.items || []));
    list = [...list, ...DEFAULT_MODULES.filter((mod) => mod.items.every((path) => !placed.has(path)))];
    const groups = list.map((mod) => {
        const [bg, fg] = MODULE_COLORS[mod.color] || MODULE_COLORS.gray;
        const items = (mod.items || [])
            .filter((path) => PAGES[path] && !used.has(path) && used.add(path))
            .filter((path) => canSee(PAGES[path], role))
            .map((path) => ({ ...PAGES[path], path }));
        return { id: mod.id, title: mod.title, icon: MODULE_ICONS[mod.icon] || Folder, bg, fg, items };
    });
    const rest = Object.keys(PAGES)
        .filter((path) => !used.has(path) && canSee(PAGES[path], role))
        .map((path) => ({ ...PAGES[path], path }));
    if (rest.length) groups.push({ id: 'ostalo', title: 'Ostalo', icon: Folder, ...{ bg: MODULE_COLORS.gray[0], fg: MODULE_COLORS.gray[1] }, items: rest });
    return groups.filter((group) => group.items.length > 0);
}

/** Zadani moduli sa svim stranicama (pregled pristupa na stranici Korisnici). */
export const NAV_GROUPS = buildNavGroups(DEFAULT_MODULES, null);

export function visibleNavGroups(role, modules) {
    return buildNavGroups(modules, role);
}

/** Najduže poklapanje putanje → aktivna stranica (npr. /gate/walk-in ne aktivira i /gate). */
export function findActivePath(pathname) {
    const path = String(pathname || '');
    return Object.keys(PAGES)
        .filter((p) => path === p || path.startsWith(`${p}/`))
        .sort((a, b) => b.length - a.length)[0] || null;
}
