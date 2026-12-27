'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CalendarClock, Plus } from 'lucide-react';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import { fmtDate } from '@/lib/format';
import { OrderDialog } from '@/components/Fleet/dialogs';
import { ORDER_STATUS, State, Table, Two, km, money, serviceLeft, useFleet } from '@/components/Fleet/kit';

function OrderCard({ o }) {
    const detail = o.status === 'gotovo' ? `${fmtDate(o.closed_at)}, ${money(o.total_cost || 0)}`
        : o.status === 'ceka_dijelove' ? (o.expected_on ? `Stiže ${fmtDate(o.expected_on)}` : 'Dio još nije naručen')
            : [o.partner || (o.status === 'u_radu' ? 'Naš majstor' : ''), o.planned_on && `planirano ${fmtDate(o.planned_on)}`, o.reported_by && `prijavio ${o.reported_by}`].filter(Boolean).join(', ') || fmtDate(o.created_at);
    return (
        <Link href={`/fleet/servis/${o.id}`} className="fl-order">
            <b>{o.title}</b>
            <span>{o.name} {o.plate}</span>
            <span>{detail}</span>
            {o.status !== 'gotovo' && o.severity === 'ne_voziti' && <span><Badge tone="danger">ne voziti</Badge></span>}
            {o.status === 'prijavljeno' && o.severity === 'nisko' && <span><Badge>može čekati</Badge></span>}
            {o.status === 'ceka_dijelove' && <span><Badge tone="warning">stiglo {o.parts - o.waiting} od {o.parts}</Badge></span>}
        </Link>
    );
}

export default function ServicePage() {
    const q = useFleet('/orders', 60000);
    const router = useRouter();
    const [dialog, setDialog] = useState(null);
    const orders = q.data?.orders || [];
    return (
        <div className="ui-page">
            <PageHeader title="Servisi i kvarovi" subtitle="Od prijave vozača do gotovog kamiona" actions={<>
                <Button variant="secondary" icon={CalendarClock} onClick={() => setDialog({ planned: true })}>Zakaži servis</Button>
                <Button icon={Plus} onClick={() => setDialog({})}>Novi nalog</Button>
            </>} />
            <State q={q} height={480}>
                <div className="fl-board">
                    {['prijavljeno', 'ceka_dijelove', 'u_radu', 'gotovo'].map((status) => {
                        const list = orders.filter((o) => o.status === status);
                        return (
                            <section key={status} className="fl-lane" aria-label={ORDER_STATUS[status][0]}>
                                <div className="fl-lane-head"><span>{ORDER_STATUS[status][0]}</span><span>{list.length}</span></div>
                                {list.slice(0, status === 'gotovo' ? 5 : 50).map((o) => <OrderCard key={o.id} o={o} />)}
                                {!list.length && <p>Nema naloga</p>}
                            </section>
                        );
                    })}
                </div>
                <Card title="Šta dolazi na red" subtitle="Sistem sam računa po kilometrima iz smjena" flush>
                    <Table empty="Dodaj plan servisa u kartonu vozila (Servisi i dijelovi), pa se ovdje vidi šta se bliži." cols={['Vozilo', 'Servis', 'Zadnji put', 'Sljedeći', 'Ostalo', '']}
                        rows={(q.data?.due || []).map((s) => {
                            const byKm = s.km_left !== null && (s.days_left === null || s.km_left / 250 <= s.days_left);
                            const left = serviceLeft(s);
                            return { key: s.plan_id, cells: [<Two key="v" a={s.vname} b={s.plate} href={`/fleet/vozila/${s.vehicle_id}?tab=servisi`} />, s.name, byKm ? km(s.last_km) : fmtDate(s.last_on), byKm ? km(s.due_km) : fmtDate(s.due_on),
                                s.status === 'u_redu' ? left : <Badge key="b" tone={s.status === 'kasni' ? 'danger' : 'warning'}>{left}</Badge>, <Button key="z" size="sm" variant="secondary" onClick={() => setDialog({ plan: s })}>Zakaži</Button>] };
                        })} />
                </Card>
            </State>
            {dialog && <OrderDialog {...dialog} onClose={() => setDialog(null)} onDone={(res) => router.push(`/fleet/servis/${res.data.data.id}`)} />}
        </div>
    );
}
