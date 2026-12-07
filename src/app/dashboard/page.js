'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { FileSpreadsheet, Printer } from 'lucide-react';
import api from '@/lib/api';
import { getActiveCompanyId } from '@/lib/authStorage';
import Card from '@/components/UI/Card';
import StatCard from '@/components/UI/StatCard';
import Button from '@/components/UI/Button';
import Alert from '@/components/UI/Alert';
import Segmented from '@/components/UI/Segmented';
import EmptyState from '@/components/UI/EmptyState';
import { Badge, StatusBadge } from '@/components/UI/Badge';
import ColumnChart from '@/components/Charts/ColumnChart';
import Legend from '@/components/Charts/Legend';
import {
    addDaysYmd,
    fmtCompact,
    fmtDate,
    fmtDateTime,
    fmtDayShort,
    fmtKg,
    fmtMoney,
    fmtNum,
    fmtTons,
    fmtWeight,
    localYmd,
    pctChange,
} from '@/lib/format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun', 'Jul', 'Avg', 'Sep', 'Okt', 'Nov', 'Dec'];

const PRESETS = [
    { value: 'today', label: 'Danas' },
    { value: '7d', label: '7 dana' },
    { value: '30d', label: '30 dana' },
    { value: 'month', label: 'Ovaj mjesec' },
    { value: '90d', label: '90 dana' },
    { value: '1y', label: 'Godina' },
];

const FLOW_SERIES = [
    { key: 'inKg', label: 'Ulaz (vaga)', color: 'var(--series-1)' },
    { key: 'outKg', label: 'Izlaz (vaga)', color: 'var(--series-2)' },
    { key: 'posKg', label: 'Direktan otkup', color: 'var(--series-3)' },
    { key: 'retailKg', label: 'Prodaja na malo', color: 'var(--series-4)' },
];

function presetRange(preset) {
    const today = localYmd();
    if (preset === 'today') return { from: today, to: today };
    if (preset === '7d') return { from: addDaysYmd(today, -6), to: today };
    if (preset === '90d') return { from: addDaysYmd(today, -89), to: today };
    if (preset === '1y') return { from: addDaysYmd(today, -364), to: today };
    if (preset === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
    return { from: addDaysYmd(today, -29), to: today };
}

function bucketLabel(key, granularity) {
    if (granularity === 'month') {
        const [y, m] = key.split('-');
        return `${MONTHS[Number(m) - 1]} ${y.slice(2)}`;
    }
    return fmtDayShort(key);
}

function bucketTooltip(key, granularity) {
    if (granularity === 'month') {
        const [y, m] = key.split('-');
        return `${MONTHS[Number(m) - 1]} ${y}`;
    }
    if (granularity === 'week') return `Sedmica od ${fmtDate(key)}`;
    return fmtDate(key);
}

export default function DashboardPage() {
    const [preset, setPreset] = useState('30d');
    const [range, setRange] = useState(() => presetRange('30d'));
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [locationName, setLocationName] = useState('');
    const [showFlowTable, setShowFlowTable] = useState(false);
    const [materialView, setMaterialView] = useState('in');

    const load = useCallback(async (nextRange) => {
        setLoading(true);
        setError('');
        try {
            const res = await api.get('/reports/overview', { params: nextRange });
            setData(res?.data?.data || null);
        } catch (err) {
            const status = err?.response?.status;
            setError(status === 403
                ? 'Pregled poslovanja mogu vidjeti samo vlasnik, admin i manager.'
                : (err?.response?.data?.error || 'Učitavanje pregleda nije uspjelo. Provjeri vezu sa serverom.'));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        load(range);
    }, [load, range]);

    useEffect(() => {
        api.get('/locations')
            .then((res) => {
                const rows = res?.data?.data || [];
                const active = rows.find((row) => row.id === getActiveCompanyId());
                setLocationName(active ? `${active.code} · ${active.name}` : '');
            })
            .catch(() => setLocationName(''));
    }, []);

    const applyPreset = (value) => {
        setPreset(value);
        setRange(presetRange(value));
    };

    const applyCustom = (field, value) => {
        if (!value) return;
        setPreset('custom');
        setRange((prev) => ({ ...prev, [field]: value }));
    };

    const granularity = data?.range?.granularity || 'day';

    const flowData = useMemo(() => (data?.series || []).map((row) => ({
        key: row.key,
        label: bucketLabel(row.key, granularity),
        tooltipLabel: bucketTooltip(row.key, granularity),
        values: { inKg: row.inKg, outKg: row.outKg, posKg: row.posKg, retailKg: row.retailKg },
    })), [data, granularity]);


    const summary = data?.summary || {};
    const previous = data?.previous || {};
    const stock = data?.stock || {};
    const openTickets = data?.openTickets || [];
    const waitingClose = openTickets.filter((t) => String(t.status).toLowerCase() === 'čeka zatvaranje').length;
    const rangeText = data?.range ? `${fmtDate(data.range.from)} – ${fmtDate(data.range.to)}` : '';
    const prevText = data?.range ? `vs ${fmtDate(data.range.previousFrom)} – ${fmtDate(data.range.previousTo)}` : '';

    const exportExcel = () => {
        if (!data) return;
        const wb = XLSX.utils.book_new();
        const kpis = [
            { Pokazatelj: 'Period', Vrijednost: rangeText },
            { Pokazatelj: 'Lokacija', Vrijednost: locationName || 'Sve' },
            { Pokazatelj: 'Ulaz vaga (kg)', Vrijednost: summary.inKg, Prethodni: previous.inKg },
            { Pokazatelj: 'Ulaz vaga (broj)', Vrijednost: summary.inCount, Prethodni: previous.inCount },
            { Pokazatelj: 'Izlaz vaga (kg)', Vrijednost: summary.outKg, Prethodni: previous.outKg },
            { Pokazatelj: 'Izlaz vaga (broj)', Vrijednost: summary.outCount, Prethodni: previous.outCount },
            { Pokazatelj: 'Direktan otkup (kg)', Vrijednost: summary.posKg, Prethodni: previous.posKg },
            { Pokazatelj: 'Direktan otkup (KM)', Vrijednost: summary.posValue, Prethodni: previous.posValue },
            { Pokazatelj: 'Direktan otkup (broj)', Vrijednost: summary.posCount, Prethodni: previous.posCount },
            { Pokazatelj: 'Prodaja na malo (kg)', Vrijednost: summary.retailKg, Prethodni: previous.retailKg },
            { Pokazatelj: 'Prodaja na malo (KM)', Vrijednost: summary.retailValue, Prethodni: previous.retailValue },
            { Pokazatelj: 'Prodaja na malo (broj)', Vrijednost: summary.retailCount, Prethodni: previous.retailCount },
            { Pokazatelj: 'Stanje skladišta (kg)', Vrijednost: stock.kg },
            { Pokazatelj: 'Vrijednost skladišta (KM)', Vrijednost: stock.value },
            { Pokazatelj: 'Otvorena vaganja', Vrijednost: openTickets.length },
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpis), 'Pregled');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((data.series || []).map((r) => ({
            Period: bucketTooltip(r.key, granularity),
            'Ulaz vaga (kg)': r.inKg,
            'Izlaz vaga (kg)': r.outKg,
            'Direktan otkup (kg)': r.posKg,
            'Direktan otkup (KM)': r.posValue,
            'Prodaja na malo (kg)': r.retailKg,
            'Prodaja na malo (KM)': r.retailValue,
        }))), 'Tok robe');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((data.topMaterialsIn || []).map((r) => ({ Materijal: r.label, KG: r.kg, Broj: r.count }))), 'Materijali ulaz');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((data.topMaterialsOut || []).map((r) => ({ Materijal: r.label, KG: r.kg, Broj: r.count }))), 'Materijali izlaz');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((data.topStock || []).map((r) => ({ Materijal: r.label, KG: r.kg, 'Vrijednost KM': r.value }))), 'Skladište');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(openTickets.map((t) => ({
            Kod: t.code, Tip: t.type, Status: t.status, Tablice: t.plate, Komitent: t.partner, Materijal: t.material, Otvoreno: fmtDateTime(t.date), 'Starost (h)': t.ageHours,
        }))), 'Otvorena vaganja');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((data.orders || []).map((o) => ({
            Narudžba: o.code, Vrsta: o.direction === 'SELL' ? 'Prodaja' : 'Nabavka', Partner: o.partner, 'Plan (kg)': o.plannedKg, 'Ispunjeno (kg)': o.doneKg, 'Preostalo (kg)': o.remainingKg,
        }))), 'Narudžbe');
        XLSX.writeFile(wb, `pregled_poslovanja_${data.range.from}_${data.range.to}.xlsx`);
    };

    const isEmptyPeriod = data && !summary.inCount && !summary.outCount && !summary.posCount && !summary.retailCount;

    const series = data?.series || [];
    const locMaxIn = Math.max(1, ...(data?.byLocation || []).map((l) => Number(l.inKg || 0)), ...(data?.byLocation || []).map((l) => Number(l.outKg || 0)));
    const locTotalIn = (data?.byLocation || []).reduce((sum, l) => sum + Number(l.inKg || 0), 0) || 1;
    const matRows = (materialView === 'in' ? data?.topMaterialsIn : data?.topMaterialsOut) || [];
    const matTotal = matRows.reduce((sum, r) => sum + Number(r.kg || 0), 0) || 1;
    const MAT_SHADES = ['#0e1116', '#4a4f57', '#8a9099', '#b9bdc3', '#dcdcd7', '#ededea'];

    return (
        <div className="ui-page">
            <div className="print-only" style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 18, fontWeight: 700 }}>MILKUS d.o.o. — Pregled poslovanja</div>
                <div style={{ color: '#475569' }}>
                    Period: {rangeText} {locationName ? `· Lokacija: ${locationName}` : ''} · Generisano: {fmtDateTime(data?.generatedAt)}
                </div>
            </div>

            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <h1 className="ui-page-title">Pregled poslovanja</h1>
                    <div className="ui-page-subtitle">{[locationName || 'Sve lokacije', rangeText].filter(Boolean).join(' · ') || 'Učitavanje...'}</div>
                </div>
                <div className="ui-page-actions no-print">
                    <Segmented options={PRESETS} value={preset} onChange={applyPreset} ariaLabel="Period" />
                    <div className="dash-dates">
                        <input type="date" className="ui-input" value={range.from} max={range.to} onChange={(e) => applyCustom('from', e.target.value)} aria-label="Od datuma" />
                        <input type="date" className="ui-input" value={range.to} min={range.from} onChange={(e) => applyCustom('to', e.target.value)} aria-label="Do datuma" />
                    </div>
                    <Button variant="secondary" icon={FileSpreadsheet} onClick={exportExcel} disabled={!data}>Izvezi</Button>
                    <Button variant="secondary" icon={Printer} onClick={() => window.print()} disabled={!data} aria-label="Štampaj" title="Štampaj" />
                </div>
            </div>

            {error && <Alert tone="danger">{error}</Alert>}

            <div style={{ opacity: loading && data ? 0.55 : 1, transition: 'opacity .2s', display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div className="ui-kpi-grid kpi-4">
                    <StatCard label="Ulaz preko vage" value={fmtWeight(summary.inKg)} delta={data ? pctChange(summary.inKg, previous.inKg) : null} deltaLabel={prevText} hint={data ? `${fmtNum(summary.inCount)} vaganja` : ''} loading={loading && !data} trend={series.map((r) => r.inKg)} trendColor="var(--in)" />
                    <StatCard label="Izlaz preko vage" value={fmtWeight(summary.outKg)} delta={data ? pctChange(summary.outKg, previous.outKg) : null} deltaLabel={prevText} hint={data ? `${fmtNum(summary.outCount)} vaganja` : ''} loading={loading && !data} trend={series.map((r) => r.outKg)} trendColor="var(--out)" />
                    <StatCard label="Isplaćeno za otkup" value={fmtMoney(summary.posValue, 0)} delta={data ? pctChange(summary.posValue, previous.posValue) : null} deltaLabel={prevText} upIsGood={false} hint={data ? `${fmtNum(summary.posCount)} direktnih otkupa · ${fmtWeight(summary.posKg)}` : ''} loading={loading && !data} trend={series.map((r) => r.posValue)} trendColor="var(--success-ink)" />
                    <StatCard label="Vrijednost zaliha" value={fmtMoney(stock.value, 0)} hint={data ? `${fmtWeight(stock.kg)} na stanju · ${fmtNum(openTickets.length)} vozila u krugu` : ''} loading={loading && !data} />
                </div>

                {data?.alerts?.length > 0 && (
                    <div className="grid-2">
                        {data.alerts.map((alert) => (
                            <Alert key={alert.key} tone={alert.level}>
                                <div className="row-between" style={{ alignItems: 'flex-start' }}>
                                    <div>
                                        <b>{alert.title}</b>
                                        <div>{alert.text}</div>
                                    </div>
                                    <Link href={alert.href} className="ui-btn ghost sm no-print" style={{ color: 'inherit' }}>Otvori</Link>
                                </div>
                            </Alert>
                        ))}
                    </div>
                )}

                {isEmptyPeriod && (
                    <Alert tone="info">U odabranom periodu nema zatvorenih vaganja ni direktnog otkupa. Odaberi duži period.</Alert>
                )}

                <div className="dash-row">
                    <Card
                        className="dash-span-8"
                        title="Tok robe"
                        subtitle={`Zatvorena vaganja, otkup i prodaja na malo po ${granularity === 'day' ? 'danima' : granularity === 'week' ? 'sedmicama' : 'mjesecima'} (kg)`}
                        actions={(
                            <button type="button" className="ui-btn ghost sm no-print" onClick={() => setShowFlowTable((v) => !v)}>
                                {showFlowTable ? 'Grafikon' : 'Tabela'}
                            </button>
                        )}
                    >
                        <div className="stack" style={{ gap: 12 }}>
                            <Legend series={FLOW_SERIES} />
                            {!showFlowTable && (
                                <ColumnChart data={flowData} series={FLOW_SERIES} height={260} formatValue={(v) => fmtKg(v)} formatAxis={(v) => fmtCompact(v)} ariaLabel="Tok robe kroz vrijeme" />
                            )}
                            <div className={showFlowTable ? '' : 'print-only'} style={{ maxHeight: showFlowTable ? 320 : undefined, overflow: 'auto' }}>
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Period</th>
                                            <th className="num">Ulaz (kg)</th>
                                            <th className="num">Izlaz (kg)</th>
                                            <th className="num">Otkup (kg)</th>
                                            <th className="num">Otkup (KM)</th>
                                            <th className="num">Mala prodaja (kg)</th>
                                            <th className="num">Mala prodaja (KM)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {series.filter((r) => r.inKg || r.outKg || r.posKg || r.retailKg).map((r) => (
                                            <tr key={r.key}>
                                                <td>{bucketTooltip(r.key, granularity)}</td>
                                                <td className="num">{fmtNum(r.inKg)}</td>
                                                <td className="num">{fmtNum(r.outKg)}</td>
                                                <td className="num">{fmtNum(r.posKg)}</td>
                                                <td className="num">{fmtNum(r.posValue, 2)}</td>
                                                <td className="num">{fmtNum(r.retailKg)}</td>
                                                <td className="num">{fmtNum(r.retailValue, 2)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </Card>

                    {data?.byLocation?.length > 0 ? (
                        <Card className="dash-span-4" title="Po lokacijama" subtitle="Ulaz i izlaz u periodu">
                            <div className="stack" style={{ gap: 18 }}>
                                {data.byLocation.map((loc) => (
                                    <div key={loc.id}>
                                        <div className="row-between" style={{ alignItems: 'baseline' }}>
                                            <b>{loc.name}</b>
                                            <span className="muted" style={{ fontSize: 12.5 }}>{fmtNum((Number(loc.inKg || 0) / locTotalIn) * 100)}% ukupnog ulaza</span>
                                        </div>
                                        <div className="dash-loc-bar"><i style={{ width: `${(Number(loc.inKg || 0) / locMaxIn) * 100}%`, background: 'var(--in)' }} /><span>{fmtWeight(loc.inKg)}</span></div>
                                        <div className="dash-loc-bar"><i style={{ width: `${(Number(loc.outKg || 0) / locMaxIn) * 100}%`, background: 'var(--out)' }} /><span>{fmtWeight(loc.outKg)}</span></div>
                                    </div>
                                ))}
                                <div className="row-between dash-loc-foot"><span className="muted">Vozila trenutno u krugu</span><b>{fmtNum(openTickets.length)}</b></div>
                            </div>
                        </Card>
                    ) : (
                        <Card className="dash-span-4" title="Vozila u krugu" subtitle={`${fmtNum(waitingClose)} čeka zatvaranje`} actions={<Link href="/gate" className="ui-btn ghost sm no-print">Vaganje</Link>}>
                            {openTickets.length === 0 ? <div className="muted">Nema otvorenih vaganja.</div> : (
                                <div className="stack" style={{ gap: 10 }}>
                                    {openTickets.slice(0, 6).map((t) => (
                                        <div key={t.id} className="row-between">
                                            <span><b className="num" style={{ textAlign: 'left' }}>{t.plate || t.code}</b> <span className="muted">· {t.partner}</span></span>
                                            <StatusBadge status={t.status} />
                                        </div>
                                    ))}
                                </div>
                            )}
                        </Card>
                    )}

                    <Card className="dash-span-4" title="Top dobavljači" actions={<Link href="/sourcing/suppliers" className="ui-btn ghost sm no-print">Svi</Link>} flush>
                        {(data?.topSuppliers || []).length === 0 ? <div className="muted" style={{ padding: '0 22px 20px' }}>Nema ulaza od dobavljača u periodu.</div> : (
                            <div className="ui-table-wrap">
                                <table>
                                    <thead><tr><th>Dobavljač</th><th className="num">Isporučeno</th></tr></thead>
                                    <tbody>
                                        {data.topSuppliers.slice(0, 6).map((r, i) => (
                                            <tr key={r.key}><td><span className="muted num" style={{ display: 'inline-block', width: 18, textAlign: 'left' }}>{i + 1}</span><span style={{ fontWeight: 500 }}>{r.label}</span></td><td className="num" style={{ fontWeight: 500 }}>{fmtWeight(r.kg)}</td></tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>

                    <Card
                        className="dash-span-4"
                        title={materialView === 'in' ? 'Najviše primljeno' : 'Najviše izdano'}
                        actions={<Segmented options={[{ value: 'in', label: 'Ulaz' }, { value: 'out', label: 'Izlaz' }]} value={materialView} onChange={setMaterialView} ariaLabel="Materijali" />}
                    >
                        {matRows.length === 0 ? <div className="muted">Nema kretanja u periodu.</div> : (
                            <div className="stack" style={{ gap: 14 }}>
                                <div className="dash-share">
                                    {matRows.slice(0, 6).map((r, i) => <i key={r.key} style={{ width: `${(Number(r.kg || 0) / matTotal) * 100}%`, background: MAT_SHADES[i] }} />)}
                                </div>
                                <div className="stack" style={{ gap: 10 }}>
                                    {matRows.slice(0, 6).map((r, i) => (
                                        <div key={r.key} className="dash-mat-row">
                                            <span className="dash-swatch" style={{ background: MAT_SHADES[i] }} />
                                            <span className="dash-mat-name">{String(r.label || '').split(' · ').pop()}</span>
                                            <b className="num">{fmtWeight(r.kg)}</b>
                                            <span className="muted num" style={{ width: 40 }}>{fmtNum((Number(r.kg || 0) / matTotal) * 100)}%</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </Card>

                    <Card className="dash-span-4" title="Aktivne narudžbe" actions={<Link href="/sourcing/contracts" className="ui-btn ghost sm no-print">Sve</Link>}>
                        {(data?.orders || []).length === 0 ? <div className="muted">Nema aktivnih narudžbi.</div> : (
                            <div className="stack" style={{ gap: 16 }}>
                                {data.orders.slice(0, 5).map((order) => {
                                    const pct = order.plannedKg > 0 ? Math.min(100, Math.round((order.doneKg / order.plannedKg) * 100)) : 0;
                                    return (
                                        <div key={order.id}>
                                            <div className="row-between" style={{ fontSize: 13.5, gap: 8 }}>
                                                <span style={{ minWidth: 0 }}><b>{order.code}</b> <span className="muted">· {order.partner}</span></span>
                                                <b className="num">{pct}%</b>
                                            </div>
                                            <div className="dash-progress"><i style={{ width: `${pct}%`, background: order.direction === 'SELL' ? 'var(--out)' : 'var(--in)' }} /></div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </Card>
                </div>

                <Card title="Zadnje transakcije" subtitle="Zatvorena vaganja, otkup i prodaja na malo u periodu" flush>
                    {(data?.recentTickets || []).length === 0 ? (
                        <EmptyState title="Nema transakcija u periodu" />
                    ) : (
                        <div className="ui-table-wrap">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Vrijeme</th>
                                        <th>Kod</th>
                                        <th>Tip</th>
                                        <th>Komitent</th>
                                        <th>Materijal</th>
                                        <th className="num">Neto</th>
                                        <th className="num">Iznos</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.recentTickets.map((t) => (
                                        <tr key={t.id}>
                                            <td>{fmtDateTime(t.date)}</td>
                                            <td className="font-code" style={{ fontSize: 13 }}><Link href={`/gate/${t.id}`} style={{ color: 'var(--primary)' }}>{t.code}</Link></td>
                                            <td>
                                                <Badge tone={t.type === 'OUT' || t.type === 'POS_OUT' ? 'orange' : t.type === 'POS' ? 'success' : 'info'}>
                                                    {t.type === 'OUT' ? 'Izlaz' : t.type === 'AUTO' ? 'Auto' : t.type === 'POS' ? 'Otkup' : t.type === 'POS_OUT' ? 'Mala prodaja' : 'Ulaz'}
                                                </Badge>
                                            </td>
                                            <td>{t.partner}</td>
                                            <td>{t.material}</td>
                                            <td className="num">{fmtKg(t.net)}</td>
                                            <td className="num">{t.type === 'POS' || t.type === 'POS_OUT' ? fmtMoney(t.total) : <span className="muted">—</span>}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>

                <div className="muted" style={{ fontSize: 12.5 }}>
                    Iznosi u KM postoje samo za direktan otkup i prodaju na malo — vaganja ulaz/izlaz nemaju unesenu cijenu. Vrijednost zaliha = stanje × prosječna nabavna cijena.
                </div>
            </div>

            <style>{`
                .dash-dates { display: flex; gap: 6px; }
                .dash-dates .ui-input { width: 140px; height: 38px; font-size: 13px; }
                .dash-row { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 16px; }
                .dash-span-8 { grid-column: span 8; }
                .dash-span-4 { grid-column: span 4; }
                .dash-loc-bar { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
                .dash-loc-bar i { display: block; height: 8px; border-radius: 999px; min-width: 2px; }
                .dash-loc-bar span { margin-left: auto; font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
                .dash-loc-foot { padding-top: 14px; border-top: 1px solid var(--border-soft); font-size: 13px; }
                .dash-share { display: flex; height: 10px; border-radius: 999px; overflow: hidden; gap: 2px; }
                .dash-share i { display: block; height: 100%; }
                .dash-mat-row { display: flex; align-items: center; gap: 10px; font-size: 13.5px; }
                .dash-swatch { width: 8px; height: 8px; border-radius: 2px; flex-shrink: 0; }
                .dash-mat-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .dash-progress { height: 6px; border-radius: 999px; background: var(--border-soft); margin-top: 8px; overflow: hidden; }
                .dash-progress i { display: block; height: 100%; border-radius: 999px; }
                @media (max-width: 1200px) { .dash-span-8, .dash-span-4 { grid-column: span 12; } }
                @media (max-width: 720px) { .dash-dates { width: 100%; } .dash-dates .ui-input { flex: 1; width: auto; } }
            `}</style>
        </div>
    );
}
