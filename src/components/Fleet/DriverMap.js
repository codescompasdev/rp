'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, MapPin, Navigation, Search, X } from 'lucide-react';
import api from '@/lib/api';
import { fmtNum } from '@/lib/format';
import FleetMap from './FleetMap';
import { errText, useFleet } from './kit';

const KEY = 'vozac-ruta';
const NONE = [];
const KIND = { baza: 'Naša baza', kupac: 'Kupac', servis: 'Servis', pumpa: 'Pumpa', ostalo: 'Mjesto' };
const time = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`);

/** Kuda vozač ide; ostaje u telefonu do kraja te smjene. { name, lat, lon, km, minutes, line } */
export function useDestination(shiftId) {
    const [dest, setDest] = useState(null);
    useEffect(() => {
        if (!shiftId) { setDest(null); return; }
        try { const v = JSON.parse(localStorage.getItem(KEY)); setDest(v?.shift === shiftId ? v : null); } catch { /* prazno */ }
    }, [shiftId]);
    const save = useCallback((v) => {
        const next = v && { ...v, shift: shiftId };
        setDest(next);
        try { if (next) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); } catch { /* pun telefon */ }
    }, [shiftId]);
    return [dest, save];
}

/** Mapa preko cijelog ekrana. top i children su dugmad koja stoje iznad mape. */
export default function DriverMap({ live, plate, dest, setDest, picking, onPicked, onChoose, warn, top, children }) {
    const [here, setHere] = useState(null);
    const [error, setError] = useState('');
    const [pad, setPad] = useState({ top: 0, bottom: 0 });
    const topRef = useRef(null);
    const bottomRef = useRef(null);
    const asked = useRef(null);
    const truck = useMemo(() => (live?.lat ? { lat: live.lat, lon: live.lon } : null), [live?.lat, live?.lon]);
    const from = here || truck;

    useEffect(() => {
        const watch = new ResizeObserver(() => setPad({ top: topRef.current?.offsetHeight || 0, bottom: bottomRef.current?.offsetHeight || 0 }));
        watch.observe(topRef.current); watch.observe(bottomRef.current);
        return () => watch.disconnect();
    }, []);

    const load = useCallback(async () => {
        asked.current = dest;
        setError('');
        try {
            const { data } = await api.post('/flota/nav/route', { from, to: { lat: dest.lat, lon: dest.lon } });
            if (asked.current === dest) setDest({ ...dest, ...data.data });
        } catch (e) { if (asked.current === dest) setError(errText(e)); }
    }, [dest, from, setDest]);
    // jednom po cilju, čim se zna gdje je kamion; poslije greške samo na dugme
    useEffect(() => {
        if (!dest) { asked.current = null; setError(''); } else if (!dest.line && from && asked.current !== dest) load();
    }, [dest, from, load]);

    const segments = useMemo(() => (dest?.line ? [dest.line.map(([lon, lat]) => [0, lat, lon, 0])] : NONE), [dest]);
    const markers = useMemo(() => [
        ...(truck && !here ? [{ id: 'kamion', ...truck, label: plate, tone: 'ink' }] : []),
        ...(dest ? [{ id: 'cilj', lat: dest.lat, lon: dest.lon, label: dest.name, tone: 'now' }] : []),
    ], [truck, here, plate, dest]);

    return (
        <div className="drv-map" style={{ '--bottom': `${pad.bottom}px` }}>
            <FleetMap full height="100%" label="Mapa" markers={markers} segments={segments} pad={pad} fitKey={dest ? `${dest.lat},${dest.lon},${Boolean(dest.line)}` : 'kamion'} onLocate={setHere} onPick={picking ? onPicked : undefined} />
            <div className="drv-over top" ref={topRef}>{top}</div>
            <div className="drv-over bottom" ref={bottomRef}>
                {!picking && (dest ? (
                    <div className="drv-dest">
                        <div>
                            <span><b>{dest.name}</b><small role="status">{dest.line ? `${fmtNum(dest.km, dest.km < 10 ? 1 : 0)} km, oko ${time(dest.minutes)}` : error || (from ? 'Tražim put…' : 'Uključi lokaciju na telefonu da se vidi put')}</small></span>
                            <button type="button" aria-label="Ukloni rutu" onClick={() => setDest(null)}><X size={20} aria-hidden="true" /></button>
                        </div>
                        {error && <button type="button" className="drv-link" onClick={load}>Pokušaj ponovo</button>}
                        <a className="drv-cta go" href={`https://www.google.com/maps/dir/?api=1&travelmode=driving&dir_action=navigate&destination=${dest.lat},${dest.lon}`} target="_blank" rel="noreferrer"><Navigation size={18} aria-hidden="true" />Vodi me</a>
                        <small>Put je za auto. Pazi na visinu i nosivost za kamion.{warn && ' Dok je navigacija otvorena, praćenje staje.'}</small>
                    </div>
                ) : <button type="button" className="drv-row" onClick={onChoose}><Search size={20} aria-hidden="true" /><span><b>Kuda ideš?</b></span><ChevronRight size={18} aria-hidden="true" /></button>)}
                {children}
            </div>
        </div>
    );
}

/** Izbor cilja: adresa, sačuvano mjesto ili dodir na mapi. */
export function Destination({ onPick, onMap, onBack }) {
    const places = useFleet('/nav/places');
    const [text, setText] = useState('');
    const [found, setFound] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const search = async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true); setError(''); setFound(null);
        try { setFound((await api.get('/flota/nav/search', { params: { q: text } })).data.data); } catch (err) { setError(errText(err)); }
        setBusy(false);
    };
    const row = (p, i, detail) => <button key={p.id ?? i} type="button" className="drv-row" onClick={() => onPick({ name: p.name, lat: p.lat, lon: p.lon })}><MapPin size={20} aria-hidden="true" /><span><b>{p.name}</b>{detail && <small>{detail}</small>}</span><ChevronRight size={18} aria-hidden="true" /></button>;
    return (
        <>
            <button type="button" className="drv-back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Nazad</button>
            <h1>Kuda ideš?</h1>
            <form className="drv-search" onSubmit={search}>
                <label className="drv-field">Mjesto, ulica ili firma<span><input type="search" enterKeyHint="search" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} /></span></label>
                <button type="submit" className="drv-cta" disabled={busy || text.trim().length < 3}>{busy ? 'Tražim…' : 'Traži'}</button>
            </form>
            {error && <div className="drv-banner" data-tone="bad" role="alert"><span>{error}</span></div>}
            {found && (found.length ? found.map((p, i) => row(p, `n${i}`, p.detail)) : <div className="drv-card" role="status">Nema rezultata. Probaj samo grad, pa mjesto pokaži na mapi.</div>)}
            <button type="button" className="drv-cta light" onClick={onMap}><MapPin size={18} aria-hidden="true" />Pokaži na mapi</button>
            {!found && places.data?.length > 0 && <><h2>Naša mjesta</h2>{places.data.map((p, i) => row(p, i, KIND[p.kind]))}</>}
        </>
    );
}
