'use client';
import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, ChevronLeft, ChevronRight, Package, Pencil, Plus } from 'lucide-react';
import Modal from '@/components/UI/Modal';
import MaterialPicker from '@/components/UI/MaterialPicker';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Alert from '@/components/UI/Alert';
import Segmented from '@/components/UI/Segmented';
import EmptyState from '@/components/UI/EmptyState';
import { Badge, StatusBadge } from '@/components/UI/Badge';
import api from '@/lib/api';
import { fmtDate, fmtDayShort, fmtKg, fmtLongDate, fmtWeight, localYmd } from '@/lib/format';
import { formatPickedMaterial, normalizeApiList, resolveBackendMaterial } from '@/lib/materialsAdapter';
import Select from '@/components/UI/Select';

const WEEK_DAYS = ['Pon', 'Uto', 'Sri', 'Čet', 'Pet', 'Sub', 'Ned'];
const arrivals = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'dolazak' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'dolaska' : 'dolazaka');

export default function AnnouncementsPage() {
    const [announcementsList, setAnnouncementsList] = useState([]);
    const [suppliers, setSuppliers] = useState([]);
    const [materials, setMaterials] = useState([]);
    const [contracts, setContracts] = useState([]);
    const [showEdit, setShowEdit] = useState(false);
    const [editingAnn, setEditingAnn] = useState(null);
    const [materialPickerOpen, setMaterialPickerOpen] = useState(false);
    const [selectedMaterial, setSelectedMaterial] = useState(null);
    const [supplierQuery, setSupplierQuery] = useState('');
    const [createSupplierOpen, setCreateSupplierOpen] = useState(false);
    const [newSupplierName, setNewSupplierName] = useState('');
    const [loading, setLoading] = useState(false);
    const [formData, setFormData] = useState({ supplierId: '', contract: '', expectedKg: '', truck: '', expectedDate: localYmd(), expectedTime: '' });
    const [formError, setFormError] = useState('');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [search, setSearch] = useState('');
    const [weekOffset, setWeekOffset] = useState(0);
    const [dayFilter, setDayFilter] = useState(() => localYmd());

    // sedmica (pon–ned): broj dolazaka i očekivana količina po danu
    const weekDays = useMemo(() => {
        const monday = new Date();
        monday.setHours(0, 0, 0, 0);
        monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + weekOffset * 7);
        return Array.from({ length: 7 }, (_, i) => {
            const d = new Date(monday);
            d.setDate(monday.getDate() + i);
            const ymd = localYmd(d);
            const items = announcementsList.filter((a) => a.expectedDate && localYmd(new Date(a.expectedDate)) === ymd);
            return { ymd, label: WEEK_DAYS[i], count: items.length, kg: items.reduce((sum, a) => sum + Number(a.expectedKg || 0), 0) };
        });
    }, [announcementsList, weekOffset]);
    const weekMaxKg = Math.max(1, ...weekDays.map((d) => d.kg));

    const materialsByCode = useMemo(() => {
        const map = new Map();
        materials.forEach((material) => map.set(material.code, material));
        return map;
    }, [materials]);

    useEffect(() => {
        api.get('/gate/announcements').then((res) => setAnnouncementsList(normalizeApiList(res))).catch(() => setAnnouncementsList([]));
        api.get('/sourcing/suppliers').then((res) => {
            const data = normalizeApiList(res);
            setSuppliers(data);
            if (data[0]) {
                setFormData((prev) => ({ ...prev, supplierId: prev.supplierId || data[0].id }));
            }
        }).catch(() => setSuppliers([]));
        api.get('/sourcing/contracts').then((res) => setContracts(normalizeApiList(res))).catch(() => setContracts([]));
        api.get('/materials').then((res) => setMaterials(normalizeApiList(res))).catch(() => setMaterials([]));
    }, []);

    useEffect(() => {
        const selected = suppliers.find((s) => s.id === formData.supplierId);
        setSupplierQuery(selected?.name || '');
    }, [formData.supplierId, suppliers]);

    const resolveSupplierId = (value) => {
        const normalized = String(value || '').trim().toLowerCase();
        if (!normalized) return '';
        const byId = suppliers.find((s) => s.id === value);
        if (byId) return byId.id;
        const byName = suppliers.find((s) => String(s.name || '').trim().toLowerCase() === normalized);
        return byName?.id || '';
    };

    const createSupplier = async () => {
        const name = String(newSupplierName || '').trim();
        if (!name) return;
        const created = await api.post('/sourcing/suppliers', {
            name,
            type: 'Partner',
            pdv: false,
            bonitet: 'B',
            balance: 0,
            active: true,
        });
        const supplier = created?.data?.data;
        const refreshed = await api.get('/sourcing/suppliers');
        const nextSuppliers = normalizeApiList(refreshed);
        setSuppliers(nextSuppliers);
        if (supplier?.id) {
            setFormData((prev) => ({ ...prev, supplierId: supplier.id }));
            setSupplierQuery(supplier.name || name);
        }
        setCreateSupplierOpen(false);
        setNewSupplierName('');
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!selectedMaterial) {
            setFormError('Odaberi materijal za najavu.');
            return;
        }
        setFormError('');
        setLoading(true);
        const backendMaterial = resolveBackendMaterial(materials, selectedMaterial) || materialsByCode.get(selectedMaterial.code);
        try {
            await api.post('/gate/announcements', {
                supplierId: formData.supplierId || suppliers[0]?.id,
                materialId: backendMaterial?.id,
                expectedKg: Number(formData.expectedKg || 0),
                contractId: formData.contract || null,
                status: 'Najavljeno',
                // datum + (opciono) termin dolaska, po lokalnom vremenu
                expectedDate: formData.expectedDate ? new Date(`${formData.expectedDate}T${formData.expectedTime || '00:00'}`).toISOString() : new Date().toISOString(),
                truck: formData.truck || '',
            });
            const refreshed = await api.get('/gate/announcements');
            setAnnouncementsList(refreshed.data?.data || []);
            setFormData((prev) => ({ ...prev, contract: '', expectedKg: '', truck: '', expectedTime: '' }));
            setSelectedMaterial(null);
        } catch (error) {
            setFormError(error?.response?.data?.error || 'Kreiranje najave nije uspjelo.');
        } finally {
            setLoading(false);
        }
    };

    const handleOpenEdit = (a) => {
        setEditingAnn(a);
        setFormData({ supplierId: a.supplierId || '', contract: a.contractId || '', expectedKg: String(a.expectedKg || ''), truck: a.truck || '', expectedDate: a.expectedDate ? String(a.expectedDate).slice(0, 10) : '' });
        setShowEdit(true);
    };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editingAnn) return;
        setLoading(true);
        try {
            await api.put(`/gate/announcements/${editingAnn.id}`, {
                supplierId: formData.supplierId,
                contractId: formData.contract || null,
                expectedKg: Number(formData.expectedKg || 0),
                truck: formData.truck,
                expectedDate: formData.expectedDate || new Date().toISOString(),
            });
            const refreshed = await api.get('/gate/announcements');
            setAnnouncementsList(refreshed.data?.data || []);
            setShowEdit(false);
            setEditingAnn(null);
        } finally {
            setLoading(false);
        }
    };

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const isOverdue = (a) => a.status === 'Najavljeno' && a.expectedDate && new Date(a.expectedDate).getTime() < todayStart.getTime();
    const isToday = (a) => a.expectedDate && localYmd(new Date(a.expectedDate)) === localYmd();
    const supplierName = (a) => suppliers.find((s) => s.id === (a.supplierId || a.supplier?.id))?.name || a.supplier?.name || '-';

    const statusOptions = [{ value: 'ALL', label: 'Sve' }, ...[...new Set(announcementsList.map((a) => a.status).filter(Boolean))].map((st) => ({ value: st, label: st }))];
    const visible = announcementsList.filter((a) => {
        if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
        if (dayFilter && (!a.expectedDate || localYmd(new Date(a.expectedDate)) !== dayFilter)) return false;
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return [a.code, supplierName(a), a.material?.code, a.material?.name, a.truck, a.contract?.code].join(' ').toLowerCase().includes(q);
    });
    const contractChoices = (currentId) => contracts.filter((c) => (c.direction || 'BUY') === 'BUY' || c.id === currentId);

    const termOf = (a) => {
        if (!a.expectedDate) return '—';
        const d = new Date(a.expectedDate);
        return d.getHours() || d.getMinutes() ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '—';
    };
    const dayTitle = dayFilter ? fmtLongDate(new Date(`${dayFilter}T12:00`)) : 'Sve najave';
    const sortedVisible = [...visible].sort((a, b) => new Date(a.expectedDate || 0) - new Date(b.expectedDate || 0));
    const statusPill = (a) => {
        if (isOverdue(a)) return <Badge tone="danger" dot>Kasni</Badge>;
        if (a.status === 'Najavljeno') return <Badge tone={isToday(a) ? 'info' : 'neutral'} dot>{isToday(a) ? 'Očekuje se danas' : 'Očekuje se'}</Badge>;
        return <StatusBadge status={a.status} />;
    };

    return (
        <div className="ui-page">
            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <h1 className="ui-page-title">Najave prijema</h1>
                    <div className="ui-page-subtitle">Najavljeni dolasci — portir ih vidi na kapiji, a pri vaganju se biraju iz liste</div>
                </div>
                <div className="ui-page-actions no-print">
                    <Button variant="secondary" icon={ChevronLeft} onClick={() => setWeekOffset((w) => w - 1)}>Prošla sedmica</Button>
                    {weekOffset !== 0 && <Button variant="secondary" onClick={() => { setWeekOffset(0); setDayFilter(localYmd()); }}>Danas</Button>}
                    <Button variant="secondary" iconRight={ChevronRight} onClick={() => setWeekOffset((w) => w + 1)}>Sljedeća</Button>
                </div>
            </div>

            <section className="ann-week" aria-label="Najave po danima">
                {weekDays.map((day) => (
                    <button
                        key={day.ymd}
                        type="button"
                        className="ann-day"
                        aria-pressed={dayFilter === day.ymd}
                        data-today={day.ymd === localYmd()}
                        onClick={() => setDayFilter((f) => (f === day.ymd ? '' : day.ymd))}
                    >
                        <span className="ann-day-top"><span>{day.label}</span><span>{fmtDayShort(day.ymd)}</span></span>
                        <b>{day.count} <small>{arrivals(day.count)}</small></b>
                        <span className="ann-bar"><i style={{ width: `${day.kg / weekMaxKg * 100}%` }} /></span>
                        <span className="ann-day-kg">{day.kg ? fmtWeight(day.kg) : 'bez najava'}</span>
                    </button>
                ))}
            </section>

            <div className="ann-grid">
                <section className="ui-card ann-list">
                    <div className="ann-list-head">
                        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                            <h2>{dayTitle}</h2>
                            {dayFilter && <button type="button" className="ui-btn ghost sm" onClick={() => setDayFilter('')}>Prikaži sve</button>}
                        </div>
                        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                            <Segmented options={statusOptions} value={statusFilter} onChange={setStatusFilter} ariaLabel="Status" />
                            <input className="ui-input ann-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Dobavljač, tablice, NAJ-broj" aria-label="Pretraga najava" />
                        </div>
                    </div>
                    {sortedVisible.length === 0 ? (
                        <EmptyState icon={CalendarClock} title={announcementsList.length ? 'Nema najava za ovaj dan' : 'Još nema najava'} text={announcementsList.length ? 'Odaberi drugi dan ili prikaži sve.' : 'Prvu najavu dodaj u formi desno.'} />
                    ) : (
                        <div className="ui-table-wrap">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Termin</th>
                                        <th>Dobavljač</th>
                                        <th>Materijal</th>
                                        <th className="num">Očekivano</th>
                                        <th>Kamion</th>
                                        <th>Status</th>
                                        <th style={{ width: 48 }} />
                                    </tr>
                                </thead>
                                <tbody>
                                    {sortedVisible.map((a) => (
                                        <tr key={a.id}>
                                            <td className="num" style={{ textAlign: 'left', fontWeight: 600 }}>{dayFilter ? termOf(a) : fmtDate(a.expectedDate)}</td>
                                            <td>
                                                <div style={{ fontWeight: 500 }}>{supplierName(a)}</div>
                                                <div className="muted" style={{ fontSize: 12.5 }}>{a.code || a.id} · {a.contract?.code || 'bez narudžbe'}</div>
                                            </td>
                                            <td>{a.material?.name || '-'}</td>
                                            <td className="num" style={{ fontWeight: 500 }}>{fmtKg(a.expectedKg)}</td>
                                            <td className="num" style={{ textAlign: 'left' }}>{a.truck || <span className="muted">—</span>}</td>
                                            <td>{statusPill(a)}</td>
                                            <td>
                                                <Button variant="ghost" size="sm" icon={Pencil} aria-label={`Uredi ${a.code}`} title="Uredi" onClick={() => handleOpenEdit(a)} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>

                <section className="ui-card ann-form" id="nova-najava" aria-label="Nova najava">
                    <h2>Nova najava</h2>
                    <p className="muted">Odmah vidljiva portiru na kapiji</p>
                    <form onSubmit={handleSubmit} className="stack" style={{ gap: 14 }}>
                        <Field label="Dobavljač" required>
                            <div className="ui-input-group">
                                <input
                                    className="ui-input"
                                    list="ann-page-suppliers"
                                    value={supplierQuery}
                                    placeholder="Počni kucati naziv…"
                                    onChange={(e) => {
                                        const value = e.target.value;
                                        setSupplierQuery(value);
                                        setFormData({ ...formData, supplierId: resolveSupplierId(value) });
                                    }}
                                    required
                                />
                                <Button variant="secondary" icon={Plus} aria-label="Novi dobavljač" title="Novi dobavljač" onClick={() => setCreateSupplierOpen(true)} />
                            </div>
                            <datalist id="ann-page-suppliers">
                                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.name} />)}
                            </datalist>
                        </Field>
                        <Field label="Materijal" required>
                            <button type="button" className="ui-input ann-material-btn" data-selected={Boolean(selectedMaterial)} onClick={() => setMaterialPickerOpen(true)}>
                                <Package size={16} />
                                <span>{selectedMaterial ? formatPickedMaterial(selectedMaterial) : 'npr. Željezo HMS 1/2'}</span>
                            </button>
                        </Field>
                        <div className="ann-two">
                            <Field label="Očekivano (kg)">
                                <input type="number" min="0" className="ui-input" placeholder="0" value={formData.expectedKg} onChange={(e) => setFormData({ ...formData, expectedKg: e.target.value })} />
                            </Field>
                            <Field label="Tablice">
                                <input type="text" className="ui-input" placeholder="A12-K-345" value={formData.truck} onChange={(e) => setFormData({ ...formData, truck: e.target.value })} />
                            </Field>
                        </div>
                        <div className="ann-two">
                            <Field label="Datum">
                                <input type="date" className="ui-input" value={formData.expectedDate} onChange={(e) => setFormData({ ...formData, expectedDate: e.target.value })} />
                            </Field>
                            <Field label="Termin">
                                <input type="time" className="ui-input" value={formData.expectedTime} onChange={(e) => setFormData({ ...formData, expectedTime: e.target.value })} />
                            </Field>
                        </div>
                        <Field label="Narudžba (opciono)">
                            <Select className="ui-input" value={formData.contract} onChange={(e) => setFormData({ ...formData, contract: e.target.value })}>
                                <option value="">Bez narudžbe</option>
                                {contractChoices(formData.contract).map((contract) => <option key={contract.id} value={contract.id}>{contract.code || contract.id} — {contract.supplier?.name || '-'}</option>)}
                            </Select>
                        </Field>
                        {formError && <Alert tone="danger">{formError}</Alert>}
                        <Button type="submit" size="lg" block disabled={loading}>{loading ? 'Čuvanje...' : 'Sačuvaj najavu'}</Button>
                    </form>
                </section>
            </div>

            <MaterialPicker open={materialPickerOpen} onClose={() => setMaterialPickerOpen(false)} onSelect={({ material }) => { setSelectedMaterial(material); setFormError(''); }} />
            <Modal open={createSupplierOpen} onClose={() => setCreateSupplierOpen(false)} title="Novi dobavljač" width={480} zIndex={3500}>
                <Field label="Naziv dobavljača" required>
                    <input className="ui-input" value={newSupplierName} onChange={(e) => setNewSupplierName(e.target.value)} autoFocus />
                </Field>
                <div className="ui-modal-footer">
                    <Button variant="secondary" onClick={() => setCreateSupplierOpen(false)}>Odustani</Button>
                    <Button onClick={createSupplier}>Sačuvaj</Button>
                </div>
            </Modal>

            <Modal open={showEdit} onClose={() => { setShowEdit(false); setEditingAnn(null); }} title={`Uredi najavu ${editingAnn?.code || ''}`} width={640}>
                {editingAnn && (
                    <form onSubmit={handleSaveEdit}>
                        <div className="ui-form-grid">
                            <Field label="Dobavljač">
                                <Select className="ui-input" value={formData.supplierId} onChange={(e) => setFormData({ ...formData, supplierId: e.target.value })}>
                                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </Select>
                            </Field>
                            <Field label="Narudžba">
                                <Select className="ui-input" value={formData.contract} onChange={(e) => setFormData({ ...formData, contract: e.target.value })}>
                                    <option value="">- Spot (bez narudžbe) -</option>
                                    {contractChoices(formData.contract).map((contract) => <option key={contract.id} value={contract.id}>{contract.code || contract.id} — {contract.supplier?.name || '-'}</option>)}
                                </Select>
                            </Field>
                            <Field label="Očekivana količina (kg)">
                                <input type="number" min="0" className="ui-input font-mono" value={formData.expectedKg} onChange={(e) => setFormData({ ...formData, expectedKg: e.target.value })} />
                            </Field>
                            <Field label="Tablice kamiona">
                                <input type="text" className="ui-input font-code" value={formData.truck} onChange={(e) => setFormData({ ...formData, truck: e.target.value })} />
                            </Field>
                            <Field label="Očekivani datum">
                                <input type="date" className="ui-input" value={formData.expectedDate} onChange={(e) => setFormData({ ...formData, expectedDate: e.target.value })} />
                            </Field>
                        </div>
                        <div className="ui-modal-footer">
                            <Button variant="secondary" onClick={() => { setShowEdit(false); setEditingAnn(null); }}>Odustani</Button>
                            <Button type="submit" disabled={loading}>{loading ? 'Čuvanje...' : 'Sačuvaj'}</Button>
                        </div>
                    </form>
                )}
            </Modal>

            <style>{`
                .ann-material-btn { display: flex; align-items: center; gap: 8px; text-align: left; cursor: pointer; color: var(--text-2); font-weight: 500; }
                .ann-material-btn svg { color: var(--primary); flex-shrink: 0; }
                .ann-material-btn[data-selected='true'] { background: var(--primary-50); border-color: var(--primary-200); color: var(--text); font-weight: 600; }
            `}</style>
            <style>{`
                .ann-week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; }
                .ann-grid { display: grid; grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); gap: 16px; align-items: start; }
                .ann-list-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 16px 18px; border-bottom: 1px solid var(--border-soft); }
                .ann-list-head h2 { font-size: 15px; font-weight: 600; }
                .ann-search { width: 230px; height: 36px; font-size: 13.5px; background: #f7f7f5; border-color: #ededea; }
                .ann-form { padding: 20px 22px; position: sticky; top: 0; }
                .ann-form h2 { font-size: 15px; font-weight: 600; }
                .ann-form > p { font-size: 13px; margin: 2px 0 18px; }
                .ann-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
                .ann-day { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 14px; border: 1px solid var(--border); background: var(--surface); text-align: left; color: var(--text); }
                .ann-day:hover:not(:disabled) { border-color: #d3d3ce; background: var(--surface); }
                .ann-day[data-today='true'] .ann-day-top span:first-child { color: var(--text); font-weight: 600; }
                .ann-day[aria-pressed='true'] .ann-day-top span:first-child { color: #fff; }
                .ann-day[aria-pressed='true'] { background: var(--ink); border-color: var(--ink); color: #fff; }
                .ann-day-top { display: flex; justify-content: space-between; font-size: 12.5px; font-weight: 500; color: var(--text-3); }
                .ann-day[aria-pressed='true'] .ann-day-top, .ann-day[aria-pressed='true'] .ann-day-kg, .ann-day[aria-pressed='true'] small { color: #b4b9c0; }
                .ann-day b { font: 600 24px var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .ann-day small { font: 500 13px var(--font-family); letter-spacing: 0; color: var(--text-3); }
                .ann-bar { height: 5px; border-radius: 999px; background: var(--border-soft); overflow: hidden; }
                .ann-bar i { display: block; height: 100%; border-radius: 999px; background: var(--ink); }
                .ann-day[aria-pressed='true'] .ann-bar { background: #2a2f37; }
                .ann-day[aria-pressed='true'] .ann-bar i { background: #fff; }
                .ann-day-kg { font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                @media (max-width: 1100px) { .ann-grid { grid-template-columns: minmax(0, 1fr); } .ann-form { position: static; } }
                @media (max-width: 900px) { .ann-week { grid-template-columns: repeat(7, minmax(92px, 1fr)); overflow-x: auto; padding-bottom: 4px; } .ann-search { width: 100%; } }
            `}</style>
        </div>
    );
}
