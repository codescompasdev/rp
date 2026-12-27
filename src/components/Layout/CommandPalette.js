'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CornerDownLeft, Home, Plus, Search } from 'lucide-react';
import { visibleNavGroups } from './navConfig';
import { useNavModules } from './useNavModules';

const fold = (text) => String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj');

const ACTIONS = [
    { label: 'Novo vaganje', path: '/gate', keywords: 'vaga kamion mjerenje', roles: ['owner', 'worker'] },
    { label: 'Novi otkup — fizičko lice', path: '/gate/walk-in', keywords: 'otkup gotovina', roles: ['owner', 'worker'] },
    { label: 'Novi otkup — pravno lice', path: '/gate/walk-in-legal', keywords: 'otkup firma dobavljac', roles: ['owner', 'worker'] },
    { label: 'Nova najava prijema', path: '/gate/announcements/new', keywords: 'najava dolazak', roles: ['owner', 'worker'] },
    { label: 'Nabavka dijela za vozilo', path: '/fleet/nabavka/nova', keywords: 'dio guma naruci kamion', roles: ['owner', 'fleet'] },
    { label: 'Nova prodaja na malo', path: '/gate/retail', keywords: 'prodaja kupac', roles: ['owner', 'worker'] },
];

/** Brza pretraga (⌘K / Ctrl+K): skok na bilo koji ekran ili česta radnja. */
export default function CommandPalette({ open, onClose, role }) {
    const router = useRouter();
    const inputRef = useRef(null);
    const [query, setQuery] = useState('');
    const [index, setIndex] = useState(0);
    const modules = useNavModules();

    const entries = useMemo(() => {
        const pages = visibleNavGroups(role, modules).flatMap((group) => group.items.map((item) => ({
            label: item.name, path: item.path, hint: group.title, icon: item.icon, kind: 'Ekrani', keywords: group.title,
        })));
        const actions = ACTIONS.filter((a) => a.roles.includes(role)).map((a) => ({ ...a, hint: 'Radnja', icon: Plus, kind: 'Radnje' }));
        return [{ label: 'Početna', path: '/', hint: 'Sve stranice', icon: Home, kind: 'Ekrani', keywords: 'pocetna home' }, ...pages, ...actions];
    }, [role, modules]);

    const results = useMemo(() => {
        const q = fold(query).trim();
        if (!q) return entries;
        return entries.filter((e) => fold(`${e.label} ${e.hint} ${e.keywords || ''}`).includes(q));
    }, [entries, query]);

    useEffect(() => {
        if (!open) return;
        setQuery('');
        setIndex(0);
        const t = setTimeout(() => inputRef.current?.focus(), 10);
        return () => clearTimeout(t);
    }, [open]);

    useEffect(() => { setIndex(0); }, [query]);

    if (!open) return null;

    const go = (entry) => {
        if (!entry) return;
        onClose();
        router.push(entry.path);
    };

    const onKeyDown = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); onClose(); }
        else if (event.key === 'ArrowDown') { event.preventDefault(); setIndex((i) => Math.min(i + 1, results.length - 1)); }
        else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
        else if (event.key === 'Enter') { event.preventDefault(); go(results[index]); }
    };

    let lastKind = '';
    return (
        <div className="cmdk-backdrop" onMouseDown={onClose}>
            <div className="cmdk" role="dialog" aria-modal="true" aria-label="Brza pretraga" onMouseDown={(e) => e.stopPropagation()}>
                <div className="cmdk-input">
                    <Search size={18} aria-hidden="true" />
                    <input
                        ref={inputRef}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={onKeyDown}
                        placeholder="Gdje ideš ili šta radiš? npr. vaganje, otkup, narudžbe"
                        aria-label="Pretraga ekrana i radnji"
                        role="combobox"
                        aria-expanded="true"
                        aria-controls="cmdk-list"
                        aria-activedescendant={results[index] ? `cmdk-${index}` : undefined}
                    />
                </div>
                <div className="cmdk-list" id="cmdk-list" role="listbox">
                    {results.length === 0 && <div className="cmdk-empty">Ništa ne odgovara pretrazi.</div>}
                    {results.map((entry, i) => {
                        const Icon = entry.icon;
                        const header = entry.kind !== lastKind ? entry.kind : null;
                        lastKind = entry.kind;
                        return (
                            <div key={`${entry.kind}-${entry.label}`}>
                                {header && <div className="cmdk-group">{header}</div>}
                                <button
                                    type="button"
                                    id={`cmdk-${i}`}
                                    role="option"
                                    aria-selected={i === index}
                                    className="cmdk-item"
                                    data-active={i === index}
                                    onMouseEnter={() => setIndex(i)}
                                    onClick={() => go(entry)}
                                >
                                    {Icon && <Icon size={16} aria-hidden="true" />}
                                    {entry.label}
                                    <small>{i === index ? <CornerDownLeft size={13} aria-label="Enter" /> : entry.hint}</small>
                                </button>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
