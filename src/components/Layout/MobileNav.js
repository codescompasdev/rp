'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, LayoutGrid, Settings2, X } from 'lucide-react';
import { findActivePath, visibleNavGroups } from './navConfig';
import { useNavModules } from './useNavModules';

const index = (i) => String(i + 1).padStart(2, '0');

/**
 * Telefon i tablet: donja traka (nadohvat palca) sa početnom, prva tri modula i "Meni",
 * koji otvara mrežu svih stranica.
 */
export default function MobileNav({ role }) {
    const pathname = usePathname();
    const groups = visibleNavGroups(role, useNavModules());
    const activePath = findActivePath(pathname);
    const [open, setOpen] = useState(false);

    useEffect(() => { setOpen(false); }, [pathname]);
    useEffect(() => {
        if (!open) return undefined;
        const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const quick = groups.slice(0, 3);
    const inQuick = quick.some((group) => group.items.some((item) => item.path === activePath));

    return (
        <>
            {open && (
                <div className="mm" role="dialog" aria-label="Sve stranice">
                    {/* zbijeno: svi moduli staju na jedan ekran telefona */}
                    {groups.map((group, i) => (
                        <section key={group.id} aria-label={group.title}>
                            <div className="pt-label"><span>{index(i)}</span>{group.title}</div>
                            <div className="mm-grid">
                                {group.items.map((item) => {
                                    const Icon = item.icon;
                                    return (
                                        <Link key={item.path} href={item.path} className="mm-link" aria-current={activePath === item.path ? 'page' : undefined}>
                                            <span className="mm-ico" style={{ background: group.bg, color: group.fg }} aria-hidden="true"><Icon size={17} strokeWidth={1.9} /></span>
                                            <span>{item.name}</span>
                                        </Link>
                                    );
                                })}
                            </div>
                        </section>
                    ))}
                    {role === 'owner' && (
                        <div className="mm-grid">
                            <Link href="/system/modules" className="mm-link" aria-current={activePath === '/system/modules' ? 'page' : undefined}>
                                <span className="mm-ico" style={{ background: 'var(--surface-3)', color: 'var(--text-2)' }} aria-hidden="true"><Settings2 size={17} strokeWidth={1.9} /></span>
                                <span>Uredi module</span>
                            </Link>
                        </div>
                    )}
                </div>
            )}

            <nav className="mnav" aria-label="Brza navigacija">
                <Link href="/" className="mnav-item" data-active={!open && pathname === '/'} aria-current={pathname === '/' ? 'page' : undefined}>
                    <Home size={20} strokeWidth={1.9} aria-hidden="true" />
                    <span>Početna</span>
                </Link>
                {quick.map((group) => {
                    const Icon = group.icon;
                    const current = group.items.some((item) => item.path === activePath);
                    return (
                        <Link key={group.id} href={group.items[0].path} className="mnav-item" data-active={!open && current} aria-current={current ? 'page' : undefined}>
                            <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
                            <span>{group.title}</span>
                        </Link>
                    );
                })}
                <button
                    type="button"
                    className="mnav-item"
                    data-active={open || (!inQuick && pathname !== '/')}
                    aria-expanded={open}
                    onClick={() => setOpen((value) => !value)}
                >
                    {open ? <X size={20} strokeWidth={1.9} aria-hidden="true" /> : <LayoutGrid size={20} strokeWidth={1.9} aria-hidden="true" />}
                    <span>{open ? 'Zatvori' : 'Meni'}</span>
                </button>
            </nav>
        </>
    );
}
