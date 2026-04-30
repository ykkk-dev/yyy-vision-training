import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'YYY 视力训练小游戏',
  description: '通过有趣的互动游戏，帮助改善视力',
  icons: {
    icon: [
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/favicon-192.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
