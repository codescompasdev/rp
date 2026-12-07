'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Pencil, Plus, X } from 'lucide-react';
import api from '@/lib/api';
import { getCurrentRole } from '@/lib/userRole';
import { getActiveCompanyId, getAuthUser } from '@/lib/authStorage';
import { fmtLongDate, fmtNum, fmtTime, localYmd } from '@/lib/format';
import { visibleNavGroups } from '@/components/Layout/navConfig';

/* Kartice početne: svaka sama učitava svoje (stvarne) podatke. */
const CARDS = {
    vaga: { title: 'Vaga uživo', roles: ['owner', 'worker'] },
    danas: { title: 'Danas na lokaciji', roles: ['owner', 'worker'] },
    krug: { title: 'Vozila u krugu', roles: ['owner', 'worker'] },
    najave: { title: 'Najave za danas', roles: ['owner', 'worker'] },
    stanje: { title: 'Najviše na stanju', roles: ['owner'] },
    aktivnost: { title: 'Aktivnost tima', roles: ['owner'], adminOnly: true },
};
const SIZES = { S: 4, M: 6, L: 8 };
const DEFAULT_LAYOUT = {
    owner: [['vaga', 'S'], ['danas', 'L'], ['krug', 'L'], ['najave', 'S'], ['stanje', 'M'], ['aktivnost', 'M']],
    worker: [['vaga', 'S'], ['danas', 'L'], ['krug', 'L'], ['najave', 'S']],
};
const CLOSED = new Set(['zatvoren', 'otkazan', 'storniran']);

function greeting() {
    const h = new Date().getHours();
    if (h < 11) return 'Dobro jutro';
    if (h < 18) return 'Dobar dan';
    return 'Dobro veče';
}

const layoutKey = (user) => `home-layout:${user?.id || 'anon'}`;

function readLayout(user, role) {
    try {
        const saved = JSON.parse(localStorage.getItem(layoutKey(user)) || 'null');
        if (saved && Array.isArray(saved.cards)) return saved;
    } catch {}
    return { cards: DEFAULT_LAYOUT[role].map(([id, size]) => ({ id, size })), hiddenApps: [] };
}

const tons = (kg) => `${fmtNum(Number(kg || 0) / 1000, 1)} t`;

/* ------------------------------------------------------------------ kartice */

function useLoad(loader, intervalMs) {
    const [state, setState] = useState({ loading: true, error: '', data: null });
    useEffect(() => {
        let cancelled = false;
        const run = () => loader()
            .then((data) => { if (!cancelled) setState({ loading: false, error: '', data }); })
            .catch(() => { if (!cancelled) setState((prev) => ({ ...prev, loading: false, error: 'Podaci trenutno nisu dostupni.' })); });
        run();
        const timer = intervalMs ? setInterval(run, intervalMs) : null;
        return () => { cancelled = true; if (timer) clearInterval(timer); };
    }, [loader, intervalMs]);
    return state;
}

function CardState({ state, children }) {
    if (state.loading) return <div className="ui-skeleton" style={{ height: 120 }} />;
    if (state.error) return <div className="muted">{state.error}</div>;
    return children(state.data);
}

const loadScale = () => api.get('/gate/scale/live').then((res) => res?.data?.data || {});
function ScaleCard() {
    const state = useLoad(loadScale, 2000);
    return (
        <CardState state={state}>
            {(d) => (
                <div className="hc-scale">
                    <div className="hc-scale-status"><span data-on={Boolean(d.signalAvailable)} />{d.signalAvailable ? 'Signal aktivan' : (d.message || 'Nema signala')}</div>
                    <div className="hc-scale-value">{d.signalAvailable ? fmtNum(d.liveWeight) : '—'}<small>kg</small></div>
                    <Link href="/gate" className="hc-scale-link">Otvori vaganje →</Link>
                </div>
            )}
        </CardState>
    );
}

const loadToday = () => {
    const today = localYmd();
    return api.get('/gate/tickets', { params: { dateFrom: today, dateTo: today, limit: 2000 } }).then((res) => {
        const rows = (res?.data?.data || []).filter((t) => String(t.status || '').toLowerCase() === 'zatvoren');
        const sum = (type, key) => rows.filter((t) => t.type === type).reduce((s, t) => s + Number(t[key] || 0), 0);
        const pos = rows.filter((t) => t.type === 'POS');
        return {
            inKg: sum('IN', 'net'), outKg: sum('OUT', 'net'),
            inCount: rows.filter((t) => t.type === 'IN').length, outCount: rows.filter((t) => t.type === 'OUT').length,
            posKm: sum('POS', 'total'), posCount: new Set(pos.map((t) => t.slipGroupId || t.id)).size,
        };
    });
};
function TodayCard() {
    const state = useLoad(loadToday, 30000);
    return (
        <CardState state={state}>
            {(d) => (
                <div className="hc-metrics">
                    <div><span>Ulaz preko vage</span><b style={{ color: 'var(--primary-ink)' }}>{tons(d.inKg)}</b><small>{d.inCount} vaganja</small></div>
                    <div><span>Izlaz preko vage</span><b style={{ color: '#a4500f' }}>{tons(d.outKg)}</b><small>{d.outCount} vaganja</small></div>
                    <div><span>Isplaćeno za otkup</span><b>{fmtNum(d.posKm)} KM</b><small>{d.posCount} otkupa</small></div>
                </div>
            )}
        </CardState>
    );
}

const STAGES = [
    { label: 'Na kapiji', match: (t) => !(Number(t.gross) > 0) && !(Number(t.tare) > 0) },
    { label: 'Čeka 2. mjerenje', match: (t) => (Number(t.gross) > 0) !== (Number(t.tare) > 0) },
    { label: 'Čeka zatvaranje', match: (t) => Number(t.gross) > 0 && Number(t.tare) > 0 },
];
const DIR = { IN: ['Ulaz', '#eaf0ff', '#1e46b8'], OUT: ['Izlaz', '#fdf0e6', '#a4500f'], AUTO: ['Auto', '#f1f1ee', '#4a4f57'] };
const loadYard = () => api.get('/gate/tickets', { params: { limit: 300 } }).then((res) => (res?.data?.data || [])
    .filter((t) => DIR[t.type] && !CLOSED.has(String(t.status || '').toLowerCase())));
function YardCard() {
    const state = useLoad(loadYard, 15000);
    return (
        <CardState state={state}>
            {(rows) => (rows.length === 0 ? <div className="muted">Nema vozila u krugu.</div> : (
                <div className="hc-flow">
                    {STAGES.map((stage) => {
                        const items = rows.filter(stage.match);
                        return (
                            <div key={stage.label} className="hc-flow-col">
                                <div className="hc-flow-head"><span>{stage.label}</span><span>{items.length}</span></div>
                                {items.slice(0, 3).map((t) => (
                                    <Link key={t.id} href="/gate" className="hc-flow-item">
                                        <b>{t.plate || t.code}</b>
                                        <span className="muted">{t.supplier?.name || t.driver || '—'}</span>
                                        <span className="hc-pill" style={{ background: DIR[t.type][1], color: DIR[t.type][2] }}>{DIR[t.type][0]}</span>
                                    </Link>
                                ))}
                                {items.length > 3 && <div className="muted" style={{ fontSize: 12.5 }}>+{items.length - 3} još</div>}
                            </div>
                        );
                    })}
                </div>
            ))}
        </CardState>
    );
}

const loadAnnouncements = () => api.get('/gate/announcements').then((res) => {
    const today = localYmd();
    return (res?.data?.data || [])
        .filter((a) => localYmd(new Date(a.expectedDate)) === today && a.status === 'Najavljeno')
        .sort((a, b) => new Date(a.expectedDate) - new Date(b.expectedDate));
});
function AnnouncementsCard() {
    const state = useLoad(loadAnnouncements, 60000);
    return (
        <CardState state={state}>
            {(rows) => (rows.length === 0 ? <div className="muted">Nema najava za danas.</div> : (
                <div className="hc-list">
                    {rows.slice(0, 5).map((a) => (
                        <div key={a.id} className="hc-list-row">
                            <span style={{ minWidth: 0 }}><b>{a.supplier?.name || '—'}</b><span className="muted">{a.material?.name || ''}{a.truck ? ` · ${a.truck}` : ''}</span></span>
                            <span className="num">{tons(a.expectedKg)}</span>
                        </div>
                    ))}
                    <Link href="/gate/announcements" className="hc-more">Sve najave →</Link>
                </div>
            ))}
        </CardState>
    );
}

const loadStock = () => {
    const today = localYmd();
    return api.get('/reports/overview', { params: { from: today, to: today } }).then((res) => res?.data?.data?.topStock || []);
};
function StockCard() {
    const state = useLoad(loadStock, 0);
    return (
        <CardState state={state}>
            {(rows) => {
                const top = rows.slice(0, 5);
                const max = Math.max(1, ...top.map((r) => Number(r.kg || 0)));
                return top.length === 0 ? <div className="muted">Nema stanja.</div> : (
                    <div className="hc-bars">
                        {top.map((r) => (
                            <div key={r.key}>
                                <div className="hc-bar-head"><span>{String(r.label || '').split(' · ').pop()}</span><b className="num">{tons(r.kg)}</b></div>
                                <div className="hc-bar"><i style={{ width: `${Math.max(2, Number(r.kg || 0) / max * 100)}%` }} /></div>
                            </div>
                        ))}
                        <Link href="/inventory" className="hc-more">Skladište →</Link>
                    </div>
                );
            }}
        </CardState>
    );
}

const loadActivity = () => {
    const today = localYmd();
    return api.get('/audit-logs', { params: { dateFrom: today, dateTo: today, limit: 6 } }).then((res) => res?.data?.data || []);
};
function ActivityCard() {
    const state = useLoad(loadActivity, 30000);
    return (
        <CardState state={state}>
            {(rows) => (rows.length === 0 ? <div className="muted">Danas još nema radnji.</div> : (
                <div className="hc-list">
                    {rows.map((r) => (
                        <div key={r.id} className="hc-list-row">
                            <span style={{ minWidth: 0 }}><b>{r.userName || 'Nepoznat'}</b><span className="muted">{r.action}{r.entity ? ` · ${r.entity}` : ''}</span></span>
                            <span className="muted num" style={{ color: r.status >= 400 ? 'var(--danger-ink)' : undefined }}>{fmtTime(r.createdAt)}</span>
                        </div>
                    ))}
                    <Link href="/system/logs" className="hc-more">Dnevnik radnji →</Link>
                </div>
            ))}
        </CardState>
    );
}

const CARD_BODY = { vaga: ScaleCard, danas: TodayCard, krug: YardCard, najave: AnnouncementsCard, stanje: StockCard, aktivnost: ActivityCard };

/* ------------------------------------------------------------------ stranica */

export default function Home() {
    const [role, setRole] = useState(null);
    const [user, setUser] = useState(null);
    const [layout, setLayout] = useState(null);
    const [editing, setEditing] = useState(false);
    const [locationName, setLocationName] = useState('');

    useEffect(() => {
        const r = getCurrentRole();
        const u = getAuthUser();
        setRole(r);
        setUser(u);
        setLayout(readLayout(u, r));
        const activeId = getActiveCompanyId();
        api.get('/locations').then((res) => {
            const loc = (res?.data?.data || []).find((l) => l.id === activeId);
            setLocationName(loc?.name || '');
        }).catch(() => {});
    }, []);

    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    const allowed = useCallback((id) => CARDS[id] && role && CARDS[id].roles.includes(role) && (!CARDS[id].adminOnly || isAdmin), [role, isAdmin]);

    const save = (next) => {
        setLayout(next);
        try { localStorage.setItem(layoutKey(user), JSON.stringify(next)); } catch {}
    };
    const update = (fn) => save({ ...layout, cards: fn(layout.cards) });
    const move = (i, dir) => update((cards) => {
        const next = [...cards];
        const j = i + dir;
        if (j < 0 || j >= next.length) return cards;
        [next[i], next[j]] = [next[j], next[i]];
        return next;
    });
    const toggleApp = (id) => {
        const hidden = new Set(layout.hiddenApps || []);
        if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
        save({ ...layout, hiddenApps: [...hidden] });
    };

    const apps = useMemo(() => (role ? visibleNavGroups(role) : []), [role]);
    if (!role || !layout) return <div className="ui-page"><div className="ui-skeleton" style={{ height: 320 }} /></div>;

    const hidden = new Set(layout.hiddenApps || []);
    const cards = layout.cards.filter((c) => allowed(c.id));
    const missing = Object.keys(CARDS).filter((id) => allowed(id) && !cards.some((c) => c.id === id));
    const firstName = String(user?.name || '').split(' ')[0];

    return (
        <div className="ui-page home">
            <div className="ui-page-header">
                <div>
                    <div className="home-date">{fmtLongDate(new Date())}{locationName ? ` · ${locationName}` : ''}</div>
                    <h1 className="home-title">{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
                </div>
                <div className="ui-page-actions">
                    {editing ? (
                        <button type="button" className="ui-btn primary" onClick={() => setEditing(false)}><Check size={16} />Gotovo</button>
                    ) : (
                        <>
                            <button type="button" className="ui-btn" onClick={() => setEditing(true)}><Pencil size={15} />Uredi početnu</button>
                            <Link href="/gate" className="ui-btn primary"><Plus size={16} />Novo vaganje</Link>
                        </>
                    )}
                </div>
            </div>

            {editing && (
                <div className="home-edit-note">Sakrij aplikacije koje ne koristiš, poredaj kartice strelicama i biraj im veličinu S / M / L. Izgled se čuva samo za tvoj nalog.</div>
            )}

            <section aria-labelledby="apps-h">
                <h2 id="apps-h" className="home-h2">Aplikacije</h2>
                <div className="home-apps">
                    {apps.filter((a) => editing || !hidden.has(a.id)).map((app) => {
                        const Icon = app.icon;
                        const isHidden = hidden.has(app.id);
                        const body = (
                            <>
                                <span className="app-icon" style={{ width: 48, height: 48, borderRadius: 14, background: app.bg, color: app.fg }} aria-hidden="true"><Icon size={22} strokeWidth={1.8} /></span>
                                <span className="home-app-name">{app.title}</span>
                                <span className="home-app-sub">{app.items.map((i) => i.name).join(' · ')}</span>
                            </>
                        );
                        return editing ? (
                            <button key={app.id} type="button" className="home-app" data-editing="true" data-hidden={isHidden} onClick={() => toggleApp(app.id)} aria-pressed={!isHidden} aria-label={`${app.title}: ${isHidden ? 'prikaži' : 'sakrij'}`}>
                                {body}
                                <span className="home-app-toggle">{isHidden ? <EyeOff size={14} /> : <Eye size={14} />}</span>
                            </button>
                        ) : (
                            <Link key={app.id} href={app.items[0].path} className="home-app">{body}</Link>
                        );
                    })}
                </div>
            </section>

            <section aria-labelledby="cards-h">
                <h2 id="cards-h" className="home-h2">Moje kartice</h2>
                <div className="home-cards">
                    {cards.map((card, i) => {
                        const Body = CARD_BODY[card.id];
                        const dark = card.id === 'vaga';
                        return (
                            <article key={card.id} className="home-card" data-dark={dark} data-editing={editing} style={{ '--span': SIZES[card.size] || 6 }}>
                                <header className="home-card-head">
                                    <h3>{CARDS[card.id].title}</h3>
                                    {editing && (
                                        <div className="home-card-tools">
                                            <div className="home-sizes" role="radiogroup" aria-label="Veličina kartice">
                                                {Object.keys(SIZES).map((s) => (
                                                    <button key={s} type="button" role="radio" aria-checked={card.size === s} onClick={() => update((cs) => cs.map((c) => (c.id === card.id ? { ...c, size: s } : c)))}>{s}</button>
                                                ))}
                                            </div>
                                            <button type="button" aria-label="Pomjeri gore" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp size={14} /></button>
                                            <button type="button" aria-label="Pomjeri dolje" onClick={() => move(i, 1)} disabled={i === cards.length - 1}><ArrowDown size={14} /></button>
                                            <button type="button" aria-label="Ukloni karticu" onClick={() => update((cs) => cs.filter((c) => c.id !== card.id))}><X size={14} /></button>
                                        </div>
                                    )}
                                </header>
                                <Body />
                            </article>
                        );
                    })}
                    {editing && missing.map((id) => (
                        <button key={id} type="button" className="home-card-add" onClick={() => update((cs) => [...cs, { id, size: 'M' }])}>
                            <Plus size={18} />Dodaj: {CARDS[id].title}
                        </button>
                    ))}
                </div>
            </section>

            <style>{`
                .home-date { font-size: 13px; font-weight: 500; color: var(--text-3); }
                .home-title { margin-top: 6px; font-size: 34px; line-height: 1.1; }
                .home-h2 { font-size: 15px; font-weight: 600; margin-bottom: 14px; }
                .home-edit-note { padding: 12px 16px; border-radius: 12px; background: var(--primary-50); color: var(--primary-ink); font-size: 13.5px; font-weight: 500; }
                .home-apps { display: grid; grid-template-columns: repeat(auto-fill, minmax(176px, 1fr)); gap: 14px; }
                .home-app { position: relative; display: flex; flex-direction: column; gap: 12px; min-height: 140px; padding: 16px; border-radius: 16px; background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow-xs); text-align: left; transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease; }
                a.home-app:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); border-color: #dcdcd7; }
                .home-app[data-editing='true'] { border: 1.5px dashed #bfc3ca; box-shadow: none; }
                .home-app[data-hidden='true'] { opacity: .45; }
                .home-app-name { font-weight: 600; font-size: 14.5px; color: var(--text); }
                .home-app-sub { font-size: 12.5px; color: var(--text-3); margin-top: -8px; }
                .home-app-toggle { position: absolute; top: 12px; right: 12px; width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; background: var(--surface); border: 1px solid var(--border-strong); color: var(--text-2); }
                .home-cards { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 16px; }
                .home-card { grid-column: span var(--span); background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 20px 22px; box-shadow: var(--shadow-xs); min-width: 0; display: flex; flex-direction: column; gap: 14px; }
                .home-card[data-editing='true'] { border: 1.5px dashed #bfc3ca; box-shadow: none; }
                .home-card[data-dark='true'] { background: var(--ink); border-color: var(--ink); color: #fff; }
                .home-card[data-dark='true'] h3 { color: #b4b9c0; }
                .home-card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 24px; }
                .home-card-head h3 { font-size: 15px; font-weight: 600; }
                .home-card-tools { display: flex; gap: 4px; align-items: center; }
                .home-card-tools > button { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 8px; border: 1px solid var(--border-strong); background: var(--surface); color: var(--text-2); padding: 0; }
                .home-sizes { display: flex; padding: 2px; border-radius: 8px; background: #ededea; margin-right: 4px; }
                .home-sizes button { height: 24px; padding: 0 8px; border: 0; border-radius: 6px; background: transparent; font-size: 12px; font-weight: 600; color: #5b6068; }
                .home-sizes button[aria-checked='true'] { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(15,18,24,.12); }
                .home-card-add { grid-column: span 4; min-height: 140px; border: 1.5px dashed #cfcfca; border-radius: 16px; background: transparent; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: var(--text-3); font-weight: 500; }
                .hc-scale { display: flex; flex-direction: column; gap: 14px; }
                .hc-scale-status { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #b4b9c0; }
                .hc-scale-status span { width: 8px; height: 8px; border-radius: 50%; background: #8a9099; }
                .hc-scale-status span[data-on='true'] { background: #22c55e; box-shadow: 0 0 0 4px rgba(34,197,94,.18); }
                .hc-scale-value { font: 600 56px/1 var(--font-display); letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
                .hc-scale-value small { font-size: 20px; color: #8a9099; margin-left: 8px; letter-spacing: 0; }
                .hc-scale-link { align-self: flex-start; display: inline-flex; align-items: center; height: 38px; padding: 0 14px; border-radius: 10px; background: #fff; color: var(--ink); font-weight: 600; }
                .hc-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
                .hc-metrics div { display: flex; flex-direction: column; gap: 4px; }
                .hc-metrics span { font-size: 13px; color: var(--text-3); }
                .hc-metrics b { font: 600 28px/1.1 var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .hc-metrics small { font-size: 12.5px; color: var(--text-3); }
                .hc-flow { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
                .hc-flow-col { background: #f7f7f5; border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
                .hc-flow-head { display: flex; justify-content: space-between; font-size: 12.5px; font-weight: 600; color: var(--text-2); }
                .hc-flow-item { display: flex; flex-direction: column; gap: 2px; padding: 10px; border-radius: 10px; background: var(--surface); border: 1px solid var(--border); font-size: 12.5px; min-width: 0; }
                .hc-flow-item b { font-size: 13.5px; font-variant-numeric: tabular-nums; }
                .hc-flow-item .muted { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .hc-pill { align-self: flex-start; margin-top: 4px; height: 20px; padding: 0 7px; border-radius: 999px; font-size: 11px; font-weight: 500; display: inline-flex; align-items: center; }
                .hc-list { display: flex; flex-direction: column; }
                .hc-list-row { display: flex; justify-content: space-between; gap: 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--border-soft); font-size: 13.5px; }
                .hc-list-row > span:first-child { display: flex; flex-direction: column; }
                .hc-list-row .muted { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .hc-more { margin-top: 10px; font-size: 13px; font-weight: 500; color: var(--primary); }
                .hc-bars { display: flex; flex-direction: column; gap: 12px; }
                .hc-bar-head { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 6px; }
                .hc-bar { height: 6px; border-radius: 999px; background: var(--border-soft); overflow: hidden; }
                .hc-bar i { display: block; height: 100%; border-radius: 999px; background: var(--ink); }
                @media (max-width: 1100px) { .home-card, .home-card-add { grid-column: span 12; } }
                @media (max-width: 640px) { .hc-metrics, .hc-flow { grid-template-columns: minmax(0, 1fr); } .home-title { font-size: 26px; } }
            `}</style>
        </div>
    );
}
