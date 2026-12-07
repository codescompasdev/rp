'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { PackageSearch, Plus } from 'lucide-react';
import Modal from '@/components/UI/Modal';
import SearchInput from '@/components/UI/SearchInput';
import Field from '@/components/UI/Field';
import Button from '@/components/UI/Button';
import Alert from '@/components/UI/Alert';
import EmptyState from '@/components/UI/EmptyState';
import { metalPalette } from '@/components/UI/MetalArt';
import api from '@/lib/api';
import { fmtNum } from '@/lib/format';
import { displayCode, materialType, normalizeApiList, toPickedMaterial } from '@/lib/materialsAdapter';
import { revealIn } from '@/lib/motion';

const ALL = '__all__';
const fold = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj');
const emptyNew = { name: '', categoryId: '', newTypeMode: false, newType: '', code: '', buyPrice: '' };

export default function MaterialPicker({ open, onClose, onSelect, onMaterialCreated }) {
    const [search, setSearch] = useState('');
    const [type, setType] = useState(ALL);
    const [materials, setMaterials] = useState([]);
    const [stockById, setStockById] = useState(new Map());
    const [types, setTypes] = useState([]);
    const [loading, setLoading] = useState(false);
    const [createOpen, setCreateOpen] = useState(false);
    const [createLoading, setCreateLoading] = useState(false);
    const [createError, setCreateError] = useState('');
    const [newMaterial, setNewMaterial] = useState(emptyNew);
    const gridRef = useRef(null);

    const fetchAll = () => {
        setLoading(true);
        return Promise.all([
            api.get('/materials').then(normalizeApiList).catch(() => []),
            api.get('/inventory/grid').then(normalizeApiList).catch(() => []),
            api.get('/materials/taxonomy/tree').then(normalizeApiList).catch(() => []),
        ]).then(([mats, grid, tree]) => {
            setMaterials(mats);
            setStockById(new Map(grid.map((row) => [row.materialId, Number(row.stockKg || 0)])));
            setTypes(tree);
        }).finally(() => setLoading(false));
    };

    useEffect(() => {
        if (!open) return;
        setSearch('');
        setCreateOpen(false);
        fetchAll();
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    const typeCounts = useMemo(() => {
        const counts = new Map();
        for (const m of materials) counts.set(materialType(m), (counts.get(materialType(m)) || 0) + 1);
        // isti redoslijed kao na stranici Materijali: tip sa najviše materijala prvi
        return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'bs'));
    }, [materials]);

    const filtered = useMemo(() => {
        const q = fold(search.trim());
        const rank = new Map(typeCounts.map(([name], i) => [name, i]));
        return materials
            .filter((m) => type === ALL || materialType(m) === type)
            .filter((m) => !q || fold(`${m.name} ${displayCode(m.code)} ${materialType(m)}`).includes(q))
            .sort((a, b) => rank.get(materialType(a)) - rank.get(materialType(b)) || String(a.name).localeCompare(String(b.name), 'bs', { numeric: true }));
    }, [materials, search, type, typeCounts]);

    // filtered je složen po tipu, pa su grupe istim redom (prvi red = ono što Enter bira)
    const groups = useMemo(() => {
        const map = new Map();
        for (const m of filtered) map.set(materialType(m), [...(map.get(materialType(m)) || []), m]);
        return [...map];
    }, [filtered]);

    useEffect(() => {
        if (open && gridRef.current) revealIn(gridRef.current.children, { stagger: 0.03 });
    }, [open, type, materials]);

    const pick = (material) => {
        onSelect?.({ material: toPickedMaterial(material), variant: null });
        onClose?.();
    };

    const openCreate = () => {
        const currentType = types.find((t) => t.name === type);
        setNewMaterial({ ...emptyNew, name: search.trim(), categoryId: currentType?.id || types[0]?.id || '' });
        setCreateError('');
        setCreateOpen(true);
    };

    const createMaterial = async () => {
        const name = newMaterial.name.trim();
        const newType = newMaterial.newTypeMode ? newMaterial.newType.trim() : '';
        if (!name) return setCreateError('Upiši naziv materijala.');
        if (newMaterial.newTypeMode ? !newType : !newMaterial.categoryId) return setCreateError('Odaberi ili upiši tip materijala.');
        try {
            setCreateLoading(true);
            const res = await api.post('/materials', {
                name,
                code: newMaterial.code.trim(),
                ...(newType ? { categoryName: newType } : { categoryId: newMaterial.categoryId }),
                baseUnit: 'KG',
                buyPrice: newMaterial.buyPrice,
            });
            const created = res?.data?.data;
            onMaterialCreated?.(created);
            if (created?.id) pick(created);
        } catch (error) {
            setCreateError(error?.response?.data?.error || 'Dodavanje materijala nije uspjelo.');
        } finally {
            setCreateLoading(false);
        }
    };

    if (!open) return null;

    return (
        <Modal open={open} onClose={onClose} title="Odaberi materijal" subtitle={loading ? 'Učitavam…' : `${filtered.length} materijala`} width={980} zIndex={3500}>
            <div className="mp-top">
                <SearchInput
                    value={search}
                    onChange={setSearch}
                    placeholder="Kucaj naziv, npr. željezo, bakar, felge…"
                    autoFocus
                    onKeyDown={(e) => { if (e.key === 'Enter' && filtered[0]) pick(filtered[0]); }}
                />
                <Button variant="secondary" icon={Plus} onClick={openCreate}>Novi materijal</Button>
            </div>

            <div className="mp-types" role="tablist" aria-label="Tip materijala">
                <button type="button" role="tab" aria-selected={type === ALL} className="mp-type" data-active={type === ALL} onClick={() => setType(ALL)}>
                    Sve <span>{materials.length}</span>
                </button>
                {typeCounts.map(([name, count]) => (
                    <button key={name} type="button" role="tab" aria-selected={type === name} className="mp-type" data-active={type === name} onClick={() => setType(name)}>
                        {name} <span>{count}</span>
                    </button>
                ))}
            </div>

            {createOpen && (
                <div className="mp-create">
                    <div className="ui-section-title">Novi materijal</div>
                    <div className="ui-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                        <Field label="Naziv" required>
                            <input className="ui-input lg" value={newMaterial.name} onChange={(e) => setNewMaterial((p) => ({ ...p, name: e.target.value }))} placeholder="npr. Željezo E3" autoFocus />
                        </Field>
                        <Field label="Tip materijala" required>
                            <select className="ui-input lg" value={newMaterial.newTypeMode ? '__new__' : newMaterial.categoryId} onChange={(e) => setNewMaterial((p) => ({ ...p, newTypeMode: e.target.value === '__new__', categoryId: e.target.value === '__new__' ? p.categoryId : e.target.value }))}>
                                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                <option value="__new__">+ Novi tip…</option>
                            </select>
                        </Field>
                        {newMaterial.newTypeMode && (
                            <Field label="Naziv novog tipa" required>
                                <input className="ui-input lg" value={newMaterial.newType} onChange={(e) => setNewMaterial((p) => ({ ...p, newType: e.target.value }))} placeholder="npr. Prokrom" />
                            </Field>
                        )}
                        <Field label="Šifra artikla" hint="Opciono">
                            <input className="ui-input lg font-code" value={newMaterial.code} onChange={(e) => setNewMaterial((p) => ({ ...p, code: e.target.value.toUpperCase() }))} />
                        </Field>
                        <Field label="Otkupna cijena (KM/kg)" hint="Opciono">
                            <input className="ui-input lg" inputMode="decimal" value={newMaterial.buyPrice} onChange={(e) => setNewMaterial((p) => ({ ...p, buyPrice: e.target.value }))} placeholder="0,40" />
                        </Field>
                    </div>
                    {createError && <Alert tone="danger" style={{ marginTop: 12 }}>{createError}</Alert>}
                    <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
                        <Button variant="secondary" onClick={() => setCreateOpen(false)}>Odustani</Button>
                        <Button onClick={createMaterial} disabled={createLoading}>{createLoading ? 'Snimam…' : 'Sačuvaj i odaberi'}</Button>
                    </div>
                </div>
            )}

            <div className="mp-board" ref={gridRef}>
                {groups.map(([kind, items]) => (
                    <section key={kind} className="mp-col" aria-label={kind} style={{ borderTopColor: metalPalette(kind).mid }}>
                        <header className="mp-col-head"><b>{kind}</b><span>{items.length}</span></header>
                        {items.map((m) => {
                            const code = displayCode(m.code);
                            const stock = stockById.get(m.id) || 0;
                            return (
                                // Enter bira prvi red pretrage, zato je istaknut
                                <button type="button" key={m.id} className="mp-row" data-first={Boolean(search.trim()) && m.id === filtered[0]?.id} onClick={() => pick(m)}>
                                    <span className="mp-name"><b>{m.name}</b>{code && <small>{code}</small>}</span>
                                    <span className="mp-stock" data-state={stock < -0.009 ? 'neg' : stock > 0.009 ? 'in' : 'out'}>{fmtNum(stock)} kg</span>
                                </button>
                            );
                        })}
                    </section>
                ))}
            </div>
            {!loading && filtered.length === 0 && (
                <EmptyState
                    icon={PackageSearch}
                    title={search ? `Nema materijala "${search}"` : 'Nema materijala'}
                    text="Ako ga nema u katalogu, dodaj ga odmah."
                    action={<Button variant="soft" icon={Plus} onClick={openCreate}>Dodaj novi materijal</Button>}
                />
            )}

            <style>{`
                .mp-top { display: flex; gap: 10px; align-items: center; }
                .mp-top > :first-child { flex: 1; }
                .mp-top .ui-input { height: 46px; font-size: 16px; }
                .mp-types { display: flex; gap: 6px; flex-wrap: wrap; margin: 12px 0; }
                .mp-type {
                    border: 1px solid var(--border); background: var(--surface); color: var(--text-2);
                    border-radius: 999px; min-height: 44px; padding: 0 16px; font-size: 14px; font-weight: 500; cursor: pointer;
                    display: inline-flex; gap: 8px; align-items: center; transition: background .15s, border-color .15s, color .15s;
                }
                .mp-type span { font-size: 12.5px; color: var(--text-3); }
                .mp-type:hover { border-color: var(--primary); }
                .mp-type[data-active="true"] { background: var(--text); border-color: var(--text); color: #fff; font-weight: 600; }
                .mp-type[data-active="true"] span { color: rgba(255,255,255,.75); }
                .mp-type:focus-visible, .mp-tile:focus-visible { outline: 3px solid var(--primary); outline-offset: 2px; }
                .mp-create { margin-bottom: 14px; border: 1px solid var(--border); padding: 16px; border-radius: var(--radius-lg); background: var(--surface-2); }
                .mp-board {
                    display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; align-items: start;
                    max-height: min(58vh, 600px); overflow-y: auto; padding: 2px;
                }
                .mp-col { border: 1px solid var(--border); border-top: 4px solid var(--border-strong); border-radius: 12px; background: var(--surface); overflow: hidden; }
                .mp-col-head { display: flex; justify-content: space-between; align-items: center; padding: 10px 14px; border-bottom: 1px solid var(--border); background: var(--surface-2); }
                .mp-col-head b { font-size: 14px; font-weight: 700; color: var(--text); }
                .mp-col-head span { font-size: 12.5px; color: var(--text-3); }
                .mp-row {
                    width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 48px; padding: 6px 14px;
                    border: 0; border-bottom: 1px solid var(--surface-3); background: transparent; text-align: left; cursor: pointer; font-family: inherit;
                    transition: background .12s;
                }
                .mp-row:last-child { border-bottom: 0; }
                .mp-row:hover, .mp-row[data-first="true"] { background: var(--surface-hover); }
                .mp-row:active { background: var(--surface-3); }
                .mp-row:focus-visible { outline: 3px solid var(--primary); outline-offset: -3px; }
                .mp-name { display: flex; flex-direction: column; min-width: 0; }
                .mp-name b { font-size: 14.5px; font-weight: 600; color: var(--text); line-height: 1.3; overflow-wrap: anywhere; }
                .mp-name small { font-family: var(--font-code); font-size: 11.5px; color: var(--text-3); }
                .mp-stock { font-size: 13.5px; font-weight: 600; color: var(--success-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
                .mp-stock[data-state="out"] { color: var(--text-3); font-weight: 500; }
                .mp-stock[data-state="neg"] { color: var(--danger-ink); }
                @media (max-width: 640px) {
                    .mp-top { flex-direction: column; align-items: stretch; }
                    .mp-board { grid-template-columns: 1fr; }
                }
            `}</style>
        </Modal>
    );
}
