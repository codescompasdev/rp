'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, CircleDot, FileCheck, Fuel, MapPin, Package, Plus, ShoppingCart, Wrench } from 'lucide-react';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import Segmented from '@/components/UI/Segmented';
import StatCard from '@/components/UI/StatCard';
import Link from 'next/link';
import { fmtLongDate, fmtTime } from '@/lib/format';
import FleetMap from '@/components/Fleet/FleetMap';
import { DefectDialog } from '@/components/Fleet/dialogs';
import { Dl, Item, State, Table, Two, alertView, days, km, money, onService, plural, useFleet } from '@/components/Fleet/kit';

const ICON = { dokument: FileCheck, servis: Wrench, gume: CircleDot, nabavka: ShoppingCart, dio_min: Package, dio_stigao: Package, kvar: AlertTriangle, signal: MapPin, gorivo: Fuel };

function gps(s) {
    if (!s.live) return ['nema signala', 'danger'];
    const min = Math.round((Date.now() - new Date(s.live.recorded_at)) / 60000);
    if (min >= 5) return [`nema signala ${min} min`, 'warning'];
    const kmh = Math.round((s.live.speed_mps || 0) * 3.6);
    return [kmh > 3 ? `radi, ${kmh} km/h` : 'radi, stoji', 'success'];
}

export default function FleetPage() {
    const q = useFleet('/overview', 10000);
    const router = useRouter();
    const [only, setOnly] = useState('all');
    const [defect, setDefect] = useState(false);
    const d = q.data;
    const markers = useMemo(() => (d?.live || []).filter((l) => only === 'all' || !l.ended_at).map((l) => ({
        id: l.vehicle_id, lat: l.lat, lon: l.lon, label: l.plate, tone: l.ended_at ? 'muted' : 'ink',
        onClick: () => router.push(l.ended_at ? `/fleet/vozila/${l.vehicle_id}` : `/fleet/voznje/${l.shift_id}`),
    })), [d, only, router]);

    const cost = (kind) => d?.costs.find((c) => c.kind === kind)?.amount || 0;
    const service = (d?.vehicles || []).filter(onService).length;
    const free = (d?.vehicles.length || 0) - (d?.shifts.length || 0) - service;

    return (
        <div className="ui-page">
            <PageHeader title="Pregled voznog parka" subtitle={fmtLongDate(new Date())} actions={<>
                <Button variant="secondary" icon={AlertTriangle} onClick={() => setDefect(true)}>Prijavi kvar</Button>
                <Button icon={Plus} href="/fleet/nabavka/nova">Nabavka dijela</Button>
            </>} />
            <State q={q} height={520}>
                {d && <>
                    {q.error && <Alert tone="warning">{q.error} Prikazano je zadnje poznato stanje.</Alert>}
                    {!d.gps_storage_ok && <Alert tone="danger">Prostor za GPS sljedećeg mjeseca nije otvoren. Na serveru pokreni ponovo backend i javi podršci ako poruka ostane.</Alert>}
                    <div className="ui-kpi-grid kpi-4">
                        <StatCard label="Vozila na putu" value={`${d.shifts.length} / ${d.vehicles.length}`} hint={`${service} na servisu, ${free} slobodno`} />
                        <StatCard label="Kilometara danas" value={km(d.today_km)} hint={d.shifts.length ? `${plural(d.shifts.length, 'smjena', 'smjene', 'smjena')} u toku` : 'niko trenutno ne vozi'} />
                        <StatCard label="Čeka dijelove" value={plural(d.waiting.vehicles, 'vozilo', 'vozila', 'vozila')} hint={`${plural(d.waiting.ordered, 'stavka naručena', 'stavke naručene', 'stavki naručeno')}`} />
                        <StatCard label="Rokovi u 30 dana" value={d.docs.n} hint={d.docs.n ? (d.docs.nearest < 0 ? 'jedan je već istekao' : `najbliži za ${days(d.docs.nearest)}`) : 'ništa ne ističe'} />
                    </div>
                    <div className="fl-row">
                        <div className="fl-col">
                            <Card title="Karta uživo" subtitle="Osvježava se svakih 10 sekundi" flush actions={<Segmented ariaLabel="Šta prikazati" value={only} onChange={setOnly} options={[{ value: 'all', label: 'Sva vozila' }, { value: 'road', label: 'Na putu' }]} />}>
                                <FleetMap markers={markers} height={430} fitKey={`${only}:${markers.map((m) => m.id).sort().join()}`} label="Karta sa vozilima uživo" />
                                {!markers.length && <div className="fl-empty">Vozilo se pojavi na karti kad vozač započne smjenu i telefon pošalje prvu lokaciju.</div>}
                            </Card>
                            <Card title="Smjene u toku" flush>
                                <Table empty="Trenutno niko ne vozi." cols={['Vozilo', 'Vozač', 'Od', ['Danas', 'r'], 'GPS']} rows={d.shifts.map((s) => {
                                    const [text, tone] = gps(s);
                                    return { key: s.id, cells: [<Two key="v" a={s.name} b={s.plate} href={`/fleet/voznje/${s.id}`} />, s.driver_name, fmtTime(s.started_at), km(s.km), <Badge key="g" tone={tone}>{text}</Badge>] };
                                })} />
                            </Card>
                        </div>
                        <div className="fl-col">
                            <Card title="Traži pažnju" subtitle="Najhitnije prvo" flush>
                                <div className="fl-list">
                                    {d.alerts.length === 0 && <Item icon={CheckCircle2} tone="success" title="Sve je u redu" text="Nema rokova, kvarova ni kašnjenja" />}
                                    {d.alerts.slice(0, 7).map((a) => { const v = alertView(a); return <Item key={a.id} icon={ICON[a.kind] || AlertTriangle} tone={v.tone} title={v.title} text={v.text} href={v.href} />; })}
                                    {d.alerts.length > 7 && <Item title={`Još ${d.alerts.length - 7}`} href="/fleet/obavjestenja" />}
                                </div>
                            </Card>
                            <Card title="Troškovi ovog mjeseca" actions={<Link className="dp-link" href="/fleet/troskovi">Detaljno</Link>}>
                                <Dl rows={[['Gorivo', money(cost('gorivo'))], ['Dijelovi', money(cost('dijelovi'))], ['Gume', money(cost('gume'))], ['Radionice', money(cost('servis'))], ['Registracije', money(cost('registracije'))]]} />
                                <div className="fl-total"><span>Ukupno</span><span>{money(d.costs.reduce((a, c) => a + c.amount, 0))}</span></div>
                            </Card>
                        </div>
                    </div>
                </>}
            </State>
            {defect && <DefectDialog onClose={() => setDefect(false)} onDone={q.reload} />}
        </div>
    );
}
