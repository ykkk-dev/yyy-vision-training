import Link from 'next/link';
import Image from 'next/image';
import styles from './page.module.css';

const GAMES: { id: string; title: string; description: string; href: string; icon?: string; img?: string }[] = [
  {
    id: 'bubble-pop',
    title: '泡泡消消乐',
    description: '在黑白条纹背景中，点击上升的绿色泡泡',
    icon: '🫧',
    href: '/games/bubble-pop',
  },
  {
    id: 'farm-defense',
    title: '保卫农场',
    description: '保护小鸡！点击狼来击杀它们，点击栅栏来修复',
    icon: '🐔',
    href: '/games/farm-defense',
  },
  {
    id: 'schulte-grid',
    title: '舒尔特方格',
    description: '按顺序点击数字 1、2、3…训练视觉扫描与注意力',
    icon: '🔢',
    href: '/games/schulte-grid',
  },
  {
    id: 'flappy-blazar',
    title: 'Flappy 布莱泽',
    description: '控制布莱泽奥特曼穿越障碍，点击或空格键让他飞翔',
    img: '/assets/blazar_ultraman.png',
    href: '/games/flappy-blazar',
  },
  {
    id: 'blazar-defense',
    title: '布莱泽防御战',
    description: '发射光波消灭怪兽！点击数字格补充能量，坚持10分钟胜利',
    img: '/assets/blazar_ultraman.png',
    href: '/games/blazar-defense',
  },
];

export default function HomePage() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>弱视训练游戏</h1>
      <p className={styles.subtitle}>通过有趣的互动游戏，帮助改善视力</p>
      <div className={styles.grid}>
        {GAMES.map((game) => (
          <Link key={game.id} href={game.href} className={styles.card}>
            <div className={styles.cardIcon}>
              {game.img
                ? <Image src={game.img} alt={game.title} width={80} height={72} style={{ objectFit: 'contain' }} />
                : game.icon}
            </div>
            <h2 className={styles.cardTitle}>{game.title}</h2>
            <p className={styles.cardDesc}>{game.description}</p>
            <span className={styles.playBtn}>开始游戏</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
