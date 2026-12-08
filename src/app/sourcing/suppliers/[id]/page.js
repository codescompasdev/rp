'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { ArrowLeft, Boxes, ChevronRight, Pencil, Power, Save } from 'lucide-react';
import api from '@/lib/api';
import { fmtDate, fmtMoney, fmtNum, fmtTime, localYmd, toNum } from '@/lib/format';
import { displayCode, normalizeApiList } from '@/lib/materialsAdapter';
import { DIRECTIONS, DIRECTION_OF, PERIODS, SOURCE, groupMoves, isDone, periodStart } from '@/lib/movements';
import { orderDoneKg, orderPlannedKg } from '@/lib/orders';
import { bonitetTone, supplierFormToPayload, supplierToForm } from '@/lib/suppliers';
import Alert from '@/components/UI/Alert';
import { Badge, StatusBadge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import EmptyState from '@/components/UI/EmptyState';
import Segmented from '@/components/UI/Segmented';
import StatCard from '@/components/UI/StatCard';
import SupplierFormFields from '@/components/Suppliers/SupplierFormFields';

const tons = (kg) => `${fmtNum(toNum(kg) / 1000, 2)} t`;
const fmtPrice = (value) => toNum(value).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function sinceText(date) {
    if (!date) return '—';
    const days = Math.floor((Date.now() - new Date(date).getTime()) / 86400000);
    return days <= 0 ? 'danas' : days === 1 ? 'jučer' : `prije ${days} dana`;
}

/**
 * Kartica komitenta: firma (/sourcing/suppliers/:id) ili fizičko lice (/sourcing/suppliers/osoba?ime=…).
 * Šta je donio po materijalima, koliko mu je isplaćeno, po kojoj cijeni i kada je zadnji put bio.
 */
export default function PartnerCardPage() {
    const { id } = useParams();
    const searchParams = useSearchParams();
    const personName = id === 'osoba' ? String(searchParams.get('ime') || '').trim() : '';
    const isPerson = id === 'osoba';

    const [supplier, setSupplier] = useState(null);
    const [loading, setLoading] = useState(!isPerson);
    const [tickets, setTickets] = useState([]);
    const [ticketsLoading, setTicketsLoading] = useState(true);
    const [period, setPeriod] = useState('year');
    const [direction, setDirection] = useState('in');
    const [editForm, setEditForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState({ tone: 'success', text: '' });

    const loadSupplier = useCallback(async () => {
        if (isPerson) return;
        try {
            const res = await api.get(`/sourcing/suppliers/${id}`);
            setSupplier(res?.data?.data || null);
        } catch {
            setSupplier(null);
        } finally {
            setLoading(false);
        }
    }, [id, isPerson]);

    useEffect(() => { loadSupplier(); }, [loadSupplier]);

    useEffect(() => {
        if (isPerson && !personName) return undefined;
        let cancelled = false;
        const from = periodStart(period);
        setTicketsLoading(true);
        const who = isPerson ? { driver: personName } : { supplierId: id };
        api.get('/gate/tickets', { params: { ...who, limit: 2000, ...(from ? { dateFrom: from, dateTo: localYmd() } : {}) } })
            .then((res) => { if (!cancelled) setTickets(normalizeApiList(res)); })
            .catch(() => { if (!cancelled) setTickets([]); })
            .finally(() => { if (!cancelled) setTicketsLoading(false); });
        return () => { cancelled = true; };
    }, [id, isPerson, personName, period]);

    // samo kretanja ovog komitenta (zaštita ako server ne poznaje filter)
    const mine = useMemo(() => tickets.filter((t) => (isPerson
        ? !t.supplierId && String(t.driver || '').toLowerCase() === personName.toLowerCase()
        : t.supplierId === id)), [tickets, isPerson, personName, id]);
    const moves = useMemo(
        () => mine.filter((t) => isDone(t) && DIRECTION_OF[t.type] === direction).sort((a, b) => new Date(b.date) - new Date(a.date)),
        [mine, direction],
    );
    const byMaterial = useMemo(
        () => groupMoves(moves, (t) => t.materialId, (t) => ({ name: t.material?.name || '—', code: displayCode(t.material?.code), category: t.material?.categoryRef?.name || t.material?.category || '' })),
        [moves],
    );
    const totalKg = byMaterial.reduce((sum, m) => sum + m.kg, 0);
    const totalKm = byMaterial.reduce((sum, m) => sum + m.km, 0);
    const last = moves[0]?.date || null;
    const isIn = direction === 'in';
    // za fizičko lice: zadnji upisani broj lične karte i prvi dolazak
    const sellerDocument = mine.find((t) => t.sellerDocument)?.sellerDocument || '';
    const firstVisit = mine.length ? mine.reduce((min, t) => (new Date(t.date) < new Date(min) ? t.date : min), mine[0].date) : null;

    const saveSupplier = async (e) => {
        e.preventDefault();
        if (!editForm?.name?.trim()) return setMessage({ tone: 'danger', text: 'Naziv je obavezan.' });
        setSaving(true);
        try {
            await api.put(`/sourcing/suppliers/${id}`, supplierFormToPayload(editForm));
            setEditForm(null);
            setMessage({ tone: 'success', text: 'Podaci su sačuvani.' });
            await loadSupplier();
        } catch (err) {
            setMessage({ tone: 'danger', text: err?.response?.data?.error || 'Čuvanje nije uspjelo.' });
        } finally {
            setSaving(false);
        }
    };

    const toggleActive = async () => {
        const deactivate = supplier.active !== false;
        if (deactivate && !window.confirm(`Deaktivirati "${supplier.name}"? Neće se nuditi u novim vaganjima.`)) return;
        try {
            if (deactivate) await api.delete(`/sourcing/suppliers/${id}`);
            else await api.put(`/sourcing/suppliers/${id}`, { active: true });
            setMessage({ tone: 'success', text: deactivate ? 'Komitent je deaktiviran.' : 'Komitent je ponovo aktivan.' });
            await loadSupplier();
        } catch (err) {
            setMessage({ tone: 'danger', text: err?.response?.data?.error || 'Promjena statusa nije uspjela.' });
        }
    };

    if (loading) return <div className="ui-page"><div className="ui-skeleton" style={{ height: 420 }} /></div>;
    if (isPerson ? !personName : !supplier) {
        return (
            <div className="ui-page">
                <EmptyState icon={Boxes} title="Komitent nije pronađen" text="Možda je obrisan ili je link nepotpun." action={<Link href="/sourcing/suppliers" className="ui-btn secondary"><ArrowLeft size={16} />Dobavljači</Link>} />
            </div>
        );
    }

    const name = isPerson ? personName : supplier.name;
    const active = isPerson || supplier.active !== false;
    const kicker = isPerson
        ? ['Fizičko lice', sellerDocument ? `LK ${sellerDocument}` : ''].filter(Boolean).join(' · ')
        : ['Firma', supplier.jib ? `JIB ${supplier.jib}` : '', supplier.city].filter(Boolean).join(' · ');

    return (
        <div className="ui-page dp">
            <nav className="dp-crumbs" aria-label="Putanja">
                {isPerson ? <Link href="/gate/walk-in">Otkup</Link> : <Link href="/sourcing/suppliers">Nabava</Link>}
                <ChevronRight size={14} aria-hidden="true" />
                {isPerson ? <Link href="/gate/walk-in">Fizička lica</Link> : <Link href="/sourcing/suppliers">Dobavljači</Link>}
                <ChevronRight size={14} aria-hidden="true" />
                <span aria-current="page">{name}</span>
            </nav>

            <div className="ui-page-header">
                <div style={{ minWidth: 0 }}>
                    <div className="dp-kicker">{kicker}</div>
                    <h1 className="ui-page-title">{name}</h1>
                    <div className="ui-page-subtitle row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        {!isPerson && <Badge tone={active ? 'success' : 'neutral'} dot>{active ? 'Aktivan' : 'Neaktivan'}</Badge>}
                        {!isPerson && supplier.bonitet && <Badge tone={bonitetTone(supplier.bonitet)}>Bonitet {supplier.bonitet}</Badge>}
                        <span>Zadnji dolazak: <b>{last ? `${fmtDate(last)} (${sinceText(last)})` : '—'}</b></span>
                    </div>
                </div>
                <div className="ui-page-actions no-print">
                    <Segmented options={PERIODS} value={period} onChange={setPeriod} ariaLabel="Period" />
                </div>
            </div>

            {message.text && <Alert tone={message.tone} onClose={() => setMessage({ tone: 'success', text: '' })}>{message.text}</Alert>}

            <div className="ui-kpi-grid kpi-4">
                <StatCard label={isIn ? 'Donio u periodu' : 'Kupio u periodu'} value={tons(totalKg)} hint={`${moves.length} ${isIn ? 'dolazaka' : 'preuzimanja'}`} loading={ticketsLoading} />
                <StatCard label={isIn ? 'Isplaćeno' : 'Naplaćeno'} value={fmtMoney(totalKm)} hint={totalKg > 0 ? `prosjek ${fmtPrice(totalKm / totalKg)} KM/kg` : 'nema kretanja'} loading={ticketsLoading} />
                <StatCard label="Zadnji dolazak" value={last ? fmtDate(last) : '—'} hint={sinceText(last)} loading={ticketsLoading} />
                <StatCard label="Materijala" value={fmtNum(byMaterial.length)} hint={byMaterial[0] ? `najviše: ${byMaterial[0].name}` : '—'} loading={ticketsLoading} />
            </div>

            <div className="dp-grid">
                <div className="dp-main">
                    <section className="ui-card">
                        <div className="ui-card-header dp-head">
                            <div>
                                <div className="ui-card-title">{isIn ? 'Šta donosi' : 'Šta kupuje'}</div>
                                <div className="ui-card-subtitle">Klikni materijal za njegovu stranicu i sve komitente koji ga {isIn ? 'donose' : 'kupuju'}</div>
                            </div>
                            <Segmented options={DIRECTIONS} value={direction} onChange={setDirection} ariaLabel="Smjer" />
                        </div>
                        {ticketsLoading ? (
                            <div className="ui-skeleton" style={{ height: 160, margin: 16 }} />
                        ) : byMaterial.length === 0 ? (
                            <EmptyState icon={Boxes} title={isIn ? 'Nema dolazaka u periodu' : 'Nema preuzimanja u periodu'} text="Probaj duži period gore desno." />
                        ) : byMaterial.map((m, i) => (
                            <Link key={m.key} href={`/inventory/${m.key}`} className="dp-rank">
                                <span className="dp-rank-i">{String(i + 1).padStart(2, '0')}</span>
                                <span className="dp-rank-name">
                                    <b>{m.name}</b>
                                    <small>{[m.category, m.code].filter(Boolean).join(' · ') || 'materijal'} · {m.count}× · zadnji {fmtDate(m.last)}</small>
                                </span>
                                <span className="dp-rank-kg">
                                    <b>{tons(m.kg)}</b>
                                    <span className="dp-bar"><i style={{ width: `${totalKg > 0 ? (m.kg / totalKg) * 100 : 0}%` }} /></span>
                                </span>
                                <span className="dp-rank-km">
                                    <b>{fmtMoney(m.km)}</b>
                                    <small>{m.kg > 0 ? `${fmtPrice(m.km / m.kg)} KM/kg` : '—'}</small>
                                </span>
                            </Link>
                        ))}
                    </section>

                    <section className="ui-card">
                        <div className="ui-card-header">
                            <div>
                                <div className="ui-card-title">{isIn ? 'Svi dolasci' : 'Sva preuzimanja'}</div>
                                <div className="ui-card-subtitle">{moves.length} · {tons(totalKg)} · {fmtMoney(totalKm)}</div>
                            </div>
                        </div>
                        {!ticketsLoading && moves.length > 0 && (
                            <div className="ui-table-wrap">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Materijal</th>
                                            <th>Datum</th>
                                            <th>Dokument</th>
                                            <th>Izvor</th>
                                            <th className="num">Količina</th>
                                            <th className="num">KM/kg</th>
                                            <th className="num">Iznos</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {moves.map((t) => (
                                            <tr key={t.id}>
                                                <td style={{ fontWeight: 500 }}><Link href={`/inventory/${t.materialId}`} className="dp-link">{t.material?.name || '—'}</Link></td>
                                                <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(t.date)} <span className="muted">{fmtTime(t.date)}</span></td>
                                                <td><Link href={`/gate/${t.id}`} className="dp-doc">{t.code}</Link>{t.plate && !['WALK-IN', 'MALOPRODAJA'].includes(t.plate) && <span className="muted"> · {t.plate}</span>}</td>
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

                <aside className="dp-side">
                    {isPerson ? (
                        <section className="ui-card">
                            <div className="ui-card-header"><div className="ui-card-title">Fizičko lice</div></div>
                            <div className="ui-card-body">
                                <dl className="dp-dl">
                                    <dt>Ime i prezime</dt><dd>{personName}</dd>
                                    <dt>Lična karta</dt><dd>{sellerDocument || '—'}</dd>
                                    <dt>Prvi dolazak</dt><dd>{firstVisit ? fmtDate(firstVisit) : '—'}</dd>
                                    <dt>Zadnji dolazak</dt><dd>{last ? fmtDate(last) : '—'}</dd>
                                    <dt>Dolazaka u periodu</dt><dd>{fmtNum(mine.filter(isDone).length)}</dd>
                                </dl>
                                <p className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>Fizičko lice se prepoznaje po imenu sa otkupa. Isto ime napisano drugačije vodi se kao druga osoba.</p>
                            </div>
                        </section>
                    ) : editForm ? (
                        <form className="ui-card" onSubmit={saveSupplier}>
                            <div className="ui-card-header"><div className="ui-card-title">Uredi podatke</div></div>
                            <div className="ui-card-body stack" style={{ gap: 12 }}>
                                <SupplierFormFields form={editForm} setForm={setEditForm} />
                                <div className="dp-form-actions">
                                    <span />
                                    <Button variant="secondary" onClick={() => setEditForm(null)} disabled={saving}>Odustani</Button>
                                    <Button type="submit" icon={Save} disabled={saving}>{saving ? 'Čuvam…' : 'Sačuvaj'}</Button>
                                </div>
                            </div>
                        </form>
                    ) : (
                        <section className="ui-card">
                            <div className="ui-card-header"><div className="ui-card-title">Podaci o firmi</div></div>
                            <div className="ui-card-body stack" style={{ gap: 14 }}>
                                <dl className="dp-dl">
                                    <dt>Šifra</dt><dd>{supplier.code}</dd>
                                    <dt>JIB</dt><dd>{supplier.jib || '—'}</dd>
                                    <dt>PDV obveznik</dt><dd>{supplier.pdv ? 'Da' : 'Ne'}</dd>
                                    <dt>Adresa</dt><dd>{[supplier.address, supplier.city].filter(Boolean).join(', ') || '—'}</dd>
                                    <dt>Telefon</dt><dd>{supplier.phone || '—'}</dd>
                                    <dt>Email</dt><dd>{supplier.email || '—'}</dd>
                                    <dt>Rok plaćanja</dt><dd>{fmtNum(supplier.paymentDays)} dana</dd>
                                    <dt>Bilans</dt><dd>{fmtMoney(supplier.balance)}</dd>
                                </dl>
                                <div className="dp-form-actions">
                                    <Button variant="ghost" icon={Power} onClick={toggleActive} style={{ color: active ? 'var(--danger-ink)' : undefined }}>{active ? 'Deaktiviraj' : 'Aktiviraj'}</Button>
                                    <Button variant="secondary" icon={Pencil} onClick={() => setEditForm(supplierToForm(supplier))}>Uredi</Button>
                                </div>
                            </div>
                        </section>
                    )}

                    {!isPerson && (supplier.contracts || []).length > 0 && (
                        <section className="ui-card">
                            <div className="ui-card-header">
                                <div className="ui-card-title">Narudžbe</div>
                                <Link href="/sourcing/contracts" className="dp-link" style={{ fontSize: 13 }}>Sve narudžbe</Link>
                            </div>
                            <div className="ui-card-body stack" style={{ gap: 14 }}>
                                {supplier.contracts.slice(0, 6).map((c) => {
                                    const planned = orderPlannedKg(c);
                                    const done = orderDoneKg(c);
                                    const pct = planned > 0 ? Math.min(100, (done / planned) * 100) : 0;
                                    return (
                                        <div key={c.id} className="stack" style={{ gap: 6 }}>
                                            <div className="row-between" style={{ fontSize: 13.5 }}>
                                                <b>{c.code}</b>
                                                <StatusBadge status={c.status} />
                                            </div>
                                            <div className="dp-bar"><i style={{ width: `${pct}%`, background: 'var(--in)' }} /></div>
                                            <div className="muted" style={{ fontSize: 12.5 }}>{tons(done)} od {tons(planned)}</div>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {!isPerson && (supplier.announcements || []).length > 0 && (
                        <section className="ui-card">
                            <div className="ui-card-header"><div className="ui-card-title">Najave</div></div>
                            <div className="ui-card-body stack" style={{ gap: 10 }}>
                                {supplier.announcements.slice(0, 6).map((a) => (
                                    <div key={a.id} className="row-between" style={{ alignItems: 'flex-start', fontSize: 13 }}>
                                        <div>
                                            <div style={{ fontWeight: 600 }}>{a.material?.name || a.code}</div>
                                            <div className="muted">{fmtDate(a.expectedDate)}</div>
                                        </div>
                                        <div style={{ textAlign: 'right' }}>
                                            <div style={{ fontWeight: 600 }}>{tons(a.expectedKg)}</div>
                                            <StatusBadge status={a.status} />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    )}
                </aside>
            </div>
        </div>
    );
}
