'use client';

import { useState } from 'react';
import { Check, Plus, Truck } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import Segmented from '@/components/UI/Segmented';
import StatCard from '@/components/UI/StatCard';
import { addDaysYmd, fmtDate, fmtNum, localYmd } from '@/lib/format';
import { Dl, FormModal, PURPOSE, State, Table, Two, errText, forInput, money, plural, purchaseBadge, useFleet } from '@/components/Fleet/kit';

const FILTER = { open: ['trazeno', 'naruceno'], arrived: ['stiglo'], done: ['ugradjeno'] };

export default function PurchasesPage() {
    const q = useFleet('/purchases');
    const partners = useFleet('/partners');
    const [filter, setFilter] = useState('open');
    const [picked, setPicked] = useState(null);
    const [dialog, setDialog] = useState(null);
    const [error, setError] = useState('');
    const all = q.data || [];
    const rows = all.filter((p) => filter === 'all' || FILTER[filter].includes(p.status));
    const p = rows.find((x) => x.id === picked) || rows[0];
    const count = (s) => all.filter((x) => x.status === s).length;
    const late = all.filter((x) => x.status === 'naruceno' && x.late_days > 0).length;
    const today = localYmd();
    const arrivedOn = (x) => (x.arrived_at ? localYmd(new Date(x.arrived_at)) : '');
    const week = all.filter((x) => arrivedOn(x) >= addDaysYmd(today, -6)).length;
    const month = all.filter((x) => arrivedOn(x).startsWith(today.slice(0, 7))).reduce((a, x) => a + (x.price_total || 0), 0);
    const cancel = async () => {
        if (!window.confirm(`Otkazati nabavku ${p.code}? Dobavljaču se javi sam.`)) return;
        setError('');
        try { await api.post(`/flota/purchases/${p.id}/cancel`); q.reload(); } catch (e) { setError(errText(e)); }
    };

    return (
        <div className="ui-page">
            <PageHeader title="Nabavka dijelova" subtitle="Šta je traženo, naručeno i kad stiže" actions={<Button icon={Plus} href="/fleet/nabavka/nova">Nova nabavka</Button>} />
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}
            <State q={q}>
                <div className="ui-kpi-grid kpi-4">
                    <StatCard label="Traženo" value={count('trazeno')} hint="čeka da se naruči" />
                    <StatCard label="Naručeno" value={count('naruceno')} hint={late ? `${plural(late, 'kasni', 'kasne', 'kasni')}` : 'ništa ne kasni'} />
                    <StatCard label="Stiglo u 7 dana" value={week} hint={`${count('stiglo')} ukupno još nije ugrađeno`} />
                    <StatCard label="Potrošeno ovaj mjesec" value={money(month)} hint="na dijelove i gume" />
                </div>
                <div className="fl-row">
                    <Card title="Nabavke" subtitle="Klik na red pokazuje detalje" flush actions={<Segmented ariaLabel="Filter" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'Otvorene' }, { value: 'arrived', label: 'Stiglo' }, { value: 'done', label: 'Ugrađeno' }, { value: 'all', label: 'Sve' }]} />}>
                        <Table selected={p?.id} empty={all.length ? 'Nema nabavki u ovoj grupi.' : 'Još ništa nije naručeno.'} cols={['Dio', 'Za vozilo i zašto', 'Dobavljač', 'Status', ['Iznos', 'r']]}
                            rows={rows.map((x) => ({ key: x.id, onClick: () => setPicked(x.id), cells: [<Two key="d" a={<button type="button" className="fl-linkbtn" style={{ textAlign: 'left' }}>{x.name}, {fmtNum(x.qty, 2)} {x.unit}</button>} b={x.code} />, <Two key="v" a={x.vname || 'Magacin'} b={x.reason || PURPOSE[x.purpose]} />, x.partner || <span className="muted">nije izabran</span>, purchaseBadge(x), money(x.price_total)] }))} />
                    </Card>
                    {p && (
                        <Card>
                            <div className="fl-black"><small>Nabavka {p.code}</small><b>{p.name}, {fmtNum(p.qty, 2)} {p.unit}</b><small>{p.vname ? `Za ${p.vname} ${p.plate}` : 'Za magacin'}</small></div>
                            <Dl rows={[['Zašto', p.reason || PURPOSE[p.purpose]], p.order_code && ['Nalog', p.order_code], ['Kataloški broj', p.catalog_no], ['Dobavljač', p.partner || 'nije izabran'], p.partner_phone && ['Telefon', <a key="t" className="dp-link" href={`tel:${p.partner_phone.replace(/[^\d+]/g, '')}`}>{p.partner_phone}</a>], ['Upisao', `${p.created_by}, ${fmtDate(p.created_at)}`],
                                p.arrived_at ? ['Stiglo', fmtDate(p.arrived_at)] : ['Stiže', p.expected_on && fmtDate(p.expected_on)], ['Cijena', money(p.price_total)], ['Garancija', p.warranty_months && `${p.warranty_months} mjeseci`]]} />
                            <div className="stack" style={{ gap: 8, marginTop: 18 }}>
                                {p.status === 'trazeno' && <Button block icon={Truck} onClick={() => setDialog('order')}>Izaberi dobavljača i naruči</Button>}
                                {p.status === 'naruceno' && <Button block icon={Check} onClick={() => setDialog('arrive')}>Stiglo je, primi</Button>}
                                {p.order_id && <Button block variant="secondary" href={`/fleet/servis/${p.order_id}`}>Otvori nalog</Button>}
                                {p.status === 'naruceno' && <Button block variant="secondary" onClick={() => setDialog('order')}>Promijeni rok ili cijenu</Button>}
                                {FILTER.open.includes(p.status) && <Button block variant="ghost" onClick={cancel}>Otkaži nabavku</Button>}
                            </div>
                        </Card>
                    )}
                </div>
            </State>
            {dialog === 'arrive' && <FormModal title="Primi dio" subtitle={p.order_id ? 'Ide direktno na nalog.' : p.purpose === 'gume' ? 'Gume idu u magacin guma.' : 'Dodaje se na stanje.'} submit="Primi" initial={{ price_total: forInput(p.price_total) }} fields={[{ name: 'price_total', label: 'Koliko je ukupno koštalo (KM)', type: 'number', required: true }]}
                onSave={async (v) => { await api.post(`/flota/purchases/${p.id}/arrive`, v); q.reload(); }} onClose={() => setDialog(null)} />}
            {dialog === 'order' && <FormModal title={`Nabavka ${p.code}`} subtitle={p.name} initial={{ partner_id: forInput(p.partner_id), price_total: forInput(p.price_total), expected_on: p.expected_on || '', warranty_months: forInput(p.warranty_months) }}
                fields={[{ name: 'partner_id', label: 'Dobavljač', type: 'select', required: true, options: (partners.data || []).map((x) => [x.id, x.name]) }, { name: 'expected_on', label: 'Kada stiže', type: 'date' }, { name: 'price_total', label: 'Cijena ukupno (KM)', type: 'number' }, { name: 'warranty_months', label: 'Garancija (mjeseci)', type: 'number' }]}
                onSave={async (v) => { await api.patch(`/flota/purchases/${p.id}`, v); q.reload(); }} onClose={() => setDialog(null)} />}
        </div>
    );
}
