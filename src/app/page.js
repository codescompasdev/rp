'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import api from '@/lib/api';
import { getCurrentRole } from '@/lib/userRole';
import { getActiveCompanyId, getAuthUser } from '@/lib/authStorage';
import { fmtLongDate } from '@/lib/format';
import { visibleNavGroups } from '@/components/Layout/navConfig';
import { useNavModules } from '@/components/Layout/useNavModules';
import PageTile from '@/components/Layout/PageTile';

function greeting() {
    const h = new Date().getHours();
    if (h < 11) return 'Dobro jutro';
    if (h < 18) return 'Dobar dan';
    return 'Dobro veče';
}

/* Početna: svaka stranica je jedna kvadratna pločica (oznaka modula gore). Jedan klik do posla. */
export default function Home() {
    const [role, setRole] = useState(null);
    const [user, setUser] = useState(null);
    const [locationName, setLocationName] = useState('');
    const modules = useNavModules();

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

    const groups = visibleNavGroups(role, modules);
    const firstName = String(user?.name || '').split(' ')[0];

    return (
        <div className="ui-page home">
            <div className="ui-page-header">
                <div>
                    <div className="home-date">{fmtLongDate(new Date())}{locationName ? ` · ${locationName}` : ''}</div>
                    <h1 className="home-title">{greeting()}{firstName ? `, ${firstName}` : ''}</h1>
                    <p className="home-sub">Izaberi šta radiš. Iste stranice su i u meniju lijevo.</p>
                </div>
                <div className="ui-page-actions">
                    {role === 'fleet'
                        ? <Link href="/fleet/nabavka/nova" className="ui-btn primary"><Plus size={16} />Nabavka dijela</Link>
                        : <Link href="/gate" className="ui-btn primary"><Plus size={16} />Novo vaganje</Link>}
                </div>
            </div>

            <div className="pt-grid">
                {groups.flatMap((group, i) => group.items.map((item) => (
                    <PageTile key={item.path} item={item} group={group} tag={`${String(i + 1).padStart(2, '0')} · ${group.title}`} />
                )))}
            </div>

            <style>{`
                .home-date { font: 600 11px var(--font-display); letter-spacing: .12em; text-transform: uppercase; color: var(--text-3); }
                .home-title { margin-top: 8px; font-size: 34px; line-height: 1.1; }
                .home-sub { margin-top: 8px; font-size: 14.5px; color: var(--text-3); }
                @media (max-width: 640px) {
                    .home-title { font-size: 26px; }
                    .home-sub { display: none; }
                    .home .pt-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
                    .home .pt { padding: 14px; gap: 10px; }
                    .home .pt-icon { width: 40px; height: 40px; border-radius: 11px; }
                    .home .pt-text b { font-size: 15px; }
                    .home .pt-text small { font-size: 12px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
                }
            `}</style>
        </div>
    );
}
