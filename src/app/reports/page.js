'use client';

import { useMemo, useRef, useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Factory, FileSpreadsheet, Printer, Search, Users } from 'lucide-react';
import api from '@/lib/api';
import { getAuthUser } from '@/lib/authStorage';
import PageHeader from '@/components/UI/PageHeader';
import Card from '@/components/UI/Card';
import StatCard from '@/components/UI/StatCard';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Alert from '@/components/UI/Alert';
import Segmented from '@/components/UI/Segmented';
import EmptyState from '@/components/UI/EmptyState';
import { Badge } from '@/components/UI/Badge';
import BarList from '@/components/Charts/BarList';
import Legend from '@/components/Charts/Legend';
import { addDaysYmd, fmtCompact, fmtDate, fmtDateTime, fmtDayShort, fmtKg, fmtNum, fmtWeight, localYmd } from '@/lib/format';
import Select from '@/components/UI/Select';

const FLOW_SERIES = [
    { key: 'inKg', label: 'Ulaz', color: 'var(--series-1)' },
    { key: 'outKg', label: 'Izlaz', color: 'var(--series-2)' },
];

const PRESETS = [
    { value: 'today', label: 'Danas' },
    { value: '7d', label: '7 dana' },
    { value: '14d', label: '14 dana' },
    { value: '30d', label: '30 dana' },
    { value: '6m', label: '6 mjeseci' },
    { value: '1y', label: 'Godina' },
];

const TYPE_OPTIONS = [
    { value: 'ALL', label: 'Sve' },
    { value: 'IN', label: 'Ulaz' },
    { value: 'OUT', label: 'Izlaz' },
];

const HISTORY_PAGE = 100;

/** Dnevni ulaz iznad linije, izlaz ispod — kao u dizajnu (bez biblioteke). */
function DivergingDaily({ data }) {
    const max = Math.max(1, ...data.map((d) => Math.max(d.values.inKg, d.values.outKg)));
    const step = Math.max(1, Math.ceil(data.length / 6));
    return (
        <div className="rp-div">
            <div className="rp-div-axis" aria-hidden="true"><span>{fmtCompact(max)}</span><span>0</span><span>{fmtCompact(max)}</span></div>
            <div style={{ flex: 1, minWidth: 0 }}>
                <div className="rp-div-bars" role="img" aria-label="Ulaz i izlaz po danima">
                    {data.map((d) => (
                        <div key={d.key} className="rp-div-col" title={`${d.tooltipLabel} · ulaz ${fmtKg(d.values.inKg)} · izlaz ${fmtKg(d.values.outKg)}`}>
                            <div className="rp-div-up"><i style={{ height: `${(d.values.inKg / max) * 100}%` }} /></div>
                            <div className="rp-div-down"><i style={{ height: `${(d.values.outKg / max) * 100}%` }} /></div>
                        </div>
                    ))}
                </div>
                <div className="rp-div-labels" aria-hidden="true">
                    {data.map((d, i) => <span key={d.key}>{i % step === 0 ? d.label : ''}</span>)}
                </div>
            </div>
        </div>
    );
}

function toIsoDate(value) {
    return localYmd(new Date(value));
}

function addDays(date, days) {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next;
}

function addMonths(date, months) {
    const next = new Date(date);
    next.setMonth(next.getMonth() + months);
    return next;
}

function resolveRangePreset(preset) {
    const today = new Date();
    const end = toIsoDate(today);
    if (preset === 'today') return { from: end, to: end };
    if (preset === '7d') return { from: toIsoDate(addDays(today, -6)), to: end };
    if (preset === '14d') return { from: toIsoDate(addDays(today, -13)), to: end };
    if (preset === '30d') return { from: toIsoDate(addDays(today, -29)), to: end };
    if (preset === '6m') return { from: toIsoDate(addMonths(today, -6)), to: end };
    if (preset === '1y') return { from: toIsoDate(addMonths(today, -12)), to: end };
    return { from: end, to: end };
}

const escHtml = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtPrintKg = (v) => Number(v || 0).toLocaleString('sr-RS', { maximumFractionDigits: 2 });
const sumBy = (rows, key) => rows.reduce((acc, row) => acc + Number(row?.[key] || 0), 0);

const fmtPeriod = (from, to) => (from === to ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)}`);

/** Zajednički okvir za štampu: A4 vodoravno, automatski otvara dijalog za štampu. */
function printShell(title, body) {
    return `<!doctype html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>${escHtml(title)}</title>
          <style>
            @page { size: A4 landscape; margin: 8mm; }
            * { box-sizing: border-box; }
            body { font-family: Arial, sans-serif; margin: 0; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            h1 { font-size: 14px; margin: 0 0 2px; }
            .meta { font-size: 10px; color: #444; margin-bottom: 6px; }
            /* 3 tabele u redu na vodoravnom A4; ako preglednik štampa uspravno, prelaze u novi red umjesto da se sijeku */
            .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 6px; }
            .loc { break-inside: avoid; }
            .loc table { table-layout: fixed; }
            .loc th:first-child { width: 34%; }
            .loc th, .loc td { font-size: 9px; padding: 2px 3px; }
            .page + .page { break-before: page; }
            h2 { font-size: 13px; margin: 0; padding: 4px 6px; background: #fde047; border: 1px solid #111; border-bottom: 0; }
            h3 { font-size: 13px; margin: 12px 0 4px; }
            table { width: 100%; border-collapse: collapse; }
            th, td { border: 1px solid #111; font-size: 10px; padding: 3px 4px; text-align: right; white-space: nowrap; }
            th { background: #facc15; }
            .l { text-align: left; white-space: normal; }
            .b { font-weight: 700; }
            .z { color: #9ca3af; }
            .sum td { font-weight: 700; background: #fef3c7; }
            .summary { break-inside: avoid; }
            .summary th, .summary td { font-size: 10px; padding: 2px 4px; }
            .daily { table-layout: fixed; }
            .daily th, .daily td { font-size: 9px; padding: 2px 3px; }
            .daily thead tr:first-child th:first-child { width: 62px; }
            .daily thead tr:first-child th:last-child { width: 120px; }
            .daily thead th { white-space: normal; text-align: center; }
            .daily .name { display: block; font-weight: 400; font-size: 8px; }
            .daily .tot { background: #fef9c3; font-weight: 700; }
          </style>
        </head>
        <body>
          ${body}
          <script>window.onload = () => window.print();</script>
        </body>
        </html>`;
}

/** Štampa željeza: tabela po lokaciji (sve stavke, i nule) + zbirna tabela stanja. */
function buildIronPrintHtml({ materials, locations }, { from, to }) {
    const label = (m) => escHtml(`${m.code} - ${m.name}`);
    const locationTables = locations.map((loc) => {
        const items = materials.map((m) => loc.items[m.id]);
        return `
          <section class="loc">
            <h2>${escHtml(loc.name)}</h2>
            <table>
              <thead><tr><th class="l">Materijal</th><th>Ulaz</th><th>Izlaz</th><th>Stanje</th></tr></thead>
              <tbody>
                ${materials.map((m, i) => `<tr><td class="l">${label(m)}</td><td>${fmtPrintKg(items[i].inKg)}</td><td>${fmtPrintKg(items[i].outKg)}</td><td class="b">${fmtPrintKg(items[i].stockKg)}</td></tr>`).join('')}
                <tr class="sum"><td class="l">UKUPNO</td><td>${fmtPrintKg(sumBy(items, 'inKg'))}</td><td>${fmtPrintKg(sumBy(items, 'outKg'))}</td><td>${fmtPrintKg(sumBy(items, 'stockKg'))}</td></tr>
              </tbody>
            </table>
          </section>`;
    }).join('');
    const stockOf = (m) => locations.map((loc) => loc.items[m.id]);
    const summaryTable = `
        <table class="summary">
          <thead><tr><th class="l">Materijal</th>${locations.map((loc) => `<th>${escHtml(loc.name)}</th>`).join('')}<th>UKUPNO</th></tr></thead>
          <tbody>
            ${materials.map((m) => `<tr><td class="l">${label(m)}</td>${stockOf(m).map((it) => `<td>${fmtPrintKg(it.stockKg)}</td>`).join('')}<td class="b">${fmtPrintKg(sumBy(stockOf(m), 'stockKg'))}</td></tr>`).join('')}
            <tr class="sum"><td class="l">UKUPNO</td>${locations.map((loc) => `<td>${fmtPrintKg(sumBy(Object.values(loc.items), 'stockKg'))}</td>`).join('')}<td>${fmtPrintKg(sumBy(locations.flatMap((loc) => Object.values(loc.items)), 'stockKg'))}</td></tr>
          </tbody>
        </table>`;
    return printShell(`Zeljezo po lokacijama ${from} - ${to}`, `
          <h1>PREGLED ŽELJEZA PO LOKACIJAMA</h1>
          <div class="meta">Ulaz / izlaz za period: ${escHtml(fmtPeriod(from, to))} · Stanje: trenutno, na dan štampe ${escHtml(fmtDate(new Date()))} · sve količine u kg</div>
          <div class="grid">${locationTables}</div>
          <h3>Ukupno stanje željeza po lokacijama</h3>
          ${summaryTable}`);
}

/** Štampa po danima: za svaku lokaciju svoja stranica, red = dan (i dani bez prometa), kolone = ulaz/izlaz po željezu. */
function buildIronDailyPrintHtml({ materials, locations, days }, { from, to }) {
    // cijeli kg da brojevi stanu u uske kolone
    const kg = (v) => Number(v || 0).toLocaleString('sr-RS', { maximumFractionDigits: 0 });
    const cell = (v, cls = '') => {
        const z = Number(v || 0) === 0 ? 'z' : '';
        return `<td class="${[cls, z].filter(Boolean).join(' ')}">${kg(v)}</td>`;
    };
    const pages = locations.map((loc) => {
        const rows = days.map((day) => {
            const byMat = loc.daily?.[day] || {};
            const vals = materials.map((m) => byMat[m.id] || { inKg: 0, outKg: 0 });
            return `<tr><td class="l">${escHtml(fmtDate(day))}</td>${vals.map((v) => cell(v.inKg) + cell(v.outKg)).join('')}${cell(sumBy(vals, 'inKg'), 'tot')}${cell(sumBy(vals, 'outKg'), 'tot')}</tr>`;
        }).join('');
        const items = materials.map((m) => loc.items[m.id]);
        return `
          <section class="page">
            <h1>ŽELJEZO PO DANIMA — ${escHtml(loc.name)}</h1>
            <div class="meta">Period: ${escHtml(fmtPeriod(from, to))} · ulaz i izlaz po danu · količine u kg, zaokruženo</div>
            <table class="daily">
              <thead>
                <tr><th rowspan="2" class="l">Datum</th>${materials.map((m) => `<th colspan="2">${escHtml(m.code)}<span class="name">${escHtml(m.name)}</span></th>`).join('')}<th colspan="2">UKUPNO</th></tr>
                <tr>${materials.map(() => '<th>Ulaz</th><th>Izlaz</th>').join('')}<th>Ulaz</th><th>Izlaz</th></tr>
              </thead>
              <tbody>
                ${rows}
                <tr class="sum"><td class="l">UKUPNO</td>${items.map((it) => `<td>${kg(it.inKg)}</td><td>${kg(it.outKg)}</td>`).join('')}<td>${kg(sumBy(items, 'inKg'))}</td><td>${kg(sumBy(items, 'outKg'))}</td></tr>
              </tbody>
            </table>
          </section>`;
    }).join('');
    return printShell(`Zeljezo po danima ${from} - ${to}`, pages);
}

export default function ReportsPage() {
    // uloga se čita tek u pregledniku (localStorage) → bez hydration greške
    const [allowed, setAllowed] = useState(null);
    const isAllowedRole = () => ['admin', 'manager', 'owner'].includes(String(getAuthUser()?.role || '').toLowerCase());
    const today = localYmd();

    const [filters, setFilters] = useState({
        from: today,
        to: today,
        type: 'ALL',
        search: '',
    });
    const [dashboardStats, setDashboardStats] = useState(null);
    const [flow, setFlow] = useState({ summary: null, history: [], daily: [], byMaterial: [], topStock: [], mostActiveProducts: [], range: null });
    const requestSeq = useRef(0);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [activePreset, setActivePreset] = useState('today');
    const [historyLimit, setHistoryLimit] = useState(HISTORY_PAGE);
    const [companies, setCompanies] = useState([]);
    const [printLocationId, setPrintLocationId] = useState('');

    const loadData = (nextFilters = filters) => {
        if (!isAllowedRole()) {
            setLoading(false);
            return;
        }
        setLoading(true);
        setLoadError('');
        setHistoryLimit(HISTORY_PAGE);
        // spori zahtjev (npr. 6 mjeseci) ne smije pregaziti noviji (npr. 7 dana)
        const seq = ++requestSeq.current;
        Promise.all([
            api.get('/reports/dashboard'),
            api.get('/reports/flow', { params: nextFilters }),
        ])
            .then(([dashRes, flowRes]) => {
                if (seq !== requestSeq.current) return;
                const payload = dashRes?.data?.data || {};
                setDashboardStats({
                    supplierCount: payload.supplierCount || 0,
                    customerCount: payload.customerCount || 0,
                    trucksOnSite: Array.isArray(payload.trucksOnSite) ? payload.trucksOnSite.length : 0,
                    lmeFeeds: Array.isArray(payload.lme) ? payload.lme.length : 0,
                    fxFeeds: Array.isArray(payload.fx) ? payload.fx.length : 0,
                });
                const flowData = flowRes?.data?.data || {};
                setFlow({
                    summary: flowData.summary || null,
                    history: Array.isArray(flowData.history) ? flowData.history : [],
                    daily: Array.isArray(flowData.daily) ? flowData.daily : [],
                    byMaterial: Array.isArray(flowData.byMaterial) ? flowData.byMaterial : [],
                    topStock: Array.isArray(flowData.topStock) ? flowData.topStock : [],
                    mostActiveProducts: Array.isArray(flowData.mostActiveProducts) ? flowData.mostActiveProducts : [],
                    range: { from: nextFilters.from, to: nextFilters.to },
                });
            })
            .catch((error) => {
                if (seq !== requestSeq.current) return;
                console.error(error);
                setLoadError(error?.response?.data?.error || 'Učitavanje izvještaja nije uspjelo.');
            })
            .finally(() => { if (seq === requestSeq.current) setLoading(false); });
    };

    useEffect(() => {
        setAllowed(isAllowedRole());
        loadData();
        api.get('/system/companies').then((res) => setCompanies(res?.data?.data || [])).catch(() => setCompanies([]));
    }, []);

    // svaki dan perioda (i bez prometa), da je svaki datum uvijek na svom mjestu u grafikonu
    const chartData = useMemo(() => {
        const byDay = new Map((flow.daily || []).map((row) => [row.date, row]));
        const { from, to } = flow.range || {};
        const days = [];
        if (from && to && from <= to) for (let d = from; d <= to && days.length < 800; d = addDaysYmd(d, 1)) days.push(d);
        else days.push(...byDay.keys());
        if (![...byDay.values()].some((row) => row.inKg || row.outKg)) return [];
        return days.map((day) => ({
            key: day,
            label: fmtDayShort(day),
            tooltipLabel: fmtDate(day),
            values: { inKg: byDay.get(day)?.inKg || 0, outKg: byDay.get(day)?.outKg || 0 },
        }));
    }, [flow.daily, flow.range]);

    const totalIn = Number(flow.summary?.totalInKg || 0);
    const totalOut = Number(flow.summary?.totalOutKg || 0);
    const maxActive = Math.max(1, ...flow.mostActiveProducts.map((r) => Number(r.inKg || 0) + Number(r.outKg || 0)));

    const exportExcel = () => {
        const wb = XLSX.utils.book_new();
        const summaryRows = [
            { KPI: 'Period od', Vrijednost: filters.from },
            { KPI: 'Period do', Vrijednost: filters.to },
            { KPI: 'Ukupno ulaz (KG)', Vrijednost: Number(flow.summary?.totalInKg || 0) },
            { KPI: 'Ukupno izlaz (KG)', Vrijednost: Number(flow.summary?.totalOutKg || 0) },
            { KPI: 'Broj transakcija', Vrijednost: Number(flow.summary?.transactionCount || 0) },
            { KPI: 'Ukupno dobavljaca', Vrijednost: Number(dashboardStats?.supplierCount || 0) },
            { KPI: 'Ukupno kupaca', Vrijednost: Number(dashboardStats?.customerCount || 0) },
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Pregled');

        const topStockRows = flow.topStock.map((row) => ({
            Materijal: row.material,
            StanjeKG: Number(row.kg || 0),
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(topStockRows), 'TopStanje');

        const activeRows = flow.mostActiveProducts.map((row) => ({
            Materijal: row.material,
            UkupnoKretanjeKG: Number(row.movementKg || 0),
            UlazKG: Number(row.inKg || 0),
            IzlazKG: Number(row.outKg || 0),
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(activeRows), 'Najaktuelniji');

        const historyRows = flow.history.map((row) => ({
            Vrijeme: new Date(row.createdAt).toLocaleString('sr-RS'),
            Tip: row.type,
            Radnik: row.actorName,
            MaterijalSifra: row.materialCode,
            MaterijalNaziv: row.materialName,
            KolicinaKG: Number(row.quantityKg || 0),
            Napomena: row.note || '',
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(historyRows), 'Tok');

        XLSX.writeFile(wb, `izvjestaj_${filters.from}_${filters.to}.xlsx`);
    };

    // build(data) → HTML; prozor se otvara odmah (prije await) da ga preglednik ne blokira
    const printIron = async (build) => {
        if (typeof window === 'undefined') return;
        const printWindow = window.open('', '_blank', 'width=1400,height=900');
        if (!printWindow) return;
        try {
            const res = await api.get('/reports/iron-by-location', { params: { from: filters.from, to: filters.to } });
            const data = res?.data?.data || {};
            printWindow.document.open();
            printWindow.document.write(build({ materials: [], locations: [], days: [], ...data }, filters));
            printWindow.document.close();
        } catch (error) {
            printWindow.close();
            setLoadError(error?.response?.data?.error || 'Štampa izvještaja nije uspjela.');
        }
    };
    const printReport = () => printIron(buildIronPrintHtml);
    const printDaily = () => printIron((data, f) => buildIronDailyPrintHtml({
        ...data,
        locations: printLocationId ? data.locations.filter((loc) => loc.id === printLocationId) : data.locations,
    }, f));

    const applyPreset = (preset) => {
        setActivePreset(preset);
        const range = resolveRangePreset(preset);
        const merged = { ...filters, ...range };
        setFilters(merged);
        loadData(merged);
    };

    if (allowed === null) {
        return <div className="ui-page"><PageHeader title="Analitika ulaz/izlaz" subtitle="Učitavanje..." /></div>;
    }

    if (!allowed) {
        return (
            <div className="ui-page">
                <PageHeader title="Analitika ulaz/izlaz" />
                <Alert tone="warning">Ovu stranicu mogu vidjeti samo vlasnik, admin i manager.</Alert>
            </div>
        );
    }

    const historyRows = flow.history.slice(0, historyLimit);

    return (
        <div className="ui-page">
            <div className="print-only" style={{ fontSize: 16, fontWeight: 700 }}>Analitika ulaz/izlaz · {fmtDate(filters.from)} – {fmtDate(filters.to)}</div>
            <PageHeader
                title="Analitika ulaz/izlaz"
                subtitle={`Kretanje robe na skladištu · ${fmtDate(filters.from)} – ${fmtDate(filters.to)}`}
                actions={(
                    <>
                        <Button variant="secondary" icon={FileSpreadsheet} onClick={exportExcel} disabled={loading}>Excel tabela</Button>
                        <Button icon={Printer} onClick={printReport} disabled={loading}>Štampaj izvještaj</Button>
                        <Select className="ui-input" style={{ width: 'auto' }} aria-label="Lokacija za štampu po danima" value={printLocationId} onChange={(e) => setPrintLocationId(e.target.value)}>
                            <option value="">Sve lokacije</option>
                            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </Select>
                        <Button variant="secondary" icon={Printer} onClick={printDaily} disabled={loading}>Štampaj po danima</Button>
                    </>
                )}
            />

            <Card bodyClassName="no-print">
                <div className="stack" style={{ gap: 14 }}>
                    <Segmented options={PRESETS} value={activePreset} onChange={applyPreset} ariaLabel="Period" />
                    <div className="ui-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', alignItems: 'end' }}>
                        <Field label="Od datuma">
                            <input type="date" className="ui-input" value={filters.from} onChange={(e) => { setActivePreset('custom'); setFilters((prev) => ({ ...prev, from: e.target.value })); }} />
                        </Field>
                        <Field label="Do datuma">
                            <input type="date" className="ui-input" value={filters.to} onChange={(e) => { setActivePreset('custom'); setFilters((prev) => ({ ...prev, to: e.target.value })); }} />
                        </Field>
                        <Field label="Tip">
                            <Segmented options={TYPE_OPTIONS} value={filters.type} onChange={(value) => { const merged = { ...filters, type: value }; setFilters(merged); loadData(merged); }} ariaLabel="Tip transakcije" />
                        </Field>
                        <Field label="Pretraga">
                            <input
                                type="text"
                                className="ui-input"
                                placeholder="Radnik, materijal, napomena..."
                                value={filters.search}
                                onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
                                onKeyDown={(e) => { if (e.key === 'Enter') loadData(); }}
                            />
                        </Field>
                        <Button icon={Search} onClick={() => loadData()} disabled={loading}>Primijeni</Button>
                    </div>
                </div>
            </Card>

            {loadError && <Alert tone="danger">{loadError}</Alert>}

            <div style={{ opacity: loading ? 0.55 : 1, transition: 'opacity .2s', display: 'flex', flexDirection: 'column', gap: 20 }}>
                <div className="ui-kpi-strip">
                    <StatCard label="Ukupno ulaz" icon={ArrowDownToLine} value={fmtWeight(totalIn)} hint={fmtKg(totalIn)} loading={loading && !flow.summary} />
                    <StatCard label="Ukupno izlaz" icon={ArrowUpFromLine} tone="orange" value={fmtWeight(totalOut)} hint={fmtKg(totalOut)} loading={loading && !flow.summary} />
                    <StatCard label="Neto promjena" icon={ArrowLeftRight} tone={totalIn - totalOut >= 0 ? 'success' : 'danger'} value={`${totalIn - totalOut >= 0 ? '+' : ''}${fmtWeight(totalIn - totalOut)}`} hint="ulaz − izlaz" loading={loading && !flow.summary} />
                    <StatCard label="Transakcija" icon={ArrowLeftRight} value={fmtNum(flow.summary?.transactionCount)} loading={loading && !flow.summary} />
                    <StatCard label="Dobavljači" icon={Factory} value={fmtNum(dashboardStats?.supplierCount)} hint="ukupno u sistemu" loading={loading && !dashboardStats} />
                    <StatCard label="Kupci" icon={Users} value={fmtNum(dashboardStats?.customerCount)} hint="ukupno u sistemu" loading={loading && !dashboardStats} />
                </div>

                <Card title="Ulaz i izlaz po danima" subtitle={`Knjiženja na skladištu (kg)${filters.type !== 'ALL' ? ` · filter: samo ${filters.type === 'IN' ? 'ulaz' : 'izlaz'}` : ''}${filters.search ? ` · pretraga: "${filters.search}"` : ''}`}>
                    {chartData.length === 0 ? (
                        <EmptyState title="Nema kretanja u periodu" text="Odaberi drugi period ili tip." />
                    ) : (
                        <div className="stack" style={{ gap: 12 }}>
                            <Legend series={FLOW_SERIES} />
                            <DivergingDaily data={chartData} />
                        </div>
                    )}
                </Card>

                <div className="rp-two">
                    <Card title="Najaktivniji materijali" subtitle="Ukupno kretanje u periodu" flush>
                        {flow.mostActiveProducts.length === 0 ? (
                            <EmptyState title="Nema podataka za period" />
                        ) : (
                            <div className="ui-table-wrap">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Materijal</th>
                                            <th style={{ width: '34%' }}>Udio</th>
                                            <th className="num">Ulaz (kg)</th>
                                            <th className="num">Izlaz (kg)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {flow.mostActiveProducts.map((row, idx) => {
                                            const inPct = (Number(row.inKg || 0) / maxActive) * 100;
                                            const outPct = (Number(row.outKg || 0) / maxActive) * 100;
                                            return (
                                                <tr key={`${row.material}-${idx}`}>
                                                    <td style={{ fontWeight: 600 }}>{row.material}</td>
                                                    <td>
                                                        <div className="rp-split" title={`Ulaz ${fmtKg(row.inKg)} · Izlaz ${fmtKg(row.outKg)}`}>
                                                            <span style={{ width: `${inPct}%`, background: 'var(--series-1)' }} />
                                                            <span style={{ width: `${outPct}%`, background: 'var(--series-2)' }} />
                                                        </div>
                                                    </td>
                                                    <td className="num">{fmtNum(row.inKg)}</td>
                                                    <td className="num">{fmtNum(row.outKg)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>
                    <Card title="Najviše na stanju" subtitle="Trenutno stanje skladišta (kg)">
                        <BarList
                            items={flow.topStock.map((row, idx) => ({ key: `${row.material}-${idx}`, label: row.material, value: row.kg }))}
                            formatValue={(v) => fmtWeight(v)}
                            emptyText="Skladište je prazno."
                        />
                    </Card>
                </div>

                <Card
                    title="Historija transakcija"
                    subtitle={`${fmtNum(flow.history.length)} transakcija${flow.history.length > historyRows.length ? ` · prikazano ${fmtNum(historyRows.length)}` : ''}`}
                    flush
                >
                    {flow.history.length === 0 ? (
                        <EmptyState title="Nema transakcija za odabrane filtere" />
                    ) : (
                        <>
                            <div className="ui-table-wrap" style={{ maxHeight: 560 }}>
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Vrijeme</th>
                                            <th>Tip</th>
                                            <th>Radnik</th>
                                            <th>Materijal</th>
                                            <th>Lokacija</th>
                                            <th className="num">Količina</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {historyRows.map((row) => (
                                            <tr key={row.id}>
                                                <td>{fmtDateTime(row.createdAt)}</td>
                                                <td>
                                                    <Badge tone={row.type === 'IN' ? 'info' : row.type === 'OUT' ? 'orange' : 'neutral'}>
                                                        {row.type === 'IN' ? 'Ulaz' : row.type === 'OUT' ? 'Izlaz' : 'Korekcija'}
                                                    </Badge>
                                                </td>
                                                <td>{row.actorName}</td>
                                                <td>{row.materialCode} · {row.materialName}</td>
                                                <td className="muted">{row.companyName || '-'}</td>
                                                <td className="num" style={{ fontWeight: 600 }}>{fmtKg(row.quantityKg)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            {flow.history.length > historyRows.length && (
                                <div className="row" style={{ justifyContent: 'center', padding: 12, borderTop: '1px solid var(--border)' }}>
                                    <Button variant="secondary" onClick={() => setHistoryLimit((n) => n + HISTORY_PAGE)}>
                                        Prikaži još ({fmtNum(flow.history.length - historyRows.length)})
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </Card>
            </div>

            <style>{`
                .rp-split { display: flex; flex-direction: column; gap: 4px; }
                .rp-split span { display: block; height: 6px; border-radius: 999px; min-width: 2px; }
                .rp-two { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 16px; align-items: start; }
                .rp-div { display: flex; gap: 12px; }
                .rp-div-axis { display: flex; flex-direction: column; justify-content: space-between; height: 260px; font-size: 11.5px; color: var(--text-3); text-align: right; font-variant-numeric: tabular-nums; }
                .rp-div-bars { display: flex; gap: 3px; height: 260px; }
                .rp-div-col { flex: 1; min-width: 0; display: flex; flex-direction: column; }
                .rp-div-up, .rp-div-down { flex: 1; display: flex; }
                .rp-div-up { align-items: flex-end; border-bottom: 1px solid #c9ccd1; }
                .rp-div-down { align-items: flex-start; }
                .rp-div-up i, .rp-div-down i { display: block; width: 100%; }
                .rp-div-up i { background: var(--in); border-radius: 4px 4px 0 0; }
                .rp-div-down i { background: var(--out); border-radius: 0 0 4px 4px; }
                .rp-div-labels { display: flex; gap: 3px; margin-top: 8px; font-size: 11.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .rp-div-labels span { flex: 1; min-width: 0; overflow: visible; white-space: nowrap; }
                @media (max-width: 1100px) { .rp-two { grid-template-columns: minmax(0, 1fr); } }
            `}</style>
        </div>
    );
}
