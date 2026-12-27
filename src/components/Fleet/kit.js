'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as XLSX from 'xlsx';
import { ChevronRight } from 'lucide-react';
import api from '@/lib/api';
import { fmtDate, fmtNum } from '@/lib/format';
import Alert from '@/components/UI/Alert';
import { Badge } from '@/components/UI/Badge';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Modal from '@/components/UI/Modal';
import Select from '@/components/UI/Select';

export const errText = (e) => e?.response?.data?.error || (e?.response ? 'Nije uspjelo. Pokušaj ponovo.' : 'Nema veze sa serverom.');

/** Podaci voznog parka: useFleet('/vehicles') → { data, loading, error, reload }. every = osvježavanje u ms. */
export function useFleet(path, every) {
    const [state, setState] = useState({ data: null, loading: true, error: '' });
    const latest = useRef(path);
    latest.current = path;
    const reload = useCallback(() => {
        if (!path) return Promise.resolve();
        return api.get(`/flota${path}`)
            .then((res) => { if (latest.current === path) setState({ data: res.data.data, loading: false, error: '' }); })
            .catch((e) => { if (latest.current === path) setState((s) => ({ ...s, loading: false, error: errText(e) })); });
    }, [path]);
    useEffect(() => {
        reload();
        if (!every) return undefined;
        const t = setInterval(() => { if (!document.hidden) reload(); }, every);
        return () => clearInterval(t);
    }, [reload, every]);
    return { ...state, reload };
}

/** "512.340" (hiljade), "180,5" i "180.5" su svi ispravni. null = prazno, NaN = nije broj. */
export function parseNum(value) {
    const s = String(value ?? '').replace(/\s/g, '');
    if (!s) return null;
    if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'));
    return Number(/^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s);
}
export const km = (v, d = 0) => (v === null || v === undefined ? '—' : `${fmtNum(v, d)} km`);
export const money = (v) => (v === null || v === undefined ? '—' : `${fmtNum(v, 2)} KM`);
export const days = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'dan' : 'dana'}`;
export function duration(sec) {
    const m = Math.round((sec || 0) / 60);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
export const plural = (n, one, few, many) => {
    const a = n % 10; const b = n % 100;
    return `${fmtNum(n)} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
};
export function exportExcel(name, sheets) {
    const wb = XLSX.utils.book_new();
    for (const [title, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Napomena: 'Nema podataka' }]), title);
    XLSX.writeFile(wb, `${name}.xlsx`);
}

export const CATEGORY = { kamion: 'kamion', hladnjaca: 'hladnjača', cisterna: 'cisterna', kombi: 'kombi', putnicko: 'putničko', prikolica: 'prikolica', ostalo: 'ostalo' };
export const ORDER_STATUS = { prijavljeno: ['Prijavljeno', 'neutral'], ceka_dijelove: ['Čeka dijelove', 'warning'], u_radu: ['U radu', 'info'], gotovo: ['Gotovo', 'success'], otkazan: ['Otkazan', 'neutral'] };
export const ORDER_KIND = { redovni: 'Redovni servis', kvar: 'Kvar', gume: 'Gume', registracija: 'Registracija', ostalo: 'Ostalo' };
export const PURPOSE = { kvar: 'Kvar', servis: 'Servis', magacin: 'Magacin', gume: 'Gume' };
export const PART_GROUP = { ulja: 'Ulja i tečnosti', filteri: 'Filteri', kocnice: 'Kočnice', elektrika: 'Elektrika', ovjes: 'Ovjes i vazduh', ostalo: 'Ostalo' };
export const PARTNER_KIND = { dijelovi: 'Dijelovi', radionica: 'Radionica', gume: 'Gume', ulja: 'Ulja i AdBlue', ostalo: 'Ostalo' };
export const DOC_KINDS = { vehicle: ['Registracija', 'Osiguranje', 'Kasko', 'Tahograf', 'PP aparat', 'Licenca vozila', 'Ostalo'], driver: ['Vozačka dozvola', 'Ljekarsko uvjerenje', 'Kartica tahografa', 'KOD 95', 'Ostalo'] };

/** [tekst, boja] za jedno vozilo, isto na svim ekranima. */
export function vehicleStatus(v) {
    if (v.shift_id) return ['Na putu', 'success'];
    if (v.order_status === 'ceka_dijelove') return ['Čeka dijelove', 'warning'];
    if (v.order_status === 'u_radu' || v.status === 'na_servisu') return ['U radionici', 'warning'];
    if (v.blocked_by) return ['Ne voziti', 'danger'];
    if (v.status === 'van_upotrebe') return ['Van upotrebe', 'neutral'];
    return ['Slobodno', 'info'];
}
export const onService = (v) => !v.shift_id && (v.order_status || v.status === 'na_servisu' || v.blocked_by);

/** Koliko ima do servisa, po onome što prije ističe. */
export function serviceLeft(s) {
    if (!s) return null;
    const byKm = s.km_left !== null && (s.days_left === null || s.km_left / 250 <= s.days_left);
    const left = byKm ? s.km_left : s.days_left;
    const text = byKm ? km(Math.abs(Math.round(left))) : days(Math.abs(left));
    return left < 0 ? `kasni ${text}` : `za ${text}`;
}
export function DaysLeft({ value, warn = 30 }) {
    if (value < 0) return <Badge tone="danger">isteklo</Badge>;
    const text = value === 0 ? 'danas' : days(value);
    return value > warn ? text : <Badge tone={value <= 7 ? 'danger' : 'warning'}>{text}</Badge>;
}
export function purchaseBadge(p) {
    if (p.status === 'trazeno') return <Badge tone="warning">Traženo</Badge>;
    if (p.status === 'stiglo') return <Badge tone="success">Stiglo {fmtDate(p.arrived_at)}</Badge>;
    if (p.status === 'ugradjeno') return <Badge>Ugrađeno</Badge>;
    if (p.late_days > 0) return <Badge tone="danger">Kasni {days(p.late_days)}</Badge>;
    return <Badge tone="info">{p.expected_on ? `Stiže ${fmtDate(p.expected_on)}` : 'Naručeno'}</Badge>;
}
/** Obavještenje je u bazi "Naslov: poruka"; vodi na stranicu gdje se rješava. */
export function alertView(a) {
    const i = a.message.indexOf(': ');
    const href = { dokument: '/fleet/registracije', servis: '/fleet/servis', kvar: '/fleet/servis', dio_stigao: '/fleet/servis', gume: '/fleet/gume', nabavka: '/fleet/nabavka', dio_min: '/fleet/dijelovi', gorivo: '/fleet/gorivo' }[a.kind]
        || (a.shift_id ? `/fleet/voznje/${a.shift_id}` : '/fleet/obavjestenja');
    return { title: i > 0 ? a.message.slice(0, i) : a.message, text: i > 0 ? a.message.slice(i + 2) : '', href, tone: a.severity === 'hitno' ? 'danger' : a.severity === 'info' ? 'neutral' : 'warning' };
}

/* ------------------------------------------------------------------ prikaz */

export const Two = ({ a, b, href }) => (
    <div className="fl-two">{href ? <Link href={href} className="dp-link">{a}</Link> : <span>{a}</span>}{b ? <small>{b}</small> : null}</div>
);
export function Crumbs({ items }) {
    return (
        <nav className="dp-crumbs" aria-label="Putanja">
            {items.map(([label, href], i) => (
                <Fragment key={label}>
                    {i > 0 && <ChevronRight size={14} aria-hidden="true" />}
                    {href ? <Link href={href}>{label}</Link> : <span aria-current="page">{label}</span>}
                </Fragment>
            ))}
        </nav>
    );
}
export function Item({ icon: Icon, tone = 'neutral', title, text, right, href, onClick, pressed }) {
    const body = (
        <>
            {Icon && <span className={`fl-ico ${tone}`} aria-hidden="true"><Icon size={17} strokeWidth={1.9} /></span>}
            <span className="fl-item-text"><b>{title}</b>{text ? <small>{text}</small> : null}</span>
            {right ?? (href ? <ChevronRight size={16} aria-hidden="true" /> : null)}
        </>
    );
    if (href) return <Link href={href} className="fl-item">{body}</Link>;
    if (onClick) return <button type="button" className="fl-item" onClick={onClick} aria-pressed={pressed}>{body}</button>;
    return <div className="fl-item">{body}</div>;
}
export const Dl = ({ rows }) => <dl className="dp-dl">{rows.filter(Boolean).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v || '—'}</dd></Fragment>)}</dl>;
export const Bar = ({ label, value, pct, tone }) => (
    <div className="fl-bar"><div><b>{label}</b><span>{value}</span></div><div className="dp-bar"><i style={{ width: `${Math.max(0, Math.min(100, pct || 0))}%`, background: tone === 'danger' ? '#c2410c' : undefined }} /></div></div>
);
export function Table({ cols, rows, empty = 'Još nema ništa.', selected }) {
    if (!rows.length) return <div className="fl-empty">{empty}</div>;
    return (
        <div className="ui-table-wrap">
            <table>
                <thead><tr>{cols.map((c, i) => <th key={i} className={c?.[1] === 'r' ? 'r' : undefined}>{Array.isArray(c) ? c[0] : c}</th>)}</tr></thead>
                <tbody>{rows.map(({ key, cells, onClick }) => (
                    <tr key={key} onClick={onClick} data-selected={selected === key || undefined} className={onClick ? 'fl-click' : undefined}>
                        {cells.map((cell, i) => <td key={i} className={cols[i]?.[1] === 'r' ? 'r' : undefined}>{cell}</td>)}
                    </tr>
                ))}</tbody>
            </table>
        </div>
    );
}
export function State({ q, children, height = 320 }) {
    if (q.error && !q.data) return <Alert tone="danger">{q.error} <button type="button" className="fl-linkbtn" onClick={q.reload}>Pokušaj ponovo</button></Alert>;
    if (!q.data) return <div className="ui-skeleton" style={{ height }} />;
    return children;
}

/** Slika iz privatnog foldera: traži prijavu, pa ne može obični <img src>. */
export function Photo({ name, alt }) {
    const [url, setUrl] = useState('');
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let made = ''; let off = false;
        setUrl(''); setFailed(false);
        api.get(`/flota/uploads/${name}`, { responseType: 'blob' })
            .then((res) => { if (off) return; made = URL.createObjectURL(res.data); setUrl(made); })
            .catch(() => { if (!off) setFailed(true); });
        return () => { off = true; if (made) URL.revokeObjectURL(made); };
    }, [name]);
    if (failed) return <div className="fl-photo">Slika se ne može otvoriti</div>;
    return url ? <a href={url} target="_blank" rel="noreferrer"><img className="fl-photo" src={url} alt={alt} /></a> : <div className="ui-skeleton" style={{ height: 170 }} />;
}

/**
 * Jedan prozor za sve unose. fields: { name, label, type: text|number|date|datetime-local|select|textarea|check, options, required, hint, wide, show(values) }.
 * Brojevi se čitaju sa zarezom ili tačkom; onSave dobija gotove vrijednosti, a greška servera ostaje u prozoru.
 */
export function FormModal({ title, subtitle, fields, initial = {}, submit = 'Sačuvaj', onSave, onClose, extra }) {
    const [values, setValues] = useState(initial);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const shown = fields.filter((f) => !f.show || f.show(values));
    const set = (name, value) => setValues((v) => ({ ...v, [name]: value }));

    const save = async (e) => {
        e.preventDefault();
        const out = {};
        for (const f of shown) {
            let v = values[f.name] ?? (f.type === 'check' ? false : '');
            if (f.type === 'number') {
                v = parseNum(v);
                if (Number.isNaN(v)) return setError(`${f.label}: upiši broj.`);
            } else if (v === '') v = null;
            if (f.required && (v === null || v === '')) return setError(`Upiši: ${f.label.toLowerCase()}.`);
            out[f.name] = v;
        }
        setBusy(true);
        setError('');
        try {
            await onSave(out);
            onClose();
        } catch (err) {
            setError(err?.response || err?.isAxiosError ? errText(err) : err.message);
            setBusy(false);
        }
        return undefined;
    };

    return (
        <Modal open onClose={onClose} title={title} subtitle={subtitle} width={620}>
            <form onSubmit={save} noValidate>
                <div className="ui-form-grid">
                    {shown.map((f, i) => {
                        const id = `f-${f.name}`;
                        const props = { id, className: 'ui-input', value: values[f.name] ?? '', onChange: (e) => set(f.name, e.target.value) };
                        if (f.type === 'check') {
                            return <label key={f.name} className="fl-check"><input type="checkbox" checked={Boolean(values[f.name])} onChange={(e) => set(f.name, e.target.checked)} />{f.label}</label>;
                        }
                        return (
                            <Field key={f.name} label={f.label} required={f.required} hint={f.hint} htmlFor={id} span={f.wide ? 'all' : undefined}>
                                {f.type === 'select' ? (
                                    <Select {...props}>
                                        {!f.required || !values[f.name] ? <option value="">{f.empty || 'Izaberi…'}</option> : null}
                                        {(typeof f.options === 'function' ? f.options(values) : f.options).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                                    </Select>
                                ) : f.type === 'textarea' ? <textarea {...props} rows={3} />
                                    : <input {...props} type={['date', 'datetime-local'].includes(f.type) ? f.type : 'text'} inputMode={f.type === 'number' ? 'decimal' : f.inputMode} autoFocus={i === 0} autoComplete="off" maxLength={f.max} />}
                            </Field>
                        );
                    })}
                </div>
                {extra}
                {error && <Alert tone="danger" style={{ marginTop: 14 }}>{error}</Alert>}
                <div className="ui-modal-footer">
                    <Button variant="secondary" onClick={onClose}>Otkaži</Button>
                    <Button type="submit" disabled={busy}>{busy ? 'Čuvam…' : submit}</Button>
                </div>
            </form>
        </Modal>
    );
}
/** Vrijednost iz baze u polje forme (zarez umjesto tačke). */
export const forInput = (v) => (typeof v === 'number' ? String(v).replace('.', ',') : v ?? '');
export const formOf = (row, names) => Object.fromEntries(names.map((n) => [n, forInput(row?.[n])]));
