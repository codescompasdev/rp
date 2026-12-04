'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Boxes,
    Download,
    FolderPlus,
    MapPin,
    PackageMinus,
    PackagePlus,
    Pencil,
    Plus,
    Trash2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import api from '@/lib/api';
import { getActiveCompanyId } from '@/lib/authStorage';
import { fmtMoney, fmtNum, toNum } from '@/lib/format';
import { displayCode, normalizeApiList } from '@/lib/materialsAdapter';
import { revealIn } from '@/lib/motion';
import Modal from '@/components/UI/Modal';
import PageHeader from '@/components/UI/PageHeader';
import MetalArt, { metalPalette } from '@/components/UI/MetalArt';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Alert from '@/components/UI/Alert';
import SearchInput from '@/components/UI/SearchInput';
import EmptyState from '@/components/UI/EmptyState';

const fold = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj');
const tons = (kg) => `${fmtNum(toNum(kg) / 1000, 2)} t`;
// unos sa zarezom ili tačkom: "0,40" i "0.40" su isto
const parseInput = (value) => toNum(String(value ?? '').trim().replace(/\s/g, '').replace(',', '.'), NaN);

const emptyMaterialForm = { code: '', name: '', categoryId: '', newTypeMode: false, newType: '', baseUnit: 'KG', buyPrice: '', basePrice: '' };
const ALL = '__all__';
const STOCK_LABEL = { in: 'Na stanju', out: 'Nema na stanju', neg: 'Minus' };
const stockState = (kg) => (toNum(kg) < -0.009 ? 'neg' : toNum(kg) > 0.009 ? 'in' : 'out');
const fmtPrice = (value) => toNum(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const countLabel = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'materijal' : 'materijala'}`;

export default function MaterialsPage() {
    const [rows, setRows] = useState([]);
    const [types, setTypes] = useState([]);
    const [locationName, setLocationName] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [status, setStatus] = useState({ tone: 'success', text: '' });
    const [search, setSearch] = useState('');
    const [onlyInStock, setOnlyInStock] = useState(false);
    const [sortKey, setSortKey] = useState('name');
    const [activeType, setActiveType] = useState(ALL);

    const [detail, setDetail] = useState(null);
    const [materialForm, setMaterialForm] = useState(null);
    const [typeForm, setTypeForm] = useState(null);
    const [stockForm, setStockForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState('');
    const boardRef = useRef(null);

    const say = (text, tone = 'success') => setStatus({ text, tone });

    const loadData = async () => {
        setLoading(true);
        setError('');
        try {
            const [gridRes, typesRes] = await Promise.all([
                api.get('/inventory/grid'),
                api.get('/materials/taxonomy/tree'),
            ]);
            setRows(normalizeApiList(gridRes));
            setTypes(normalizeApiList(typesRes));
        } catch {
            setError('Učitavanje materijala nije uspjelo. Osvježi stranicu.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadData();
        api.get('/locations')
            .then((res) => {
                const active = (res?.data?.data || []).find((row) => row.id === getActiveCompanyId());
                setLocationName(active?.name || '');
            })
            .catch(() => setLocationName(''));
    }, []);

    // kolone: jedan tip materijala = jedna kolona (i prazni tipovi, da se vidi gdje dodati)
    const columns = useMemo(() => {
        const q = fold(search.trim());
        const byType = new Map(types.map((t) => [t.name, { id: t.id, name: t.name, items: [] }]));
        for (const row of rows) {
            const name = row.category || 'Ostalo';
            if (!byType.has(name)) byType.set(name, { id: row.categoryId || null, name, items: [] });
            byType.get(name).items.push(row);
        }
        const sorter = {
            name: (a, b) => String(a.materialName).localeCompare(String(b.materialName), 'bs', { numeric: true }),
            stock: (a, b) => toNum(b.stockKg) - toNum(a.stockKg),
            code: (a, b) => String(displayCode(a.code) || '~').localeCompare(String(displayCode(b.code) || '~'), 'bs', { numeric: true }),
        }[sortKey];
        return [...byType.values()]
            .map((col) => {
                const typeMatch = q && fold(col.name).includes(q);
                const items = col.items
                    .filter((row) => !onlyInStock || Math.abs(toNum(row.stockKg)) > 0.009)
                    .filter((row) => !q || typeMatch || fold(`${row.materialName} ${displayCode(row.code)}`).includes(q))
                    .sort(sorter);
                return { ...col, items, count: col.items.length, totalKg: items.reduce((sum, row) => sum + toNum(row.stockKg), 0) };
            })
            .filter((col) => !(q || onlyInStock) || col.items.length)
            .filter((col) => activeType === ALL || col.name === activeType)
            // tip sa najviše materijala prvi (željezo), redoslijed se ne mijenja sa stanjem
            .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'bs'));
    }, [rows, types, search, onlyInStock, sortKey, activeType]);

    const typeChips = useMemo(() => {
        const counts = new Map(types.map((t) => [t.name, 0]));
        for (const row of rows) counts.set(row.category || 'Ostalo', (counts.get(row.category || 'Ostalo') || 0) + 1);
        return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'bs'));
    }, [rows, types]);

    useEffect(() => {
        if (!loading && boardRef.current) revealIn(boardRef.current.children);
    }, [loading, activeType]);

    const totalKg = rows.reduce((sum, row) => sum + toNum(row.stockKg), 0);
    const totalValue = rows.reduce((sum, row) => sum + Math.max(0, toNum(row.stockKg)) * toNum(row.avgBuyPrice), 0);
    const negative = rows.filter((row) => toNum(row.stockKg) < -0.009).length;

    /* ---------- Materijal ---------- */
    const openNewMaterial = (typeName) => {
        const type = types.find((t) => t.name === typeName) || types[0];
        setFormError('');
        setMaterialForm({ ...emptyMaterialForm, categoryId: type?.id || '', newTypeMode: !types.length });
    };

    const openEditMaterial = (row) => {
        setDetail(null);
        setFormError('');
        setMaterialForm({
            ...emptyMaterialForm,
            originalCode: row.code,
            code: displayCode(row.code),
            name: row.materialName || '',
            categoryId: row.categoryId || types.find((t) => t.name === row.category)?.id || '',
            baseUnit: row.unit || 'KG',
            buyPrice: row.buyPrice ? String(row.buyPrice).replace('.', ',') : '',
            basePrice: row.mktPrice ? String(row.mktPrice).replace('.', ',') : '',
        });
    };

    const saveMaterial = async (e) => {
        e.preventDefault();
        const f = materialForm;
        const name = f.name.trim();
        if (!name) return setFormError('Upiši naziv materijala.');
        if (f.newTypeMode ? !f.newType.trim() : !f.categoryId) return setFormError('Odaberi tip materijala.');
        const buyPrice = f.buyPrice === '' ? null : parseInput(f.buyPrice);
        const basePrice = f.basePrice === '' ? null : parseInput(f.basePrice);
        if (Number.isNaN(buyPrice) || Number.isNaN(basePrice)) return setFormError('Cijena mora biti broj (npr. 0,40).');
        const payload = {
            name,
            baseUnit: f.baseUnit,
            buyPrice,
            basePrice,
            ...(f.newTypeMode ? { categoryName: f.newType.trim() } : { categoryId: f.categoryId }),
        };
        // prazna šifra kod postojećeg materijala ostavlja njegovu internu šifru
        if (f.code.trim() || !f.originalCode) payload.code = f.code.trim();
        setSaving(true);
        setFormError('');
        try {
            if (f.originalCode) await api.put(`/materials/${encodeURIComponent(f.originalCode)}`, payload);
            else await api.post('/materials', payload);
            setMaterialForm(null);
            say(f.originalCode ? `Materijal "${name}" je sačuvan.` : `Materijal "${name}" je dodan.`);
            await loadData();
        } catch (err) {
            setFormError(err?.response?.data?.error || 'Čuvanje nije uspjelo.');
        } finally {
            setSaving(false);
        }
    };

    // obično brisanje; ako backend javi stanje (sa svih lokacija), pokaže tačno koliko i traži drugu potvrdu
    const deleteWithConfirm = async (url) => {
        try {
            return await api.delete(url);
        } catch (err) {
            if (err?.response?.status !== 409 || !err.response.data?.needsConfirm) throw err;
            if (!window.confirm(`⚠ ${err.response.data.error}\n\nNastaviti sa brisanjem?`)) return null;
            return api.delete(url, { params: { force: 1 } });
        }
    };
    const wipedText = (res) => {
        const wiped = res?.data?.data?.wiped || [];
        return wiped.length ? ` Sa stanja skinuto: ${wiped.join('; ')}.` : '';
    };

    const deleteMaterial = async (row) => {
        if (!window.confirm(`Obrisati materijal "${row.materialName}"?\n\nAko ima stara vaganja, ostaje u istoriji ali nestaje iz kataloga.`)) return;
        try {
            const res = await deleteWithConfirm(`/materials/${encodeURIComponent(row.code)}`);
            if (!res) return;
            setDetail(null);
            say((res?.data?.data?.archived
                ? `"${row.materialName}" je uklonjen iz kataloga (stara vaganja ostaju).`
                : `"${row.materialName}" je obrisan.`) + wipedText(res));
            await loadData();
        } catch (err) {
            say(err?.response?.data?.error || 'Brisanje nije uspjelo.', 'danger');
        }
    };

    /* ---------- Tip materijala ---------- */
    const saveType = async (e) => {
        e.preventDefault();
        const name = typeForm.name.trim();
        if (!name) return setFormError('Upiši naziv tipa.');
        setSaving(true);
        setFormError('');
        try {
            if (typeForm.id) await api.put(`/materials/taxonomy/categories/${typeForm.id}`, { name });
            else await api.post('/materials/taxonomy/categories', { name });
            setTypeForm(null);
            say(`Tip "${name}" je sačuvan.`);
            await loadData();
        } catch (err) {
            setFormError(err?.response?.data?.error || 'Čuvanje tipa nije uspjelo.');
        } finally {
            setSaving(false);
        }
    };

    const deleteType = async (col) => {
        if (!col.id || !window.confirm(`Obrisati tip "${col.name}"?`)) return;
        try {
            const res = await deleteWithConfirm(`/materials/taxonomy/categories/${col.id}`);
            if (!res) return;
            const n = res?.data?.data?.materials || 0;
            say(`Tip "${col.name}" je obrisan${n ? ` zajedno sa ${countLabel(n)}` : ''}.${wipedText(res)}`);
            await loadData();
        } catch (err) {
            say(err?.response?.data?.error || 'Brisanje tipa nije uspjelo.', 'danger');
        }
    };

    /* ---------- Stanje ---------- */
    const openStock = (row, mode) => {
        setDetail(null);
        setFormError('');
        setStockForm({ row, mode, quantity: '', unitPrice: row.avgBuyPrice ? String(Number(row.avgBuyPrice.toFixed(4))).replace('.', ',') : '', note: '' });
    };

    const saveStock = async (e) => {
        e.preventDefault();
        const quantity = parseInput(stockForm.quantity);
        const unitPrice = stockForm.unitPrice === '' ? 0 : parseInput(stockForm.unitPrice);
        if (!(quantity > 0)) return setFormError('Upiši količinu u kg (veću od 0).');
        if (Number.isNaN(unitPrice)) return setFormError('Cijena mora biti broj.');
        setSaving(true);
        setFormError('');
        try {
            await api.post(stockForm.mode === 'in' ? '/inventory/transactions/purchase' : '/inventory/transactions/sale', {
                materialId: stockForm.row.materialId,
                quantity,
                unitPrice,
                note: stockForm.note.trim() || null,
            });
            say(`${stockForm.mode === 'in' ? 'Dodano' : 'Skinuto'} ${fmtNum(quantity, 2)} kg — ${stockForm.row.materialName}.`);
            setStockForm(null);
            await loadData();
        } catch (err) {
            const msg = err?.response?.data?.error || '';
            setFormError(msg.startsWith('Insufficient stock') ? 'Nema toliko na stanju na ovoj lokaciji.' : msg || 'Promjena stanja nije uspjela.');
        } finally {
            setSaving(false);
        }
    };

    /* ---------- Excel ---------- */
    // ID kolona služi za kasniji uvoz nazad
    const exportExcel = () => {
        const data = columns.flatMap((col) => col.items.map((row) => ({
            ID: row.materialId,
            'Šifra': displayCode(row.code),
            Naziv: row.materialName,
            Tip: col.name,
            Jedinica: row.unit || 'KG',
            'Otkupna cijena (KM/kg)': toNum(row.buyPrice),
            'Prodajna cijena (KM/kg)': toNum(row.mktPrice),
            'Stanje (kg)': toNum(row.stockKg),
        })));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), 'Materijali');
        XLSX.writeFile(wb, `materijali_${locationName || 'sve'}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    return (
        <div className="ui-page">
            <PageHeader
                title="Materijali"
                subtitle={(
                    <span className="row" style={{ gap: 6 }}>
                        <MapPin size={14} /> Stanje za lokaciju: <b>{locationName || 'sve lokacije'}</b>
                    </span>
                )}
                actions={(
                    <>
                        <Button variant="secondary" icon={Download} onClick={exportExcel} disabled={loading || !rows.length}>Excel</Button>
                        <Button variant="secondary" icon={FolderPlus} onClick={() => { setFormError(''); setTypeForm({ id: null, name: '' }); }}>Novi tip</Button>
                        <Button icon={Plus} onClick={() => openNewMaterial()}>Novi materijal</Button>
                    </>
                )}
            />

            <div className="mat-toolbar">
                <SearchInput className="grow" value={search} onChange={setSearch} placeholder="Traži materijal ili šifru…" />
                <div className="mat-chips" role="group" aria-label="Tip materijala">
                    <button type="button" className="mat-chip" aria-pressed={activeType === ALL} onClick={() => setActiveType(ALL)}>
                        Sve <span>{rows.length}</span>
                    </button>
                    {typeChips.map(([name, count]) => (
                        <button key={name} type="button" className="mat-chip" aria-pressed={activeType === name} onClick={() => setActiveType(activeType === name ? ALL : name)}>
                            {name} <span>{count}</span>
                        </button>
                    ))}
                </div>
                <div className="mat-toolbar-end">
                    <select className="ui-input" value={sortKey} onChange={(e) => setSortKey(e.target.value)} aria-label="Redoslijed">
                        <option value="name">Po nazivu</option>
                        <option value="stock">Po stanju</option>
                        <option value="code">Po šifri</option>
                    </select>
                    <label className="mat-check">
                        <input type="checkbox" checked={onlyInStock} onChange={(e) => setOnlyInStock(e.target.checked)} />
                        Samo sa stanjem
                    </label>
                </div>
            </div>

            {!loading && !error && (
                <p className="mat-summary">
                    <span>Tipova: <b>{types.length}</b></span>
                    <span>Materijala: <b>{rows.length}</b></span>
                    <span>Ukupno na stanju: <b>{tons(totalKg)}</b></span>
                    <span>Vrijednost: <b>{fmtMoney(totalValue)}</b></span>
                    {negative > 0 && <span className="mat-summary-neg">U minusu: <b>{countLabel(negative)}</b></span>}
                </p>
            )}

            {status.text && <Alert tone={status.tone} onClose={() => say('')}>{status.text}</Alert>}

            {loading ? (
                <div className="mat-board">{[0, 1, 2].map((i) => <div key={i} className="ui-skeleton" style={{ height: 280, borderRadius: 14 }} />)}</div>
            ) : error ? (
                <Alert tone="danger">{error}</Alert>
            ) : !columns.length ? (
                <EmptyState icon={Boxes} title={search ? 'Nema rezultata' : 'Katalog je prazan'} text={search ? 'Probaj drugi naziv.' : 'Dodaj tip (npr. Željezo) pa materijale.'} />
            ) : (
                <div className="mat-board" ref={boardRef}>
                    {columns.map((col) => (
                        <section key={col.name} className="mat-col" aria-label={col.name} style={{ borderTopColor: metalPalette(col.name).mid }}>
                            <header className="mat-col-head">
                                <div style={{ minWidth: 0 }}>
                                    <h2>{col.name}</h2>
                                    <span>{countLabel(col.items.length)}</span>
                                </div>
                                <div className="mat-col-actions">
                                    <b>{tons(col.totalKg)}</b>
                                    <Button variant="soft" size="sm" icon={Plus} aria-label={`Dodaj materijal u ${col.name}`} title="Dodaj materijal" onClick={() => openNewMaterial(col.name)} />
                                    {col.id && <Button variant="ghost" size="sm" icon={Pencil} aria-label={`Preimenuj tip ${col.name}`} title="Preimenuj tip" onClick={() => { setFormError(''); setTypeForm({ id: col.id, name: col.name }); }} />}
                                    {col.id && <Button variant="ghost" size="sm" icon={Trash2} aria-label={`Obriši tip ${col.name}`} title="Obriši tip" onClick={() => deleteType(col)} />}
                                </div>
                            </header>
                            {col.items.length ? (
                                <div className="mat-table">
                                    <div className="mat-tr mat-th" aria-hidden="true">
                                        <span>Materijal</span>
                                        <span>Na stanju</span>
                                        <span>KM/kg</span>
                                    </div>
                                    {col.items.map((row) => {
                                        const code = displayCode(row.code);
                                        return (
                                            <button key={row.materialId} type="button" className="mat-tr mat-row" onClick={() => setDetail(row)}>
                                                <span className="mat-name"><b>{row.materialName}</b>{code && <small>{code}</small>}{row.archived && <small className="mat-archived">obrisan — ostalo stanje, obriši do kraja</small>}</span>
                                                <span className="mat-stock" data-state={stockState(row.stockKg)}>{fmtNum(row.stockKg)} kg</span>
                                                <span className="mat-price">{toNum(row.buyPrice) > 0 ? fmtPrice(row.buyPrice) : '—'}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : (
                                <p className="mat-empty">Nema materijala. Dodaj prvi na +.</p>
                            )}
                        </section>
                    ))}
                </div>
            )}

            {/* ---------- Detalj materijala: sve akcije na jednom mjestu ---------- */}
            <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail?.materialName} subtitle={detail ? `${detail.category}${displayCode(detail.code) ? ` · šifra ${displayCode(detail.code)}` : ''}` : ''} width={520}>
                {detail && (
                    <div className="stack" style={{ gap: 16 }}>
                        <div className="mat-card-art mat-detail-art" style={{ background: metalPalette(detail.category).bg }}>
                            <span className="mat-badge" data-state={stockState(detail.stockKg)}>{STOCK_LABEL[stockState(detail.stockKg)]}</span>
                            <MetalArt type={detail.category} width={150} />
                        </div>
                        <div className="mat-detail-stock">
                            <span>Na stanju ({locationName || 'sve lokacije'})</span>
                            <b data-neg={toNum(detail.stockKg) < 0}>{fmtNum(detail.stockKg, 2)} kg</b>
                            <small>{tons(detail.stockKg)} · otkup {fmtNum(detail.buyPrice, 2)} KM/kg · prodaja {fmtNum(detail.mktPrice, 2)} KM/kg</small>
                        </div>
                        <div className="mat-detail-actions">
                            <Button size="lg" variant="success" icon={PackagePlus} onClick={() => openStock(detail, 'in')}>Dodaj stanje</Button>
                            <Button size="lg" variant="secondary" icon={PackageMinus} onClick={() => openStock(detail, 'out')}>Skini stanje</Button>
                        </div>
                        <div className="row" style={{ justifyContent: 'space-between' }}>
                            <Button variant="ghost" icon={Trash2} onClick={() => deleteMaterial(detail)} style={{ color: 'var(--danger-ink)' }}>Obriši</Button>
                            <Button variant="secondary" icon={Pencil} onClick={() => openEditMaterial(detail)}>Uredi materijal</Button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* ---------- Novi / uredi materijal ---------- */}
            <Modal open={Boolean(materialForm)} onClose={() => !saving && setMaterialForm(null)} title={materialForm?.originalCode ? 'Uredi materijal' : 'Novi materijal'} width={560}>
                {materialForm && (
                    <form onSubmit={saveMaterial} className="stack" style={{ gap: 14 }}>
                        <div className="ui-form-grid">
                            <Field label="Naziv" required span="all">
                                <input className="ui-input lg" value={materialForm.name} onChange={(e) => setMaterialForm((p) => ({ ...p, name: e.target.value }))} placeholder="npr. Željezo E3" autoFocus />
                            </Field>
                            <Field label="Tip materijala" required>
                                <select className="ui-input lg" value={materialForm.newTypeMode ? '__new__' : materialForm.categoryId} onChange={(e) => setMaterialForm((p) => ({ ...p, newTypeMode: e.target.value === '__new__', categoryId: e.target.value === '__new__' ? p.categoryId : e.target.value }))}>
                                    {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                    <option value="__new__">+ Novi tip…</option>
                                </select>
                            </Field>
                            {materialForm.newTypeMode ? (
                                <Field label="Naziv novog tipa" required>
                                    <input className="ui-input lg" value={materialForm.newType} onChange={(e) => setMaterialForm((p) => ({ ...p, newType: e.target.value }))} placeholder="npr. Prokrom" />
                                </Field>
                            ) : (
                                <Field label="Šifra artikla" hint="Opciono — ukucaj svoju šifru">
                                    <input className="ui-input lg font-code" value={materialForm.code} onChange={(e) => setMaterialForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))} />
                                </Field>
                            )}
                            {materialForm.newTypeMode && (
                                <Field label="Šifra artikla" hint="Opciono">
                                    <input className="ui-input lg font-code" value={materialForm.code} onChange={(e) => setMaterialForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))} />
                                </Field>
                            )}
                            <Field label="Otkupna cijena (KM/kg)">
                                <input className="ui-input lg" inputMode="decimal" value={materialForm.buyPrice} onChange={(e) => setMaterialForm((p) => ({ ...p, buyPrice: e.target.value }))} placeholder="0,40" />
                            </Field>
                            <Field label="Prodajna cijena (KM/kg)">
                                <input className="ui-input lg" inputMode="decimal" value={materialForm.basePrice} onChange={(e) => setMaterialForm((p) => ({ ...p, basePrice: e.target.value }))} placeholder="0,45" />
                            </Field>
                            <Field label="Jedinica">
                                <select className="ui-input lg" value={materialForm.baseUnit} onChange={(e) => setMaterialForm((p) => ({ ...p, baseUnit: e.target.value }))}>
                                    <option value="KG">kg</option>
                                    <option value="KOM">kom</option>
                                </select>
                            </Field>
                        </div>
                        {formError && <Alert tone="danger">{formError}</Alert>}
                        <div className="row" style={{ justifyContent: 'flex-end' }}>
                            <Button variant="secondary" onClick={() => setMaterialForm(null)} disabled={saving}>Odustani</Button>
                            <Button type="submit" size="lg" disabled={saving}>{saving ? 'Snimam…' : 'Sačuvaj'}</Button>
                        </div>
                    </form>
                )}
            </Modal>

            {/* ---------- Tip materijala ---------- */}
            <Modal open={Boolean(typeForm)} onClose={() => !saving && setTypeForm(null)} title={typeForm?.id ? 'Preimenuj tip' : 'Novi tip materijala'} subtitle="npr. Željezo, Aluminijum, Bakar" width={440}>
                {typeForm && (
                    <form onSubmit={saveType} className="stack" style={{ gap: 14 }}>
                        <Field label="Naziv tipa" required>
                            <input className="ui-input lg" value={typeForm.name} onChange={(e) => setTypeForm((p) => ({ ...p, name: e.target.value }))} autoFocus />
                        </Field>
                        {formError && <Alert tone="danger">{formError}</Alert>}
                        <div className="row" style={{ justifyContent: 'flex-end' }}>
                            <Button variant="secondary" onClick={() => setTypeForm(null)} disabled={saving}>Odustani</Button>
                            <Button type="submit" size="lg" disabled={saving}>{saving ? 'Snimam…' : 'Sačuvaj'}</Button>
                        </div>
                    </form>
                )}
            </Modal>

            {/* ---------- Dodaj / skini stanje ---------- */}
            <Modal open={Boolean(stockForm)} onClose={() => !saving && setStockForm(null)} title={stockForm?.mode === 'in' ? 'Dodaj na stanje' : 'Skini sa stanja'} subtitle={stockForm ? `${stockForm.row.materialName} · trenutno ${fmtNum(stockForm.row.stockKg, 2)} kg` : ''} width={480}>
                {stockForm && (
                    <form onSubmit={saveStock} className="stack" style={{ gap: 14 }}>
                        <div className="ui-form-grid">
                            <Field label="Količina (kg)" required span="all">
                                <input className="ui-input lg" inputMode="decimal" value={stockForm.quantity} onChange={(e) => setStockForm((p) => ({ ...p, quantity: e.target.value }))} placeholder="npr. 1250" autoFocus />
                            </Field>
                            <Field label="Cijena (KM/kg)">
                                <input className="ui-input lg" inputMode="decimal" value={stockForm.unitPrice} onChange={(e) => setStockForm((p) => ({ ...p, unitPrice: e.target.value }))} />
                            </Field>
                            <Field label="Napomena">
                                <input className="ui-input lg" value={stockForm.note} onChange={(e) => setStockForm((p) => ({ ...p, note: e.target.value }))} placeholder="npr. inventura" />
                            </Field>
                        </div>
                        {formError && <Alert tone="danger">{formError}</Alert>}
                        <div className="row" style={{ justifyContent: 'flex-end' }}>
                            <Button variant="secondary" onClick={() => setStockForm(null)} disabled={saving}>Odustani</Button>
                            <Button type="submit" size="lg" variant={stockForm.mode === 'in' ? 'success' : 'primary'} disabled={saving}>{saving ? 'Snimam…' : stockForm.mode === 'in' ? 'Dodaj' : 'Skini'}</Button>
                        </div>
                    </form>
                )}
            </Modal>

            <style>{`
                .mat-toolbar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
                .mat-toolbar .grow { flex: 1 1 280px; max-width: 440px; }
                .mat-toolbar .ui-input { height: 46px; font-size: 14.5px; border-radius: 12px; }
                .mat-toolbar-end { display: flex; gap: 12px; align-items: center; margin-left: auto; }
                .mat-toolbar-end .ui-input { width: auto; }
                .mat-chips { display: flex; gap: 8px; flex-wrap: wrap; }
                .mat-chip {
                    min-height: 44px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface);
                    color: var(--text-2); font-size: 14px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; gap: 8px;
                    transition: background .15s, border-color .15s, color .15s;
                }
                .mat-chip span { font-size: 12.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .mat-chip:hover { border-color: var(--primary); }
                .mat-chip[aria-pressed="true"] { background: var(--text); border-color: var(--text); color: #fff; font-weight: 600; }
                .mat-chip[aria-pressed="true"] span { color: rgba(255,255,255,.75); }
                .mat-check { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; font-size: 14px; color: var(--text-2); cursor: pointer; white-space: nowrap; }
                .mat-check input { width: 18px; height: 18px; }
                .mat-summary { margin: 0; display: flex; flex-wrap: wrap; gap: 6px 24px; font-size: 15px; color: var(--text-2); }
                .mat-summary b { color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }
                .mat-summary-neg, .mat-summary-neg b { color: var(--danger-ink); }
                .mat-board { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 16px; align-items: start; }
                .mat-col { background: var(--surface); border: 1px solid var(--border); border-top: 4px solid var(--border-strong); border-radius: 14px; overflow: hidden; }
                .mat-col-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 10px 10px 16px; border-bottom: 1px solid var(--border); }
                .mat-col-head h2 { margin: 0; font-size: 16px; font-weight: 700; color: var(--text); }
                .mat-col-head span { font-size: 12.5px; color: var(--text-3); }
                .mat-col-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
                .mat-col-actions b { font-size: 16px; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; margin-right: 6px; white-space: nowrap; }
                .mat-table { display: flex; flex-direction: column; max-height: 560px; overflow-y: auto; }
                .mat-tr { display: grid; grid-template-columns: minmax(0, 1fr) 104px 56px; gap: 8px; align-items: center; padding: 0 16px; }
                .mat-th { position: sticky; top: 0; z-index: 1; min-height: 34px; background: var(--surface-2); border-bottom: 1px solid var(--border); font-size: 11.5px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; color: var(--text-3); }
                .mat-th span + span, .mat-stock, .mat-price { text-align: right; }
                .mat-row { width: 100%; min-height: 50px; border: 0; border-bottom: 1px solid var(--surface-3); background: transparent; text-align: left; cursor: pointer; font-family: inherit; transition: background .15s; }
                .mat-row:last-child { border-bottom: 0; }
                .mat-row:hover { background: var(--primary-50); }
                .mat-row:focus-visible { outline: 3px solid var(--primary); outline-offset: -3px; }
                .mat-name { display: flex; flex-direction: column; min-width: 0; padding: 6px 0; }
                .mat-name b { font-size: 14px; font-weight: 600; color: var(--text); line-height: 1.3; overflow-wrap: anywhere; }
                .mat-name small { font-family: var(--font-code); font-size: 11.5px; color: var(--text-3); }
                .mat-name small.mat-archived { font-family: inherit; color: var(--danger-ink); }
                .mat-stock { font-size: 14px; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
                .mat-stock[data-state="out"] { color: var(--text-3); font-weight: 500; }
                .mat-stock[data-state="neg"] { color: var(--danger-ink); }
                .mat-price { font-size: 13px; color: var(--text-2); font-variant-numeric: tabular-nums; }
                .mat-empty { margin: 0; padding: 16px; font-size: 13px; color: var(--text-3); }
                .mat-card-art { position: relative; border-radius: 12px; display: flex; align-items: center; justify-content: center; }
                .mat-badge { position: absolute; top: 10px; left: 10px; padding: 5px 10px; border-radius: 8px; font-size: 12px; font-weight: 600; color: #fff; background: #15803d; }
                .mat-badge[data-state="out"] { background: #64748b; }
                .mat-badge[data-state="neg"] { background: #dc2626; }
                .mat-detail-art { height: 140px; }
                .mat-detail-stock { display: grid; gap: 4px; padding: 16px; border-radius: 12px; background: var(--surface-2); border: 1px solid var(--border); }
                .mat-detail-stock span { font-size: 12.5px; color: var(--text-3); }
                .mat-detail-stock b { font-size: 30px; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
                .mat-detail-stock b[data-neg="true"] { color: var(--danger-ink); }
                .mat-detail-stock small { font-size: 12.5px; color: var(--text-3); }
                .mat-detail-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
                @media (max-width: 560px) {
                    .mat-board { grid-template-columns: 1fr; }
                    .mat-toolbar-end { margin-left: 0; }
                    .mat-detail-actions { grid-template-columns: 1fr; }
                }
            `}</style>
        </div>
    );
}
