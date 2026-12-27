'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Camera, Check, ChevronRight, CircleDot, Disc3, Fuel, Lightbulb, LogOut, Map as MapIcon, Menu, Play, Plus, Smartphone, Square, Truck, Wrench } from 'lucide-react';
import api from '@/lib/api';
import { clearAuthSession } from '@/lib/authStorage';
import { fmtDate, fmtNum, fmtTime, localYmd } from '@/lib/format';
import { errText, km, parseNum, useFleet } from '@/components/Fleet/kit';
import { shrink, useQueue } from '@/components/Fleet/driverQueue';
import DriverMap, { Destination, useDestination } from '@/components/Fleet/DriverMap';
import { useWebGps } from '@/components/Fleet/useWebGps';

const CACHE = 'vozac-stanje';
const go = (view) => { window.location.hash = view; window.scrollTo(0, 0); };
const home = () => go('');
const odoText = (v) => (v?.odometer ? fmtNum(Math.ceil(v.odometer)) : '');
const uuid = () => crypto.randomUUID();
const KINDS = [['gume', 'Gume', CircleDot], ['kocnice', 'Kočnice', Disc3], ['svjetla', 'Svjetla', Lightbulb], ['motor', 'Motor', Wrench], ['kabina', 'Kabina', Truck], ['ostalo', 'Drugo', Plus]];

const Back = () => <button type="button" className="drv-back" onClick={home}><ArrowLeft size={16} aria-hidden="true" />Nazad</button>;
const Banner = ({ tone, icon: Icon = AlertTriangle, children }) => <div className="drv-banner" data-tone={tone} role={tone === 'bad' ? 'alert' : 'status'}><Icon size={20} aria-hidden="true" /><span>{children}</span></div>;
const Num = ({ label, unit, value, onChange }) => <label className="drv-field">{label}<span><input inputMode="decimal" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />{unit}</span></label>;
const Chips = ({ label, value, onChange, options }) => (
    <div className="drv-field" role="group" aria-label={label}>{label}<div className="drv-chips">{options.map(([v, text]) => <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>)}</div></div>
);
const PhotoField = ({ label, photo, onChange }) => (
    <label className="drv-photo"><Camera size={20} aria-hidden="true" />{photo ? 'Slika je dodana, promijeni' : label}
        <input type="file" accept="image/*" capture="environment" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onChange(await shrink(f)); }} /></label>
);
const Cta = ({ icon: Icon, children, light, warn, ...rest }) => <button type="button" className={`drv-cta${light ? ' light' : ''}${warn ? ' warn' : ''}`} {...rest}>{Icon && <Icon size={18} aria-hidden="true" />}{children}</button>;

/** Čuva se u telefonu i zatvara ekran; kad nema mreže, šalje se kasnije. */
function useSave(fn) {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const run = async () => {
        if (busy) return;
        setBusy(true); setError('');
        try { await fn(); } catch (e) { setError(e?.response || e?.isAxiosError ? errText(e) : e.message || 'Nije uspjelo. Pokušaj ponovo.'); }
        setBusy(false);
    };
    return { error: error && <Banner tone="bad">{error}</Banner>, busy, run };
}
const number = (v, label) => { const n = parseNum(v); if (n === null || Number.isNaN(n) || n < 0) throw new Error(`Upiši: ${label}.`); return n; };

function Notice({ notice, reload }) {
    const save = useSave(async () => { await api.post('/flota/me/ack'); await reload(); });
    return (
        <>
            <h1>Prije prve smjene</h1><p>Pročitaj kako se prati lokacija</p>
            <div className="drv-card" style={{ whiteSpace: 'pre-line' }}>{notice.text}</div>
            {save.error}
            <Cta icon={Check} onClick={save.run} disabled={save.busy}>Pročitao sam i razumijem</Cta>
        </>
    );
}

function Start({ me, reload }) {
    const free = me.vehicles.filter((v) => !v.driver_name && !v.blocked_by && v.status === 'aktivno');
    const busy = me.vehicles.filter((v) => !free.includes(v));
    const last = free.find((v) => v.id === me.last_vehicle_id); // unaprijed samo njegov zadnji, da ne krene pod tuđim kamionom
    const [id, setId] = useState(last?.id ?? null);
    const [odo, setOdo] = useState(odoText(last));
    const [choosing, setChoosing] = useState(!last);
    const vehicle = free.find((v) => v.id === id);
    const save = useSave(async () => {
        if (!vehicle) throw new Error('Izaberi kamion.');
        await api.post('/flota/shifts/start', { vehicle_id: vehicle.id, odometer_km: number(odo, 'kilometražu') });
        await reload();
    });
    const why = (v) => (v.driver_name ? `vozi ${v.driver_name}` : v.blocked_by ? 'pokvaren' : v.status === 'na_servisu' ? 'na servisu' : 'van upotrebe');
    const connected = me.devices.some((d) => d.kind === 'traccar');
    return (
        <>
            <h1>Zdravo, {me.driver.full_name.split(' ')[0]}</h1>
            {!connected && <button type="button" className="drv-row wait" onClick={() => go('telefon')}><Smartphone size={20} aria-hidden="true" /><span><b>Poveži telefon</b><small>Radi se samo prvi put</small></span><ChevronRight size={18} aria-hidden="true" /></button>}
            <h2>1. Koji kamion voziš?</h2>
            {vehicle && !choosing ? (
                <div className="drv-row on"><Truck size={20} aria-hidden="true" /><span><b>{vehicle.name}</b><small>{vehicle.plate}</small></span>{free.length > 1 && <button type="button" className="drv-link" onClick={() => setChoosing(true)}>Promijeni</button>}</div>
            ) : <>
                {free.map((v) => <button key={v.id} type="button" className="drv-row" onClick={() => { setId(v.id); setOdo(odoText(v)); setChoosing(false); }}><Truck size={20} aria-hidden="true" /><span><b>{v.name}</b><small>{v.plate}</small></span><ChevronRight size={18} aria-hidden="true" /></button>)}
                {free.length === 0 && <div className="drv-card">Nema slobodnog kamiona. Javi se voditelju.</div>}
                {busy.length > 0 && <p className="drv-note">Zauzeti: {busy.map((v) => `${v.name} ${v.plate} (${why(v)})`).join(', ')}</p>}
            </>}
            {vehicle && !choosing && <>
                <Num label="2. Koliko piše na brojčaniku?" unit="km" value={odo} onChange={setOdo} />
                {save.error}
                <Cta icon={Play} onClick={save.run} disabled={save.busy}>{save.busy ? 'Započinjem…' : 'Započni smjenu'}</Cta>
            </>}
            <div className="drv-links">{vehicle && !choosing && <button type="button" onClick={() => go(`kvar-${vehicle.id}`)}>Prijavi kvar</button>}<button type="button" onClick={() => go('voznje')}>Moje vožnje</button><button type="button" onClick={() => go('telefon')}>Moj telefon</button></div>
        </>
    );
}

const traccarLink = (action) => (/android/i.test(navigator.userAgent) ? `intent://${action}#Intent;scheme=org.traccar.client;package=org.traccar.client;end` : `org.traccar.client://${action}`);
const recent = (d) => d && Date.now() - new Date(d) < 3 * 60e3;

function Shift({ me, gps, dest, setDest, picking, notices, logout }) {
    const { shift, live } = me;
    const ok = gps.on || recent(live?.last_point);
    const open = me.defects.filter((d) => d.status !== 'rijesen');
    const traccar = me.devices.find((d) => d.kind === 'traccar');
    const top = picking ? (
        <div className="drv-black drv-bar"><div><b>Dodirni mjesto na mapi</b><span>Mapu pomjeraš prstom</span></div><button type="button" onClick={home}>Odustani</button></div>
    ) : <>
        <details className="drv-black">
            <summary><span><b>{shift.name}, {shift.plate}</b><span className="drv-gps" data-ok={Boolean(ok)}><i />{ok ? 'Lokacija se šalje' : 'Lokacija se ne šalje'}</span></span><Menu size={22} aria-label="Meni" /></summary>
            <span>Voziš od {fmtTime(shift.started_at)}, prešao si {km(live?.km ?? 0)}</span>
            {open.map((d) => <span key={d.id}>{d.description}: {d.order_status === 'u_radu' ? 'popravlja se' : d.order_status === 'ceka_dijelove' ? 'čeka dijelove' : `prijava primljena${d.planned_on ? `, gleda se ${fmtDate(d.planned_on)}` : ''}`}</span>)}
            <button type="button" onClick={() => go('voznje')}>Moje vožnje</button><button type="button" onClick={() => go('telefon')}>Moj telefon</button><button type="button" onClick={logout}>Odjava</button>
        </details>
        {!ok && (traccar ? <a className="drv-cta warn" href={traccarLink('action/start')}><Play size={18} aria-hidden="true" />Uključi praćenje</a> : <Cta warn icon={Smartphone} onClick={() => go('telefon')}>Poveži telefon</Cta>)}
        {gps.on && <Banner tone="wait">Drži ovu stranicu otvorenu. Kad zaključaš telefon, praćenje staje.</Banner>}
        {notices}
    </>;
    return (
        <DriverMap live={live} plate={shift.plate} dest={dest} setDest={setDest} picking={picking} warn={gps.on} top={top}
            onChoose={() => go('cilj')} onPicked={(p) => { setDest({ name: 'Mjesto na mapi', ...p }); home(); }}>
            {!picking && <div className="drv-dock">
                <button type="button" onClick={() => go('gorivo')}><Fuel size={22} aria-hidden="true" />Gorivo</button>
                <button type="button" onClick={() => go('kvar')}><AlertTriangle size={22} aria-hidden="true" />Kvar</button>
                <button type="button" className="end" onClick={() => go('kraj')}><Square size={20} aria-hidden="true" />Završi smjenu</button>
            </div>}
        </DriverMap>
    );
}

function FuelForm({ me, queue }) {
    const { shift } = me;
    const [f, setF] = useState({ kind: 'gorivo', liters: '', total: '', odo: '', full: true, photo: null });
    const set = (patch) => setF((v) => ({ ...v, ...patch }));
    const [id] = useState(uuid);
    const save = useSave(async () => {
        const total = f.total.trim() ? number(f.total, 'iznos') : null;
        await queue.add('fuel', { client_uuid: id, vehicle_id: shift.vehicle_id, kind: f.kind, liters: number(f.liters, 'koliko litara'), total, odometer_km: number(f.odo, 'kilometražu'), full_tank: f.kind === 'gorivo' && f.full, fueled_at: new Date().toISOString() }, f.photo);
        home();
    });
    return (
        <>
            <Back /><h1>Sipao gorivo</h1><p>{shift.name}, sada</p>
            <Chips label="Šta si sipao" value={f.kind} onChange={(kind) => set({ kind })} options={[['gorivo', 'Gorivo'], ['adblue', 'AdBlue']]} />
            <div className="drv-two"><Num label="Litara" unit="l" value={f.liters} onChange={(liters) => set({ liters })} /><Num label="Iznos" unit="KM" value={f.total} onChange={(total) => set({ total })} /></div>
            <Num label="Kilometraža" unit="km" value={f.odo} onChange={(odo) => set({ odo })} />
            {f.kind === 'gorivo' && <Chips label="Je li rezervoar pun?" value={f.full} onChange={(full) => set({ full })} options={[[true, 'Da, do vrha'], [false, 'Nije']]} />}
            <PhotoField label="Slikaj račun (ne moraš)" photo={f.photo} onChange={(photo) => set({ photo })} />
                        {save.error}
            <Cta icon={Check} onClick={save.run} disabled={save.busy}>Sačuvaj</Cta>
        </>
    );
}

function DefectForm({ me, queue, vehicleId }) {
    const v = me.vehicles.find((x) => x.id === vehicleId);
    const [f, setF] = useState({ category: '', description: '', severity: '', photo: null });
    const set = (patch) => setF((x) => ({ ...x, ...patch }));
    const [id] = useState(uuid);
    const save = useSave(async () => {
        const text = f.description.trim();
        if (!f.category) throw new Error('Dodirni šta ne valja.');
        if (f.category === 'ostalo' && !text) throw new Error('Napiši kratko šta ne valja.');
        if (!f.severity) throw new Error('Odgovori može li se kamion voziti.');
        await queue.add('defects', { client_uuid: id, vehicle_id: vehicleId, category: f.category, description: text || KINDS.find(([k]) => k === f.category)[1], severity: f.severity }, f.photo);
        home();
    });
    return (
        <>
            <Back /><h1>Šta ne valja?</h1><p>{v ? `${v.name}, ${v.plate}` : ''}</p>
            <div className="drv-kinds" role="group" aria-label="Šta ne valja">{KINDS.map(([k, label, Icon]) => <button key={k} type="button" aria-pressed={f.category === k} onClick={() => set({ category: k })}><Icon size={20} aria-hidden="true" />{label}</button>)}</div>
            <Chips label="Može li se kamion voziti?" value={f.severity} onChange={(severity) => set({ severity })} options={[['srednje', 'Može'], ['ne_voziti', 'Ne može']]} />
            <label className="drv-field">{f.category === 'ostalo' ? 'Napiši šta ne valja' : 'Napiši još nešto (ne moraš)'}<textarea rows={2} maxLength={1000} value={f.description} onChange={(e) => set({ description: e.target.value })} /></label>
            <PhotoField label="Slikaj (ne moraš)" photo={f.photo} onChange={(photo) => set({ photo })} />
            {save.error}
            <Cta icon={Check} onClick={save.run} disabled={save.busy}>Pošalji</Cta>
        </>
    );
}

function End({ me, reload, gps, queue, onEnded }) {
    const { shift } = me;
    const [odo, setOdo] = useState('');
    const [note, setNote] = useState('');
    const end = parseNum(odo);
    const driven = end > shift.start_odometer_km ? end - shift.start_odometer_km : null;
    const save = useSave(async () => {
        const n = number(odo, 'kilometražu');
        if (n - shift.start_odometer_km > 1500 && !window.confirm(`Prešao si ${km(n - shift.start_odometer_km)}. Je li to tačno?`)) return;
        await api.post(`/flota/shifts/${shift.id}/end`, { odometer_km: n, note });
        gps.stop();
        onEnded();
        await reload();
        home();
    });
    return (
        <>
            <Back /><h1>Kraj smjene</h1><p>{shift.name}, na početku je bilo {km(shift.start_odometer_km)}</p>
            <Num label="Koliko sada piše na brojčaniku?" unit="km" value={odo} onChange={setOdo} />
            {driven !== null && <Banner icon={Check}>Prešao si {km(driven)}</Banner>}
            <label className="drv-field">Napomena (ne moraš)<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
            {queue.items.length > 0 && <Banner tone="wait">Još nije poslano: {queue.items.length}. Pošalji prije kraja ako možeš.</Banner>}
            {save.error}
            <Cta icon={Check} onClick={save.run} disabled={save.busy}>{save.busy ? 'Završavam…' : 'Završi smjenu'}</Cta>
        </>
    );
}

function Phone({ me, reload, gps }) {
    const [link, setLink] = useState('');
    const traccar = me.devices.find((d) => d.kind === 'traccar');
    const [step, setStep] = useState(traccar ? 3 : 1);
    const android = /android/i.test(navigator.userAgent);
    const save = useSave(async () => {
        const { token } = (await api.post('/flota/devices', { kind: 'traccar', label: android ? 'Android' : 'iPhone' })).data.data;
        const p = new URLSearchParams({ url: new URL(`${api.defaults.baseURL}/flota/ingest/traccar`, window.location.origin).href, id: token, accuracy: 'highest', interval: '5', distance: '0', angle: '15', heartbeat: '60', buffer: 'true', stop_detection: 'true', wakelock: 'true' });
        setLink(traccarLink(`config?${p}`));
        reload();
    });
    const seen = traccar?.last_seen_at;
    const battery = traccar?.last_battery;
    // tek kad se nova aplikacija otvori, da nestanak veze ne prekine otvaranje
    const later = () => setTimeout(() => { setLink(''); setStep(3); }, 1500);
    if (step === 3 && recent(seen)) {
        return (
            <>
                <Back /><h1>Moj telefon</h1>
                <Banner icon={Check}>Sve radi. Zadnji signal u {fmtTime(seen)}{battery !== null ? `, baterija ${battery} %` : ''}</Banner>
                <a className="drv-cta light" href={traccarLink('action/stop')}>Isključi praćenje</a>
                <div className="drv-links"><button type="button" onClick={() => setStep(1)}>Poveži ponovo</button></div>
            </>
        );
    }
    return (
        <>
            <Back /><h1>{['Instaliraj aplikaciju', 'Poveži telefon', 'Dozvoli lokaciju'][step - 1]}</h1><p>Korak {step} od 3</p>
            {step === 1 && <>
                <div className="drv-card">Treba ti besplatna aplikacija <b>Traccar Client</b>. Ona šalje gdje je kamion dok voziš.</div>
                <a className="drv-cta" target="_blank" rel="noreferrer" href={android ? 'https://play.google.com/store/apps/details?id=org.traccar.client' : 'https://apps.apple.com/app/traccar-client/id843156974'}>Instaliraj Traccar</a>
                <Cta light onClick={() => setStep(2)}>Instalirao sam, dalje</Cta>
                {me.shift && !gps.on && <div className="drv-links"><button type="button" onClick={gps.start}>Ne mogu instalirati</button></div>}
                {gps.on && <Banner tone="wait">Lokacija se šalje samo dok je ova stranica otvorena i ekran upaljen.</Banner>}
                {gps.error && <Banner tone="bad">{gps.error}</Banner>}
            </>}
            {step === 2 && <>
                <div className="drv-card">{link ? 'Otvori aplikaciju i potvrdi kad te pita za podešavanja. Onda se vrati ovdje.' : 'Dodirni dugme da pripremiš vezu za ovaj telefon.'}</div>
                {save.error}
                {link ? <a className="drv-cta" href={link} onClick={later}><Smartphone size={18} aria-hidden="true" />Otvori Traccar</a> : <Cta icon={Smartphone} onClick={save.run} disabled={save.busy}>Poveži</Cta>}
            </>}
            {step === 3 && <>
                <div className="drv-card"><b>Kad telefon pita za lokaciju,</b> izaberi {android ? '„Dozvoli uvijek“' : '„Uvijek“'}.</div>
                <div className="drv-card"><b>Baterija:</b> {android ? 'Postavke, Aplikacije, Traccar Client, Baterija, pa „Neograničeno“.' : 'ne uključuj režim niske potrošnje dok voziš.'}</div>
                <a className="drv-cta" href={traccarLink('action/start')}><Play size={18} aria-hidden="true" />Uključi praćenje</a>
                <Banner tone="wait">{seen ? `Zadnji signal ${fmtDate(seen)} u ${fmtTime(seen)}` : 'Čekam prvi signal sa telefona'}</Banner>
                <div className="drv-links"><button type="button" onClick={() => setStep(1)}>Počni ispočetka</button></div>
            </>}
        </>
    );
}

function Drives() {
    const from = new Date(); from.setDate(from.getDate() - 60);
    const q = useFleet(`/shifts?from=${localYmd(from)}`);
    const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const week = (q.data || []).filter((s) => localYmd(new Date(s.started_at)) >= localYmd(monday)).reduce((a, s) => a + (s.km || 0), 0);
    return (
        <>
            <Back /><h1>Moje vožnje</h1><p>{q.data ? `${km(week)} ove sedmice` : q.error || 'Učitavam…'}</p>
            {q.data?.length === 0 && <div className="drv-card">Još nemaš vožnji.</div>}
            {q.data?.length > 0 && <div className="drv-card">{q.data.map((s) => <div key={s.id} className="fl-item"><span className="fl-item-text"><b>{fmtDate(s.started_at)}</b><small>{fmtTime(s.started_at)} do {s.ended_at ? fmtTime(s.ended_at) : 'sada'}, {s.name}</small></span><b>{s.ended_at ? km(s.km) : 'u toku'}</b></div>)}</div>}
            <p className="drv-note">Vidiš samo svoje vožnje iz zadnjih 60 dana.</p>
        </>
    );
}

export default function DriverPage() {
    const q = useFleet('/me', 20000);
    const gps = useWebGps();
    const [view, setView] = useState('');
    const [cached, setCached] = useState(null);
    const [ended, setEnded] = useState(false);
    // bez mreže ekran pokaže zadnje poznato stanje, da se gorivo i kvar mogu upisati
    const me = q.data || cached;
    const queue = useQueue(me?.driver?.id, q.reload);
    const [dest, setDest] = useDestination(me?.shift?.id);

    useEffect(() => {
        const read = () => setView(window.location.hash.slice(1));
        read();
        try { setCached(JSON.parse(localStorage.getItem(CACHE))); } catch { /* prazno */ }
        window.addEventListener('hashchange', read);
        return () => window.removeEventListener('hashchange', read);
    }, []);
    useEffect(() => { if (q.data) try { localStorage.setItem(CACHE, JSON.stringify(q.data)); } catch { /* pun telefon */ } }, [q.data]);

    const logout = () => {
        if (me?.shift && !window.confirm('Smjena još traje. Odjaviti se svejedno?')) return;
        gps.stop();
        localStorage.removeItem(CACHE);
        setDest(null);
        clearAuthSession();
        window.location.href = '/auth/login';
    };

    if (!me) return <div className="drv">{q.error ? <><Banner tone="bad">{q.error}</Banner><Cta onClick={q.reload}>Pokušaj ponovo</Cta></> : <div className="ui-skeleton" style={{ height: 420 }} />}</div>;
    if (!me.driver) return <div className="drv"><h1>Stranica za vozače</h1><p>Ovaj nalog nije vozač. Vozača dodaješ u Vozni park, Vozači.</p><a className="drv-cta" href="/fleet/vozaci">Otvori vozače</a></div>;
    if (!me.notice.acknowledged) return <div className="drv"><Notice notice={me.notice} reload={q.reload} /></div>;

    const [name, arg] = view.split('-');
    const vehicleId = Number(arg) || me.shift?.vehicle_id;
    const screen = name === 'gorivo' && me.shift ? <FuelForm me={me} queue={queue} />
        : name === 'kvar' && vehicleId ? <DefectForm me={me} queue={queue} vehicleId={vehicleId} />
            : name === 'kraj' && me.shift ? <End me={me} reload={q.reload} gps={gps} queue={queue} onEnded={() => { setEnded(true); setDest(null); }} />
                : name === 'telefon' ? <Phone me={me} reload={q.reload} gps={gps} />
                    : name === 'voznje' ? <Drives />
                        : name === 'cilj' && me.shift ? <Destination onBack={home} onMap={() => go('mapa')} onPick={(p) => { setDest(p); home(); }} /> : null;
    if (screen) return <div className="drv">{screen}</div>;
    const notices = <>
        {q.error && <Banner tone="wait">{q.error} Gorivo i kvar možeš upisati, šalju se kasnije.</Banner>}
        {queue.items.map((x) => (x.error
            ? <div key={x.id} className="drv-banner" data-tone="bad" role="alert"><AlertTriangle size={20} aria-hidden="true" /><span style={{ flex: 1 }}>{x.kind === 'fuel' ? 'Gorivo' : 'Kvar'} nije upisan: {x.error}</span><button type="button" className="fl-linkbtn" onClick={() => queue.remove(x.id)}>Obriši</button></div>
            : <Banner key={x.id} tone="wait">Čeka slanje: {x.kind === 'fuel' ? `gorivo, ${fmtNum(x.body.liters, 1)} l` : x.body.description}</Banner>))}
    </>;
    if (me.shift) return <Shift me={me} gps={gps} dest={dest} setDest={setDest} picking={name === 'mapa'} notices={notices} logout={logout} />;
    return (
        <div className="drv">
            <div className="drv-top"><span className="drv-note">{me.driver.full_name}</span><button type="button" className="drv-back" style={{ margin: 0, padding: 0 }} onClick={logout}><LogOut size={16} aria-hidden="true" />Odjava</button></div>
            {notices}
            {ended && me.devices.some((d) => d.kind === 'traccar') && <><Banner icon={Check}>Smjena je završena.</Banner><a className="drv-cta light" href={traccarLink('action/stop')} onClick={() => setEnded(false)}>Isključi praćenje u Traccaru</a></>}
            <Start me={me} reload={q.reload} />
        </div>
    );
}
