'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Camera, Check, ChevronRight, CircleDot, Disc3, Fuel, Lightbulb, LogOut, Map as MapIcon, Play, Plus, Smartphone, Square, Truck, Wrench } from 'lucide-react';
import api from '@/lib/api';
import { clearAuthSession } from '@/lib/authStorage';
import { fmtDate, fmtNum, fmtTime, localYmd } from '@/lib/format';
import { Dl, duration, errText, km, parseNum, useFleet } from '@/components/Fleet/kit';
import { shrink, useQueue } from '@/components/Fleet/driverQueue';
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
const Cta = ({ icon: Icon, children, light, ...rest }) => <button type="button" className={`drv-cta${light ? ' light' : ''}`} {...rest}>{Icon && <Icon size={19} aria-hidden="true" />}{children}</button>;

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
            <div className="drv-bottom"><Cta icon={Check} onClick={save.run} disabled={save.busy}>Pročitao sam i razumijem</Cta></div>
        </>
    );
}

function Start({ me, reload }) {
    const free = (v) => !v.driver_name && !v.blocked_by && v.status === 'aktivno';
    const pick = me.vehicles.find((v) => v.id === me.last_vehicle_id && free(v)) || me.vehicles.find(free);
    const [vehicle, setVehicle] = useState(pick?.id ?? null);
    const [odo, setOdo] = useState(odoText(pick));
    const save = useSave(async () => {
        if (!vehicle) throw new Error('Izaberi kamion.');
        await api.post('/flota/shifts/start', { vehicle_id: vehicle, odometer_km: number(odo, 'kilometražu') });
        await reload();
    });
    const h = new Date().getHours();
    const why = (v) => (v.driver_name ? `Vozi ${v.driver_name} od ${fmtTime(v.shift_started)}` : v.blocked_by ? `Ne voziti: ${v.blocked_by}` : v.status === 'na_servisu' ? 'Na servisu' : v.status !== 'aktivno' ? 'Van upotrebe' : v.id === me.last_vehicle_id ? 'Zadnji put si vozio ovo vozilo' : 'Slobodan');
    const connected = me.devices.some((d) => d.kind === 'traccar');
    return (
        <>
            <h1>{h < 11 ? 'Dobro jutro' : h < 18 ? 'Dobar dan' : 'Dobro veče'}, {me.driver.full_name.split(' ')[0]}</h1><p>Izaberi kamion i kreni</p>
            {!connected && <button type="button" className="drv-banner" data-tone="wait" style={{ border: 0, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }} onClick={() => go('telefon')}><Smartphone size={20} aria-hidden="true" /><span style={{ flex: 1 }}>Telefon nije povezan. Poveži ga prije prve vožnje.</span><ChevronRight size={18} aria-hidden="true" /></button>}
            {me.vehicles.length === 0 && <div className="drv-card">Još nema vozila. Javi se voditelju.</div>}
            {me.vehicles.map((v) => (
                <button key={v.id} type="button" className="drv-pick" aria-pressed={vehicle === v.id} disabled={!free(v)} onClick={() => { setVehicle(v.id); setOdo(odoText(v)); }}>
                    <span><b>{v.name}, {v.plate}</b><small>{why(v)}</small></span>{vehicle === v.id && <Check size={20} aria-hidden="true" />}
                </button>
            ))}
            <Num label="Kilometraža na brojčaniku" unit="km" value={odo} onChange={setOdo} />
            <div className="drv-card"><div className="drv-top"><span>Gume, svjetla, kočnice, ulje</span><b>pregledaj prije polaska</b></div>{vehicle && <button type="button" className="fl-linkbtn" style={{ minHeight: 40 }} onClick={() => go(`kvar-${vehicle}`)}>Nešto nije u redu</button>}</div>
            {save.error}
            <div className="drv-bottom">
                <Cta icon={Play} onClick={save.run} disabled={save.busy || !vehicle}>{save.busy ? 'Započinjem…' : 'Započni smjenu'}</Cta>
                <div className="drv-two"><Cta light icon={MapIcon} onClick={() => go('voznje')}>Moje vožnje</Cta><Cta light icon={Smartphone} onClick={() => go('telefon')}>Telefon</Cta></div>
            </div>
        </>
    );
}

const traccarLink = (action) => (/android/i.test(navigator.userAgent) ? `intent://${action}#Intent;scheme=org.traccar.client;package=org.traccar.client;end` : `org.traccar.client://${action}`);
const recent = (d) => d && Date.now() - new Date(d) < 3 * 60e3;

function Shift({ me, gps }) {
    const { shift, live } = me;
    const ok = gps.on || recent(live?.last_point);
    const open = me.defects.filter((d) => d.status !== 'rijesen');
    const traccar = me.devices.find((d) => d.kind === 'traccar');
    const min = Math.max(0, Math.floor((Date.now() - new Date(shift.started_at)) / 60e3));
    const fresh = traccar && min < 3 && !live?.last_point;
    return (
        <>
            <div className="drv-black">
                <div className="drv-top"><span>{shift.name}, {shift.plate}</span><span className="drv-gps" data-ok={Boolean(ok || fresh)}><i />{ok ? 'GPS radi' : fresh ? 'čekam GPS' : 'nema GPS'}</span></div>
                <strong>{Math.floor(min / 60)}:{String(min % 60).padStart(2, '0')}</strong>
                <span>u smjeni od {fmtTime(shift.started_at)}</span>
                <div><div><b>{km(live?.km ?? 0)}</b>do sada</div><div><b>{live?.stops ?? 0}</b>stajanja</div></div>
            </div>
            {!ok && traccar && <a className="drv-cta light" href={traccarLink('action/start')}><Play size={19} aria-hidden="true" />Pokreni praćenje</a>}
            {!ok && !traccar && !gps.on && <Banner tone="bad">Vožnja se ne bilježi. Otvori „Moj telefon“ i poveži ga.</Banner>}
            {gps.on && <Banner tone="bad">Drži ovu stranicu otvorenu i ekran upaljen. Kad zaključaš telefon, praćenje staje.</Banner>}
            <div className="drv-tiles">
                {[['Sipao gorivo', Fuel, 'gorivo'], ['Prijavi kvar', AlertTriangle, 'kvar'], ['Moje vožnje', MapIcon, 'voznje'], ['Moj telefon', Smartphone, 'telefon']].map(([label, Icon, view]) => <button key={view} type="button" onClick={() => go(view)}><span><Icon size={20} aria-hidden="true" /></span>{label}</button>)}
            </div>
            {open.length > 0 && <div className="drv-card">{open.map((d) => <div key={d.id}><b>{d.description}:</b> {d.order_status === 'u_radu' ? 'popravlja se' : d.order_status === 'ceka_dijelove' ? 'čeka dijelove' : `prijava primljena${d.planned_on ? `, gleda se ${fmtDate(d.planned_on)}` : ''}`}</div>)}</div>}
            <div className="drv-bottom"><Cta light icon={Square} onClick={() => go('kraj')}>Završi smjenu</Cta></div>
        </>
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
            <PhotoField label="Slikaj račun" photo={f.photo} onChange={(photo) => set({ photo })} />
            <p className="drv-note">Radi i bez interneta. Pošalje se samo kad se mreža vrati.</p>
            {save.error}
            <div className="drv-bottom"><Cta icon={Check} onClick={save.run} disabled={save.busy}>Sačuvaj</Cta></div>
        </>
    );
}

function DefectForm({ me, queue, vehicleId }) {
    const v = me.vehicles.find((x) => x.id === vehicleId);
    const [f, setF] = useState({ category: 'ostalo', description: '', severity: 'nisko', photo: null });
    const set = (patch) => setF((x) => ({ ...x, ...patch }));
    const [id] = useState(uuid);
    const save = useSave(async () => {
        if (!f.description.trim()) throw new Error('Opiši kratko šta ne valja.');
        await queue.add('defects', { client_uuid: id, vehicle_id: vehicleId, category: f.category, description: f.description.trim(), severity: f.severity }, f.photo);
        home();
    });
    return (
        <>
            <Back /><h1>Šta ne valja?</h1><p>{v ? `${v.name}, ${v.plate}` : ''}</p>
            <div className="drv-kinds" role="group" aria-label="Šta ne valja">{KINDS.map(([k, label, Icon]) => <button key={k} type="button" aria-pressed={f.category === k} onClick={() => set({ category: k })}><Icon size={22} aria-hidden="true" />{label}</button>)}</div>
            <label className="drv-field">Opiši kratko<textarea rows={3} maxLength={1000} value={f.description} onChange={(e) => set({ description: e.target.value })} /></label>
            <PhotoField label="Slikaj" photo={f.photo} onChange={(photo) => set({ photo })} />
            <Chips label="Može li se voziti?" value={f.severity} onChange={(severity) => set({ severity })} options={[['nisko', 'Može'], ['srednje', 'Uskoro'], ['ne_voziti', 'Ne može']]} />
            {save.error}
            <div className="drv-bottom"><Cta icon={Check} onClick={save.run} disabled={save.busy}>Pošalji</Cta></div>
        </>
    );
}

function End({ me, reload, gps, queue, onEnded }) {
    const { shift } = me;
    const q = useFleet(`/shifts/${shift.id}`);
    const [odo, setOdo] = useState('');
    const [note, setNote] = useState('');
    const s = q.data;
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
    const liters = (s?.fuel || []).filter((f) => f.kind === 'gorivo').reduce((a, f) => a + f.liters, 0);
    return (
        <>
            <Back /><h1>Kraj smjene</h1><p>{shift.name}, od {fmtTime(shift.started_at)}</p>
            <Num label="Kilometraža na brojčaniku" unit="km" value={odo} onChange={setOdo} />
            <div className="drv-card"><Dl rows={[['Na početku', km(shift.start_odometer_km)], ['Pređeno', driven !== null ? km(driven) : s && km(s.km)], ['U vožnji', s && duration(s.moving_s)], ['Stajanje', s && duration(s.stopped_s)], ['Prosjek u vožnji', s?.avg_moving_kmh ? `${fmtNum(s.avg_moving_kmh)} km/h` : null], ['Sipano', s && `${fmtNum(liters, 1)} l`]]} /></div>
            <label className="drv-field">Napomena<textarea rows={3} placeholder="Ako ima šta da se zna" value={note} onChange={(e) => setNote(e.target.value)} /></label>
            {queue.items.length > 0 && <Banner tone="wait">Još nije poslano: {queue.items.length}. Pošalji prije kraja ako možeš.</Banner>}
            <p className="drv-note">Poslije ovoga se lokacija više ne bilježi.</p>
            {save.error}
            <div className="drv-bottom"><Cta icon={Check} onClick={save.run} disabled={save.busy}>{save.busy ? 'Završavam…' : 'Završi smjenu'}</Cta></div>
        </>
    );
}

function Phone({ me, reload, gps }) {
    const [link, setLink] = useState('');
    const traccar = me.devices.find((d) => d.kind === 'traccar');
    const android = /android/i.test(navigator.userAgent);
    const save = useSave(async () => {
        if (traccar && !window.confirm('Telefon je već povezan. Povezati ponovo?')) return;
        const { token } = (await api.post('/flota/devices', { kind: 'traccar', label: android ? 'Android' : 'iPhone' })).data.data;
        const p = new URLSearchParams({ url: new URL(`${api.defaults.baseURL}/flota/ingest/traccar`, window.location.origin).href, id: token, accuracy: 'highest', interval: '5', distance: '0', angle: '15', heartbeat: '60', buffer: 'true', stop_detection: 'true', wakelock: 'true' });
        setLink(traccarLink(`config?${p}`));
        reload();
    });
    const steps = [
        ['Instaliraj Traccar Client', <>Besplatna aplikacija. Ona šalje lokaciju i kad je ekran zaključan. <a className="dp-link" target="_blank" rel="noreferrer" href={android ? 'https://play.google.com/store/apps/details?id=org.traccar.client' : 'https://apps.apple.com/app/traccar-client/id843156974'}>Otvori prodavnicu</a></>, traccar?.last_seen_at],
        ['Poveži sa Milkusom', 'Dodirni „Poveži“ dole, pa potvrdi u aplikaciji.', traccar?.last_seen_at],
        ['Dozvoli lokaciju „Uvijek“', 'Inače staje kad zaključaš telefon.'],
        ['Isključi štednju baterije', android ? 'Postavke, Aplikacije, Traccar Client, Baterija: Bez ograničenja.' : 'Postavke, Baterija: isključi režim niske potrošnje dok voziš.'],
    ];
    const seen = traccar?.last_seen_at;
    const battery = traccar?.last_battery;
    return (
        <>
            <Back /><h1>Moj telefon</h1><p>Radi se samo jednom</p>
            {steps.map(([title, text, done], i) => <div key={title} className="drv-step" data-done={done || undefined}><i>{done ? <Check size={17} aria-hidden="true" /> : i + 1}</i><span><b>{title}</b><small>{text}</small></span></div>)}
            {traccar && (recent(seen) ? <Banner icon={Check}>Telefon povezan, zadnji signal u {fmtTime(seen)}{battery !== null ? `, baterija ${battery} %` : ''}</Banner>
                : <Banner tone="wait">{seen ? `Zadnji signal ${fmtDate(seen)} u ${fmtTime(seen)}. U aplikaciji uključi praćenje.` : 'Čekam prvi signal. Otvori aplikaciju i uključi praćenje.'}</Banner>)}
            {save.error}
            <div className="drv-bottom">
                {link ? <a className="drv-cta" href={link}><Smartphone size={19} aria-hidden="true" />Otvori Traccar i potvrdi</a> : <Cta icon={Smartphone} onClick={save.run} disabled={save.busy}>{traccar ? 'Poveži ponovo' : 'Poveži'}</Cta>}
                {traccar && <div className="drv-two"><a className="drv-cta light" href={traccarLink('action/start')}>Uključi</a><a className="drv-cta light" href={traccarLink('action/stop')}>Isključi</a></div>}
                {me.shift && !traccar && (gps.on ? <Cta light onClick={gps.stop}>Zaustavi praćenje</Cta> : <Cta light onClick={gps.start}>Prati bez aplikacije</Cta>)}
                {gps.error && <Banner tone="bad">{gps.error}</Banner>}
                {gps.on && <Banner tone="bad">Radi samo dok je ova stranica otvorena i ekran upaljen.</Banner>}
            </div>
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
            : name === 'kraj' && me.shift ? <End me={me} reload={q.reload} gps={gps} queue={queue} onEnded={() => setEnded(true)} />
                : name === 'telefon' ? <Phone me={me} reload={q.reload} gps={gps} />
                    : name === 'voznje' ? <Drives /> : null;
    if (screen) return <div className="drv">{screen}</div>;
    return (
        <div className="drv">
            <div className="drv-top"><span className="drv-note">{me.driver.full_name}</span><button type="button" className="drv-back" style={{ margin: 0, padding: 0 }} onClick={logout}><LogOut size={16} aria-hidden="true" />Odjava</button></div>
            {q.error && <Banner tone="wait">{q.error} Gorivo i kvar možeš upisati, šalju se kasnije.</Banner>}
            {queue.items.map((x) => (x.error
                ? <div key={x.id} className="drv-banner" data-tone="bad" role="alert"><AlertTriangle size={20} aria-hidden="true" /><span style={{ flex: 1 }}>{x.kind === 'fuel' ? 'Gorivo' : 'Kvar'} nije upisan: {x.error}</span><button type="button" className="fl-linkbtn" onClick={() => queue.remove(x.id)}>Obriši</button></div>
                : <Banner key={x.id} tone="wait">Čeka slanje: {x.kind === 'fuel' ? `gorivo, ${fmtNum(x.body.liters, 1)} l` : x.body.description}</Banner>))}
            {ended && !me.shift && me.devices.some((d) => d.kind === 'traccar') && <><Banner icon={Check}>Smjena je završena.</Banner><a className="drv-cta light" href={traccarLink('action/stop')} onClick={() => setEnded(false)}>Isključi praćenje u Traccaru</a></>}
            {me.shift ? <Shift me={me} gps={gps} /> : <Start me={me} reload={q.reload} />}
        </div>
    );
}
