'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, CircleDot, Pencil, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import Segmented from '@/components/UI/Segmented';
import StatCard from '@/components/UI/StatCard';
import { addDaysYmd, fmtDate, fmtNum, fmtTime, localYmd } from '@/lib/format';
import { DefectDialog, DocumentDialog, FuelDialog, OdometerDialog, OrderDialog, PlanDialog, VehicleDialog } from '@/components/Fleet/dialogs';
import { FuelTable } from '@/components/Fleet/FuelTable';
import { Bar, CATEGORY, Crumbs, DaysLeft, Dl, Item, State, Table, Two, duration, errText, km, money, serviceLeft, useFleet } from '@/components/Fleet/kit';
import TyreAxles, { TyreTable } from '@/components/Fleet/Tyres';

const TABS = [['voznje', 'Vozači i vožnje'], ['servisi', 'Servisi i dijelovi'], ['gume', 'Gume'], ['gorivo', 'Gorivo'], ['dokumenti', 'Dokumenti'], ['troskovi', 'Troškovi']];

function Drives({ v }) {
    const [driver, setDriver] = useState(null);
    const [period, setPeriod] = useState('week');
    const picked = driver ?? v.drivers[0]?.driver_id ?? null;
    const from = period === 'all' ? '' : `&from=${addDaysYmd(localYmd(), period === 'week' ? -6 : -29)}`;
    const q = useFleet(picked ? `/shifts?vehicle=${v.id}&driver=${picked}${from}` : null);
    const name = v.drivers.find((d) => d.driver_id === picked)?.full_name;
    const rows = q.data || [];
    return (
        <>
            <Card title="Ko je vozio ovaj kamion" subtitle="Klik na vozača otvara njegove vožnje ispod" flush>
                <Table selected={picked} empty="Još nema završenih smjena." cols={['Vozač', ['Smjena', 'r'], ['Kilometara', 'r'], ['Vrijeme vožnje', 'r'], 'Zadnji put']}
                    rows={v.drivers.map((d) => ({ key: d.driver_id, onClick: () => setDriver(d.driver_id), cells: [<button key="b" type="button" className="fl-linkbtn">{d.full_name}</button>, fmtNum(d.shifts), km(d.km), duration(d.moving_s), fmtDate(d.last_at)] }))} />
            </Card>
            {picked && (
                <Card title={`Vožnje: ${name}`} subtitle={`${km(rows.reduce((a, r) => a + (r.km || 0), 0))} u ovom periodu`} flush actions={<Segmented ariaLabel="Period" value={period} onChange={setPeriod} options={[{ value: 'week', label: 'Sedmica' }, { value: 'month', label: 'Mjesec' }, { value: 'all', label: 'Sve' }]} />}>
                    <State q={q} height={160}>
                        <Table empty="Nema vožnji u ovom periodu." cols={['Datum', 'Vrijeme', ['Pređeno', 'r'], ['Prosjek', 'r'], ['Stajanja', 'r']]}
                            rows={rows.map((r) => ({ key: r.id, cells: [<Two key="d" a={fmtDate(r.started_at)} href={`/fleet/voznje/${r.id}`} />, `${fmtTime(r.started_at)} do ${r.ended_at ? fmtTime(r.ended_at) : 'sada'}`, r.ended_at ? km(r.km) : 'u toku', r.avg_moving_kmh === null ? '—' : `${fmtNum(r.avg_moving_kmh)} km/h`, fmtNum(r.stops)] }))} />
                    </State>
                </Card>
            )}
        </>
    );
}

export default function VehiclePage() {
    const { id } = useParams();
    const router = useRouter();
    const q = useFleet(`/vehicles/${id}`);
    const [tab, setTab] = useState('voznje');
    const [dialog, setDialog] = useState(null);
    const [error, setError] = useState('');
    const [warranty, setWarranty] = useState('all');
    useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (TABS.some(([k]) => k === t)) setTab(t); }, []);
    const v = q.data;
    const costs = useFleet(tab === 'troskovi' ? `/costs?from=${addDaysYmd(localYmd(), -364)}&to=${localYmd()}` : null);
    const close = () => setDialog(null);
    const pick = (t) => { setTab(t); window.history.replaceState(null, '', `?tab=${t}`); };
    const remove = async (question, url, after) => {
        if (!window.confirm(question)) return;
        setError('');
        try { await api.delete(`/flota${url}`); (after || q.reload)(); } catch (e) { setError(errText(e)); }
    };

    if (!v) return <div className="ui-page"><Crumbs items={[['Vozila', '/fleet/vozila']]} /><State q={q} height={480} /></div>;

    const s = v.next_service;
    const tread = v.tyres.map((t) => t.tread_mm).filter((x) => x !== null);
    const doc = (kind) => v.documents.find((d) => d.kind === kind);
    const today = localYmd();
    const parts = v.parts.filter((p) => warranty === 'all' || (p.warranty_until && p.warranty_until >= today));
    const mine = (costs.data?.vehicles || []).find((c) => c.id === v.id);

    return (
        <div className="ui-page dp">
            <Crumbs items={[['Vozila', '/fleet/vozila'], [v.name]]} />
            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <div className="dp-kicker">{v.plate}</div>
                    <h1 className="ui-page-title">{v.name}</h1>
                    <div className="ui-page-subtitle">{v.driver_name ? `Vozi ga ${v.driver_name} od ${fmtTime(v.shift_started)}` : 'Trenutno ga niko ne vozi'}</div>
                </div>
                <div className="ui-page-actions">
                    <Button variant="secondary" icon={AlertTriangle} onClick={() => setDialog('defect')}>Prijavi kvar</Button>
                    <Button icon={ShoppingCart} href={`/fleet/nabavka/nova?vehicle=${v.id}`}>Naruči dio</Button>
                </div>
            </div>
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}
            {v.blocked_by && <Alert tone="danger">Kamion ne smije u vožnju: {v.blocked_by}</Alert>}

            <div className="ui-kpi-grid kpi-4">
                <StatCard label="Kilometraža" value={km(v.odometer)} hint={<button type="button" className="fl-linkbtn" onClick={() => setDialog('odometer')}>Ispravi</button>} />
                <StatCard label="Potrošnja" value={v.l100 === null ? '—' : `${fmtNum(v.l100, 1)} l`} hint={v.l100 === null ? 'treba dva sipanja do vrha' : `na 100 km${v.norm_l_100km ? `, norma ${fmtNum(v.norm_l_100km, 1)} l` : ''}`} />
                <StatCard label={s?.status === 'kasni' ? 'Servis' : 'Do servisa'} value={s ? serviceLeft(s).replace(/^za /, '') : '—'} hint={s ? s.name : 'nema plana servisa'} />
                <StatCard label="Trošak po kilometru" value={v.cost_per_km === null ? '—' : `${fmtNum(v.cost_per_km, 2)} KM`} hint="zadnjih 12 mjeseci" />
            </div>

            <div className="fl-tabs" role="tablist" aria-label="Karton vozila">
                {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => pick(k)}>{label}</button>)}
            </div>

            <div className="fl-row">
                <div className="fl-col">
                    {tab === 'voznje' && <Drives v={v} />}
                    {tab === 'servisi' && <>
                        <Card title="Ugrađeni dijelovi" subtitle="Za svaki dio se vidi zašto, kada i od koga" flush actions={<Segmented ariaLabel="Filter" value={warranty} onChange={setWarranty} options={[{ value: 'all', label: 'Svi dijelovi' }, { value: 'w', label: 'Pod garancijom' }]} />}>
                            <Table empty={warranty === 'w' ? 'Nijedan dio nije pod garancijom.' : 'Još ništa nije ugrađeno. Dijelovi se upišu kad se nalog završi.'} cols={['Dio', 'Zašto', 'Ugrađeno', 'Odakle', ['Cijena', 'r']]}
                                rows={parts.map((p) => ({ key: p.id, cells: [`${p.name}, ${fmtNum(p.qty, 2)} ${p.unit}`, <Two key="z" a={p.title} b={`nalog ${p.order_code}`} href={`/fleet/servis/${p.order_id}`} />, <Two key="u" a={fmtDate(p.installed_at)} b={km(p.odometer_km)} />,
                                    <Two key="o" a={p.partner || 'Naš magacin'} b={[p.purchase_code && `nabavka ${p.purchase_code}`, p.warranty_until && `garancija do ${fmtDate(p.warranty_until)}`].filter(Boolean).join(', ')} />, money(p.price_total)] }))} />
                        </Card>
                        <Card title="Šta je rađeno" flush>
                            <Table empty="Još nema završenih servisa." cols={['Datum', 'Šta je rađeno', 'Ko', ['Kilometraža', 'r'], ['Cijena', 'r'], '']}
                                rows={v.records.map((r) => ({ key: r.id, cells: [fmtDate(r.performed_on), r.description, r.workshop || 'Naš majstor', km(r.odometer_km), money(r.total_cost), <Button key="x" variant="ghost" size="sm" icon={Trash2} aria-label="Obriši servis" onClick={() => remove('Obrisati ovaj servis? Rok sljedećeg servisa se vraća kako je bio prije njega. Dijelovi ostaju skinuti iz magacina.', `/records/${r.id}`)} />] }))} />
                        </Card>
                    </>}
                    {tab === 'gume' && <TyreTable tyres={v.tyres} odometer={v.odometer} onChanged={q.reload} />}
                    {tab === 'gorivo' && <FuelTable vehicleId={v.id} onAdd={() => setDialog('fuel')} refresh={q} />}
                    {tab === 'dokumenti' && (
                        <Card title="Dokumenti" subtitle="Sistem podsjeća 30, 14, 7 i 1 dan prije isteka" flush actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setDialog('doc')}>Dodaj</Button>}>
                            <Table empty="Dodaj registraciju i osiguranje, pa sistem sam prati rok." cols={['Dokument', 'Važi do', 'Ostalo', '']}
                                rows={v.documents.map((d) => ({ key: d.id, cells: [<Two key="k" a={d.kind} b={d.number} />, fmtDate(d.valid_until), <DaysLeft key="l" value={d.days_left} warn={d.warn_days} />, <div key="a" className="fl-actions"><Button size="sm" variant="secondary" onClick={() => setDialog({ doc: { ...d, vname: v.name, plate: v.plate } })}>Produži</Button><Button size="sm" variant="ghost" icon={Trash2} aria-label="Skloni dokument" onClick={() => remove(`Skloniti dokument ${d.kind}?`, `/documents/${d.id}`)} /></div>] }))} />
                        </Card>
                    )}
                    {tab === 'troskovi' && (
                        <Card title="Troškovi u zadnjih 12 mjeseci">
                            <State q={costs} height={160}>
                                {mine ? <>
                                    <Dl rows={[['Gorivo', money(mine.gorivo || 0)], ['Dijelovi', money(mine.dijelovi || 0)], ['Gume', money(mine.gume || 0)], ['Rad radionice', money(mine.servis || 0)], ['Registracije i dokumenti', money(mine.registracije || 0)], ['Pređeno', km(mine.km || 0)]]} />
                                    <div className="fl-total"><span>Ukupno</span><span>{money(mine.total || 0)}</span></div>
                                </> : <span className="muted">Još nema upisanih troškova.</span>}
                            </State>
                        </Card>
                    )}
                </div>

                <div className="fl-col">
                    {tab === 'servisi' ? <>
                        <Card title="Plan servisa" subtitle="Po kilometrima ili datumu, šta prije istekne" actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setDialog('plan')}>Dodaj</Button>}>
                            {v.plans.length === 0 && <p className="muted" style={{ margin: 0 }}>Dodaj npr. mali servis na 20.000 km, i sistem javi kad se približi.</p>}
                            {v.plans.map((p) => {
                                const byKm = p.interval_km ? 1 - p.km_left / p.interval_km : 0;
                                const byDay = p.interval_months ? 1 - p.days_left / (p.interval_months * 30.4) : 0;
                                return (
                                    <div key={p.plan_id}>
                                        <Bar label={p.name} value={serviceLeft(p)} pct={Math.max(byKm, byDay) * 100} tone={p.status === 'u_redu' ? undefined : 'danger'} />
                                        <div className="fl-actions" style={{ margin: '-6px 0 16px' }}>
                                            <Button size="sm" variant="ghost" onClick={() => setDialog({ schedule: p })}>Zakaži</Button>
                                            <Button size="sm" variant="ghost" onClick={() => setDialog({ plan: p })}>Uredi</Button>
                                            <Button size="sm" variant="ghost" onClick={() => remove(`Ukinuti plan "${p.name}"?`, `/plans/${p.plan_id}`)}>Ukini</Button>
                                        </div>
                                    </div>
                                );
                            })}
                        </Card>
                        <Card title="Ove godine"><Dl rows={[['Dijelovi', money(v.spent.parts)], ['Rad radionice', money(v.spent.labor)], ['Broj popravki', fmtNum(v.spent.n)]]} /></Card>
                    </> : tab === 'gume' ? (
                        <Card title="Raspored guma"><TyreAxles vehicle={v} tyres={v.tyres} onChanged={q.reload} /></Card>
                    ) : <>
                        <Card title="Podaci o vozilu" actions={<Button size="sm" variant="secondary" icon={Pencil} onClick={() => setDialog('edit')}>Uredi</Button>}>
                            <Dl rows={[['Tablice', v.plate], ['Vrsta', `${CATEGORY[v.category]}${v.year ? `, ${v.year}.` : ''}`], ['Broj šasije', v.vin], ['Rezervoar', v.tank_l && `${fmtNum(v.tank_l)} l`], ['Gume', v.tyres[0]?.size], ['Registracija do', doc('Registracija') && fmtDate(doc('Registracija').valid_until)], ['Osiguranje do', doc('Osiguranje') && fmtDate(doc('Osiguranje').valid_until)], v.notes && ['Napomena', v.notes]]} />
                        </Card>
                        <Card title="Stanje" flush>
                            <div className="fl-list">
                                {tread.length > 0 && <Item icon={CircleDot} tone={Math.min(...tread) < 4 ? 'warning' : 'success'} title={`Najtanja guma ${fmtNum(Math.min(...tread), 1)} mm`} text="Zakonski najmanje 1,6 mm" />}
                                {v.defects.map((d) => <Item key={d.id} icon={AlertTriangle} tone={d.severity === 'ne_voziti' ? 'danger' : 'warning'} title={d.description} text={d.order_code ? `nalog ${d.order_code}` : 'prijavljen'} href={d.order_id ? `/fleet/servis/${d.order_id}` : undefined} />)}
                                {v.defects.length === 0 && <Item icon={CheckCircle2} tone="success" title="Nema otvorenih kvarova" />}
                            </div>
                        </Card>
                        <Button variant="ghost" icon={Trash2} onClick={() => remove(`Skloniti ${v.name} ${v.plate} iz voznog parka? Istorija vožnji i troškova ostaje.`, `/vehicles/${v.id}`, () => router.push('/fleet/vozila'))}>Skloni vozilo iz parka</Button>
                    </>}
                </div>
            </div>

            {dialog === 'defect' && <DefectDialog vehicleId={v.id} onClose={close} onDone={q.reload} />}
            {dialog === 'odometer' && <OdometerDialog vehicle={v} onClose={close} onDone={q.reload} />}
            {dialog === 'edit' && <VehicleDialog vehicle={v} onClose={close} onDone={q.reload} />}
            {dialog === 'fuel' && <FuelDialog vehicleId={v.id} onClose={close} onDone={q.reload} />}
            {dialog === 'doc' && <DocumentDialog vehicleId={v.id} onClose={close} onDone={q.reload} />}
            {dialog?.doc && <DocumentDialog doc={dialog.doc} onClose={close} onDone={q.reload} />}
            {(dialog === 'plan' || dialog?.plan) && <PlanDialog vehicle={v} plan={dialog.plan} onClose={close} onDone={q.reload} />}
            {dialog?.schedule && <OrderDialog plan={{ ...dialog.schedule, vehicle_id: v.id }} onClose={close} onDone={(res) => router.push(`/fleet/servis/${res.data.data.id}`)} />}
        </div>
    );
}
