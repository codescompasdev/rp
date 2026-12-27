'use client';

import { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Trash2, Users } from 'lucide-react';
import Modal from '@/components/UI/Modal';
import PageHeader from '@/components/UI/PageHeader';
import Card from '@/components/UI/Card';
import StatCard from '@/components/UI/StatCard';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Alert from '@/components/UI/Alert';
import SearchInput from '@/components/UI/SearchInput';
import EmptyState from '@/components/UI/EmptyState';
import { Badge } from '@/components/UI/Badge';
import api from '@/lib/api';
import { getAuthUser } from '@/lib/authStorage';
import { fmtNum } from '@/lib/format';
import { normalizeApiList } from '@/lib/materialsAdapter';
import { NAV_GROUPS } from '@/components/Layout/navConfig';
import Select from '@/components/UI/Select';

// ekrani koje backend pušta samo adminu (ostalo prati uloge iz navigacije)
const ADMIN_ONLY_PATHS = new Set(['/system/users', '/system/logs']);
const APP_ROLE = { admin: 'owner', manager: 'owner', operator: 'worker', fleet: 'fleet' };

/** Za svaku ulogu: koje kartice modula vidi (izvedeno iz stvarne navigacije, ne ručno). */
function accessFor(group, role) {
    const appRole = APP_ROLE[role];
    const groupOk = !group.roles || group.roles.includes(appRole);
    const items = group.items.filter((item) => groupOk
        && (item.roles ? item.roles.includes(appRole) : appRole !== 'fleet')
        && (role === 'admin' || !ADMIN_ONLY_PATHS.has(item.path)));
    const level = items.length === 0 ? 'none' : items.length === group.items.length ? 'full' : 'part';
    return { level, names: items.map((i) => i.name) };
}
const ACCESS_LABEL = { full: ['Sve', 'success'], part: ['Dio', 'warning'], none: ['Nema', 'neutral'] };

const NEEDS_LOCATION = ['manager', 'operator'];

const initialForm = {
    id: '',
    name: '',
    email: '',
    password: '',
    pin: '',
    hasPin: false,
    removePin: false,
    role: 'operator',
    companyId: '',
};

const ROLE_META = {
    admin: { label: 'Admin', tone: 'violet', hint: 'Sve lokacije, puna prava' },
    manager: { label: 'Manager', tone: 'info', hint: 'Vlasnički pregled za svoju lokaciju' },
    operator: { label: 'Operator', tone: 'neutral', hint: 'Rad na vagi i skladištu' },
    fleet: { label: 'Voditelj parka', tone: 'warning', hint: 'Vidi samo vozni park: vozila, vozače, dijelove i rokove' },
    driver: { label: 'Vozač', tone: 'success', hint: 'Vidi samo svoju smjenu na telefonu. Novi vozač se dodaje u Vozni park, Vozači.' },
};

function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
}

export default function SystemUsersPage() {
    // uloga iz localStorage → čita se tek u pregledniku
    const [isAdmin, setIsAdmin] = useState(null);
    const [users, setUsers] = useState([]);
    const [locations, setLocations] = useState([]);
    const [form, setForm] = useState(initialForm);
    const [formOpen, setFormOpen] = useState(false);
    const [error, setError] = useState('');
    const [formError, setFormError] = useState('');
    const [info, setInfo] = useState('');
    const [loading, setLoading] = useState(false);
    const [listLoading, setListLoading] = useState(true);
    const [search, setSearch] = useState('');

    const editing = Boolean(form.id);

    const refresh = async () => {
        const [usersRes, locationsRes] = await Promise.all([
            api.get('/auth/users'),
            api.get('/locations'),
        ]);
        setUsers(normalizeApiList(usersRes));
        setLocations(normalizeApiList(locationsRes));
    };

    useEffect(() => {
        const admin = String(getAuthUser()?.role || '').toLowerCase() === 'admin';
        setIsAdmin(admin);
        if (!admin) return;
        refresh().catch(() => setError('Neuspješno učitavanje korisnika.')).finally(() => setListLoading(false));
    }, []);

    const locationLabelById = useMemo(() => {
        const map = new Map();
        locations.forEach((location) => map.set(location.id, location.code ? `${location.code} · ${location.name}` : location.name));
        return map;
    }, [locations]);

    const visibleUsers = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return users;
        return users.filter((u) => [u.name, u.email, u.role, locationLabelById.get(u.companyId)].join(' ').toLowerCase().includes(q));
    }, [users, search, locationLabelById]);

    const openCreate = () => {
        setForm({ ...initialForm, companyId: locations[0]?.id || '' });
        setFormError('');
        setFormOpen(true);
    };

    const startEdit = (user) => {
        setForm({
            id: user.id,
            name: user.name || '',
            email: user.email || '',
            password: '',
            pin: '',
            hasPin: Boolean(user.hasPin),
            removePin: false,
            role: user.role || 'operator',
            companyId: user.companyId || locations[0]?.id || '',
        });
        setFormError('');
        setFormOpen(true);
    };

    const submit = async (event) => {
        event.preventDefault();
        setLoading(true);
        setFormError('');
        setInfo('');
        try {
            const payload = {
                name: form.name,
                email: form.email,
                role: form.role,
                companyId: !NEEDS_LOCATION.includes(form.role) ? null : (form.companyId || null),
            };
            if (!editing || form.password.trim()) {
                payload.password = form.password;
            }
            if (form.pin.trim()) {
                if (!/^\d{4,6}$/.test(form.pin.trim())) throw new Error('PIN mora imati 4 do 6 cifara.');
                payload.pin = form.pin.trim();
            } else if (form.removePin) {
                payload.pin = '';
            }

            if (editing) {
                await api.put(`/auth/users/${form.id}`, payload);
                setInfo('Korisnik je ažuriran.');
            } else {
                if (!form.password.trim()) {
                    throw new Error('Lozinka je obavezna za novog korisnika.');
                }
                await api.post('/auth/users', payload);
                setInfo('Korisnik je kreiran.');
            }
            await refresh();
            setFormOpen(false);
            setForm(initialForm);
        } catch (err) {
            setFormError(err?.response?.data?.error || err?.message || 'Greška pri snimanju korisnika.');
        } finally {
            setLoading(false);
        }
    };

    const removeUser = async (user) => {
        if (!window.confirm(`Obrisati korisnika ${user.email}?`)) return;
        setError('');
        setInfo('');
        try {
            await api.delete(`/auth/users/${user.id}`);
            setInfo('Korisnik je obrisan.');
            await refresh();
        } catch (err) {
            setError(err?.response?.data?.error || 'Brisanje korisnika nije uspjelo.');
        }
    };

    if (isAdmin === null) {
        return <div className="ui-page"><PageHeader title="Korisnici" subtitle="Učitavanje..." /></div>;
    }

    if (!isAdmin) {
        return (
            <div className="ui-page">
                <PageHeader title="Korisnici" />
                <Alert tone="warning">Ova stranica je dostupna samo administratoru.</Alert>
            </div>
        );
    }

    const countRole = (role) => users.filter((u) => (u.role || 'operator') === role).length;

    return (
        <div className="ui-page">
            <PageHeader
                title="Korisnici"
                subtitle={listLoading ? 'Učitavanje...' : `${fmtNum(users.length)} korisnika · ${fmtNum(countRole('admin'))} admin · ${fmtNum(countRole('manager'))} menadžera · ${fmtNum(countRole('operator'))} operatera`}
                actions={<Button icon={Plus} onClick={openCreate}>Novi korisnik</Button>}
            />

            {info && <Alert tone="success" onClose={() => setInfo('')}>{info}</Alert>}
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}

            <div className="usr-grid">
            <Card flush>
                <div className="ui-toolbar" style={{ padding: 14, borderBottom: '1px solid var(--border)' }}>
                    <SearchInput className="grow" value={search} onChange={setSearch} placeholder="Pretraži ime, email, ulogu, lokaciju..." />
                </div>
                {listLoading ? (
                    <div className="stack" style={{ padding: 18, gap: 10 }}>{[0, 1, 2].map((i) => <div key={i} className="ui-skeleton" style={{ height: 44 }} />)}</div>
                ) : visibleUsers.length === 0 ? (
                    <EmptyState icon={Users} title="Nema korisnika" />
                ) : (
                    <div className="ui-table-wrap">
                        <table>
                            <thead>
                                <tr>
                                    <th>Korisnik</th>
                                    <th>Uloga</th>
                                    <th>Lokacija</th>
                                    <th style={{ width: 90 }} />
                                </tr>
                            </thead>
                            <tbody>
                                {visibleUsers.map((user) => {
                                    const meta = ROLE_META[user.role] || { label: user.role, tone: 'neutral' };
                                    return (
                                        <tr key={user.id}>
                                            <td>
                                                <div className="row" style={{ gap: 10 }}>
                                                    <span className="hd-avatar" aria-hidden="true">{initials(user.name)}</span>
                                                    <div>
                                                        <div style={{ fontWeight: 600 }}>{user.name}</div>
                                                        <div className="muted" style={{ fontSize: 12 }}>{user.email}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                <div className="row" style={{ gap: 6 }}>
                                                    <Badge tone={meta.tone}>{meta.label}</Badge>
                                                    {user.hasPin ? <Badge tone="success">PIN</Badge> : <Badge tone="outline">bez PIN-a</Badge>}
                                                </div>
                                            </td>
                                            <td>{user.companyId ? (locationLabelById.get(user.companyId) || user.companyId) : <span className="muted">{ROLE_META[user.role] && user.role !== 'admin' ? 'Vozni park' : 'Sve lokacije'}</span>}</td>
                                            <td>
                                                <div className="row" style={{ gap: 2, justifyContent: 'flex-end' }}>
                                                    <Button variant="ghost" size="sm" icon={Pencil} aria-label={`Uredi ${user.email}`} title="Uredi" onClick={() => startEdit(user)} />
                                                    <Button variant="ghost" size="sm" icon={Trash2} aria-label={`Obriši ${user.email}`} title="Obriši" onClick={() => removeUser(user)} />
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </Card>

            <Card title="Uloge i dozvole" subtitle="Šta koja uloga vidi — isto pravilo provjerava i server" flush>
                <div className="ui-table-wrap">
                    <table>
                        <thead>
                            <tr>
                                <th>Modul</th>
                                {['admin', 'manager', 'operator', 'fleet'].map((role) => <th key={role}>{ROLE_META[role].label}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            {NAV_GROUPS.map((group) => (
                                <tr key={group.id}>
                                    <td style={{ fontWeight: 500 }}>{group.title}</td>
                                    {['admin', 'manager', 'operator', 'fleet'].map((role) => {
                                        const access = accessFor(group, role);
                                        const [label, tone] = ACCESS_LABEL[access.level];
                                        return (
                                            <td key={role}>
                                                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                                                    <Badge tone={tone}>{label}</Badge>
                                                    {access.level === 'part' && <span className="muted" style={{ fontSize: 12.5 }}>{access.names.join(', ')}</span>}
                                                </div>
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Card>
            </div>
            <style>{`
                .usr-grid { display: grid; grid-template-columns: minmax(0, 2fr) minmax(320px, 1fr); gap: 16px; align-items: start; }
                @media (max-width: 1100px) { .usr-grid { grid-template-columns: minmax(0, 1fr); } }
            `}</style>

            <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'Uredi korisnika' : 'Novi korisnik'} subtitle={editing ? form.email : undefined} width={560}>
                <form onSubmit={submit}>
                    <div className="ui-form-grid">
                        <Field label="Ime i prezime" required span="all">
                            <input className="ui-input" value={form.name} onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))} required autoFocus />
                        </Field>
                        <Field label="Email" required span="all">
                            <input type="email" className="ui-input" value={form.email} onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))} required />
                        </Field>
                        <Field label={editing ? 'Nova lozinka (opciono)' : 'Lozinka'} required={!editing} span="all" hint={editing ? 'Ostavi prazno da lozinka ostane ista.' : undefined}>
                            <input type="password" className="ui-input" autoComplete="new-password" value={form.password} onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))} required={!editing} />
                        </Field>
                        <Field
                            label={form.hasPin ? 'Novi PIN za prijavu (opciono)' : 'PIN za prijavu'}
                            span="all"
                            hint={form.hasPin ? 'Korisnik već ima PIN. Ostavi prazno da ostane isti.' : '4 do 6 cifara, npr. 1234. Radnik se prijavljuje samo ovim PIN-om.'}
                        >
                            <input
                                className="ui-input font-code"
                                inputMode="numeric"
                                autoComplete="off"
                                maxLength={6}
                                value={form.pin}
                                onChange={(e) => setForm((prev) => ({ ...prev, pin: e.target.value.replace(/\D/g, ''), removePin: false }))}
                                placeholder="npr. 1234"
                            />
                            {form.hasPin && (
                                <label className="row" style={{ gap: 6, marginTop: 8, fontSize: 13 }}>
                                    <input type="checkbox" checked={form.removePin} onChange={(e) => setForm((prev) => ({ ...prev, removePin: e.target.checked, pin: '' }))} />
                                    Ukloni PIN (prijava samo emailom)
                                </label>
                            )}
                        </Field>
                        <Field label="Uloga" hint={ROLE_META[form.role]?.hint}>
                            <Select className="ui-input" value={form.role} onChange={(e) => setForm((prev) => ({ ...prev, role: e.target.value }))}>
                                <option value="operator">Operator</option>
                                <option value="manager">Manager</option>
                                <option value="admin">Admin</option>
                                <option value="fleet">Voditelj voznog parka</option>
                                {form.role === 'driver' && <option value="driver">Vozač</option>}
                            </Select>
                        </Field>
                        {NEEDS_LOCATION.includes(form.role) ? (
                            <Field label="Lokacija" required>
                                <Select className="ui-input" value={form.companyId} onChange={(e) => setForm((prev) => ({ ...prev, companyId: e.target.value }))} required>
                                    {locations.map((location) => (
                                        <option key={location.id} value={location.id}>
                                            {location.code ? `${location.code} · ${location.name}` : location.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                        ) : (
                            <Field label="Lokacija"><div className="ui-input" style={{ display: 'flex', alignItems: 'center', background: 'var(--surface-2)' }}>{form.role === 'admin' ? 'Sve lokacije' : 'Ne treba za vozni park'}</div></Field>
                        )}
                    </div>
                    {formError && <Alert tone="danger" style={{ marginTop: 14 }}>{formError}</Alert>}
                    <div className="ui-modal-footer">
                        <Button variant="secondary" onClick={() => setFormOpen(false)}>Otkaži</Button>
                        <Button type="submit" disabled={loading}>{loading ? 'Snimanje...' : editing ? 'Sačuvaj izmjene' : 'Kreiraj korisnika'}</Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
