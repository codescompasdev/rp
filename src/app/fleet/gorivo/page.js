'use client';

import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import StatCard from '@/components/UI/StatCard';
import { fmtDate, fmtNum, fmtTime, localYmd } from '@/lib/format';
import { FuelTable } from '@/components/Fleet/FuelTable';
import { FuelDialog } from '@/components/Fleet/dialogs';
import { Bar, exportExcel, money, plural, useFleet } from '@/components/Fleet/kit';

export default function FuelPage() {
    const [rows, setRows] = useState([]);
    const [adding, setAdding] = useState(false);
    const month = localYmd().slice(0, 7);
    const costs = useFleet(`/costs?from=${month}-01&to=${localYmd()}`);
    const fuel = rows.filter((f) => f.kind === 'gorivo');
    const now = fuel.filter((f) => localYmd(new Date(f.fueled_at)).startsWith(month));
    const spent = now.reduce((a, f) => a + (f.total || 0), 0);
    const kmMonth = (costs.data?.vehicles || []).reduce((a, v) => a + (v.km || 0), 0);
    const check = rows.filter((f) => f.review_status === 'provjeriti').length;
    // prosjek zadnjih mjerenja od punog do punog, po vozilu
    const per = Object.values(fuel.filter((f) => f.l_100km !== null).reduce((acc, f) => { const v = acc[f.vehicle_id] ||= { name: f.name, list: [] }; if (v.list.length < 10) v.list.push(f.l_100km); return acc; }, {}))
        .map((v) => ({ name: v.name, avg: v.list.reduce((a, b) => a + b, 0) / v.list.length })).sort((a, b) => b.avg - a.avg);

    return (
        <div className="ui-page">
            <PageHeader title="Gorivo" subtitle="Ko je, kada i koliko sipao" actions={<>
                <Button variant="secondary" icon={Download} disabled={!rows.length} onClick={() => exportExcel(`gorivo_${localYmd()}`, [['Gorivo', rows.map((f) => ({ Datum: fmtDate(f.fueled_at), Vrijeme: fmtTime(f.fueled_at), Vozilo: f.name, Tablice: f.plate, 'Vozač': f.full_name, Vrsta: f.kind === 'adblue' ? 'AdBlue' : 'Gorivo', Litara: f.liters, 'Iznos (KM)': f.total, 'Kilometraža': f.odometer_km, 'l/100 km': f.l_100km, Pumpa: f.station, 'Broj računa': f.receipt_no, Provjera: f.review_reason }))]])}>Izvezi</Button>
                <Button icon={Plus} onClick={() => setAdding(true)}>Upiši sipanje</Button>
            </>} />
            <div className="ui-kpi-grid kpi-4">
                <StatCard label="Ovaj mjesec" value={`${fmtNum(now.reduce((a, f) => a + f.liters, 0))} l`} hint={money(spent)} />
                <StatCard label="Prosjek parka" value={per.length ? `${fmtNum(per.reduce((a, v) => a + v.avg, 0) / per.length, 1)} l` : '—'} hint="na 100 km" />
                <StatCard label="Trošak goriva" value={kmMonth > 0 ? `${fmtNum(spent / kmMonth, 2)} KM` : '—'} hint="po kilometru ovog mjeseca" />
                <StatCard label="Za provjeru" value={plural(check, 'unos', 'unosa', 'unosa')} hint={check ? 'klikni red označen crveno' : 'sve je u redu'} />
            </div>
            <div className="fl-row">
                <FuelTable onLoaded={setRows} refresh={costs} />
                <Card title="Potrošnja na 100 km" subtitle="Od punog do punog rezervoara">
                    {per.length === 0 && <p className="muted" style={{ margin: 0 }}>Računa se čim isto vozilo dva puta bude napunjeno do vrha.</p>}
                    {per.map((v) => <Bar key={v.name} label={v.name} value={`${fmtNum(v.avg, 1)} l`} pct={(v.avg / per[0].avg) * 95} />)}
                </Card>
            </div>
            {adding && <FuelDialog onClose={() => setAdding(false)} onDone={costs.reload} />}
        </div>
    );
}
