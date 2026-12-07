'use client';

import { useEffect, useMemo, useState } from 'react';
import { AtSign, Inbox, Phone } from 'lucide-react';
import PageHeader from '@/components/UI/PageHeader';
import Button from '@/components/UI/Button';
import Alert from '@/components/UI/Alert';
import EmptyState from '@/components/UI/EmptyState';
import { Badge } from '@/components/UI/Badge';
import api from '@/lib/api';
import { getAuthUser } from '@/lib/authStorage';
import { fmtDateTime, fmtNum } from '@/lib/format';
import Select from '@/components/UI/Select';
import { revealOnPhone } from '@/lib/revealOnPhone';

const STATUS_OPTIONS = [
    { value: 'all', label: 'Sve' },
    { value: 'new', label: 'Novo' },
    { value: 'in_progress', label: 'U obradi' },
    { value: 'resolved', label: 'Riješeno' },
    { value: 'archived', label: 'Arhivirano' },
];

const STATUS_TONE = { new: 'info', in_progress: 'warning', resolved: 'success', archived: 'neutral' };
const statusLabel = (value) => STATUS_OPTIONS.find((o) => o.value === value)?.label || value;

export default function SystemMessagesPage() {
    const [allowed, setAllowed] = useState(null);
    const [status, setStatus] = useState('all');
    const [search, setSearch] = useState('');
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [openRow, setOpenRow] = useState(null);

    const load = async (nextStatus = status) => {
        setLoading(true);
        setError('');
        try {
            const res = await api.get('/inbound-messages', {
                params: {
                    status: nextStatus,
                    search: search || undefined,
                    limit: 300,
                },
            });
            setRows(res?.data?.data || []);
        } catch (err) {
            setError(err?.response?.data?.error || 'Neuspjelo učitavanje poruka.');
        } finally {
            setLoading(false);
        }
    };

    const updateStatus = async (id, nextStatus) => {
        try {
            await api.patch(`/inbound-messages/${id}/status`, { status: nextStatus });
            setRows((current) => current.map((row) => (row.id === id ? { ...row, status: nextStatus } : row)));
            setOpenRow((current) => (current?.id === id ? { ...current, status: nextStatus } : current));
        } catch (err) {
            setError(err?.response?.data?.error || 'Neuspjela promjena statusa.');
        }
    };

    useEffect(() => {
        const ok = ['admin', 'manager', 'owner'].includes(String(getAuthUser()?.role || '').toLowerCase());
        setAllowed(ok);
        if (ok) load();
        else setLoading(false);
    }, []);

    const counts = useMemo(() => rows.reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] || 0) + 1 }), {}), [rows]);

    const changeFilter = (value) => {
        setStatus(value);
        load(value);
    };

    if (allowed === null) {
        return <div className="ui-page"><PageHeader title="Kontakt poruke" subtitle="Učitavanje..." /></div>;
    }

    if (!allowed) {
        return (
            <div className="ui-page">
                <PageHeader title="Kontakt poruke" />
                <Alert tone="warning">Ova stranica je dostupna samo vlasniku, adminu i manageru.</Alert>
            </div>
        );
    }

    const current = rows.find((r) => r.id === openRow?.id) || rows[0] || null;
    const folderCount = (value) => (value === 'all' ? rows.length : counts[value] || 0);

    return (
        <div className="ui-page">
            <PageHeader title="Kontakt poruke" subtitle={`Upiti klijenata sa kontakt forme · ${fmtNum(counts.new || 0)} novih`} />

            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}

            <div className="msg-inbox">
                <nav className="msg-folders" aria-label="Status poruka">
                    {STATUS_OPTIONS.map((o) => (
                        <button key={o.value} type="button" className="msg-folder" aria-pressed={status === o.value} onClick={() => changeFilter(o.value)}>
                            <span>{o.label}</span><small>{fmtNum(folderCount(o.value))}</small>
                        </button>
                    ))}
                </nav>

                <section className="msg-list" aria-label="Lista poruka">
                    <div className="msg-search">
                        <input
                            className="ui-input"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
                            placeholder="Pošiljalac ili tekst — Enter za pretragu"
                            aria-label="Pretraga poruka"
                        />
                    </div>
                    {loading && !rows.length ? (
                        <div className="stack" style={{ padding: 14, gap: 10 }}>{[0, 1, 2].map((i) => <div key={i} className="ui-skeleton" style={{ height: 60 }} />)}</div>
                    ) : rows.length === 0 ? (
                        <EmptyState icon={Inbox} title="Nema poruka" />
                    ) : rows.map((row) => (
                        <button key={row.id} type="button" className="msg-item" aria-current={current?.id === row.id ? 'true' : undefined} onClick={() => { setOpenRow(row); revealOnPhone(() => document.querySelector('.msg-read')); }}>
                            <span className="msg-item-top">
                                <span className="msg-from"><span className="msg-dot" data-new={row.status === 'new'} aria-hidden="true" />{row.firstName} {row.lastName}</span>
                                <span className="msg-date">{fmtDateTime(row.createdAt)}</span>
                            </span>
                            <span className="msg-preview">{row.message}</span>
                        </button>
                    ))}
                </section>

                <article className="msg-read" aria-label="Poruka">
                    {!current ? (
                        <div className="muted" style={{ padding: 24 }}>Odaberi poruku.</div>
                    ) : (
                        <>
                            <div className="msg-read-head">
                                <div style={{ minWidth: 0 }}>
                                    <h2>{current.firstName} {current.lastName}</h2>
                                    <div className="muted">{[current.email, current.phone].filter(Boolean).join(' · ')}</div>
                                </div>
                                <Select className="ui-input msg-status" value={current.status} onChange={(e) => updateStatus(current.id, e.target.value)} aria-label="Status poruke">
                                    {STATUS_OPTIONS.filter((item) => item.value !== 'all').map((option) => (
                                        <option key={option.value} value={option.value}>{option.label}</option>
                                    ))}
                                </Select>
                            </div>
                            <div className="msg-body">{current.message}</div>
                            <div className="msg-meta">
                                <Badge tone={STATUS_TONE[current.status] || 'neutral'} dot>{statusLabel(current.status)}</Badge>
                                <Badge tone="neutral">{fmtDateTime(current.createdAt)}</Badge>
                                {current.source && <Badge tone="neutral">{current.source}</Badge>}
                            </div>
                            <div className="msg-actions">
                                <Button icon={AtSign} href={`mailto:${current.email}`}>Odgovori emailom</Button>
                                {current.phone && <Button variant="secondary" icon={Phone} href={`tel:${current.phone}`}>Pozovi</Button>}
                                {current.status !== 'resolved' && <Button variant="secondary" onClick={() => updateStatus(current.id, 'resolved')}>Označi kao riješeno</Button>}
                            </div>
                        </>
                    )}
                </article>
            </div>

            <style>{`
                .msg-inbox { display: grid; grid-template-columns: 220px minmax(0, 380px) minmax(0, 1fr); background: var(--surface); border: 1px solid var(--border); border-radius: 16px; overflow: hidden; min-height: 620px; box-shadow: var(--shadow-xs); }
                .msg-folders { background: var(--surface-2); border-right: 1px solid var(--border-soft); padding: 12px; display: flex; flex-direction: column; gap: 2px; }
                .msg-folder { display: flex; justify-content: space-between; align-items: center; padding: 9px 10px; border: 0; border-radius: 8px; background: transparent; font-size: 14px; color: var(--text-2); text-align: left; }
                .msg-folder small { font-size: 12.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .msg-folder[aria-pressed='true'] { background: var(--surface); color: var(--text); font-weight: 600; box-shadow: 0 1px 2px rgba(15,18,24,.08); }
                .msg-list { border-right: 1px solid var(--border-soft); min-width: 0; overflow-y: auto; max-height: 760px; }
                .msg-search { padding: 12px 14px; border-bottom: 1px solid var(--border-soft); }
                .msg-search .ui-input { height: 36px; font-size: 13.5px; background: #f7f7f5; border-color: #ededea; }
                .msg-item { display: flex; flex-direction: column; gap: 4px; width: 100%; padding: 14px 18px; border: 0; border-bottom: 1px solid var(--border-soft); border-radius: 0; background: transparent; text-align: left; color: var(--text); }
                .msg-item:hover:not(:disabled) { background: #fafaf8; }
                .msg-item[aria-current='true'] { background: #f7f7f5; box-shadow: inset 3px 0 0 var(--ink); }
                .msg-item-top { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }
                .msg-from { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 13.5px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .msg-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
                .msg-dot[data-new='true'] { background: var(--primary); }
                .msg-date { font-size: 12px; color: var(--text-3); flex-shrink: 0; font-variant-numeric: tabular-nums; }
                .msg-preview { font-size: 13px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .msg-read { display: flex; flex-direction: column; min-width: 0; }
                .msg-read-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; padding: 20px 24px; border-bottom: 1px solid var(--border-soft); }
                .msg-read-head h2 { font: 600 19px var(--font-display); letter-spacing: -0.02em; }
                .msg-read-head .muted { font-size: 13px; margin-top: 4px; }
                .msg-status { width: 160px; height: 36px; font-size: 13.5px; }
                .msg-body { flex: 1; padding: 22px 24px; font-size: 14.5px; line-height: 1.65; white-space: pre-wrap; }
                .msg-meta { display: flex; gap: 6px; flex-wrap: wrap; padding: 0 24px 18px; }
                .msg-actions { display: flex; gap: 8px; flex-wrap: wrap; padding: 16px 24px 22px; border-top: 1px solid var(--border-soft); }
                @media (max-width: 1100px) { .msg-inbox { grid-template-columns: minmax(0, 300px) minmax(0, 1fr); } .msg-folders { grid-column: 1 / -1; flex-direction: row; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--border-soft); } .msg-folder { flex-shrink: 0; gap: 8px; } }
                @media (max-width: 720px) { .msg-inbox { grid-template-columns: minmax(0, 1fr); } .msg-list { border-right: 0; max-height: 360px; } .msg-read { border-top: 1px solid var(--border-soft); } }
            `}</style>
        </div>
    );
}
