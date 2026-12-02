// particles.js — sparks, exhaust glow, drift smoke and finish confetti. Pure canvas
// rectangles and circles, no images: cheap, bright, and readable at speed.

export function makeParticles() {
  const list = [];
  return {
    list,
    spawn(x, y, vx, vy, life, size, color) {
      if (list.length > 420) list.shift();
      list.push({ x, y, vx, vy, life, maxLife: life, size, color });
    },
    /** Exhaust glow trailing behind a car that is accelerating. */
    exhaust(x, y, angle, speed) {
      const back = angle + Math.PI;
      const px = x + Math.cos(back) * 26 + (Math.random() - 0.5) * 10;
      const py = y + Math.sin(back) * 26 + (Math.random() - 0.5) * 10;
      const spread = 60 + speed * 0.12;
      this.spawn(px, py, Math.cos(back) * spread + (Math.random() - 0.5) * 40,
        Math.sin(back) * spread + (Math.random() - 0.5) * 40,
        0.35 + Math.random() * 0.25, 3 + Math.random() * 3,
        Math.random() < 0.5 ? '#00e5ff' : '#ff9a3d');
    },
    /** Orange sparks when a car scrapes along off the road. */
    sparks(x, y, count) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 60 + Math.random() * 220;
        this.spawn(x, y, Math.cos(a) * v, Math.sin(a) * v,
          0.3 + Math.random() * 0.3, 2 + Math.random() * 2.5, '#ffb347');
      }
    },
    /** Grey-blue drift smoke when the car slides through a corner. */
    smoke(x, y) {
      this.spawn(x + (Math.random() - 0.5) * 18, y + (Math.random() - 0.5) * 18,
        (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30,
        0.6 + Math.random() * 0.4, 6 + Math.random() * 7, 'rgba(180, 210, 235, 0.5)');
    },
    /** Confetti burst for the finish. */
    confetti(x, y) {
      const colors = ['#00e5ff', '#ff2d95', '#ffd94d', '#7CFC00', '#ffffff'];
      for (let i = 0; i < 90; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 80 + Math.random() * 320;
        this.spawn(x, y, Math.cos(a) * v, Math.sin(a) * v - 120,
          0.9 + Math.random() * 0.9, 3 + Math.random() * 4,
          colors[i % colors.length]);
      }
    },
    update(dt) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.life -= dt;
        if (p.life <= 0) { list.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= (1 - 1.6 * dt);
        p.vy *= (1 - 1.6 * dt);
      }
    },
    draw(ctx) {
      for (const p of list) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },
  };
}
