export default function manifest() {
    return {
        name: 'Milkus ERP',
        short_name: 'MilkusERP',
        description: 'Frontend za ulaz, izlaz, vagu i stanje robe',
        start_url: '/',
        display: 'standalone',
        background_color: '#0d0d0d',
        theme_color: '#0e1116',
        lang: 'bs',
        icons: [
            {
                src: '/pwa-icon.svg',
                sizes: 'any',
                type: 'image/svg+xml',
                purpose: 'any',
            },
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
    };
}
