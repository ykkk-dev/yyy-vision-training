export interface GameCallbacks {
  onScoreChange: (score: number) => void;
  onComboChange: (combo: number) => void;
  onGameOver: (score: number, maxCombo: number) => void;
  onPop?: (combo: number) => void;
  onMiss?: () => void;
}

interface Bubble {
  id: number;
  x: number;
  y: number;
  radius: number;
  speed: number;
  wobble: number;
  wobbleSpeed: number;
  wobbleAmp: number;
  baseX: number;
  opacity: number;
  popping: boolean;
  popProgress: number;
  glowPhase: number;
}

export class BubblePopGame {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: GameCallbacks;

  private bubbles: Bubble[] = [];
  private nextId = 0;
  private score = 0;
  private combo = 0;
  private maxCombo = 0;
  private timeLeft = 60;
  private running = false;
  private animFrame = 0;
  private timerInterval = 0;

  // Stripe animation
  private stripeOffset = 0;
  private stripeWidth = 40;
  private stripeSpeed = 0.7;

  // Spawn control
  private spawnTimer = 0;
  private spawnInterval = 90; // frames

  constructor(canvas: HTMLCanvasElement, callbacks: GameCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;
    this.resize();
    window.addEventListener('resize', () => this.resize());
    canvas.addEventListener('click', (e) => this.handleClick(e));
  }

  private resize() {
    this.canvas.width = window.innerWidth;
    this.canvas.height = window.innerHeight;
  }

  start() {
    this.bubbles = [];
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.timeLeft = 60;
    this.running = true;
    this.spawnTimer = 0;

    this.callbacks.onScoreChange(0);
    this.callbacks.onComboChange(0);

    this.timerInterval = window.setInterval(() => {
      this.timeLeft--;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.endGame();
      }
      // Update timer display
      const el = document.getElementById('timer');
      if (el) el.textContent = String(this.timeLeft);
      // Speed up as time runs out
      if (this.timeLeft <= 20) this.stripeSpeed = 1.6;
      else if (this.timeLeft <= 40) this.stripeSpeed = 1.1;
    }, 1000);

    this.loop();
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.animFrame);
    clearInterval(this.timerInterval);
  }

  private endGame() {
    this.stop();
    this.callbacks.onGameOver(this.score, this.maxCombo);
  }

  private spawnBubble() {
    const margin = 60;
    const x = margin + Math.random() * (this.canvas.width - margin * 2);
    const radius = 22 + Math.random() * 18;
    const bubble: Bubble = {
      id: this.nextId++,
      x,
      y: this.canvas.height + radius,
      baseX: x,
      radius,
      speed: 0.5 + Math.random() * 0.8,
      wobble: Math.random() * Math.PI * 2,
      wobbleSpeed: 0.018 + Math.random() * 0.012,
      wobbleAmp: 20 + Math.random() * 30,
      opacity: 1,
      popping: false,
      popProgress: 0,
      glowPhase: Math.random() * Math.PI * 2,
    };
    this.bubbles.push(bubble);
  }

  private handleClick(e: MouseEvent) {
    if (!this.running) return;
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    let hit = false;
    for (const b of this.bubbles) {
      if (b.popping) continue;
      const dx = mx - b.x;
      const dy = my - b.y;
      if (Math.sqrt(dx * dx + dy * dy) <= b.radius + 8) {
        b.popping = true;
        hit = true;

        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        const points = 10 + (this.combo - 1) * 5;
        this.score += points;
        this.callbacks.onScoreChange(this.score);
        this.callbacks.onComboChange(this.combo);
        this.callbacks.onPop?.(this.combo);

        // Show floating score
        this.showPopEffect(e.clientX, e.clientY, `+${points}`);
        break;
      }
    }

    if (!hit) {
      // Miss — reset combo
      if (this.combo > 0) {
        this.combo = 0;
        this.callbacks.onComboChange(0);
        this.callbacks.onMiss?.();
      }
    }
  }

  private showPopEffect(x: number, y: number, text: string) {
    const el = document.createElement('div');
    el.className = 'pop-effect';
    el.textContent = text;
    el.style.left = `${x - 20}px`;
    el.style.top = `${y - 20}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  private loop() {
    if (!this.running) return;
    this.animFrame = requestAnimationFrame(() => this.loop());
    this.update();
    this.render();
  }

  private update() {
    // Animate stripes
    this.stripeOffset = (this.stripeOffset + this.stripeSpeed) % (this.stripeWidth * 2);

    // Spawn bubbles
    this.spawnTimer++;
    const interval = Math.max(40, this.spawnInterval - (60 - this.timeLeft) * 0.8);
    if (this.spawnTimer >= interval) {
      this.spawnTimer = 0;
      this.spawnBubble();
      // Occasionally spawn 2
      if (Math.random() < 0.25) this.spawnBubble();
    }

    // Update bubbles
    for (const b of this.bubbles) {
      b.glowPhase += 0.08;
      if (b.popping) {
        b.popProgress += 0.12;
        b.opacity = Math.max(0, 1 - b.popProgress);
      } else {
        b.y -= b.speed;
        b.wobble += b.wobbleSpeed;
        b.x = b.baseX + Math.sin(b.wobble) * b.wobbleAmp;
      }
    }

    // Remove finished bubbles; miss penalty for escaped ones
    this.bubbles = this.bubbles.filter((b) => {
      if (b.popping && b.popProgress >= 1) return false;
      if (!b.popping && b.y + b.radius < 0) {
        // Bubble escaped
        if (this.combo > 0) {
          this.combo = 0;
          this.callbacks.onComboChange(0);
        }
        return false;
      }
      return true;
    });
  }

  private render() {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.drawStripes();
    this.drawBubbles();
  }

  private drawStripes() {
    const { ctx, canvas } = this;
    // Black background
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Moving white stripes
    ctx.fillStyle = '#fff';
    const totalWidth = this.stripeWidth * 2;
    const start = -totalWidth + (this.stripeOffset % totalWidth);
    for (let x = start; x < canvas.width + totalWidth; x += totalWidth) {
      ctx.fillRect(x, 0, this.stripeWidth, canvas.height);
    }

    // Subtle horizontal scan lines for depth
    ctx.fillStyle = 'rgba(0, 150, 80, 0.04)';
    for (let y = 0; y < canvas.height; y += 4) {
      ctx.fillRect(0, y, canvas.width, 2);
    }
  }

  private drawBubbles() {
    const { ctx } = this;

    for (const b of this.bubbles) {
      ctx.save();
      ctx.globalAlpha = b.opacity;

      if (b.popping) {
        this.drawPopBurst(b);
      } else {
        this.drawBubble(b);
      }

      ctx.restore();
    }
  }

  private drawBubble(b: Bubble) {
    const { ctx } = this;
    const glow = 0.7 + 0.3 * Math.sin(b.glowPhase);
    const glowRadius = b.radius + 12 * glow;

    // Outer glow
    const outerGrad = ctx.createRadialGradient(b.x, b.y, b.radius * 0.5, b.x, b.y, glowRadius);
    outerGrad.addColorStop(0, `rgba(0, 255, 120, ${0.3 * glow})`);
    outerGrad.addColorStop(1, 'rgba(0, 255, 120, 0)');
    ctx.beginPath();
    ctx.arc(b.x, b.y, glowRadius, 0, Math.PI * 2);
    ctx.fillStyle = outerGrad;
    ctx.fill();

    // Main bubble body
    const grad = ctx.createRadialGradient(
      b.x - b.radius * 0.3, b.y - b.radius * 0.3, b.radius * 0.1,
      b.x, b.y, b.radius
    );
    grad.addColorStop(0, '#afffce');
    grad.addColorStop(0.3, '#00e864');
    grad.addColorStop(0.7, '#00a040');
    grad.addColorStop(1, '#006028');
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Glass highlight
    const hlGrad = ctx.createRadialGradient(
      b.x - b.radius * 0.35, b.y - b.radius * 0.35, 0,
      b.x - b.radius * 0.2, b.y - b.radius * 0.2, b.radius * 0.55
    );
    hlGrad.addColorStop(0, 'rgba(255,255,255,0.75)');
    hlGrad.addColorStop(0.6, 'rgba(255,255,255,0.15)');
    hlGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.fillStyle = hlGrad;
    ctx.fill();

    // Edge shine
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(100, 255, 160, ${0.6 * glow})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  private drawPopBurst(b: Bubble) {
    const { ctx } = this;
    const p = b.popProgress;
    const numParticles = 8;

    for (let i = 0; i < numParticles; i++) {
      const angle = (i / numParticles) * Math.PI * 2;
      const dist = p * b.radius * 3;
      const px = b.x + Math.cos(angle) * dist;
      const py = b.y + Math.sin(angle) * dist;
      const pSize = b.radius * 0.4 * (1 - p);

      ctx.beginPath();
      ctx.arc(px, py, pSize, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0, 255, 120, ${1 - p})`;
      ctx.fill();
    }

    // Center flash
    if (p < 0.4) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius * (1 - p * 2), 0, Math.PI * 2);
      const flashGrad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.radius);
      flashGrad.addColorStop(0, 'rgba(255,255,255,0.9)');
      flashGrad.addColorStop(1, 'rgba(0,255,120,0)');
      ctx.fillStyle = flashGrad;
      ctx.fill();
    }
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', () => this.resize());
  }
}
