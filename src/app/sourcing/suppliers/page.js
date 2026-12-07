'use client';
import { useEffect, useMemo, useState } from 'react';
import { Factory, Pencil, Plus } from 'lucide-react';
import Modal from '@/components/UI/Modal';
import PageHeader from '@/components/UI/PageHeader';
import Button from '@/components/UI/Button';
import Alert from '@/components/UI/Alert';
import Segmented from '@/components/UI/Segmented';
import EmptyState from '@/components/UI/EmptyState';
import { Badge } from '@/components/UI/Badge';
import SupplierFormFields from '@/components/Suppliers/SupplierFormFields';
import api from '@/lib/api';
import { fmtDate, fmtMoney, fmtNum } from '@/lib/format';
import { normalizeApiList } from '@/lib/materialsAdapter';
import { bonitetTone, EMPTY_SUPPLIER_FORM, supplierFormToPayload, supplierToForm } from '@/lib/suppliers';
import { revealOnPhone } from '@/lib/revealOnPhone';

export default function SuppliersPage() {
    const [suppliersList, setSuppliersList] = useState([]);
    const [listLoading, setListLoading] = useState(true);
    const [showNew, setShowNew] = useState(false);
    const [showEdit, setShowEdit] = useState(false);
    const [editingSupplier, setEditingSupplier] = useState(null);
    const [search, setSearch] = useState('');
    const [activeFilter, setActiveFilter] = useState('active');
    const [selectedId, setSelectedId] = useState('');
    const [profile, setProfile] = useState({ loading: false, yearKg: 0, avgPrice: 0, months: Array(12).fill(0), maxMonth: 1, lastDate: null });
    const [loading, setLoading] = useState(false);
    const [formError, setFormError] = useState('');
    const [pageInfo, setPageInfo] = useState('');
    const [formData, setFormData] = useState(EMPTY_SUPPLIER_FORM);

    const loadSuppliers = async () => {
        const res = await api.get('/sourcing/suppliers');
        setSuppliersList(normalizeApiList(res));
    };

    useEffect(() => {
        loadSuppliers().catch(() => setSuppliersList([])).finally(() => setListLoading(false));
    }, []);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return suppliersList.filter((s) => {
            if (activeFilter === 'active' && s.active === false) return false;
            if (activeFilter === 'inactive' && s.active !== false) return false;
            if (!q) return true;
            return [s.name, s.city, s.jib, s.code, s.phone, s.email].join(' ').toLowerCase().includes(q);
        });
    }, [suppliersList, search, activeFilter]);

    const stats = useMemo(() => ({
        active: suppliersList.filter((s) => s.active !== false).length,
        pdv: suppliersList.filter((s) => s.pdv && s.active !== false).length,
        bonitetA: suppliersList.filter((s) => s.bonitet === 'A' && s.active !== false).length,
    }), [suppliersList]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!formData.name?.trim()) {
            setFormError('Naziv je obavezan.');
            return;
        }
        setLoading(true);
        setFormError('');
        try {
            const res = await api.post('/sourcing/suppliers', { ...supplierFormToPayload(formData), balance: 0, active: true });
            await loadSuppliers();
            setFormData(EMPTY_SUPPLIER_FORM);
            setShowNew(false);
            setPageInfo(`Dobavljač ${res?.data?.data?.name || ''} je dodan.`);
        } catch (error) {
            setFormError(error?.response?.data?.error || 'Dodavanje dobavljača nije uspjelo.');
        } finally {
            setLoading(false);
        }
    };

    const handleOpenNew = () => {
        setFormData(EMPTY_SUPPLIER_FORM);
        setFormError('');
        setShowNew(true);
    };

    const handleOpenEdit = (s) => {
        setEditingSupplier(s);
        // sva polja iz baze (ranije su adresa/email/rok plaćanja bili prazni pa bi ih snimanje obrisalo)
        setFormData(supplierToForm(s));
        setFormError('');
        setShowEdit(true);
    };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editingSupplier) return;
        if (!formData.name?.trim()) {
            setFormError('Naziv je obavezan.');
            return;
        }
        setLoading(true);
        setFormError('');
        try {
            await api.put(`/sourcing/suppliers/${editingSupplier.id}`, supplierFormToPayload(formData));
            await loadSuppliers();
            setShowEdit(false);
            setPageInfo(`Dobavljač ${formData.name} je sačuvan.`);
            setEditingSupplier(null);
        } catch (error) {
            setFormError(error?.response?.data?.error || 'Čuvanje nije uspjelo.');
        } finally {
            setLoading(false);
        }
    };

    const initialsOf = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
    const selected = filtered.find((x) => x.id === selectedId) || filtered[0] || null;

    // profil: ovogodišnje zatvorene isporuke (vaga ulaz + direktan otkup) za odabranog dobavljača
    useEffect(() => {
        if (!selected?.id) return undefined;
        let cancelled = false;
        const year = new Date().getFullYear();
        setProfile((p) => ({ ...p, loading: true }));
        api.get('/gate/tickets', { params: { supplierId: selected.id, dateFrom: `${year}-01-01`, limit: 2000 } }).then((res) => {
            if (cancelled) return;
            const rows = normalizeApiList(res).filter((t) => String(t.status || '').toLowerCase() === 'zatvoren' && (t.type === 'IN' || t.type === 'POS'));
            const months = Array(12).fill(0);
            let kg = 0; let value = 0; let lastDate = null;
            rows.forEach((t) => {
                const d = new Date(t.date);
                const net = Number(t.net || 0);
                if (d.getFullYear() === year) months[d.getMonth()] += net / 1000;
                kg += net;
                value += Number(t.total || 0) || net * Number(t.pricePerKg || 0);
                if (!lastDate || d > lastDate) lastDate = d;
            });
            setProfile({ loading: false, yearKg: kg, avgPrice: kg > 0 ? value / kg : 0, months, maxMonth: Math.max(0.001, ...months), lastDate });
        }).catch(() => { if (!cancelled) setProfile({ loading: false, yearKg: 0, avgPrice: 0, months: Array(12).fill(0), maxMonth: 1, lastDate: null }); });
        return () => { cancelled = true; };
    }, [selected?.id]);

    return (
        <div className="ui-page">
            <PageHeader
                title="Dobavljači"
                subtitle={listLoading ? 'Učitavanje...' : `${fmtNum(stats.active)} aktivnih partnera · ${fmtNum(stats.pdv)} PDV obveznika · ${fmtNum(stats.bonitetA)} sa bonitetom A`}
                actions={<Button icon={Plus} onClick={handleOpenNew}>Novi dobavljač</Button>}
            />

            {pageInfo && <Alert tone="success" onClose={() => setPageInfo('')}>{pageInfo}</Alert>}

            <div className="sup-grid">
                <section className="ui-card">
                    <div className="sup-tools">
                        <Segmented
                            options={[{ value: 'active', label: 'Aktivni' }, { value: 'inactive', label: 'Neaktivni' }, { value: 'all', label: 'Svi' }]}
                            value={activeFilter}
                            onChange={setActiveFilter}
                            ariaLabel="Status dobavljača"
                        />
                        <input className="ui-input sup-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Naziv, JIB ili grad" aria-label="Pretraga dobavljača" />
                    </div>
                    {listLoading ? (
                        <div className="stack" style={{ padding: 18, gap: 10 }}>
                            {[0, 1, 2].map((i) => <div key={i} className="ui-skeleton" style={{ height: 40 }} />)}
                        </div>
                    ) : filtered.length === 0 ? (
                        <EmptyState icon={Factory} title={suppliersList.length ? 'Nema dobavljača za odabrane filtere' : 'Još nema dobavljača'} />
                    ) : (
                        <div className="ui-table-wrap">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Dobavljač</th>
                                        <th>Grad</th>
                                        <th>Bonitet</th>
                                        <th className="num">Bilans</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filtered.map((s) => (
                                        <tr key={s.id} className="sup-row" aria-selected={selected?.id === s.id} onClick={() => { setSelectedId(s.id); revealOnPhone(() => document.querySelector('.sup-profile')); }} style={{ opacity: s.active === false ? 0.6 : 1 }}>
                                            <td>
                                                <div className="sup-name">
                                                    <span className="sup-avatar" aria-hidden="true">{initialsOf(s.name)}</span>
                                                    <span><b>{s.name}</b><small>{[s.type, s.code].filter(Boolean).join(' · ')}{s.active === false ? ' · neaktivan' : ''}</small></span>
                                                </div>
                                            </td>
                                            <td className="muted">{s.city || '—'}</td>
                                            <td><Badge tone={bonitetTone(s.bonitet)}>{s.bonitet ? `Bonitet ${s.bonitet}` : '—'}</Badge></td>
                                            <td className="num" style={{ color: Number(s.balance || 0) < 0 ? 'var(--danger-ink)' : undefined }}>{Number(s.balance || 0) ? fmtMoney(s.balance) : '—'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>

                <aside className="ui-card sup-profile" aria-label="Profil dobavljača">
                    {!selected ? (
                        <div className="muted" style={{ padding: 22 }}>Odaberi dobavljača iz liste.</div>
                    ) : (
                        <>
                            <div className="sup-profile-head">
                                <span className="sup-avatar lg" aria-hidden="true">{initialsOf(selected.name)}</span>
                                <div style={{ minWidth: 0 }}>
                                    <h2>{selected.name}</h2>
                                    <div className="muted">{[selected.code, selected.jib ? `JIB ${selected.jib}` : '', selected.city].filter(Boolean).join(' · ')}</div>
                                </div>
                            </div>
                            <div className="sup-tags">
                                {selected.bonitet && <Badge tone={bonitetTone(selected.bonitet)}>Bonitet {selected.bonitet}</Badge>}
                                <Badge tone="neutral">{selected.pdv ? 'PDV obveznik' : 'Nije PDV obveznik'}</Badge>
                                {selected.type && <Badge tone="neutral">{selected.type}</Badge>}
                            </div>
                            <div className="sup-stats">
                                <div><span>Isporučeno {new Date().getFullYear()}.</span><b>{profile.loading ? '…' : `${fmtNum(profile.yearKg / 1000, 1)} t`}</b></div>
                                <div><span>Prosj. cijena</span><b>{profile.loading ? '…' : profile.avgPrice ? `${fmtNum(profile.avgPrice, 2)} KM` : '—'}</b></div>
                                <div><span>Bilans</span><b>{fmtMoney(selected.balance)}</b></div>
                            </div>
                            <div className="sup-months">
                                <div className="row-between" style={{ fontSize: 13 }}><b>Isporuke po mjesecima</b><span className="muted">tone</span></div>
                                <div className="sup-bars" role="img" aria-label="Isporuke po mjesecima ove godine">
                                    {profile.months.map((kg, i) => (
                                        <div key={i} className="sup-bar"><i style={{ height: `${Math.max(kg ? 4 : 0, (kg / profile.maxMonth) * 100)}%`, background: i === new Date().getMonth() ? '#a9d8d2' : '#0d6f66' }} /><span>{'JFMAMJJASOND'[i]}</span></div>
                                    ))}
                                </div>
                            </div>
                            <dl className="sup-dl">
                                <dt>Kontakt</dt><dd>{[selected.contactPerson, selected.phone].filter(Boolean).join(' · ') || selected.email || '—'}</dd>
                                <dt>Adresa</dt><dd>{[selected.address, selected.city].filter(Boolean).join(', ') || '—'}</dd>
                                <dt>Zadnja isporuka</dt><dd>{profile.lastDate ? fmtDate(profile.lastDate) : '—'}</dd>
                            </dl>
                            <div className="sup-actions">
                                <Button variant="secondary" icon={Pencil} onClick={() => handleOpenEdit(selected)}>Uredi</Button>
                                <Button variant="secondary" href={`/sourcing/suppliers/${selected.id}`}>Kartica partnera</Button>
                                <Button href="/sourcing/contracts">Narudžbe</Button>
                            </div>
                        </>
                    )}
                </aside>
            </div>

            <style>{`
                .sup-grid { display: grid; grid-template-columns: minmax(0, 7fr) minmax(320px, 5fr); gap: 16px; align-items: start; }
                .sup-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--border-soft); }
                .sup-search { flex: 1 1 200px; height: 36px; font-size: 13.5px; background: #f7f7f5; border-color: #ededea; }
                .sup-row { cursor: pointer; }
                .sup-row[aria-selected='true'] { background: #f7f7f5; box-shadow: inset 3px 0 0 var(--ink); }
                .sup-name { display: flex; align-items: center; gap: 12px; }
                .sup-name b { display: block; font-weight: 600; }
                .sup-name small { font-size: 12.5px; color: var(--text-3); }
                .sup-avatar { width: 32px; height: 32px; border-radius: 9px; background: #e4f4f2; color: #0d6f66; display: grid; place-items: center; font-size: 12px; font-weight: 600; flex-shrink: 0; }
                .sup-avatar.lg { width: 52px; height: 52px; border-radius: 14px; font: 700 18px var(--font-display); }
                .sup-profile { position: sticky; top: 0; }
                .sup-profile-head { display: flex; gap: 14px; align-items: center; padding: 22px 22px 0; }
                .sup-profile-head h2 { font: 600 20px var(--font-display); letter-spacing: -0.02em; }
                .sup-profile-head .muted { font-size: 13px; }
                .sup-tags { display: flex; flex-wrap: wrap; gap: 6px; padding: 14px 22px 18px; }
                .sup-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--border-soft); border-bottom: 1px solid var(--border-soft); }
                .sup-stats div { display: flex; flex-direction: column; gap: 2px; padding: 14px 18px; }
                .sup-stats div + div { border-left: 1px solid var(--border-soft); }
                .sup-stats span { font-size: 12.5px; color: var(--text-3); }
                .sup-stats b { font: 600 20px var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .sup-months { padding: 18px 22px; border-bottom: 1px solid var(--border-soft); }
                .sup-bars { display: flex; align-items: flex-end; gap: 6px; height: 90px; margin-top: 14px; }
                .sup-bar { flex: 1; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; gap: 6px; }
                .sup-bar i { display: block; width: 100%; border-radius: 4px; }
                .sup-bar span { font-size: 10.5px; color: var(--text-3); }
                .sup-dl { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 10px 12px; padding: 16px 22px; font-size: 13.5px; }
                .sup-dl dt { color: var(--text-3); }
                .sup-dl dd { margin: 0; }
                .sup-actions { display: flex; gap: 8px; padding: 0 22px 22px; flex-wrap: wrap; }
                .sup-actions .ui-btn { flex: 1; }
                @media (max-width: 1100px) { .sup-grid { grid-template-columns: minmax(0, 1fr); } .sup-profile { position: static; } }
            `}</style>

            <Modal open={showNew} onClose={() => setShowNew(false)} title="Novi dobavljač" width={760}>
                <form onSubmit={handleSubmit}>
                    <SupplierFormFields form={formData} setForm={setFormData} />
                    {formError && <Alert tone="danger" style={{ marginTop: 14 }}>{formError}</Alert>}
                    <div className="ui-modal-footer">
                        <Button variant="secondary" onClick={() => setShowNew(false)}>Odustani</Button>
                        <Button type="submit" disabled={loading}>{loading ? 'Čuvanje...' : 'Sačuvaj dobavljača'}</Button>
                    </div>
                </form>
            </Modal>

            <Modal open={showEdit} onClose={() => { setShowEdit(false); setEditingSupplier(null); }} title={`Uredi dobavljača`} subtitle={editingSupplier?.code} width={760}>
                {editingSupplier && (
                    <form onSubmit={handleSaveEdit}>
                        <SupplierFormFields form={formData} setForm={setFormData} />
                        {formError && <Alert tone="danger" style={{ marginTop: 14 }}>{formError}</Alert>}
                        <div className="ui-modal-footer">
                            <Button variant="secondary" onClick={() => { setShowEdit(false); setEditingSupplier(null); }}>Odustani</Button>
                            <Button type="submit" disabled={loading}>{loading ? 'Čuvanje...' : 'Sačuvaj'}</Button>
                        </div>
                    </form>
                )}
            </Modal>
        </div>
    );
}
