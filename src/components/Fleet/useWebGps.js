'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import api from '@/lib/api';
import { errText } from './kit';

/** Rezerva kad Traccar Client nije instaliran: šalje lokaciju samo dok je ova stranica otvorena na ekranu. */
export function useWebGps() {
    const [on, setOn] = useState(false);
    const [error, setError] = useState('');
    const s = useRef({ buffer: [] }).current; // token i tačke žive samo u memoriji

    const stop = useCallback(() => {
        if (s.watch !== undefined) navigator.geolocation.clearWatch(s.watch);
        clearInterval(s.timer);
        s.lock?.release().catch(() => {});
        s.watch = undefined; s.lock = null; s.token = null; s.buffer = [];
        setOn(false);
    }, [s]);

    const send = useCallback(async () => {
        if (s.sending) return;
        s.sending = true;
        try {
            while (s.buffer.length && s.token) {
                const res = await fetch(`${api.defaults.baseURL}/flota/ingest/traccar`, { method: 'POST', body: new URLSearchParams({ id: s.token, ...s.buffer[0] }) });
                if (res.status === 401) { stop(); setError('Praćenje je isključeno. Uključi ga ponovo.'); return; }
                if (!res.ok) break; // 429 i 503: ista tačka ponovo za par sekundi
                s.buffer.shift();
            }
        } catch { /* bez mreže: tačke čekaju u memoriji */ } finally { s.sending = false; }
    }, [s, stop]);

    const wake = useCallback(async () => {
        try { s.lock = await navigator.wakeLock?.request('screen'); } catch { s.lock = null; }
    }, [s]);

    const start = useCallback(async () => {
        setError('');
        if (!navigator.geolocation) return setError('Ovaj telefon ne daje lokaciju u pregledniku.');
        try { s.token = (await api.post('/flota/devices', { kind: 'web', label: 'Preglednik' })).data.data.token; } catch (e) { return setError(errText(e)); }
        s.watch = navigator.geolocation.watchPosition((p) => {
            if (s.buffer.length && p.timestamp - Number(s.buffer.at(-1).timestamp) < 4000) return;
            const point = { timestamp: Math.round(p.timestamp), lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy };
            if (p.coords.speed !== null) point.speed = p.coords.speed / 0.514444; // server očekuje čvorove
            s.buffer.push(point);
            if (s.buffer.length > 5000) s.buffer.shift();
            send();
        }, (e) => { stop(); setError(e.code === 1 ? 'Dozvoli lokaciju za ovu stranicu u postavkama telefona.' : 'Telefon trenutno ne zna gdje je. Pokušaj napolju.'); }, { enableHighAccuracy: true, maximumAge: 0 });
        s.timer = setInterval(send, 10000);
        wake();
        setOn(true);
        return undefined;
    }, [s, send, stop, wake]);

    useEffect(() => {
        const back = () => { if (!document.hidden && s.watch !== undefined) wake(); };
        document.addEventListener('visibilitychange', back);
        return () => { document.removeEventListener('visibilitychange', back); stop(); };
    }, [s, stop, wake]);

    return { on, error, start, stop };
}
