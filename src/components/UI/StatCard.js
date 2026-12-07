import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { fmtNum } from '@/lib/format';

/**
 * KPI kartica. delta = procentualna promjena vs prethodni period (broj ili null).
 * upIsGood određuje boju strelice.
 */
/** Mini linija trenda ispod vrijednosti (niz brojeva po periodu). */
function Trend({ values, color }) {
    const nums = (values || []).map((v) => Number(v) || 0);
    if (nums.length < 2 || nums.every((v) => v === 0)) return null;
    const max = Math.max(...nums) * 1.08 || 1;
    const pts = nums.map((v, i) => `${((i * 200) / (nums.length - 1)).toFixed(1)},${(38 - (v / max) * 34).toFixed(1)}`).join(' ');
    return (
        <svg className="ui-stat-trend" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true">
            <polygon points={`0,40 ${pts} 200,40`} fill={color} fillOpacity="0.08" />
            <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
    );
}

export default function StatCard({ label, value, unit, icon: Icon, tone = 'info', delta = null, deltaLabel, upIsGood = true, hint, loading = false, trend, trendColor = 'var(--ink)' }) {
    let deltaNode = null;
    if (delta !== null && delta !== undefined && Number.isFinite(delta)) {
        const rounded = Math.round(delta * 10) / 10;
        const dir = rounded > 0 ? 'up' : rounded < 0 ? 'down' : 'flat';
        const good = dir === 'flat' ? 'flat' : ((dir === 'up') === upIsGood ? 'up' : 'down');
        const DeltaIcon = dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
        deltaNode = (
            <span className={`ui-delta ${good}`} title={deltaLabel || undefined}>
                <DeltaIcon size={13} strokeWidth={2.4} />
                {Math.abs(rounded) > 999
                    ? `${rounded > 0 ? '>+' : '<-'}999%`
                    : `${rounded > 0 ? '+' : ''}${fmtNum(rounded, 1)}%`}
            </span>
        );
    }

    // ikona se više ne crta (mirniji izgled); promjena ide kao oznaka gore desno
    return (
        <div className="ui-stat" data-tone={Icon ? tone : undefined}>
            <div className="ui-stat-top">
                <span className="ui-stat-label">{label}</span>
                {deltaNode}
            </div>
            {loading ? (
                <div className="ui-skeleton" style={{ height: 30, width: '60%' }} />
            ) : (
                <div className="ui-stat-value">
                    {value}
                    {unit && <span className="ui-stat-unit">{unit}</span>}
                </div>
            )}
            {(hint || (deltaNode && deltaLabel)) && (
                <div className="ui-stat-foot">
                    {hint ? <span>{hint}</span> : <span>{deltaLabel}</span>}
                </div>
            )}
            {!loading && trend && <Trend values={trend} color={trendColor} />}
        </div>
    );
}
