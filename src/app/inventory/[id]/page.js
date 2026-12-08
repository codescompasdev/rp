'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Boxes, ChevronRight, PackageMinus, PackagePlus, Save, Trash2, X } from 'lucide-react';
import api from '@/lib/api';
import { getActiveCompanyId } from '@/lib/authStorage';
import { fmtDate, fmtMoney, fmtNum, fmtTime, localYmd, toNum } from '@/lib/format';
import { displayCode, normalizeApiList } from '@/lib/materialsAdapter';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import EmptyState from '@/components/UI/EmptyState';
import Field from '@/components/UI/Field';
import Segmented from '@/components/UI/Segmented';
import Select from '@/components/UI/Select';
import StatCard from '@/components/UI/StatCard';
import { metalPalette } from '@/components/UI/MetalArt';

const PERIODS = [
    { value: '30', label: '30 dana' },
    { value: '90', label: '90 dana' },
    { value: 'year', label: 'Ova godina' },
    { value: 'all', label: 'Sve' },
];
const DIRECTIONS = [
    { value: 'in', label: 'Ulaz' },
    { value: 'out', label: 'Izlaz' },
];
// vaga (IN/OUT, zatvoreno) i otkup/maloprodaja (POS/POS_OUT, završeno); stornirano se ne računa
const DIRECTION_OF = { IN: 'in', POS: 'in', OUT: 'out', POS_OUT: 'out' };
const SOURCE = { IN: 'Vaga', POS: 'Otkup', OUT: 'Vaga', POS_OUT: 'Maloprodaja' };
const isDone = (t) => ['zatvoren', 'completed'].includes(String(t.status || '').toLowerCase());
const partnerOf = (t) => t.supplier?.name || t.driver || 'Bez komitenta';
const tons = (kg) => `${fmtNum(toNum(kg) / 1000, 2)} t`;
const fmtPrice = (value) => toNum(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// unos sa zarezom ili tačkom: "0,40" i "0.40" su isto
const parseInput = (value) => toNum(String(value ?? '').trim().replace(/\s/g, '').replace(',', '.'), NaN);
// cijena u polju: najviše 4 decimale, bez "0,48999999…" od decimalnog zapisa
const priceText = (value) => (toNum(value) ? String(Number(toNum(value).toFixed(4))).replace('.', ',') : '');

function periodStart(period) {
    const d = new Date();
    if (period === 'year') return `${d.getFullYear()}-01-01`;
    if (period === 'all') return null;
    d.setDate(d.getDate() - Number(period));
    return localYmd(d);
}

function toForm(row, types) {
    return {
        name: row.materialName || '',
        categoryId: row.categoryId || types.find((t) => t.name === row.category)?.id || '',
        newTypeMode: false,
        newType: '',
        code: displayCode(row.code),
        baseUnit: row.unit || 'KG',
        buyPrice: priceText(row.buyPrice),
        basePrice: priceText(row.mktPrice),
    };
}

/** Stranica jednog materijala: ko ga je donio (ili kome je otišao), kada i koliko; uređivanje i stanje na istom mjestu. */
export default function MaterialPage() {
    const { id } = useParams();
    const router = useRouter();
    const [row, setRow] = useState(null);
    const [types, setTypes] = useState([]);
    const [locationName, setLocationName] = useState('');
    const [loading, setLoading] = useState(true);
    const [tickets, setTickets] = useState([]);
    const [ticketsLoading, setTicketsLoading] = useState(true);
    const [period, setPeriod] = useState('year');
    const [direction, setDirection] = useState('in');
    const [partnerKey, setPartnerKey] = useState('');
    const [form, setForm] = useState(null);
    const [stock, setStock] = useState({ mode: 'in', quantity: '', unitPrice: '', note: '' });
    const [saving, setSaving] = useState('');
    const [message, setMessage] = useState({ tone: 'success', text: '' });

    const loadMaterial = async () => {
        try {
            const [gridRes, typesRes] = await Promise.all([api.get('/inventory/grid'), api.get('/materials/taxonomy/tree')]);
            const typeList = normalizeApiList(typesRes);
            const found = normalizeApiList(gridRes).find((r) => r.materialId === id) || null;
            setTypes(typeList);
            setRow(found);
            if (found) {
                setForm(toForm(found, typeList));
                setStock((s) => ({ ...s, unitPrice: s.unitPrice || priceText(toNum(found.avgBuyPrice) || found.buyPrice) }));
            }
        } catch {
            setMessage({ tone: 'danger', text: 'Učitavanje materijala nije uspjelo. Osvježi stranicu.' });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadMaterial();
        api.get('/locations')
            .then((res) => setLocationName((res?.data?.data || []).find((l) => l.id === getActiveCompanyId())?.name || ''))
            .catch(() => {});
    }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        let cancelled = false;
        const from = periodStart(period);
        setTicketsLoading(true);
        api.get('/gate/tickets', { params: { materialId: id, limit: 2000, ...(from ? { dateFrom: from, dateTo: localYmd() } : {}) } })
            .then((res) => { if (!cancelled) setTickets(normalizeApiList(res)); })
            .catch(() => { if (!cancelled) setTickets([]); })
            .finally(() => { if (!cancelled) setTicketsLoading(false); });
        return () => { cancelled = true; };
    }, [id, period]);

    // završena kretanja u izabranom smjeru, pa zbir po komitentu (firma po ID-u, osoba po imenu)
    const moves = useMemo(
        () => tickets.filter((t) => isDone(t) && DIRECTION_OF[t.type] === direction && t.materialId === id)
            .sort((a, b) => new Date(b.date) - new Date(a.date)),
        [tickets, direction, id],
    );
    const partners = useMemo(() => {
        const map = new Map();
        for (const t of moves) {
            const name = partnerOf(t);
            const key = t.supplierId || `p:${name.toLowerCase()}`;
            const p = map.get(key) || { key, name, firm: Boolean(t.supplierId), count: 0, kg: 0, km: 0, last: t.date };
            p.count += 1;
            p.kg += toNum(t.net);
            p.km += toNum(t.total);
            if (new Date(t.date) > new Date(p.last)) p.last = t.date;
            map.set(key, p);
        }
        return [...map.values()].sort((a, b) => b.kg - a.kg);
    }, [moves]);
    const totalKg = partners.reduce((sum, p) => sum + p.kg, 0);
    const totalKm = partners.reduce((sum, p) => sum + p.km, 0);
    const keyOf = (t) => t.supplierId || `p:${partnerOf(t).toLowerCase()}`;
    const visibleMoves = partnerKey ? moves.filter((t) => keyOf(t) === partnerKey) : moves;
    const selectedPartner = partners.find((p) => p.key === partnerKey);
    const isIn = direction === 'in';

    useEffect(() => { setPartnerKey(''); }, [direction, period]);

    const initialForm = useMemo(() => (row ? toForm(row, types) : null), [row, types]);
    const dirty = form && initialForm && JSON.stringify(form) !== JSON.stringify(initialForm);
    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const saveMaterial = async (e) => {
        e.preventDefault();
        const name = form.name.trim();
        if (!name) return setMessage({ tone: 'danger', text: 'Upiši naziv materijala.' });
        if (form.newTypeMode ? !form.newType.trim() : !form.categoryId) return setMessage({ tone: 'danger', text: 'Odaberi tip materijala.' });
        const buyPrice = form.buyPrice === '' ? null : parseInput(form.buyPrice);
        const basePrice = form.basePrice === '' ? null : parseInput(form.basePrice);
        if (Number.isNaN(buyPrice) || Number.isNaN(basePrice)) return setMessage({ tone: 'danger', text: 'Cijena mora biti broj (npr. 0,40).' });
        const payload = {
            name,
            baseUnit: form.baseUnit,
            buyPrice,
            basePrice,
            ...(form.newTypeMode ? { categoryName: form.newType.trim() } : { categoryId: form.categoryId }),
        };
        // prazna šifra ostavlja internu šifru materijala
        if (form.code.trim()) payload.code = form.code.trim();
        setSaving('material');
        try {
            await api.put(`/materials/${encodeURIComponent(row.code)}`, payload);
            setMessage({ tone: 'success', text: `Materijal "${name}" je sačuvan.` });
            await loadMaterial();
        } catch (err) {
            setMessage({ tone: 'danger', text: err?.response?.data?.error || 'Čuvanje nije uspjelo.' });
        } finally {
            setSaving('');
        }
    };

    const saveStock = async (e) => {
        e.preventDefault();
        const quantity = parseInput(stock.quantity);
        const unitPrice = stock.unitPrice === '' ? 0 : parseInput(stock.unitPrice);
        if (!(quantity > 0)) return setMessage({ tone: 'danger', text: 'Upiši količinu u kg (veću od 0).' });
        if (Number.isNaN(unitPrice)) return setMessage({ tone: 'danger', text: 'Cijena mora biti broj.' });
        setSaving('stock');
        try {
            await api.post(stock.mode === 'in' ? '/inventory/transactions/purchase' : '/inventory/transactions/sale', {
                materialId: id,
                quantity,
                unitPrice,
                note: stock.note.trim() || null,
            });
            setMessage({ tone: 'success', text: `${stock.mode === 'in' ? 'Dodano' : 'Skinuto'} ${fmtNum(quantity, 2)} kg.` });
            setStock((s) => ({ ...s, quantity: '', note: '' }));
            await loadMaterial();
        } catch (err) {
            const msg = err?.response?.data?.error || '';
            setMessage({ tone: 'danger', text: msg.startsWith('Insufficient stock') ? 'Nema toliko na stanju na ovoj lokaciji.' : msg || 'Promjena stanja nije uspjela.' });
        } finally {
            setSaving('');
        }
    };

    // ako backend javi da ima stanja (na svim lokacijama), pokaže koliko i traži drugu potvrdu
    const deleteMaterial = async () => {
        if (!window.confirm(`Obrisati materijal "${row.materialName}"?\n\nAko ima stara vaganja, ostaje u istoriji ali nestaje iz kataloga.`)) return;
        const url = `/materials/${encodeURIComponent(row.code)}`;
        try {
            try {
                await api.delete(url);
            } catch (err) {
                if (err?.response?.status !== 409 || !err.response.data?.needsConfirm) throw err;
                if (!window.confirm(`⚠ ${err.response.data.error}\n\nNastaviti sa brisanjem?`)) return;
                await api.delete(url, { params: { force: 1 } });
            }
            router.push('/inventory');
        } catch (err) {
            setMessage({ tone: 'danger', text: err?.response?.data?.error || 'Brisanje nije uspjelo.' });
        }
    };

    if (loading) return <div className="ui-page"><div className="ui-skeleton" style={{ height: 420 }} /></div>;
    if (!row) {
        return (
            <div className="ui-page">
                <EmptyState icon={Boxes} title="Materijal nije pronađen" text="Možda je obrisan iz kataloga." action={<Link href="/inventory" className="ui-btn secondary"><ArrowLeft size={16} />Nazad na materijale</Link>} />
            </div>
        );
    }

    const code = displayCode(row.code);
    const stockKg = toNum(row.stockKg);
    const top = partners[0];

    return (
        <div className="ui-page matp">
            <nav className="matp-crumbs" aria-label="Putanja">
                <Link href="/inventory">Skladište</Link>
                <ChevronRight size={14} aria-hidden="true" />
                <Link href="/inventory">Materijali i stanje</Link>
                <ChevronRight size={14} aria-hidden="true" />
                <span aria-current="page">{row.materialName}</span>
            </nav>

            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <div className="matp-kicker">
                        <span className="matp-dot" style={{ background: metalPalette(row.category).mid }} aria-hidden="true" />
                        {row.category || 'Ostalo'}{code ? ` · šifra ${code}` : ''}
                    </div>
                    <h1 className="ui-page-title">{row.materialName}</h1>
                    <div className="ui-page-subtitle">Stanje i kretanje za lokaciju <b>{locationName || 'sve lokacije'}</b></div>
                </div>
                <div className="ui-page-actions no-print">
                    <Segmented options={PERIODS} value={period} onChange={setPeriod} ariaLabel="Period" />
                </div>
            </div>

            {message.text && <Alert tone={message.tone} onClose={() => setMessage({ tone: 'success', text: '' })}>{message.text}</Alert>}

            <div className="ui-kpi-grid kpi-4">
                <StatCard label="Na stanju" value={`${fmtNum(stockKg)} kg`} hint={`${tons(stockKg)}${toNum(row.avgBuyPrice) > 0 ? ` · prosj. nabavna ${fmtPrice(row.avgBuyPrice)} KM/kg` : ''}`} />
                <StatCard label={isIn ? 'Primljeno u periodu' : 'Izdato u periodu'} value={tons(totalKg)} hint={`${moves.length} ${isIn ? 'ulaza' : 'izlaza'}`} loading={ticketsLoading} />
                <StatCard label={isIn ? 'Isplaćeno / vrijednost' : 'Naplaćeno / vrijednost'} value={fmtMoney(totalKm)} hint={totalKg > 0 ? `prosjek ${fmtPrice(totalKm / totalKg)} KM/kg` : 'nema kretanja'} loading={ticketsLoading} />
                <StatCard label={isIn ? 'Dobavljača i prodavaca' : 'Kupaca'} value={fmtNum(partners.length)} hint={top ? `najviše: ${top.name}` : '—'} loading={ticketsLoading} />
            </div>

            <div className="matp-grid">
                <div className="matp-main">
                    <section className="ui-card">
                        <div className="ui-card-header matp-head">
                            <div>
                                <div className="ui-card-title">{isIn ? 'Ko je donio' : 'Kome je otišlo'}</div>
                                <div className="ui-card-subtitle">Klikni komitenta da vidiš samo njegove {isIn ? 'dolaske' : 'preuzimanja'}</div>
                            </div>
                            <Segmented options={DIRECTIONS} value={direction} onChange={setDirection} ariaLabel="Smjer" />
                        </div>
                        {ticketsLoading ? (
                            <div className="ui-skeleton" style={{ height: 160, margin: 16 }} />
                        ) : partners.length === 0 ? (
                            <EmptyState icon={Boxes} title={isIn ? 'Nema ulaza u periodu' : 'Nema izlaza u periodu'} text="Probaj duži period gore desno." />
                        ) : partners.map((p, i) => (
                            <button key={p.key} type="button" className="matp-rank" aria-pressed={partnerKey === p.key} onClick={() => setPartnerKey((k) => (k === p.key ? '' : p.key))}>
                                <span className="matp-rank-i">{String(i + 1).padStart(2, '0')}</span>
                                <span className="matp-rank-name">
                                    <b>{p.name}</b>
                                    <small>{p.firm ? 'Firma' : 'Fizičko lice'} · {p.count} {isIn ? (p.count === 1 ? 'dolazak' : 'dolazaka') : 'puta'} · zadnji {fmtDate(p.last)}</small>
                                </span>
                                <span className="matp-rank-kg">
                                    <b>{tons(p.kg)}</b>
                                    <span className="matp-bar"><i style={{ width: `${totalKg > 0 ? (p.kg / totalKg) * 100 : 0}%` }} /></span>
                                </span>
                                <span className="matp-rank-km">
                                    <b>{fmtMoney(p.km)}</b>
                                    <small>{p.kg > 0 ? `${fmtPrice(p.km / p.kg)} KM/kg` : '—'}</small>
                                </span>
                            </button>
                        ))}
                    </section>

                    <section className="ui-card">
                        <div className="ui-card-header matp-head">
                            <div>
                                <div className="ui-card-title">{isIn ? 'Svi ulazi' : 'Svi izlazi'}{selectedPartner ? ` · ${selectedPartner.name}` : ''}</div>
                                <div className="ui-card-subtitle">{visibleMoves.length} {isIn ? 'ulaza' : 'izlaza'} · {tons(visibleMoves.reduce((s, t) => s + toNum(t.net), 0))}</div>
                            </div>
                            {selectedPartner && <Button variant="ghost" size="sm" icon={X} onClick={() => setPartnerKey('')}>Svi komitenti</Button>}
                        </div>
                        {!ticketsLoading && visibleMoves.length > 0 && (
                            <div className="ui-table-wrap">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Komitent</th>
                                            <th>Datum</th>
                                            <th>Dokument</th>
                                            <th>Izvor</th>
                                            <th className="num">Količina</th>
                                            <th className="num">KM/kg</th>
                                            <th className="num">Iznos</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {visibleMoves.map((t) => (
                                            <tr key={t.id}>
                                                <td style={{ fontWeight: 500 }}>{partnerOf(t)}</td>
                                                <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(t.date)} <span className="muted">{fmtTime(t.date)}</span></td>
                                                <td><Link href={`/gate/${t.id}`} className="matp-doc">{t.code}</Link>{t.plate && !['WALK-IN', 'MALOPRODAJA'].includes(t.plate) && <span className="muted"> · {t.plate}</span>}</td>
                                                <td><Badge tone={t.type === 'POS' || t.type === 'POS_OUT' ? 'orange' : 'info'}>{SOURCE[t.type]}</Badge></td>
                                                <td className="num" style={{ fontWeight: 600 }}>{fmtNum(t.net)} kg</td>
                                                <td className="num">{toNum(t.pricePerKg) > 0 ? fmtPrice(t.pricePerKg) : '—'}</td>
                                                <td className="num">{fmtMoney(t.total)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>
                </div>

                <aside className="matp-side">
                    <form className="ui-card matp-form" onSubmit={saveMaterial}>
                        <div className="ui-card-header"><div className="ui-card-title">Podaci o materijalu</div></div>
                        <div className="ui-card-body stack" style={{ gap: 12 }}>
                            <Field label="Naziv" required>
                                <input className="ui-input" value={form.name} onChange={setField('name')} />
                            </Field>
                            <Field label="Tip materijala" required>
                                <Select className="ui-input" value={form.newTypeMode ? '__new__' : form.categoryId} onChange={(e) => setForm((f) => ({ ...f, newTypeMode: e.target.value === '__new__', categoryId: e.target.value === '__new__' ? f.categoryId : e.target.value }))}>
                                    {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                    <option value="__new__">+ Novi tip…</option>
                                </Select>
                            </Field>
                            {form.newTypeMode && (
                                <Field label="Naziv novog tipa" required>
                                    <input className="ui-input" value={form.newType} onChange={setField('newType')} placeholder="npr. Prokrom" />
                                </Field>
                            )}
                            <div className="matp-two">
                                <Field label="Šifra" hint="Opciono">
                                    <input className="ui-input font-code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} />
                                </Field>
                                <Field label="Jedinica">
                                    <Select className="ui-input" value={form.baseUnit} onChange={setField('baseUnit')}>
                                        <option value="KG">kg</option>
                                        <option value="KOM">kom</option>
                                    </Select>
                                </Field>
                                <Field label="Otkup KM/kg">
                                    <input className="ui-input" inputMode="decimal" value={form.buyPrice} onChange={setField('buyPrice')} placeholder="0,40" />
                                </Field>
                                <Field label="Prodaja KM/kg">
                                    <input className="ui-input" inputMode="decimal" value={form.basePrice} onChange={setField('basePrice')} placeholder="0,45" />
                                </Field>
                            </div>
                            <div className="matp-form-actions">
                                <Button variant="ghost" icon={Trash2} onClick={deleteMaterial} style={{ color: 'var(--danger-ink)' }}>Obriši</Button>
                                {dirty && <Button variant="secondary" onClick={() => setForm(initialForm)}>Poništi</Button>}
                                <Button type="submit" icon={Save} disabled={!dirty || saving === 'material'}>{saving === 'material' ? 'Čuvam…' : 'Sačuvaj'}</Button>
                            </div>
                        </div>
                    </form>

                    <form className="ui-card" onSubmit={saveStock}>
                        <div className="ui-card-header">
                            <div>
                                <div className="ui-card-title">Ručna promjena stanja</div>
                                <div className="ui-card-subtitle">Inventura i korekcije, bez vage</div>
                            </div>
                        </div>
                        <div className="ui-card-body stack" style={{ gap: 12 }}>
                            <Segmented options={[{ value: 'in', label: 'Dodaj' }, { value: 'out', label: 'Skini' }]} value={stock.mode} onChange={(mode) => setStock((s) => ({ ...s, mode }))} ariaLabel="Vrsta promjene" />
                            <div className="matp-two">
                                <Field label="Količina (kg)" required>
                                    <input className="ui-input" inputMode="decimal" value={stock.quantity} onChange={(e) => setStock((s) => ({ ...s, quantity: e.target.value }))} placeholder="npr. 1250" />
                                </Field>
                                <Field label="Cijena KM/kg">
                                    <input className="ui-input" inputMode="decimal" value={stock.unitPrice} onChange={(e) => setStock((s) => ({ ...s, unitPrice: e.target.value }))} />
                                </Field>
                            </div>
                            <Field label="Napomena">
                                <input className="ui-input" value={stock.note} onChange={(e) => setStock((s) => ({ ...s, note: e.target.value }))} placeholder="npr. inventura" />
                            </Field>
                            <Button type="submit" variant={stock.mode === 'in' ? 'success' : 'primary'} icon={stock.mode === 'in' ? PackagePlus : PackageMinus} disabled={saving === 'stock'}>
                                {saving === 'stock' ? 'Snimam…' : stock.mode === 'in' ? 'Dodaj na stanje' : 'Skini sa stanja'}
                            </Button>
                        </div>
                    </form>
                </aside>
            </div>

            <style>{`
                .matp-crumbs { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13px; color: var(--text-3); margin-bottom: -8px; }
                .matp-crumbs a { color: var(--text-3); }
                .matp-crumbs a:hover { color: var(--text); }
                .matp-crumbs [aria-current] { color: var(--text); font-weight: 500; }
                .matp-kicker { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font: 600 11px var(--font-display); letter-spacing: .12em; text-transform: uppercase; color: var(--text-3); }
                .matp-dot { width: 8px; height: 8px; border-radius: 50%; }
                .matp-grid { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 16px; align-items: start; }
                .matp-main, .matp-side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
                .matp-side { position: sticky; top: 0; }
                .matp-head { flex-wrap: wrap; gap: 10px; }
                .matp-rank { display: grid; grid-template-columns: 26px minmax(0, 1fr) 150px 130px; gap: 14px; align-items: center; width: 100%; padding: 12px 20px; border: 0; border-bottom: 1px solid var(--border-soft); border-radius: 0; background: transparent; text-align: left; color: var(--text); }
                .matp-rank:last-child { border-bottom: 0; }
                .matp-rank[aria-pressed='true'] { background: #f7f7f5; box-shadow: inset 3px 0 0 var(--signal); }
                .matp-rank-i { font: 600 12px var(--font-display); color: #a5aab0; font-variant-numeric: tabular-nums; }
                .matp-rank-name { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
                .matp-rank-name b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .matp-rank-name small, .matp-rank-km small { font-size: 12.5px; color: var(--text-3); }
                .matp-rank-kg { display: flex; flex-direction: column; gap: 6px; }
                .matp-rank-kg b, .matp-rank-km b { font-weight: 600; font-variant-numeric: tabular-nums; }
                .matp-rank-km { display: flex; flex-direction: column; gap: 2px; align-items: flex-end; text-align: right; }
                .matp-bar { height: 5px; border-radius: 999px; background: var(--border-soft); overflow: hidden; }
                .matp-bar i { display: block; height: 100%; border-radius: 999px; background: var(--ink); }
                .matp-doc { font-weight: 600; color: var(--primary-ink); font-variant-numeric: tabular-nums; }
                .matp-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
                .matp-form-actions { display: flex; gap: 8px; align-items: center; }
                .matp-form-actions > :first-child { margin-right: auto; }
                @media (max-width: 1100px) {
                    .matp-grid { grid-template-columns: minmax(0, 1fr); }
                    .matp-side { position: static; }
                }
                @media (max-width: 640px) {
                    /* red 1: broj · komitent · kg; red 2: iznos i cijena */
                    .matp-rank { grid-template-columns: 22px minmax(0, 1fr) auto; gap: 4px 10px; padding: 12px; }
                    .matp-rank-kg { grid-column: 3; grid-row: 1; align-items: flex-end; }
                    .matp-bar { display: none; }
                    .matp-rank-km { grid-column: 2 / -1; grid-row: 2; flex-direction: row; justify-content: space-between; align-items: baseline; }
                    .matp-rank-km b { font-size: 13px; font-weight: 500; color: var(--text-2); }
                    .ui-page-actions .ui-segmented { width: 100%; overflow-x: auto; }
                }
            `}</style>
        </div>
    );
}
