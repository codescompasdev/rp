'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Check, Clock, Plus, Smartphone } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import Field from '@/components/UI/Field';
import PageHeader from '@/components/UI/PageHeader';
import Select from '@/components/UI/Select';
import { addDaysYmd, fmtDate, fmtNum, localYmd } from '@/lib/format';
import { PartnerDialog } from '@/components/Fleet/dialogs';
import { Crumbs, Dl, Item, PURPOSE, Table, Two, days, errText, money, parseNum, useFleet } from '@/components/Fleet/kit';

const WHY = [['kvar', 'Popravlja se vozilo'], ['servis', 'Planirani servis'], ['magacin', 'Da imamo na stanju'], ['gume', 'Nove ili polovne']];
const fold = (s) => String(s || '').toLowerCase().trim();
const similar = (a, b) => { const x = fold(a); const y = fold(b); return x.length > 2 && y.length > 2 && (x.includes(y) || y.includes(x) || x.split(' ').slice(0, 2).join(' ') === y.split(' ').slice(0, 2).join(' ')); };

export default function NewPurchasePage() {
    const router = useRouter();
    const vehicles = useFleet('/vehicles'); const parts = useFleet('/parts'); const orders = useFleet('/orders'); const partners = useFleet('/partners'); const history = useFleet('/purchases');
    const [f, setF] = useState({ name: '', qty: '1', unit: 'kom', catalog_no: '', purpose: 'kvar', vehicle_id: '', order_id: '', reason: '', partner_id: '', price_total: '', expected_on: '', warranty_months: '' });
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [adding, setAdding] = useState(false);
    const set = (patch) => setF((v) => ({ ...v, ...patch }));

    useEffect(() => {
        const p = new URLSearchParams(window.location.search);
        set({ vehicle_id: p.get('vehicle') || '', order_id: p.get('order') || '', partner_id: p.get('partner') || '', part: p.get('part') || '', ...(p.get('part') ? { purpose: 'magacin' } : {}), ...(PURPOSE[p.get('purpose')] ? { purpose: p.get('purpose') } : {}) });
    }, []);
    // dio i nalog iz adrese popune ostala polja kad se spiskovi učitaju
    useEffect(() => { const p = f.part && parts.data?.find((x) => String(x.id) === f.part); if (p) set({ name: p.name, unit: p.unit, catalog_no: p.catalog_no || '', qty: String(Math.max(1, Math.ceil(p.min_qty * 2 - p.available))), part: '' }); }, [f.part, parts.data]);
    const order = orders.data?.orders.find((o) => String(o.id) === String(f.order_id));
    useEffect(() => { if (order) set({ vehicle_id: String(order.vehicle_id), purpose: order.kind === 'kvar' ? 'kvar' : order.kind === 'gume' ? 'gume' : 'servis' }); }, [order?.id]); // eslint-disable-line react-hooks/exhaustive-deps

    const known = parts.data?.find((p) => fold(p.name) === fold(f.name));
    const forStock = f.purpose === 'magacin';
    const vehicle = vehicles.data?.find((v) => String(v.id) === String(f.vehicle_id));
    const open = (orders.data?.orders || []).filter((o) => !o.closed_at && (!f.vehicle_id || String(o.vehicle_id) === String(f.vehicle_id)));
    const suppliers = (partners.data || []).map((p) => {
        const last = (history.data || []).find((h) => h.partner_id === p.id && h.price_total && similar(h.name, f.name));
        return { ...p, unitPrice: last ? last.price_total / last.qty : null };
    }).sort((a, b) => (b.unitPrice !== null) - (a.unitPrice !== null) || (a.unitPrice || 0) - (b.unitPrice || 0) || b.purchases - a.purchases);
    const partner = suppliers.find((p) => String(p.id) === String(f.partner_id));
    const pick = (p) => {
        const qty = parseNum(f.qty) || 1;
        set({ partner_id: String(p.id), ...(p.unitPrice ? { price_total: fmtNum(p.unitPrice * qty, 2) } : {}), ...(p.days !== null ? { expected_on: addDaysYmd(localYmd(), Math.max(1, p.days)) } : {}) });
    };

    const save = async () => {
        const nums = { qty: parseNum(f.qty), price_total: parseNum(f.price_total), warranty_months: parseNum(f.warranty_months) };
        if (!f.name.trim()) return setError('Upiši koji dio treba.');
        if (!(nums.qty > 0)) return setError('Upiši količinu.');
        if (Object.values(nums).some(Number.isNaN)) return setError('Cijena i garancija moraju biti brojevi.');
        setBusy(true); setError('');
        try {
            await api.post('/flota/purchases', { ...nums, name: f.name, unit: f.unit, catalog_no: f.catalog_no || null, purpose: f.purpose, part_id: known?.id ?? null, vehicle_id: forStock ? null : f.vehicle_id || null, order_id: forStock ? null : f.order_id || null, reason: f.reason || null, partner_id: f.partner_id || null, expected_on: f.expected_on || null });
            router.push(!forStock && f.order_id ? `/fleet/servis/${f.order_id}` : '/fleet/nabavka');
        } catch (e) { setError(errText(e)); setBusy(false); }
        return undefined;
    };
    const input = (name, props = {}) => <input id={`n-${name}`} className="ui-input" value={f[name]} onChange={(e) => set({ [name]: e.target.value })} autoComplete="off" {...props} />;

    return (
        <div className="ui-page">
            <Crumbs items={[['Nabavka dijelova', '/fleet/nabavka'], ['Nova']]} />
            <PageHeader title="Nova nabavka dijela" subtitle="Popuni tri stvari: šta, za šta i od koga" actions={<>
                <Button variant="secondary" href="/fleet/nabavka">Odustani</Button>
                <Button icon={Check} onClick={save} disabled={busy}>{f.partner_id ? 'Upiši kao naručeno' : 'Upiši kao traženo'}</Button>
            </>} />
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}
            <div className="fl-row">
                <div className="fl-col">
                    <Card title="1. Šta treba">
                        <div className="ui-form-grid">
                            <Field label="Dio" required htmlFor="n-name" hint={known ? `Na stanju ${fmtNum(known.stock, 2)} ${known.unit}` : f.name ? 'Nema ga u našem magacinu' : 'Npr. Motor brisača'}>{input('name', { list: 'dijelovi', onBlur: () => known && set({ unit: known.unit, catalog_no: f.catalog_no || known.catalog_no || '' }) })}<datalist id="dijelovi">{(parts.data || []).map((p) => <option key={p.id} value={p.name} />)}</datalist></Field>
                            <Field label="Količina" required htmlFor="n-qty"><div className="ui-input-group">{input('qty', { inputMode: 'decimal' })}<Select className="ui-input" style={{ maxWidth: 110 }} aria-label="Jedinica" value={f.unit} onChange={(e) => set({ unit: e.target.value })}>{['kom', 'l', 'set', 'm', 'kg'].map((u) => <option key={u} value={u}>{u}</option>)}</Select></div></Field>
                            <Field label="Kataloški broj" hint="Ako ga znaš, dobavljač brže nađe" htmlFor="n-catalog_no">{input('catalog_no')}</Field>
                        </div>
                    </Card>
                    <Card title="2. Za šta i zašto">
                        <div className="fl-options">{WHY.map(([k, text]) => <button key={k} type="button" aria-pressed={f.purpose === k} onClick={() => set({ purpose: k })}><b>{k === 'magacin' ? 'Za magacin' : PURPOSE[k]}</b><small>{text}</small></button>)}</div>
                        {!forStock && (
                            <div className="ui-form-grid">
                                <Field label="Vozilo" required={f.purpose !== 'gume'}><Select className="ui-input" aria-label="Vozilo" value={f.vehicle_id} onChange={(e) => set({ vehicle_id: e.target.value, order_id: '' })}><option value="">Izaberi vozilo…</option>{(vehicles.data || []).map((v) => <option key={v.id} value={v.id}>{v.name} {v.plate}</option>)}</Select></Field>
                                <Field label="Nalog" hint={open.length ? 'Kad dio stigne, nalog sam ide dalje' : 'Ovo vozilo nema otvoren nalog'}><Select className="ui-input" aria-label="Nalog" value={f.order_id} onChange={(e) => set({ order_id: e.target.value })}><option value="">Bez naloga</option>{open.map((o) => <option key={o.id} value={o.id}>{o.code}, {o.title}</option>)}</Select></Field>
                            </div>
                        )}
                        <Field label="Zašto" hint={order ? `Prazno upisuje: ${order.title}` : 'Npr. ne radi brisač'} htmlFor="n-reason" style={{ marginTop: 14 }}>{input('reason')}</Field>
                    </Card>
                    <Card title="3. Od koga" subtitle="Cijene su iz prošlih nabavki za ovaj ili sličan dio" flush actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setAdding(true)}>Dodaj dobavljača</Button>}>
                        <Table empty="Dodaj prvog dobavljača. Možeš i upisati samo da dio treba, pa dobavljača izabrati kasnije." cols={['Dobavljač', ['Zadnja cijena', 'r'], 'Stiže za', 'Ocjena', '']}
                            rows={suppliers.map((p) => { const on = String(p.id) === String(f.partner_id); return { key: p.id, cells: [<Two key="n" a={p.name} b={p.purchases ? `nabavki: ${p.purchases}` : p.city} />, p.unitPrice === null ? '—' : `${fmtNum(p.unitPrice, 2)} KM`, p.days === null ? '—' : p.days < 1 ? 'isti dan' : `oko ${days(p.days)}`,
                                !p.purchases || (!p.late && p.days === null) ? <span className="muted">nov</span> : p.late ? <Badge tone="warning">kasnio {p.late} put{p.late > 1 ? 'a' : ''}</Badge> : <Badge tone="success">stiže na vrijeme</Badge>, <Button key="b" size="sm" variant={on ? 'primary' : 'secondary'} icon={on ? Check : undefined} aria-pressed={on} onClick={() => (on ? set({ partner_id: '' }) : pick(p))}>{on ? 'Izabran' : 'Izaberi'}</Button>] }; })} />
                        {partner && <div className="ui-form-grid" style={{ padding: 20, borderTop: '1px solid var(--border-soft)' }}>
                            <Field label="Cijena ukupno (KM)" htmlFor="n-price_total">{input('price_total', { inputMode: 'decimal' })}</Field>
                            <Field label="Kada stiže" hint="Ako zakasni, dobijaš obavještenje" htmlFor="n-expected_on">{input('expected_on', { type: 'date' })}</Field>
                            <Field label="Garancija (mjeseci)" htmlFor="n-warranty_months">{input('warranty_months', { inputMode: 'numeric' })}</Field>
                        </div>}
                    </Card>
                </div>
                <div className="fl-col">
                    <Card title="Pregled"><Dl rows={[['Dio', f.name && `${f.name}, ${f.qty} ${f.unit}`], ['Za', forStock ? 'Magacin' : vehicle ? `${vehicle.name} ${vehicle.plate}` : null], ['Dobavljač', partner?.name], ['Cijena', f.price_total && money(parseNum(f.price_total))], ['Stiže', f.expected_on && fmtDate(f.expected_on)]]} />
                        {partner?.phone && <p style={{ margin: '16px 0 0', fontSize: 13.5, color: 'var(--text-3)' }}>Sistem samo vodi evidenciju. Pozovi dobavljača: <a className="dp-link" href={`tel:${partner.phone.replace(/[^\d+]/g, '')}`}>{partner.phone}</a></p>}</Card>
                    <Card title="Šta se dalje dešava" flush><div className="fl-list"><Item icon={Smartphone} title="Vozač vidi da se kvar rješava" /><Item icon={Bell} title="Kad primiš zadnji dio" text="Stiže obavještenje da nalog može dalje" /><Item icon={Clock} title="Ako kasni" text="Podsjetnik dan poslije roka" /></div></Card>
                </div>
            </div>
            {adding && <PartnerDialog kind={f.purpose === 'gume' ? 'gume' : 'dijelovi'} onClose={() => setAdding(false)} onDone={(res) => { partners.reload(); set({ partner_id: String(res.data.data.id) }); }} />}
        </div>
    );
}
