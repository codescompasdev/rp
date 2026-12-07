'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Boxes, ChevronRight, ClipboardList, Delete, KeyRound, Lock, Mail, MapPin, Scale } from 'lucide-react';
import api from '@/lib/api';
import { getActiveCompanyId, saveAuthSession, setActiveCompanyId } from '@/lib/authStorage';
import { revealIn, shake } from '@/lib/motion';
import Button from '@/components/UI/Button';
import Field from '@/components/UI/Field';
import Alert from '@/components/UI/Alert';
import styles from '../auth.module.css';

const PIN_MAX = 6;
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];

export default function LoginPage() {
    const router = useRouter();
    // radnici se prijavljuju PIN-om; email + lozinka ostaje za administratora
    const [mode, setMode] = useState('pin');
    const [pin, setPin] = useState('');
    const [formData, setFormData] = useState({ email: '', password: '' });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [locations, setLocations] = useState([]);
    const cardRef = useRef(null);
    const dotsRef = useRef(null);

    useEffect(() => {
        revealIn(cardRef.current?.children);
    }, [mode]);

    const finish = async (data) => {
        saveAuthSession(data);
        // vlasnik/admin odmah bira lokaciju na kojoj radi (radnici su uvijek na svojoj)
        if (String(data?.user?.role || '').toLowerCase() === 'admin') {
            const rows = await api.get('/locations').then((res) => res?.data?.data || []).catch(() => []);
            if (rows.length > 1) {
                setLocations(rows);
                setMode('location');
                return;
            }
        }
        router.push('/');
    };

    const chooseLocation = (id) => {
        setActiveCompanyId(id);
        router.push('/');
    };

    const submitPin = useCallback(async (value) => {
        if (loading) return;
        if (value.length < 4) {
            setError('PIN ima najmanje 4 cifre.');
            shake(dotsRef.current);
            return;
        }
        setLoading(true);
        setError('');
        try {
            const res = await api.post('/auth/pin-login', { pin: value });
            await finish(res.data);
        } catch (err) {
            setError(err.response?.data?.error || 'Prijava nije uspjela. Pokušaj ponovo.');
            setPin('');
            shake(dotsRef.current);
        } finally {
            setLoading(false);
        }
    }, [loading]); // eslint-disable-line react-hooks/exhaustive-deps

    const pressKey = useCallback((key) => {
        setError('');
        if (key === 'back') return setPin((p) => p.slice(0, -1));
        if (key === 'clear') return setPin('');
        setPin((p) => (p.length >= PIN_MAX ? p : p + key));
    }, []);

    // tastatura računara: cifre, Backspace, Enter
    useEffect(() => {
        if (mode !== 'pin') return undefined;
        const onKey = (e) => {
            if (/^\d$/.test(e.key)) pressKey(e.key);
            else if (e.key === 'Backspace') pressKey('back');
            else if (e.key === 'Escape') pressKey('clear');
            else if (e.key === 'Enter') submitPin(pin);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [mode, pin, pressKey, submitPin]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError('');
        try {
            const res = await api.post('/auth/login', formData);
            await finish(res.data);
        } catch (err) {
            setError(err.response?.data?.error || 'Neuspješna prijava. Provjerite podatke.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className={styles.authContainer}>
            <aside className={styles.brandPanel}>
                <div className={styles.brandTop}>
                    <img src="/logo.svg" alt="" className={styles.logo} width={44} height={44} />
                    <div>
                        <div className={styles.brandName}>Milkus</div>
                        <div className={styles.brandBy}>by Compas Codes</div>
                    </div>
                </div>
                <div>
                    <h2 className={styles.brandTitle}>Svaki kilogram.<br /><span>Pod kontrolom.</span></h2>
                    <p className={styles.brandText}>Vaga, otkup, skladište, nabava i prodaja u jednom sistemu — na svim lokacijama, u realnom vremenu.</p>
                    <ul className={styles.brandList}>
                        <li><Scale size={18} /> Vaganje ulaza i izlaza direktno sa vage</li>
                        <li><Boxes size={18} /> Stanje materijala po lokacijama</li>
                        <li><ClipboardList size={18} /> Narudžbe i dnevnik svake radnje</li>
                    </ul>
                </div>
                <div className={styles.brandFoot}><span>Pale · Banja Luka · Bijeljina</span><span>© {new Date().getFullYear()} Compas Codes</span></div>
            </aside>

            <main className={styles.formPanel}>
                <div className={styles.authCard} ref={cardRef}>
                    {mode === 'location' ? (
                        <>
                            <h1 className={styles.title}>Gdje radiš danas?</h1>
                            <p className={styles.subtitle}>Lokaciju možeš promijeniti bilo kad u gornjoj traci.</p>
                            <div className="stack" style={{ gap: 10 }}>
                                {locations.map((location) => {
                                    const last = location.id === getActiveCompanyId();
                                    return (
                                        <button key={location.id} type="button" className={styles.locBtn} data-last={last} onClick={() => chooseLocation(location.id)}>
                                            <MapPin size={18} aria-hidden="true" />
                                            <span className={styles.locName}>{location.name}</span>
                                            {last && <span className={styles.locTag}>Zadnja korištena</span>}
                                            <ChevronRight size={18} aria-hidden="true" />
                                        </button>
                                    );
                                })}
                            </div>
                        </>
                    ) : mode === 'pin' ? (
                        <>
                            <h1 className={styles.title}>Prijava</h1>
                            <p className={styles.subtitle}>Ukucaj svoj PIN.</p>

                            <div ref={dotsRef} className={styles.pinDots} aria-live="polite" aria-label={`Uneseno ${pin.length} cifara`}>
                                {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
                                    <span key={i} className={styles.pinDot} data-filled={i < pin.length} />
                                ))}
                            </div>

                            {error && <Alert tone="danger" style={{ marginBottom: 14 }}>{error}</Alert>}

                            <div className={styles.pinPad}>
                                {KEYS.map((key) => (
                                    <button
                                        key={key}
                                        type="button"
                                        className={styles.pinKey}
                                        data-kind={key.length > 1 ? 'action' : 'digit'}
                                        onClick={() => pressKey(key)}
                                        disabled={loading}
                                        aria-label={key === 'back' ? 'Obriši zadnju cifru' : key === 'clear' ? 'Obriši sve' : key}
                                    >
                                        {key === 'back' ? <Delete size={22} /> : key === 'clear' ? 'C' : key}
                                    </button>
                                ))}
                            </div>

                            <Button size="lg" block iconRight={ArrowRight} disabled={loading || pin.length < 4} onClick={() => submitPin(pin)} style={{ marginTop: 16 }}>
                                {loading ? 'Prijava...' : 'Prijavi se'}
                            </Button>
                            <button type="button" className={styles.switchLink} onClick={() => { setMode('email'); setError(''); }}>
                                <Mail size={14} /> Prijava emailom i lozinkom
                            </button>
                        </>
                    ) : (
                        <>
                            <h1 className={styles.title}>Prijava emailom</h1>
                            <p className={styles.subtitle}>Za administratora i korisnike bez PIN-a.</p>

                            {error && <Alert tone="danger" style={{ marginBottom: 16 }}>{error}</Alert>}

                            <form onSubmit={handleSubmit} className="stack" style={{ gap: 16 }}>
                                <Field label="Email adresa" required htmlFor="login-email">
                                    <div className="ui-input-icon">
                                        <Mail size={15} />
                                        <input id="login-email" className="ui-input lg" name="email" type="email" autoComplete="username" value={formData.email} onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))} required autoFocus />
                                    </div>
                                </Field>
                                <Field label="Lozinka" required htmlFor="login-password">
                                    <div className="ui-input-icon">
                                        <Lock size={15} />
                                        <input id="login-password" className="ui-input lg" name="password" type="password" autoComplete="current-password" value={formData.password} onChange={(e) => setFormData((p) => ({ ...p, password: e.target.value }))} required />
                                    </div>
                                </Field>
                                <Button type="submit" size="lg" block iconRight={ArrowRight} disabled={loading} style={{ marginTop: 6 }}>
                                    {loading ? 'Prijava...' : 'Prijavi se'}
                                </Button>
                            </form>
                            <button type="button" className={styles.switchLink} onClick={() => { setMode('pin'); setError(''); }}>
                                <KeyRound size={14} /> Prijava PIN-om
                            </button>
                        </>
                    )}
                </div>
            </main>
        </div>
    );
}
