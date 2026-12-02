// Slika materijala (složene šipke) obojena po tipu: željezo, aluminijum, bakar...
const PALETTES = {
    fe: { bg: '#edf1f6', light: '#d5dce5', mid: '#8d99a8', dark: '#5b6675' },
    al: { bg: '#eef5fc', light: '#e3eef9', mid: '#a9c3dd', dark: '#6f8fb0' },
    cu: { bg: '#fdf1ea', light: '#f6c7a8', mid: '#e0895a', dark: '#b5582c' },
    brass: { bg: '#fbf6e6', light: '#f5e3a3', mid: '#d9b44a', dark: '#a8842a' },
    pb: { bg: '#eef0f3', light: '#b9bec7', mid: '#7d8592', dark: '#525a66' },
    inox: { bg: '#f4f6f9', light: '#eef2f6', mid: '#c3ccd6', dark: '#8e99a6' },
    zn: { bg: '#eef3f6', light: '#d9e4ea', mid: '#9fb3bf', dark: '#6b8290' },
    indigo: { bg: '#eef0fd', light: '#c7cdf8', mid: '#8b95eb', dark: '#5560c9' },
    teal: { bg: '#e9f6f4', light: '#b6e2da', mid: '#5fb8a8', dark: '#2f8a7b' },
    purple: { bg: '#f3eefb', light: '#d9c8f3', mid: '#a988e0', dark: '#7656b5' },
};

const RULES = [
    [/alu/, 'al'],
    [/bakar|cu\b|kabl/, 'cu'],
    [/mesing|mjesing|bronz/, 'brass'],
    [/inox|nerdj|prokrom|rostfraj/, 'inox'],
    [/olov|akumul/, 'pb'],
    [/cink|zink/, 'zn'],
    [/zeljez|gvozd|celik|lim|fe\b/, 'fe'],
];
const FALLBACK = ['indigo', 'teal', 'purple'];

const fold = (value) => String(value || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj');

export function metalPalette(typeName) {
    const name = fold(typeName);
    const hit = RULES.find(([re]) => re.test(name));
    if (hit) return PALETTES[hit[1]];
    const hash = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    return PALETTES[FALLBACK[hash % FALLBACK.length]];
}

const BARS = [[4, 52], [64, 52], [34, 24]];

export default function MetalArt({ type, width = 132 }) {
    const p = metalPalette(type);
    return (
        <svg width={width} height={Math.round(width * 0.66)} viewBox="0 0 124 80" aria-hidden="true" focusable="false">
            {BARS.map(([x, y]) => (
                <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
                    <polygon points="8,0 48,0 44,-6 12,-6" fill={p.light} />
                    <polygon points="0,22 56,22 48,0 8,0" fill={p.mid} />
                    <polygon points="0,22 56,22 54,24 2,24" fill={p.dark} />
                </g>
            ))}
        </svg>
    );
}
