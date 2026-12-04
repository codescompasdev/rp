import { fmtDateTime, fmtKg, fmtMoney, fmtNum } from './format';

// Polja iz dnevnika radnji → čitljivi naziv. Redoslijed = šta se prvo vidi u kratkom opisu.
const FIELDS = {
    materijal: 'Materijal',
    tip: 'Tip materijala',
    email: 'Email',
    plate: 'Tablice',
    supplierId: 'Komitent / dobavljač',
    driver: 'Vozač / prodavac',
    buyer: 'Kupac',
    customerId: 'Kupac',
    materialId: 'Materijal',
    lines: 'Stavke',
    net: 'Neto',
    gross: 'Bruto',
    tare: 'Tara',
    weight: 'Težina',
    quantity: 'Količina',
    qtyKg: 'Količina',
    pricePerKg: 'Cijena po kg',
    unitPrice: 'Cijena po kg',
    total: 'Iznos',
    type: 'Smjer',
    status: 'Status',
    contractId: 'Narudžba',
    carrier: 'Prevoznik',
    sellerDocument: 'Dokument',
    buyerDocument: 'Dokument kupca',
    packagingKg: 'Ambalaža',
    packagingLines: 'Ambalaža',
    packagingDetails: 'Ambalaža',
    name: 'Naziv / ime',
    role: 'Uloga',
    companyId: 'Lokacija',
    code: 'Šifra',
    sifra: 'Šifra',
    categoryId: 'Tip materijala',
    categoryName: 'Tip materijala',
    baseUnit: 'Jedinica',
    buyPrice: 'Otkupna cijena',
    basePrice: 'Prodajna cijena',
    city: 'Grad',
    address: 'Adresa',
    phone: 'Telefon',
    jib: 'JIB',
    note: 'Napomena',
    reason: 'Razlog',
    date: 'Datum',
    skinutoSaStanja: 'Skinuto sa stanja',
    obrisaniMaterijali: 'Obrisani materijali',
    arhiviran: 'Ostaje u istoriji vaganja',
    password: 'Lozinka',
    pin: 'PIN',
};
const HIDDEN = new Set(['_prije', '_uredjaj', 'id', 'slipGroupId', 'slipSeq', 'kalo', 'materialVariantId', 'variantId', 'refreshToken']);
const KG = new Set(['gross', 'tare', 'net', 'weight', 'quantity', 'qtyKg', 'packagingKg']);
const PRICE = new Set(['pricePerKg', 'unitPrice', 'buyPrice', 'basePrice']);
const TYPES = { IN: 'Ulaz', OUT: 'Izlaz', AUTO: 'Auto (po vaganju)', POS: 'Direktni otkup', POS_OUT: 'Prodaja na malo' };
const ROLES = { admin: 'Admin', manager: 'Menadžer', operator: 'Radnik', owner: 'Vlasnik' };
const ERRORS = {
    'Invalid credentials': 'Pogrešan email ili lozinka',
    'Email and password required': 'Nije upisan email ili lozinka',
    'Unauthorized': 'Nije prijavljen',
    'Invalid token': 'Prijava je istekla',
    'Forbidden': 'Nema dozvolu',
    'Forbidden company scope': 'Nema dozvolu za tu lokaciju',
    'Admin access required': 'Samo admin smije',
    'Not found': 'Zapis nije pronađen',
    'Email already registered': 'Email je već zauzet',
    'Insufficient stock': 'Nema dovoljno na stanju',
};

const empty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

export function errorText(error) {
    const text = String(error || '');
    const key = Object.keys(ERRORS).find((k) => text === k || text.startsWith(k));
    return key ? ERRORS[key] : text;
}

function lineText(line, names) {
    const material = names[line.materialId] || 'materijal';
    const kg = line.net ?? line.qtyKg ?? line.gross ?? line.weightKg;
    const parts = [material, kg !== undefined ? fmtKg(kg) : null, line.pricePerKg !== undefined ? `${fmtNum(line.pricePerKg, 2)} KM/kg` : null];
    return parts.filter(Boolean).join(' · ') + (line.total !== undefined ? ` = ${fmtMoney(line.total)}` : '');
}

export function formatValue(key, value, names = {}) {
    if (empty(value)) return '—';
    if (key === 'password' || key === 'pin') return '(skriveno)';
    if (key === 'lines') return value.map((line) => lineText(line, names)).join('\n');
    if (key === 'packagingLines' || key === 'packagingDetails') {
        return value.map((p) => `${p.type || 'ambalaža'} ${fmtKg(p.kg)}`).join(', ');
    }
    if (Array.isArray(value)) return value.map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join('\n');
    if (typeof value === 'boolean') return value ? 'Da' : 'Ne';
    if (key.endsWith('Id')) return names[value] || 'nepoznato (obrisano?)';
    if (KG.has(key)) return fmtKg(value);
    if (PRICE.has(key)) return `${fmtNum(value, 2)} KM/kg`;
    if (key === 'total') return fmtMoney(value);
    if (key === 'type') return TYPES[value] || value;
    if (key === 'role') return ROLES[value] || value;
    if (key === 'date') return fmtDateTime(value);
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
}

/** Stavke za prikaz: [{ label, value, before? }]. Kod izmjene samo ono što se stvarno promijenilo. */
export function auditDetails(row, names = {}) {
    const payload = row.payload && typeof row.payload === 'object' ? row.payload : {};
    const before = payload._prije;
    const keys = Object.keys(payload).filter((key) => !HIDDEN.has(key));
    keys.sort((a, b) => (Object.keys(FIELDS).indexOf(a) + 1 || 999) - (Object.keys(FIELDS).indexOf(b) + 1 || 999));
    const items = [];
    for (const key of keys) {
        const value = formatValue(key, payload[key], names);
        const item = { key, label: FIELDS[key] || key, value };
        if (before && key in before) {
            const old = formatValue(key, before[key], names);
            if (old === value) continue; // nepromijenjeno
            item.before = old;
        } else if (value === '—') continue;
        items.push(item);
    }
    return { items, isEdit: Boolean(before) };
}

export function auditSummary(row, names = {}) {
    const { items, isEdit } = auditDetails(row, names);
    if (isEdit && !items.length) return 'ništa nije promijenjeno';
    return items
        .filter((item) => item.key !== 'password' && item.key !== 'pin')
        .slice(0, 3)
        .map((item) => `${item.label}: ${item.before !== undefined ? `${item.before} → ` : ''}${item.value.split('\n')[0]}${item.value.includes('\n') ? ' …' : ''}`)
        .join(' · ');
}

/** "Mozilla/5.0 (Windows NT 10.0…) Chrome/…" → "Chrome, Windows računar" */
export function deviceText(userAgent) {
    const ua = String(userAgent || '');
    if (!ua) return '';
    const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
        : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'preglednik';
    const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android telefon' : 'Android tablet')
        : /Windows/.test(ua) ? 'Windows računar' : /Mac OS X|Macintosh/.test(ua) ? 'Mac računar' : /Linux/.test(ua) ? 'Linux računar' : 'nepoznat uređaj';
    return `${browser}, ${device}`;
}
