(() => {
  "use strict";

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const scoreEl = document.getElementById("score-val");
  const distEl = document.getElementById("dist-val");
  const bestEl = document.getElementById("best-val");
  const hullEl = document.getElementById("hull-val");

  const startOverlay = document.getElementById("start-overlay");
  const pauseOverlay = document.getElementById("pause-overlay");
  const gameoverOverlay = document.getElementById("gameover-overlay");

  const finalScoreEl = document.getElementById("final-score");
  const finalDistEl = document.getElementById("final-dist");
  const finalBestEl = document.getElementById("final-best");

  const startBtn = document.getElementById("start-btn");
  const resumeBtn = document.getElementById("resume-btn");
  const restartBtn = document.getElementById("restart-btn");
  const pauseBtn = document.getElementById("pause-btn");
  const muteBtn = document.getElementById("mute-btn");

  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const STORAGE_KEY = "skyhopper_best_score";

  const input = {
    climb: false,
    dive: false,
  };

  let state = "start"; // "start" | "playing" | "paused" | "gameover"
  let muted = false;
  let audioCtx = null;

  let lastTime = 0;
  let score = 0;
  let distance = 0;
  let bestScore = loadBestScore();
  let speed = 290;
  let spawnTimer = 0;
  let ringTimer = 1.1;

  const plane = {
    x: 170,
    y: HEIGHT * 0.45,
    vy: 0,
    radius: 18,
    hull: 3,
    maxHull: 3,
    invuln: 0,
    propAngle: 0,
  };

  let obstacles = [];
  let pickups = [];
  let particles = [];
  let floatTexts = [];
  let bgClouds = createInitialClouds();

  bestEl.textContent = String(bestScore);

  function loadBestScore() {
    try {
      return Number(localStorage.getItem(STORAGE_KEY)) || 0;
    } catch {
      return 0;
    }
  }

  function saveBestScore(value) {
    try {
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }

  function ensureAudio() {
    if (muted) return null;
    if (!audioCtx) {
      const AudioContextRef = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextRef) return null;
      audioCtx = new AudioContextRef();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "sine", gainVal = 0.08, endFreq = null) {
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function createInitialClouds() {
    const items = [];
    for (let i = 0; i < 8; i++) {
      items.push({
        x: Math.random() * WIDTH,
        y: 45 + Math.random() * (HEIGHT * 0.58),
        scale: 0.6 + Math.random() * 0.9,
        speedFactor: 0.16 + Math.random() * 0.24,
      });
    }
    return items;
  }

  function resetGame() {
    score = 0;
    distance = 0;
    speed = 295;
    spawnTimer = 0.6;
    ringTimer = 1.0;

    plane.y = HEIGHT * 0.45;
    plane.vy = 0;
    plane.hull = plane.maxHull;
    plane.invuln = 0;

    obstacles = [];
    pickups = [];
    particles = [];
    floatTexts = [];
    updateHud();
  }

  function startGame() {
    ensureAudio();
    resetGame();
    state = "playing";
    startOverlay.classList.add("hidden");
    pauseOverlay.classList.add("hidden");
    gameoverOverlay.classList.add("hidden");
    pauseBtn.textContent = "Pause";
    playTone(360, 0.16, "triangle", 0.09, 540);
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused";
      pauseOverlay.classList.remove("hidden");
      pauseBtn.textContent = "Resume";
    } else if (state === "paused") {
      state = "playing";
      pauseOverlay.classList.add("hidden");
      pauseBtn.textContent = "Pause";
      lastTime = performance.now();
    }
  }

  function endGame() {
    state = "gameover";
    const totalScore = Math.floor(score);
    if (totalScore > bestScore) {
      bestScore = totalScore;
      saveBestScore(bestScore);
    }
    updateHud();
    finalScoreEl.textContent = String(totalScore);
    finalDistEl.textContent = `${Math.floor(distance)} m`;
    finalBestEl.textContent = String(bestScore);
    gameoverOverlay.classList.remove("hidden");
    playTone(190, 0.35, "sawtooth", 0.09, 75);
  }

  function updateHud() {
    scoreEl.textContent = String(Math.floor(score));
    distEl.textContent = `${Math.floor(distance)} m`;
    bestEl.textContent = String(bestScore);
    hullEl.textContent = "♥".repeat(plane.hull) + "♡".repeat(plane.maxHull - plane.hull);
  }

  function spawnObstacle() {
    const isBalloon = Math.random() < 0.42;
    if (isBalloon) {
      const r = 24 + Math.random() * 10;
      obstacles.push({
        kind: "balloon",
        x: WIDTH + 60,
        baseY: 90 + Math.random() * (HEIGHT - 200),
        y: 0,
        radius: r,
        phase: Math.random() * Math.PI * 2,
        amp: 20 + Math.random() * 24,
        color: Math.random() < 0.5 ? "#ef4444" : "#8b5cf6",
      });
    } else {
      const r = 30 + Math.random() * 16;
      obstacles.push({
        kind: "storm",
        x: WIDTH + 70,
        y: 65 + Math.random() * (HEIGHT - 160),
        radius: r,
      });
    }
  }

  function spawnPickup() {
    const needsRepair = plane.hull < plane.maxHull && Math.random() < 0.25;
    pickups.push({
      kind: needsRepair ? "repair" : "ring",
      x: WIDTH + 50,
      y: 80 + Math.random() * (HEIGHT - 170),
      radius: needsRepair ? 16 : 20,
      spin: 0,
    });
  }

  function addBurst(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 60 + Math.random() * 140;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 0.45 + Math.random() * 0.25,
        maxLife: 0.7,
        size: 2.5 + Math.random() * 3,
        color,
      });
    }
  }

  function update(dt) {
    // Speed scales gently with distance
    speed = Math.min(540, 295 + distance * 0.055);
    distance += (speed * dt) / 10;
    score += dt * 8;

    // Plane vertical flight physics
    const gravity = 760;
    const thrust = -1680;
    const extraDive = input.dive ? 520 : 0;

    if (input.climb) {
      plane.vy += (thrust + gravity) * dt;
    } else {
      plane.vy += (gravity + extraDive) * dt;
    }

    plane.vy = Math.max(-390, Math.min(430, plane.vy));
    plane.y += plane.vy * dt;
    plane.propAngle += dt * 28;
    if (plane.invuln > 0) plane.invuln = Math.max(0, plane.invuln - dt);

    // Keep plane within sky boundaries (gentle bounce/damage on ground or ceiling scrape)
    if (plane.y < 28) {
      plane.y = 28;
      plane.vy = Math.max(0, plane.vy * 0.3);
    } else if (plane.y > HEIGHT - 52) {
      plane.y = HEIGHT - 52;
      plane.vy = -140;
      damagePlane();
    }

    // Engine trail particles
    if (Math.random() < 0.75) {
      particles.push({
        x: plane.x - 24,
        y: plane.y + 3,
        vx: -speed * 0.35,
        vy: (Math.random() - 0.5) * 24,
        life: 0.35,
        maxLife: 0.35,
        size: input.climb ? 4.5 : 3,
        color: input.climb ? "#fbbf24" : "rgba(255,255,255,0.65)",
      });
    }

    // Background clouds
    for (const cloud of bgClouds) {
      cloud.x -= speed * cloud.speedFactor * dt;
      if (cloud.x < -120) {
        cloud.x = WIDTH + 110;
        cloud.y = 40 + Math.random() * (HEIGHT * 0.58);
      }
    }

    // Spawners
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnObstacle();
      const baseGap = Math.max(0.72, 1.45 - distance * 0.00022);
      spawnTimer = baseGap + Math.random() * 0.55;
    }

    ringTimer -= dt;
    if (ringTimer <= 0) {
      spawnPickup();
      ringTimer = 1.6 + Math.random() * 1.1;
    }

    // Update obstacles and check collisions
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const ob = obstacles[i];
      ob.x -= speed * dt;
      if (ob.kind === "balloon") {
        ob.phase += dt * 2.1;
        ob.y = ob.baseY + Math.sin(ob.phase) * ob.amp;
      }

      const dx = plane.x - ob.x;
      const dy = plane.y - ob.y;
      const hitDist = plane.radius + ob.radius * 0.78;
      if (dx * dx + dy * dy < hitDist * hitDist) {
        damagePlane();
        addBurst(ob.x, ob.y, "#f87171", 14);
        obstacles.splice(i, 1);
        continue;
      }

      if (ob.x < -100) obstacles.splice(i, 1);
    }

    // Update pickups
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.x -= speed * dt;
      p.spin += dt * 4;

      const dx = plane.x - p.x;
      const dy = plane.y - p.y;
      const hitDist = plane.radius + p.radius + 4;
      if (dx * dx + dy * dy < hitDist * hitDist) {
        if (p.kind === "ring") {
          score += 25;
          addBurst(p.x, p.y, "#fbbf24", 14);
          floatTexts.push({ x: p.x, y: p.y - 10, text: "+25", color: "#fde047", life: 0.75 });
          playTone(620, 0.14, "sine", 0.09, 920);
        } else {
          plane.hull = Math.min(plane.maxHull, plane.hull + 1);
          addBurst(p.x, p.y, "#34d399", 14);
          floatTexts.push({ x: p.x, y: p.y - 10, text: "+1 Hull", color: "#6ee7b7", life: 0.85 });
          playTone(460, 0.18, "triangle", 0.09, 760);
        }
        pickups.splice(i, 1);
        continue;
      }

      if (p.x < -80) pickups.splice(i, 1);
    }

    // Update particles & floating text
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const ft = floatTexts[i];
      ft.y -= 38 * dt;
      ft.life -= dt;
      if (ft.life <= 0) floatTexts.splice(i, 1);
    }

    updateHud();
  }

  function damagePlane() {
    if (plane.invuln > 0) return;
    plane.hull -= 1;
    plane.invuln = 1.3;
    addBurst(plane.x, plane.y, "#f87171", 16);
    playTone(170, 0.2, "sawtooth", 0.08, 95);
    if (plane.hull <= 0) {
      endGame();
    }
  }

  function drawSky() {
    // Smooth sky cycle every ~1500m
    const cycle = (distance % 1600) / 1600;
    const isSunset = cycle > 0.45 && cycle < 0.82;
    const topColor = isSunset ? "#1e2948" : "#1d4e78";
    const midColor = isSunset ? "#b45345" : "#4b90b8";
    const lowColor = isSunset ? "#f59e56" : "#bae6fd";

    const grad = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    grad.addColorStop(0, topColor);
    grad.addColorStop(0.6, midColor);
    grad.addColorStop(1, lowColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Sun disc
    ctx.save();
    ctx.fillStyle = isSunset ? "rgba(255, 214, 130, 0.85)" : "rgba(255, 249, 214, 0.9)";
    ctx.beginPath();
    ctx.arc(WIDTH * 0.78, isSunset ? HEIGHT * 0.56 : HEIGHT * 0.22, 42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Soft background clouds
    for (const c of bgClouds) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(c.scale, c.scale);
      ctx.fillStyle = "rgba(255, 255, 255, 0.36)";
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.arc(24, -6, 26, 0, Math.PI * 2);
      ctx.arc(52, 0, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Distant scrolling mountain ridge
    const offset = (distance * 1.4) % 240;
    ctx.fillStyle = isSunset ? "#222436" : "#1f3e4d";
    ctx.beginPath();
    ctx.moveTo(0, HEIGHT);
    for (let x = -240; x <= WIDTH + 240; x += 120) {
      const peakY = HEIGHT - 72 - ((Math.abs(Math.sin(x * 0.017)) * 45) | 0);
      ctx.lineTo(x - offset, peakY);
    }
    ctx.lineTo(WIDTH, HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Foreground ground strip
    ctx.fillStyle = "#122624";
    ctx.fillRect(0, HEIGHT - 28, WIDTH, 28);
  }

  function drawObstacles() {
    for (const ob of obstacles) {
      ctx.save();
      ctx.translate(ob.x, ob.y);

      if (ob.kind === "storm") {
        ctx.fillStyle = "#334155";
        ctx.beginPath();
        ctx.arc(-ob.radius * 0.4, 4, ob.radius * 0.62, 0, Math.PI * 2);
        ctx.arc(ob.radius * 0.38, 6, ob.radius * 0.58, 0, Math.PI * 2);
        ctx.arc(0, -ob.radius * 0.25, ob.radius * 0.72, 0, Math.PI * 2);
        ctx.fill();

        // Subtle lightning accent
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(-4, 4);
        ctx.lineTo(-10, 16);
        ctx.lineTo(0, 16);
        ctx.lineTo(-6, 28);
        ctx.stroke();
      } else {
        // Hot-air balloon
        ctx.fillStyle = ob.color;
        ctx.beginPath();
        ctx.arc(0, -6, ob.radius * 0.88, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "rgba(255,255,255,0.28)";
        ctx.beginPath();
        ctx.ellipse(0, -6, ob.radius * 0.36, ob.radius * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-8, ob.radius * 0.68);
        ctx.lineTo(-5, ob.radius * 1.1);
        ctx.moveTo(8, ob.radius * 0.68);
        ctx.lineTo(5, ob.radius * 1.1);
        ctx.stroke();

        ctx.fillStyle = "#92400e";
        ctx.fillRect(-8, ob.radius * 1.08, 16, 10);
      }
      ctx.restore();
    }
  }

  function drawPickups() {
    for (const p of pickups) {
      ctx.save();
      ctx.translate(p.x, p.y);
      if (p.kind === "ring") {
        const rx = Math.max(5, Math.abs(Math.cos(p.spin)) * p.radius);
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, p.radius, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#10b981";
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(-3, -9, 6, 18);
        ctx.fillRect(-9, -3, 18, 6);
      }
      ctx.restore();
    }
  }

  function drawPlane() {
    if (plane.invuln > 0 && Math.floor(plane.invuln * 14) % 2 === 0) return;

    const tilt = Math.max(-0.42, Math.min(0.45, plane.vy * 0.0011));
    ctx.save();
    ctx.translate(plane.x, plane.y);
    ctx.rotate(tilt);

    // Tail fin
    ctx.fillStyle = "#ea580c";
    ctx.beginPath();
    ctx.moveTo(-24, 0);
    ctx.lineTo(-32, -14);
    ctx.lineTo(-16, -2);
    ctx.closePath();
    ctx.fill();

    // Fuselage
    ctx.fillStyle = "#f8fafc";
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Orange stripe
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(-16, -2, 34, 4);

    // Cockpit window
    ctx.fillStyle = "#0ea5e9";
    ctx.beginPath();
    ctx.ellipse(7, -4, 9, 5, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    // Wing
    ctx.fillStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.moveTo(-6, 3);
    ctx.lineTo(10, 3);
    ctx.lineTo(-4, 15);
    ctx.lineTo(-12, 15);
    ctx.closePath();
    ctx.fill();

    // Spinning propeller
    const propHeight = Math.sin(plane.propAngle) * 16;
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(27, -propHeight);
    ctx.lineTo(27, propHeight);
    ctx.stroke();

    ctx.restore();
  }

  function drawParticlesAndText() {
    for (const pt of particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.font = "bold 16px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    for (const ft of floatTexts) {
      ctx.globalAlpha = Math.max(0, ft.life);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  function render(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (state === "playing") {
      update(dt);
    } else if (state === "start") {
      plane.propAngle += dt * 14;
      plane.y = HEIGHT * 0.45 + Math.sin(now * 0.003) * 10;
    }

    drawSky();
    drawPickups();
    drawObstacles();
    drawParticlesAndText();
    drawPlane();

    requestAnimationFrame(render);
  }

  // Input handlers
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      e.preventDefault();
      if (state === "start" || state === "gameover") {
        if (!e.repeat) startGame();
      } else {
        input.climb = true;
      }
    } else if (e.code === "ArrowDown" || e.code === "KeyS") {
      input.dive = true;
    } else if (e.code === "KeyP" && !e.repeat) {
      if (state === "playing" || state === "paused") togglePause();
    } else if (e.code === "KeyM" && !e.repeat) {
      toggleMute();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      input.climb = false;
    } else if (e.code === "ArrowDown" || e.code === "KeyS") {
      input.dive = false;
    }
  });

  canvas.addEventListener("pointerdown", () => {
    if (state === "playing") {
      ensureAudio();
      input.climb = true;
    }
  });

  window.addEventListener("pointerup", () => {
    input.climb = false;
  });

  window.addEventListener("pointercancel", () => {
    input.climb = false;
  });

  window.addEventListener("blur", () => {
    input.climb = false;
    input.dive = false;
  });

  function toggleMute() {
    muted = !muted;
    muteBtn.textContent = muted ? "Sound: Off" : "Sound: On";
  }

  startBtn.addEventListener("click", startGame);
  resumeBtn.addEventListener("click", togglePause);
  restartBtn.addEventListener("click", startGame);
  pauseBtn.addEventListener("click", togglePause);
  muteBtn.addEventListener("click", toggleMute);

  lastTime = performance.now();
  requestAnimationFrame(render);
})();
