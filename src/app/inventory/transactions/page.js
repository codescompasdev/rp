'use client';

import { useEffect, useState } from 'react';
import { ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, Package, Plus, Shuffle, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import Button from '@/components/UI/Button';
import Modal from '@/components/UI/Modal';
import MaterialPicker from '@/components/UI/MaterialPicker';
import PageHeader from '@/components/UI/PageHeader';
import Card from '@/components/UI/Card';
import StatCard from '@/components/UI/StatCard';
import Field from '@/components/UI/Field';
import Alert from '@/components/UI/Alert';
import Segmented from '@/components/UI/Segmented';
import SearchInput from '@/components/UI/SearchInput';
import EmptyState from '@/components/UI/EmptyState';
import { Badge } from '@/components/UI/Badge';
import { fmtDateTime, fmtKg, fmtMoney, fmtNum, fmtWeight } from '@/lib/format';
import { displayCode, formatPickedMaterial, normalizeApiList, resolveBackendMaterial } from '@/lib/materialsAdapter';

function matLabel(material) {
    const code = displayCode(material.code);
    return code ? `${material.name} (${code})` : material.name;
}

export default function TransactionsPage() {
    const [transactions, setTransactions] = useState([]);
    const [materials, setMaterials] = useState([]);
    const [formData, setFormData] = useState({
        materialId: '',
        quantity: '',
        type: 'purchase',
        materialLabel: '',
        outputMaterialId: '',
        outputQuantity: '',
        outputMaterialLabel: '',
        note: '',
    });
    const [materialPickerOpen, setMaterialPickerOpen] = useState(false);
    const [pickerTarget, setPickerTarget] = useState('input');
    const [sortingOutputs, setSortingOutputs] = useState([
        { materialId: '', materialLabel: '', quantity: '' },
    ]);
    const [submitError, setSubmitError] = useState('');
    const [groupFilter, setGroupFilter] = useState('ALL');
    const [search, setSearch] = useState('');
    const [detailTx, setDetailTx] = useState(null);

    const refreshMaterials = async () => {
        try {
            const response = await api.get('/materials');
            setMaterials(normalizeApiList(response));
        } catch {
            setMaterials([]);
        }
    };

    useEffect(() => {
        refreshMaterials();
        api.get('/inventory/transactions')
            .then((response) => setTransactions(normalizeApiList(response)))
            .catch(() => setTransactions([]));
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        try {
            if (!formData.materialId) {
                setSubmitError('Odaberi materijal koji je mapiran na backend katalog.');
                return;
            }
            const endpoint = `/inventory/transactions/${formData.type}`;
            if (formData.type === 'conversion') {
                if (!formData.materialId || !formData.outputMaterialId) {
                    setSubmitError('Odaberi ulazni i izlazni materijal za konverziju.');
                    return;
                }
                await api.post('/inventory/conversions', {
                    inputMaterialId: formData.materialId,
                    outputMaterialId: formData.outputMaterialId,
                    inputQtyKg: Number(formData.quantity || 0),
                    outputQtyKg: Number(formData.outputQuantity || 0),
                    note: formData.note || null,
                });
            } else if (formData.type === 'sorting') {
                const inputQty = Number(formData.quantity || 0);
                const outputs = sortingOutputs
                    .map((item) => ({
                        materialId: item.materialId,
                        qtyKg: Number(item.quantity || 0),
                    }))
                    .filter((item) => item.materialId && item.qtyKg > 0);

                if (!formData.materialId) {
                    setSubmitError('Odaberi ulazni materijal za sortiranje.');
                    return;
                }
                if (!outputs.length) {
                    setSubmitError('Dodaj bar jednu izlaznu stavku za sortiranje.');
                    return;
                }
                const outputTotal = outputs.reduce((sum, item) => sum + item.qtyKg, 0);
                if (Math.abs(outputTotal - inputQty) > 0.01) {
                    setSubmitError('Zbir izlaza mora biti jednak ulaznoj kolicini.');
                    return;
                }

                await api.post('/inventory/sorting', {
                    inputMaterialId: formData.materialId,
                    inputQtyKg: inputQty,
                    outputs,
                    note: formData.note || null,
                });
            } else {
                await api.post(endpoint, {
                    materialId: formData.materialId,
                    quantity: Number(formData.quantity || 0),
                    type: formData.type,
                    note: formData.note || null,
                });
            }
            const refreshed = await api.get('/inventory/transactions');
            setTransactions(normalizeApiList(refreshed));
            setSubmitError('');
            setFormData({
                materialId: '',
                quantity: '',
                type: 'purchase',
                materialLabel: '',
                outputMaterialId: '',
                outputQuantity: '',
                outputMaterialLabel: '',
                note: '',
            });
            setSortingOutputs([{ materialId: '', materialLabel: '', quantity: '' }]);
        } catch (err) {
            console.error(err);
            const message = err?.response?.data?.error;
            setSubmitError(message || 'Greška pri transakciji. Provjeri unos i pokušaj ponovo.');
        }
    };

    const sortingInputQty = Number(formData.quantity || 0);
    const sortingOutputTotal = sortingOutputs.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const sortingRemaining = sortingInputQty - sortingOutputTotal;

    const updateSortingOutput = (index, patch) => {
        setSortingOutputs((current) => current.map((item, itemIndex) => (
            itemIndex === index ? { ...item, ...patch } : item
        )));
    };

    const typeLabel = (row) => {
        if (row.type === 'purchase') return 'Nabavka';
        if (row.type === 'sale') return 'Prodaja';
        if (row.type === 'production_issue') return String(row.operationId || '').startsWith('SORT-') ? 'Sortiranje izlaz' : 'Konverzija izlaz';
        if (row.type === 'production_receipt') return String(row.operationId || '').startsWith('SORT-') ? 'Sortiranje ulaz' : 'Konverzija ulaz';
        if (row.type === 'adjustment') return 'Korekcija / storno';
        return row.type;
    };
    const typeGroup = (row) => {
        if (row.type === 'purchase') return 'IN';
        if (row.type === 'sale') return 'OUT';
        if (row.type === 'production_issue' || row.type === 'production_receipt') return 'PROC';
        return 'ADJ';
    };
    const typeTone = { IN: 'info', OUT: 'orange', PROC: 'violet', ADJ: 'neutral' };

    const q = search.trim().toLowerCase();
    const visibleTx = transactions.filter((row) => {
        if (groupFilter !== 'ALL' && typeGroup(row) !== groupFilter) return false;
        if (!q) return true;
        return [row.code, row.material?.code, row.material?.name, row.note, row.operationId].join(' ').toLowerCase().includes(q);
    });
    const sumKg = (group) => transactions.filter((row) => typeGroup(row) === group).reduce((sum, row) => sum + Number(row.quantityKg || 0), 0);
    const purchaseValue = transactions.filter((row) => row.type === 'purchase').reduce((sum, row) => sum + Number(row.total || 0), 0);
    const isProcess = formData.type === 'conversion' || formData.type === 'sorting';

    const materialButton = (label, placeholder, onClick) => (
        <button type="button" className="ui-input tx-material-btn" data-selected={Boolean(label)} onClick={onClick}>
            <Package size={16} />
            <span>{label || placeholder}</span>
        </button>
    );

    return (
        <div className="ui-page">
            <PageHeader
                title="Analiza i knjiženje"
                subtitle="Svako kretanje na skladištu — sa vage, otkupa, prodaje ili ručno · zadnjih 200 knjiženja za lokaciju"
            />

            <div className="ui-kpi-strip">
                <StatCard label="Ulaz (nabavka)" icon={ArrowDownToLine} value={fmtWeight(sumKg('IN'))} hint={`vrijednost ${fmtMoney(purchaseValue, 0)}`} />
                <StatCard label="Izlaz (prodaja)" icon={ArrowUpFromLine} tone="orange" value={fmtWeight(sumKg('OUT'))} />
                <StatCard label="Konverzije i sortiranja" icon={Shuffle} value={fmtNum(transactions.filter((row) => typeGroup(row) === 'PROC').length)} hint="knjiženja" />
                <StatCard label="Ukupno knjiženja" icon={ArrowLeftRight} value={fmtNum(transactions.length)} />
            </div>

            <div className="tx-grid">
                <Card flush>
                    <div className="ui-toolbar" style={{ padding: 14, borderBottom: '1px solid var(--border-soft)' }}>
                        <Segmented
                            options={[
                                { value: 'ALL', label: 'Sve' },
                                { value: 'IN', label: 'Ulaz' },
                                { value: 'OUT', label: 'Izlaz' },
                                { value: 'PROC', label: 'Konverzija / sortiranje' },
                                { value: 'ADJ', label: 'Korekcije' },
                            ]}
                            value={groupFilter}
                            onChange={setGroupFilter}
                            ariaLabel="Tip knjiženja"
                        />
                        <SearchInput className="grow" value={search} onChange={setSearch} placeholder="Pretraži šifru, materijal, napomenu..." />
                    </div>
                    {visibleTx.length === 0 ? (
                        <EmptyState title={transactions.length ? 'Nema knjiženja za odabrane filtere' : 'Nema transakcija za odabranu lokaciju'} />
                    ) : (
                        <div className="ui-table-wrap" style={{ maxHeight: 640 }}>
                            <table>
                                <thead>
                                    <tr>
                                        <th>Šifra</th>
                                        <th>Datum</th>
                                        <th>Tip</th>
                                        <th>Materijal</th>
                                        <th className="num">Količina</th>
                                        <th className="num">Cijena / kg</th>
                                        <th className="num">Ukupno</th>
                                        <th>Napomena</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleTx.map((row) => (
                                        <tr key={row.id} onClick={() => setDetailTx(row)} style={{ cursor: 'pointer' }}>
                                            <td className="font-code" style={{ fontSize: 12 }}>{row.code}</td>
                                            <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(row.createdAt)}</td>
                                            <td><Badge tone={typeTone[typeGroup(row)]}>{typeLabel(row)}</Badge></td>
                                            <td style={{ fontWeight: 500 }}>{row.material ? matLabel(row.material) : row.materialId}</td>
                                            <td className="num" style={{ fontWeight: 600 }}>{fmtKg(row.quantityKg, 2)}</td>
                                            <td className="num">{fmtNum(row.unitPrice, 2)}</td>
                                            <td className="num">{fmtMoney(row.total)}</td>
                                            <td className="muted" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.note || '—'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </Card>

                <aside className="ui-card tx-panel" aria-label="Novo knjiženje">
                    <h2>Novo knjiženje</h2>
                    <p className="muted">Ručno, za aktivnu lokaciju</p>
                        <form onSubmit={handleSubmit} className="stack" style={{ gap: 16 }}>
                            <div className="tx-types" role="radiogroup" aria-label="Vrsta knjiženja">
                                {[['purchase', 'Nabavka'], ['sale', 'Prodaja'], ['conversion', 'Konverzija'], ['sorting', 'Sortiranje']].map(([value, label]) => (
                                    <button key={value} type="button" role="radio" aria-checked={formData.type === value} className="tx-type" onClick={() => setFormData({ ...formData, type: value })}>{label}</button>
                                ))}
                            </div>
                            <div className="stack" style={{ gap: 14 }}>
                                <Field label={isProcess ? 'Ulazni materijal (skida se sa stanja)' : 'Materijal'} required>
                                    {materialButton(formData.materialLabel, 'Odaberi iz kataloga materijala', () => { setPickerTarget('input'); setMaterialPickerOpen(true); })}
                                </Field>
                                <Field label={isProcess ? 'Ulazna količina (kg)' : 'Količina (kg)'} required>
                                    <input type="number" className="ui-input font-mono" value={formData.quantity} onChange={(e) => setFormData({ ...formData, quantity: e.target.value })} required />
                                </Field>
                            </div>

                            {formData.type === 'conversion' && (
                                <div className="stack" style={{ gap: 14 }}>
                                    <Field label="Izlazni materijal (dodaje se na stanje)" required>
                                        {materialButton(formData.outputMaterialLabel, 'Odaberi izlazni materijal', () => { setPickerTarget('output'); setMaterialPickerOpen(true); })}
                                    </Field>
                                    <Field label="Izlazna količina (kg)" required>
                                        <input type="number" className="ui-input font-mono" value={formData.outputQuantity} onChange={(e) => setFormData({ ...formData, outputQuantity: e.target.value })} required />
                                    </Field>
                                </div>
                            )}

                            {formData.type === 'sorting' && (
                                <div className="ui-card" style={{ padding: 14, background: 'var(--surface-2)' }}>
                                    <div className="row-between" style={{ marginBottom: 10 }}>
                                        <b>Izlazne stavke sortiranja</b>
                                        <Button
                                            variant="soft"
                                            size="sm"
                                            icon={Plus}
                                            onClick={() => setSortingOutputs((current) => [...current, { materialId: '', materialLabel: '', quantity: '' }])}
                                        >
                                            Dodaj izlaz
                                        </Button>
                                    </div>
                                    <div className="stack" style={{ gap: 8 }}>
                                        {sortingOutputs.map((row, index) => (
                                            <div key={`sorting-output-${index}`} className="tx-sort-row">
                                                {materialButton(row.materialLabel, `Izlazni materijal #${index + 1}`, () => { setPickerTarget(`sorting-${index}`); setMaterialPickerOpen(true); })}
                                                <input
                                                    type="number"
                                                    className="ui-input font-mono"
                                                    placeholder="kg"
                                                    value={row.quantity}
                                                    onChange={(event) => updateSortingOutput(index, { quantity: event.target.value })}
                                                    required
                                                    aria-label={`Količina izlaza ${index + 1}`}
                                                />
                                                {sortingOutputs.length > 1 ? (
                                                    <Button
                                                        variant="ghost"
                                                        icon={Trash2}
                                                        aria-label="Ukloni stavku"
                                                        onClick={() => setSortingOutputs((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                                                    />
                                                ) : <span />}
                                            </div>
                                        ))}
                                    </div>
                                    <div style={{ marginTop: 10, fontSize: 12.5, fontWeight: 600, color: sortingRemaining === 0 ? 'var(--success-ink)' : 'var(--warning-ink)' }}>
                                        Preostalo za raspodjelu: {fmtNum(sortingRemaining, 2)} kg
                                    </div>
                                </div>
                            )}

                            <Field label="Napomena">
                                <input className="ui-input" value={formData.note} onChange={(e) => setFormData({ ...formData, note: e.target.value })} />
                            </Field>
                            {submitError && <Alert tone="danger">{submitError}</Alert>}
                            <Button type="submit" size="lg" block>Proknjiži</Button>
                        </form>
                </aside>
            </div>

            <Modal open={Boolean(detailTx)} onClose={() => setDetailTx(null)} title={detailTx ? `Knjiženje ${detailTx.code}` : ''} subtitle={detailTx ? typeLabel(detailTx) : ''} width={560}>
                {detailTx && (
                    <div className="stack" style={{ gap: 10, fontSize: 13 }}>
                        {[
                            ['Datum', fmtDateTime(detailTx.createdAt)],
                            ['Materijal', detailTx.material ? matLabel(detailTx.material) : detailTx.materialId],
                            ['Količina', fmtKg(detailTx.quantityKg, 2)],
                            ['Cijena / kg', `${fmtNum(detailTx.unitPrice, 4)} KM`],
                            ['Ukupno', fmtMoney(detailTx.total)],
                            ['Zona skladišta', detailTx.stock?.zone || '—'],
                            ['Operacija', detailTx.operationId || '—'],
                            ['Napomena', detailTx.note || '—'],
                        ].map(([label, value]) => (
                            <div key={label} className="row-between" style={{ alignItems: 'flex-start', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
                                <span className="muted">{label}</span>
                                <b style={{ textAlign: 'right', maxWidth: '65%', wordBreak: 'break-word' }}>{value}</b>
                            </div>
                        ))}
                    </div>
                )}
            </Modal>


            <MaterialPicker
                open={materialPickerOpen}
                onClose={() => setMaterialPickerOpen(false)}
                onSelect={({ material }) => {
                    const backendMaterial = resolveBackendMaterial(materials, material);
                    const immediateMaterialId = backendMaterial?.id || material.backendMaterialId || material.materialId || '';
                    if (String(pickerTarget).startsWith('sorting-')) {
                        const index = Number(String(pickerTarget).split('-')[1]);
                        if (Number.isFinite(index)) {
                            updateSortingOutput(index, {
                                materialId: immediateMaterialId,
                                materialLabel: formatPickedMaterial(material),
                            });
                        }
                    } else {
                        setFormData((prev) => {
                            if (pickerTarget === 'output') {
                                return {
                                    ...prev,
                                    outputMaterialId: immediateMaterialId,
                                    outputMaterialLabel: formatPickedMaterial(material),
                                };
                            }
                            return {
                                ...prev,
                                materialId: immediateMaterialId,
                                materialLabel: formatPickedMaterial(material),
                            };
                        });
                    }
                    setSubmitError('');
                }}
                onMaterialCreated={() => {
                    refreshMaterials();
                }}
            />

            <style>{`
                .tx-material-btn { display: flex; align-items: center; gap: 8px; text-align: left; cursor: pointer; color: var(--text-3); overflow: hidden; white-space: nowrap; }
                .tx-material-btn svg { color: var(--primary); flex-shrink: 0; }
                .tx-material-btn span { overflow: hidden; text-overflow: ellipsis; }
                .tx-material-btn[data-selected='true'] { color: var(--text); font-weight: 600; border-color: var(--ink); }
                .tx-sort-row { display: grid; grid-template-columns: minmax(0, 1fr) 100px 36px; gap: 8px; }
                .tx-grid { display: grid; grid-template-columns: minmax(0, 2fr) minmax(320px, 1fr); gap: 16px; align-items: start; }
                .tx-panel { padding: 20px 22px; position: sticky; top: 0; }
                .tx-panel h2 { font-size: 15px; font-weight: 600; }
                .tx-panel > p { font-size: 13px; margin: 2px 0 16px; }
                .tx-types { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
                .tx-type { height: 40px; border: 1px solid var(--border-strong); border-radius: 10px; background: var(--surface); font-size: 13.5px; font-weight: 500; color: var(--text); }
                .tx-type[aria-checked='true'] { border: 1.5px solid var(--ink); background: #f7f7f5; font-weight: 600; }
                @media (max-width: 1100px) { .tx-grid { grid-template-columns: minmax(0, 1fr); } .tx-panel { position: static; } }
            `}</style>
        </div>
    );
}
