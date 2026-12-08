'use client';

import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, FileSpreadsheet } from 'lucide-react';
import api from '@/lib/api';
import { getActiveCompanyId } from '@/lib/authStorage';
import { fmtDate, fmtMoney, fmtNum, fmtTime, toNum } from '@/lib/format';
import { displayCode } from '@/lib/materialsAdapter';
import { SOURCE } from '@/lib/movements';
import Alert from '@/components/UI/Alert';
import Button from '@/components/UI/Button';
import EmptyState from '@/components/UI/EmptyState';
import Field from '@/components/UI/Field';
import PageHeader from '@/components/UI/PageHeader';
import Select from '@/components/UI/Select';

const MONTH_NAMES = ['Januar', 'Februar', 'Mart', 'April', 'Maj', 'Juni', 'Juli', 'August', 'Septembar', 'Oktobar', 'Novembar', 'Decembar'];
const IN_TYPES = new Set(['IN', 'POS']);
const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthName = (value) => `${MONTH_NAMES[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}.`;
const round2 = (n) => Math.round(toNum(n) * 100) / 100;

// zadnja 24 mjeseca; knjigovođa obično traži prošli mjesec
const MONTH_OPTIONS = Array.from({ length: 24 }, (_, i) => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    return ym(d);
});

function documentRow(t) {
    const person = !t.supplierId;
    return {
        Datum: fmtDate(t.date),
        Vrijeme: fmtTime(t.date),
        Dokument: t.code,
        Izvor: SOURCE[t.type] || t.type,
        Komitent: t.supplier?.name || t.driver || '',
        'Vrsta komitenta': person ? 'Fizičko lice' : 'Firma',
        JIB: t.supplier?.jib || '',
        'Lična karta': person ? t.sellerDocument || '' : '',
        'PDV obveznik': person ? '' : (t.supplier?.pdv ? 'Da' : 'Ne'),
        'Šifra materijala': displayCode(t.material?.code) || t.material?.code || '',
        Materijal: t.material?.name || '',
        'Količina (kg)': round2(t.net),
        'Cijena (KM/kg)': toNum(t.pricePerKg),
        'Iznos (KM)': round2(t.total),
        Lokacija: t.location || '',
    };
}

/** Isplate otkupa: jedna isplata (jedan papir) može imati više stavki materijala. */
function payouts(rows) {
    const map = new Map();
    for (const t of rows.filter((r) => r.type === 'POS')) {
        const key = t.slipGroupId || t.id;
        const p = map.get(key) || {
            Datum: fmtDate(t.date), Vrijeme: fmtTime(t.date), Dokument: t.code,
            Prodavac: t.supplier?.name || t.driver || '', 'Lična karta / JIB': t.supplier?.jib || t.sellerDocument || '',
            Stavki: 0, 'Količina (kg)': 0, 'Iznos (KM)': 0, Lokacija: t.location || '',
        };
        p.Stavki += 1;
        p['Količina (kg)'] = round2(p['Količina (kg)'] + toNum(t.net));
        p['Iznos (KM)'] = round2(p['Iznos (KM)'] + toNum(t.total));
        map.set(key, p);
    }
    return [...map.values()];
}

function byMaterial(rows) {
    const map = new Map();
    for (const t of rows) {
        const key = t.materialId;
        const m = map.get(key) || { 'Šifra': displayCode(t.material?.code) || t.material?.code || '', Materijal: t.material?.name || '', 'Ulaz (kg)': 0, 'Ulaz (KM)': 0, 'Izlaz (kg)': 0, 'Izlaz (KM)': 0 };
        const side = IN_TYPES.has(t.type) ? 'Ulaz' : 'Izlaz';
        m[`${side} (kg)`] = round2(m[`${side} (kg)`] + toNum(t.net));
        m[`${side} (KM)`] = round2(m[`${side} (KM)`] + toNum(t.total));
        map.set(key, m);
    }
    return [...map.values()].sort((a, b) => a.Materijal.localeCompare(b.Materijal, 'bs'));
}

/** Izvoz za knjigovodstvo: mjesečni Excel ulaza, izlaza, isplata otkupa i zbir po materijalu. */
export default function AccountingExportPage() {
    const [month, setMonth] = useState(MONTH_OPTIONS[1]);
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [locationName, setLocationName] = useState('');

    useEffect(() => {
        api.get('/locations')
            .then((res) => setLocationName((res?.data?.data || []).find((l) => l.id === getActiveCompanyId())?.name || ''))
            .catch(() => {});
    }, []);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError('');
        api.get('/reports/export', { params: { month } })
            .then((res) => { if (!cancelled) setRows(res?.data?.data?.rows || []); })
            .catch(() => { if (!cancelled) { setRows([]); setError('Učitavanje mjeseca nije uspjelo.'); } })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [month]);

    const sheets = useMemo(() => {
        const inRows = rows.filter((t) => IN_TYPES.has(t.type));
        const outRows = rows.filter((t) => !IN_TYPES.has(t.type));
        return {
            ulazi: inRows.map(documentRow),
            izlazi: outRows.map(documentRow),
            isplate: payouts(rows),
            materijali: byMaterial(rows),
        };
    }, [rows]);
    const sumOf = (list, key) => list.reduce((s, r) => s + toNum(r[key]), 0);
    const summary = [
        { label: 'Ulazi (vaga i otkup)', count: sheets.ulazi.length, kg: sumOf(sheets.ulazi, 'Količina (kg)'), km: sumOf(sheets.ulazi, 'Iznos (KM)') },
        { label: 'Izlazi (vaga i maloprodaja)', count: sheets.izlazi.length, kg: sumOf(sheets.izlazi, 'Količina (kg)'), km: sumOf(sheets.izlazi, 'Iznos (KM)') },
        { label: 'Isplate otkupa (gotovina)', count: sheets.isplate.length, kg: sumOf(sheets.isplate, 'Količina (kg)'), km: sumOf(sheets.isplate, 'Iznos (KM)') },
    ];

    const download = () => {
        const wb = XLSX.utils.book_new();
        const add = (data, name) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.length ? data : [{ Napomena: 'Nema podataka za mjesec' }]), name);
        add(sheets.ulazi, 'Ulazi');
        add(sheets.izlazi, 'Izlazi');
        add(sheets.isplate, 'Isplate otkupa');
        add(sheets.materijali, 'Po materijalu');
        const place = (locationName || 'sve-lokacije').replace(/\s+/g, '-');
        XLSX.writeFile(wb, `knjigovodstvo_${month}_${place}.xlsx`);
    };

    return (
        <div className="ui-page">
            <PageHeader
                title="Izvoz za knjigovodstvo"
                subtitle={`Završena vaganja, otkupi i maloprodaja za lokaciju ${locationName || 'sve lokacije'} · stornirano se ne izvozi`}
            />

            {error && <Alert tone="danger">{error}</Alert>}

            <section className="ui-card">
                <div className="ui-card-body exp-row">
                    <Field label="Mjesec">
                        <Select className="ui-input" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Mjesec">
                            {MONTH_OPTIONS.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
                        </Select>
                    </Field>
                    <Button icon={Download} size="lg" onClick={download} disabled={loading || !rows.length}>Preuzmi Excel</Button>
                </div>
            </section>

            <section className="ui-card">
                <div className="ui-card-header">
                    <div>
                        <div className="ui-card-title">{monthName(month)}</div>
                        <div className="ui-card-subtitle">Excel ima listove: Ulazi, Izlazi, Isplate otkupa i Po materijalu</div>
                    </div>
                </div>
                {loading ? (
                    <div className="ui-skeleton" style={{ height: 140, margin: 16 }} />
                ) : !rows.length ? (
                    <EmptyState icon={FileSpreadsheet} title="Nema završenih dokumenata u mjesecu" />
                ) : (
                    <div className="ui-table-wrap">
                        <table>
                            <thead>
                                <tr><th>Vrsta</th><th className="num">Dokumenata</th><th className="num">Količina</th><th className="num">Iznos</th></tr>
                            </thead>
                            <tbody>
                                {summary.map((r) => (
                                    <tr key={r.label}>
                                        <td style={{ fontWeight: 600 }}>{r.label}</td>
                                        <td className="num">{fmtNum(r.count)}</td>
                                        <td className="num">{fmtNum(r.kg)} kg</td>
                                        <td className="num" style={{ fontWeight: 600 }}>{fmtMoney(r.km)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            <style>{`
                .exp-row { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
                .exp-row > :first-child { flex: 0 1 280px; }
                @media (max-width: 640px) { .exp-row > * { flex: 1 1 100%; } }
            `}</style>
        </div>
    );
}
