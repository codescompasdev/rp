'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, ChevronRight, HandCoins, Package, Plus, Printer, RotateCcw } from 'lucide-react';
import api from '@/lib/api';
import MaterialPicker from '@/components/UI/MaterialPicker';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import { fmtDateTime, fmtMoney, fmtNum } from '@/lib/format';
import { formatPickedMaterial, normalizeApiList, pickedMaterialName, resolveBackendMaterial } from '@/lib/materialsAdapter';

function localYmd(d = new Date()) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

const sellerOf = (ticket) => ticket?.supplier?.name || ticket?.driver || '';

// legal = direktni otkup od pravnih lica: umjesto imena osobe bira se postojeći dobavljač
export default function WalkInPOS({ legal = false }) {
    const [isCompact, setIsCompact] = useState(false);
    const [isMobile, setIsMobile] = useState(false);
    const [materialPickerOpen, setMaterialPickerOpen] = useState(false);
    const [selectedMaterial, setSelectedMaterial] = useState(null);
    const [materials, setMaterials] = useState([]);
    const [weightKg, setWeightKg] = useState('');
    const [pricePerKg, setPricePerKg] = useState('');
    const [sellerName, setSellerName] = useState('');
    const [sellerDoc, setSellerDoc] = useState('');
    const [suppliers, setSuppliers] = useState([]);
    const [supplierQuery, setSupplierQuery] = useState('');
    const [history, setHistory] = useState({ drivers: [], documents: [] });
    const [rows, setRows] = useState([]);
    const [purchaseHistory, setPurchaseHistory] = useState([]);
    const [dateFrom, setDateFrom] = useState(() => localYmd());
    const [dateTo, setDateTo] = useState(() => localYmd());
    const [formError, setFormError] = useState('');
    const [listError, setListError] = useState('');
    const [finalizing, setFinalizing] = useState(false);

    const parseLocaleNumber = (value) => {
        const normalized = String(value ?? '').trim().replace(',', '.');
        const n = Number(normalized);
        return Number.isFinite(n) ? n : 0;
    };

    useEffect(() => {
        if (typeof window === 'undefined') {
            return;
        }
        const onResize = () => {
            const width = window.innerWidth;
            setIsCompact(width < 1180);
            setIsMobile(width < 860);
        };
        onResize();
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    const refreshMaterials = async () => {
        const res = await api.get('/materials');
        setMaterials(normalizeApiList(res));
    };

    const refreshPurchaseHistory = useCallback(async () => {
        const res = await api.get('/gate/tickets', {
            params: {
                type: 'POS',
                ...(dateFrom ? { dateFrom } : {}),
                ...(dateTo ? { dateTo } : {}),
            },
        });
        const rows = normalizeApiList(res).filter((t) => Boolean(t.supplierId) === legal).sort(
            (a, b) => new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime()
        );
        setPurchaseHistory(rows);
    }, [dateFrom, dateTo, legal]);

    const refreshHistory = () => api.get('/gate/history', { params: { type: 'POS' } })
        .then((res) => setHistory({ drivers: [], documents: [], ...(res?.data?.data || {}) }))
        .catch(() => null);

    useEffect(() => {
        refreshMaterials().catch(() => setMaterials([]));
        refreshHistory();
        if (legal) api.get('/sourcing/suppliers').then((res) => setSuppliers(normalizeApiList(res))).catch(() => setSuppliers([]));
    }, [legal]);

    useEffect(() => {
        refreshPurchaseHistory().catch(() => setPurchaseHistory([]));
    }, [refreshPurchaseHistory]);

    const handleAddRow = () => {
        if (!selectedMaterial) {
            setFormError('Odaberi materijal prije dodavanja stavke.');
            return;
        }
        const backendMaterial = resolveBackendMaterial(materials, selectedMaterial);
        if (!backendMaterial?.id) {
            setFormError('Materijal nije mapiran na backend katalog. Uskladi šifru u Materials.');
            return;
        }
        const parsedWeight = parseLocaleNumber(weightKg || 0);
        const parsedPrice = parseLocaleNumber(pricePerKg || backendMaterial.buyPrice || 0);
        if (parsedWeight <= 0) {
            setFormError('Količina mora biti veća od 0.');
            return;
        }
        const row = {
            id: `${Date.now()}-${Math.random()}`,
            materialId: backendMaterial.id,
            materialCode: backendMaterial.code,
            materialName: pickedMaterialName(selectedMaterial, backendMaterial),
            label: formatPickedMaterial(selectedMaterial),
            weightKg: parsedWeight,
            pricePerKg: parsedPrice,
            total: parsedWeight * parsedPrice,
        };
        setRows((prev) => [...prev, row]);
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
            next.weightKg = parseLocaleNumber(next.weightKg || 0);
            next.pricePerKg = parseLocaleNumber(next.pricePerKg || 0);
            next.total = next.weightKg * next.pricePerKg;
            return next;
        }));
    };

    // declaration: fizičko lice dobija i izjavu o porijeklu robe na drugoj strani (uz isti ispis)
    const printDirectPurchaseSlip = ({ seller, doc, items, createdAt, slipNo, declaration = false }) => {
        if (typeof window === 'undefined') return;
        const w = window.open('', '_blank', 'width=900,height=700');
        if (!w) return;
        const htmlEscape = (v) => String(v ?? '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;');
        const normalizedItems = Array.isArray(items) ? items : [];
        const rowsHtml = normalizedItems.map((row, idx) => `
            <tr>
                <td>${idx + 1}.</td>
                <td>${htmlEscape(row.materialName || row.materialCode || '-')}</td>
                <td>Kg</td>
                <td>${Number(row.weightKg || 0).toLocaleString('de-DE')}</td>
                <td>${Number(row.weightKg || 0).toLocaleString('de-DE')}</td>
                <td>${Number(row.pricePerKg || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td>${Number(row.total || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            </tr>
        `).join('');
        const grandTotal = normalizedItems.reduce((sum, row) => sum + Number(row.total || 0), 0);
        const issuedAt = createdAt ? new Date(createdAt) : new Date();
        w.document.write(`
            <!doctype html>
            <html>
              <head>
                <meta charset="utf-8" />
                <title>ULAZ ROBE</title>
                <style>
                  @page { size: A4; margin: 10mm; }
                  body { font-family: Arial, sans-serif; margin: 0; color: #163b67; font-size: 13px; }
                  .sheet { border: 2px solid #3b82f6; padding: 10px; }
                  .head { display: flex; justify-content: space-between; align-items: center; }
                  .title { font-size: 42px; font-weight: 800; letter-spacing: 1px; text-align: center; flex: 1; }
                  .meta { font-size: 16px; font-weight: 700; text-align: right; min-width: 220px; }
                  .line { border-bottom: 1px solid #3b82f6; margin: 8px 0; }
                  .who { font-size: 18px; font-weight: 700; margin: 8px 0 12px; }
                  table { width: 100%; border-collapse: collapse; font-size: 15px; color: #1f2937; }
                  th, td { border: 1px solid #3b82f6; padding: 6px; }
                  th { color: #1e3a8a; font-weight: 700; }
                  .right { text-align: right; font-family: 'Courier New', monospace; }
                  .sum { margin-top: 10px; display: flex; justify-content: flex-end; font-size: 16px; font-weight: 800; color: #1e3a8a; }
                  .foot { margin-top: 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
                  .box { border: 1px solid #3b82f6; min-height: 42px; padding: 8px; font-size: 16px; }
                  .decl { page-break-before: always; break-before: page; color: #111827; font-size: 14px; line-height: 1.55; }
                  .decl h1 { font-size: 22px; text-align: center; margin: 8px 0 18px; letter-spacing: .5px; }
                  .decl p { margin: 0 0 12px; }
                  .decl .fill { display: inline-block; min-width: 260px; border-bottom: 1px solid #111827; font-weight: 700; }
                  .decl table { font-size: 14px; color: #111827; margin: 10px 0 16px; }
                  .decl th, .decl td { border: 1px solid #9ca3af; }
                  .decl .origin { border-bottom: 1px solid #111827; height: 28px; margin-bottom: 8px; }
                  .decl .sign { margin-top: 40px; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; font-size: 13px; }
                  .decl .sign div { border-top: 1px solid #111827; padding-top: 6px; text-align: center; }
                </style>
              </head>
              <body>
                <div class="sheet">
                  <div class="head">
                    <div style="font-size:14px;font-weight:700;">MILKUS d.o.o. PALE</div>
                    <div class="title">ULAZ ROBE</div>
                    <div class="meta">
                      Datum: ${htmlEscape(issuedAt.toLocaleDateString('de-DE'))}<br/>
                      № ${htmlEscape(slipNo || `POS-${Date.now().toString().slice(-6)}`)}
                    </div>
                  </div>
                  <div class="line"></div>
                  <div class="who">Od koga je primljeno: ${htmlEscape(seller || '-')}</div>
                  <table>
                    <thead>
                      <tr>
                        <th style="width:46px">R.br</th>
                        <th>Naziv robe</th>
                        <th style="width:70px">Jed.</th>
                        <th style="width:110px">Bruto</th>
                        <th style="width:110px">Neto</th>
                        <th style="width:100px">Cijena</th>
                        <th style="width:130px">Iznos KM</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${rowsHtml}
                    </tbody>
                  </table>
                  <div class="sum">UKUPNO: ${Number(grandTotal || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KM</div>
                  <div class="foot">
                    <div class="box">Kontrolisao:</div>
                    <div class="box">Primio: ${htmlEscape(doc || '')}</div>
                  </div>
                </div>
                ${declaration ? `
                <div class="decl">
                  <h1>IZJAVA O PORIJEKLU ROBE</h1>
                  <p>Ja, <span class="fill">${htmlEscape(seller || '')}</span>, broj lične karte <span class="fill" style="min-width:160px">${htmlEscape(doc || '')}</span>,</p>
                  <p>izjavljujem pod punom materijalnom i krivičnom odgovornošću da je dolje navedena roba, prodata dana ${htmlEscape(issuedAt.toLocaleDateString('de-DE'))} kupcu MILKUS d.o.o. (dokument № ${htmlEscape(slipNo || '')}), moje vlasništvo, da nije pribavljena krivičnim djelom i da ne potiče sa javnih površina, infrastrukture niti tuđe imovine.</p>
                  <table>
                    <thead><tr><th style="width:46px">R.br</th><th>Naziv robe</th><th style="width:140px">Neto (kg)</th></tr></thead>
                    <tbody>
                      ${normalizedItems.map((row, idx) => `<tr><td>${idx + 1}.</td><td>${htmlEscape(row.materialName || row.materialCode || '-')}</td><td class="right">${Number(row.weightKg || 0).toLocaleString('de-DE')}</td></tr>`).join('')}
                    </tbody>
                  </table>
                  <p>Roba potiče iz (npr. domaćinstvo, rušenje objekta, otpad iz radionice):</p>
                  <div class="origin"></div>
                  <div class="origin"></div>
                  <div class="sign">
                    <div>Mjesto i datum</div>
                    <div>Potpis prodavca</div>
                    <div>Preuzeo (radnik)</div>
                  </div>
                </div>` : ''}
              </body>
            </html>
        `);
        w.document.close();
        setTimeout(() => w.print(), 120);
    };

    const ticketsToPrintItems = (tickets) => {
        const sorted = [...tickets].sort((a, b) => (Number(a.slipSeq) || 0) - (Number(b.slipSeq) || 0));
        return sorted.map((ticket) => ({
            materialName: ticket.material?.name || '',
            materialCode: ticket.material?.code || '',
            weightKg: Number(ticket.net || ticket.gross || 0),
            pricePerKg: Number(ticket.pricePerKg || 0),
            total: Number(ticket.total || 0),
        }));
    };

    const handleReprintGroup = (groupTickets) => {
        if (!groupTickets?.length) return;
        const sorted = [...groupTickets].sort((a, b) => (Number(a.slipSeq) || 0) - (Number(b.slipSeq) || 0));
        const first = sorted[0];
        printDirectPurchaseSlip({
            seller: sellerOf(first),
            doc: first.sellerDocument || '',
            createdAt: first.date || first.createdAt || new Date().toISOString(),
            slipNo: first.code || '',
            items: ticketsToPrintItems(sorted),
            declaration: !first.supplierId,
        });
    };

    const handleVoidPurchase = async (group) => {
        if (!group?.tickets?.length) return;
        if (!window.confirm('Stornirati direktni otkup? Stanje skladišta će biti korigovano.')) return;
        setListError('');
        try {
            if (group.slipGroupId) {
                await api.post('/gate/walk-in/void-group', { slipGroupId: group.slipGroupId });
            } else {
                await api.post(`/gate/tickets/${group.first.id}/void`, {});
            }
            await refreshPurchaseHistory();
        } catch (err) {
            setListError(err?.response?.data?.error || 'Storno nije uspjelo.');
        }
    };

    const grandTotal = rows.reduce((sum, row) => sum + row.total, 0);
    const supplierOptions = useMemo(
        () => suppliers.filter((x) => x.active !== false).map((x) => ({ id: x.id, name: x.name, label: x.city ? `${x.name} — ${x.city}` : x.name })),
        [suppliers]
    );
    const selectedSupplier = useMemo(() => {
        const q = supplierQuery.trim().toLowerCase();
        return q ? supplierOptions.find((o) => o.label.toLowerCase() === q || o.name.toLowerCase() === q) || null : null;
    }, [supplierQuery, supplierOptions]);
    const sellerLabel = legal ? (selectedSupplier?.name || '') : sellerName.trim();
    // izbor poznatog prodavca popuni njegov zadnji dokument (ako je prazan)
    const handleSellerNameChange = (value) => {
        setSellerName(value);
        const known = history.drivers.find((d) => d.name.toLowerCase() === value.trim().toLowerCase());
        if (known?.document) setSellerDoc((prev) => prev || known.document);
    };

    const groupedPurchaseHistory = useMemo(() => {
        const map = new Map();
        for (const t of purchaseHistory) {
            const key = t.slipGroupId || `single:${t.id}`;
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(t);
        }
        return Array.from(map.values())
            .map((tickets) => {
                const sorted = [...tickets].sort(
                    (a, b) => (Number(a.slipSeq) || 0) - (Number(b.slipSeq) || 0)
                );
                const first = sorted[0];
                const kgTotal = sorted.reduce((s, x) => s + Number(x.net || x.gross || 0), 0);
                const amountTotal = sorted.reduce((s, x) => s + Number(x.total || 0), 0);
                const statuses = sorted.map((x) => String(x.status || '').toLowerCase());
                const allStorniran = statuses.length > 0 && statuses.every((s) => s === 'storniran');
                const anyStorniran = statuses.some((s) => s === 'storniran');
                const allCompleted = statuses.every((s) => s === 'completed');
                const canVoid = allCompleted && !anyStorniran;
                const materialsLabel = sorted
                    .map((x) => x.material?.code || '-')
                    .join(', ');
                return {
                    key: first.slipGroupId || first.id,
                    slipGroupId: first.slipGroupId,
                    tickets: sorted,
                    first,
                    kgTotal,
                    amountTotal,
                    allStorniran,
                    anyStorniran,
                    canVoid,
                    materialsLabel,
                };
            })
            .sort(
                (a, b) =>
                    new Date(b.first.date || b.first.createdAt).getTime() -
                    new Date(a.first.date || a.first.createdAt).getTime()
            );
    }, [purchaseHistory]);

    const handleFinalize = async () => {
        if (finalizing) return;
        if (!rows.length) {
            setFormError('Dodaj barem jednu stavku prije finalizacije.');
            return;
        }
        if (legal && !selectedSupplier) {
            setFormError('Odaberi dobavljača iz liste (mora postojati u sistemu).');
            return;
        }
        if (!legal && !String(sellerName || '').trim()) {
            setFormError('Ime i prezime osobe je obavezno.');
            return;
        }
        try {
            setFinalizing(true);
            const createdAt = new Date().toISOString();
            const lines = rows.map((row) => ({
                materialId: row.materialId,
                gross: row.weightKg,
                net: row.weightKg,
                pricePerKg: row.pricePerKg,
                total: row.total,
            }));
            const batchRes = await api.post('/gate/walk-in/batch', {
                ...(legal ? { supplierId: selectedSupplier.id } : { driver: sellerName.trim() }),
                sellerDocument: sellerDoc || undefined,
                date: createdAt,
                lines,
            });
            const batchData = batchRes?.data?.data || {};
            const displaySlipNo = batchData.displaySlipNo || '';
            const printItems = rows.map((row) => ({
                materialName: row.materialName,
                materialCode: row.materialCode,
                weightKg: row.weightKg,
                pricePerKg: row.pricePerKg,
                total: row.total,
            }));
            printDirectPurchaseSlip({
                seller: sellerLabel,
                doc: sellerDoc,
                items: printItems,
                createdAt,
                slipNo: displaySlipNo,
                declaration: !legal,
            });
            setRows([]);
            setSellerName('');
            setSupplierQuery('');
            setSellerDoc('');
            setFormError('');
            refreshHistory();
            await refreshPurchaseHistory();
        } catch (err) {
            setFormError(err?.response?.data?.error || 'Finalizacija nije uspjela. Provjeri API i pokušaj ponovo.');
        } finally {
            setFinalizing(false);
        }
    };

    const totalKg = rows.reduce((sum, row) => sum + row.weightKg, 0);
    const periodTotals = groupedPurchaseHistory
        .filter((group) => !group.allStorniran)
        .reduce((acc, group) => ({ kg: acc.kg + group.kgTotal, amount: acc.amount + group.amountTotal, count: acc.count + 1 }), { kg: 0, amount: 0, count: 0 });
    const previewTotal = parseLocaleNumber(weightKg || 0) * parseLocaleNumber(pricePerKg || 0);

    const isToday = dateFrom === localYmd() && dateTo === localYmd();
    const initialsOf = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
    const knownSeller = !legal && sellerName.trim() && history.drivers.some((d) => d.name === sellerName.trim());
    const sellerInfo = legal
        ? (selectedSupplier ? [selectedSupplier.jib ? `JIB ${selectedSupplier.jib}` : '', selectedSupplier.pdv ? 'PDV obveznik' : '', selectedSupplier.city || ''].filter(Boolean).join(' · ') : '')
        : (knownSeller ? 'Poznat prodavac — dokument je popunjen iz zadnjeg otkupa' : '');

    return (
        <div className="ui-page walkin-page">
            {/* telefon/tablet: plutajući prekidač iznad donje trake (na računaru su obje stranice u bočnom meniju) */}
            <nav className="walkin-float no-print" aria-label="Vrsta prodavca">
                <Link href="/gate/walk-in" aria-current={!legal ? 'page' : undefined}><HandCoins size={16} aria-hidden="true" />Fizička lica</Link>
                <Link href="/gate/walk-in-legal" aria-current={legal ? 'page' : undefined}><Building2 size={16} aria-hidden="true" />Pravna lica</Link>
            </nav>
            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <h1 className="ui-page-title">{legal ? 'Otkup od pravnih lica' : 'Otkup od fizičkih lica'}</h1>
                    <div className="ui-page-subtitle">Bez vage na kapiji — kilaža se upisuje ručno, roba ide na stanje, isplata se štampa</div>
                </div>
            </div>

            <div className="walkin-grid">
                <section className="ui-card walkin-main">
                    <div className="walkin-section">
                        <div className="walkin-section-head">
                            <h2>{legal ? 'Dobavljač' : 'Prodavac'}</h2>
                            <span>{legal ? 'Bira se iz postojećih dobavljača' : 'Ime predlaže ranije prodavce i njihov dokument'}</span>
                        </div>
                        <div className="walkin-fields">
                            {legal ? (
                                <Field label="Dobavljač" required hint={supplierQuery && !selectedSupplier ? 'Nije pronađen — odaberi iz liste.' : undefined}>
                                    <input
                                        type="text"
                                        className="ui-input"
                                        list="walkin-supplier-options"
                                        value={supplierQuery}
                                        onChange={(event) => setSupplierQuery(event.target.value)}
                                        placeholder="Počni kucati naziv dobavljača"
                                    />
                                    <datalist id="walkin-supplier-options">
                                        {supplierOptions.map((o) => <option key={o.id} value={o.label} />)}
                                    </datalist>
                                </Field>
                            ) : (
                                <Field label="Ime i prezime" required>
                                    <input
                                        type="text"
                                        className="ui-input"
                                        list="walkin-seller-suggestions"
                                        value={sellerName}
                                        onChange={(event) => handleSellerNameChange(event.target.value)}
                                        placeholder="Ime i prezime"
                                    />
                                    <datalist id="walkin-seller-suggestions">
                                        {history.drivers.map((d) => <option key={d.name} value={d.name} />)}
                                    </datalist>
                                </Field>
                            )}
                            <Field label={legal ? 'Broj otpremnice / fakture' : 'Broj lične karte'} hint="Opciono">
                                <input type="text" className="ui-input" list="walkin-doc-suggestions" value={sellerDoc} onChange={(event) => setSellerDoc(event.target.value)} placeholder="—" style={{ fontVariantNumeric: 'tabular-nums' }} />
                                <datalist id="walkin-doc-suggestions">
                                    {history.documents.map((doc) => <option key={doc} value={doc} />)}
                                </datalist>
                            </Field>
                        </div>
                        {sellerInfo && <div className="walkin-info">{sellerInfo}</div>}
                    </div>

                    <div className="walkin-section">
                        <div className="walkin-section-head"><h2>Stavke</h2></div>
                        <div className="walkin-entry">
                            <div className="ui-field walkin-entry-material">
                                <span className="ui-label">Materijal</span>
                                <button
                                    type="button"
                                    className="ui-input walkin-material-btn"
                                    data-selected={Boolean(selectedMaterial)}
                                    onClick={() => setMaterialPickerOpen(true)}
                                >
                                    <Package size={16} aria-hidden="true" />
                                    <span>{selectedMaterial ? formatPickedMaterial(selectedMaterial) : 'Odaberi iz kataloga'}</span>
                                    <ChevronRight size={16} style={{ marginLeft: 'auto', color: 'var(--text-3)' }} aria-hidden="true" />
                                </button>
                            </div>
                            <Field label="Kilaža">
                                <input type="text" inputMode="decimal" className="ui-input walkin-num" value={weightKg} onChange={(event) => setWeightKg(event.target.value)} placeholder="0 kg" />
                            </Field>
                            <Field label="KM / kg">
                                <input type="text" inputMode="decimal" className="ui-input walkin-num" value={pricePerKg} onChange={(event) => setPricePerKg(event.target.value)} placeholder="0,00" />
                            </Field>
                            <Button icon={Plus} onClick={handleAddRow} className="walkin-add">Dodaj</Button>
                        </div>
                        {previewTotal > 0 && <div className="walkin-preview">Iznos stavke: <b>{fmtMoney(previewTotal)}</b></div>}
                        <Alert tone="danger" onClose={() => setFormError('')}>{formError}</Alert>
                    </div>

                    <div className="walkin-table" role="table" aria-label="Stavke otkupa">
                        <div className="walkin-tr walkin-th" role="row">
                            <span role="columnheader">Materijal</span>
                            <span role="columnheader" className="num">Kilaža</span>
                            <span role="columnheader" className="num">KM / kg</span>
                            <span role="columnheader" className="num">Iznos</span>
                            <span role="columnheader"><span className="sr-only">Ukloni</span></span>
                        </div>
                        {rows.length === 0 ? (
                            <div className="walkin-empty">Još nema stavki — dodaj prvu iznad.</div>
                        ) : rows.map((row) => (
                            <div key={row.id} className="walkin-tr" role="row">
                                <span role="cell" className="walkin-mat">{row.label}</span>
                                <span role="cell" className="num">{fmtNum(row.weightKg, 2)} kg</span>
                                <span role="cell" className="num">
                                    <input
                                        type="text"
                                        inputMode="decimal"
                                        className="ui-input walkin-price"
                                        value={row.pricePerKg}
                                        onChange={(event) => updateRow(row.id, { pricePerKg: event.target.value })}
                                        aria-label={`Cijena za ${row.label}`}
                                    />
                                </span>
                                <span role="cell" className="num" style={{ fontWeight: 600 }}>{fmtMoney(row.total)}</span>
                                <span role="cell" className="num">
                                    <button type="button" className="walkin-x" aria-label={`Ukloni ${row.label}`} onClick={() => setRows((prev) => prev.filter((item) => item.id !== row.id))}>×</button>
                                </span>
                            </div>
                        ))}
                    </div>

                    <div className="walkin-foot">
                        <div className="walkin-sums">
                            <div><span>Ukupno</span><b>{fmtNum(totalKg, 2)} kg</b></div>
                            <div><span>Za isplatu</span><strong>{fmtMoney(grandTotal)}</strong></div>
                        </div>
                        <Button variant="primary" size="xl" icon={Printer} onClick={handleFinalize} disabled={finalizing}>
                            {finalizing ? 'Obrada u toku...' : 'Završi i štampaj isplatu'}
                        </Button>
                    </div>
                </section>

                <aside className="walkin-side">
                    <div className="ui-card walkin-kpis">
                        <div><span>{isToday ? 'Danas otkupljeno' : 'Otkupljeno u periodu'}</span><b>{fmtNum(periodTotals.kg)} kg</b></div>
                        <div><span>Isplaćeno</span><b>{fmtMoney(periodTotals.amount, 0)}</b></div>
                    </div>

                    <section className="ui-card walkin-list">
                        <div className="walkin-list-head">
                            <h2>{isToday ? 'Današnji otkupi' : 'Otkupi u periodu'}</h2>
                            <span className="muted">{fmtNum(periodTotals.count)}</span>
                        </div>
                        <div className="walkin-dates no-print">
                            <input type="date" className="ui-input" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="Od datuma" />
                            <input type="date" className="ui-input" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="Do datuma" />
                            {!isToday && <Button variant="secondary" size="sm" onClick={() => { const t = localYmd(); setDateFrom(t); setDateTo(t); }}>Danas</Button>}
                        </div>
                        {listError && <div style={{ padding: '0 18px 12px' }}><Alert tone="danger" onClose={() => setListError('')}>{listError}</Alert></div>}
                        {groupedPurchaseHistory.length === 0 ? (
                            <div className="walkin-list-empty">Nema otkupa u izabranom periodu.</div>
                        ) : groupedPurchaseHistory.map((group) => (
                            <div key={group.key} className="walkin-row" data-void={group.allStorniran}>
                                <span className="walkin-avatar" aria-hidden="true">{initialsOf(sellerOf(group.first))}</span>
                                <div className="walkin-row-main">
                                    <b>{sellerOf(group.first) || '—'}</b>
                                    <span>{group.materialsLabel} · {fmtNum(group.kgTotal, 1)} kg</span>
                                    {(group.allStorniran || group.anyStorniran) && <Badge tone={group.allStorniran ? 'danger' : 'warning'}>{group.allStorniran ? 'Storniran' : 'Djelomično storniran'}</Badge>}
                                </div>
                                <div className="walkin-row-side">
                                    <b>{fmtMoney(group.amountTotal)}</b>
                                    <span>{fmtDateTime(group.first.date || group.first.createdAt).split(' ').pop()}</span>
                                    <span className="walkin-row-actions no-print">
                                        <button type="button" onClick={() => handleReprintGroup(group.tickets)} aria-label="Štampaj ponovo" title="Štampaj"><Printer size={14} /></button>
                                        {group.canVoid && <button type="button" onClick={() => handleVoidPurchase(group)} aria-label="Storniraj otkup" title="Storno"><RotateCcw size={14} /></button>}
                                    </span>
                                </div>
                            </div>
                        ))}
                    </section>
                </aside>
            </div>

            <MaterialPicker
                open={materialPickerOpen}
                onClose={() => setMaterialPickerOpen(false)}
                onSelect={({ material }) => {
                    setSelectedMaterial(material);
                    const backendMaterial = resolveBackendMaterial(materials, material);
                    const fallbackPrice = Number(material?.buyPrice || 0);
                    setPricePerKg(String(Number(backendMaterial?.buyPrice ?? fallbackPrice ?? 0)));
                }}
                onMaterialCreated={() => refreshMaterials().catch(() => null)}
            />

            <style>{`
                .walkin-grid { display: grid; grid-template-columns: minmax(0, 2fr) minmax(300px, 1fr); gap: 16px; align-items: start; }
                .walkin-main { overflow: hidden; }
                .walkin-section { padding: 20px 22px; border-bottom: 1px solid var(--border-soft); display: flex; flex-direction: column; gap: 14px; }
                .walkin-section-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
                .walkin-section-head h2 { font-size: 15px; font-weight: 600; }
                .walkin-section-head span { font-size: 12.5px; color: var(--text-3); }
                .walkin-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 16px; }
                .walkin-info { padding: 10px 12px; border-radius: 10px; background: #f7f7f5; font-size: 13px; color: var(--text-3); }
                .walkin-entry { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; }
                .walkin-entry > .ui-field { flex: 1 1 110px; }
                .walkin-entry > .walkin-entry-material { flex: 3 1 220px; }
                .walkin-material-btn { display: flex; align-items: center; gap: 8px; text-align: left; cursor: pointer; font-weight: 500; color: var(--text-3); }
                .walkin-material-btn[data-selected='true'] { color: var(--text); font-weight: 600; }
                .walkin-material-btn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .walkin-num { font-variant-numeric: tabular-nums; }
                .walkin-add { height: 40px; }
                .walkin-preview { font-size: 13px; color: var(--text-3); }
                .walkin-preview b { color: var(--text); font-variant-numeric: tabular-nums; }
                .walkin-tr { display: grid; grid-template-columns: minmax(0, 1fr) 120px 110px 130px 44px; align-items: center; gap: 8px; padding: 12px 22px; border-bottom: 1px solid var(--border-soft); font-variant-numeric: tabular-nums; }
                .walkin-th { padding: 10px 22px; font-size: 12px; font-weight: 500; color: var(--text-3); background: var(--surface-2); }
                .walkin-tr .num { text-align: right; }
                .walkin-mat { font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
                .walkin-price { height: 32px; text-align: right; width: 100%; }
                .walkin-x { width: 28px; height: 28px; border: 0; border-radius: 8px; background: transparent; color: #8a9099; font-size: 18px; padding: 0; }
                .walkin-empty { padding: 20px 22px; text-align: center; font-size: 13px; color: var(--text-3); border-bottom: 1px solid var(--border-soft); }
                .walkin-foot { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px; padding: 20px 22px; background: var(--surface-2); }
                .walkin-sums { display: flex; gap: 32px; align-items: flex-end; }
                .walkin-sums div { display: flex; flex-direction: column; }
                .walkin-sums span { font-size: 13px; color: var(--text-3); }
                .walkin-sums b { font: 600 22px var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .walkin-sums strong { font: 600 32px/1.1 var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .walkin-side { position: sticky; top: 0; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
                .walkin-kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
                .walkin-kpis div { display: flex; flex-direction: column; gap: 4px; padding: 16px 18px; }
                .walkin-kpis div + div { border-left: 1px solid var(--border-soft); }
                .walkin-kpis span { font-size: 13px; color: var(--text-3); }
                .walkin-kpis b { font: 600 24px var(--font-display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
                .walkin-list { max-height: calc(100vh - 300px); overflow-y: auto; }
                .walkin-list-head { display: flex; justify-content: space-between; align-items: baseline; padding: 16px 18px 10px; }
                .walkin-list-head h2 { font-size: 15px; font-weight: 600; }
                .walkin-dates { display: flex; gap: 6px; padding: 0 18px 12px; border-bottom: 1px solid var(--border-soft); }
                .walkin-dates .ui-input { height: 32px; font-size: 13px; padding: 0 8px; min-width: 0; }
                .walkin-list-empty { padding: 18px; font-size: 13px; color: var(--text-3); }
                .walkin-row { display: flex; gap: 12px; align-items: flex-start; padding: 13px 18px; border-bottom: 1px solid var(--border-soft); }
                .walkin-row:hover { background: #fafaf8; }
                .walkin-row[data-void='true'] { opacity: .55; }
                .walkin-avatar { width: 34px; height: 34px; border-radius: 50%; background: var(--surface-3); color: var(--text-2); display: grid; place-items: center; font-size: 12px; font-weight: 600; flex-shrink: 0; }
                .walkin-row-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; align-items: flex-start; }
                .walkin-row-main b { font-size: 13.5px; }
                .walkin-row-main span { font-size: 12.5px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
                .walkin-row-side { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-variant-numeric: tabular-nums; }
                .walkin-row-side b { font-size: 13.5px; }
                .walkin-row-side > span { font-size: 12px; color: var(--text-3); }
                .walkin-row-actions { display: flex; gap: 2px; margin-top: 4px; }
                .walkin-row-actions button { width: 28px; height: 28px; padding: 0; display: grid; place-items: center; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text-2); }
                .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
                .walkin-float { display: none; }
                @media (max-width: 1023px) {
                    .walkin-page { padding-bottom: 64px; }
                    .walkin-float {
                        position: fixed; z-index: 1350; left: 50%; transform: translateX(-50%);
                        bottom: calc(var(--mnav-height) + env(safe-area-inset-bottom) + 12px);
                        display: flex; gap: 4px; padding: 4px; border-radius: 999px;
                        background: var(--ink); box-shadow: 0 10px 28px rgba(14, 17, 22, .28);
                    }
                    .walkin-float a { display: inline-flex; align-items: center; gap: 7px; height: 40px; padding: 0 16px; border-radius: 999px; color: #b8bdc5; font-size: 14px; font-weight: 600; white-space: nowrap; }
                    .walkin-float a:hover { color: #fff; }
                    .walkin-float a[aria-current='page'] { background: #fff; color: var(--ink); }
                }
                @media (max-width: 1100px) {
                    .walkin-grid { grid-template-columns: minmax(0, 1fr); }
                    .walkin-side { position: static; }
                    .walkin-list { max-height: none; }
                }
                @media (max-width: 720px) {
                    .walkin-section { padding: 16px; }
                    .walkin-fields { grid-template-columns: minmax(0, 1fr); }
                    .walkin-add { flex: 1 1 100%; }
                    .walkin-tr { grid-template-columns: minmax(0, 1fr) 76px 92px 32px; padding: 12px 16px; }
                    .walkin-tr > :nth-child(3) { display: none; }
                    .walkin-th { padding: 10px 16px; }
                    .walkin-foot { padding: 16px; }
                    .walkin-foot .ui-btn { width: 100%; }
                    .walkin-sums strong { font-size: 28px; }
                }
            `}</style>
        </div>
    );
}
