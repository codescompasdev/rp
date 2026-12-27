'use client';

import { useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import { AlertTriangle, Fuel, MapPin } from 'lucide-react';
import api from '@/lib/api';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Card from '@/components/UI/Card';
import StatCard from '@/components/UI/StatCard';
import { fmtDate, fmtNum, fmtTime } from '@/lib/format';
import FleetMap, { SPEED_COLORS } from '@/components/Fleet/FleetMap';
import { Crumbs, Dl, FormModal, Item, State, duration, km, money, useFleet } from '@/components/Fleet/kit';

/** Gdje je bio t sekundi od početka: između dvije tačke rute, ili null dok nije bilo signala. */
function at(segments, t) {
    for (const seg of segments) {
        if (t < seg[0][0] || t > seg[seg.length - 1][0]) continue;
        const i = Math.max(1, seg.findIndex((p) => p[0] >= t));
        const [a, b] = [seg[i - 1], seg[i]];
        const r = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
        return { lat: a[1] + (b[1] - a[1]) * r, lon: a[2] + (b[2] - a[2]) * r, kmh: b[3] };
    }
    return null;
}

export default function DrivePage() {
    const { id } = useParams();
    const q = useFleet(`/shifts/${id}`);
    const [t, setT] = useState(null);
    const [fix, setFix] = useState(false);
    const s = q.data;
    const segments = useMemo(() => s?.track?.segments || [], [s]);
    const last = segments.length ? segments[segments.length - 1].at(-1)[0] : 0;
    const t0 = s?.track?.t0;
    const now = t === null ? null : at(segments, t);
    const inStop = t === null || !s ? null : s.stops.find((x) => t0 + t * 1000 >= new Date(x.started_at) && t0 + t * 1000 <= new Date(x.ended_at));

    const markers = useMemo(() => {
        if (!segments.length) return [];
        const a = segments[0][0]; const b = segments[segments.length - 1].at(-1);
        const list = [{ id: 'a', lat: a[1], lon: a[2], label: 'A', tone: 'stop' }, { id: 'b', lat: b[1], lon: b[2], label: s.ended_at ? 'B' : s.plate, tone: s.ended_at ? 'stop' : 'ink' },
            ...s.stops.map((x) => ({ id: `s${x.seq}`, lat: x.lat, lon: x.lon, label: String(x.seq), tone: 'stop' }))];
        const p = now || (inStop && { lat: inStop.lat, lon: inStop.lon, kmh: 0 });
        if (p) list.push({ id: 'now', lat: p.lat, lon: p.lon, tone: 'now', label: `${fmtTime(new Date(t0 + t * 1000))}, ${inStop ? 'stoji' : `${p.kmh} km/h`}` });
        return list;
    }, [segments, s, now?.lat, now?.lon, t, t0, inStop]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!s) return <div className="ui-page"><State q={q} height={520} /></div>;
    const gps = ((s.gps_distance_m || 0) + (s.gap_distance_m || 0)) / 1000;
    const byOdo = s.end_odometer_km !== null;
    const fuel = s.fuel.filter((f) => f.kind === 'gorivo');
    const overall = s.moving_s + s.stopped_s ? (s.gps_distance_m / (s.moving_s + s.stopped_s)) * 3.6 : null;

    return (
        <div className="ui-page dp">
            <Crumbs items={[['Vozila', '/fleet/vozila'], [s.name, `/fleet/vozila/${s.vehicle_id}`], [s.full_name]]} />
            <div className="ui-page-header">
                <div>
                    <div className="dp-kicker">{s.name}, {s.plate}</div>
                    <h1 className="ui-page-title">Vožnja {fmtDate(s.started_at)}</h1>
                    <div className="ui-page-subtitle">{s.full_name}, {fmtTime(s.started_at)} do {s.ended_at ? fmtTime(s.ended_at) : 'sada'}</div>
                </div>
                <div className="ui-page-actions">
                    {s.prev_id && <Button variant="secondary" href={`/fleet/voznje/${s.prev_id}`}>Prethodna</Button>}
                    {s.next_id && <Button variant="secondary" href={`/fleet/voznje/${s.next_id}`}>Sljedeća</Button>}
                    {!s.ended_at && <Button variant="secondary" onClick={() => setFix('end')}>Završi umjesto vozača</Button>}
                </div>
            </div>
            {s.status === 'auto_zatvorena' && <Alert tone="warning">Vozač nije završio smjenu, pa ju je sistem zatvorio. {!byOdo && <button type="button" className="fl-linkbtn" onClick={() => setFix('odo')}>Upiši krajnju kilometražu</button>}</Alert>}

            <div className="ui-kpi-grid kpi-4">
                <StatCard label="Pređeno" value={km(s.km)} hint={byOdo ? `po brojčaniku, GPS ${km(gps)}` : 'po GPS-u'} />
                <StatCard label="Prosjek u vožnji" value={s.avg_moving_kmh === null ? '—' : `${fmtNum(s.avg_moving_kmh)} km/h`} hint={overall === null ? undefined : `sa stajanjima ${fmtNum(overall)} km/h`} />
                <StatCard label="Najveća brzina" value={s.max_kmh === null ? '—' : `${fmtNum(s.max_kmh)} km/h`} hint={`granica je ${s.speed_limit_kmh} km/h${s.overspeed_s >= 60 ? `, prekoračena ${duration(s.overspeed_s)}` : ''}`} />
                <StatCard label="Vožnja" value={duration(s.moving_s)} hint={`stajao ${duration(s.stopped_s)}`} />
            </div>

            <div className="fl-row">
                <Card title="Ruta" subtitle={segments.length ? 'Pomjeri klizač da vidiš gdje je bio u koje vrijeme' : undefined} flush>
                    {segments.length ? <>
                        <FleetMap markers={markers} segments={segments} height={470} fitKey={String(s.id)} label="Ruta vožnje na karti" />
                        <div className="stack" style={{ padding: '14px 20px', gap: 12 }}>
                            <label className="fl-slider">{fmtTime(new Date(t0))}<input type="range" min={0} max={last} step={10} value={t ?? last} onChange={(e) => setT(Number(e.target.value))} aria-label="Vrijeme na ruti" aria-valuetext={fmtTime(new Date(t0 + (t ?? last) * 1000))} />{fmtTime(new Date(t0 + last * 1000))}</label>
                            <div className="fl-legend">
                                <span><i style={{ background: SPEED_COLORS[0] }} />do 50 km/h</span><span><i style={{ background: SPEED_COLORS[1] }} />50 do 70</span><span><i style={{ background: SPEED_COLORS[2] }} />preko 70</span>
                                {s.gap_s > 0 && <span><i style={{ background: '#565b63' }} />nema signala {duration(s.gap_s)}</span>}
                            </div>
                            {t !== null && !now && !inStop && <span className="muted">U {fmtTime(new Date(t0 + t * 1000))} nije bilo signala.</span>}
                        </div>
                    </> : <div className="fl-empty">Za ovu smjenu nema GPS tačaka. Provjeri je li vozačev telefon povezan (Vozači).</div>}
                </Card>
                <div className="fl-col">
                    <Card title="Stajanja" subtitle="Duža od 5 minuta" flush>
                        <div className="fl-list">
                            {s.stops.length === 0 && <Item title="Nije stajao" />}
                            {s.stops.map((x) => <Item key={x.seq} icon={x.place_kind === 'pumpa' ? Fuel : MapPin} title={`${x.seq}. ${x.place || 'Nepoznato mjesto'}`} text={`${fmtTime(x.started_at)} do ${fmtTime(x.ended_at)}`} right={<b>{duration((new Date(x.ended_at) - new Date(x.started_at)) / 1000)}</b>}
                                onClick={() => setT(Math.round((new Date(x.started_at) - t0) / 1000) + 1)} />)}
                        </div>
                    </Card>
                    <Card title="U ovoj smjeni">
                        <Dl rows={[['Sipao gorivo', fuel.length ? `${fmtNum(fuel.reduce((a, f) => a + f.liters, 0), 1)} l` : 'nije'], fuel.length && ['Iznos', money(fuel.reduce((a, f) => a + (f.total || 0), 0))], ['Kvarovi', s.defects.length ? s.defects.map((d) => d.description).join(', ') : 'nema'], ['Napomena', s.note || 'nema']]} />
                    </Card>
                    {s.defects.some((d) => d.severity === 'ne_voziti') && <Badge tone="danger"><AlertTriangle size={13} /> Prijavljeno: ne voziti</Badge>}
                </div>
            </div>
            {fix && (
                <FormModal title={fix === 'end' ? 'Završi smjenu' : 'Krajnja kilometraža'} subtitle={`Na početku je bilo ${km(s.start_odometer_km)}`} fields={[{ name: 'km', label: 'Kilometraža na kraju', type: 'number', required: true }]}
                    onSave={async (v) => {
                        if (fix === 'end') await api.post(`/flota/shifts/${s.id}/end`, { odometer_km: v.km, note: 'Završio voditelj' });
                        else await api.patch(`/flota/shifts/${s.id}/odometer`, { end_odometer_km: v.km });
                        q.reload();
                    }} onClose={() => setFix(false)} />
            )}
        </div>
    );
}
