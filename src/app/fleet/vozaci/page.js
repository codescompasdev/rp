'use client';

import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import Modal from '@/components/UI/Modal';
import PageHeader from '@/components/UI/PageHeader';
import { fmtDate, fmtTime } from '@/lib/format';
import { DocumentDialog, DriverDialog } from '@/components/Fleet/dialogs';
import { DaysLeft, Item, State, Table, Two, errText, km, plural, useFleet } from '@/components/Fleet/kit';

function phone(d) {
    if (!d.acknowledged) return ['nije potvrdio obavještenje', 'warning'];
    if (!d.device_id) return ['nije povezan', 'danger'];
    if (!d.last_seen_at) return ['povezan, još se nije javio', 'warning'];
    const quiet = Date.now() - new Date(d.last_seen_at) > 15 * 60e3;
    if (d.shift_id && quiet) return ['nema signala', 'warning'];
    return [`povezan${d.last_battery !== null ? `, ${d.last_battery} %` : ''}`, 'success'];
}

function DriverCard({ d, onClose, onEdit, onDoc, onRemove }) {
    const q = useFleet(`/shifts?driver=${d.id}`);
    const [error, setError] = useState('');
    return (
        <Modal open onClose={onClose} title={d.full_name} subtitle={[d.phone, d.licence_categories?.length && `${d.licence_categories.join(', ')} kategorija`].filter(Boolean).join(', ')} width={680}>
            {error && <Alert tone="danger">{error}</Alert>}
            <h3 className="ui-card-title">Dokumenti</h3>
            {(d.documents || []).map((x) => <Item key={x.id} title={x.kind} text={`važi do ${fmtDate(x.valid_until)}`} right={<div className="row" style={{ gap: 8 }}><DaysLeft value={x.days_left} /><Button size="sm" variant="secondary" onClick={() => onDoc({ ...x, driver_id: d.id, full_name: d.full_name, warn_days: 30 })}>Produži</Button></div>} />)}
            {!d.documents && <p className="muted">Dodaj vozačku i ljekarsko, pa sistem javi prije isteka.</p>}
            <Button size="sm" variant="secondary" icon={Plus} onClick={() => onDoc(null)}>Dodaj dokument</Button>
            <h3 className="ui-card-title" style={{ margin: '22px 0 6px' }}>Zadnje vožnje</h3>
            <State q={q} height={120}>
                {q.data?.length ? q.data.slice(0, 8).map((s) => <Item key={s.id} href={`/fleet/voznje/${s.id}`} title={`${fmtDate(s.started_at)}, ${s.name}`} text={`${fmtTime(s.started_at)} do ${s.ended_at ? fmtTime(s.ended_at) : 'sada'}`} right={<b>{s.ended_at ? km(s.km) : 'u toku'}</b>} />) : <p className="muted">Još nema vožnji.</p>}
            </State>
            <div className="ui-modal-footer">
                <Button variant="ghost" icon={Trash2} onClick={() => onRemove().catch((e) => setError(errText(e)))}>Ukloni vozača</Button>
                <Button icon={Pencil} onClick={onEdit}>Uredi i PIN</Button>
            </div>
        </Modal>
    );
}

export default function DriversPage() {
    const q = useFleet('/drivers', 30000);
    const [open, setOpen] = useState(null);
    const [dialog, setDialog] = useState(null);
    const rows = q.data || [];
    const driver = rows.find((d) => d.id === open);
    const doc = (d, kind) => (d.documents || []).find((x) => x.kind === kind);
    const docText = (x, label) => (x ? (x.days_left <= 30 ? <Badge tone={x.days_left <= 7 ? 'danger' : 'warning'}>{label} {x.days_left < 0 ? 'isteklo' : `za ${x.days_left} dana`}</Badge> : `${label} do ${fmtDate(x.valid_until)}`) : null);

    return (
        <div className="ui-page">
            <PageHeader title="Vozači" subtitle={q.data ? `${plural(rows.length, 'vozač', 'vozača', 'vozača')}, ${rows.filter((d) => d.shift_id).length} trenutno vozi` : 'Učitavam…'} actions={<Button icon={Plus} onClick={() => setDialog('new')}>Dodaj vozača</Button>} />
            <State q={q}>
                <Card title="Svi vozači" subtitle="Klik na vozača otvara dokumente i zadnje vožnje" flush>
                    <Table empty="Dodaj prvog vozača: dovoljni su ime i PIN." cols={['Vozač', 'Danas vozi', ['Ovaj mjesec', 'r'], 'Vozačka i ljekarsko', 'Telefon']} rows={rows.map((d) => {
                        const [text, tone] = phone(d);
                        const a = docText(doc(d, 'Vozačka dozvola'), 'vozačka'); const b = docText(doc(d, 'Ljekarsko uvjerenje'), 'ljekarsko');
                        return { key: d.id, onClick: () => setOpen(d.id), cells: [<Two key="n" a={<button type="button" className="fl-linkbtn">{d.full_name}</button>} b={d.licence_categories?.length ? `${d.licence_categories.join(', ')} kategorija` : d.phone} />, d.vehicle || <span className="muted">ne vozi</span>, km(d.month_km || 0), a || b ? <Two key="d" a={a || b} b={a ? b : null} /> : <span className="muted">nije upisano</span>, <Badge key="t" tone={tone}>{text}</Badge>] };
                    })} />
                </Card>
                <Card title="Šta vozač vidi"><p style={{ margin: 0, maxWidth: '70ch', lineHeight: 1.55, color: 'var(--text-2)' }}>Vozač se prijavi PIN-om na istoj adresi kao i ti. Na telefonu vidi samo svoju smjenu, gorivo i prijavu kvara, a ostatak sistema ne vidi. Lokacija se bilježi samo dok je smjena otvorena.</p></Card>
            </State>
            {driver && !dialog && <DriverCard d={driver} onClose={() => setOpen(null)} onEdit={() => setDialog('edit')} onDoc={(x) => setDialog({ doc: x })}
                onRemove={async () => { if (!window.confirm(`Ukloniti vozača ${driver.full_name}? PIN i telefon odmah prestaju raditi, a stare vožnje ostaju.`)) return; await api.delete(`/flota/drivers/${driver.id}`); setOpen(null); q.reload(); }} />}
            {(dialog === 'new' || dialog === 'edit') && <DriverDialog driver={dialog === 'edit' ? driver : null} onClose={() => setDialog(null)} onDone={q.reload} />}
            {dialog?.doc !== undefined && dialog && typeof dialog === 'object' && <DocumentDialog doc={dialog.doc || undefined} driverId={driver?.id} onClose={() => setDialog(null)} onDone={q.reload} />}
        </div>
    );
}
