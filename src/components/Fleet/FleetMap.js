'use client';

import { useEffect, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';

const STYLE = process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty';
export const SPEED_COLORS = ['#1f55d6', '#137147', '#c2410c'];
const band = (kmh) => (kmh < 50 ? 0 : kmh <= 70 ? 1 : 2);

/** track.segments ([sekunde, lat, lon, km/h]) → obojene linije + isprekidane rupe bez signala. GeoJSON je [lon, lat]. */
function routeData(segments) {
    const features = [];
    const line = (coordinates, props) => features.push({ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates } });
    segments.forEach((seg, i) => {
        for (let k = 1; k < seg.length; k += 1) {
            const b = band(seg[k][3]);
            const coords = [[seg[k - 1][2], seg[k - 1][1]]];
            while (k < seg.length && band(seg[k][3]) === b) { coords.push([seg[k][2], seg[k][1]]); k += 1; }
            k -= 1;
            line(coords, { band: b });
        }
        const next = segments[i + 1];
        if (next) { const a = seg[seg.length - 1]; line([[a[2], a[1]], [next[0][2], next[0][1]]], { band: -1 }); }
    });
    return { type: 'FeatureCollection', features };
}

const LOCALE = { 'GeolocateControl.FindMyLocation': 'Gdje sam ja', 'GeolocateControl.LocationNotAvailable': 'Lokacija nije dozvoljena', 'AttributionControl.ToggleAttribution': 'Izvor mape' };

/** full = preko cijelog ekrana (vozač): jedan prst pomjera, plava tačka je telefon. pad = koliko mape pokrivaju dugmad.
    markers: { id, lat, lon, label, tone: ink|muted|stop|now, onClick }. Karta se kadrira kad se promijeni fitKey. */
export default function FleetMap({ markers = [], segments, height = 430, fitKey = '', label = 'Karta', full = false, pad, onPick, onLocate }) {
    const events = useRef({});
    events.current = { onPick, onLocate };
    const box = useRef(null);
    const state = useRef({ map: null, lib: null, pins: new Map(), fitted: null });
    const [ready, setReady] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let off = false;
        const s = state.current;
        import('maplibre-gl').then((lib) => {
            if (off) return;
            lib.setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');
            s.lib = lib;
            s.map = new lib.Map({ container: box.current, style: STYLE, center: [18.57, 43.82], zoom: 9, locale: LOCALE, cooperativeGestures: !full && window.matchMedia('(pointer: coarse)').matches, attributionControl: full ? { compact: true, customAttribution: '<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Prijavi grešku na mapi</a>' } : undefined });
            let locate;
            if (full) {
                locate = new lib.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, fitBoundsOptions: { maxZoom: 14 } });
                locate.on('geolocate', (p) => events.current.onLocate?.({ lat: p.coords.latitude, lon: p.coords.longitude }));
                s.map.addControl(locate, 'bottom-right');
                s.map.on('click', (e) => events.current.onPick?.({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
            } else s.map.addControl(new lib.NavigationControl({ showCompass: false }), 'top-right');
            s.map.on('style.load', () => { if (!off) { setReady(true); locate?.trigger(); } });
            s.map.on('error', () => { if (!off && !s.map.isStyleLoaded()) setFailed(true); });
        }).catch(() => { if (!off) setFailed(true); });
        return () => { off = true; s.map?.remove(); s.map = null; s.pins.clear(); s.fitted = null; };
    }, [full]);

    useEffect(() => {
        const { map } = state.current;
        if (!ready || !map || !segments) return;
        const data = routeData(segments);
        if (map.getSource('ruta')) { map.getSource('ruta').setData(data); return; }
        map.addSource('ruta', { type: 'geojson', data });
        const layout = { 'line-cap': 'round', 'line-join': 'round' };
        map.addLayer({ id: 'ruta', type: 'line', source: 'ruta', filter: ['>=', ['get', 'band'], 0], layout, paint: { 'line-width': 5, 'line-color': ['match', ['get', 'band'], 0, SPEED_COLORS[0], 1, SPEED_COLORS[1], SPEED_COLORS[2]] } });
        map.addLayer({ id: 'rupe', type: 'line', source: 'ruta', filter: ['==', ['get', 'band'], -1], layout, paint: { 'line-width': 3, 'line-color': '#565b63', 'line-dasharray': [1, 2.5] } });
    }, [ready, segments]);

    useEffect(() => {
        const { map, lib, pins } = state.current;
        if (!ready || !map) return;
        const seen = new Set();
        for (const m of markers) {
            seen.add(m.id);
            let pin = pins.get(m.id);
            if (!pin) {
                const el = document.createElement(m.onClick ? 'button' : 'div');
                if (m.onClick) el.type = 'button';
                pin = new lib.Marker({ element: el, anchor: m.tone === 'stop' ? 'center' : 'bottom' }).setLngLat([m.lon, m.lat]).addTo(map);
                pins.set(m.id, pin);
            }
            const el = pin.getElement();
            el.classList.add('fl-pin');
            el.dataset.tone = m.tone || 'ink';
            el.textContent = m.label; // textContent, ne HTML: naziv vozila upisuje korisnik
            el.onclick = m.onClick || null;
            pin.setLngLat([m.lon, m.lat]);
        }
        for (const [id, pin] of pins) if (!seen.has(id)) { pin.remove(); pins.delete(id); }

        const points = segments?.length ? segments.flat().map((p) => [p[2], p[1]]) : markers.map((m) => [m.lon, m.lat]);
        if (points.length && state.current.fitted !== fitKey) {
            state.current.fitted = fitKey;
            const b = points.reduce((acc, p) => acc.extend(p), new lib.LngLatBounds(points[0], points[0]));
            map.fitBounds(b, { padding: { top: 70 + (pad?.top || 0), bottom: (pad ? 80 : 40) + (pad?.bottom || 0), left: 50, right: 50 }, maxZoom: 14, duration: 0 });
        }
    }, [ready, markers, segments, fitKey, pad]);

    return (
        <div className="fl-map" style={{ height }} role="region" aria-label={label}>
            <div ref={box} />
            {failed && <div className="fl-map-msg">Karta se ne može učitati. Provjeri internet.</div>}
        </div>
    );
}
