import type { Config } from 'tailwindcss'

export default {
    content: ['./index.html', './src/**/*.{ts,tsx}'],
    theme: {
        // Semua radius di-set 0 sesuai aturan PRD (radius 0 everywhere)
        borderRadius: {
            none: '0',
            DEFAULT: '0',
            sm: '0',
            md: '0',
            lg: '0',
            xl: '0',
            '2xl': '0',
            '3xl': '0',
            full: '0',
        },
        extend: {
            colors: {
                canvas: '#FAFAFA',
                surface: '#FFFFFF',
                ink: '#0A0A0A',
                accent: '#A6FF00',
                alert: '#FF1E8E',
                'alert-tint': '#FFE4F1',
                muted: '#64748B',
                hover: '#EEEEEE',
            },
            fontFamily: {
                sans: ['Inter', 'sans-serif'],
                mono: ['"JetBrains Mono"', 'monospace'],
            },
            boxShadow: {
                hard: '4px 4px 0 #0A0A0A',
            },
            backgroundImage: {
                'grid-swiss':
                    'linear-gradient(to right, #EBEBEB 1px, transparent 1px), linear-gradient(to bottom, #EBEBEB 1px, transparent 1px)',
            },
            backgroundSize: {
                'grid-swiss': '24px 24px',
            },
        },
    },
    plugins: [],
} satisfies Config