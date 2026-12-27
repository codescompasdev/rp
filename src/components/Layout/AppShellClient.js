'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Header from './Header';
import Sidebar from './Sidebar';
import MobileNav from './MobileNav';
import ResponsiveTables from './ResponsiveTables';
import { isAuthenticated } from '@/lib/authStorage';
import { getCurrentRole } from '@/lib/userRole';

const PUBLIC_ROUTES = ['/auth/login', '/auth/register'];
const COLLAPSE_KEY = 'sidebar-collapsed';

export default function AppShellClient({ children }) {
    const pathname = usePathname();
    const router = useRouter();
    const isPublic = PUBLIC_ROUTES.includes(pathname || '');
    const [role, setRole] = useState('worker');
    const [collapsed, setCollapsed] = useState(false);

    useEffect(() => {
        const authed = isAuthenticated();
        if (!authed && !isPublic) {
            router.replace('/auth/login');
        }
        if (authed && isPublic) {
            router.replace('/');
        }
    }, [isPublic, router]);

    useEffect(() => {
        setRole(getCurrentRole());
        try { setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1'); } catch {}
    }, [pathname]);

    const toggle = () => setCollapsed((value) => {
        try { localStorage.setItem(COLLAPSE_KEY, value ? '0' : '1'); } catch {}
        return !value;
    });

    if (isPublic) {
        return <>{children}</>;
    }

    // vozač: jedan ekran bez menija (middleware ga i ne pušta dalje)
    if (role === 'driver' || pathname === '/fleet/vozac') {
        return <main className="app-main drv-shell" id="main-content">{children}</main>;
    }

    // bočni meni na računaru; na telefonu i tabletu donja traka (MobileNav)
    return (
        <div className="app-shell">
            <Sidebar role={role} collapsed={collapsed} onToggle={toggle} />
            <div className="app-col">
                <Header />
                <main className="app-main" id="main-content">
                    {children}
                </main>
                <MobileNav role={role} />
            </div>
            <ResponsiveTables />
        </div>
    );
}
