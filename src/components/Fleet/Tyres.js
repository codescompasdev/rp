'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import Field from '@/components/UI/Field';
import Modal from '@/components/UI/Modal';
import { fmtDate, fmtNum } from '@/lib/format';
import { FormModal, Table, Two, errText, km, parseNum, useFleet } from './kit';

export const SEASONS = [['ljetna', 'Ljetna'], ['zimska', 'Zimska'], ['cijela_godina', 'Cijela godina']];
/** "2Rv" → "Zadnja desno, vanjska" */
export function positionText(p) {
    if (!p) return 'U magacinu';
    const axle = p[0] === '1' ? 'Naprijed' : p[0] === '2' ? 'Druga osovina' : `${p[0]}. osovina`;
    return `${axle} ${p[1] === 'L' ? 'lijevo' : 'desno'}${p[2] ? `, ${p[2] === 'v' ? 'vanjska' : 'unutrašnja'}` : ''}`;
}
const color = (mm, warn) => (mm === null ? '#565b63' : mm < 1.6 ? '#b42323' : mm < warn ? '#8f5b05' : '#137147');

/** Osovine po vrsti vozila, plus svaka na kojoj već ima guma. */
function axlesOf(vehicle, tyres, extra) {
    const heavy = !['kombi', 'putnicko', 'prikolica'].includes(vehicle.category);
    const used = tyres.map((t) => Number(t.position?.[0]) || 0);
    const count = Math.min(6, Math.max(2, ...used) + extra);
    return Array.from({ length: count }, (_, i) => {
        const n = i + 1;
        const own = tyres.filter((t) => Number(t.position?.[0]) === n);
        const dual = own.length ? own.some((t) => t.position.length === 3) : heavy && n > 1;
        return { n, slots: dual ? [`${n}Lv`, `${n}Lu`, `${n}Ru`, `${n}Rv`] : [`${n}L`, `${n}R`] };
    });
}
const X = { v: { L: 38, R: 258 }, u: { L: 78, R: 218 }, s: { L: 62, R: 234 } };

function TyreActions({ tyre, onClose, onChanged }) {
    const [mm, setMm] = useState(tyre.tread_mm === null ? '' : String(tyre.tread_mm).replace('.', ','));
    const [cost, setCost] = useState('');
    const [note, setNote] = useState('');
    const [error, setError] = useState('');
    const act = async (action) => {
        const tread = parseNum(mm); const price = parseNum(cost);
        if (Number.isNaN(tread) || Number.isNaN(price)) return setError('Upiši broj, npr. 8,5.');
        try {
            await api.post(`/flota/tyres/${tyre.id}/${action}`, { tread_mm: tread, cost: price, note });
            onChanged(); onClose();
        } catch (e) { setError(errText(e)); }
        return undefined;
    };
    return (
        <Modal open onClose={onClose} title={tyre.brand} subtitle={`${positionText(tyre.position)}${tyre.dot ? `, DOT ${tyre.dot}` : ''}`} width={520}>
            <div className="ui-form-grid">
                <Field label="Šara (mm)" htmlFor="t-mm"><input id="t-mm" className="ui-input" inputMode="decimal" value={mm} onChange={(e) => setMm(e.target.value)} autoFocus /></Field>
                <Field label="Trošak (KM)" hint="Ako je krpljena ili premještena uz plaćanje" htmlFor="t-c"><input id="t-c" className="ui-input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
                <Field label="Napomena" span="all" htmlFor="t-n"><input id="t-n" className="ui-input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            </div>
            {error && <Alert tone="danger" style={{ marginTop: 14 }}>{error}</Alert>}
            <div className="ui-modal-footer" style={{ flexWrap: 'wrap' }}>
                <Button variant="ghost" onClick={() => window.confirm('Otpisati gumu? Više se ne može vratiti.') && act('scrap')}>Otpiši</Button>
                <Button variant="secondary" onClick={() => act('repair')}>Popravljena</Button>
                {tyre.vehicle_id && <Button variant="secondary" onClick={() => act('unmount')}>Skini u magacin</Button>}
                <Button onClick={() => act('measure')}>Sačuvaj mjerenje</Button>
            </div>
        </Modal>
    );
}

export default function TyreAxles({ vehicle, tyres, warn = 4, onChanged }) {
    const [extra, setExtra] = useState(0);
    const [slot, setSlot] = useState(null);
    const stock = useFleet(slot ? '/tyres' : null);
    const [tyre, setTyre] = useState(null);
    const axles = axlesOf(vehicle, tyres, extra);
    const height = 120 + axles.length * 110;
    const free = (stock.data?.tyres || []).filter((t) => t.status === 'magacin');
    const key = (fn) => (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };

    return (
        <>
            <svg viewBox={`0 0 330 ${height}`} role="group" aria-label="Raspored guma sa dubinom šare u milimetrima" style={{ display: 'block', width: '100%', maxWidth: 330, margin: '0 auto' }}>
                <rect x="115" y="14" width="100" height="92" rx="16" fill="#e1e1dd" />
                <rect x="143" y="104" width="44" height={height - 124} rx="8" fill="#e1e1dd" />
                <text x="165" y="64" textAnchor="middle" fontSize="13" fill="#666b73">naprijed</text>
                {axles.map(({ n, slots }) => {
                    const y = 70 + (n - 1) * 110 + (n > 1 ? 20 : 0);
                    return (
                        <g key={n}>
                            <path d={`M${slots.length > 2 ? 60 : 80} ${y + 35}H${slots.length > 2 ? 270 : 250}`} stroke="#b8bbb8" strokeWidth="10" />
                            {slots.map((p) => {
                                const t = tyres.find((x) => x.position === p);
                                const x = X[p[2] || 's'][p[1]];
                                const open = () => (t ? setTyre(t) : setSlot(p));
                                return (
                                    <g key={p} className="fl-tyre" role="button" tabIndex={0} onClick={open} onKeyDown={key(open)} aria-label={`${positionText(p)}: ${t ? `${t.brand}, ${t.tread_mm === null ? 'nije mjerena' : `${fmtNum(t.tread_mm, 1)} mm`}` : 'prazno, dodaj gumu'}`}>
                                        <rect x={x} y={y} width="34" height="70" rx="9" fill={t ? color(t.tread_mm, warn) : '#fff'} stroke={t ? 'none' : '#a9adb2'} strokeDasharray={t ? undefined : '4 4'} />
                                        <text x={x + 17} y={y + 40} textAnchor="middle" fontSize={t ? 14 : 20} fontWeight="700" fill={t ? '#fff' : '#666b73'}>{t ? (t.tread_mm === null ? '?' : fmtNum(t.tread_mm, 1)) : '+'}</text>
                                    </g>
                                );
                            })}
                        </g>
                    );
                })}
            </svg>
            <div className="fl-legend" style={{ justifyContent: 'center', marginTop: 14 }}>
                <span><i style={{ background: '#137147' }} />dobra</span><span><i style={{ background: '#8f5b05' }} />ispod {fmtNum(warn, 1)} mm</span><span><i style={{ background: '#b42323' }} />zamijeniti</span>
            </div>
            {axles.length < 6 && <div style={{ textAlign: 'center', marginTop: 12 }}><Button size="sm" variant="ghost" icon={Plus} onClick={() => setExtra((e) => e + 1)}>Dodaj osovinu</Button></div>}
            {tyre && <TyreActions tyre={tyre} onClose={() => setTyre(null)} onChanged={onChanged} />}
            {slot && stock.data && (
                <FormModal title="Stavi gumu" subtitle={`${vehicle.name} ${vehicle.plate}, ${positionText(slot).toLowerCase()}`} submit="Stavi" initial={{ tyre: free.length ? '' : 'nova', season: 'cijela_godina' }}
                    fields={[
                        { name: 'tyre', label: 'Koja guma', type: 'select', required: true, wide: true, options: [...free.map((t) => [t.id, `${t.brand}${t.size ? ` ${t.size}` : ''}${t.tread_mm !== null ? `, ${fmtNum(t.tread_mm, 1)} mm` : ''} (magacin)`]), ['nova', 'Nije u spisku, upiši novu']] },
                        { name: 'brand', label: 'Marka', required: true, show: (v) => v.tyre === 'nova' },
                        { name: 'size', label: 'Dimenzija', hint: 'Npr. 315/70 R22.5', show: (v) => v.tyre === 'nova' },
                        { name: 'dot', label: 'DOT', hint: 'Sedmica i godina, npr. 1423', show: (v) => v.tyre === 'nova' },
                        { name: 'season', label: 'Sezona', type: 'select', required: true, options: SEASONS, show: (v) => v.tyre === 'nova' },
                        { name: 'tread_mm', label: 'Šara (mm)', type: 'number' },
                    ]}
                    onSave={async ({ tyre: picked, tread_mm, ...data }) => {
                        const tyreId = picked === 'nova' ? (await api.post('/flota/tyres', data)).data.data[0].id : picked;
                        await api.post(`/flota/tyres/${tyreId}/mount`, { vehicle_id: vehicle.id, position: slot, tread_mm });
                        onChanged();
                    }}
                    onClose={() => setSlot(null)} />
            )}
        </>
    );
}

export function TyreTable({ tyres, odometer, onChanged, title = 'Gume na ovom vozilu', warn = 4 }) {
    const [tyre, setTyre] = useState(null);
    return (
        <Card title={title} subtitle="Klik na gumu za mjerenje, skidanje ili popravku" flush>
            <Table empty="Nema guma. Klikni prazno mjesto na slici i dodaj gumu." cols={['Guma', 'Gdje je', 'Stavljena', ['Prešla', 'r'], ['Šara', 'r']]}
                rows={tyres.map((t) => ({ key: t.id, onClick: () => setTyre(t), cells: [
                    <Two key="g" a={<button type="button" className="fl-linkbtn">{t.brand}</button>} b={[t.size, t.dot && `DOT ${t.dot}`].filter(Boolean).join(', ')} />, positionText(t.position), t.vehicle_id ? fmtDate(t.fitted_on) : '—',
                    t.vehicle_id && t.fitted_km !== null && odometer !== null ? km(Math.max(0, odometer - t.fitted_km)) : '—',
                    t.tread_mm === null ? 'nije mjerena' : <b key="m" style={{ color: t.tread_mm < warn ? color(t.tread_mm, warn) : undefined, fontWeight: 600 }}>{fmtNum(t.tread_mm, 1)} mm</b>,
                ] }))} />
            {tyre && <TyreActions tyre={tyre} onClose={() => setTyre(null)} onChanged={onChanged} />}
        </Card>
    );
}
