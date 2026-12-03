(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const WIDTH = canvas.width;
  const HEIGHT = canvas.height;
  const ui = {
    hearts: document.getElementById("hearts"),
    score: document.getElementById("score"),
    bestScore: document.getElementById("best-score"),
    phase: document.getElementById("phase"),
    bpm: document.getElementById("bpm"),
    fogFill: document.getElementById("fog-meter-fill"),
    fogCaption: document.getElementById("fog-caption"),
    beatLight: document.getElementById("beat-light"),
    overlay: document.getElementById("game-overlay"),
    overlayTitle: document.getElementById("overlay-title"),
    overlayEyebrow: document.getElementById("overlay-eyebrow"),
    overlayCopy: document.getElementById("overlay-copy"),
    startButton: document.getElementById("start-button"),
    objective: document.getElementById("objective-text"),
    toast: document.getElementById("level-toast"),
    soundButton: document.getElementById("sound-toggle"),
    soundIcon: document.getElementById("sound-icon"),
    pauseButton: document.getElementById("pause-toggle")
  };

  const player = { x: 54, y: 490, w: 25, h: 38, vx: 0, vy: 0, grounded: false, facing: 1, invulnerable: 0 };
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const keys = new Set();
  const keyboardKeys = new Set();
  const activePointers = new Map();
  const particles = [];
  let platforms = [];
  let glass = [];
  let hazards = [];
  let phase = 1;
  let score = 0;
  let bestScore = loadBestScore();
  let health = 3;
  let bpm = 92;
  let preferredBpm = 92;
  let fog = 0.12;
  let elapsed = 0;
  let beatTime = 0;
  let beatLit = 0;
  let lastBeat = -1;
  let started = false;
  let paused = false;
  let finished = false;
  let won = false;
  let swingAngle = 0;
  let swingCooldown = 0;
  let shake = 0;
  let lastFrame = 0;
  let toastTimer = 0;
  let soundEnabled = true;
  let audioContext = null;
  let ambience = null;
  let lastLandScore = 0;
  let pauseFocusTarget = null;

  const anchor = { x: 488, y: 125, length: 155 };
  const exit = { x: 884, y: 476 };
  const bestScoreKey = "emberbeat-best-score";

  function makeLevel() {
    const speed = 1 + (phase - 1) * 0.36;
    platforms = [
      { x: 0, y: 560, w: 960, h: 40, kind: "ground" },
      { x: 130, y: 480, w: 135, h: 17, kind: "stone" },
      { x: 319, y: 408, w: 137, h: 17, kind: "stone" },
      { x: 535, y: 342, w: 132, h: 17, kind: "stone" },
      { x: 737, y: 427, w: 129, h: 17, kind: "stone" },
      { x: 833, y: 511, w: 127, h: 17, kind: "stone" },
      { x: 466, y: 455, w: 72, h: 15, kind: "falling", fallTimer: 0, dropping: false },
      { x: 398, y: 500, w: 106, h: 15, kind: "moving", baseX: 398, baseY: 500, range: 48, speed: .85 * speed, offset: .8 },
      { x: 650, y: 485, w: 90, h: 15, kind: "moving", baseX: 650, baseY: 485, range: 45, speed: .65 * speed, offset: 2.4, vertical: true }
    ];
    glass = [
      { x: 277, y: 502, w: 20, h: 58, broken: false, timer: 0 },
      { x: 690, y: 369, w: 19, h: 58, broken: false, timer: 0 },
      { x: 814, y: 452, w: 19, h: 59, broken: false, timer: 0 }
    ];
    hazards = [
      { x: 290, y: 546, w: 44, h: 14 },
      { x: 595, y: 546, w: 44, h: 14 },
      { x: 690, y: 546, w: 46, h: 14 }
    ];
    player.x = phase === 1 ? 54 : 62;
    player.y = 490;
    player.vx = 0;
    player.vy = 0;
    player.invulnerable = 0;
    lastLandScore = 0;
  }

  function resizeCanvas() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== WIDTH * ratio || canvas.height !== HEIGHT * ratio) {
      canvas.width = WIDTH * ratio;
      canvas.height = HEIGHT * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
  }

  function startAudio() {
    if (!soundEnabled || audioContext) return;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    audioContext = new AudioCtor();
    const master = audioContext.createGain();
    master.gain.value = 0.08;
    master.connect(audioContext.destination);
    ambience = audioContext.createOscillator();
    const filter = audioContext.createBiquadFilter();
    const gain = audioContext.createGain();
    ambience.type = "sine";
    ambience.frequency.value = 54;
    filter.type = "lowpass";
    filter.frequency.value = 180;
    gain.gain.value = 0.18;
    ambience.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    ambience.start();
    audioContext.masterGain = master;
  }

  function tone(frequency, duration = .08, type = "sine", volume = .22) {
    if (!soundEnabled) return;
    startAudio();
    if (!audioContext) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, audioContext.currentTime);
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.masterGain);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  }

  function loadBestScore() {
    try {
      const savedScore = Number(window.localStorage.getItem("emberbeat-best-score"));
      return Number.isSafeInteger(savedScore) && savedScore >= 0 ? savedScore : 0;
    } catch (error) {
      console.warn("Unable to load the saved best score.", error);
      return 0;
    }
  }

  function saveBestScore() {
    try {
      window.localStorage.setItem(bestScoreKey, String(bestScore));
    } catch (error) {
      console.warn("Unable to save the best score.", error);
    }
  }

  window.addEventListener("storage", event => {
    if (event.key !== bestScoreKey || event.newValue === null) return;
    const updatedBest = Number(event.newValue);
    if (Number.isSafeInteger(updatedBest) && updatedBest > bestScore) {
      bestScore = updatedBest;
      updateHud();
    }
  });

  function updateHud() {
    if (score > bestScore) {
      bestScore = score;
      saveBestScore();
    }
    ui.hearts.innerHTML = Array.from({ length: 3 }, (_, i) =>
      `<span class="${i >= health ? "heart-lost" : ""}" aria-hidden="true">${i < health ? "\u2665" : "\u2661"}</span>`).join("");
    ui.hearts.setAttribute("aria-label", `${health} ${health === 1 ? "health" : "health points"}`);
    ui.score.textContent = String(score).padStart(5, "0");
    ui.bestScore.textContent = String(bestScore).padStart(5, "0");
    ui.phase.innerHTML = `${String(phase).padStart(2, "0")} <span>/ 03</span>`;
    ui.bpm.textContent = bpm;
    ui.fogFill.style.width = `${Math.round(fog * 100)}%`;
    ui.fogCaption.textContent = fog < .3 ? "CLEAR" : fog < .58 ? "MISTY" : "DENSE";
    ui.objective.innerHTML = `OBJECTIVE <b>${phase === 3 ? "Make it to the final exit" : "Reach the glowing exit marker"}</b>`;
  }

  function showToast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add("show");
    toastTimer = 1.8;
  }

  function startGame() {
    if (paused) {
      resumeGame();
      return;
    }
    if (finished) {
      phase = 1;
      score = 0;
      health = 3;
      bpm = preferredBpm;
      fog = .12;
      elapsed = 0;
      beatTime = 0;
      beatLit = 0;
      lastBeat = -1;
      finished = false;
      paused = false;
      won = false;
      swingCooldown = 0;
      shake = 0;
      toastTimer = 0;
      particles.length = 0;
      keys.clear();
      keyboardKeys.clear();
      activePointers.clear();
      ui.toast.classList.remove("show");
      makeLevel();
      updateHud();
    }
    started = true;
    ui.pauseButton.hidden = false;
    ui.overlay.classList.add("is-hidden");
    startAudio();
    tone(440, .12, "triangle", .16);
  }

  function pauseGame() {
    if (!started || finished || paused) return;
    pauseFocusTarget = document.activeElement instanceof HTMLElement ? document.activeElement : ui.pauseButton;
    paused = true;
    keys.clear();
    keyboardKeys.clear();
    activePointers.clear();
    ui.pauseButton.textContent = "RESUME";
    ui.pauseButton.setAttribute("aria-label", "Resume game");
    ui.overlayEyebrow.textContent = "TAKE A BREATHER";
    ui.overlayTitle.innerHTML = "The beat<br><em>waits.</em>";
    ui.overlayCopy.textContent = "Your quarry run is paused. Resume when you are ready.";
    ui.startButton.textContent = "RESUME GAME";
    document.querySelector(".overlay-hint").textContent = "PRESS P OR ESC TO RESUME";
    ui.overlay.classList.remove("is-hidden");
    ui.startButton.focus();
  }

  function resumeGame() {
    if (!paused) return;
    paused = false;
    ui.pauseButton.textContent = "PAUSE";
    ui.pauseButton.setAttribute("aria-label", "Pause game");
    ui.overlay.classList.add("is-hidden");
    const focusTarget = pauseFocusTarget && pauseFocusTarget.isConnected ? pauseFocusTarget : ui.pauseButton;
    pauseFocusTarget = null;
    focusTarget.focus();
  }

  function showEndScreen(isWin) {
    finished = true;
    won = isWin;
    started = false;
    ui.pauseButton.hidden = true;
    ui.overlay.classList.remove("is-hidden");
    ui.overlayEyebrow.textContent = isWin ? "QUARRY CONQUERED" : "THE QUARRY CLAIMS ANOTHER";
    ui.overlayTitle.innerHTML = isWin ? "A perfect<br><em>cadence.</em>" : "The beat<br><em>goes on.</em>";
    ui.overlayCopy.textContent = isWin
      ? `You found your footing through all three depths. Final score: ${String(score).padStart(5, "0")}.`
      : `You made it to depth ${phase}. Catch your breath, then take another run at the quarry.`;
    ui.startButton.innerHTML = `PLAY AGAIN <span aria-hidden="true">\u2197</span>`;
    document.querySelector(".overlay-hint").textContent = "PRESS ENTER TO TRY AGAIN";
  }

  function nextLevel() {
    if (phase >= 3) {
      showEndScreen(true);
      return;
    }
    phase += 1;
    bpm = Math.min(148, bpm + 8);
    fog = Math.min(.68, fog + .16);
    makeLevel();
    updateHud();
    showToast(`DEPTH ${String(phase).padStart(2, "0")} \u2014 THE QUARRY DEEPENS`);
    tone(660, .15, "triangle", .18);
  }

  function damage() {
    if (player.invulnerable > 0) return;
    health -= 1;
    player.invulnerable = 1.6;
    player.vx = -player.facing * 4;
    player.vy = -5;
    shake = reducedMotion.matches ? 0 : 10;
    updateHud();
    tone(100, .25, "sawtooth", .3);
    burst(player.x + player.w / 2, player.y + player.h / 2, "#ff684d", 14);
    if (health <= 0) showEndScreen(false);
    else showToast("WATCH YOUR STEP");
  }

  function swingPendulum() {
    if (!started || paused || swingCooldown > 0) return;
    const weight = getWeight();
    const playerX = player.x + player.w / 2;
    const playerY = player.y + player.h / 2;
    const nearWeight = Math.hypot(playerX - weight.x, playerY - weight.y) < 112;
    const nearAnchor = Math.abs(playerX - anchor.x) < 90 && player.y > 320 && player.y < 530;
    if (!nearWeight && !nearAnchor) {
      showToast("GET CLOSER TO THE PENDULUM");
      return;
    }
    swingCooldown = 1.1;
    const direction = playerX < anchor.x ? 1 : -1;
    player.vx += direction * 4.5;
    player.vy = Math.min(player.vy, -8.5);
    score += 40;
    updateHud();
    tone(250, .17, "triangle", .27);
    burst(weight.x, weight.y, "#ffc16b", 9);
    showToast("PENDULUM BOOST +40");
  }

  function getWeight() {
    return {
      x: anchor.x + Math.sin(swingAngle) * anchor.length,
      y: anchor.y + Math.cos(swingAngle) * anchor.length
    };
  }

  function burst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (1 + Math.random() * 4) * 60;
      particles.push({
        x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 1,
        life: .45 + Math.random() * .55, maxLife: .9, size: 2 + Math.random() * 4, color
      });
    }
  }

  function shatter(barrier) {
    barrier.broken = true;
    for (let i = 0; i < 13; i++) {
      particles.push({
        x: barrier.x + Math.random() * barrier.w,
        y: barrier.y + Math.random() * barrier.h,
        vx: (Math.random() - .5) * 360,
        vy: (-Math.random() * 4 - .5) * 60,
        life: .5 + Math.random() * .5,
        maxLife: 1,
        size: 3 + Math.random() * 6,
        color: Math.random() > .5 ? "#9de9e1" : "#d4fff0"
      });
    }
    score += 15;
    updateHud();
    tone(720, .12, "triangle", .18);
  }

  function update(dt) {
    if (paused) return;
    elapsed += dt;
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) ui.toast.classList.remove("show");
    }
    if (beatLit > 0) beatLit -= dt;
    if (swingCooldown > 0) swingCooldown -= dt;
    if (player.invulnerable > 0) player.invulnerable -= dt;
    if (shake > 0) shake = Math.max(0, shake - dt * 30);

    const beatLength = 60 / bpm;
    beatTime += dt;
    if (beatTime >= beatLength) {
      beatTime %= beatLength;
      beatLit = .16;
      lastBeat = elapsed;
      tone(phase === 1 ? 880 : 960, .035, "sine", .055);
    }
    ui.beatLight.classList.toggle("on", beatLit > 0);
    swingAngle = Math.sin(elapsed * (1.45 + phase * .12)) * .72;

    if (!started || finished) {
      updateParticles(dt);
      return;
    }

    const direction = (keys.has("ArrowRight") || keys.has("KeyD") ? 1 : 0) -
      (keys.has("ArrowLeft") || keys.has("KeyA") ? 1 : 0);
    const previousPlayerX = player.x;
    if (direction) {
      player.vx += direction * 34 * dt;
      player.facing = direction;
    } else {
      player.vx *= Math.pow(.001, dt);
    }
    player.vx = Math.max(-4.3, Math.min(4.3, player.vx));
    player.x += player.vx;
    player.x = Math.max(0, Math.min(WIDTH - player.w, player.x));
    let previousBottom = player.y + player.h;
    const wasGrounded = player.grounded;
    player.vy += 24 * dt;
    player.vy = Math.min(player.vy, 14);
    player.y += player.vy;
    player.grounded = false;

    for (const platform of platforms) {
      if (platform.gone) continue;
      const previousPlatformX = platform.x;
      const previousPlatformY = platform.y;
      if (platform.kind === "moving") {
        const t = elapsed * platform.speed + platform.offset;
        if (platform.vertical) {
          platform.y = platform.baseY + Math.sin(t) * 27;
          platform.x = platform.baseX;
        } else {
          platform.x = platform.baseX + Math.sin(t) * platform.range;
        }
        const wasRiding = wasGrounded &&
          previousBottom >= previousPlatformY - 2 && previousBottom <= previousPlatformY + 5 &&
          previousPlayerX + player.w > previousPlatformX && previousPlayerX < previousPlatformX + platform.w;
        if (wasRiding) {
          player.x += platform.x - previousPlatformX;
          player.y += platform.y - previousPlatformY;
          previousBottom += platform.y - previousPlatformY;
        }
      }
      if (platform.kind === "falling" && platform.dropping) {
        platform.y += 175 * dt;
        if (platform.y > HEIGHT + 20) {
          platform.gone = true;
          continue;
        }
      }
      const overlapsX = player.x + player.w > platform.x && player.x < platform.x + platform.w;
      if (player.vy >= 0 && overlapsX && previousBottom <= platform.y + 5 && player.y + player.h >= platform.y) {
        player.y = platform.y - player.h;
        player.vy = 0;
        player.grounded = true;
        if (platform.kind === "falling") {
          platform.fallTimer += dt;
          if (platform.fallTimer > .65) platform.dropping = true;
        }
        if (!wasGrounded && elapsed - lastLandScore > .5) {
          const beatDistance = Math.min(beatTime, beatLength - beatTime);
          if (beatDistance < .12) {
            score += 25;
            lastLandScore = elapsed;
            updateHud();
            showToast("ON BEAT +25");
            tone(520, .1, "triangle", .2);
          }
        }
      }
    }

    for (const barrier of glass) {
      if (!barrier.broken && intersects(player, barrier)) shatter(barrier);
    }
    for (const hazard of hazards) {
      if (intersects(player, hazard)) {
        damage();
        break;
      }
    }
    if (finished) return;

    const weight = getWeight();
    if (Math.hypot(player.x + player.w / 2 - weight.x, player.y + player.h / 2 - weight.y) < 23) damage();
    if (finished) return;

    if (player.y > HEIGHT + 60) {
      damage();
      if (finished) return;
      player.x = Math.max(25, player.x - 75);
      player.y = 440;
      player.vy = -3;
    }

    if (player.x + player.w > exit.x - 17 && player.y + player.h > exit.y - 20 && player.y < exit.y + 55) {
      score += 150;
      updateHud();
      nextLevel();
    }

    for (const barrier of glass) barrier.timer += dt;
    updateParticles(dt);
  }

  function intersects(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 600 * dt;
      if (p.life <= 0) particles.splice(i, 1);
    }
  }

  function drawBackground() {
    const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, "#252326");
    sky.addColorStop(.48, "#44312d");
    sky.addColorStop(1, "#171918");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const glow = ctx.createRadialGradient(492, 338, 10, 492, 338, 390);
    glow.addColorStop(0, "rgba(255,111,58,.28)");
    glow.addColorStop(.55, "rgba(159,64,43,.13)");
    glow.addColorStop(1, "rgba(30,20,20,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    drawRidge("#292526", 0, 260, 74);
    drawRidge("#332927", 1, 323, 48);
    drawRidge("#242725", 2, 382, 34);

    for (let i = 0; i < 34; i++) {
      const x = (i * 197 + 70) % WIDTH;
      const y = 110 + (i * 89) % 390;
      const flicker = .45 + Math.sin(elapsed * 2 + i) * .3;
      ctx.fillStyle = `rgba(255,${90 + (i % 3) * 30},55,${flicker * .45})`;
      ctx.beginPath();
      ctx.arc(x, y, i % 4 === 0 ? 2 : 1, 0, Math.PI * 2);
      ctx.fill();
    }

    const fogAlpha = Math.min(.57, fog * .62);
    if (fogAlpha > 0) {
      for (let i = 0; i < 5; i++) {
        const x = ((elapsed * (12 + i * 4) + i * 236) % (WIDTH + 280)) - 140;
        const y = 330 + i * 48 + Math.sin(elapsed * .4 + i) * 15;
        const gradient = ctx.createRadialGradient(x, y, 4, x, y, 230);
        gradient.addColorStop(0, `rgba(178,190,179,${fogAlpha * .22})`);
        gradient.addColorStop(1, "rgba(173,190,182,0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(x - 240, y - 100, 480, 200);
      }
    }
  }

  function drawRidge(color, seed, baseY, amplitude) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, HEIGHT);
    for (let x = 0; x <= WIDTH; x += 50) {
      const y = baseY - Math.abs(Math.sin((x + seed * 107) * .012)) * amplitude -
        Math.abs(Math.cos((x + seed * 23) * .027)) * amplitude * .38;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(WIDTH, HEIGHT);
    ctx.closePath();
    ctx.fill();
  }

  function drawPlatform(platform) {
    if (platform.gone) return;
    const { x, y, w, h } = platform;
    ctx.fillStyle = platform.kind === "ground" ? "#292d2a" : "#171d1d";
    ctx.fillRect(x, y, w, h);
    const top = ctx.createLinearGradient(0, y, 0, y + h);
    top.addColorStop(0, platform.kind === "ground" ? "#55534c" : platform.kind === "falling" ? "#d09266" : "#91b5aa");
    top.addColorStop(.12, platform.kind === "ground" ? "#343835" : platform.kind === "falling" ? "#634a3c" : "#405650");
    top.addColorStop(1, "#202624");
    ctx.fillStyle = top;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "rgba(207,239,222,.34)";
    ctx.fillRect(x + 2, y, w - 4, 2);
    if (platform.kind !== "ground") {
      ctx.fillStyle = "rgba(8,15,14,.45)";
      for (let i = 12; i < w - 7; i += 29) {
        ctx.beginPath();
        ctx.moveTo(x + i, y + 5);
        ctx.lineTo(x + i + 8, y + 7);
        ctx.lineTo(x + i + 3, y + 11);
        ctx.closePath();
        ctx.fill();
      }
      if (platform.kind === "moving") {
        ctx.fillStyle = "rgba(129,226,204,.18)";
        ctx.fillRect(x + 5, y + 4, w - 10, 1);
      }
      if (platform.kind === "falling") {
        ctx.strokeStyle = "rgba(40,23,17,.75)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 20, y + 4);
        ctx.lineTo(x + 29, y + 9);
        ctx.lineTo(x + 26, y + 14);
        ctx.moveTo(x + 29, y + 9);
        ctx.lineTo(x + 36, y + 5);
        ctx.stroke();
        if (platform.fallTimer > .25) {
          ctx.fillStyle = `rgba(255,111,72,${.35 + Math.sin(elapsed * 24) * .3})`;
          ctx.fillRect(x, y - 2, w, 2);
        }
      }
    }
  }

  function drawHazards() {
    for (const hazard of hazards) {
      const count = Math.floor(hazard.w / 11);
      for (let i = 0; i < count; i++) {
        const x = hazard.x + i * 11;
        ctx.fillStyle = "#b74b38";
        ctx.beginPath();
        ctx.moveTo(x, hazard.y + hazard.h);
        ctx.lineTo(x + 5.5, hazard.y);
        ctx.lineTo(x + 11, hazard.y + hazard.h);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "rgba(255,145,86,.65)";
        ctx.fillRect(x + 5, hazard.y + 7, 1, 5);
      }
    }
  }

  function drawGlass() {
    for (const barrier of glass) {
      if (barrier.broken) continue;
      ctx.save();
      ctx.shadowColor = "#8fffea";
      ctx.shadowBlur = 12;
      ctx.fillStyle = "rgba(135,226,216,.2)";
      ctx.fillRect(barrier.x, barrier.y, barrier.w, barrier.h);
      ctx.strokeStyle = "rgba(198,255,237,.82)";
      ctx.lineWidth = 1.3;
      ctx.strokeRect(barrier.x + .5, barrier.y + .5, barrier.w - 1, barrier.h - 1);
      ctx.beginPath();
      ctx.moveTo(barrier.x + 3, barrier.y + 5);
      ctx.lineTo(barrier.x + barrier.w - 4, barrier.y + barrier.h * .42);
      ctx.lineTo(barrier.x + 6, barrier.y + barrier.h * .69);
      ctx.lineTo(barrier.x + barrier.w - 3, barrier.y + barrier.h - 5);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawPendulum() {
    const weight = getWeight();
    ctx.fillStyle = "#706154";
    ctx.fillRect(anchor.x - 27, anchor.y - 13, 54, 13);
    ctx.fillStyle = "#bd9472";
    ctx.fillRect(anchor.x - 3, anchor.y - 5, 6, 8);
    ctx.strokeStyle = "rgba(227,204,174,.8)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(weight.x, weight.y);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,238,195,.5)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(anchor.x - 2, anchor.y);
    ctx.lineTo(weight.x - 2, weight.y);
    ctx.stroke();
    ctx.save();
    ctx.shadowColor = "#ff754c";
    ctx.shadowBlur = 22;
    const metal = ctx.createRadialGradient(weight.x - 7, weight.y - 9, 2, weight.x, weight.y, 22);
    metal.addColorStop(0, "#ffe0a4");
    metal.addColorStop(.35, "#e88651");
    metal.addColorStop(1, "#633d37");
    ctx.fillStyle = metal;
    ctx.beginPath();
    ctx.arc(weight.x, weight.y, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawExit() {
    const pulse = .65 + Math.sin(elapsed * 4) * .22;
    const cx = exit.x;
    const cy = exit.y;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = pulse;
    ctx.shadowColor = "#ff985d";
    ctx.shadowBlur = 24;
    ctx.strokeStyle = "#ffae6c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 18 + Math.sin(elapsed * 3) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ffd694";
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "rgba(255,193,131,.8)";
    ctx.font = "700 9px system-ui";
    ctx.textAlign = "center";
    ctx.fillText("EXIT", cx, cy - 29);
  }

  function drawPlayer() {
    const x = player.x;
    const y = player.y;
    const center = x + player.w / 2;
    if (player.invulnerable > 0 && Math.floor(elapsed * 15) % 2 === 0) return;
    ctx.save();
    ctx.translate(center, y + player.h / 2);
    ctx.scale(player.facing, 1);
    ctx.shadowColor = "rgba(255,118,76,.55)";
    ctx.shadowBlur = 12;
    ctx.fillStyle = "#ed7954";
    ctx.beginPath();
    ctx.roundRect(-9, -15, 18, 22, 6);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#e9c2a0";
    ctx.beginPath();
    ctx.arc(0, -19, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#362b29";
    ctx.fillRect(1, -21, 4, 2);
    ctx.fillStyle = "#d1b294";
    ctx.fillRect(-8, 8, 6, 10);
    ctx.fillRect(2, 8, 6, 10);
    ctx.fillStyle = "#292b28";
    ctx.fillRect(-9, 16, 8, 3);
    ctx.fillRect(1, 16, 8, 3);
    ctx.strokeStyle = "#d7a47d";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-7, -8);
    ctx.lineTo(-12, 1);
    ctx.stroke();
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    resizeCanvas();
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake);
    drawBackground();
    drawPendulum();
    drawExit();
    for (const platform of platforms) drawPlatform(platform);
    drawHazards();
    drawGlass();
    drawPlayer();
    drawParticles();
    ctx.restore();
  }

  function frame(timestamp) {
    const dt = Math.min((timestamp - (lastFrame || timestamp)) / 1000, .033);
    lastFrame = timestamp;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  function jump() {
    if (started && !paused && player.grounded) {
      player.vy = -9.5;
      player.grounded = false;
      tone(330, .07, "triangle", .16);
    }
  }

  window.addEventListener("keydown", event => {
    const controlled = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "BracketLeft", "BracketRight", "KeyA", "KeyD", "KeyW", "KeyE", "KeyP", "Escape", "Enter"];
    if (controlled.includes(event.code)) event.preventDefault();
    if (event.code === "KeyP" || event.code === "Escape") {
      if (!event.repeat) {
        if (paused) resumeGame();
        else pauseGame();
      }
      return;
    }
    if (!keys.has(event.code)) {
      if (event.code === "Space" || event.code === "ArrowUp" || event.code === "KeyW") jump();
      if (event.code === "KeyE") swingPendulum();
      if (event.code === "BracketLeft") setTempo(-4);
      if (event.code === "BracketRight") setTempo(4);
      if (event.code === "Enter" && !started) startGame();
    }
    keyboardKeys.add(event.code);
    keys.add(event.code);
  });
  window.addEventListener("keyup", event => {
    keyboardKeys.delete(event.code);
    if (![...activePointers.values()].includes(event.code)) keys.delete(event.code);
  });
  window.addEventListener("blur", () => {
    keys.clear();
    keyboardKeys.clear();
    activePointers.clear();
    pauseGame();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseGame();
  });

  function setTempo(change) {
    bpm = Math.max(60, Math.min(160, bpm + change));
    preferredBpm = bpm;
    saveSettings();
    updateHud();
    tone(420 + bpm * 2, .05, "sine", .1);
  }

  document.getElementById("tempo-down").addEventListener("click", () => setTempo(-4));
  document.getElementById("tempo-up").addEventListener("click", () => setTempo(4));
  ui.startButton.addEventListener("click", startGame);
  ui.pauseButton.addEventListener("click", () => {
    if (paused) resumeGame();
    else pauseGame();
  });
  ui.soundButton.addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    updateSoundButton();
    saveSettings();
    if (soundEnabled) startAudio();
    else if (audioContext?.masterGain) audioContext.masterGain.gain.setTargetAtTime(0, audioContext.currentTime, .05);
    if (soundEnabled && audioContext?.masterGain) audioContext.masterGain.gain.setTargetAtTime(.08, audioContext.currentTime, .05);
  });

  document.querySelectorAll("[data-control]").forEach(button => {
    const control = button.dataset.control;
    const code = control === "left" ? "ArrowLeft" : control === "right" ? "ArrowRight" : control === "jump" ? "Space" : "KeyE";
    const press = event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      if (control === "jump") jump();
      else if (control === "interact") swingPendulum();
      else {
        activePointers.set(event.pointerId, code);
        keys.add(code);
      }
    };
    const release = event => {
      event.preventDefault();
      const pressedCode = activePointers.get(event.pointerId);
      if (pressedCode) {
        activePointers.delete(event.pointerId);
        if (!keyboardKeys.has(pressedCode) && ![...activePointers.values()].includes(pressedCode)) keys.delete(pressedCode);
      }
    };
    button.addEventListener("pointerdown", press);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  });

  function loadSettings() {
    try {
      const settings = JSON.parse(window.localStorage.getItem("emberbeat-settings") || "{}");
      if (Number.isInteger(settings.bpm) && settings.bpm >= 60 && settings.bpm <= 160) {
        bpm = settings.bpm;
        preferredBpm = settings.bpm;
      }
      if (typeof settings.soundEnabled === "boolean") soundEnabled = settings.soundEnabled;
    } catch (error) {
      console.warn("Unable to load saved game settings.", error);
    }
  }

  function saveSettings() {
    try {
      window.localStorage.setItem("emberbeat-settings", JSON.stringify({ bpm: preferredBpm, soundEnabled }));
    } catch (error) {
      console.warn("Unable to save game settings.", error);
    }
  }

  function updateSoundButton() {
    ui.soundButton.setAttribute("aria-pressed", String(soundEnabled));
    ui.soundIcon.textContent = soundEnabled ? "\u25d6))" : "\u25d6\u00d7";
    ui.soundButton.lastChild.textContent = soundEnabled ? " SOUND ON" : " SOUND OFF";
  }

  loadSettings();
  updateSoundButton();
  makeLevel();
  updateHud();
  requestAnimationFrame(frame);
})();