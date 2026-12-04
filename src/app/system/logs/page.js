'use client';

import { useEffect, useMemo, useState } from 'react';
import { History, Search } from 'lucide-react';
import Modal from '@/components/UI/Modal';
import PageHeader from '@/components/UI/PageHeader';
import Card from '@/components/UI/Card';
import Button from '@/components/UI/Button';
import Alert from '@/components/UI/Alert';
import EmptyState from '@/components/UI/EmptyState';
import { Badge } from '@/components/UI/Badge';
import api from '@/lib/api';
import { getAuthUser } from '@/lib/authStorage';
import { fmtDateTime, fmtNum, localYmd } from '@/lib/format';
import { normalizeApiList } from '@/lib/materialsAdapter';

export default function AuditLogPage() {
    const [allowed, setAllowed] = useState(null);
    const [filters, setFilters] = useState(() => ({ dateFrom: localYmd(), dateTo: localYmd(), userId: '', search: '', failed: false }));
    const [rows, setRows] = useState([]);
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

    return (
        <div className="ui-page">
            <PageHeader title="Dnevnik radnji" subtitle="Ko je šta unio, mijenjao, stornirao ili brisao — i da li je uspjelo" />

            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}

            <Card flush>
                <div className="ui-toolbar" style={{ padding: 14, borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
                    <input type="date" className="ui-input" style={{ width: 150 }} value={filters.dateFrom} onChange={(e) => setFilter({ dateFrom: e.target.value })} aria-label="Od datuma" />
                    <span className="muted">–</span>
                    <input type="date" className="ui-input" style={{ width: 150 }} value={filters.dateTo} onChange={(e) => setFilter({ dateTo: e.target.value })} aria-label="Do datuma" />
                    <select className="ui-input" style={{ width: 200 }} value={filters.userId} onChange={(e) => setFilter({ userId: e.target.value })} aria-label="Korisnik">
                        <option value="">Svi korisnici</option>
                        {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                    <input
                        className="ui-input grow"
                        value={filters.search}
                        onChange={(e) => setFilter({ search: e.target.value })}
                        onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
                        placeholder="Pretraga: radnja, šifra (npr. W-…), korisnik, greška"
                    />
                    <label className="row" style={{ gap: 6, whiteSpace: 'nowrap' }}>
                        <input type="checkbox" checked={filters.failed} onChange={(e) => setFilter({ failed: e.target.checked })} />
                        Samo neuspjele
                    </label>
                    <Button icon={Search} onClick={() => load()} disabled={loading}>Primijeni</Button>
                </div>
                <div className="muted" style={{ padding: '10px 14px', fontSize: 12.5 }}>
                    {fmtNum(rows.length)} radnji{failedCount ? ` · ${fmtNum(failedCount)} neuspjelih` : ''}{rows.length >= 1000 ? ' · prikazano zadnjih 1000, suzi filter' : ''}
                </div>
                {loading && !rows.length ? (
                    <div className="stack" style={{ padding: 18, gap: 10 }}>{[0, 1, 2].map((i) => <div key={i} className="ui-skeleton" style={{ height: 40 }} />)}</div>
                ) : rows.length === 0 ? (
                    <EmptyState icon={History} title="Nema radnji za odabrane filtere" />
                ) : (
                    <div className="ui-table-wrap" style={{ opacity: loading ? 0.55 : 1 }}>
                        <table>
                            <thead>
                                <tr>
                                    <th>Vrijeme</th>
                                    <th>Korisnik</th>
                                    <th>Lokacija</th>
                                    <th>Radnja</th>
                                    <th>Zapis</th>
                                    <th>Rezultat</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row) => (
                                    <tr key={row.id} onClick={() => setOpenRow(row)} style={{ cursor: 'pointer' }}>
                                        <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(row.createdAt)}</td>
                                        <td style={{ fontWeight: 600 }}>{row.userName || <span className="muted">nepoznat</span>}</td>
                                        <td className="muted">{locationName[row.companyId] || '—'}</td>
                                        <td>{row.action}</td>
                                        <td className="font-code">{row.entity || '—'}</td>
                                        <td>
                                            {row.status >= 400
                                                ? <Badge tone="danger" dot>{row.error || `Greška ${row.status}`}</Badge>
                                                : <Badge tone="success" dot>Uspješno</Badge>}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            <Modal open={Boolean(openRow)} onClose={() => setOpenRow(null)} title={openRow?.action || ''} subtitle={openRow ? `${fmtDateTime(openRow.createdAt)} · ${openRow.userName || 'nepoznat korisnik'}` : ''} width={680}>
                {openRow && (
                    <div className="stack" style={{ gap: 12 }}>
                        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                            {openRow.status >= 400 ? <Badge tone="danger" dot>Neuspješno ({openRow.status})</Badge> : <Badge tone="success" dot>Uspješno</Badge>}
                            {openRow.entity && <Badge tone="outline">{openRow.entity}</Badge>}
                            <Badge tone="outline">{openRow.method} {openRow.path}</Badge>
                            {openRow.ip && <Badge tone="outline">IP {openRow.ip}</Badge>}
                        </div>
                        {openRow.error && <Alert tone="danger">{openRow.error}</Alert>}
                        <div className="ui-section-title">Šta je poslano</div>
                        <pre style={{ margin: 0, padding: 14, maxHeight: 420, overflow: 'auto', borderRadius: 'var(--radius)', background: 'var(--surface-2)', border: '1px solid var(--border)', fontSize: 12.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                            {openRow.payload ? JSON.stringify(openRow.payload, null, 2) : '—'}
                        </pre>
                    </div>
                )}
            </Modal>
        </div>
    );
}
