'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Printer, RotateCcw } from 'lucide-react';
import api from '@/lib/api';
import MaterialPicker from '@/components/UI/MaterialPicker';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Alert from '@/components/UI/Alert';
import { fmtDateTime, fmtKg, fmtMoney, fmtNum, localYmd } from '@/lib/format';
import { printGoodsSlip } from '@/lib/slipPrint';
import { loadSellableStockByMaterial } from '@/lib/stock';
import { formatPickedMaterial, normalizeApiList, pickedMaterialName, resolveBackendMaterial, toPickedMaterial } from '@/lib/materialsAdapter';

const parseLocaleNumber = (value) => {
    const n = Number(String(value ?? '').trim().replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
};

const SLIP = {
    title: 'IZLAZ ROBE',
    partyLabel: 'Kupac',
    footLeft: 'Izdao:',
    footRightLabel: 'Primio (kupac):',
};

export default function RetailSalePage() {
    const [materials, setMaterials] = useState([]);
    const [customers, setCustomers] = useState([]);
    const [stock, setStock] = useState(new Map());
    const [materialPickerOpen, setMaterialPickerOpen] = useState(false);
    const [selectedMaterial, setSelectedMaterial] = useState(null);
    const [weightKg, setWeightKg] = useState('');
    const [pricePerKg, setPricePerKg] = useState('');
    const [buyerName, setBuyerName] = useState('');
    const [buyerDoc, setBuyerDoc] = useState('');
    const [rows, setRows] = useState([]);
    const [history, setHistory] = useState([]);
    const [dateFrom, setDateFrom] = useState(() => localYmd());
    const [dateTo, setDateTo] = useState(() => localYmd());
    const [formError, setFormError] = useState('');
    const [listError, setListError] = useState('');
    const [info, setInfo] = useState('');
    const [finalizing, setFinalizing] = useState(false);
    const [tileQuery, setTileQuery] = useState('');

    const refreshStock = () => loadSellableStockByMaterial().then(setStock).catch(() => setStock(new Map()));

    const refreshHistory = useCallback(async () => {
        const res = await api.get('/gate/tickets', {
            params: {
                type: 'POS_OUT',
                ...(dateFrom ? { dateFrom } : {}),
                ...(dateTo ? { dateTo } : {}),
            },
        });
        setHistory(normalizeApiList(res));
    }, [dateFrom, dateTo]);

    useEffect(() => {
        api.get('/materials').then((res) => setMaterials(normalizeApiList(res))).catch(() => setMaterials([]));
        api.get('/sourcing/customers').then((res) => setCustomers(normalizeApiList(res))).catch(() => setCustomers([]));
        refreshStock();
    }, []);

    useEffect(() => {
        refreshHistory().catch(() => setHistory([]));
    }, [refreshHistory]);

    const backendSelected = selectedMaterial ? resolveBackendMaterial(materials, selectedMaterial) : null;
    const reservedKg = (materialId) => rows.filter((r) => r.materialId === materialId).reduce((sum, r) => sum + r.weightKg, 0);
    const availableFor = (materialId) => {
        const entry = stock.get(materialId);
        return entry ? entry.sellable : 0;
    };
    const selectedAvailable = backendSelected?.id ? availableFor(backendSelected.id) - reservedKg(backendSelected.id) : null;

    const handleAddRow = () => {
        if (!selectedMaterial) {
            setFormError('Odaberi materijal prije dodavanja stavke.');
            return;
        }
        if (!backendSelected?.id) {
            setFormError('Materijal nije mapiran na katalog. Uskladi šifru u Materijalima.');
            return;
        }
        const qty = parseLocaleNumber(weightKg);
        const price = parseLocaleNumber(pricePerKg);
        if (qty <= 0) {
            setFormError('Količina mora biti veća od 0.');
            return;
        }
        if (price <= 0) {
            setFormError('Unesi prodajnu cijenu po kg.');
            return;
        }
        if (qty > selectedAvailable + 0.009) {
            setFormError(`Nedovoljno stanja: raspoloživo za prodaju ${fmtKg(Math.max(0, selectedAvailable), 2)}.`);
            return;
        }
        setRows((prev) => [...prev, {
            id: `${Date.now()}-${prev.length}`,
            materialId: backendSelected.id,
            materialCode: backendSelected.code,
            materialName: pickedMaterialName(selectedMaterial, backendSelected),
            label: formatPickedMaterial(selectedMaterial),
            weightKg: qty,
            pricePerKg: String(pricePerKg).trim(),
            total: qty * price,
        }]);
        // sljedeća stavka kreće od nule, inače bi opet dodala isti materijal (duplikat)
        setSelectedMaterial(null);
        setWeightKg('');
        setPricePerKg('');
        setFormError('');
    };

    const updateRow = (rowId, patch) => {
        setRows((prev) => prev.map((row) => {
            if (row.id !== rowId) return row;
            const next = { ...row, ...patch };
            const price = parseLocaleNumber(next.pricePerKg);
            return { ...next, total: next.weightKg * price };
        }));
    };

    const grandTotal = rows.reduce((sum, row) => sum + row.total, 0);
    const totalKg = rows.reduce((sum, row) => sum + row.weightKg, 0);

    const buyerSuggestions = useMemo(() => {
        const seen = new Set();
        return [...customers.map((c) => c.name), ...history.map((t) => t.driver)]
            .map((name) => String(name || '').trim())
            .filter((name) => {
                const key = name.toLowerCase();
                if (!name || seen.has(key)) return false;
                seen.add(key);
                return true;
            })
            .slice(0, 60);
    }, [customers, history]);

    const groups = useMemo(() => {
        const map = new Map();
        history.forEach((t) => {
            const key = t.slipGroupId || `single:${t.id}`;
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(t);
        });
        return Array.from(map.values()).map((tickets) => {
            const sorted = [...tickets].sort((a, b) => (Number(a.slipSeq) || 0) - (Number(b.slipSeq) || 0));
            const statuses = sorted.map((x) => String(x.status || '').toLowerCase());
            const allStorniran = statuses.every((st) => st === 'storniran');
            const anyStorniran = statuses.some((st) => st === 'storniran');
            return {
                key: sorted[0].slipGroupId || sorted[0].id,
                slipGroupId: sorted[0].slipGroupId,
                first: sorted[0],
                tickets: sorted,
                kgTotal: sorted.reduce((s, x) => s + Number(x.net || 0), 0),
                amountTotal: sorted.reduce((s, x) => s + Number(x.total || 0), 0),
                allStorniran,
                anyStorniran,
                canVoid: statuses.every((st) => st === 'completed'),
                materialsLabel: sorted.map((x) => x.material?.code || '-').join(', '),
            };
        }).sort((a, b) => new Date(b.first.date).getTime() - new Date(a.first.date).getTime());
    }, [history]);

    const periodTotals = groups
        .filter((g) => !g.allStorniran)
        .reduce((acc, g) => ({ count: acc.count + 1, kg: acc.kg + g.kgTotal, amount: acc.amount + g.amountTotal }), { count: 0, kg: 0, amount: 0 });

    const ticketsToItems = (tickets) => tickets.map((t) => ({
        materialName: t.material?.name || '',
        materialCode: t.material?.code || '',
        weightKg: Number(t.net || 0),
        pricePerKg: Number(t.pricePerKg || 0),
        total: Number(t.total || 0),
    }));

    const handleFinalize = async () => {
        if (finalizing) return;
        if (!rows.length) {
            setFormError('Dodaj barem jednu stavku prije završetka prodaje.');
            return;
        }
        if (!buyerName.trim()) {
            setFormError('Ime kupca je obavezno.');
            return;
        }
        // prozor za štampu otvaramo odmah (inače ga preglednik blokira nakon čekanja na server)
        const printWindow = window.open('', '_blank', 'width=900,height=700');
        if (printWindow?.document) printWindow.document.write('<div style="font-family:Arial;padding:16px">Priprema izlaza robe...</div>');
        setFinalizing(true);
        try {
            const createdAt = new Date().toISOString();
            const res = await api.post('/gate/retail-sale/batch', {
                buyer: buyerName.trim(),
                buyerDocument: buyerDoc || undefined,
                date: createdAt,
                lines: rows.map((row) => ({ materialId: row.materialId, qtyKg: row.weightKg, pricePerKg: parseLocaleNumber(row.pricePerKg) })),
            });
            const data = res?.data?.data || {};
            printGoodsSlip({
                ...SLIP,
                party: buyerName.trim(),
                doc: buyerDoc,
                items: rows.map((row) => ({ materialName: row.materialName, materialCode: row.materialCode, weightKg: row.weightKg, pricePerKg: parseLocaleNumber(row.pricePerKg), total: row.total })),
                createdAt,
                slipNo: data.displaySlipNo,
                targetWindow: printWindow,
            });
            setInfo(`Prodaja ${data.displaySlipNo || ''} je knjižena (${fmtKg(totalKg, 2)}, ${fmtMoney(grandTotal)}) i roba je skinuta sa stanja.`);
            setRows([]);
            setBuyerName('');
            setBuyerDoc('');
            setFormError('');
            await Promise.all([refreshHistory(), refreshStock()]);
        } catch (err) {
            if (printWindow && !printWindow.closed) printWindow.close();
            setFormError(err?.response?.data?.error || 'Prodaja nije uspjela. Provjeri vezu sa serverom i pokušaj ponovo.');
        } finally {
            setFinalizing(false);
        }
    };

    const handleReprint = (group) => {
        printGoodsSlip({
            ...SLIP,
            party: group.first.driver || '',
            doc: group.first.sellerDocument || '',
            items: ticketsToItems(group.tickets),
            createdAt: group.first.date,
            slipNo: group.first.code,
        });
    };

    const handleVoid = async (group) => {
        if (!window.confirm('Stornirati prodaju? Roba se vraća na stanje.')) return;
        setListError('');
        try {
            if (group.slipGroupId) {
                await api.post('/gate/retail-sale/void-group', { slipGroupId: group.slipGroupId });
            } else {
                await api.post(`/gate/tickets/${group.first.id}/void`, {});
            }
            setInfo(`Prodaja ${group.first.code} je stornirana i roba je vraćena na stanje.`);
            await Promise.all([refreshHistory(), refreshStock()]);
        } catch (err) {
            setListError(err?.response?.data?.error || 'Storno nije uspio.');
        }
    };

    const qtyPreview = parseLocaleNumber(weightKg);
    const shortForPreview = selectedAvailable !== null && qtyPreview > selectedAvailable + 0.009;

    // brzi izbor: materijali koji se mogu prodati (ima ih na stanju), najviše stanja prvo
    const quickMaterials = materials
        .map((m) => ({ m, available: availableFor(m.id) }))
        .filter(({ m, available }) => available > 0 && (!tileQuery.trim() || `${m.name} ${m.code}`.toLowerCase().includes(tileQuery.trim().toLowerCase())))
        .sort((a, b) => b.available - a.available)
        .slice(0, 12);
    const pickQuick = (m) => {
        setSelectedMaterial(toPickedMaterial(m));
        setPricePerKg(Number(m.basePrice || 0) > 0 ? String(Number(m.basePrice)) : '');
        setFormError('');
    };
    const isToday = dateFrom === localYmd() && dateTo === localYmd();

    return (
        <div className="ui-page">
            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <h1 className="ui-page-title">Prodaja na malo</h1>
                    <div className="ui-page-subtitle">Manje količine bez vage — roba se skida sa stanja i štampa se izlaz robe</div>
                </div>
                <div className="rs-stats">
                    <div><span>{isToday ? 'Danas' : 'U periodu'}</span><b>{fmtNum(periodTotals.count)} {periodTotals.count === 1 ? 'prodaja' : 'prodaja'}</b></div>
                    <div><span>Naplaćeno</span><b>{fmtMoney(periodTotals.amount, 0)}</b></div>
                </div>
            </div>

            {info && <Alert tone="success" onClose={() => setInfo('')}>{info}</Alert>}

            <div className="rs-grid">
                <section className="ui-card rs-picker" aria-label="Izbor materijala">
                    <input className="ui-input rs-search" value={tileQuery} onChange={(e) => setTileQuery(e.target.value)} placeholder="Traži materijal ili šifru…" aria-label="Traži materijal" />
                    {quickMaterials.length === 0 ? (
                        <div className="rs-empty">{materials.length ? 'Nema materijala na stanju za ovu pretragu.' : 'Učitavanje materijala…'}</div>
                    ) : (
                        <div className="rs-tiles">
                            {quickMaterials.map(({ m, available }) => (
                                <button key={m.id} type="button" className="rs-tile" aria-pressed={backendSelected?.id === m.id} onClick={() => pickQuick(m)}>
                                    <span className="rs-tile-top"><span className="rs-tile-code">{m.code}</span><span>{fmtKg(available)}</span></span>
                                    <b>{m.name}</b>
                                    <span className="rs-tile-price">{Number(m.basePrice || 0) > 0 ? `${fmtNum(m.basePrice, 2)} KM/kg` : 'bez cijene'}</span>
                                </button>
                            ))}
                        </div>
                    )}
                    <button type="button" className="ui-btn rs-all" onClick={() => setMaterialPickerOpen(true)}>Svi materijali iz kataloga</button>

                    <div className="rs-entry">
                        <div className="rs-entry-title">{selectedMaterial ? formatPickedMaterial(selectedMaterial) : 'Odaberi materijal gore'}</div>
                        {backendSelected?.id && (
                            <div className="rs-stock" data-short={shortForPreview || selectedAvailable <= 0}>
                                {(shortForPreview || selectedAvailable <= 0) && <AlertTriangle size={14} />}
                                Raspoloživo: <b>{fmtKg(Math.max(0, selectedAvailable), 2)}</b>
                            </div>
                        )}
                        <div className="rs-entry-row">
                            <Field label="Kilaža">
                                <input type="text" inputMode="decimal" className="ui-input rs-num" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} placeholder="0 kg" />
                            </Field>
                            <Field label="KM / kg">
                                <input type="text" inputMode="decimal" className="ui-input rs-num" value={pricePerKg} onChange={(e) => setPricePerKg(e.target.value)} placeholder="0,00" />
                            </Field>
                            <Button icon={Plus} onClick={handleAddRow} className="rs-add">Dodaj</Button>
                        </div>
                        {qtyPreview > 0 && parseLocaleNumber(pricePerKg) > 0 && <div className="rs-preview">Iznos stavke: <b>{fmtMoney(qtyPreview * parseLocaleNumber(pricePerKg))}</b></div>}
                        <Alert tone="danger" onClose={() => setFormError('')}>{formError}</Alert>
                    </div>
                </section>

                <section className="ui-card rs-receipt" aria-label="Račun">
                    <div className="rs-buyer">
                        <div className="rs-h"><h2>Kupac</h2></div>
                        <div className="rs-buyer-fields">
                            <Field label="Ime / naziv" required>
                                <input type="text" className="ui-input" list="retail-buyer-suggestions" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} placeholder="Kupac" />
                                <datalist id="retail-buyer-suggestions">
                                    {buyerSuggestions.map((name) => <option key={name} value={name} />)}
                                </datalist>
                            </Field>
                            <Field label="Br. dokumenta">
                                <input type="text" className="ui-input rs-num" value={buyerDoc} onChange={(e) => setBuyerDoc(e.target.value)} placeholder="—" />
                            </Field>
                        </div>
                    </div>
                    <div className="rs-lines">
                        {rows.length === 0 ? (
                            <div className="rs-empty">Još nema stavki.</div>
                        ) : rows.map((row) => (
                            <div key={row.id} className="rs-line">
                                <div className="rs-line-main">
                                    <b>{row.label}</b>
                                    <span className="rs-line-sub">
                                        {fmtNum(row.weightKg, 2)} kg ×
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            className="ui-input rs-line-price"
                                            value={row.pricePerKg}
                                            onChange={(e) => updateRow(row.id, { pricePerKg: e.target.value })}
                                            aria-label={`Cijena za ${row.label}`}
                                        />
                                        KM
                                    </span>
                                </div>
                                <b className="rs-line-total">{fmtMoney(row.total)}</b>
                                <button type="button" className="rs-x" aria-label={`Ukloni ${row.label}`} onClick={() => setRows((prev) => prev.filter((item) => item.id !== row.id))}>×</button>
                            </div>
                        ))}
                    </div>
                    <div className="rs-sum">
                        <div className="rs-sum-row"><span>Ukupno kilaža</span><span>{fmtNum(totalKg, 2)} kg</span></div>
                        <div className="rs-sum-total"><span>Za naplatu</span><strong>{fmtMoney(grandTotal)}</strong></div>
                        <Button variant="primary" size="xl" block icon={Printer} onClick={handleFinalize} disabled={finalizing}>
                            {finalizing ? 'Obrada u toku...' : 'Naplati i štampaj'}
                        </Button>
                    </div>
                </section>

                <section className="ui-card rs-history" aria-label="Zadnje prodaje">
                    <div className="rs-h rs-history-head"><h2>{isToday ? 'Današnje prodaje' : 'Prodaje u periodu'}</h2><span className="muted">{fmtNum(periodTotals.count)}</span></div>
                    <div className="rs-dates no-print">
                        <input type="date" className="ui-input" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="Od datuma" />
                        <input type="date" className="ui-input" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="Do datuma" />
                        {!isToday && <Button variant="secondary" size="sm" onClick={() => { const t = localYmd(); setDateFrom(t); setDateTo(t); }}>Danas</Button>}
                    </div>
                    {listError && <div style={{ padding: '0 16px 12px' }}><Alert tone="danger" onClose={() => setListError('')}>{listError}</Alert></div>}
                    {groups.length === 0 ? (
                        <div className="rs-empty">Nema prodaja u izabranom periodu.</div>
                    ) : groups.map((group) => (
                        <div key={group.key} className="rs-sale" data-void={group.allStorniran}>
                            <div className="rs-sale-top"><b>{group.first.driver || '—'}</b><b style={{ color: group.allStorniran ? 'var(--danger-ink)' : undefined }}>{fmtMoney(group.amountTotal)}</b></div>
                            <div className="rs-sale-sub"><span>{group.first.code} · {group.allStorniran ? 'stornirano' : `${fmtNum(group.kgTotal, 1)} kg`}</span><span>{fmtDateTime(group.first.date).split(' ').pop()}</span></div>
                            <div className="rs-sale-actions no-print">
                                <button type="button" onClick={() => handleReprint(group)} aria-label="Štampaj ponovo" title="Štampaj"><Printer size={14} /></button>
                                {group.canVoid && <button type="button" onClick={() => handleVoid(group)} aria-label="Storniraj prodaju" title="Storno"><RotateCcw size={14} /></button>}
                            </div>
                        </div>
                    ))}
                </section>
            </div>

            <MaterialPicker
                open={materialPickerOpen}
                onClose={() => setMaterialPickerOpen(false)}
                onSelect={({ material }) => {
                    setSelectedMaterial(material);
                    setFormError('');
                    const backend = resolveBackendMaterial(materials, material);
                    const salePrice = Number(backend?.basePrice || 0);
                    setPricePerKg(salePrice > 0 ? String(salePrice) : '');
                }}
                onMaterialCreated={() => api.get('/materials').then((res) => setMaterials(normalizeApiList(res))).catch(() => null)}
            />

            <style>{`
                .rs-stats { display: flex; gap: 24px; text-align: right; }
                .rs-stats div { display: flex; flex-direction: column; }
                .rs-stats span { font-size: 12.5px; color: var(--text-3); }
                .rs-stats b { font: 600 18px var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .rs-grid { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 4fr) minmax(260px, 3fr); gap: 16px; align-items: start; }
                .rs-h { display: flex; justify-content: space-between; align-items: baseline; }
                .rs-h h2 { font-size: 15px; font-weight: 600; }
                .rs-picker { padding: 18px; display: flex; flex-direction: column; gap: 14px; overflow: visible; }
                .rs-search { background: #f7f7f5; border-color: #ededea; }
                .rs-tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
                .rs-tile { display: flex; flex-direction: column; gap: 6px; padding: 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--surface); text-align: left; color: var(--text); min-width: 0; }
                .rs-tile:hover:not(:disabled) { border-color: var(--ink); background: var(--surface); box-shadow: 0 4px 14px rgba(15,18,24,.07); }
                .rs-tile[aria-pressed='true'] { border: 1.5px solid var(--ink); }
                .rs-tile-top { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .rs-tile-code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
                .rs-tile-top span:last-child { white-space: nowrap; flex-shrink: 0; }
                .rs-tile b { font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .rs-tile-price { font-size: 13px; color: var(--text-2); font-variant-numeric: tabular-nums; }
                .rs-all { width: 100%; border-style: dashed; color: var(--text-2); }
                .rs-entry { display: flex; flex-direction: column; gap: 10px; padding-top: 14px; border-top: 1px solid var(--border-soft); }
                .rs-entry-title { font-weight: 600; }
                .rs-entry-row { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; }
                .rs-entry-row > .ui-field { flex: 1 1 110px; }
                .rs-add { height: 40px; }
                .rs-num { font-variant-numeric: tabular-nums; }
                .rs-stock { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12.5px; color: var(--success-ink); padding: 8px 12px; border-radius: var(--radius); background: var(--success-50); }
                .rs-stock[data-short='true'] { color: var(--warning-ink); background: var(--warning-50); }
                .rs-preview { font-size: 13px; color: var(--text-3); }
                .rs-preview b { color: var(--text); font-variant-numeric: tabular-nums; }
                .rs-empty { padding: 18px 16px; text-align: center; font-size: 13px; color: var(--text-3); }
                .rs-receipt { overflow: hidden; }
                .rs-buyer { padding: 18px 20px; border-bottom: 1px solid var(--border-soft); display: flex; flex-direction: column; gap: 12px; }
                .rs-buyer-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
                .rs-lines { padding: 6px 0; }
                .rs-line { display: flex; gap: 12px; align-items: center; padding: 12px 20px; }
                .rs-line-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
                .rs-line-main b { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .rs-line-sub { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text-3); font-variant-numeric: tabular-nums; }
                .rs-line-price { width: 72px; height: 28px; padding: 0 8px; font-size: 12.5px; text-align: right; }
                .rs-line-total { font-variant-numeric: tabular-nums; white-space: nowrap; }
                .rs-x { width: 28px; height: 28px; border: 0; border-radius: 8px; background: transparent; color: #8a9099; font-size: 18px; padding: 0; }
                .rs-sum { padding: 16px 20px 20px; background: var(--surface-2); border-top: 1px solid var(--border-soft); display: flex; flex-direction: column; gap: 6px; }
                .rs-sum-row { display: flex; justify-content: space-between; font-size: 13.5px; color: var(--text-2); font-variant-numeric: tabular-nums; }
                .rs-sum-total { display: flex; justify-content: space-between; align-items: baseline; margin: 6px 0 10px; }
                .rs-sum-total span { font-weight: 600; }
                .rs-sum-total strong { font: 600 32px var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .rs-history { max-height: calc(100vh - 220px); overflow-y: auto; }
                .rs-history-head { padding: 16px 16px 10px; }
                .rs-dates { display: flex; gap: 6px; padding: 0 16px 12px; border-bottom: 1px solid var(--border-soft); }
                .rs-dates .ui-input { height: 32px; font-size: 12.5px; padding: 0 6px; min-width: 0; }
                .rs-sale { position: relative; padding: 12px 16px; border-bottom: 1px solid var(--border-soft); }
                .rs-sale[data-void='true'] { opacity: .6; }
                .rs-sale-top, .rs-sale-sub { display: flex; justify-content: space-between; gap: 8px; }
                .rs-sale-top b { font-size: 13.5px; font-variant-numeric: tabular-nums; }
                .rs-sale-sub { font-size: 12.5px; color: var(--text-3); margin-top: 2px; font-variant-numeric: tabular-nums; }
                .rs-sale-actions { display: flex; gap: 4px; margin-top: 6px; }
                .rs-sale-actions button { width: 28px; height: 28px; padding: 0; display: grid; place-items: center; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text-2); }
                @media (max-width: 1280px) {
                    .rs-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
                    .rs-history { grid-column: 1 / -1; max-height: none; }
                }
                @media (max-width: 860px) {
                    .rs-grid { grid-template-columns: minmax(0, 1fr); }
                    .rs-stats { text-align: left; }
                    .rs-buyer-fields { grid-template-columns: minmax(0, 1fr); }
                    .rs-add { flex: 1 1 100%; }
                }
            `}</style>
        </div>
    );
}
