import './globals.css';
import PwaRegister from '../components/PwaRegister';
import AppShellClient from '../components/Layout/AppShellClient';
import { Inter, Inter_Tight } from 'next/font/google';

const inter = Inter({
  subsets: ['latin', 'latin-ext'],
  display: 'swap',
  variable: '--font-inter',
});

// naslovi i velike brojke
const interTight = Inter_Tight({
  subsets: ['latin', 'latin-ext'],
  weight: ['500', '600', '700'],
  display: 'swap',
  variable: '--font-inter-tight',
});

export const metadata = {
  title: 'Compas Codes | MILKUS ERP',
  description: 'Sistem za upravljanje poduzećem Milkus',
  manifest: '/manifest.webmanifest',
};

export const viewport = {
  themeColor: '#f6f6f4',
};

export default function RootLayout({ children }) {
  return (
    <html lang="bs" className={`${inter.variable} ${interTight.variable}`}>
      <body className="app-root-body">
        <PwaRegister />
        <AppShellClient>{children}</AppShellClient>
      </body>
    </html>
  );
}
