'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import Segmented from '@/components/UI/Segmented';
import StatCard from '@/components/UI/StatCard';
import { fmtMonth, fmtNum, localYmd } from '@/lib/format';
import { State, Table, Two, duration, exportExcel, km, money, useFleet } from '@/components/Fleet/kit';

const KINDS = { gorivo: 'gorivo', dijelovi: 'dijelovi', gume: 'gume', servis: 'servis', registracije: 'registracije' };
const FUEL = '#0e1116'; const OTHER = '#e2632a';

function Chart({ months }) {
    const max = Math.max(1, ...months.flatMap((m) => [m.fuel || 0, m.other || 0]));
    const unit = 10 ** Math.floor(Math.log10(max));
    const top = Math.ceil(max / unit) * unit;
    const step = 720 / months.length;
    const w = Math.min(34, step / 3);
    const h = (v) => ((v || 0) / top) * 150;
    return (
        <svg className="fl-chart" viewBox="0 0 800 200" role="img" aria-label={`Troškovi po mjesecima: ${months.map((m) => `${fmtMonth(m.month)} gorivo ${money(m.fuel || 0)}, ostalo ${money(m.other || 0)}`).join('; ')}`}>
            {[0, 0.5, 1].map((p) => <g key={p}><path d={`M64 ${170 - p * 150}H796`} stroke="#f0f0ed" strokeWidth="1.5" /><text x="56" y={175 - p * 150} textAnchor="end" fill="#666b73">{fmtNum(top * p)}</text></g>)}
            {months.map((m, i) => {
                const x = 70 + i * step + step / 2;
                return (
                    <g key={m.month}>
                        <rect x={x - w - 2} y={170 - h(m.fuel)} width={w} height={h(m.fuel)} rx="4" fill={FUEL}><title>{`${fmtMonth(m.month)}, gorivo: ${money(m.fuel || 0)}`}</title></rect>
                        <rect x={x + 2} y={170 - h(m.other)} width={w} height={h(m.other)} rx="4" fill={OTHER}><title>{`${fmtMonth(m.month)}, održavanje i registracije: ${money(m.other || 0)}`}</title></rect>
                        <text x={x} y="192" textAnchor="middle" fill="#666b73">{fmtMonth(m.month)}</text>
                    </g>
                );
            })}
        </svg>
    );
}

export default function CostsPage() {
    const [period, setPeriod] = useState('6');
    const now = new Date();
    const first = period === '1' ? new Date(now.getFullYear(), now.getMonth(), 1) : period === '6' ? new Date(now.getFullYear(), now.getMonth() - 5, 1) : new Date(now.getFullYear(), 0, 1);
    const from = localYmd(first); const to = localYmd();
    const q = useFleet(`/costs?from=${from}&to=${to}`);
    const rows = q.data?.vehicles || [];
    const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
    const total = sum('total'); const kmAll = sum('km'); const rest = total - sum('gorivo');
    const pct = (v) => (total ? `${fmtNum((v / total) * 100)} % troška` : undefined);
    const perKm = (r) => (r.km > 0 && r.total ? r.total / r.km : null);
    const worst = (r) => Object.keys(KINDS).sort((a, b) => (r[b] || 0) - (r[a] || 0))[0];
    const excel = () => exportExcel(`troskovi_${from}_${to}`, [
        ['Vozila', rows.map((r) => ({ Vozilo: r.name, Tablice: r.plate, Kilometara: r.km, 'Gorivo (KM)': r.gorivo, Litara: r.liters, 'Dijelovi (KM)': r.dijelovi, 'Gume (KM)': r.gume, 'Rad (KM)': r.servis, 'Registracije (KM)': r.registracije, 'Ukupno (KM)': r.total, 'KM po kilometru': perKm(r) === null ? null : Math.round(perKm(r) * 100) / 100 }))],
        ['Vozači', q.data.drivers.map((d) => ({ 'Vozač': d.full_name, Smjena: d.shifts, Kilometara: d.km, 'Sati vožnje': d.moving_s === null ? null : Math.round(d.moving_s / 360) / 10, 'Sipao litara': d.liters }))],
        ['Po mjesecima', q.data.months.map((m) => ({ Mjesec: m.month, 'Gorivo (KM)': m.fuel, 'Održavanje i registracije (KM)': m.other }))],
    ]);
    return (
        <div className="ui-page">
            <PageHeader title="Troškovi" subtitle="Koliko košta svaki kamion i po kilometru" actions={<Button icon={Download} onClick={excel} disabled={!q.data}>Preuzmi Excel</Button>} />
            <div><Segmented ariaLabel="Period" value={period} onChange={setPeriod} options={[{ value: '1', label: 'Ovaj mjesec' }, { value: '6', label: '6 mjeseci' }, { value: 'y', label: 'Ova godina' }]} /></div>
            <State q={q}>
                <div className="ui-kpi-grid kpi-4">
                    <StatCard label="Ukupno" value={money(total)} />
                    <StatCard label="Gorivo" value={money(sum('gorivo'))} hint={pct(sum('gorivo'))} />
                    <StatCard label="Dijelovi, gume, servis i registracije" value={money(rest)} hint={pct(rest)} />
                    <StatCard label="Po kilometru" value={kmAll > 0 ? `${fmtNum(total / kmAll, 2)} KM` : '—'} hint={km(kmAll)} />
                </div>
                {q.data?.months.length > 0 && <Card title="Po mjesecima"><Chart months={q.data.months} /><div className="fl-legend"><span><i style={{ background: FUEL }} />Gorivo</span><span><i style={{ background: OTHER }} />Održavanje i registracije</span></div></Card>}
                <Card title="Po vozilu" subtitle="Najskuplje po kilometru prvo" flush>
                    <Table empty="Još nema troškova u ovom periodu." cols={['Vozilo', ['Kilometara', 'r'], ['Gorivo', 'r'], ['Dijelovi i gume', 'r'], ['Servis', 'r'], ['Registracije', 'r'], ['Po km', 'r'], 'Najviše na']}
                        rows={rows.map((r) => ({ key: r.id, cells: [<Two key="v" a={r.name} b={r.plate} href={`/fleet/vozila/${r.id}?tab=troskovi`} />, fmtNum(r.km || 0), money(r.gorivo || 0), money((r.dijelovi || 0) + (r.gume || 0)), money(r.servis || 0), money(r.registracije || 0), perKm(r) === null ? '—' : `${fmtNum(perKm(r), 2)} KM`, r.total ? KINDS[worst(r)] : '—'] }))} />
                </Card>
                <Card title="Po vozaču" flush>
                    <Table empty="Još nema smjena u ovom periodu." cols={['Vozač', ['Smjena', 'r'], ['Kilometara', 'r'], ['Vrijeme vožnje', 'r'], ['Sipao', 'r']]}
                        rows={(q.data?.drivers || []).map((d) => ({ key: d.id, cells: [d.full_name, fmtNum(d.shifts), km(d.km || 0), duration(d.moving_s), d.liters ? `${fmtNum(d.liters)} l` : '—'] }))} />
                </Card>
            </State>
        </div>
    );
}
