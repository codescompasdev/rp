'use client';

import { useEffect, useState } from 'react';
import { BellRing, Save } from 'lucide-react';
import api from '@/lib/api';
import { fmtDate, fmtTime } from '@/lib/format';
import { ensurePushSubscription, getNotifications } from '@/lib/notifications';
import Alert from '@/components/UI/Alert';
import Button from '@/components/UI/Button';
import EmptyState from '@/components/UI/EmptyState';
import Field from '@/components/UI/Field';
import PageHeader from '@/components/UI/PageHeader';

const NUMBER_RULES = [
    { key: 'payoutKm', label: 'Isplata otkupa veća od', unit: 'KM', hint: 'jedna isplata (list) prodavcu' },
    { key: 'priceDeviationPct', label: 'Cijena odstupa od cjenovnika više od', unit: '%', hint: 'otkup i zatvoreno vaganje' },
    { key: 'tareDeviationKg', label: 'Tara kamiona odstupa od uobičajene više od', unit: 'kg', hint: 'poredi sa zadnjim vaganjima istih tablica' },
];
const SWITCH_RULES = [
    { key: 'storno', label: 'Svako storno', hint: 'vaganje, otkup ili maloprodaja' },
    { key: 'noStock', label: 'Izlaz bez dovoljno stanja', hint: 'neko je pokušao izdati ili stornirati više nego što ima' },
];

/** Vlasnik bira kada dobija upozorenje (zvono + push na telefon); 0 isključuje pravilo. */
export default function AlertsPage() {
    const [rules, setRules] = useState(null);
    const [saved, setSaved] = useState(null);
    const [recent, setRecent] = useState([]);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState({ tone: 'success', text: '' });
    const [push, setPush] = useState(null);

    useEffect(() => {
        api.get('/settings/alert-rules')
            .then((res) => { setRules(res.data.data); setSaved(res.data.data); })
            .catch(() => setMessage({ tone: 'danger', text: 'Pravila nisu učitana.' }));
        getNotifications(100)
            .then((rows) => setRecent(rows.filter((n) => String(n.type || '').startsWith('alert_')).slice(0, 30)))
            .catch(() => setRecent([]));
        ensurePushSubscription({ askPermission: false }).then(setPush).catch(() => setPush({ subscribed: false }));
    }, []);

    const dirty = rules && saved && JSON.stringify(rules) !== JSON.stringify(saved);

    const save = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const res = await api.put('/settings/alert-rules', rules);
            setRules(res.data.data);
            setSaved(res.data.data);
            setMessage({ tone: 'success', text: 'Pravila su sačuvana.' });
        } catch (err) {
            setMessage({ tone: 'danger', text: err?.response?.data?.error || 'Čuvanje nije uspjelo.' });
        } finally {
            setSaving(false);
        }
    };

    const enablePush = async () => {
        const result = await ensurePushSubscription({ askPermission: true }).catch(() => ({ subscribed: false }));
        setPush(result);
        if (!result?.subscribed) setMessage({ tone: 'danger', text: 'Push nije uključen. Dozvoli obavještenja u browseru (ili instaliraj aplikaciju na telefon) pa probaj ponovo.' });
    };

    return (
        <div className="ui-page">
            <PageHeader title="Upozorenja" subtitle="Kada vlasnik dobija obavještenje u zvonu i na telefonu. Upiši 0 da isključiš pravilo." />

            {message.text && <Alert tone={message.tone} onClose={() => setMessage({ tone: 'success', text: '' })}>{message.text}</Alert>}
            {push && !push.subscribed && (
                <Alert tone="warning">
                    Na ovom uređaju push nije uključen, pa upozorenja vidiš samo u zvonu.{' '}
                    <Button variant="soft" size="sm" onClick={enablePush}>Uključi na ovom uređaju</Button>
                </Alert>
            )}

            <div className="al-grid">
                <form className="ui-card" onSubmit={save}>
                    <div className="ui-card-header"><div className="ui-card-title">Pravila</div></div>
                    <div className="ui-card-body stack" style={{ gap: 14 }}>
                        {!rules ? <div className="ui-skeleton" style={{ height: 200 }} /> : (
                            <>
                                {NUMBER_RULES.map((r) => (
                                    <Field key={r.key} label={r.label} hint={r.hint}>
                                        <div className="al-input">
                                            <input className="ui-input" type="number" min="0" inputMode="decimal" value={rules[r.key]} onChange={(e) => setRules((p) => ({ ...p, [r.key]: e.target.value }))} />
                                            <span>{r.unit}</span>
                                        </div>
                                    </Field>
                                ))}
                                {SWITCH_RULES.map((r) => (
                                    <label key={r.key} className="al-switch">
                                        <input type="checkbox" checked={Boolean(rules[r.key])} onChange={(e) => setRules((p) => ({ ...p, [r.key]: e.target.checked }))} />
                                        <span><b>{r.label}</b><small>{r.hint}</small></span>
                                    </label>
                                ))}
                                <div className="row" style={{ justifyContent: 'flex-end' }}>
                                    <Button type="submit" icon={Save} disabled={!dirty || saving}>{saving ? 'Čuvam…' : 'Sačuvaj'}</Button>
                                </div>
                            </>
                        )}
                    </div>
                </form>

                <section className="ui-card">
                    <div className="ui-card-header">
                        <div>
                            <div className="ui-card-title">Zadnja upozorenja</div>
                            <div className="ui-card-subtitle">Ista se vide i u zvonu gore desno</div>
                        </div>
                    </div>
                    {recent.length === 0 ? (
                        <EmptyState icon={BellRing} title="Još nema upozorenja" text="Kad se nešto desi po pravilima, pojaviće se ovdje i na telefonu." />
                    ) : recent.map((n) => (
                        <div key={n.id} className="al-item" data-unread={!n.isRead}>
                            <div className="row-between" style={{ gap: 10 }}>
                                <b>{n.title}</b>
                                <span className="muted" style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>{fmtDate(n.createdAt)} {fmtTime(n.createdAt)}</span>
                            </div>
                            <div className="muted" style={{ fontSize: 13.5 }}>{n.message}</div>
                        </div>
                    ))}
                </section>
            </div>

            <style>{`
                .al-grid { display: grid; grid-template-columns: minmax(0, 420px) minmax(0, 1fr); gap: 16px; align-items: start; }
                .al-input { display: flex; align-items: center; gap: 10px; }
                .al-input .ui-input { max-width: 180px; }
                .al-input span { font-size: 13.5px; color: var(--text-3); }
                .al-switch { display: flex; gap: 12px; align-items: flex-start; padding: 12px; border: 1px solid var(--border); border-radius: 12px; cursor: pointer; }
                .al-switch input { margin-top: 3px; }
                .al-switch span { display: flex; flex-direction: column; gap: 2px; }
                .al-switch small { font-size: 12.5px; color: var(--text-3); }
                .al-item { display: flex; flex-direction: column; gap: 4px; padding: 12px 20px; border-bottom: 1px solid var(--border-soft); }
                .al-item:last-child { border-bottom: 0; }
                .al-item[data-unread='true'] { box-shadow: inset 3px 0 0 var(--signal); }
                @media (max-width: 1100px) { .al-grid { grid-template-columns: minmax(0, 1fr); } }
            `}</style>
        </div>
    );
}
