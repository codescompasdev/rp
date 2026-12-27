'use client';

import { useState } from 'react';
import { CircleDot, Plus, ShoppingCart, Wrench } from 'lucide-react';
import api from '@/lib/api';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import Select from '@/components/UI/Select';
import StatCard from '@/components/UI/StatCard';
import { fmtDate, fmtNum } from '@/lib/format';
import { FormModal, Item, State, money, plural, purchaseBadge, useFleet } from '@/components/Fleet/kit';
import TyreAxles, { SEASONS, TyreTable, positionText } from '@/components/Fleet/Tyres';

const EVENT = { stavljena: 'Stavljena', skinuta: 'Skinuta', mjerenje: 'Izmjerena', popravka: 'Popravljena', otpis: 'Otpisana' };

export default function TyresPage() {
    const q = useFleet('/tyres');
    const vehicles = useFleet('/vehicles');
    const purchases = useFleet('/purchases');
    const [picked, setPicked] = useState('');
    const [adding, setAdding] = useState(false);
    const d = q.data;
    const mounted = (d?.tyres || []).filter((t) => t.status === 'na_vozilu');
    const stock = (d?.tyres || []).filter((t) => t.status === 'magacin');
    const thin = mounted.filter((t) => t.tread_mm !== null && t.tread_mm < d.warn_mm);
    // prvo otvori vozilo kojem guma treba zamjenu
    const vehicle = (vehicles.data || []).find((v) => String(v.id) === picked) || (vehicles.data || []).find((v) => v.id === (thin[0] || mounted[0])?.vehicle_id) || vehicles.data?.[0];
    const own = mounted.filter((t) => t.vehicle_id === vehicle?.id);
    const ordered = (purchases.data || []).filter((p) => p.purpose === 'gume' && ['trazeno', 'naruceno'].includes(p.status));
    const winter = stock.filter((t) => t.season === 'zimska').length;

    return (
        <div className="ui-page">
            <PageHeader title="Gume" subtitle="Koja guma je na kom vozilu, koliko je istrošena i kad je stavljena" actions={<>
                <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>Upiši gume u magacin</Button>
                <Button icon={ShoppingCart} href={`/fleet/nabavka/nova?purpose=gume${vehicle ? `&vehicle=${vehicle.id}` : ''}`}>Nabavi gume</Button>
            </>} />
            <State q={q}>
                {d && <>
                    <div className="ui-kpi-grid kpi-4">
                        <StatCard label="Na vozilima" value={mounted.length} hint={plural(new Set(mounted.map((t) => t.vehicle_id)).size, 'vozilo', 'vozila', 'vozila')} />
                        <StatCard label="U magacinu" value={stock.length} hint={winter ? `od toga ${winter} zimskih` : undefined} />
                        <StatCard label="Pred zamjenu" value={thin.length} hint={`ispod ${fmtNum(d.warn_mm, 1)} mm`} />
                        <StatCard label="Potrošeno ove godine" value={money(d.year.cost)} hint="nove gume i popravke" />
                    </div>
                    {vehicle ? (
                        <div className="fl-row wide-right">
                            <Card title={vehicle.name} subtitle={[vehicle.plate, own[0]?.size].filter(Boolean).join(', ')} actions={<Select className="ui-input" style={{ width: 190 }} aria-label="Izaberi vozilo" value={String(vehicle.id)} onChange={(e) => setPicked(e.target.value)}>{vehicles.data.map((v) => <option key={v.id} value={v.id}>{v.name} {v.plate}</option>)}</Select>}>
                                <TyreAxles key={vehicle.id} vehicle={vehicle} tyres={own} warn={d.warn_mm} onChanged={q.reload} />
                                <p className="muted" style={{ textAlign: 'center', fontSize: 13, marginBottom: 0 }}>Klikni gumu da upišeš mjerenje, ili prazno mjesto da staviš gumu.</p>
                            </Card>
                            <div className="fl-col">
                                <TyreTable tyres={own} odometer={vehicle.odometer} warn={d.warn_mm} onChanged={q.reload} />
                                {stock.length > 0 && <TyreTable title="Gume u magacinu" tyres={stock} odometer={null} warn={d.warn_mm} onChanged={q.reload} />}
                                <Card title="Šta se dešavalo" flush>
                                    <div className="fl-list">
                                        {ordered.map((p) => <Item key={`p${p.id}`} icon={ShoppingCart} tone="warning" title={`${p.name}, ${fmtNum(p.qty)} kom`} text={p.vname ? `Za ${p.vname}` : 'Za magacin'} right={purchaseBadge(p)} href="/fleet/nabavka" />)}
                                        {d.events.slice(0, 10).map((e) => <Item key={e.id} icon={e.kind === 'popravka' ? Wrench : CircleDot} title={`${EVENT[e.kind]}: ${e.brand}`} text={[e.vname && `${e.vname} ${e.plate}`, e.position && positionText(e.position).toLowerCase(), fmtDate(e.created_at), e.cost && money(e.cost), e.note].filter(Boolean).join(', ')} right={e.kind === 'mjerenje' && e.tread_mm !== null ? <Badge>{fmtNum(e.tread_mm, 1)} mm</Badge> : undefined} />)}
                                        {!ordered.length && !d.events.length && <Item title="Još nema ničega" text="Svako stavljanje, skidanje i popravka ostaje zapisano ovdje" />}
                                    </div>
                                </Card>
                            </div>
                        </div>
                    ) : vehicles.data && <Card><p className="muted" style={{ margin: 0 }}>Prvo dodaj vozilo, pa onda gume na njega.</p></Card>}
                </>}
            </State>
            {adding && (
                <FormModal title="Upiši gume u magacin" initial={{ count: '1', season: 'cijela_godina' }}
                    fields={[{ name: 'brand', label: 'Marka i model', required: true }, { name: 'size', label: 'Dimenzija', hint: 'Npr. 315/70 R22.5' }, { name: 'dot', label: 'DOT', hint: 'Npr. 1423' }, { name: 'season', label: 'Sezona', type: 'select', required: true, options: SEASONS }, { name: 'tread_mm', label: 'Šara (mm)', type: 'number' }, { name: 'count', label: 'Koliko komada', type: 'number', required: true }]}
                    onSave={async (v) => { await api.post('/flota/tyres', v); q.reload(); }} onClose={() => setAdding(false)} />
            )}
        </div>
    );
}
