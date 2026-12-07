'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Header from './Header';
import { isAuthenticated } from '@/lib/authStorage';

const PUBLIC_ROUTES = ['/auth/login', '/auth/register'];

export default function AppShellClient({ children }) {
    const pathname = usePathname();
    const router = useRouter();
    const isPublic = PUBLIC_ROUTES.includes(pathname || '');

    useEffect(() => {
        const authed = isAuthenticated();
        if (!authed && !isPublic) {
            router.replace('/auth/login');
        }
        if (authed && isPublic) {
            router.replace('/');
        }
    }, [isPublic, router]);

    if (isPublic) {
        return <>{children}</>;
    }

    // bez bočnog menija: moduli su na početnoj, a kartice modula u gornjoj traci
    return (
        <div className="app-shell">
            <Header />
            <main className="app-main" id="main-content">
                {children}
            </main>
        </div>
    );
}
