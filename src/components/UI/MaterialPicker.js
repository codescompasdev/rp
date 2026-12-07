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
import Select from '@/components/UI/Select';

const ALL = '__all__';
const fmtPrice = (value) => Number(value || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
    const [active, setActive] = useState(0);
    const listRef = useRef(null);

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
        setActive(0);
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

    useEffect(() => { setActive(0); }, [search, type]);
    useEffect(() => {
        listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
    }, [active]);

    // strelice biraju red, Enter uzima označeni materijal
    const onSearchKey = (event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const dir = event.key === 'ArrowDown' ? 1 : -1;
            setActive((i) => Math.min(Math.max(i + dir, 0), Math.max(filtered.length - 1, 0)));
        } else if (event.key === 'Enter' && filtered[active]) {
            event.preventDefault();
            pick(filtered[active]);
        }
    };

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
        <Modal open={open} onClose={onClose} title="Odaberi materijal" subtitle={loading ? 'Učitavam…' : `${filtered.length} od ${materials.length} materijala`} width={1040} zIndex={3500}>
            <div className="mp-top">
                <SearchInput
                    value={search}
                    onChange={setSearch}
                    placeholder="Kucaj naziv ili šifru, npr. željezo, bakar, felge…"
                    autoFocus
                    onKeyDown={onSearchKey}
                    aria-controls="mp-list"
                />
                <Button variant="secondary" icon={Plus} onClick={openCreate}>Novi materijal</Button>
            </div>

            {createOpen && (
                <div className="mp-create">
                    <div className="ui-section-title">Novi materijal</div>
                    <div className="ui-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                        <Field label="Naziv" required>
                            <input className="ui-input lg" value={newMaterial.name} onChange={(e) => setNewMaterial((p) => ({ ...p, name: e.target.value }))} placeholder="npr. Željezo E3" autoFocus />
                        </Field>
                        <Field label="Tip materijala" required>
                            <Select className="ui-input lg" value={newMaterial.newTypeMode ? '__new__' : newMaterial.categoryId} onChange={(e) => setNewMaterial((p) => ({ ...p, newTypeMode: e.target.value === '__new__', categoryId: e.target.value === '__new__' ? p.categoryId : e.target.value }))}>
                                {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                <option value="__new__">+ Novi tip…</option>
                            </Select>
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

            <div className="mp-body">
                <nav className="mp-types" aria-label="Tip materijala">
                    <button type="button" className="mp-type" aria-pressed={type === ALL} onClick={() => setType(ALL)}>
                        <span className="mp-dot" style={{ background: 'var(--ink)' }} aria-hidden="true" />
                        <span className="mp-type-name">Svi materijali</span>
                        <small>{materials.length}</small>
                    </button>
                    {typeCounts.map(([name, count]) => (
                        <button key={name} type="button" className="mp-type" aria-pressed={type === name} onClick={() => setType(name)}>
                            <span className="mp-dot" style={{ background: metalPalette(name).mid }} aria-hidden="true" />
                            <span className="mp-type-name">{name}</span>
                            <small>{count}</small>
                        </button>
                    ))}
                </nav>

                <div className="mp-list" id="mp-list" role="listbox" aria-label="Materijali" ref={listRef}>
                    <div className="mp-head" aria-hidden="true">
                        <span>Materijal</span>
                        <span>Tip</span>
                        <span className="num">Otkup KM/kg</span>
                        <span className="num">Na stanju</span>
                    </div>
                    {filtered.map((m, i) => {
                        const code = displayCode(m.code);
                        const stock = stockById.get(m.id) || 0;
                        const kind = materialType(m);
                        return (
                            <button
                                type="button"
                                role="option"
                                key={m.id}
                                data-index={i}
                                aria-selected={i === active}
                                className="mp-row"
                                onMouseEnter={() => setActive(i)}
                                onClick={() => pick(m)}
                            >
                                <span className="mp-name">
                                    <span className="mp-dot" style={{ background: metalPalette(kind).mid }} aria-hidden="true" />
                                    <span><b>{m.name}</b>{code && <small>{code}</small>}</span>
                                </span>
                                <span className="mp-kind">{kind}</span>
                                <span className="num mp-price">{Number(m.buyPrice) > 0 ? fmtPrice(m.buyPrice) : '—'}</span>
                                <span className="num mp-stock" data-state={stock < -0.009 ? 'neg' : stock > 0.009 ? 'in' : 'out'}>{fmtNum(stock)} kg</span>
                            </button>
                        );
                    })}
                    {!loading && filtered.length === 0 && (
                        <EmptyState
                            icon={PackageSearch}
                            title={search ? `Nema materijala "${search}"` : 'Nema materijala'}
                            text="Ako ga nema u katalogu, dodaj ga odmah."
                            action={<Button variant="soft" icon={Plus} onClick={openCreate}>Dodaj novi materijal</Button>}
                        />
                    )}
                </div>
            </div>
            <div className="mp-hint" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> biraj red · <kbd>Enter</kbd> uzmi materijal · <kbd>Esc</kbd> zatvori</div>

            <style>{`
                .mp-top { display: flex; gap: 10px; align-items: center; }
                .mp-top > :first-child { flex: 1; }
                .mp-top .ui-input { height: 48px; font-size: 16px; }
                .mp-create { margin-top: 14px; border: 1px solid var(--border); padding: 16px; border-radius: var(--radius-lg); background: var(--surface-2); }
                .mp-body { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 14px; margin-top: 14px; }
                .mp-types { display: flex; flex-direction: column; gap: 2px; max-height: min(58vh, 560px); overflow-y: auto; }
                .mp-type { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 42px; padding: 0 12px; border: 0; border-radius: 10px; background: transparent; text-align: left; font-size: 14px; color: var(--text-2); white-space: nowrap; }
                .mp-type-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
                .mp-type small { font-size: 12.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .mp-type:hover { background: #f4f4f2; }
                .mp-type[aria-pressed='true'] { background: var(--surface-3); color: var(--text); font-weight: 600; }
                .mp-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
                .mp-list { border: 1px solid var(--border); border-radius: 14px; overflow-y: auto; max-height: min(58vh, 560px); background: var(--surface); }
                .mp-head, .mp-row { display: grid; grid-template-columns: minmax(0, 1fr) 130px 104px 116px; gap: 12px; align-items: center; padding: 0 16px; }
                .mp-head { position: sticky; top: 0; z-index: 1; height: 38px; background: var(--surface-2); border-bottom: 1px solid var(--border); font-size: 12px; font-weight: 500; color: var(--text-3); }
                .mp-row { width: 100%; min-height: 52px; border: 0; border-bottom: 1px solid var(--border-soft); background: transparent; text-align: left; font-family: inherit; font-size: 14px; cursor: pointer; }
                .mp-row:last-of-type { border-bottom: 0; }
                .mp-row[aria-selected='true'] { background: var(--surface-hover); box-shadow: inset 3px 0 0 var(--signal); }
                .mp-row:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
                .mp-name { display: flex; align-items: center; gap: 10px; min-width: 0; }
                .mp-name > span:last-child { display: flex; flex-direction: column; min-width: 0; }
                .mp-name b { font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .mp-name small { font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .mp-kind { color: var(--text-3); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .mp-price { color: var(--text-2); }
                .mp-stock { font-weight: 600; color: var(--success-ink); white-space: nowrap; }
                .mp-stock[data-state='out'] { color: var(--text-3); font-weight: 500; }
                .mp-stock[data-state='neg'] { color: var(--danger-ink); }
                .mp-hint { margin-top: 12px; font-size: 12.5px; color: var(--text-3); }
                .mp-hint kbd { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 5px; margin-right: 3px; border: 1px solid var(--border-strong); border-radius: 5px; background: var(--surface); font: 500 11px var(--font-family); color: var(--text-2); }
                @media (max-width: 760px) {
                    .mp-top { flex-direction: column; align-items: stretch; }
                    .mp-body { grid-template-columns: minmax(0, 1fr); }
                    .mp-types { flex-direction: row; overflow-x: auto; max-height: none; padding-bottom: 2px; }
                    .mp-type { width: auto; flex-shrink: 0; border: 1px solid var(--border); border-radius: 999px; min-height: 40px; }
                    .mp-type[aria-pressed='true'] { background: var(--ink); border-color: var(--ink); color: #fff; }
                    .mp-type[aria-pressed='true'] small { color: rgba(255,255,255,.7); }
                    .mp-head, .mp-row { grid-template-columns: minmax(0, 1fr) auto; }
                    .mp-head span:nth-child(2), .mp-head span:nth-child(3), .mp-kind, .mp-price { display: none; }
                    .mp-list { max-height: 56vh; }
                    .mp-hint { display: none; }
                }
            `}</style>
        </Modal>
    );
}
