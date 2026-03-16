import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '弱视训练游戏',
  description: '通过有趣的互动游戏，帮助改善视力',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
