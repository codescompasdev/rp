'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { TrendingUp } from 'lucide-react';
import api from '@/lib/api';
import { fmtMoney, fmtMonth, fmtNum, localYmd, toNum } from '@/lib/format';
import { displayCode } from '@/lib/materialsAdapter';
import Alert from '@/components/UI/Alert';
import EmptyState from '@/components/UI/EmptyState';
import PageHeader from '@/components/UI/PageHeader';
import Segmented from '@/components/UI/Segmented';
import StatCard from '@/components/UI/StatCard';
import ColumnChart from '@/components/Charts/ColumnChart';
import Legend from '@/components/Charts/Legend';

const tons = (kg) => `${fmtNum(toNum(kg) / 1000, 2)} t`;
const price = (value) => (value ? toNum(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
const SERIES = [
    { key: 'revenue', label: 'Prodaja', color: 'var(--ink)' },
    { key: 'cost', label: 'Trošak prodate robe', color: 'var(--out)' },
];

function range(period) {
    const now = new Date();
    const y = now.getFullYear();
    if (period === 'month') return { from: localYmd(new Date(y, now.getMonth(), 1)), to: localYmd(now) };
    if (period === '3m') return { from: localYmd(new Date(y, now.getMonth() - 2, 1)), to: localYmd(now) };
    if (period === 'last') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    return { from: `${y}-01-01`, to: localYmd(now) };
}
const PERIODS = [
    { value: 'month', label: 'Ovaj mjesec' },
    { value: '3m', label: '3 mjeseca' },
    { value: 'year', label: 'Ova godina' },
    { value: 'last', label: 'Prošla godina' },
];

/** Zarada po materijalu: koliko je kupljeno i prodano, po kojoj prosječnoj cijeni i šta je ostalo. */
export default function MarginsPage() {
    const [period, setPeriod] = useState('year');
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError('');
        api.get('/reports/margins', { params: range(period) })
            .then((res) => { if (!cancelled) setData(res?.data?.data || null); })
            .catch(() => { if (!cancelled) setError('Učitavanje zarade nije uspjelo.'); })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [period]);

    const totals = data?.totals || {};
    const marginPct = totals.revenue > 0 ? (totals.realized / totals.revenue) * 100 : null;
    const chartData = useMemo(() => (data?.months || []).map((m) => ({
        key: m.month, label: fmtMonth(m.month), tooltipLabel: fmtMonth(m.month), values: { revenue: m.revenue, cost: m.cost },
    })), [data]);
    const materials = (data?.materials || []).filter((m) => m.inKg || m.outKg);

    return (
        <div className="ui-page">
            <PageHeader
                title="Zarada po materijalu"
                subtitle="Prodaja minus prodata količina po prosječnoj otkupnoj cijeni u periodu (procjena, za izabranu lokaciju)"
                actions={<Segmented options={PERIODS} value={period} onChange={setPeriod} ariaLabel="Period" />}
            />

            {error && <Alert tone="danger">{error}</Alert>}

            <div className="ui-kpi-grid kpi-4">
                <StatCard label="Prodaja" value={fmtMoney(totals.revenue, 0)} hint="vaga izlaz + maloprodaja" loading={loading} />
                <StatCard label="Trošak prodate robe" value={fmtMoney(totals.cost, 0)} hint={`otkup u periodu: ${fmtMoney(totals.bought, 0)}`} loading={loading} />
                <StatCard label="Ostvarena razlika" value={fmtMoney(totals.realized, 0)} hint={marginPct === null ? 'nema prodaje u periodu' : `${fmtNum(marginPct, 1)}% od prodaje`} loading={loading} />
                <StatCard label="Vrijednost zaliha" value={fmtMoney(totals.stockValue, 0)} hint="stanje × prosječna nabavna" loading={loading} />
            </div>

            <section className="ui-card">
                <div className="ui-card-header">
                    <div>
                        <div className="ui-card-title">Po mjesecima</div>
                        <div className="ui-card-subtitle">Prodaja i trošak prodate robe; razlika je u tabeli ispod</div>
                    </div>
                </div>
                <div className="ui-card-body stack" style={{ gap: 12 }}>
                    {chartData.length === 0 ? (
                        <EmptyState icon={TrendingUp} title="Nema prodaje ni otkupa u periodu" text="Probaj duži period." />
                    ) : (
                        <>
                            <Legend series={SERIES} />
                            <ColumnChart data={chartData} series={SERIES} height={240} formatValue={(v) => fmtMoney(v, 0)} formatAxis={(v) => fmtNum(v / 1000, 0) + 'k'} ariaLabel="Prodaja i trošak po mjesecima" />
                            <div className="ui-table-wrap">
                                <table>
                                    <thead>
                                        <tr><th>Mjesec</th><th className="num">Otkup</th><th className="num">Prodaja</th><th className="num">Trošak prodate robe</th><th className="num">Razlika</th></tr>
                                    </thead>
                                    <tbody>
                                        {data.months.map((m) => (
                                            <tr key={m.month}>
                                                <td style={{ fontWeight: 600 }}>{fmtMonth(m.month)}</td>
                                                <td className="num">{fmtMoney(m.bought, 0)}</td>
                                                <td className="num">{fmtMoney(m.revenue, 0)}</td>
                                                <td className="num">{fmtMoney(m.cost, 0)}</td>
                                                <td className="num" style={{ fontWeight: 600, color: m.realized < 0 ? 'var(--danger-ink)' : 'var(--success-ink)' }}>{fmtMoney(m.realized, 0)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    )}
                </div>
            </section>

            <section className="ui-card">
                <div className="ui-card-header">
                    <div>
                        <div className="ui-card-title">Po materijalu</div>
                        <div className="ui-card-subtitle">Najveća ostvarena razlika prva · klik otvara materijal</div>
                    </div>
                </div>
                {!loading && materials.length === 0 ? (
                    <EmptyState icon={TrendingUp} title="Nema kretanja u periodu" />
                ) : (
                    <div className="ui-table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Materijal</th>
                                    <th className="num">Kupljeno</th>
                                    <th className="num">Prosj. otkup</th>
                                    <th className="num">Prodano</th>
                                    <th className="num">Prosj. prodaja</th>
                                    <th className="num">Razlika/kg</th>
                                    <th className="num">Ostvareno</th>
                                    <th className="num">Zalihe</th>
                                </tr>
                            </thead>
                            <tbody>
                                {materials.map((m) => (
                                    <tr key={m.materialId}>
                                        <td>
                                            <Link href={`/inventory/${m.materialId}`} className="dp-link" style={{ fontWeight: 600 }}>{m.name}</Link>
                                            {displayCode(m.code) && <div className="muted" style={{ fontSize: 12 }}>{displayCode(m.code)}</div>}
                                        </td>
                                        <td className="num">{tons(m.inKg)}</td>
                                        <td className="num">{price(m.avgBuy)}</td>
                                        <td className="num">{tons(m.outKg)}</td>
                                        <td className="num">{price(m.avgSell)}</td>
                                        <td className="num" style={{ color: m.marginPerKg < 0 ? 'var(--danger-ink)' : undefined }}>{m.marginPerKg === null ? '—' : price(m.marginPerKg)}</td>
                                        <td className="num" style={{ fontWeight: 600, color: m.realized < 0 ? 'var(--danger-ink)' : 'var(--success-ink)' }}>{fmtMoney(m.realized, 0)}</td>
                                        <td className="num">{fmtMoney(m.stockValue, 0)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>
        </div>
    );
}
