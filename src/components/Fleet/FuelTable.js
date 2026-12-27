'use client';

import { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import Modal from '@/components/UI/Modal';
import Segmented from '@/components/UI/Segmented';
import { fmtDate, fmtNum, fmtTime } from '@/lib/format';
import { FuelDialog } from './dialogs';
import { Dl, Photo, State, Table, Two, errText, km, money, useFleet } from './kit';

/** Sipanja: na stranici Gorivo za sva vozila, u kartonu za jedno. refresh = upit roditelja koji se osvježi poslije izmjene. */
export function FuelTable({ vehicleId, onAdd, refresh, onLoaded }) {
    const q = useFleet(`/fuel${vehicleId ? `?vehicle=${vehicleId}` : ''}`);
    const [filter, setFilter] = useState('all');
    const [open, setOpen] = useState(null);
    const [editing, setEditing] = useState(null);
    const [error, setError] = useState('');
    const all = q.data || [];
    const rows = all.filter((f) => filter === 'all' || f.review_status === 'provjeriti');
    const { reload } = q;
    useEffect(() => { if (q.data) onLoaded?.(q.data); }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (refresh?.data) reload(); }, [refresh?.data, reload]);

    const act = async (fn) => {
        setError('');
        try { await fn(); setOpen(null); q.reload(); refresh?.reload?.(); } catch (e) { setError(errText(e)); }
    };

    return (
        <>
            <Card title="Sipanja" subtitle="Klik na red otvara račun i razlog provjere" flush actions={<>
                <Segmented ariaLabel="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Sva' }, { value: 'check', label: 'Za provjeru' }]} />
                {onAdd && vehicleId && <Button size="sm" variant="secondary" icon={Plus} onClick={onAdd}>Upiši</Button>}
            </>}>
                <State q={q} height={220}>
                    <Table empty={filter === 'check' ? 'Nema ništa za provjeru.' : 'Još nema sipanja. Vozač ih upisuje sa telefona.'} cols={['Vozilo', 'Vozač i vrijeme', ['Litara', 'r'], ['Iznos', 'r'], ['Potrošnja', 'r'], 'Provjera']}
                        rows={rows.map((f) => ({ key: f.id, onClick: () => { setError(''); setOpen(f); }, cells: [
                            <Two key="v" a={f.name} b={km(f.odometer_km)} />, <Two key="d" a={f.full_name} b={`${fmtDate(f.fueled_at)} u ${fmtTime(f.fueled_at)}`} />,
                            `${fmtNum(f.liters, 1)} l${f.kind === 'adblue' ? ' AdBlue' : ''}`, money(f.total), f.l_100km === null ? '—' : `${fmtNum(f.l_100km, 1)} l`,
                            f.review_status === 'provjeriti' ? <button key="p" type="button" className="fl-linkbtn"><Badge tone="danger">provjeriti</Badge></button> : <Badge key="p" tone="success">{f.review_status === 'odobreno' ? 'odobreno' : 'u redu'}</Badge>,
                        ] }))} />
                </State>
            </Card>
            {open && !editing && (
                <Modal open onClose={() => setOpen(null)} title={`${open.name} ${open.plate}`} subtitle={`${fmtDate(open.fueled_at)} u ${fmtTime(open.fueled_at)}, ${open.full_name}`} width={520}>
                    <div className="stack" style={{ gap: 16 }}>
                        {open.review_status === 'provjeriti' && <Alert tone="warning">Zašto provjeriti: {open.review_reason}.</Alert>}
                        <Dl rows={[['Litara', `${fmtNum(open.liters, 2)} l`], ['Iznos', money(open.total)], ['Kilometraža', km(open.odometer_km)], ['Do vrha', open.full_tank ? 'Da' : 'Ne'], ['Potrošnja', open.l_100km === null ? null : `${fmtNum(open.l_100km, 1)} l na 100 km`], ['Rezervoar vozila', open.tank_l && `${fmtNum(open.tank_l)} l`], ['Pumpa', open.station], ['Broj računa', open.receipt_no]]} />
                        {open.receipt_key ? <Photo name={open.receipt_key} alt="Račun za gorivo" /> : <div className="fl-photo">Vozač nije slikao račun</div>}
                        {error && <Alert tone="danger">{error}</Alert>}
                    </div>
                    <div className="ui-modal-footer">
                        <Button variant="ghost" icon={Trash2} onClick={() => window.confirm('Obrisati ovo sipanje?') && act(() => api.delete(`/flota/fuel/${open.id}`))}>Obriši</Button>
                        <Button variant="secondary" icon={Pencil} onClick={() => setEditing(open)}>Ispravi</Button>
                        {open.review_status === 'provjeriti' && <Button icon={Check} onClick={() => act(() => api.post(`/flota/fuel/${open.id}/approve`))}>U redu je</Button>}
                    </div>
                </Modal>
            )}
            {editing && <FuelDialog entry={editing} onClose={() => { setEditing(null); setOpen(null); }} onDone={() => { q.reload(); refresh?.reload?.(); }} />}
        </>
    );
}
