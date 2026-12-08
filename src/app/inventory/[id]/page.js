'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Boxes, ChevronRight, PackageMinus, PackagePlus, Save, Trash2 } from 'lucide-react';
import api from '@/lib/api';
import { getActiveCompanyId } from '@/lib/authStorage';
import { fmtDate, fmtMoney, fmtMonth, fmtNum, fmtTime, localYmd, toNum } from '@/lib/format';
import { getCurrentRole } from '@/lib/userRole';
import { displayCode, normalizeApiList } from '@/lib/materialsAdapter';
import { DIRECTIONS, DIRECTION_OF, PERIODS, SOURCE, groupMoves, isDone, partnerHref, partnerKey, partnerOf, periodStart } from '@/lib/movements';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import EmptyState from '@/components/UI/EmptyState';
import Field from '@/components/UI/Field';
import Segmented from '@/components/UI/Segmented';
import Select from '@/components/UI/Select';
import StatCard from '@/components/UI/StatCard';
import { metalPalette } from '@/components/UI/MetalArt';

const tons = (kg) => `${fmtNum(toNum(kg) / 1000, 2)} t`;
const fmtPrice = (value) => toNum(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// unos sa zarezom ili tačkom: "0,40" i "0.40" su isto
const parseInput = (value) => toNum(String(value ?? '').trim().replace(/\s/g, '').replace(',', '.'), NaN);
// cijena u polju: najviše 4 decimale, bez "0,48999999…" od decimalnog zapisa
const priceText = (value) => (toNum(value) ? String(Number(toNum(value).toFixed(4))).replace('.', ',') : '');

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
    const [form, setForm] = useState(null);
    const [stock, setStock] = useState({ mode: 'in', quantity: '', unitPrice: '', note: '' });
    const [saving, setSaving] = useState('');
    const [message, setMessage] = useState({ tone: 'success', text: '' });
    const [isOwner, setIsOwner] = useState(false);
    const [margin, setMargin] = useState(null);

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

    // zarada samo za vlasnika (cijene i razlika su poslovna tajna)
    useEffect(() => { setIsOwner(getCurrentRole() === 'owner'); }, []);
    useEffect(() => {
        if (!isOwner) return undefined;
        let cancelled = false;
        api.get('/reports/margins', { params: { materialId: id, from: periodStart(period) || '2000-01-01', to: localYmd() } })
            .then((res) => { if (!cancelled) setMargin(res?.data?.data?.materials?.[0] || null); })
            .catch(() => { if (!cancelled) setMargin(null); });
        return () => { cancelled = true; };
    }, [id, period, isOwner]);

    // završena kretanja u izabranom smjeru, pa zbir po komitentu (firma po ID-u, osoba po imenu)
    const moves = useMemo(
        () => tickets.filter((t) => isDone(t) && DIRECTION_OF[t.type] === direction && t.materialId === id)
            .sort((a, b) => new Date(b.date) - new Date(a.date)),
        [tickets, direction, id],
    );
    const partners = useMemo(
        () => groupMoves(moves, partnerKey, (t) => ({ name: partnerOf(t), firm: Boolean(t.supplierId), href: partnerHref({ supplierId: t.supplierId, name: partnerOf(t) }) })),
        [moves],
    );
    const totalKg = partners.reduce((sum, p) => sum + p.kg, 0);
    const totalKm = partners.reduce((sum, p) => sum + p.km, 0);
    const isIn = direction === 'in';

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
        <div className="ui-page dp">
            <nav className="dp-crumbs" aria-label="Putanja">
                <Link href="/inventory">Skladište</Link>
                <ChevronRight size={14} aria-hidden="true" />
                <Link href="/inventory">Materijali i stanje</Link>
                <ChevronRight size={14} aria-hidden="true" />
                <span aria-current="page">{row.materialName}</span>
            </nav>

            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <div className="dp-kicker">
                        <span className="dp-dot" style={{ background: metalPalette(row.category).mid }} aria-hidden="true" />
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

            <div className="dp-grid">
                <div className="dp-main">
                    <section className="ui-card">
                        <div className="ui-card-header dp-head">
                            <div>
                                <div className="ui-card-title">{isIn ? 'Ko je donio' : 'Kome je otišlo'}</div>
                                <div className="ui-card-subtitle">Klikni komitenta za njegovu karticu: šta je sve {isIn ? 'donio' : 'kupio'} i koliko mu je {isIn ? 'isplaćeno' : 'naplaćeno'}</div>
                            </div>
                            <Segmented options={DIRECTIONS} value={direction} onChange={setDirection} ariaLabel="Smjer" />
                        </div>
                        {ticketsLoading ? (
                            <div className="ui-skeleton" style={{ height: 160, margin: 16 }} />
                        ) : partners.length === 0 ? (
                            <EmptyState icon={Boxes} title={isIn ? 'Nema ulaza u periodu' : 'Nema izlaza u periodu'} text="Probaj duži period gore desno." />
                        ) : partners.map((p, i) => (
                            <Link key={p.key} href={p.href || '#'} className="dp-rank">
                                <span className="dp-rank-i">{String(i + 1).padStart(2, '0')}</span>
                                <span className="dp-rank-name">
                                    <b>{p.name}</b>
                                    <small>{p.firm ? 'Firma' : 'Fizičko lice'} · {p.count} {isIn ? (p.count === 1 ? 'dolazak' : 'dolazaka') : 'puta'} · zadnji {fmtDate(p.last)}</small>
                                </span>
                                <span className="dp-rank-kg">
                                    <b>{tons(p.kg)}</b>
                                    <span className="dp-bar"><i style={{ width: `${totalKg > 0 ? (p.kg / totalKg) * 100 : 0}%` }} /></span>
                                </span>
                                <span className="dp-rank-km">
                                    <b>{fmtMoney(p.km)}</b>
                                    <small>{p.kg > 0 ? `${fmtPrice(p.km / p.kg)} KM/kg` : '—'}</small>
                                </span>
                            </Link>
                        ))}
                    </section>

                    <section className="ui-card">
                        <div className="ui-card-header dp-head">
                            <div>
                                <div className="ui-card-title">{isIn ? 'Svi ulazi' : 'Svi izlazi'}</div>
                                <div className="ui-card-subtitle">{moves.length} {isIn ? 'ulaza' : 'izlaza'} · {tons(totalKg)}</div>
                            </div>
                        </div>
                        {!ticketsLoading && moves.length > 0 && (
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
                                        {moves.map((t) => {
                                            const href = partnerHref({ supplierId: t.supplierId, name: partnerOf(t) });
                                            return (
                                            <tr key={t.id}>
                                                <td style={{ fontWeight: 500 }}>{href ? <Link href={href} className="dp-link">{partnerOf(t)}</Link> : partnerOf(t)}</td>
                                                <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(t.date)} <span className="muted">{fmtTime(t.date)}</span></td>
                                                <td><Link href={`/gate/${t.id}`} className="dp-doc">{t.code}</Link>{t.plate && !['WALK-IN', 'MALOPRODAJA'].includes(t.plate) && <span className="muted"> · {t.plate}</span>}</td>
                                                <td><Badge tone={t.type === 'POS' || t.type === 'POS_OUT' ? 'orange' : 'info'}>{SOURCE[t.type]}</Badge></td>
                                                <td className="num" style={{ fontWeight: 600 }}>{fmtNum(t.net)} kg</td>
                                                <td className="num">{toNum(t.pricePerKg) > 0 ? fmtPrice(t.pricePerKg) : '—'}</td>
                                                <td className="num">{fmtMoney(t.total)}</td>
                                            </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </section>

                    {isOwner && margin && margin.months.length > 0 && (
                        <section className="ui-card">
                            <div className="ui-card-header">
                                <div>
                                    <div className="ui-card-title">Zarada</div>
                                    <div className="ui-card-subtitle">
                                        Prosj. otkup {fmtPrice(margin.avgBuy)} · prosj. prodaja {margin.avgSell ? fmtPrice(margin.avgSell) : '—'} KM/kg
                                        {margin.marginPerKg !== null ? ` · razlika ${fmtPrice(margin.marginPerKg)} KM/kg` : ''}
                                    </div>
                                </div>
                                <b style={{ fontSize: 18, color: margin.realized < 0 ? 'var(--danger-ink)' : 'var(--success-ink)' }}>{fmtMoney(margin.realized, 0)}</b>
                            </div>
                            <div className="ui-table-wrap">
                                <table>
                                    <thead>
                                        <tr><th>Mjesec</th><th className="num">Kupljeno</th><th className="num">Prosj. otkup</th><th className="num">Prodano</th><th className="num">Prosj. prodaja</th><th className="num">Razlika</th></tr>
                                    </thead>
                                    <tbody>
                                        {[...margin.months].reverse().map((mo) => (
                                            <tr key={mo.month}>
                                                <td style={{ fontWeight: 600 }}>{fmtMonth(mo.month)}</td>
                                                <td className="num">{tons(mo.inKg)}</td>
                                                <td className="num">{mo.avgBuy ? fmtPrice(mo.avgBuy) : '—'}</td>
                                                <td className="num">{tons(mo.outKg)}</td>
                                                <td className="num">{mo.avgSell ? fmtPrice(mo.avgSell) : '—'}</td>
                                                <td className="num" style={{ fontWeight: 600, color: mo.realized < 0 ? 'var(--danger-ink)' : undefined }}>{fmtMoney(mo.realized, 0)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    )}
                </div>

                <aside className="dp-side">
                    <form className="ui-card dp-form" onSubmit={saveMaterial}>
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
                            <div className="dp-two">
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
                            <div className="dp-form-actions">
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
                            <div className="dp-two">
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

        </div>
    );
}
