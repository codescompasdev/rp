'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ClipboardCheck, PackagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import SearchInput from '@/components/UI/SearchInput';
import Segmented from '@/components/UI/Segmented';
import StatCard from '@/components/UI/StatCard';
import { fmtNum } from '@/lib/format';
import { PartDialog } from '@/components/Fleet/dialogs';
import { FormModal, PART_GROUP, State, Table, Two, errText, money, useFleet } from '@/components/Fleet/kit';

export default function PartsPage() {
    const q = useFleet('/parts');
    const [group, setGroup] = useState('');
    const [only, setOnly] = useState('all');
    const [search, setSearch] = useState('');
    const [dialog, setDialog] = useState(null);
    const [error, setError] = useState('');
    const all = q.data || [];
    const low = (p) => p.min_qty > 0 && p.available < p.min_qty;
    const qty = (n, p) => `${fmtNum(n, 2)} ${p.unit}`;
    const rows = all.filter((p) => (!group || p.category === group) && (only === 'all' || low(p)) && [p.name, p.spec, p.catalog_no, p.fits].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
    const remove = async (p) => {
        if (!window.confirm(`Skloniti ${p.name} iz spiska?`)) return;
        setError('');
        try { await api.delete(`/flota/parts/${p.id}`); q.reload(); } catch (e) { setError(errText(e)); }
    };
    return (
        <div className="ui-page">
            <PageHeader title="Dijelovi" subtitle="Šta imamo na stanju i za koja vozila" actions={<>
                <Button variant="secondary" icon={PackagePlus} href="/fleet/nabavka">Primi dijelove</Button>
                <Button icon={Plus} onClick={() => setDialog({})}>Novi dio</Button>
            </>} />
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}
            <State q={q}>
                <div className="ui-kpi-grid kpi-4">
                    <StatCard label="Vrsta dijelova" value={fmtNum(all.length)} />
                    <StatCard label="Vrijednost zaliha" value={money(all.reduce((a, p) => a + p.stock * (p.last_price || 0), 0))} hint="po zadnjoj cijeni" />
                    <StatCard label="Ispod minimuma" value={fmtNum(all.filter(low).length)} hint={all.some(low) ? 'treba naručiti' : 'svega ima dovoljno'} />
                    <StatCard label="Rezervisano" value={fmtNum(all.filter((p) => p.reserved > 0).length)} hint="za otvorene naloge" />
                </div>
                <div className="fl-row side-left">
                    <div className="ui-card fl-filter" role="group" aria-label="Grupa dijelova">
                        {[['', 'Svi dijelovi'], ...Object.entries(PART_GROUP)].map(([k, label]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)}><span>{label}</span><span>{k ? all.filter((p) => p.category === k).length : all.length}</span></button>)}
                    </div>
                    <Card title={group ? PART_GROUP[group] : 'Svi dijelovi'} flush actions={<Segmented ariaLabel="Filter" value={only} onChange={setOnly} options={[{ value: 'all', label: 'Sve' }, { value: 'low', label: 'Ispod minimuma' }]} />}>
                        <div style={{ padding: '14px 20px' }}><SearchInput value={search} onChange={setSearch} placeholder="Traži naziv, kataloški broj ili vozilo" /></div>
                        <Table empty={all.length ? 'Ništa ne odgovara.' : 'Dodaj prvi dio, npr. motorno ulje ili filter.'} cols={['Dio', 'Za vozila', ['Na stanju', 'r'], ['Minimum', 'r'], ['Zadnja cijena', 'r'], '']}
                            rows={rows.map((p) => ({ key: p.id, cells: [<Two key="d" a={p.name} b={[p.spec, p.catalog_no].filter(Boolean).join(', ')} />, p.fits || '—',
                                <Two key="s" a={<span className={low(p) ? 'fl-low' : undefined}>{qty(p.stock, p)}</span>} b={p.reserved > 0 ? `${qty(p.reserved, p)} rezervisano` : null} />, p.min_qty ? qty(p.min_qty, p) : '—', p.last_price === null ? '—' : `${fmtNum(p.last_price, 2)} KM`,
                                <div key="a" className="fl-actions" style={{ justifyContent: 'flex-end', alignItems: 'center' }}>{low(p) && <Link className="dp-link" href={`/fleet/nabavka/nova?part=${p.id}`}>Naruči</Link>}
                                    <Button size="sm" variant="ghost" icon={ClipboardCheck} aria-label={`Popis: ${p.name}`} title="Popis" onClick={() => setDialog({ count: p })} />
                                    <Button size="sm" variant="ghost" icon={Pencil} aria-label={`Uredi ${p.name}`} title="Uredi" onClick={() => setDialog({ part: p })} />
                                    <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Skloni ${p.name}`} title="Skloni" onClick={() => remove(p)} /></div>] }))} />
                    </Card>
                </div>
            </State>
            {dialog?.count ? (
                <FormModal title={`Popis: ${dialog.count.name}`} subtitle={`U sistemu piše ${qty(dialog.count.stock, dialog.count)}`} fields={[{ name: 'stock', label: 'Koliko stvarno ima', type: 'number', required: true }, { name: 'note', label: 'Napomena' }]}
                    onSave={async (v) => { await api.post(`/flota/parts/${dialog.count.id}/count`, v); q.reload(); }} onClose={() => setDialog(null)} />
            ) : dialog && <PartDialog part={dialog.part} onClose={() => setDialog(null)} onDone={q.reload} />}
        </div>
    );
}
