'use client';

import { useState } from 'react';
import { Check, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import PageHeader from '@/components/UI/PageHeader';
import Segmented from '@/components/UI/Segmented';
import { fmtDate, fmtNum, fmtTime, localYmd } from '@/lib/format';
import { Dl, FormModal, Item, State, alertView, errText, forInput, useFleet } from '@/components/Fleet/kit';

const GROUPS = { rokovi: ['dokument', 'servis', 'gume'], dijelovi: ['nabavka', 'dio_min', 'dio_stigao', 'kvar'], voznja: ['signal', 'gorivo', 'brzina', 'lazna_lokacija', 'brojcanik', 'bez_smjene', 'smjena'] };
const EVENTS = ['brzina', 'lazna_lokacija', 'brojcanik', 'bez_smjene', 'dio_stigao'];
const PLACE = { baza: 'Naša baza', kupac: 'Kupac', servis: 'Servis', pumpa: 'Pumpa', ostalo: 'Ostalo' };

export default function AlertsPage() {
    const q = useFleet('/alerts', 30000);
    const set = useFleet('/settings');
    const places = useFleet('/places');
    const [filter, setFilter] = useState('all');
    const [dialog, setDialog] = useState(null);
    const [error, setError] = useState('');
    const s = set.data;
    const act = async (fn, after) => { setError(''); try { await fn(); after(); } catch (e) { setError(errText(e)); } };
    const rows = (q.data || []).filter((a) => filter === 'all' || GROUPS[filter].includes(a.kind));
    const open = rows.filter((a) => !a.resolved_at); const done = rows.filter((a) => a.resolved_at);
    const when = (d) => (localYmd(new Date(d)) === localYmd() ? fmtTime(d) : fmtDate(d).slice(0, 6));
    const toggle = (rule) => act(() => api.patch('/flota/settings', { rules_off: s.rules_off.includes(rule) ? s.rules_off.filter((r) => r !== rule) : [...s.rules_off, rule] }), () => { set.reload(); q.reload(); });

    const rules = s ? [
        ['dokument', 'Registracija, osiguranje i ostali dokumenti', '30, 14, 7 i 1 dan prije isteka'],
        ['servis', 'Servis', 'po planu u kartonu vozila, npr. 1.500 km ili 30 dana prije'],
        ['gume', 'Gume', `kad šara padne ispod ${fmtNum(s.tyre_warn_mm, 1)} mm`],
        ['nabavka', 'Dio kasni', 'dan poslije roka'],
        ['dio_min', 'Dio ispod minimuma', 'čim padne ispod'],
        ['kvar', 'Kvar koji vozač prijavi', 'odmah'],
        ['signal', 'Nema GPS signala', `poslije ${s.signal_lost_minutes} minuta u smjeni`],
        ['gorivo', 'Čudno sipanje goriva', `više od rezervoara ili potrošnja odstupa preko ${fmtNum(s.fuel_deviation_pct)} %`],
        ['brzina', 'Prebrza vožnja', `duže od minute preko ${s.speed_limit_kmh} km/h, samo ovdje`],
    ] : [];
    const text = (a) => { const v = alertView(a); return { ...v, text: [v.text, a.resolved_at && `riješeno ${fmtDate(a.resolved_at)}`].filter(Boolean).join(', ') }; };

    return (
        <div className="ui-page">
            <PageHeader title="Obavještenja" subtitle="Stižu u zvono i na telefon, vlasniku i voditelju parka" />
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}
            <div className="fl-row even">
                <div className="fl-col">
                    <Card title="Šta čeka" subtitle={q.data ? `${open.length} otvoreno` : undefined} flush actions={<Segmented ariaLabel="Filter" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Sva' }, { value: 'rokovi', label: 'Rokovi' }, { value: 'dijelovi', label: 'Dijelovi' }, { value: 'voznja', label: 'Vožnja' }]} />}>
                        <State q={q}>
                            <div className="fl-list">
                                {open.map((a) => { const v = text(a); return EVENTS.includes(a.kind)
                                    ? <div key={a.id} className="row" style={{ gap: 8 }}><div style={{ flex: 1, minWidth: 0 }}><Item title={v.title} text={v.text} href={v.href} right={<Badge tone={v.tone}>{when(a.created_at)}</Badge>} /></div><Button size="sm" variant="ghost" icon={Check} aria-label={`Pregledano: ${v.title}`} title="Pregledano" onClick={() => act(() => api.post(`/flota/alerts/${a.id}/resolve`), q.reload)} /></div>
                                    : <Item key={a.id} title={v.title} text={v.text} href={v.href} right={<Badge tone={v.tone}>{when(a.created_at)}</Badge>} />; })}
                                {!open.length && <Item icon={Check} tone="success" title="Ništa ne čeka" />}
                            </div>
                        </State>
                    </Card>
                    {done.length > 0 && <Card title="Riješeno u zadnjih 14 dana" flush><div className="fl-list">{done.slice(0, 15).map((a) => { const v = text(a); return <Item key={a.id} title={v.title} text={v.text} />; })}</div></Card>}
                </div>
                <div className="fl-col">
                    <Card title="Kada da javi" subtitle="Isključi ono što ti ne treba" flush>
                        <State q={set}><div className="fl-list">{rules.map(([k, name, hint]) => (
                            <button key={k} type="button" className="fl-item" role="switch" aria-checked={!s.rules_off.includes(k)} onClick={() => toggle(k)}><span className="fl-item-text"><b>{name}</b><small>{hint}</small></span><span className="fl-switch" aria-hidden="true" /></button>
                        ))}</div></State>
                    </Card>
                    <Card title="Granice" actions={s && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setDialog('limits')}>Uredi</Button>}>
                        {s && <Dl rows={[['Najveća brzina', `${s.speed_limit_kmh} km/h`], ['Bez signala', `${s.signal_lost_minutes} min`], ['Šara guma', `${fmtNum(s.tyre_warn_mm, 1)} mm`], ['Tačne lokacije se čuvaju', `${s.gps_retention_months} mjeseci`]]} />}
                    </Card>
                    <Card title="Mjesta" subtitle="Kad kamion stane kod kupca ili na pumpi, u vožnji piše ime mjesta" flush actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => setDialog('place')}>Dodaj</Button>}>
                        <div className="fl-list">
                            {(places.data || []).map((p) => <Item key={p.id} icon={MapPin} title={p.name} text={`${PLACE[p.kind]}, krug ${p.radius_m} m`} right={<Button size="sm" variant="ghost" icon={Trash2} aria-label={`Obriši ${p.name}`} onClick={() => window.confirm(`Obrisati mjesto ${p.name}?`) && act(() => api.delete(`/flota/places/${p.id}`), places.reload)} />} />)}
                            {places.data?.length === 0 && <Item title="Još nema mjesta" text="Dodaj placeve, kupce i pumpe gdje kamioni često staju" />}
                        </div>
                    </Card>
                    <Card title="Obavještenje vozačima o praćenju" subtitle={s ? `Verzija ${s.privacy_notice_version}. Vozač ga mora potvrditi prije prve smjene.` : undefined} actions={s && <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setDialog('privacy')}>Uredi</Button>}>
                        <p style={{ margin: 0, whiteSpace: 'pre-line', fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-2)' }}>{s?.privacy_notice_text}</p>
                    </Card>
                </div>
            </div>
            {dialog === 'limits' && <FormModal title="Granice" initial={{ speed_limit_kmh: forInput(s.speed_limit_kmh), signal_lost_minutes: forInput(s.signal_lost_minutes), tyre_warn_mm: forInput(s.tyre_warn_mm), gps_retention_months: forInput(s.gps_retention_months) }}
                fields={[{ name: 'speed_limit_kmh', label: 'Najveća brzina (km/h)', type: 'number', required: true }, { name: 'signal_lost_minutes', label: 'Javi kad nema signala (min)', type: 'number', required: true }, { name: 'tyre_warn_mm', label: 'Javi za gume ispod (mm)', type: 'number', required: true }, { name: 'gps_retention_months', label: 'Čuvaj tačne lokacije (mjeseci)', type: 'number', required: true, hint: 'Poslije toga ostaje samo pojednostavljena ruta' }]}
                onSave={async (v) => { await api.patch('/flota/settings', v); set.reload(); q.reload(); }} onClose={() => setDialog(null)} />}
            {dialog === 'privacy' && <FormModal title="Obavještenje vozačima" subtitle="Kad promijeniš tekst, svaki vozač ga mora ponovo potvrditi prije sljedeće smjene." initial={{ privacy_notice_text: s.privacy_notice_text }} fields={[{ name: 'privacy_notice_text', label: 'Tekst', type: 'textarea', required: true, wide: true }]}
                onSave={async (v) => { await api.patch('/flota/settings', v); set.reload(); }} onClose={() => setDialog(null)} />}
            {dialog === 'place' && <FormModal title="Dodaj mjesto" subtitle="U Google Maps drži prst na mjestu i kopiraj dva broja, npr. 43.8167, 18.5667." initial={{ kind: 'kupac', radius_m: '150' }}
                fields={[{ name: 'name', label: 'Naziv', required: true }, { name: 'kind', label: 'Vrsta', type: 'select', required: true, options: Object.entries(PLACE) }, { name: 'point', label: 'Koordinate', required: true, hint: 'Širina, dužina' }, { name: 'radius_m', label: 'Krug (m)', type: 'number', required: true }]}
                onSave={async ({ point, ...v }) => {
                    const m = String(point).match(/^\s*(-?\d{1,2}\.\d+)\s*[,; ]\s*(-?\d{1,3}\.\d+)\s*$/);
                    if (!m) throw new Error('Koordinate upiši ovako: 43.8167, 18.5667');
                    await api.post('/flota/places', { ...v, lat: Number(m[1]), lon: Number(m[2]) }); places.reload();
                }} onClose={() => setDialog(null)} />}
        </div>
    );
}
