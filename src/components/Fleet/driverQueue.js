'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import api from '@/lib/api';
import { errText } from './kit';

// Gorivo i kvar se prvo upišu u telefon, pa se šalju. client_uuid čuva da se isti unos ne upiše dvaput.
function open() {
    return new Promise((ok, no) => {
        const r = indexedDB.open('milkus-vozac', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('unosi', { keyPath: 'id' });
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
    });
}
async function store(mode, fn) {
    const db = await open();
    try {
        return await new Promise((ok, no) => {
            const tx = db.transaction('unosi', mode);
            const req = fn(tx.objectStore('unosi'));
            tx.oncomplete = () => ok(req.result);
            tx.onerror = () => no(tx.error);
            tx.onabort = () => no(tx.error);
        });
    } finally { db.close(); }
}

/** Slika sa telefona je velika (i HEIC na iPhoneu): smanji je prije čuvanja i slanja. */
export async function shrink(file) {
    try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        bmp.close();
        return (await new Promise((ok) => { c.toBlob(ok, 'image/jpeg', 0.82); })) || file;
    } catch { return file; }
}

/** driverId: na istom telefonu se može prijaviti drugi vozač, tuđi unosi se ne šalju pod njegovim imenom. */
export function useQueue(driverId, onSent) {
    const [items, setItems] = useState([]);
    const busy = useRef(false);
    const sent = useRef(onSent);
    sent.current = onSent;

    const flush = useCallback(async () => {
        if (!driverId || busy.current) return;
        busy.current = true;
        let any = false;
        try {
            const own = (await store('readonly', (s) => s.getAll())).filter((x) => x.driverId === driverId).sort((a, b) => a.at - b.at);
            for (const x of own) {
                if (x.error) continue;
                try {
                    if (x.photo && !x.key) {
                        const form = new FormData();
                        form.append('file', x.photo, 'slika.jpg');
                        x.key = (await api.post('/flota/uploads', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data.data.key;
                        await store('readwrite', (s) => s.put(x));
                    }
                    await api.post(`/flota/${x.kind}`, { ...x.body, ...(x.key ? { [x.kind === 'fuel' ? 'receipt_key' : 'photo_key']: x.key } : {}) });
                    await store('readwrite', (s) => s.delete(x.id));
                    any = true;
                } catch (e) {
                    const code = e?.response?.status;
                    // bez mreže, istekla prijava ili pad servera: čeka; ostalo je greška u unosu koju vozač mora vidjeti
                    if (!code || code >= 500 || [401, 408, 429].includes(code)) break;
                    await store('readwrite', (s) => s.put({ ...x, error: errText(e) }));
                }
            }
            setItems((await store('readonly', (s) => s.getAll())).filter((x) => x.driverId === driverId));
        } catch { /* privatni način rada bez IndexedDB: add() javlja grešku */ } finally { busy.current = false; }
        if (any) sent.current?.();
    }, [driverId]);

    useEffect(() => {
        flush();
        const t = setInterval(flush, 20000);
        window.addEventListener('online', flush);
        return () => { clearInterval(t); window.removeEventListener('online', flush); };
    }, [flush]);

    const add = async (kind, body, photo) => {
        await store('readwrite', (s) => s.put({ id: body.client_uuid, kind, body, photo: photo || null, driverId, at: Date.now() }));
        await flush();
    };
    const remove = async (id) => { await store('readwrite', (s) => s.delete(id)); await flush(); };
    return { items, add, remove };
}
