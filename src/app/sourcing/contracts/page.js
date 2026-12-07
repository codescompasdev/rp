'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ClipboardList, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import Modal from '@/components/UI/Modal';
import MaterialPicker from '@/components/UI/MaterialPicker';
import PageHeader from '@/components/UI/PageHeader';
import StatCard from '@/components/UI/StatCard';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Segmented from '@/components/UI/Segmented';
import SearchInput from '@/components/UI/SearchInput';
import EmptyState from '@/components/UI/EmptyState';
import Alert from '@/components/UI/Alert';
import { Badge, StatusBadge } from '@/components/UI/Badge';
import OrderFormFields from '@/components/Orders/OrderFormFields';
import api from '@/lib/api';
import { fmtDate, fmtDateTime, fmtNum, fmtTime, fmtTons, kgToTonsInput, localYmd, toNum, tonsToKg } from '@/lib/format';
import { displayCode, formatPickedMaterial, normalizeApiList, resolveBackendMaterial } from '@/lib/materialsAdapter';
import {
    buildFormula,
    formulaLabel,
    lineRemainingKg,
    orderDirection,
    orderDoneKg,
    orderLines,
    orderPartnerName,
    orderPlannedKg,
    orderRemainingKg,
    parseFormula,
    PAYMENT_TERMS,
} from '@/lib/orders';
import Select from '@/components/UI/Select';
import { revealOnPhone } from '@/lib/revealOnPhone';

const EMPTY_FORM = {
    direction: 'BUY',
    partnerId: '',
    qtyMode: 'PER_MATERIAL',
    totalQtyT: '',
    tolerance: 5,
    formula: 'LME',
    formulaValue: '',
    paymentTerms: '',
    status: 'Aktivan',
    startDate: '',
    endDate: '',
};

const toIso = (d) => (d ? new Date(d).toISOString() : null);

const nowLocalInput = () => {
    const d = new Date();
    return `${localYmd(d)}T${fmtTime(d)}`;
};

/** "25,34 / 2.000 t" */
const tonsPair = (doneKg, plannedKg) => `${fmtNum(toNum(doneKg) / 1000, 3)} / ${fmtTons(plannedKg)}`;

const DIRECTION_FILTERS = [
    { value: 'ALL', label: 'Sve' },
    { value: 'BUY', label: 'Nabavka' },
    { value: 'SELL', label: 'Prodaja' },
];

const STATUS_FILTERS = [
    { value: 'ALL', label: 'Svi statusi' },
    { value: 'Aktivan', label: 'Aktivne' },
    { value: 'Završen', label: 'Završene' },
    { value: 'Otkazan', label: 'Otkazane' },
];

function DirectionBadge({ contract }) {
    const sell = orderDirection(contract) === 'SELL';
    return <Badge tone={sell ? 'orange' : 'info'}>{sell ? 'Prodaja' : 'Nabavka'}</Badge>;
}

export default function ContractsPage() {
    const [contractsList, setContractsList] = useState([]);
    const [suppliers, setSuppliers] = useState([]);
    const [customers, setCustomers] = useState([]);
    const [materials, setMaterials] = useState([]);
    const [filterDir, setFilterDir] = useState('ALL');
    const [filterStatus, setFilterStatus] = useState('ALL');
    const [search, setSearch] = useState('');
    const [listLoading, setListLoading] = useState(true);
    const [showNew, setShowNew] = useState(false);
    const [showEdit, setShowEdit] = useState(false);
    const [editingContract, setEditingContract] = useState(null);
    const [detailContract, setDetailContract] = useState(null);
    const [detailTickets, setDetailTickets] = useState([]);
    const [detailTransactions, setDetailTransactions] = useState([]);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState('');
    const [txFormOpen, setTxFormOpen] = useState(false);
    const [txForm, setTxForm] = useState({ date: '', materialId: '', qtyT: '', note: '' });
    const [txError, setTxError] = useState('');
    const [txSaving, setTxSaving] = useState(false);
    const [materialPickerOpen, setMaterialPickerOpen] = useState(false);
    const [items, setItems] = useState([]); // { materialId, label, qtyT, pricePerKg }
    const [partnerQuery, setPartnerQuery] = useState('');
    const [createPartnerOpen, setCreatePartnerOpen] = useState(false);
    const [newPartnerName, setNewPartnerName] = useState('');
    const [loading, setLoading] = useState(false);
    const [formError, setFormError] = useState('');
    const [formData, setFormData] = useState(EMPTY_FORM);
    const [pageInfo, setPageInfo] = useState('');

    const isBuy = formData.direction === 'BUY';
    const partners = isBuy ? suppliers : customers;

    const refreshContracts = async () => {
        const res = await api.get('/sourcing/contracts');
        setContractsList(normalizeApiList(res));
    };

    useEffect(() => {
        const load = async () => {
            try {
                const [contractsRes, suppliersRes, customersRes, materialsRes] = await Promise.all([
                    api.get('/sourcing/contracts'),
                    api.get('/sourcing/suppliers'),
                    api.get('/sourcing/customers'),
                    api.get('/materials'),
                ]);
                setContractsList(normalizeApiList(contractsRes));
                setSuppliers(normalizeApiList(suppliersRes));
                setCustomers(normalizeApiList(customersRes));
                setMaterials(normalizeApiList(materialsRes));
            } catch {
                setContractsList([]);
                setSuppliers([]);
                setCustomers([]);
                setMaterials([]);
            } finally {
                setListLoading(false);
            }
        };
        load();
    }, []);

    useEffect(() => {
        const selected = partners.find((p) => p.id === formData.partnerId);
        setPartnerQuery(selected?.name || '');
    }, [formData.partnerId, suppliers, customers, formData.direction]);

    const visibleContracts = useMemo(() => {
        const q = search.trim().toLowerCase();
        return contractsList.filter((c) => {
            if (filterDir !== 'ALL' && orderDirection(c) !== filterDir) return false;
            if (filterStatus !== 'ALL' && c.status !== filterStatus) return false;
            if (!q) return true;
            const haystack = [
                c.code,
                orderPartnerName(c),
                ...orderLines(c).map((l) => `${l.material?.code || ''} ${l.material?.name || ''}`),
            ].join(' ').toLowerCase();
            return haystack.includes(q);
        });
    }, [contractsList, filterDir, filterStatus, search]);

    const stats = useMemo(() => {
        const active = contractsList.filter((c) => c.status === 'Aktivan');
        return {
            active: active.length,
            buyRemaining: active.filter((c) => orderDirection(c) === 'BUY').reduce((sum, c) => sum + orderRemainingKg(c), 0),
            sellRemaining: active.filter((c) => orderDirection(c) === 'SELL').reduce((sum, c) => sum + orderRemainingKg(c), 0),
            finished: contractsList.filter((c) => c.status === 'Završen').length,
        };
    }, [contractsList]);

    const resolvePartnerId = (value) => {
        const normalized = String(value || '').trim().toLowerCase();
        if (!normalized) return '';
        const byId = partners.find((p) => p.id === value);
        if (byId) return byId.id;
        const byName = partners.find((p) => String(p.name || '').trim().toLowerCase() === normalized);
        return byName?.id || '';
    };

    const handlePartnerQueryChange = (value, opts = {}) => {
        setPartnerQuery(value);
        if (opts.reset) return;
        setFormData((prev) => ({ ...prev, partnerId: resolvePartnerId(value) }));
    };

    const createPartner = async () => {
        const name = String(newPartnerName || '').trim();
        if (!name) return;
        try {
            let created;
            if (isBuy) {
                created = await api.post('/sourcing/suppliers', { name, type: 'Partner', pdv: false, bonitet: 'B', balance: 0, active: true });
                setSuppliers(normalizeApiList(await api.get('/sourcing/suppliers')));
            } else {
                created = await api.post('/sourcing/customers', { name, country: 'BA', creditLimit: 0, balance: 0, blocked: false });
                setCustomers(normalizeApiList(await api.get('/sourcing/customers')));
            }
            const partner = created?.data?.data;
            if (partner?.id) {
                setFormData((prev) => ({ ...prev, partnerId: partner.id }));
                setPartnerQuery(partner.name || name);
            }
            setCreatePartnerOpen(false);
            setNewPartnerName('');
        } catch {
            setFormError('Kreiranje partnera nije uspjelo.');
        }
    };

    const addMaterial = (material) => {
        const backend = resolveBackendMaterial(materials, material);
        if (!backend?.id) {
            setFormError('Materijal nije pronađen u katalogu. Uskladi šifru u Materials katalogu.');
            return;
        }
        if (items.some((it) => it.materialId === backend.id)) {
            setFormError('Taj materijal je već na narudžbi.');
            return;
        }
        setFormError('');
        setItems((prev) => [...prev, { materialId: backend.id, label: formatPickedMaterial(material), qtyT: '', pricePerKg: null }]);
    };

    const validate = () => {
        if (!formData.partnerId) return `${isBuy ? 'Dobavljač' : 'Kupac'} je obavezan.`;
        if (!items.length) return 'Dodaj bar jedan materijal.';
        if (formData.qtyMode === 'PER_MATERIAL' && items.some((it) => !(tonsToKg(it.qtyT) > 0))) return 'Unesi količinu (t) za svaki materijal.';
        if (formData.qtyMode === 'TOTAL' && !(tonsToKg(formData.totalQtyT) > 0)) return 'Unesi ukupnu količinu narudžbe.';
        return '';
    };

    const buildItemsPayload = () => items.map((it) => ({
        materialId: it.materialId,
        qtyKg: formData.qtyMode === 'PER_MATERIAL' ? tonsToKg(it.qtyT) : null,
        pricePerKg: it.pricePerKg ?? null,
    }));

    const handleOpenNew = () => {
        setFormData(EMPTY_FORM);
        setItems([]);
        setPartnerQuery('');
        setFormError('');
        setShowNew(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const err = validate();
        if (err) { setFormError(err); return; }
        setLoading(true);
        try {
            const res = await api.post('/sourcing/contracts', {
                direction: formData.direction,
                partnerId: formData.partnerId,
                items: buildItemsPayload(),
                qtyMode: formData.qtyMode,
                totalQtyKg: formData.qtyMode === 'TOTAL' ? tonsToKg(formData.totalQtyT) : null,
                tolerance: formData.tolerance,
                formula: buildFormula(formData.formula, formData.formulaValue),
                paymentTerms: formData.paymentTerms,
                period: formData.startDate && formData.endDate ? `${formData.startDate} - ${formData.endDate}` : 'Spot',
                status: 'Aktivan',
                startDate: formData.startDate || null,
                endDate: formData.endDate || null,
            });
            await refreshContracts();
            setShowNew(false);
            const code = res?.data?.data?.code;
            setPageInfo(`Narudžba ${code || ''} je kreirana.`);
        } catch (error) {
            setFormError(error?.response?.data?.error || 'Kreiranje narudžbe nije uspjelo.');
        } finally {
            setLoading(false);
        }
    };

    const handleOpenEdit = (c) => {
        const { type, value } = parseFormula(c.formula);
        const direction = c.direction || 'BUY';
        setEditingContract(c);
        setFormData({
            direction,
            partnerId: direction === 'BUY' ? (c.supplierId || '') : (c.customerId || ''),
            qtyMode: c.qtyMode || 'PER_MATERIAL',
            totalQtyT: c.totalQtyKg ? kgToTonsInput(c.totalQtyKg) : '',
            tolerance: c.tolerance !== null && c.tolerance !== undefined ? Number(c.tolerance) : 5,
            formula: type,
            formulaValue: value,
            paymentTerms: c.paymentTerms || '',
            status: c.status || 'Aktivan',
            startDate: c.startDate ? String(c.startDate).slice(0, 10) : '',
            endDate: c.endDate ? String(c.endDate).slice(0, 10) : '',
        });
        setItems(orderLines(c).map((l) => ({
            materialId: l.materialId,
            label: `${l.material?.code || '-'} - ${l.material?.name || ''}`,
            qtyT: kgToTonsInput(l.qtyKg),
            pricePerKg: l.pricePerKg !== undefined && l.pricePerKg !== null ? Number(l.pricePerKg) : null,
        })));
        setFormError('');
        setDetailContract(null);
        setShowEdit(true);
    };

    const closeEdit = () => { setShowEdit(false); setEditingContract(null); };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editingContract) return;
        const err = validate();
        if (err) { setFormError(err); return; }
        setLoading(true);
        try {
            await api.put(`/sourcing/contracts/${editingContract.id}`, {
                items: buildItemsPayload(),
                qtyMode: formData.qtyMode,
                totalQtyKg: formData.qtyMode === 'TOTAL' ? tonsToKg(formData.totalQtyT) : null,
                tolerance: formData.tolerance !== '' ? Number(formData.tolerance) : null,
                formula: buildFormula(formData.formula, formData.formulaValue),
                paymentTerms: formData.paymentTerms,
                status: formData.status,
                period: formData.startDate && formData.endDate ? `${formData.startDate} - ${formData.endDate}` : editingContract.period || 'Spot',
                startDate: toIso(formData.startDate),
                endDate: toIso(formData.endDate),
            });
            await refreshContracts();
            setPageInfo(`Narudžba ${editingContract.code} je sačuvana.`);
            closeEdit();
        } catch (error) {
            setFormError(error?.response?.data?.error || 'Čuvanje nije uspjelo.');
        } finally {
            setLoading(false);
        }
    };

    const openDetail = async (c) => {
        setDetailContract(c);
        setDetailTickets([]);
        setDetailTransactions([]);
        setDetailError('');
        setTxFormOpen(false);
        setDetailLoading(true);
        const [ticketsRes, txRes] = await Promise.allSettled([
            api.get('/gate/tickets', { params: { contractId: c.id } }),
            api.get(`/sourcing/contracts/${c.id}/transactions`),
        ]);
        setDetailTickets(ticketsRes.status === 'fulfilled' ? normalizeApiList(ticketsRes.value) : []);
        setDetailTransactions(txRes.status === 'fulfilled' ? normalizeApiList(txRes.value) : []);
        setDetailLoading(false);
    };

    // backend vraća narudžbu sa novom ispunjenošću nakon knjiženja/storna
    const applyUpdatedContract = (updated) => {
        setDetailContract(updated);
        setContractsList((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    };

    const openTxForm = () => {
        const lines = orderLines(detailContract);
        setTxForm({
            date: nowLocalInput(),
            materialId: detailContract.qtyMode !== 'TOTAL' && lines.length === 1 ? lines[0].materialId : '',
            qtyT: '',
            note: '',
        });
        setTxError('');
        setTxFormOpen(true);
    };

    const handleTxSubmit = async (e) => {
        e.preventDefault();
        if (!detailContract) return;
        const qtyKg = tonsToKg(txForm.qtyT);
        if (!(qtyKg > 0)) { setTxError('Unesi količinu u tonama.'); return; }
        if (detailContract.qtyMode !== 'TOTAL' && !txForm.materialId) { setTxError('Odaberi materijal sa narudžbe.'); return; }
        setTxSaving(true);
        try {
            const res = await api.post(`/sourcing/contracts/${detailContract.id}/transactions`, {
                materialId: txForm.materialId || null,
                qtyKg,
                date: toIso(txForm.date),
                note: txForm.note,
            });
            const { transaction, contract } = res?.data?.data || {};
            if (contract) applyUpdatedContract(contract);
            if (transaction) setDetailTransactions((prev) => [transaction, ...prev]);
            setTxFormOpen(false);
        } catch (error) {
            setTxError(error?.response?.data?.error || 'Knjiženje nije uspjelo.');
        } finally {
            setTxSaving(false);
        }
    };

    const handleTxStorno = async (t) => {
        if (!detailContract) return;
        if (!window.confirm(`Stornirati ručni unos od ${fmtTons(t.qtyKg)}? Količina se vraća na narudžbu.`)) return;
        setDetailError('');
        try {
            const res = await api.post(`/sourcing/contracts/${detailContract.id}/transactions/${t.id}/storno`);
            const { transaction, contract } = res?.data?.data || {};
            if (contract) applyUpdatedContract(contract);
            if (transaction) setDetailTransactions((prev) => prev.map((x) => (x.id === transaction.id ? transaction : x)));
        } catch (error) {
            setDetailError(error?.response?.data?.error || 'Storno nije uspio.');
        }
    };

    const handleDelete = async (c) => {
        if (!window.confirm(`Obrisati narudžbu ${c.code}? Ovo se ne može poništiti. Vaganja ostaju, ali više nisu vezana za narudžbu.`)) return;
        try {
            await api.delete(`/sourcing/contracts/${c.id}`);
            setContractsList((prev) => prev.filter((x) => x.id !== c.id));
            if (detailContract?.id === c.id) setDetailContract(null);
            setPageInfo(`Narudžba ${c.code} je obrisana.`);
        } catch (error) {
            window.alert(error?.response?.data?.error || 'Brisanje nije uspjelo.');
        }
    };

    const formProps = {
        form: formData,
        setForm: setFormData,
        items,
        setItems,
        partners,
        partnerQuery,
        onPartnerQueryChange: handlePartnerQueryChange,
        onOpenMaterialPicker: () => setMaterialPickerOpen(true),
        onOpenCreatePartner: () => setCreatePartnerOpen(true),
        error: formError,
        datalistId: 'contracts-page-partners',
    };

    const detailLines = detailContract ? orderLines(detailContract) : [];
    const detailPlanned = detailContract ? orderPlannedKg(detailContract) : 0;
    const detailTolerance = toNum(detailContract?.tolerance);
    const detailIsSell = orderDirection(detailContract) === 'SELL';

    // vaganja i ručni unosi u jednoj listi; na ispunjenost idu samo zatvorena vaganja i neostornirani unosi
    const history = useMemo(() => {
        const weighings = detailTickets.map((t) => ({
            key: `w-${t.id}`,
            kind: 'weighing',
            date: t.date,
            source: t,
            material: t.material,
            qtyKg: t.net,
            status: t.status,
            counts: String(t.status || '').toLowerCase() === 'zatvoren',
        }));
        const manual = detailTransactions.map((t) => ({
            key: `m-${t.id}`,
            kind: 'manual',
            date: t.date,
            source: t,
            material: t.material,
            qtyKg: t.qtyKg,
            status: t.status,
            counts: t.status !== 'Storniran',
        }));
        const rows = [...weighings, ...manual].sort((a, b) => new Date(b.date) - new Date(a.date));
        const totals = rows.reduce((acc, r) => {
            if (r.counts) acc[r.kind] += toNum(r.qtyKg);
            return acc;
        }, { weighing: 0, manual: 0 });
        return { rows, totals };
    }, [detailTickets, detailTransactions]);

    const txQtyKg = tonsToKg(txForm.qtyT);
    const txRemainingNow = detailContract ? orderRemainingKg(detailContract) : 0;

    // panel detalja uvijek pokazuje neku narudžbu (prvu sa liste dok korisnik ne odabere)
    const firstVisibleId = visibleContracts[0]?.id;
    useEffect(() => {
        if (!listLoading && !detailContract && firstVisibleId) openDetail(visibleContracts[0]);
    }, [listLoading, firstVisibleId]); // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <div className="ui-page">
            <PageHeader
                title="Narudžbe"
                subtitle="Nabavka od dobavljača i prodaja kupcima — ispunjenost se ažurira automatski pri zatvaranju vaganja"
                actions={<Button icon={Plus} onClick={handleOpenNew}>Nova narudžba</Button>}
            />

            {pageInfo && <Alert tone="success" onClose={() => setPageInfo('')}>{pageInfo}</Alert>}

            <div className="ui-kpi-grid kpi-4">
                <StatCard label="Aktivne narudžbe" value={fmtNum(stats.active)} loading={listLoading} />
                <StatCard label="Preostalo za prijem" value={fmtTons(stats.buyRemaining)} hint="aktivne nabavke" loading={listLoading} />
                <StatCard label="Preostalo za isporuku" value={fmtTons(stats.sellRemaining)} hint="aktivne prodaje" loading={listLoading} />
                <StatCard label="Završene" value={fmtNum(stats.finished)} loading={listLoading} />
            </div>

            <div className="ord-grid">
                <section className="ui-card ord-list">
                    <div className="ord-tools">
                        <Segmented options={DIRECTION_FILTERS} value={filterDir} onChange={setFilterDir} ariaLabel="Vrsta narudžbe" />
                        <Select className="ui-input ord-status" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} aria-label="Status">
                            {STATUS_FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                        </Select>
                        <input className="ui-input ord-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Broj, partner ili materijal" aria-label="Pretraga narudžbi" />
                    </div>
                    {listLoading ? (
                        <div className="stack" style={{ padding: 18, gap: 10 }}>
                            {[0, 1, 2].map((i) => <div key={i} className="ui-skeleton" style={{ height: 64 }} />)}
                        </div>
                    ) : visibleContracts.length === 0 ? (
                        <EmptyState
                            icon={ClipboardList}
                            title={contractsList.length ? 'Nema narudžbi za odabrane filtere' : 'Još nema narudžbi'}
                            text={contractsList.length ? 'Promijeni filter ili pretragu.' : 'Kreiraj prvu narudžbu za nabavku ili prodaju.'}
                            action={!contractsList.length && <Button icon={Plus} onClick={handleOpenNew}>Nova narudžba</Button>}
                        />
                    ) : visibleContracts.map((c) => {
                        const planned = orderPlannedKg(c);
                        const done = orderDoneKg(c);
                        const pct = planned > 0 ? Math.min(100, Math.round((done / planned) * 100)) : 0;
                        const isSell = orderDirection(c) === 'SELL';
                        const mats = orderLines(c).map((l) => l.material?.name || l.material?.code).filter(Boolean).join(', ');
                        return (
                            <button key={c.id} type="button" className="ord-row" aria-current={detailContract?.id === c.id ? 'true' : undefined} onClick={() => { openDetail(c); revealOnPhone(() => document.querySelector('.ord-detail')); }}>
                                <span className="ord-row-top">
                                    <span className="ord-row-title">
                                        <b>{c.code || c.id}</b>
                                        <DirectionBadge contract={c} />
                                        <span className="ord-partner">{orderPartnerName(c) || '-'}</span>
                                    </span>
                                    <StatusBadge status={c.status} />
                                </span>
                                <span className="ord-progress">
                                    <span className="ord-track"><i style={{ width: `${pct}%`, background: isSell ? 'var(--out)' : 'var(--in)' }} /></span>
                                    <b>{pct}%</b>
                                </span>
                                <span className="ord-row-sub">
                                    <span>{mats || '—'}</span>
                                    <span>{fmtTons(orderRemainingKg(c))} preostalo{c.endDate ? ` · rok ${fmtDate(c.endDate)}` : ''}</span>
                                </span>
                            </button>
                        );
                    })}
                </section>

                <aside className="ui-card ord-detail" aria-label="Detalji narudžbe">
                    {!detailContract ? (
                        <div className="muted" style={{ padding: 22 }}>Odaberi narudžbu iz liste da vidiš ispunjenost i knjiženja.</div>
                    ) : (
                        <div className="ord-detail-body">
                            {(() => {
                                const done = orderDoneKg(detailContract);
                                const pct = detailPlanned > 0 ? Math.round((done / detailPlanned) * 100) : 0;
                                const dirColor = detailIsSell ? 'var(--out)' : 'var(--in)';
                                const isTotal = detailContract.qtyMode === 'TOTAL';
                                return (
                                    <>
                                        <div className="ord-doc">
                                            <div className="ord-doc-top">
                                                <span className="ord-doc-tag">{detailIsSell ? 'Prodaja · vaganje izlaz' : 'Nabavka · vaganje ulaz'}</span>
                                                <StatusBadge status={detailContract.status} />
                                            </div>
                                            <h2 className="ord-doc-code">{detailContract.code}</h2>
                                            <div className="ord-doc-partner">{orderPartnerName(detailContract) || '-'}</div>
                                            <div className="ord-doc-fill">
                                                <div className="ord-doc-pct">{detailPlanned > 0 ? pct : '—'}<small>%</small></div>
                                                <div className="ord-doc-fill-text">
                                                    <span>Ispunjeno <b>{fmtTons(done)}</b> od {fmtTons(detailPlanned)}</span>
                                                    <span>Preostalo <b>{fmtTons(orderRemainingKg(detailContract))}</b></span>
                                                </div>
                                            </div>
                                            <div className="ord-doc-track"><i style={{ width: `${Math.min(100, pct)}%`, background: dirColor }} /></div>
                                        </div>

                                        <div className="ord-actions">
                                            <Button icon={Pencil} onClick={() => handleOpenEdit(detailContract)}>Uredi narudžbu</Button>
                                            <Button variant="secondary" icon={Plus} onClick={openTxForm}>Ručni unos</Button>
                                            <Button variant="ghost" icon={Trash2} aria-label="Obriši narudžbu" title="Obriši narudžbu" onClick={() => handleDelete(detailContract)} />
                                        </div>

                                        <dl className="ord-spec">
                                            {[
                                                ['Period', detailContract.period || '-'],
                                                ['Početak', fmtDate(detailContract.startDate)],
                                                ['Kraj', fmtDate(detailContract.endDate)],
                                                ['Formula', formulaLabel(detailContract.formula)],
                                                ['Paritet', PAYMENT_TERMS.find((t) => t.value === detailContract.paymentTerms)?.label || detailContract.paymentTerms || '-'],
                                                ['Tolerancija', `±${fmtNum(detailTolerance, 2)}%`],
                                            ].map(([label, value]) => (
                                                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                                            ))}
                                        </dl>

                                        <section>
                                            <div className="ord-sec-head">
                                                <span className="pt-label" style={{ margin: 0 }}>Materijali</span>
                                                <span className="muted" style={{ fontSize: 12.5 }}>{isTotal ? 'ukupna količina za sve' : 'količina po materijalu'}</span>
                                            </div>
                                            <div className="ord-lines">
                                                {detailLines.length === 0 && <div className="muted" style={{ fontSize: 13 }}>Nema materijala na narudžbi.</div>}
                                                {detailLines.map((l) => {
                                                    const planned = toNum(l.qtyKg);
                                                    const linePct = planned > 0 ? Math.min(100, (toNum(l.doneKg) / planned) * 100) : 0;
                                                    const rem = lineRemainingKg(l);
                                                    const code = displayCode(l.material?.code);
                                                    return (
                                                        <div key={l.id || l.materialId} className="ord-line">
                                                            <div className="ord-line-top">
                                                                <span className="ord-line-name"><b>{l.material?.name || '-'}</b>{code && <small>{code}</small>}</span>
                                                                <span className="num">{isTotal ? fmtTons(l.doneKg) : tonsPair(l.doneKg, l.qtyKg)}</span>
                                                            </div>
                                                            {!isTotal && (
                                                                <>
                                                                    <div className="ord-line-track"><i style={{ width: `${linePct}%`, background: dirColor }} /></div>
                                                                    {rem !== null && <div className="ord-line-rem">preostalo {fmtTons(Math.max(0, rem))}</div>}
                                                                </>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </section>

                                        <section>
                                            <div className="ord-sec-head">
                                                <span className="pt-label" style={{ margin: 0 }}>Transakcije</span>
                                                <span className="muted" style={{ fontSize: 12.5 }}>vaganja {fmtTons(history.totals.weighing)} · ručno {fmtTons(history.totals.manual)}</span>
                                            </div>
                                            {detailError && <Alert tone="danger" onClose={() => setDetailError('')}>{detailError}</Alert>}
                                            {detailLoading ? (
                                                <div className="ui-skeleton" style={{ height: 60 }} />
                                            ) : history.rows.length === 0 ? (
                                                <div className="muted" style={{ fontSize: 13 }}>Još nema vaganja ni ručnih unosa na ovoj narudžbi.</div>
                                            ) : (
                                                <div className="ord-tx">
                                                    {history.rows.map((r) => (
                                                        <div key={r.key} className="ord-tx-row" data-void={!r.counts} data-storno={/storn/i.test(String(r.status || ''))}>
                                                            <div className="ord-tx-date"><b>{fmtDate(r.date)}</b><small>{fmtTime(r.date)}</small></div>
                                                            <div className="ord-tx-main">
                                                                <div className="ord-tx-title">
                                                                    {r.kind === 'weighing' ? <Badge tone="info">Vaganje</Badge> : <Badge tone="orange">Ručno</Badge>}
                                                                    {r.kind === 'weighing'
                                                                        ? <Link href={`/gate/${r.source.id}`} className="ord-tx-doc">{r.source.code}</Link>
                                                                        : <span className="ord-tx-note">{r.source.note || 'Ručni unos'}</span>}
                                                                </div>
                                                                <div className="ord-tx-sub">
                                                                    {[
                                                                        r.kind === 'weighing' ? r.source.plate : (r.source.createdByName && `unio ${r.source.createdByName}`),
                                                                        r.material?.name || 'cijela narudžba',
                                                                    ].filter(Boolean).join(' · ')}
                                                                </div>
                                                            </div>
                                                            <div className="ord-tx-qty">
                                                                <b>{fmtTons(r.qtyKg)}</b>
                                                                <StatusBadge status={r.status} />
                                                            </div>
                                                            {r.kind === 'manual' && r.counts
                                                                ? <Button variant="ghost" size="sm" icon={Undo2} aria-label="Storniraj ručni unos" title="Storno" onClick={() => handleTxStorno(r.source)} />
                                                                : <span aria-hidden="true" />}
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                            <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                                                Računaju se zatvorena vaganja i ručni unosi; storno vraća količinu. Ručni unos ne mijenja stanje skladišta.
                                            </div>
                                        </section>
                                    </>
                                );
                            })()}
                        </div>
                    )}
                </aside>
            </div>

            <style>{`
                .ord-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(420px, 1fr); gap: 16px; align-items: start; }
                .ord-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--border-soft); }
                .ord-status { width: auto; min-width: 140px; height: 36px; font-size: 13.5px; }
                .ord-search { flex: 1 1 180px; height: 36px; font-size: 13.5px; background: #f7f7f5; border-color: #ededea; }
                .ord-row { display: flex; flex-direction: column; gap: 10px; width: 100%; padding: 16px 18px; border: 0; border-bottom: 1px solid var(--border-soft); border-radius: 0; background: transparent; text-align: left; color: var(--text); }
                .ord-row:hover:not(:disabled) { background: #fafaf8; }
                .ord-row[aria-current='true'] { background: #f7f7f5; box-shadow: inset 3px 0 0 var(--ink); }
                .ord-row-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
                .ord-row-title { display: flex; align-items: center; gap: 10px; min-width: 0; }
                .ord-row-title b { font-variant-numeric: tabular-nums; }
                .ord-partner { font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
                .ord-progress { display: flex; align-items: center; gap: 14px; }
                .ord-progress b { width: 44px; text-align: right; font-size: 13px; font-variant-numeric: tabular-nums; }
                .ord-track { flex: 1; height: 6px; border-radius: 999px; background: var(--border-soft); overflow: hidden; }
                .ord-track i { display: block; height: 100%; border-radius: 999px; }
                .ord-row-sub { display: flex; justify-content: space-between; gap: 12px; font-size: 12.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .ord-row-sub span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .ord-detail { position: sticky; top: 0; max-height: calc(100vh - 150px); overflow-y: auto; }
                .ord-detail-body { padding: 12px; display: flex; flex-direction: column; gap: 18px; }
                .ord-detail-body > section { padding: 0 8px; }
                .ord-doc { padding: 18px 20px 20px; border-radius: 12px; background: var(--ink); color: #fff; }
                .ord-doc-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
                .ord-doc-tag { font: 600 10.5px var(--font-display); letter-spacing: .12em; text-transform: uppercase; color: #9aa0a8; }
                .ord-doc-code { margin-top: 10px; font: 600 30px/1.05 var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; color: #fff; }
                .ord-doc-partner { margin-top: 4px; font-size: 14.5px; color: #c4c8ce; }
                .ord-doc-fill { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-top: 22px; }
                .ord-doc-pct { font: 600 44px/1 var(--font-display); letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
                .ord-doc-pct small { font-size: 18px; color: #9aa0a8; margin-left: 2px; }
                .ord-doc-fill-text { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 13px; color: #9aa0a8; font-variant-numeric: tabular-nums; text-align: right; }
                .ord-doc-fill-text b { color: #fff; font-weight: 600; }
                .ord-doc-track { height: 6px; margin-top: 12px; border-radius: 999px; background: rgba(255,255,255,.12); overflow: hidden; }
                .ord-doc-track i { display: block; height: 100%; border-radius: 999px; }
                .ord-actions { display: flex; gap: 8px; padding: 0 8px; }
                .ord-actions > :last-child { margin-left: auto; color: var(--danger-ink); }
                .ord-spec { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0 8px; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
                .ord-spec div { padding: 10px 12px; border-right: 1px solid var(--border-soft); border-bottom: 1px solid var(--border-soft); min-width: 0; }
                .ord-spec div:nth-child(3n) { border-right: 0; }
                .ord-spec div:nth-last-child(-n + 3) { border-bottom: 0; }
                .ord-spec dt { font: 600 10.5px var(--font-display); letter-spacing: .1em; text-transform: uppercase; color: var(--text-3); }
                .ord-spec dd { margin: 4px 0 0; font-weight: 600; font-size: 14px; overflow-wrap: anywhere; }
                .ord-sec-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 10px; }
                .ord-lines { display: flex; flex-direction: column; gap: 12px; }
                .ord-line-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; font-size: 14px; }
                .ord-line-name { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
                .ord-line-name b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .ord-line-name small { font-size: 12px; color: var(--text-3); }
                .ord-line-top .num { font-weight: 600; white-space: nowrap; }
                .ord-line-track { height: 6px; margin-top: 7px; border-radius: 999px; background: var(--border-soft); overflow: hidden; }
                .ord-line-track i { display: block; height: 100%; border-radius: 999px; }
                .ord-line-rem { margin-top: 4px; font-size: 12px; color: var(--text-3); text-align: right; font-variant-numeric: tabular-nums; }
                .ord-tx { border: 1px solid var(--border); border-radius: 12px; overflow: hidden; max-height: 360px; overflow-y: auto; }
                .ord-tx-row { display: grid; grid-template-columns: 76px minmax(0, 1fr) auto 32px; gap: 12px; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--border-soft); }
                .ord-tx-row:last-child { border-bottom: 0; }
                .ord-tx-row[data-void='true'] { opacity: .5; }
                .ord-tx-row[data-storno='true'] .ord-tx-qty b { text-decoration: line-through; }
                .ord-tx-date { display: flex; flex-direction: column; font-size: 13px; font-variant-numeric: tabular-nums; }
                .ord-tx-date b { font-weight: 600; }
                .ord-tx-date small { font-size: 12px; color: var(--text-3); }
                .ord-tx-main { min-width: 0; }
                .ord-tx-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
                .ord-tx-doc { font-weight: 600; font-size: 13.5px; color: var(--primary-ink); font-variant-numeric: tabular-nums; }
                .ord-tx-note { font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .ord-tx-sub { margin-top: 2px; font-size: 12.5px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .ord-tx-qty { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
                .ord-tx-qty b { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
                @media (max-width: 1100px) { .ord-grid { grid-template-columns: minmax(0, 1fr); } .ord-detail { position: static; max-height: none; } }
                @media (max-width: 640px) {
                    .ord-row { padding: 14px 16px; }
                    .ord-row-sub { flex-direction: column; gap: 2px; }
                    .ord-row-title { flex-wrap: wrap; row-gap: 4px; }
                    .ord-partner { flex-basis: 100%; white-space: normal; }
                    .ord-detail-body { padding: 10px; gap: 16px; }
                    .ord-detail-body > section { padding: 0 4px; }
                    .ord-doc { padding: 16px; }
                    .ord-doc-code { font-size: 26px; }
                    .ord-doc-pct { font-size: 38px; }
                    .ord-doc-fill { flex-wrap: wrap; }
                    .ord-actions { flex-wrap: wrap; padding: 0 4px; }
                    .ord-actions > .ui-btn:not(:last-child) { flex: 1 1 140px; }
                    .ord-spec { margin: 0 4px; grid-template-columns: repeat(2, minmax(0, 1fr)); }
                    .ord-spec div:nth-child(3n) { border-right: 1px solid var(--border-soft); }
                    .ord-spec div:nth-child(2n) { border-right: 0; }
                    .ord-spec div:nth-last-child(-n + 3) { border-bottom: 1px solid var(--border-soft); }
                    .ord-spec div:nth-last-child(-n + 2) { border-bottom: 0; }
                    .ord-tx { max-height: none; }
                    /* red 1: datum | količina, red 2: dokument, red 3: status | storno */
                    .ord-tx-row { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: 'date qty' 'main main' 'status act'; row-gap: 6px; }
                    .ord-tx-date { grid-area: date; flex-direction: row; align-items: baseline; gap: 8px; }
                    .ord-tx-main { grid-area: main; }
                    .ord-tx-qty { display: contents; }
                    .ord-tx-qty > b { grid-area: qty; }
                    .ord-tx-qty > :last-child { grid-area: status; justify-self: start; }
                    .ord-tx-row > :last-child { grid-area: act; justify-self: end; }
                }
            `}</style>


            {/* ---------- Ručna transakcija ---------- */}
            <Modal
                open={txFormOpen && Boolean(detailContract)}
                onClose={() => setTxFormOpen(false)}
                title="Ručna transakcija"
                subtitle={detailContract ? `${detailContract.code} · ${orderPartnerName(detailContract) || '-'} · ${detailIsSell ? 'isporučeno kupcu' : 'primljeno od dobavljača'}` : ''}
                width={560}
                zIndex={3500}
            >
                {detailContract && (
                    <form onSubmit={handleTxSubmit} className="stack" style={{ gap: 16 }}>
                        <div className="ui-form-grid">
                            <Field label="Datum i vrijeme" required>
                                <input type="datetime-local" className="ui-input" value={txForm.date} onChange={(e) => setTxForm((p) => ({ ...p, date: e.target.value }))} />
                            </Field>
                            <Field label={detailIsSell ? 'Isporučeno (t)' : 'Primljeno (t)'} required>
                                <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    className="ui-input font-mono"
                                    placeholder="0"
                                    autoFocus
                                    value={txForm.qtyT}
                                    onChange={(e) => setTxForm((p) => ({ ...p, qtyT: e.target.value }))}
                                />
                            </Field>
                            <Field label="Materijal" required={detailContract.qtyMode !== 'TOTAL'} span="all">
                                <Select className="ui-input" value={txForm.materialId} onChange={(e) => setTxForm((p) => ({ ...p, materialId: e.target.value }))}>
                                    <option value="">{detailContract.qtyMode === 'TOTAL' ? '- Cijela narudžba (bez materijala) -' : '- Odaberi materijal -'}</option>
                                    {detailLines.map((l) => {
                                        const rem = lineRemainingKg(l);
                                        return (
                                            <option key={l.id || l.materialId} value={l.materialId}>
                                                {`${l.material?.code || '-'} · ${l.material?.name || ''}${rem !== null ? ` (preostalo ${fmtTons(Math.max(0, rem))})` : ''}`}
                                            </option>
                                        );
                                    })}
                                </Select>
                            </Field>
                            <Field label="Napomena" span="all">
                                <input
                                    className="ui-input"
                                    placeholder="npr. dovezeno prije uvođenja vage, otpremnica br. ..."
                                    value={txForm.note}
                                    onChange={(e) => setTxForm((p) => ({ ...p, note: e.target.value }))}
                                />
                            </Field>
                        </div>

                        <div className="ui-card" style={{ padding: 14, background: 'var(--surface-2)' }}>
                            <div className="row-between" style={{ fontSize: 13 }}>
                                <span className="muted">Preostalo na narudžbi</span>
                                <span className="font-mono">
                                    <b>{fmtTons(txRemainingNow)}</b>
                                    {txQtyKg > 0 && <> → <b>{fmtTons(Math.max(0, txRemainingNow - txQtyKg))}</b></>}
                                </span>
                            </div>
                        </div>

                        {txError && <Alert tone="danger">{txError}</Alert>}

                        <div className="ui-modal-footer" style={{ marginTop: 0 }}>
                            <Button variant="secondary" onClick={() => setTxFormOpen(false)}>Odustani</Button>
                            <Button type="submit" disabled={txSaving}>{txSaving ? 'Knjiženje...' : 'Proknjiži'}</Button>
                        </div>
                    </form>
                )}
            </Modal>

            <Modal open={showNew} onClose={() => setShowNew(false)} title="Nova narudžba" subtitle="Nabavka ili prodaja sa jednim ili više materijala" width={780}>
                <form onSubmit={handleSubmit}>
                    <OrderFormFields {...formProps} isEdit={false} />
                    <div className="ui-modal-footer">
                        <Button variant="secondary" onClick={() => setShowNew(false)}>Odustani</Button>
                        <Button type="submit" disabled={loading}>{loading ? 'Čuvanje...' : 'Kreiraj narudžbu'}</Button>
                    </div>
                </form>
            </Modal>

            <Modal open={showEdit} onClose={closeEdit} title={`Uredi narudžbu ${editingContract?.code || ''}`} width={780}>
                {editingContract && (
                    <form onSubmit={handleSaveEdit}>
                        <OrderFormFields {...formProps} isEdit />
                        <div className="ui-modal-footer">
                            <Button variant="secondary" onClick={closeEdit}>Odustani</Button>
                            <Button type="submit" disabled={loading}>{loading ? 'Čuvanje...' : 'Sačuvaj'}</Button>
                        </div>
                    </form>
                )}
            </Modal>

            <MaterialPicker
                open={materialPickerOpen}
                onClose={() => setMaterialPickerOpen(false)}
                onSelect={({ material }) => { addMaterial(material); setMaterialPickerOpen(false); }}
            />

            <Modal open={createPartnerOpen} onClose={() => setCreatePartnerOpen(false)} title={isBuy ? 'Novi dobavljač' : 'Novi kupac'} width={480} zIndex={3500}>
                <Field label={isBuy ? 'Naziv dobavljača' : 'Naziv kupca'} required>
                    <input className="ui-input" value={newPartnerName} onChange={(e) => setNewPartnerName(e.target.value)} autoFocus />
                </Field>
                <div className="ui-modal-footer">
                    <Button variant="secondary" onClick={() => setCreatePartnerOpen(false)}>Odustani</Button>
                    <Button onClick={createPartner}>Sačuvaj</Button>
                </div>
            </Modal>
        </div>
    );
}
