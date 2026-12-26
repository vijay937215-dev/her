// ============================================================================
// SLYTHERIN'27 – CODE SWAP ROUND 2
// Animated Cyberpunk Green Snake + Matrix Falling Code + Glowing Particles
// Lightweight Canvas2D renderer (z-index: 0, pointer-events: none)
// ============================================================================

(function initGreenSnakeBackground() {
  const canvas = document.getElementById("bg-particles");
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { alpha: false });

  let width = 0;
  let height = 0;
  let dpr = 1;

  // Matrix falling programming characters
  const MATRIX_TOKENS = [
    "0", "1", "{", "}", ";", "#", "<", ">", "*", "&", "=", "+", "-", "^", "~", "|",
    "C", "int", "if", "for", "0x27", "->", "%d", "\\n"
  ];
  const FONT_SIZE = 14;
  let columns = 0;
  let drops = [];

  // Subtle glowing green particles
  let particles = [];

  // Hero Digital Snake state (moves smoothly left -> right with flowing curves)
  const SNAKE_SEGMENTS = 46;
  const SEGMENT_SPACING = 15;
  const snake = {
    headX: -120,
    baseY: 0,
    speed: 2.05,
    waveFreq: 0.013,
    waveAmp: 68,
    phase: 0,
    secondaryPhase: 0,
  };

  // Secondary subtle background cyber-serpent for depth
  const echoSnake = {
    headX: -480,
    baseY: 0,
    speed: 1.35,
    waveFreq: 0.01,
    waveAmp: 46,
    phase: 1.8,
  };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    columns = Math.ceil(width / FONT_SIZE);
    drops = Array.from({ length: columns }, () => Math.random() * -(height / FONT_SIZE));

    const pCount = Math.min(55, Math.max(22, Math.floor((width * height) / 30000)));
    particles = Array.from({ length: pCount }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: 0.15 + Math.random() * 0.35,
      vy: (Math.random() - 0.5) * 0.25,
      r: Math.random() * 2 + 0.8,
      alpha: 0.2 + Math.random() * 0.55,
      pulse: Math.random() * Math.PI * 2,
    }));

    snake.baseY = height * 0.52;
    echoSnake.baseY = height * 0.24;
  }

  function snakeY(x, baseY, freq, amp, phase) {
    return (
      baseY +
      Math.sin(x * freq + phase) * amp +
      Math.cos(x * freq * 0.55 - phase * 0.7) * (amp * 0.35)
    );
  }

  function drawSnake(s, segmentCount, spacing, maxRadius, opacityScale, isHero) {
    const totalLen = segmentCount * spacing;

    // Wrap smoothly after tail exits right edge
    if (s.headX - totalLen > width + 80) {
      s.headX = -60;
      s.baseY = isHero
        ? height * (0.35 + Math.random() * 0.35)
        : height * (0.18 + Math.random() * 0.62);
    }

    const points = [];
    for (let i = 0; i < segmentCount; i++) {
      const px = s.headX - i * spacing;
      const py = snakeY(px, s.baseY, s.waveFreq, s.waveAmp, s.phase);
      points.push({ x: px, y: py });
    }

    // 1. Soft outer neon-green aura (layered strokes = fast, zero shadowBlur lag)
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    for (let i = 0; i < points.length; i++) {
      if (i === 0) ctx.moveTo(points[i].x, points[i].y);
      else ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.strokeStyle = `rgba(0, 255, 102, ${0.08 * opacityScale})`;
    ctx.lineWidth = maxRadius * 3.4;
    ctx.stroke();

    ctx.strokeStyle = `rgba(16, 185, 129, ${0.18 * opacityScale})`;
    ctx.lineWidth = maxRadius * 2.0;
    ctx.stroke();

    // 2. Articulated glowing cyber-scale segments (tail -> head)
    for (let i = segmentCount - 1; i >= 1; i--) {
      const pt = points[i];
      if (pt.x < -50 || pt.x > width + 50) continue;

      const t = 1 - i / segmentCount; // 0 at tail, 1 near head
      const radius = Math.max(2.2, maxRadius * (0.28 + 0.72 * Math.pow(t, 0.75)));
      const pulseWave = 0.5 + 0.5 * Math.sin(s.phase * 2.4 - i * 0.42);

      // Dark armored outer ring
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(3, 38, 18, ${0.9 * opacityScale})`;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = `rgba(0, 255, 102, ${(0.35 + 0.45 * pulseWave) * opacityScale})`;
      ctx.stroke();

      // Inner neon circuit core
      if (i % 2 === 0 || isHero) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius * 0.46, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(74, 222, 128, ${(0.45 + 0.5 * pulseWave) * opacityScale})`;
        ctx.fill();
      }
    }

    // 3. Cybernetic Snake Head
    const head = points[0];
    const neck = points[1];
    if (head.x >= -60 && head.x <= width + 80) {
      const angle = Math.atan2(head.y - neck.y, head.x - neck.x);

      ctx.save();
      ctx.translate(head.x, head.y);
      ctx.rotate(angle);

      // Forked digital energy tongue
      const tongueFlicker = 0.55 + 0.45 * Math.sin(s.phase * 6.0);
      const tongueLen = maxRadius * (1.7 + 0.8 * tongueFlicker);
      ctx.beginPath();
      ctx.moveTo(maxRadius * 1.1, 0);
      ctx.lineTo(maxRadius * 1.1 + tongueLen * 0.65, 0);
      ctx.lineTo(maxRadius * 1.1 + tongueLen, -4.5);
      ctx.moveTo(maxRadius * 1.1 + tongueLen * 0.65, 0);
      ctx.lineTo(maxRadius * 1.1 + tongueLen, 4.5);
      ctx.strokeStyle = `rgba(0, 255, 128, ${0.8 * opacityScale})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Angular viper head shape
      const hw = maxRadius * 1.55;
      const hh = maxRadius * 1.15;
      ctx.beginPath();
      ctx.moveTo(hw, 0);
      ctx.lineTo(hw * 0.15, -hh);
      ctx.lineTo(-hw * 0.85, -hh * 0.72);
      ctx.lineTo(-hw * 0.55, 0);
      ctx.lineTo(-hw * 0.85, hh * 0.72);
      ctx.lineTo(hw * 0.15, hh);
      ctx.closePath();

      ctx.fillStyle = `rgba(4, 34, 16, ${0.95 * opacityScale})`;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = `rgba(0, 255, 102, ${0.95 * opacityScale})`;
      ctx.stroke();

      // Glowing cyber eyes
      ctx.fillStyle = `rgba(220, 255, 235, ${0.95 * opacityScale})`;
      ctx.beginPath();
      ctx.ellipse(hw * 0.25, -hh * 0.42, 3.2, 1.8, -0.25, 0, Math.PI * 2);
      ctx.ellipse(hw * 0.25, hh * 0.42, 3.2, 1.8, 0.25, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  let frameCount = 0;

  function render() {
    frameCount++;

    // Pure black + subtle deep dark-green backdrop
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.4,
      40,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.85
    );
    grad.addColorStop(0, "#03160b");
    grad.addColorStop(0.55, "#010804");
    grad.addColorStop(1, "#000000");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // 1. Matrix-style falling green programming characters
    ctx.font = `600 ${FONT_SIZE}px "JetBrains Mono", monospace`;
    for (let i = 0; i < columns; i++) {
      // Only render ~55% of columns for clean readability & high performance
      if (i % 2 === 1 && i % 3 !== 0) continue;

      const x = i * FONT_SIZE;
      const y = drops[i] * FONT_SIZE;

      if (y > 0 && y < height + 40) {
        const token = MATRIX_TOKENS[(i + Math.floor(drops[i])) % MATRIX_TOKENS.length];
        // Bright lead character
        ctx.fillStyle = "rgba(134, 239, 172, 0.36)";
        ctx.fillText(token, x, y);

        // Trailing dimmer characters
        for (let t = 1; t <= 4; t++) {
          const ty = y - t * FONT_SIZE * 1.35;
          if (ty > 0) {
            const trailToken = MATRIX_TOKENS[(i + Math.floor(drops[i]) + t) % MATRIX_TOKENS.length];
            ctx.fillStyle = `rgba(0, 255, 102, ${0.14 - t * 0.028})`;
            ctx.fillText(trailToken, x, ty);
          }
        }
      }

      if (frameCount % 2 === 0) {
        drops[i] += 0.48 + (i % 3) * 0.14;
        if (drops[i] * FONT_SIZE > height + 60 && Math.random() > 0.965) {
          drops[i] = -Math.random() * 14;
        }
      }
    }

    // 2. Subtle glowing green particles
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.pulse += 0.03;

      if (p.x > width + 10) p.x = -10;
      if (p.y < -10) p.y = height + 10;
      if (p.y > height + 10) p.y = -10;

      const a = p.alpha * (0.65 + 0.35 * Math.sin(p.pulse));
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 2.4, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0, 255, 102, ${a * 0.18})`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(134, 239, 172, ${a})`;
      ctx.fill();
    }

    // 3. Secondary background snake (subtle depth)
    echoSnake.headX += echoSnake.speed;
    echoSnake.phase += 0.024;
    drawSnake(echoSnake, 32, 13, 8, 0.35, false);

    // 4. Primary Hero Glowing Neon-Green Digital Snake (Left -> Right)
    snake.headX += snake.speed;
    snake.phase += 0.038;
    drawSnake(snake, SNAKE_SEGMENTS, SEGMENT_SPACING, 12.5, 0.92, true);

    requestAnimationFrame(render);
  }

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(render);
})();
