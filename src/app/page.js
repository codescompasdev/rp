'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import api from '@/lib/api';
import { getCurrentRole } from '@/lib/userRole';
import { getActiveCompanyId, getAuthUser } from '@/lib/authStorage';
import { fmtLongDate } from '@/lib/format';
import { visibleNavGroups } from '@/components/Layout/navConfig';

function greeting() {
    const h = new Date().getHours();
    if (h < 11) return 'Dobro jutro';
    if (h < 18) return 'Dobar dan';
    return 'Dobro veče';
}

/* Početna: svaka stranica je jedna velika pločica, grupisane po modulu. Jedan klik do posla. */
export default function Home() {
    const [role, setRole] = useState(null);
    const [user, setUser] = useState(null);
    const [locationName, setLocationName] = useState('');

    useEffect(() => {
        setRole(getCurrentRole());
        setUser(getAuthUser());
        const activeId = getActiveCompanyId();
        api.get('/locations').then((res) => {
            const loc = (res?.data?.data || []).find((l) => l.id === activeId);
            setLocationName(loc?.name || '');
        }).catch(() => {});
    }, []);

    if (!role) return <div className="ui-page"><div className="ui-skeleton" style={{ height: 320 }} /></div>;

    const groups = visibleNavGroups(role);
    const firstName = String(user?.name || '').split(' ')[0];

    return (
        <div className="ui-page home">
            <div className="ui-page-header">
                <div>
                    <div className="home-date">{fmtLongDate(new Date())}{locationName ? ` · ${locationName}` : ''}</div>
                    <h1 className="home-title">{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
                    <p className="home-sub">Izaberi šta radiš. Sve stranice su ovdje, a gornji meni ih ima i dok si na poslu.</p>
                </div>
                <div className="ui-page-actions">
                    <Link href="/gate" className="ui-btn primary"><Plus size={16} />Novo vaganje</Link>
                </div>
            </div>

            <div className="home-groups">
                {groups.map((group) => {
                    const GroupIcon = group.icon;
                    return (
                        <section key={group.id} className="home-group" aria-labelledby={`hg-${group.id}`}>
                            <h2 id={`hg-${group.id}`} className="home-h2">
                                <GroupIcon size={16} strokeWidth={1.9} style={{ color: group.fg }} aria-hidden="true" />{group.title}
                            </h2>
                            <div className="home-tiles">
                                {group.items.map((item) => {
                                    const Icon = item.icon;
                                    return (
                                        <Link key={item.path} href={item.path} className="home-tile">
                                            <span className="app-icon" style={{ width: 44, height: 44, borderRadius: 12, background: group.bg, color: group.fg }} aria-hidden="true"><Icon size={21} strokeWidth={1.8} /></span>
                                            <span className="home-tile-text"><b>{item.name}</b><small>{item.desc}</small></span>
                                        </Link>
                                    );
                                })}
                            </div>
                        </section>
                    );
                })}
            </div>

            <style>{`
                .home-date { font-size: 13px; font-weight: 500; color: var(--text-3); }
                .home-title { margin-top: 6px; font-size: 34px; line-height: 1.1; }
                .home-sub { margin-top: 8px; font-size: 14.5px; color: var(--text-3); }
                .home-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 400px), 1fr)); gap: 28px 24px; }
                .home-h2 { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; margin-bottom: 10px; color: var(--text-2); }
                .home-tiles { display: grid; gap: 8px; }
                .home-tile { display: flex; align-items: center; gap: 14px; min-height: 76px; padding: 14px 16px; border-radius: 14px; background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow-xs); color: var(--text); transition: transform .15s ease, box-shadow .15s ease, border-color .15s ease; }
                .home-tile:hover { transform: translateY(-1px); box-shadow: var(--shadow-md); border-color: #dcdcd7; color: var(--text); }
                .home-tile-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
                .home-tile-text b { font-size: 15.5px; font-weight: 600; }
                .home-tile-text small { font-size: 13px; color: var(--text-3); }
                @media (max-width: 640px) { .home-title { font-size: 26px; } .home-sub { display: none; } }
            `}</style>
        </div>
    );
}
