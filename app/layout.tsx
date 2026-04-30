import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'YYY 视力训练小游戏',
  description: '通过有趣的互动游戏，帮助改善视力',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
