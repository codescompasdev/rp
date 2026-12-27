'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import Segmented from '@/components/UI/Segmented';
import { fmtDate } from '@/lib/format';
import { VehicleDialog } from '@/components/Fleet/dialogs';
import { CATEGORY, DaysLeft, State, Table, Two, km, onService, plural, serviceLeft, useFleet, vehicleStatus } from '@/components/Fleet/kit';

export default function VehiclesPage() {
    const q = useFleet('/vehicles');
    const router = useRouter();
    const [filter, setFilter] = useState('all');
    const [adding, setAdding] = useState(false);
    const all = q.data || [];
    const is = { all: () => true, road: (v) => v.shift_id, service: onService, free: (v) => !v.shift_id && !onService(v) };
    const n = (k) => all.filter(is[k]).length;

    return (
        <div className="ui-page">
            <PageHeader title="Vozila" subtitle={q.data ? `${plural(all.length, 'vozilo', 'vozila', 'vozila')}, ${n('road')} na putu, ${n('service')} na servisu, ${n('free')} slobodno` : 'Učitavam…'}
                actions={<Button icon={Plus} onClick={() => setAdding(true)}>Dodaj vozilo</Button>} />
            <State q={q}>
                <Card title="Sva vozila" flush actions={<Segmented ariaLabel="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Sva' }, { value: 'road', label: 'Na putu' }, { value: 'free', label: 'Slobodna' }, { value: 'service', label: 'Na servisu' }]} />}>
                    <Table empty={all.length ? 'Nema vozila u ovoj grupi.' : 'Dodaj prvo vozilo dugmetom gore desno.'} cols={['Vozilo', 'Ko vozi', ['Kilometraža', 'r'], 'Sljedeći servis', 'Registracija', 'Status']}
                        rows={all.filter(is[filter]).map((v) => {
                            const [text, tone] = vehicleStatus(v);
                            const s = v.next_service;
                            return { key: v.id, cells: [
                                <Two key="n" a={v.name} b={`${v.plate}, ${CATEGORY[v.category]}`} href={`/fleet/vozila/${v.id}`} />,
                                v.driver_name || <span className="muted">niko</span>,
                                v.odometer === null ? '—' : km(v.odometer),
                                s ? (s.status === 'kasni' ? <Badge tone="danger">{serviceLeft(s)}</Badge> : <Two a={serviceLeft(s)} b={s.name} />) : <span className="muted">nema plana</span>,
                                v.registration ? (v.registration.days_left <= 30 ? <DaysLeft value={v.registration.days_left} /> : fmtDate(v.registration.valid_until)) : <span className="muted">nije upisana</span>,
                                <Badge key="s" tone={tone}>{text}</Badge>,
                            ] };
                        })} />
                </Card>
            </State>
            {adding && <VehicleDialog onClose={() => setAdding(false)} onDone={(res) => router.push(`/fleet/vozila/${res.data.data.id}`)} />}
        </div>
    );
}
