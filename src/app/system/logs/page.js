'use client';

import { useEffect, useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import PageHeader from '@/components/UI/PageHeader';
import Button from '@/components/UI/Button';
import Alert from '@/components/UI/Alert';
import EmptyState from '@/components/UI/EmptyState';
import { Badge } from '@/components/UI/Badge';
import api from '@/lib/api';
import { getAuthUser } from '@/lib/authStorage';
import { fmtDateTime, fmtNum, fmtTime, localYmd } from '@/lib/format';
import { normalizeApiList } from '@/lib/materialsAdapter';
import { auditDetails, auditSummary, deviceText, errorText } from '@/lib/auditFormat';
import Select from '@/components/UI/Select';
import { revealOnPhone } from '@/lib/revealOnPhone';

const isLogin = (row) => row.path === '/auth/login' || row.path === '/auth/pin-login';

export default function AuditLogPage() {
    const [allowed, setAllowed] = useState(null);
    const [filters, setFilters] = useState(() => ({ dateFrom: localYmd(), dateTo: localYmd(), userId: '', search: '', failed: false }));
    const [rows, setRows] = useState([]);
    const [names, setNames] = useState({});
    const [users, setUsers] = useState([]);
    const [locations, setLocations] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [openRow, setOpenRow] = useState(null);

    const load = async (f = filters) => {
        setLoading(true);
        setError('');
        try {
            const res = await api.get('/audit-logs', {
                params: {
                    dateFrom: f.dateFrom || undefined,
                    dateTo: f.dateTo || undefined,
                    userId: f.userId || undefined,
                    search: f.search.trim() || undefined,
                    failed: f.failed ? '1' : undefined,
                    limit: 1000,
                },
            });
            setRows(normalizeApiList(res));
            setNames(res?.data?.names || {});
        } catch (err) {
            setError(err?.response?.data?.error || 'Neuspjelo učitavanje dnevnika.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        const ok = String(getAuthUser()?.role || '').toLowerCase() === 'admin';
        setAllowed(ok);
        if (!ok) { setLoading(false); return; }
        load();
        api.get('/auth/users').then((res) => setUsers(normalizeApiList(res))).catch(() => setUsers([]));
        api.get('/locations').then((res) => setLocations(normalizeApiList(res))).catch(() => setLocations([]));
    }, []);

    const locationName = useMemo(() => Object.fromEntries(locations.map((l) => [l.id, l.name])), [locations]);
    const failedCount = rows.filter((r) => r.status >= 400).length;
    const setFilter = (patch) => setFilters((prev) => ({ ...prev, ...patch }));

    if (allowed === null) return <div className="ui-page"><PageHeader title="Dnevnik radnji" subtitle="Učitavanje..." /></div>;
    if (!allowed) {
        return (
            <div className="ui-page">
                <PageHeader title="Dnevnik radnji" />
                <Alert tone="warning">Dnevnik radnji vidi samo admin.</Alert>
            </div>
        );
    }

    const current = rows.find((r) => r.id === openRow?.id) || rows[0] || null;
    const hours = Array.from({ length: 24 }, (_, h) => rows.filter((r) => new Date(r.createdAt).getHours() === h).length);
    const maxHour = Math.max(1, ...hours);
    const initialsOf = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
    const detail = current ? auditDetails(current, names) : { items: [], isEdit: false };

    return (
        <div className="ui-page">
            <PageHeader title="Dnevnik radnji" subtitle="Ko je šta unio, promijenio, stornirao ili obrisao — i da li je uspjelo. Vidi samo administrator." />

            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}

            <div className="log-toolbar">
                <input type="date" className="ui-input" value={filters.dateFrom} onChange={(e) => setFilter({ dateFrom: e.target.value })} aria-label="Od datuma" />
                <input type="date" className="ui-input" value={filters.dateTo} onChange={(e) => setFilter({ dateTo: e.target.value })} aria-label="Do datuma" />
                <Select className="ui-input" value={filters.userId} onChange={(e) => setFilter({ userId: e.target.value })} aria-label="Korisnik">
                    <option value="">Korisnik: svi</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </Select>
                <input
                    className="ui-input log-search"
                    value={filters.search}
                    onChange={(e) => setFilter({ search: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
                    placeholder="Radnja, šifra (npr. W-0412), korisnik, greška"
                    aria-label="Pretraga"
                />
                <label className="log-failed" data-on={filters.failed}>
                    <input type="checkbox" checked={filters.failed} onChange={(e) => setFilter({ failed: e.target.checked })} />
                    Samo neuspjele{failedCount ? ` · ${fmtNum(failedCount)}` : ''}
                </label>
                <Button icon={Search} onClick={() => load()} disabled={loading}>Primijeni</Button>
                <span className="muted log-count">{fmtNum(rows.length)} radnji{rows.length >= 1000 ? ' · prikazano zadnjih 1000' : ''}</span>
            </div>

            <section className="ui-card log-hours">
                <div className="row-between" style={{ fontSize: 13 }}><b>Aktivnost po satu</b><span className="muted">00–23h</span></div>
                <div className="log-hours-bars" role="img" aria-label="Broj radnji po satu">
                    {hours.map((count, h) => <div key={h} title={`${h}h · ${count} radnji`}><i style={{ height: `${count ? Math.max(6, (count / maxHour) * 100) : 4}%`, background: count ? 'var(--ink)' : '#ededea' }} /></div>)}
                </div>
                <div className="log-hours-axis muted" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
            </section>

            <div className="log-grid">
                <section className="ui-card log-list" aria-label="Radnje">
                    {loading && !rows.length ? (
                        <div className="stack" style={{ padding: 18, gap: 10 }}>{[0, 1, 2].map((i) => <div key={i} className="ui-skeleton" style={{ height: 48 }} />)}</div>
                    ) : rows.length === 0 ? (
                        <EmptyState icon={History} title="Nema radnji za odabrane filtere" />
                    ) : rows.map((row) => {
                        const failed = row.status >= 400;
                        return (
                            <button key={row.id} type="button" className="log-row" aria-current={current?.id === row.id ? 'true' : undefined} onClick={() => { setOpenRow(row); revealOnPhone(() => document.querySelector('.log-detail')); }}>
                                <span className="log-time">{fmtTime(row.createdAt)}</span>
                                <span className="log-avatar" data-failed={failed && !row.userName} aria-hidden="true">{row.userName ? initialsOf(row.userName) : '?'}</span>
                                <span className="log-main">
                                    <span><b>{row.userName || (isLogin(row) ? 'Nepoznat (pokušaj prijave)' : 'Nepoznat')}</b> <span className="log-action">{row.action}</span>{row.entity && !isLogin(row) ? <> <b>{row.entity}</b></> : null}</span>
                                    <span className="log-summary">{auditSummary(row, names) || (isLogin(row) ? `${deviceText(row.payload?._uredjaj)}${row.ip ? ` · IP ${row.ip}` : ''}` : '')}</span>
                                </span>
                                <Badge tone={failed ? 'danger' : 'success'}>{failed ? (errorText(row.error) || 'Nije uspjelo') : 'Uspješno'}</Badge>
                            </button>
                        );
                    })}
                </section>

                <aside className="ui-card log-detail" aria-label="Detalji radnje">
                    {!current ? (
                        <div className="muted" style={{ padding: 22 }}>Odaberi radnju iz liste.</div>
                    ) : (
                        <>
                            <div className="log-detail-head">
                                <div className="row-between"><span className="muted" style={{ fontSize: 12.5, fontWeight: 500 }}>{current.action}</span>{current.status >= 400 ? <Badge tone="danger">Nije uspjelo</Badge> : <Badge tone="success">Uspješno</Badge>}</div>
                                <h2>{current.entity && !isLogin(current) ? current.entity : current.action}</h2>
                                {current.status >= 400 && <Alert tone="danger">Razlog: {errorText(current.error) || 'nepoznat'}</Alert>}
                            </div>
                            <dl className="log-dl">
                                <dt>Ko</dt><dd><b>{current.userName || (isLogin(current) ? 'nepoznat — prijava nije uspjela' : 'nepoznat')}</b></dd>
                                <dt>Kada</dt><dd>{fmtDateTime(current.createdAt)}</dd>
                                <dt>Lokacija</dt><dd>{locationName[current.companyId] || names[current.companyId] || '—'}</dd>
                                <dt>Uređaj</dt><dd>{deviceText(current.payload?._uredjaj) || '—'}{current.ip ? ` · IP ${current.ip}` : ''}</dd>
                            </dl>
                            <div className="log-changes">
                                <div className="log-changes-title">{detail.isEdit ? 'Šta je promijenjeno' : 'Šta je uneseno'}</div>
                                {detail.items.length === 0 ? (
                                    <div className="muted" style={{ fontSize: 13 }}>{detail.isEdit ? 'Ništa nije promijenjeno (sačuvane iste vrijednosti).' : 'Nema dodatnih podataka.'}</div>
                                ) : detail.items.map((item) => (
                                    <div key={item.key} className="log-change">
                                        <div className="log-change-label">{item.label}</div>
                                        <div className="log-change-values">
                                            {item.before !== undefined && <><span className="log-old">{item.before}</span><span className="muted" aria-hidden="true">→</span></>}
                                            <span className={item.before !== undefined ? 'log-new' : 'log-val'}>{item.value}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="log-note">Lozinke i PIN-ovi se iz sigurnosnih razloga nikad ne upisuju u dnevnik.</div>
                        </>
                    )}
                </aside>
            </div>

            <style>{`
                .log-toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
                .log-toolbar .ui-input { height: 38px; width: auto; font-size: 13.5px; }
                .log-search { flex: 1 1 240px; }
                .log-failed { display: inline-flex; align-items: center; gap: 8px; height: 38px; padding: 0 12px; border: 1px solid var(--border-strong); border-radius: 999px; background: var(--surface); font-size: 13px; font-weight: 500; cursor: pointer; white-space: nowrap; }
                .log-failed[data-on='true'] { border-color: #f3c9c9; background: #fff7f7; color: var(--danger-ink); }
                .log-count { font-size: 13px; margin-left: auto; }
                .log-hours { padding: 16px 20px; }
                .log-hours-bars { display: flex; align-items: flex-end; gap: 4px; height: 56px; margin-top: 12px; }
                .log-hours-bars div { flex: 1; height: 100%; display: flex; align-items: flex-end; }
                .log-hours-bars i { display: block; width: 100%; border-radius: 3px; }
                .log-hours-axis { display: flex; justify-content: space-between; font-size: 11.5px; margin-top: 6px; }
                .log-grid { display: grid; grid-template-columns: minmax(0, 7fr) minmax(340px, 5fr); gap: 16px; align-items: start; }
                .log-row { display: flex; gap: 14px; align-items: flex-start; width: 100%; padding: 14px 20px; border: 0; border-bottom: 1px solid var(--border-soft); border-radius: 0; background: transparent; text-align: left; color: var(--text); }
                .log-row:hover:not(:disabled) { background: #fafaf8; }
                .log-row[aria-current='true'] { background: #f7f7f5; box-shadow: inset 3px 0 0 var(--ink); }
                .log-time { width: 44px; flex-shrink: 0; padding-top: 6px; font-size: 12.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .log-avatar { width: 30px; height: 30px; border-radius: 50%; background: var(--surface-3); color: var(--text-2); display: grid; place-items: center; font-size: 11px; font-weight: 600; flex-shrink: 0; }
                .log-avatar[data-failed='true'] { background: var(--danger-50); color: var(--danger-ink); }
                .log-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
                .log-main b { font-weight: 600; }
                .log-action { color: var(--text-2); }
                .log-summary { font-size: 13px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .log-detail { position: sticky; top: 0; max-height: calc(100vh - 150px); overflow-y: auto; }
                .log-detail-head { padding: 20px 22px; border-bottom: 1px solid var(--border-soft); display: flex; flex-direction: column; gap: 8px; }
                .log-detail-head h2 { font: 600 22px var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .log-dl { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 10px 12px; margin: 0; padding: 16px 22px; font-size: 13.5px; border-bottom: 1px solid var(--border-soft); }
                .log-dl dt { color: var(--text-3); }
                .log-dl dd { margin: 0; overflow-wrap: anywhere; }
                .log-changes { padding: 16px 22px; display: flex; flex-direction: column; gap: 8px; }
                .log-changes-title { font-size: 13.5px; font-weight: 600; margin-bottom: 2px; }
                .log-change { border: 1px solid var(--border-soft); border-radius: 12px; padding: 12px 14px; }
                .log-change-label { font-size: 12.5px; font-weight: 500; color: var(--text-3); }
                .log-change-values { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 6px; font-size: 13.5px; white-space: pre-line; }
                .log-old { background: var(--danger-50); color: #8f1d1d; border-radius: 6px; padding: 2px 8px; text-decoration: line-through; }
                .log-new { background: var(--success-50); color: #0f5c39; border-radius: 6px; padding: 2px 8px; font-weight: 500; }
                .log-val { font-weight: 500; }
                .log-note { margin: 0 22px 22px; padding: 12px 14px; background: #f7f7f5; border-radius: 12px; font-size: 12.5px; color: var(--text-3); }
                @media (max-width: 1100px) { .log-grid { grid-template-columns: minmax(0, 1fr); } .log-detail { position: static; max-height: none; } }
                @media (max-width: 640px) { .log-toolbar .ui-input { flex: 1 1 140px; } .log-count { margin-left: 0; } .log-row { padding: 12px 14px; gap: 10px; } .log-time { display: none; } }
            `}</style>
        </div>
    );
}
