# 保卫农场 (Farm Defense) — 设计文档

**日期：** 2026-04-12  
**项目：** yyy-vision-training  
**游戏序号：** 第二款游戏

---

## 概述

玩家是农场主，保护栅栏内的小鸡不被狼偷走。玩家通过点击狼来击杀它们，并点击受损栅栏来修复。当所有小鸡都被偷走时游戏结束。这是一款生存挑战游戏，目标是尽可能存活更长时间。

---

## 文件结构

```
src/games/farm-defense.ts              # 游戏引擎（纯 Canvas 类）
app/games/farm-defense/page.tsx        # React 页面（UI 叠层）
app/games/farm-defense/page.module.css # 页面样式
app/page.tsx                           # 首页增加入口卡片
```

与 `bubble-pop` 架构完全一致：游戏逻辑封装在一个 class 中，React 页面负责 UI 叠层（设置面板、得分、游戏结束）。

---

## 游戏场景布局

Canvas 全屏，场景划分如下：

```
┌──────────────────────────────────────┐
│           [上方栅栏 Top]             │
│  [左]  🐔🐔🐔🐔🐔🐔🐔🐔  [右]      │
│  [栅]  🐔🐔🐔🐔🐔🐔🐔🐔  [栅]      │
│  [栏]       农场区域        [栏]      │
│  [Left]                  [Right]     │
│           [下方栅栏 Bottom]          │
│  🐺 ←          → 🐺                 │
│         ↑            ↑              │
│        🐺             🐺             │
└──────────────────────────────────────┘
```

- **农场区域（Farm Zone）**：Canvas 中央矩形，留出栅栏厚度的边距
- **栅栏**：上/下/左/右各一段，视觉上为一条有厚度的矩形条
- **小鸡**：在农场区域内随机游走的圆形（或简单绘制的鸡形）
- **狼**：从屏幕四条边随机点生成，向对应栅栏移动

---

## 实体设计

### Fence（栅栏，共4条）

| 属性 | 类型 | 说明 |
|------|------|------|
| `side` | `'top' \| 'bottom' \| 'left' \| 'right'` | 所在方向 |
| `hp` | `number` | 当前血量 |
| `maxHp` | `number` | 最大血量（可配置，默认5） |
| `broken` | `boolean` | 是否已破坏（hp === 0） |

**交互：**
- 点击栅栏区域 → `hp = Math.min(hp + 1, maxHp)`，若 hp > 0 则 `broken = false`
- 栅栏颜色根据血量变化：满血=绿，半血=橙，破损=红/透明缺口

### Wolf（狼）

**状态机：**

```
spawned → approaching → attacking → entering → stealing → leaving → (destroyed)
                                  ↑(fence broken)
                         spawned → approaching → entering (直接进入)
```

| 状态 | 行为 |
|------|------|
| `approaching` | 从生成点向目标栅栏移动 |
| `attacking` | 到达栅栏位置，每隔 800ms 造成1点伤害，直到栅栏 hp 归零 |
| `entering` | 穿越栅栏缺口，向农场内部移动 |
| `stealing` | 接近最近的小鸡，移动到鸡的位置 |
| `leaving` | 带鸡离开，向屏幕外移动，移出后销毁 |

**属性：**

| 属性 | 说明 |
|------|------|
| `x, y` | 当前位置 |
| `targetFence` | 目标栅栏方向 |
| `speed` | 移动速度（可配置） |
| `state` | 当前状态 |
| `targetChicken` | stealing 状态时锁定的小鸡 |

**交互：** 点击狼 → 立即销毁，得 +10 分

### Chicken（小鸡）

| 属性 | 说明 |
|------|------|
| `x, y` | 当前位置 |
| `vx, vy` | 随机游走速度向量 |
| `alive` | 是否还在农场中 |

- 在农场区域内边界随机游走，碰到边界反弹
- 被狼到达后 `alive = false`，从列表移除
- 所有鸡 `alive = false` → 触发 `onGameOver`

---

## 视觉风格（儿童友好，目标用户：3岁+）

面向幼儿，整体风格需要鲜艳、卡通、反馈明确：

- **颜色**：鲜艳的绿色草地农场区域，明亮的蓝天色背景，避免暗色调
- **实体绘制**：使用免费卡通 PNG 贴图（Canvas `drawImage()` 渲染）
  - 小鸡：来自 [Animal Pack Redux (OpenGameArt, CC0)](https://opengameart.org/content/animal-pack-redux) — 含独立 PNG，含鸡
  - 狼：来自 [Bevouliin Wolf Sheep Game Assets (免费)](https://bevouliin.com/wolf-sheep-game-asset-sprites/) — 卡通风格透明背景 PNG
  - 备选：[Animated Wild Animals (OpenGameArt, CC0)](https://opengameart.org/content/animated-wild-animals) — 含狼的行走动画帧
  - 图片放在 `public/assets/farm-defense/`（`chicken.png`、`wolf.png`）
  - 若图片加载失败，回退到简单圆形+颜色绘制
  - 栅栏：Canvas 绘制棕色木桩风格矩形条，破损时显示红色裂纹
- **点击目标**：狼的可点击区域适当放大（至少 80×80px），方便小手点击
- **视觉反馈**：
  - 击杀狼时：原地显示大号爆炸圆圈扩散动画（持续 400ms，橙红色）
  - 小鸡被偷时：小鸡图片向上飘出并淡出
  - 修复栅栏时：栅栏闪绿光（持续 200ms）
  - 栅栏受击时：整段栅栏红色闪烁（持续 150ms）
- **字体**：UI 文字大、粗、圆润（如儿童游戏风格）
- **动画**：小鸡持续轻微左右摇摆（用 sin 函数驱动旋转角度），让场景有生命感

---

## 背景系统

复用 `src/color-flash.ts`（与 bubble-pop 完全相同）：
- 默认状态：黑白斜条纹横向滚动（在 Canvas 的 `drawBackground()` 中实现）
- 每隔 `bgSwitchMinutes` 分钟：触发彩色闪烁叠层（React DOM 叠层，复用 bubble-pop 的 `flashOverlay`）

---

## 得分系统

| 事件 | 得分 |
|------|------|
| 击杀一只狼 | +10 |
| 每存活10秒 | +1 |
| 修复栅栏 | +0（纯防御） |

---

## 可配置设置项

| 设置项 | 键名 | 默认值 | 范围 |
|--------|------|--------|------|
| 小鸡数量 | `chickenCount` | 10 | 3–30 |
| 同时最多狼数 | `maxWolves` | 3 | 1–10 |
| 狼的移动速度 | `wolfSpeed` | 80 | 40–200（像素/秒） |
| 栅栏初始HP | `fenceMaxHp` | 5 | 3–10 |
| 背景切换间隔 | `bgSwitchMinutes` | 5 | 1–30 |

设置保存在 `localStorage`（key: `farm-defense-settings`）。

---

## 游戏循环

使用 `requestAnimationFrame`，每帧：

1. `update(dt)` — 更新所有实体状态
   - 移动狼（根据状态和速度）
   - 检测狼与栅栏的碰撞（进入 attacking）
   - 检测狼与小鸡的碰撞（进入 stealing → leaving）
   - 更新小鸡游走位置
   - 检测游戏结束条件（chickens.length === 0）
2. `draw()` — 绘制所有元素
   - 背景条纹
   - 农场地面（中央矩形）
   - 栅栏（颜色随血量变化，破损时显示缺口）
   - 小鸡
   - 狼
3. 狼生成计时器：每隔 3 秒尝试生成一只新狼（当前场上狼数 < `maxWolves` 时才生成）

---

## React 页面 UI

与 bubble-pop 结构对齐：

- **Header**：← 返回 | 得分 | 小鸡剩余数 | 击杀狼数 | 存活时长
- **Canvas**：全屏游戏画面
- **设置按钮（⚙）**：右下角
- **设置面板**：滑块配置所有设置项
- **游戏结束叠层**：显示最终得分、存活时长、击杀狼数，再来一次 / 返回菜单

---

## 游戏结束条件

所有小鸡被偷完 → 调用 `onGameOver(score, kills, seconds)` → React 显示游戏结束界面。

---

## 与现有代码的集成

- `app/page.tsx`：增加"保卫农场"游戏入口卡片，链接到 `/games/farm-defense`
- 复用 `src/audio.ts`（背景音乐、游戏结束音效）
- 复用 `src/color-flash.ts`（背景闪烁）
- 音效事件：击杀狼、小鸡被偷、栅栏被破坏（可复用现有音效或静默）
