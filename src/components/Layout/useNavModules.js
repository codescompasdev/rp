'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';
import { DEFAULT_MODULES } from './navConfig';

const CACHE_KEY = 'nav-modules';
const EVENT = 'nav-modules-changed';
let request = null; // jedan zahtjev po učitavanju, dijele ga meni, početna i pretraga

function readCache() {
    try {
        const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
        return Array.isArray(cached) && cached.length ? cached : null;
    } catch {
        return null;
    }
}

/** Sačuvani moduli (od vlasnika) ili zadani; sve komponente se osvježe kad se promijene. */
export function setNavModulesCache(modules) {
    try {
        if (Array.isArray(modules) && modules.length) localStorage.setItem(CACHE_KEY, JSON.stringify(modules));
        else localStorage.removeItem(CACHE_KEY);
    } catch {}
    window.dispatchEvent(new Event(EVENT));
}

export function useNavModules() {
    const [modules, setModules] = useState(DEFAULT_MODULES);

    useEffect(() => {
        const refresh = () => setModules(readCache() || DEFAULT_MODULES);
        refresh();
        if (!request) {
            request = api.get('/settings/nav-modules')
                .then((res) => setNavModulesCache(res?.data?.data || null))
                .catch(() => {}); // bez veze sa serverom ostaje keš ili zadani moduli
        }
        window.addEventListener(EVENT, refresh);
        return () => window.removeEventListener(EVENT, refresh);
    }, []);

    return modules;
}
