'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, PanelLeftClose, PanelLeftOpen, Settings2 } from 'lucide-react';
import { findActivePath, visibleNavGroups } from './navConfig';
import { useNavModules } from './useNavModules';

const index = (i) => String(i + 1).padStart(2, '0');

/** Bočni meni: svi moduli i njihove stranice stalno vidljivi; može se suziti na ikonice. */
export default function Sidebar({ role, collapsed, onToggle }) {
    const pathname = usePathname();
    const groups = visibleNavGroups(role, useNavModules());
    const activePath = findActivePath(pathname);

    const link = (href, Icon, label, current) => (
        <Link key={href} href={href} className="sb-link" aria-current={current ? 'page' : undefined} title={collapsed ? label : undefined}>
            <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
            <span>{label}</span>
        </Link>
    );

    return (
        <aside className="sb" data-collapsed={collapsed} aria-label="Glavni meni">
            <Link href="/" className="sb-brand" aria-label="Milkus — početna">
                <img src="/logo.svg" alt="" className="sb-mark" width={32} height={32} />
                <span className="sb-brand-text"><b>Milkus</b><small>by Compas Codes</small></span>
            </Link>

            <nav className="sb-nav">
                {link('/', Home, 'Početna', pathname === '/')}
                {groups.map((group, i) => (
                    <div key={group.id} className="sb-group" role="group" aria-label={group.title}>
                        <div className="sb-label" aria-hidden="true">
                            <span className="sb-index">{index(i)}</span>
                            <span className="sb-label-text">{group.title}</span>
                        </div>
                        {group.items.map((item) => link(item.path, item.icon, item.name, activePath === item.path))}
                    </div>
                ))}
            </nav>

            <div className="sb-foot">
                {role === 'owner' && link('/system/modules', Settings2, 'Uredi module', activePath === '/system/modules')}
                <button type="button" className="sb-link sb-collapse" onClick={onToggle} aria-label={collapsed ? 'Proširi meni' : 'Suzi meni'} title={collapsed ? 'Proširi meni' : 'Suzi meni'}>
                    {collapsed ? <PanelLeftOpen size={17} aria-hidden="true" /> : <PanelLeftClose size={17} aria-hidden="true" />}
                </button>
            </div>
        </aside>
    );
}
