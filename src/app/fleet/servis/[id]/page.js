'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { AlertTriangle, Check, Package, Pencil, Printer, ShoppingCart, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import { fmtDate, fmtNum, fmtTime } from '@/lib/format';
import { Crumbs, Dl, FormModal, Item, ORDER_KIND, ORDER_STATUS, Photo, State, Table, Two, errText, formOf, km, money, purchaseBadge, useFleet } from '@/components/Fleet/kit';

const STEPS = ['prijavljeno', 'ceka_dijelove', 'u_radu', 'gotovo'];

export default function OrderPage() {
    const { id } = useParams();
    const q = useFleet(`/orders/${id}`);
    const [dialog, setDialog] = useState(null);
    const parts = useFleet(dialog === 'stock' ? '/parts' : null);
    const partners = useFleet(dialog === 'edit' ? '/partners' : null);
    const [error, setError] = useState('');
    const o = q.data;
    if (!o) return <div className="ui-page"><Crumbs items={[['Servisi i kvarovi', '/fleet/servis']]} /><State q={q} height={480} /></div>;

    const act = async (fn) => { setError(''); try { await fn(); } catch (e) { setError(errText(e)); } q.reload(); };
    const closed = Boolean(o.closed_at);
    const waiting = o.parts.filter((p) => ['trazeno', 'naruceno'].includes(p.purchase_status)).length;
    const price = (p) => p.price_total ?? (p.purchase_id ? p.purchase_price : p.last_price === null ? null : p.last_price * p.qty);
    const partsCost = o.parts_cost ?? o.parts.reduce((a, p) => a + (price(p) || 0), 0);
    const step = STEPS.indexOf(o.status);
    const when = (d) => `${fmtDate(d)} u ${fmtTime(d)}`;
    const log = [
        o.reported_at && [o.reported_at, AlertTriangle, o.severity === 'ne_voziti' ? 'danger' : 'warning', `${o.reported_by || o.created_by} prijavio kvar`, o.defect + (o.severity === 'ne_voziti' ? '. Označeno: ne voziti' : '')],
        !o.reported_at && [o.created_at, Pencil, 'neutral', `${o.created_by} otvorio nalog`, o.title],
        ...o.parts.filter((p) => p.ordered_at).map((p) => [p.ordered_at, ShoppingCart, 'info', `Naručeno: ${p.name}`, p.partner]),
        ...o.parts.filter((p) => p.arrived_at).map((p) => [p.arrived_at, Package, 'success', `Stiglo: ${p.name}`, null]),
        o.closed_at && [o.closed_at, Check, 'success', o.status === 'gotovo' ? 'Završeno, vozilo može u vožnju' : 'Nalog otkazan', o.done_km && km(o.done_km)],
    ].filter(Boolean).sort((a, b) => new Date(a[0]) - new Date(b[0]));

    return (
        <div className="ui-page dp">
            <Crumbs items={[['Servisi i kvarovi', '/fleet/servis'], [`Nalog ${o.code}`]]} />
            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <div className="dp-kicker">Nalog {o.code}</div>
                    <h1 className="ui-page-title">{o.title}</h1>
                    <div className="ui-page-subtitle">{o.name} {o.plate}, otvoreno {fmtDate(o.created_at)}</div>
                </div>
                <div className="ui-page-actions no-print">
                    <Button variant="secondary" icon={Printer} onClick={() => window.print()}>Štampaj nalog</Button>
                    {!closed && <Button icon={Check} onClick={() => setDialog('close')} disabled={waiting > 0} title={waiting ? 'Nisu stigli svi dijelovi' : undefined}>Završi i vrati u vožnju</Button>}
                </div>
            </div>
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}

            {o.status !== 'otkazan' && (
                <div className="fl-steps no-print">
                    {STEPS.map((s, i) => {
                        const state = i < step || o.status === 'gotovo' ? 'done' : i === step ? 'now' : 'next';
                        const body = <>{state === 'done' && <Check size={16} aria-hidden="true" />}{ORDER_STATUS[s][0]}</>;
                        return closed || s === 'gotovo' ? <div key={s} data-state={state}>{body}</div>
                            : <button key={s} type="button" data-state={state} aria-current={i === step ? 'step' : undefined} onClick={() => i !== step && act(() => api.patch(`/flota/orders/${o.id}`, { status: s }))}>{body}</button>;
                    })}
                </div>
            )}

            <div className="fl-row">
                <div className="fl-col">
                    <Card title="Potrebni dijelovi" subtitle={closed ? undefined : 'Kad stigne zadnji, dobijaš obavještenje'} flush>
                        <Table empty={closed ? 'Bez dijelova.' : 'Uzmi dio iz magacina ili ga naruči.'} cols={['Dio', ['Količina', 'r'], 'Odakle', 'Status', ['Cijena', 'r'], '']}
                            rows={o.parts.map((p) => ({ key: p.id, cells: [p.name, `${fmtNum(p.qty, 2)} ${p.unit}`, p.purchase_id ? <Two key="o" a={p.partner || 'Dobavljač nije izabran'} b={`nabavka ${p.purchase_code}`} href="/fleet/nabavka" /> : 'Iz našeg magacina',
                                p.installed_at ? <Badge key="s" tone="success">Ugrađeno</Badge> : p.purchase_id ? purchaseBadge({ status: p.purchase_status, expected_on: p.expected_on, arrived_at: p.arrived_at }) : <Badge key="s" tone="success">Rezervisano</Badge>, money(price(p)),
                                !closed && !p.purchase_id && <Button key="x" size="sm" variant="ghost" icon={Trash2} aria-label={`Vrati ${p.name} u magacin`} onClick={() => act(() => api.delete(`/flota/orders/${o.id}/parts/${p.id}`))} />] }))} />
                        {!closed && <div className="fl-actions pad no-print">
                            <Button variant="secondary" icon={Package} onClick={() => setDialog('stock')}>Uzmi iz magacina</Button>
                            <Button variant="secondary" icon={ShoppingCart} href={`/fleet/nabavka/nova?order=${o.id}`}>Naruči dio</Button>
                        </div>}
                    </Card>
                    <Card title="Tok događaja" flush><div className="fl-list">{log.map(([at, icon, tone, title, text]) => <Item key={`${at}${title}`} icon={icon} tone={tone} title={title} text={[text, when(at)].filter(Boolean).join(', ')} />)}</div></Card>
                </div>
                <div className="fl-col">
                    <Card title="Nalog" actions={!closed && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setDialog('edit')}>Uredi</Button>}>
                        <Dl rows={[['Vrsta', ORDER_KIND[o.kind]], ['Ko radi', o.partner || 'Naš majstor'], o.reported_by && ['Prijavio', o.reported_by], ['Kilometraža', km(o.done_km ?? o.odometer)], ['Planirano', o.planned_on && fmtDate(o.planned_on)], o.plans.length && ['Vraća rok za', o.plans.map((p) => p.name).join(', ')], ['Napomena', o.note]]} />
                    </Card>
                    {o.photo_key && <Card title="Slika vozača"><Photo name={o.photo_key} alt="Slika kvara" /></Card>}
                    <Card title="Trošak">
                        <Dl rows={[['Dijelovi', money(partsCost)], ['Rad', money(o.labor_cost || 0)]]} />
                        <div className="fl-total"><span>Ukupno</span><span>{money(partsCost + (o.labor_cost || 0))}</span></div>
                    </Card>
                    {!closed && <Button variant="ghost" className="no-print" onClick={() => window.confirm('Otkazati nalog? Prijavljeni kvar se smatra riješenim, a stigli dijelovi idu u magacin.') && act(() => api.post(`/flota/orders/${o.id}/cancel`))}>Otkaži nalog</Button>}
                </div>
            </div>

            {dialog === 'stock' && parts.data && (
                <FormModal title="Uzmi iz magacina" subtitle="Dio se rezerviše odmah, a skida sa stanja kad se nalog završi." submit="Rezerviši" initial={{ qty: '1' }}
                    fields={[{ name: 'part_id', label: 'Dio', type: 'select', required: true, options: parts.data.filter((p) => p.available > 0).map((p) => [p.id, `${p.name}${p.spec ? ` ${p.spec}` : ''} (${fmtNum(p.available, 2)} ${p.unit})`]) }, { name: 'qty', label: 'Količina', type: 'number', required: true }]}
                    onSave={async (v) => { await api.post(`/flota/orders/${o.id}/parts`, v); q.reload(); }} onClose={() => setDialog(null)} />
            )}
            {dialog === 'close' && (
                <FormModal title="Završi nalog" subtitle="Upisuje se servis, vraćaju se rokovi i kamion može u vožnju." submit="Završi" initial={{ odometer_km: o.odometer === null ? '' : String(o.odometer).replace('.', ','), labor_cost: '' }}
                    fields={[{ name: 'odometer_km', label: 'Kilometraža', type: 'number' }, { name: 'labor_cost', label: 'Cijena rada (KM)', type: 'number', hint: 'Prazno ako je radio naš majstor' }, { name: 'description', label: 'Šta je urađeno', type: 'textarea', wide: true, hint: `Prazno upisuje: ${o.title}` }]}
                    onSave={async (v) => { await api.post(`/flota/orders/${o.id}/close`, v); q.reload(); }} onClose={() => setDialog(null)} />
            )}
            {dialog === 'edit' && partners.data && (
                <FormModal title="Uredi nalog" initial={formOf(o, ['title', 'kind', 'partner_id', 'planned_on', 'note'])}
                    fields={[{ name: 'title', label: 'Šta se radi', required: true, wide: true }, { name: 'kind', label: 'Vrsta', type: 'select', required: true, options: Object.entries(ORDER_KIND) }, { name: 'partner_id', label: 'Ko radi', type: 'select', empty: 'Naš majstor', options: partners.data.map((p) => [p.id, p.name]) }, { name: 'planned_on', label: 'Planirano za', type: 'date' }, { name: 'note', label: 'Napomena', type: 'textarea', wide: true }]}
                    onSave={async (v) => { await api.patch(`/flota/orders/${o.id}`, v); q.reload(); }} onClose={() => setDialog(null)} />
            )}
        </div>
    );
}
