'use client';

import api from '@/lib/api';
import { localYmd } from '@/lib/format';
import { CATEGORY, DOC_KINDS, FormModal, ORDER_KIND, PARTNER_KIND, PART_GROUP, formOf, useFleet } from './kit';

const pairs = (o) => Object.entries(o);
const save = (method, url) => (values) => api[method](`/flota${url}`, values);
const vehicleOptions = (rows) => (rows || []).map((v) => [v.id, `${v.name} ${v.plate}`]);

export function VehicleDialog({ vehicle, onClose, onDone }) {
    const names = ['name', 'plate', 'category', 'year', 'fuel_kind', 'tank_l', 'norm_l_100km', 'vin', 'gross_weight_kg', 'status', 'notes'];
    return (
        <FormModal
            title={vehicle ? 'Uredi vozilo' : 'Dodaj vozilo'}
            initial={vehicle ? formOf(vehicle, names) : { category: 'kamion', fuel_kind: 'dizel' }}
            fields={[
                { name: 'name', label: 'Naziv', required: true, hint: 'Npr. MAN TGX 18.440' },
                { name: 'plate', label: 'Tablice', required: true },
                { name: 'category', label: 'Vrsta', type: 'select', required: true, options: pairs(CATEGORY) },
                { name: 'year', label: 'Godina', type: 'number' },
                ...(vehicle ? [] : [{ name: 'odometer_km', label: 'Kilometraža sada', type: 'number', required: true, hint: 'Od ovog broja sistem dalje računa' }]),
                { name: 'fuel_kind', label: 'Pogon', type: 'select', required: true, options: [['dizel', 'Dizel'], ['benzin', 'Benzin'], ['plin', 'Plin'], ['struja', 'Struja']] },
                { name: 'tank_l', label: 'Rezervoar (l)', type: 'number', hint: 'Da javi ako je sipano više nego što stane' },
                { name: 'norm_l_100km', label: 'Norma (l na 100 km)', type: 'number' },
                { name: 'gross_weight_kg', label: 'Najveća masa (kg)', type: 'number' },
                { name: 'vin', label: 'Broj šasije', max: 17, hint: '17 znakova iz saobraćajne' },
                ...(vehicle ? [{ name: 'status', label: 'Stanje', type: 'select', required: true, options: [['aktivno', 'Za vožnju'], ['na_servisu', 'Na servisu'], ['van_upotrebe', 'Van upotrebe']] }] : []),
                { name: 'notes', label: 'Napomena', type: 'textarea', wide: true },
            ]}
            onSave={async (v) => onDone(await (vehicle ? save('patch', `/vehicles/${vehicle.id}`)(v) : save('post', '/vehicles')(v)))}
            onClose={onClose}
        />
    );
}

export function OdometerDialog({ vehicle, onClose, onDone }) {
    return (
        <FormModal title="Ispravi kilometražu" subtitle={`${vehicle.name} ${vehicle.plate}, sada piše ${vehicle.odometer ?? 'ništa'}`} fields={[{ name: 'km', label: 'Tačna kilometraža', type: 'number', required: true, hint: 'Ostaje zapisano ko je ispravio.' }]}
            onSave={async (v) => onDone(await save('post', `/vehicles/${vehicle.id}/odometer`)(v))} onClose={onClose} />
    );
}

export function DefectDialog({ vehicleId, onClose, onDone }) {
    const { data } = useFleet('/vehicles');
    return (
        <FormModal title="Prijavi kvar" subtitle="Odmah se otvara i nalog za popravku." submit="Prijavi" initial={{ vehicle_id: vehicleId ? String(vehicleId) : '', severity: 'srednje' }}
            fields={[
                { name: 'vehicle_id', label: 'Vozilo', type: 'select', required: true, options: vehicleOptions(data) },
                { name: 'severity', label: 'Može li se voziti?', type: 'select', required: true, options: [['nisko', 'Može'], ['srednje', 'Može, ali uskoro popraviti'], ['ne_voziti', 'Ne može']] },
                { name: 'description', label: 'Šta ne valja', type: 'textarea', required: true, wide: true },
            ]}
            onSave={async (v) => onDone(await save('post', '/defects')(v))} onClose={onClose} />
    );
}

export function PlanDialog({ vehicle, plan, onClose, onDone }) {
    return (
        <FormModal title={plan ? 'Uredi plan servisa' : 'Novi plan servisa'} subtitle={`${vehicle.name} ${vehicle.plate}. Dovoljni su kilometri ili mjeseci, a mogu i oba.`}
            initial={plan ? formOf(plan, ['name', 'interval_km', 'interval_months', 'warn_km', 'warn_days', 'baseline_km', 'baseline_on']) : { warn_km: '1500', warn_days: '30' }}
            fields={[
                { name: 'name', label: 'Naziv', required: true, wide: true, hint: 'Npr. Mali servis, Kočnice, Tahograf' },
                { name: 'interval_km', label: 'Svakih (km)', type: 'number' },
                { name: 'interval_months', label: 'Svakih (mjeseci)', type: 'number' },
                { name: 'baseline_km', label: 'Zadnji put na (km)', type: 'number', required: Boolean(plan), hint: plan ? undefined : 'Prazno znači od danas' },
                { name: 'baseline_on', label: 'Zadnji put dana', type: 'date', required: Boolean(plan) },
                { name: 'warn_km', label: 'Javi prije (km)', type: 'number', required: true },
                { name: 'warn_days', label: 'Javi prije (dana)', type: 'number', required: true },
            ]}
            onSave={async (v) => {
                if (!v.interval_km && !v.interval_months) throw new Error('Upiši svakih koliko kilometara ili mjeseci.');
                onDone(await (plan ? save('patch', `/plans/${plan.id || plan.plan_id}`)(v) : save('post', '/plans')({ ...v, vehicle_id: vehicle.id })));
            }}
            onClose={onClose} />
    );
}

/** doc = postojeći dokument (Produži): isti dokument, novi rok; stari se sam zamijeni. */
export function DocumentDialog({ doc, vehicleId, driverId, onClose, onDone }) {
    const fixed = doc || vehicleId || driverId;
    const { data: vehicles } = useFleet(fixed ? null : '/vehicles');
    const { data: drivers } = useFleet(fixed ? null : '/drivers');
    const isDriver = (v) => (doc ? Boolean(doc.driver_id) : driverId ? true : String(v.owner || '').startsWith('d'));
    return (
        <FormModal title={doc ? `Produži: ${doc.kind}` : 'Dodaj dokument'} subtitle={doc ? `${doc.full_name || `${doc.vname || ''} ${doc.plate || ''}`}` : undefined}
            initial={doc ? { kind: doc.kind, warn_days: String(doc.warn_days), number: doc.number || '' } : { warn_days: '30' }}
            fields={[
                ...(fixed ? [] : [{ name: 'owner', label: 'Za', type: 'select', required: true, wide: true, options: [...(vehicles || []).map((v) => [`v${v.id}`, `${v.name} ${v.plate}`]), ...(drivers || []).map((d) => [`d${d.id}`, `${d.full_name} (vozač)`])] }]),
                ...(doc ? [] : [{ name: 'kind', label: 'Dokument', type: 'select', required: true, options: (v) => DOC_KINDS[isDriver(v) ? 'driver' : 'vehicle'].map((k) => [k, k]) }]),
                { name: 'valid_until', label: 'Važi do', type: 'date', required: true },
                { name: 'number', label: 'Broj' },
                { name: 'cost', label: 'Koliko je koštalo (KM)', type: 'number', hint: 'Ulazi u troškove vozila' },
                { name: 'warn_days', label: 'Javi prije (dana)', type: 'number', required: true },
            ]}
            onSave={async ({ owner, ...v }) => onDone(await save('post', '/documents')({
                ...v, kind: v.kind || doc.kind,
                vehicle_id: doc ? doc.vehicle_id : vehicleId || (owner?.[0] === 'v' ? owner.slice(1) : null),
                driver_id: doc ? doc.driver_id : driverId || (owner?.[0] === 'd' ? owner.slice(1) : null),
            }))}
            onClose={onClose} />
    );
}

export function DriverDialog({ driver, onClose, onDone }) {
    return (
        <FormModal title={driver ? 'Uredi vozača' : 'Dodaj vozača'} subtitle={driver ? undefined : 'Vozač se prijavljuje samo PIN-om i vidi samo svoju smjenu.'}
            initial={driver ? { ...formOf(driver, ['full_name', 'phone', 'licence_no']), licence_categories: (driver.licence_categories || []).join(', ') } : {}}
            fields={[
                { name: 'full_name', label: 'Ime i prezime', required: true },
                { name: 'pin', label: driver ? 'Novi PIN' : 'PIN za prijavu', required: !driver, max: 6, inputMode: 'numeric', hint: driver ? 'Prazno znači da ostaje isti' : '4 do 6 cifara' },
                { name: 'phone', label: 'Telefon', inputMode: 'tel' },
                { name: 'licence_no', label: 'Broj vozačke' },
                { name: 'licence_categories', label: 'Kategorije', hint: 'Npr. C, CE' },
            ]}
            onSave={async (v) => {
                const body = { ...v, licence_categories: String(v.licence_categories || '').toUpperCase().split(/[\s,]+/).filter(Boolean) };
                if (!body.pin) delete body.pin;
                onDone(await (driver ? save('patch', `/drivers/${driver.id}`)(body) : save('post', '/drivers')(body)));
            }}
            onClose={onClose} />
    );
}

export function FuelDialog({ entry, vehicleId, onClose, onDone }) {
    const { data: vehicles } = useFleet('/vehicles');
    const { data: drivers } = useFleet('/drivers');
    const local = (d) => { const x = new Date(d); return `${localYmd(x)}T${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };
    return (
        <FormModal title={entry ? 'Ispravi sipanje' : 'Upiši sipanje'}
            initial={entry ? { ...formOf(entry, ['vehicle_id', 'driver_id', 'kind', 'liters', 'total', 'odometer_km', 'payment', 'station', 'receipt_no', 'full_tank']), fueled_at: local(entry.fueled_at) } : { vehicle_id: vehicleId ? String(vehicleId) : '', kind: 'gorivo', full_tank: true, fueled_at: local(new Date()) }}
            fields={[
                { name: 'vehicle_id', label: 'Vozilo', type: 'select', required: true, options: vehicleOptions(vehicles) },
                { name: 'driver_id', label: 'Ko je sipao', type: 'select', required: true, options: (drivers || []).map((d) => [d.id, d.full_name]) },
                { name: 'fueled_at', label: 'Kada', type: 'datetime-local', required: true },
                { name: 'kind', label: 'Šta', type: 'select', required: true, options: [['gorivo', 'Gorivo'], ['adblue', 'AdBlue']] },
                { name: 'liters', label: 'Litara', type: 'number', required: true },
                { name: 'total', label: 'Iznos (KM)', type: 'number' },
                { name: 'odometer_km', label: 'Kilometraža', type: 'number', required: true },
                { name: 'payment', label: 'Plaćeno', type: 'select', options: [['kartica_firme', 'Karticom firme'], ['gotovina', 'Gotovinom'], ['interna_pumpa', 'Naša pumpa'], ['ostalo', 'Ostalo']] },
                { name: 'station', label: 'Pumpa' },
                { name: 'receipt_no', label: 'Broj računa' },
                { name: 'full_tank', label: 'Rezervoar je napunjen do vrha (tako se računa potrošnja)', type: 'check' },
            ]}
            onSave={async (v) => {
                const body = { ...v, fueled_at: new Date(v.fueled_at).toISOString() };
                onDone(await (entry ? save('patch', `/fuel/${entry.id}`)(body) : save('post', '/fuel')(body)));
            }}
            onClose={onClose} />
    );
}

export function OrderDialog({ planned, plan, vehicleId, onClose, onDone }) {
    const { data: vehicles } = useFleet('/vehicles');
    const { data: partners } = useFleet('/partners');
    return (
        <FormModal title={planned || plan ? 'Zakaži servis' : 'Novi nalog'} subtitle={plan ? 'Kad se nalog završi, sljedeći servis se računa od tada.' : undefined} submit="Otvori nalog"
            initial={{ vehicle_id: String(plan?.vehicle_id || vehicleId || ''), title: plan?.name || '', kind: planned || plan ? 'redovni' : 'kvar' }}
            fields={[
                { name: 'vehicle_id', label: 'Vozilo', type: 'select', required: true, options: vehicleOptions(vehicles) },
                { name: 'title', label: 'Šta se radi', required: true },
                { name: 'kind', label: 'Vrsta', type: 'select', required: true, options: pairs(ORDER_KIND) },
                { name: 'partner_id', label: 'Ko radi', type: 'select', empty: 'Naš majstor', options: (partners || []).filter((p) => p.kind !== 'ulja').map((p) => [p.id, p.name]) },
                { name: 'planned_on', label: 'Planirano za', type: 'date' },
                { name: 'note', label: 'Napomena', type: 'textarea', wide: true },
            ]}
            onSave={async (v) => onDone(await save('post', '/orders')({ ...v, plan_ids: plan ? [plan.plan_id] : [] }))} onClose={onClose} />
    );
}

export function PartDialog({ part, onClose, onDone }) {
    return (
        <FormModal title={part ? 'Uredi dio' : 'Novi dio'} initial={part ? formOf(part, ['name', 'spec', 'catalog_no', 'category', 'unit', 'min_qty', 'fits', 'last_price']) : { category: 'ostalo', unit: 'kom' }}
            fields={[
                { name: 'name', label: 'Naziv', required: true, hint: 'Npr. Filter ulja' },
                { name: 'spec', label: 'Opis', hint: 'Npr. MANN W 962' },
                { name: 'catalog_no', label: 'Kataloški broj' },
                { name: 'fits', label: 'Za koja vozila', hint: 'Npr. MAN, DAF' },
                { name: 'category', label: 'Grupa', type: 'select', required: true, options: pairs(PART_GROUP) },
                { name: 'unit', label: 'Jedinica', type: 'select', required: true, options: [['kom', 'komad'], ['l', 'litar'], ['set', 'set'], ['m', 'metar'], ['kg', 'kilogram']] },
                ...(part ? [] : [{ name: 'stock', label: 'Koliko sada ima', type: 'number' }]),
                { name: 'min_qty', label: 'Najmanje da bude', type: 'number', hint: 'Ispod ovoga stiže obavještenje' },
                { name: 'last_price', label: 'Cijena (KM po jedinici)', type: 'number' },
            ]}
            onSave={async (v) => {
                const body = { ...v, min_qty: v.min_qty ?? 0 };
                onDone(await (part ? save('patch', `/parts/${part.id}`)(body) : save('post', '/parts')(body)));
            }}
            onClose={onClose} />
    );
}

export function PartnerDialog({ partner, kind = 'dijelovi', onClose, onDone }) {
    return (
        <FormModal title={partner ? 'Uredi dobavljača' : 'Dodaj dobavljača ili radionicu'} initial={partner ? formOf(partner, ['name', 'kind', 'contact', 'phone', 'city', 'payment_days', 'note']) : { kind }}
            fields={[
                { name: 'name', label: 'Naziv', required: true },
                { name: 'kind', label: 'Šta radi', type: 'select', required: true, options: pairs(PARTNER_KIND) },
                { name: 'contact', label: 'Kontakt osoba' },
                { name: 'phone', label: 'Telefon', inputMode: 'tel' },
                { name: 'city', label: 'Mjesto' },
                { name: 'payment_days', label: 'Plaćanje za (dana)', type: 'number' },
                { name: 'note', label: 'Napomena', type: 'textarea', wide: true },
            ]}
            onSave={async (v) => onDone(await (partner ? save('patch', `/partners/${partner.id}`)(v) : save('post', '/partners')(v)))} onClose={onClose} />
    );
}
