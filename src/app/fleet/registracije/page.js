'use client';

import { useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import Segmented from '@/components/UI/Segmented';
import { fmtDate, localYmd } from '@/lib/format';
import { DocumentDialog } from '@/components/Fleet/dialogs';
import { DaysLeft, State, Table, Two, exportExcel, useFleet } from '@/components/Fleet/kit';

const MONTHS = ['Januar', 'Februar', 'Mart', 'April', 'Maj', 'Juni', 'Juli', 'August', 'Septembar', 'Oktobar', 'Novembar', 'Decembar'];
const owner = (d) => d.full_name || d.vname;

export default function DocumentsPage() {
    const q = useFleet('/documents');
    const [filter, setFilter] = useState('all');
    const [dialog, setDialog] = useState(null);
    const all = q.data || [];
    const rows = all.filter((d) => filter === 'all' || (filter === 'v' ? d.vehicle_id : d.driver_id));
    const start = new Date(); start.setDate(1);
    const months = Array.from({ length: 6 }, (_, i) => new Date(start.getFullYear(), start.getMonth() + i, 1));
    const today = localYmd();
    const expired = all.filter((d) => d.days_left < 0 && !d.valid_until.startsWith(today.slice(0, 7)));

    return (
        <div className="ui-page">
            <PageHeader title="Registracije i dokumenti" subtitle="Sistem podsjeća 30, 14, 7 i 1 dan prije isteka" actions={<>
                <Button variant="secondary" icon={Download} disabled={!all.length} onClick={() => exportExcel(`rokovi_${today}`, [['Rokovi', all.map((d) => ({ Dokument: d.kind, Broj: d.number, Za: owner(d), Tablice: d.plate, 'Važi do': fmtDate(d.valid_until), 'Ostalo dana': d.days_left }))]])}>Izvezi</Button>
                <Button icon={Plus} onClick={() => setDialog('new')}>Dodaj dokument</Button>
            </>} />
            <State q={q}>
                <Card title="Šta ističe u narednih 6 mjeseci">
                    <div className="fl-months">
                        {months.map((m, i) => {
                            const list = [...(i === 0 ? expired : []), ...all.filter((d) => d.valid_until.startsWith(localYmd(m).slice(0, 7)))];
                            return (
                                <div key={i} className="fl-month" data-hot={list.some((d) => d.days_left <= 7) || undefined}>
                                    <b>{MONTHS[m.getMonth()]}</b>
                                    {list.length ? list.map((d) => <Badge key={d.id} tone={d.days_left <= 7 ? 'danger' : d.days_left <= 30 ? 'warning' : 'neutral'} title={`${d.kind}, ${fmtDate(d.valid_until)}`}>{d.valid_until.slice(8)}. {owner(d)}</Badge>) : 'nema rokova'}
                                </div>
                            );
                        })}
                    </div>
                </Card>
                <Card title="Svi rokovi" flush actions={<Segmented ariaLabel="Filter" value={filter} onChange={setFilter} options={[{ value: 'v', label: 'Vozila' }, { value: 'd', label: 'Vozači' }, { value: 'all', label: 'Sve' }]} />}>
                    <Table empty="Dodaj registracije, osiguranja i ljekarska, pa sistem sam javlja prije isteka." cols={['Dokument', 'Za', 'Važi do', 'Ostalo', '']}
                        rows={rows.map((d) => ({ key: d.id, cells: [<Two key="k" a={d.kind} b={d.number} />, <Two key="z" a={owner(d)} b={d.plate || 'vozač'} href={d.vehicle_id ? `/fleet/vozila/${d.vehicle_id}?tab=dokumenti` : undefined} />, fmtDate(d.valid_until), <DaysLeft key="l" value={d.days_left} warn={d.warn_days} />, <Button key="p" size="sm" variant={d.days_left <= 7 ? 'primary' : 'secondary'} onClick={() => setDialog(d)}>Produži</Button>] }))} />
                </Card>
            </State>
            {dialog && <DocumentDialog doc={dialog === 'new' ? undefined : dialog} onClose={() => setDialog(null)} onDone={q.reload} />}
        </div>
    );
}
