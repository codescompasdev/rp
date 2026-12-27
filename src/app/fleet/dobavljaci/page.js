'use client';

import { useState } from 'react';
import { Pencil, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import Segmented from '@/components/UI/Segmented';
import { fmtDate, fmtNum } from '@/lib/format';
import { PartnerDialog } from '@/components/Fleet/dialogs';
import { Dl, Item, PARTNER_KIND, State, Table, Two, days, errText, money, useFleet } from '@/components/Fleet/kit';

export default function PartnersPage() {
    const q = useFleet('/partners');
    const [filter, setFilter] = useState('all');
    const [picked, setPicked] = useState(null);
    const [dialog, setDialog] = useState(null);
    const [error, setError] = useState('');
    const rows = (q.data || []).filter((p) => filter === 'all' || p.kind === filter);
    const p = rows.find((x) => x.id === picked) || rows[0];
    const remove = async () => {
        if (!window.confirm(`Skloniti ${p.name}? Stare nabavke ostaju.`)) return;
        setError('');
        try { await api.delete(`/flota/partners/${p.id}`); q.reload(); } catch (e) { setError(errText(e)); }
    };
    return (
        <div className="ui-page">
            <PageHeader title="Dobavljači i radionice" subtitle="Od koga kupujemo dijelove i ko nam popravlja" actions={<Button icon={Plus} onClick={() => setDialog('new')}>Dodaj</Button>} />
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}
            <State q={q}>
                <div className="fl-row">
                    <Card title="Svi" flush actions={<Segmented ariaLabel="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Svi' }, { value: 'dijelovi', label: 'Dijelovi' }, { value: 'radionica', label: 'Radionice' }, { value: 'gume', label: 'Gume' }]} />}>
                        <Table selected={p?.id} empty="Još nema nikoga u ovoj grupi." cols={['Naziv', 'Šta radi', ['Nabavki', 'r'], ['Ove godine', 'r'], 'Rok']}
                            rows={rows.map((x) => ({ key: x.id, onClick: () => setPicked(x.id), cells: [<Two key="n" a={<button type="button" className="fl-linkbtn">{x.name}</button>} b={x.city} />, PARTNER_KIND[x.kind], fmtNum(x.purchases), money(x.total), !x.purchases || (!x.late && x.days === null) ? '—' : x.late ? <Badge tone="warning">kasnio {x.late} put{x.late > 1 ? 'a' : ''}</Badge> : <Badge tone="success">na vrijeme</Badge>] }))} />
                    </Card>
                    {p && (
                        <Card title={p.name} actions={<Button size="sm" variant="secondary" icon={Pencil} onClick={() => setDialog('edit')}>Uredi</Button>}>
                            <Dl rows={[['Kontakt', p.contact], ['Telefon', p.phone && <a key="t" className="dp-link" href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}>{p.phone}</a>], ['Mjesto', p.city], ['Plaćanje', p.payment_days && days(p.payment_days)], ['Prosječno stiže za', p.days !== null && days(p.days)], p.note && ['Napomena', p.note]]} />
                            {p.recent && <><div className="dp-kicker" style={{ margin: '18px 0 0' }}>Zadnje nabavke</div>{p.recent.map((x) => <Item key={x.id} title={x.name} text={`${x.code}, ${x.arrived_at ? fmtDate(x.arrived_at) : 'još nije stiglo'}`} right={<b>{money(x.price_total)}</b>} />)}</>}
                            <div className="stack" style={{ gap: 8, marginTop: 16 }}>
                                <Button block icon={ShoppingCart} href={`/fleet/nabavka/nova?partner=${p.id}${p.kind === 'gume' ? '&purpose=gume' : ''}`}>Naruči od njih</Button>
                                <Button block variant="ghost" icon={Trash2} onClick={remove}>Skloni</Button>
                            </div>
                        </Card>
                    )}
                </div>
            </State>
            {dialog && <PartnerDialog partner={dialog === 'edit' ? p : undefined} onClose={() => setDialog(null)} onDone={q.reload} />}
        </div>
    );
}
