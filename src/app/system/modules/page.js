'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import api from '@/lib/api';
import { getCurrentRole } from '@/lib/userRole';
import Alert from '@/components/UI/Alert';
import Button from '@/components/UI/Button';
import Select from '@/components/UI/Select';
import { DEFAULT_MODULES, MODULE_COLORS, MODULE_ICONS, PAGES, buildNavGroups } from '@/components/Layout/navConfig';
import { setNavModulesCache, useNavModules } from '@/components/Layout/useNavModules';

const clone = (value) => JSON.parse(JSON.stringify(value));
const ALL_PATHS = Object.keys(PAGES).filter((path) => !PAGES[path].hidden);
const move = (list, i, dir) => {
    const next = [...list];
    const j = i + dir;
    if (j < 0 || j >= next.length) return list;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
};

/** Vlasnik pravi module (grupe stranica) za bočni meni i početnu; važi za sve korisnike. */
export default function ModulesPage() {
    const saved = useNavModules();
    const [draft, setDraft] = useState(null);
    const [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const [isOwner, setIsOwner] = useState(true);

    useEffect(() => { setIsOwner(getCurrentRole() === 'owner'); }, []);
    // dok vlasnik ne mijenja, prati ono što je sačuvano na serveru
    useEffect(() => { if (!dirty) setDraft(clone(saved)); }, [saved, dirty]);

    const update = (fn) => {
        setDraft((current) => fn(clone(current)));
        setDirty(true);
        setInfo('');
    };
    const setModule = (i, patch) => update((mods) => { mods[i] = { ...mods[i], ...patch }; return mods; });
    // stranica je u jednom modulu: dodavanje u ovaj je premješta iz drugog
    const addPage = (i, path) => update((mods) => mods.map((mod, k) => ({
        ...mod,
        items: k === i ? [...mod.items, path] : mod.items.filter((p) => p !== path),
    })));
    const moduleOf = (path) => (draft || []).find((mod) => mod.items.includes(path));

    const used = useMemo(() => new Set((draft || []).flatMap((mod) => mod.items)), [draft]);
    const free = ALL_PATHS.filter((path) => !used.has(path));
    const preview = useMemo(() => (draft ? buildNavGroups(draft, 'owner') : []), [draft]);

    const save = async () => {
        if (draft.some((mod) => !String(mod.title || '').trim())) {
            setError('Svaki modul mora imati naziv.');
            return;
        }
        setBusy(true);
        setError('');
        try {
            const res = await api.put('/settings/nav-modules', { modules: draft });
            setNavModulesCache(res?.data?.data || null);
            setDirty(false);
            setInfo('Moduli su sačuvani. Svi korisnici vide novi meni.');
        } catch (err) {
            setError(err?.response?.data?.error || 'Moduli nisu sačuvani.');
        } finally {
            setBusy(false);
        }
    };

    const reset = async () => {
        setBusy(true);
        setError('');
        try {
            await api.put('/settings/nav-modules', { reset: true });
            setNavModulesCache(null);
            setDraft(clone(DEFAULT_MODULES));
            setDirty(false);
            setInfo('Vraćeni su zadani moduli.');
        } catch (err) {
            setError(err?.response?.data?.error || 'Vraćanje nije uspjelo.');
        } finally {
            setBusy(false);
        }
    };

    if (!isOwner) {
        return <div className="ui-page"><Alert tone="warning">Module uređuje samo vlasnik.</Alert></div>;
    }
    if (!draft) return <div className="ui-page"><div className="ui-skeleton" style={{ height: 320 }} /></div>;

    return (
        <div className="ui-page">
            <div className="ui-page-header">
                <div>
                    <h1 className="ui-page-title">Moduli i meni</h1>
                    <div className="ui-page-subtitle">Grupiši stranice u module kako tvojim ljudima odgovara. Važi za sve korisnike, a radnik i dalje vidi samo stranice koje smije.</div>
                </div>
                <div className="ui-page-actions">
                    <Button variant="secondary" icon={RotateCcw} onClick={reset} disabled={busy}>Vrati zadano</Button>
                    <Button icon={Save} onClick={save} disabled={busy || !dirty}>{busy ? 'Čuvam…' : 'Sačuvaj'}</Button>
                </div>
            </div>

            {info && <Alert tone="success" onClose={() => setInfo('')}>{info}</Alert>}
            {error && <Alert tone="danger" onClose={() => setError('')}>{error}</Alert>}

            <div className="mod-grid">
                <div className="mod-list">
                    {draft.map((mod, i) => {
                        const [bg, fg] = MODULE_COLORS[mod.color] || MODULE_COLORS.gray;
                        const Icon = MODULE_ICONS[mod.icon] || MODULE_ICONS.Folder;
                        return (
                            <section key={mod.id} className="ui-card mod-card">
                                <div className="mod-head">
                                    <span className="mod-index">{String(i + 1).padStart(2, '0')}</span>
                                    <span className="pt-icon" style={{ width: 40, height: 40, borderRadius: 11, background: bg, color: fg }} aria-hidden="true"><Icon size={19} strokeWidth={1.8} /></span>
                                    <input className="ui-input mod-title" value={mod.title} maxLength={40} aria-label="Naziv modula" placeholder="Naziv modula" onChange={(e) => setModule(i, { title: e.target.value })} />
                                    <div className="mod-tools">
                                        <button type="button" aria-label="Modul gore" onClick={() => update((mods) => move(mods, i, -1))} disabled={i === 0}><ArrowUp size={15} /></button>
                                        <button type="button" aria-label="Modul dolje" onClick={() => update((mods) => move(mods, i, 1))} disabled={i === draft.length - 1}><ArrowDown size={15} /></button>
                                        <button type="button" aria-label="Obriši modul" onClick={() => update((mods) => mods.filter((_, k) => k !== i))} disabled={draft.length === 1}><Trash2 size={15} /></button>
                                    </div>
                                </div>

                                <div className="mod-look">
                                    <div className="mod-swatches" role="radiogroup" aria-label="Ikona">
                                        {Object.entries(MODULE_ICONS).map(([key, KeyIcon]) => (
                                            <button key={key} type="button" role="radio" aria-checked={mod.icon === key} aria-label={key} onClick={() => setModule(i, { icon: key })}><KeyIcon size={15} /></button>
                                        ))}
                                    </div>
                                    <div className="mod-swatches" role="radiogroup" aria-label="Boja">
                                        {Object.entries(MODULE_COLORS).map(([key, [cBg, cFg]]) => (
                                            <button key={key} type="button" role="radio" aria-checked={mod.color === key} aria-label={key} className="mod-color" style={{ background: cBg, color: cFg }} onClick={() => setModule(i, { color: key })}><span /></button>
                                        ))}
                                    </div>
                                </div>

                                <div className="mod-pages">
                                    {mod.items.length === 0 && <div className="muted" style={{ fontSize: 13 }}>Prazan modul se ne prikazuje u meniju. Dodaj mu stranicu.</div>}
                                    {mod.items.map((path, k) => (
                                        <div key={path} className="mod-page">
                                            <span><b>{PAGES[path]?.name || path}</b><small>{PAGES[path]?.desc}</small></span>
                                            <div className="mod-tools">
                                                <button type="button" aria-label="Stranica gore" onClick={() => setModule(i, { items: move(mod.items, k, -1) })} disabled={k === 0}><ArrowUp size={14} /></button>
                                                <button type="button" aria-label="Stranica dolje" onClick={() => setModule(i, { items: move(mod.items, k, 1) })} disabled={k === mod.items.length - 1}><ArrowDown size={14} /></button>
                                                <button type="button" aria-label="Izbaci iz modula" onClick={() => setModule(i, { items: mod.items.filter((p) => p !== path) })}><X size={14} /></button>
                                            </div>
                                        </div>
                                    ))}
                                    {ALL_PATHS.some((path) => !mod.items.includes(path)) && (
                                        <Select className="ui-input mod-add" value="" aria-label="Dodaj stranicu u modul" onChange={(e) => e.target.value && addPage(i, e.target.value)}>
                                            <option value="">+ Dodaj ili premjesti stranicu…</option>
                                            {ALL_PATHS.filter((path) => !mod.items.includes(path)).map((path) => {
                                                const from = moduleOf(path);
                                                return <option key={path} value={path}>{PAGES[path].name}{from ? ` (iz: ${from.title})` : ''}</option>;
                                            })}
                                        </Select>
                                    )}
                                </div>
                            </section>
                        );
                    })}

                    <button type="button" className="mod-new" onClick={() => update((mods) => [...mods, { id: `m${Date.now()}`, title: 'Novi modul', icon: 'Folder', color: 'gray', items: [] }])}>
                        <Plus size={18} />Novi modul
                    </button>
                </div>

                <aside className="mod-side">
                    <div className="pt-label" style={{ marginBottom: 10 }}>Ovako izgleda meni</div>
                    <div className="mod-preview">
                        {preview.map((group, i) => (
                            <div key={group.id} className="sb-group" style={{ marginTop: i ? 14 : 0 }}>
                                <div className="sb-label"><span className="sb-index">{String(i + 1).padStart(2, '0')}</span><span>{group.title}</span></div>
                                {group.items.map((item) => {
                                    const ItemIcon = item.icon;
                                    return <span key={item.path} className="sb-link"><ItemIcon size={16} strokeWidth={1.9} aria-hidden="true" /><span>{item.name}</span></span>;
                                })}
                            </div>
                        ))}
                    </div>
                    {free.length > 0 && (
                        <p className="muted" style={{ fontSize: 13, marginTop: 12 }}>
                            Stranice bez modula ({free.map((path) => PAGES[path].name).join(', ')}) idu u „Ostalo“, da ne nestanu iz menija.
                        </p>
                    )}
                </aside>
            </div>

            <style>{`
                .mod-grid { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 20px; align-items: start; }
                .mod-list { display: flex; flex-direction: column; gap: 12px; }
                .mod-card { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
                .mod-head { display: flex; align-items: center; gap: 12px; }
                .mod-index { font: 600 11px var(--font-display); letter-spacing: .12em; color: #a5aab0; font-variant-numeric: tabular-nums; }
                .mod-title { flex: 1; min-width: 0; font-weight: 600; font-size: 15px; }
                .mod-tools { display: flex; gap: 4px; flex-shrink: 0; }
                .mod-tools button { width: 30px; height: 30px; display: grid; place-items: center; padding: 0; border-radius: 8px; border: 1px solid var(--border-strong); background: var(--surface); color: var(--text-2); }
                .mod-tools button:disabled { opacity: .4; cursor: default; }
                .mod-look { display: flex; flex-wrap: wrap; gap: 10px 18px; }
                .mod-swatches { display: flex; flex-wrap: wrap; gap: 4px; }
                .mod-swatches button { width: 30px; height: 30px; display: grid; place-items: center; padding: 0; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text-2); }
                .mod-swatches button[aria-checked='true'] { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); color: var(--text); }
                .mod-color span { width: 12px; height: 12px; border-radius: 50%; background: currentColor; }
                .mod-pages { display: flex; flex-direction: column; gap: 6px; }
                .mod-page { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px 8px 12px; border-radius: 10px; background: var(--surface-2); border: 1px solid var(--border-soft); }
                .mod-page > span { display: flex; flex-direction: column; min-width: 0; }
                .mod-page b { font-size: 14px; font-weight: 600; }
                .mod-page small { font-size: 12.5px; color: var(--text-3); }
                .mod-add { color: var(--text-2); }
                .mod-new { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 64px; border: 1.5px dashed #cfcfca; border-radius: 16px; background: transparent; color: var(--text-2); font-weight: 600; }
                .mod-new:hover { border-color: var(--ink); color: var(--text); }
                .mod-side { position: sticky; top: 0; }
                .mod-preview { padding: 14px 10px; border-radius: 16px; background: var(--ink); color: #c4c8ce; }
                .mod-preview .sb-link { cursor: default; height: 34px; }
                .mod-preview .sb-link:hover { background: transparent; color: #b8bdc5; }
                @media (max-width: 1100px) { .mod-grid { grid-template-columns: minmax(0, 1fr); } .mod-side { position: static; } }
                @media (max-width: 640px) { .mod-head { flex-wrap: wrap; } .mod-title { flex-basis: calc(100% - 100px); } }
            `}</style>
        </div>
    );
}
