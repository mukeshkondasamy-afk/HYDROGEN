(() => {
  const canvas = document.querySelector("#observatory");
  const ctx = canvas.getContext("2d");
  const offsetValue = document.querySelector("#offset-value");
  const alignmentLabel = document.querySelector("#alignment-label");
  const alignmentMeter = document.querySelector("#alignment-meter");
  const levelValue = document.querySelector("#level-value");
  const progressValue = document.querySelector("#progress-value");
  const scoreValue = document.querySelector("#score-value");
  const timerValue = document.querySelector("#timer-value");
  const hint = document.querySelector("#hint");
  const measureButton = document.querySelector("#measure-button");
  const resetButton = document.querySelector("#reset-button");
  const toast = document.querySelector("#toast");

  const MAX_LEVEL = 3;
  const TARGET_TOLERANCE = 32;
  const state = {
    width: 0,
    height: 0,
    dpr: 1,
    player: { x: 0, y: 0, speed: 220, invulnerable: 0 },
    hyposometerDevices: [],
    elevationTargets: [],
    sentries: [],
    solarShadows: [],
    timer: { remaining: 90, elapsed: 0 },
    score: 0,
    level: 1,
    progress: 0,
    phase: "playing",
    keys: new Set(),
    lastFrame: 0,
    uiElapsed: 0,
    toastTimeout: 0,
    pointerDown: false
  };

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const windowBounds = () => ({
    left: state.width * .39,
    top: state.height * .145,
    right: state.width * .83,
    bottom: state.height * .63
  });
  const activeTarget = () => state.elevationTargets[state.progress];
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const elevationAt = y => {
    const bounds = windowBounds();
    return 65 - clamp((y - bounds.top) / (bounds.bottom - bounds.top), 0, 1) * 55;
  };

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const oldBounds = state.width ? windowBounds() : null;
    const mapPoint = (point, key, min, max, bounds) => {
      const ratio = clamp((point[key] - oldBounds[min]) / (oldBounds[max] - oldBounds[min]), 0, 1);
      point[key] = bounds[min] + ratio * (bounds[max] - bounds[min]);
    };

    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.width = rect.width;
    state.height = rect.height;
    canvas.width = Math.round(rect.width * state.dpr);
    canvas.height = Math.round(rect.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);

    if (oldBounds) {
      const bounds = windowBounds();
      for (const point of [state.player, ...state.elevationTargets, ...state.sentries, ...state.solarShadows]) {
        mapPoint(point, "x", "left", "right", bounds);
        mapPoint(point, "y", "top", "bottom", bounds);
      }
      for (const sentry of state.sentries) {
        const base = { x: sentry.baseX, y: sentry.baseY };
        mapPoint(base, "x", "left", "right", bounds);
        mapPoint(base, "y", "top", "bottom", bounds);
        sentry.baseX = base.x;
        sentry.baseY = base.y;
      }
      for (const target of state.elevationTargets) target.elevation = elevationAt(target.y);
    } else {
      state.player.x = state.width * .60;
      state.player.y = state.height * .40;
    }
    render();
  }

  function makeTargets() {
    const bounds = windowBounds();
    const count = 3 + state.level - 1;
    state.elevationTargets = Array.from({ length: count }, (_, index) => {
      const xRatio = .15 + Math.random() * .70;
      const yRatio = .16 + Math.random() * .68;
      const x = bounds.left + (bounds.right - bounds.left) * xRatio;
      const y = bounds.top + (bounds.bottom - bounds.top) * yRatio;
      return { x, y, elevation: elevationAt(y), index };
    });
    state.progress = 0;
    state.player.x = bounds.left + (bounds.right - bounds.left) * .5;
    state.player.y = bounds.top + (bounds.bottom - bounds.top) * .5;
  }

  function makeLevelActors() {
    const bounds = windowBounds();
    if (!state.hyposometerDevices.length) {
      state.hyposometerDevices = [
        { name: "UMBRA", readings: 0, precision: 0 },
        { name: "PENUMBRA", readings: 0, precision: 0 },
        { name: "LIMB", readings: 0, precision: 0 }
      ];
    }
    state.sentries = Array.from({ length: state.level }, (_, index) => ({
      x: bounds.left + (bounds.right - bounds.left) * (.25 + index * .23),
      y: bounds.top + (bounds.bottom - bounds.top) * (.25 + (index % 2) * .38),
      baseX: bounds.left + (bounds.right - bounds.left) * (.25 + index * .23),
      baseY: bounds.top + (bounds.bottom - bounds.top) * (.25 + (index % 2) * .38),
      phase: index * 2.2,
      speed: .65 + state.level * .12,
      range: (bounds.right - bounds.left) * .11
    }));
    state.solarShadows = Array.from({ length: 2 + Math.floor(state.level / 2) }, (_, index) => ({
      x: bounds.left + (bounds.right - bounds.left) * (.2 + index * .28),
      y: bounds.top + (bounds.bottom - bounds.top) * (.24 + (index % 2) * .43),
      vx: (index % 2 ? -1 : 1) * (9 + state.level * 2),
      vy: (index % 2 ? 1 : -1) * 3,
      radius: 46 + (index % 2) * 17
    }));
  }

  function startLevel(level) {
    state.level = level;
    makeTargets();
    makeLevelActors();
    hint.textContent = `Calibrate ${state.elevationTargets.length} elevation targets. Avoid the moving sentries.`;
    updateHud();
  }

  function drawRoom() {
    const w = state.width;
    const h = state.height;
    const background = ctx.createLinearGradient(0, 0, w, h);
    background.addColorStop(0, "#111b26");
    background.addColorStop(.52, "#18232c");
    background.addColorStop(1, "#0b1119");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);

    const glow = ctx.createRadialGradient(w * .59, h * .38, 12, w * .59, h * .38, w * .56);
    glow.addColorStop(0, "rgba(90, 113, 121, .18)");
    glow.addColorStop(1, "rgba(8, 13, 20, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = "rgba(9, 14, 20, .58)";
    ctx.beginPath();
    ctx.moveTo(0, h * .20);
    ctx.quadraticCurveTo(w * .48, -h * .13, w, h * .13);
    ctx.lineTo(w, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(183, 151, 106, .12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h * .20);
    ctx.quadraticCurveTo(w * .48, -h * .13, w, h * .13);
    ctx.stroke();
    for (let i = 0; i < 9; i++) {
      const x = w * i / 8;
      ctx.beginPath();
      ctx.moveTo(x, h * .03);
      ctx.quadraticCurveTo(w * .49, h * .13, x, h * .20);
      ctx.strokeStyle = "rgba(196, 165, 119, .055)";
      ctx.stroke();
    }

    const floor = ctx.createLinearGradient(0, h * .75, 0, h);
    floor.addColorStop(0, "rgba(20, 26, 30, 0)");
    floor.addColorStop(1, "rgba(5, 9, 14, .9)");
    ctx.fillStyle = floor;
    ctx.fillRect(0, h * .72, w, h * .28);
  }

  function roundedRect(x, y, w, h, radius) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
  }

  function drawSolarShadows() {
    for (const shadow of state.solarShadows) {
      ctx.save();
      ctx.translate(shadow.x, shadow.y);
      ctx.rotate(-.16);
      const gradient = ctx.createRadialGradient(0, 0, 3, 0, 0, shadow.radius);
      gradient.addColorStop(0, "rgba(8, 13, 22, .58)");
      gradient.addColorStop(.52, "rgba(20, 27, 38, .3)");
      gradient.addColorStop(1, "rgba(20, 27, 38, 0)");
      ctx.scale(1.7, .62);
      ctx.beginPath();
      ctx.arc(0, 0, shadow.radius, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();
      ctx.restore();
    }
  }

  function drawTargets() {
    state.elevationTargets.forEach((target, index) => {
      const complete = index < state.progress;
      const current = index === state.progress && state.phase === "playing";
      const pulse = 1 + Math.sin(state.timer.elapsed * 3) * .08;
      ctx.save();
      ctx.translate(target.x, target.y);
      ctx.strokeStyle = complete ? "rgba(154, 189, 145, .72)" : current ? "#d9b979" : "rgba(201, 206, 201, .38)";
      ctx.fillStyle = complete ? "#a4c295" : current ? "#e4c47f" : "rgba(191, 200, 202, .58)";
      ctx.lineWidth = current ? 1.5 : 1;
      ctx.beginPath();
      ctx.arc(0, 0, current ? 13 * pulse : 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, complete ? 2 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (current) {
        ctx.beginPath();
        ctx.arc(0, 0, 25 * pulse, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(217, 185, 121, .28)";
        ctx.stroke();
        ctx.font = "9px 'DM Mono', monospace";
        ctx.letterSpacing = "1px";
        ctx.fillStyle = "#e7d8b8";
        ctx.fillText(`${target.elevation.toFixed(0)}° ALT`, 19, -14);
      }
      ctx.restore();
    });
  }

  function drawSentries() {
    for (const sentry of state.sentries) {
      const pulse = 1 + Math.sin(state.timer.elapsed * 5 + sentry.phase) * .18;
      ctx.beginPath();
      ctx.arc(sentry.x, sentry.y, 13 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(212, 131, 98, .10)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sentry.x, sentry.y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "#d18c6b";
      ctx.fill();
      ctx.strokeStyle = "rgba(222, 155, 117, .68)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sentry.x, sentry.y, 7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawPlayer() {
    if (state.player.invulnerable > 0 && Math.floor(state.timer.elapsed * 12) % 2) return;
    const alignment = activeTarget() ? distance(state.player, activeTarget()) : 100;
    const color = alignment <= TARGET_TOLERANCE ? "#d9bd7d" : "#b6c0bd";
    ctx.save();
    ctx.translate(state.player.x, state.player.y);
    ctx.strokeStyle = color;
    ctx.globalAlpha = .9;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.moveTo(-29, 0); ctx.lineTo(-9, 0);
    ctx.moveTo(9, 0); ctx.lineTo(29, 0);
    ctx.moveTo(0, -29); ctx.lineTo(0, -9);
    ctx.moveTo(0, 9); ctx.lineTo(0, 29);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }

  function drawSky() {
    const w = state.width;
    const h = state.height;
    const x = w * .37;
    const y = h * .12;
    const ww = w * .49;
    const wh = h * .57;
    const sky = ctx.createLinearGradient(x, y, x + ww, y + wh);
    sky.addColorStop(0, "#101c2b");
    sky.addColorStop(.5, "#19283a");
    sky.addColorStop(1, "#111c2c");
    roundedRect(x, y, ww, wh, 5);
    ctx.save();
    ctx.clip();
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, ww, wh);

    const horizon = ctx.createLinearGradient(0, y + wh * .69, 0, y + wh);
    horizon.addColorStop(0, "rgba(45, 59, 70, .12)");
    horizon.addColorStop(1, "rgba(8, 15, 23, .86)");
    ctx.fillStyle = horizon;
    ctx.fillRect(x, y + wh * .69, ww, wh * .31);
    ctx.beginPath();
    ctx.moveTo(x, y + wh * .82);
    ctx.lineTo(x + ww * .19, y + wh * .72);
    ctx.lineTo(x + ww * .33, y + wh * .80);
    ctx.lineTo(x + ww * .51, y + wh * .68);
    ctx.lineTo(x + ww * .72, y + wh * .81);
    ctx.lineTo(x + ww, y + wh * .71);
    ctx.lineTo(x + ww, y + wh);
    ctx.lineTo(x, y + wh);
    ctx.closePath();
    ctx.fillStyle = "rgba(8, 14, 21, .5)";
    ctx.fill();

    for (let i = 0; i < 70; i++) {
      const sx = x + ((i * 97 + 31) % 997) / 997 * ww;
      const sy = y + ((i * 61 + 17) % 613) / 613 * wh * .72;
      ctx.beginPath();
      ctx.arc(sx, sy, i % 9 === 0 ? 1.4 : .7, 0, Math.PI * 2);
      ctx.fillStyle = i % 4 === 0 ? "rgba(238, 219, 180, .85)" : "rgba(197, 211, 220, .66)";
      ctx.fill();
    }

    drawSolarShadows();
    drawEclipse();
    drawTargets();
    drawSentries();
    drawPlayer();
    ctx.restore();

    ctx.strokeStyle = "rgba(195, 164, 116, .52)";
    ctx.lineWidth = 2;
    roundedRect(x, y, ww, wh, 5);
    ctx.stroke();
    ctx.strokeStyle = "rgba(206, 184, 145, .11)";
    ctx.lineWidth = 8;
    roundedRect(x - 5, y - 5, ww + 10, wh + 10, 8);
    ctx.stroke();
    ctx.fillStyle = "rgba(201, 188, 162, .46)";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.letterSpacing = "2px";
    ctx.fillText("CELESTIAL WINDOW  ·  SECTOR IX", x + 15, y + wh - 13);
  }

  function drawEclipse() {
    const target = activeTarget();
    if (!target || state.phase !== "playing") return;
    const pulse = 1 + Math.sin(state.timer.elapsed * 2.4) * .025;
    const penumbra = ctx.createRadialGradient(target.x, target.y, 13, target.x, target.y, 55 * pulse);
    penumbra.addColorStop(0, "rgba(24, 34, 50, .92)");
    penumbra.addColorStop(.45, "rgba(31, 43, 62, .68)");
    penumbra.addColorStop(.72, "rgba(128, 139, 151, .18)");
    penumbra.addColorStop(1, "rgba(170, 182, 191, 0)");
    ctx.beginPath();
    ctx.arc(target.x, target.y, 55 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = penumbra;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(target.x, target.y, 21, 0, Math.PI * 2);
    ctx.fillStyle = "#141e2b";
    ctx.fill();
    ctx.strokeStyle = "rgba(220, 215, 198, .59)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(target.x - 4, target.y - 4, 23, -.8, 2.45);
    ctx.stroke();
  }

  function drawDevices() {
    const x = state.width * .055;
    const y = state.height * .36;
    const width = Math.min(205, state.width * .22);
    const height = 112;
    ctx.fillStyle = "rgba(12, 19, 25, .75)";
    ctx.strokeStyle = "rgba(195, 164, 116, .28)";
    ctx.lineWidth = 1;
    roundedRect(x, y, width, height, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#b69a6b";
    ctx.font = "8px 'DM Mono', monospace";
    ctx.letterSpacing = "1.2px";
    ctx.fillText("HYPOSOMETER ARRAY", x + 11, y + 17);
    state.hyposometerDevices.forEach((device, index) => {
      const rowY = y + 38 + index * 22;
      const active = index === state.progress % state.hyposometerDevices.length && state.phase === "playing";
      ctx.beginPath();
      ctx.arc(x + 14, rowY - 2, 3, 0, Math.PI * 2);
      ctx.fillStyle = active ? "#d6b879" : device.readings ? "#9db793" : "#586469";
      ctx.fill();
      ctx.fillStyle = "rgba(223, 224, 214, .78)";
      ctx.font = "8px 'DM Mono', monospace";
      ctx.fillText(device.name, x + 25, rowY + 1);
      ctx.fillStyle = "rgba(153, 159, 154, .7)";
      ctx.textAlign = "right";
      ctx.fillText(`${device.readings} READ`, x + width - 10, rowY + 1);
      ctx.textAlign = "left";
    });
  }

  function drawTelescope() {
    const w = state.width;
    const h = state.height;
    const scale = Math.min(w / 1440, h / 900);
    const x = w * .255;
    const y = h * .65;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-.25);
    const tube = ctx.createLinearGradient(-145 * scale, 0, 145 * scale, 0);
    tube.addColorStop(0, "#41413b");
    tube.addColorStop(.18, "#987b50");
    tube.addColorStop(.45, "#c3a371");
    tube.addColorStop(.74, "#796344");
    tube.addColorStop(1, "#343a3b");
    ctx.fillStyle = tube;
    roundedRect(-145 * scale, -28 * scale, 290 * scale, 56 * scale, 25 * scale);
    ctx.fill();
    ctx.strokeStyle = "rgba(231, 210, 170, .42)";
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();
    for (const bandX of [-112, -94, 92, 113]) {
      ctx.fillStyle = "#453d30";
      ctx.fillRect(bandX * scale, -31 * scale, 7 * scale, 62 * scale);
      ctx.fillStyle = "rgba(226, 200, 154, .48)";
      ctx.fillRect((bandX + 6) * scale, -29 * scale, 2 * scale, 58 * scale);
    }
    ctx.fillStyle = "#1a2226";
    ctx.beginPath();
    ctx.ellipse(-146 * scale, 0, 13 * scale, 31 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#b09160";
    ctx.lineWidth = 3 * scale;
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = "#66553b";
    ctx.lineWidth = 10 * scale;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x + 13 * scale, y + 18 * scale);
    ctx.lineTo(x - 39 * scale, h * .95);
    ctx.moveTo(x + 13 * scale, y + 18 * scale);
    ctx.lineTo(x + 43 * scale, h * .95);
    ctx.moveTo(x + 13 * scale, y + 18 * scale);
    ctx.lineTo(x + 14 * scale, h * .96);
    ctx.stroke();
    ctx.fillStyle = "#b29360";
    ctx.beginPath();
    ctx.arc(x + 13 * scale, y + 18 * scale, 13 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineCap = "butt";
  }

  function render() {
    if (!state.width || !state.height) return;
    ctx.clearRect(0, 0, state.width, state.height);
    drawRoom();
    drawSky();
    drawDevices();
    drawTelescope();
    if (state.phase !== "playing") {
      ctx.fillStyle = "rgba(5, 9, 14, .56)";
      ctx.fillRect(0, 0, state.width, state.height);
      ctx.textAlign = "center";
      ctx.fillStyle = "#eadfc9";
      ctx.font = "600 24px 'DM Sans', sans-serif";
      ctx.fillText(state.phase === "won" ? "OBSERVATORY CALIBRATED" : "SIGNAL LOST", state.width * .5, state.height * .48);
      ctx.fillStyle = "rgba(223, 215, 199, .78)";
      ctx.font = "12px 'DM Mono', monospace";
      ctx.fillText(`FINAL SCORE  ${String(state.score).padStart(4, "0")}`, state.width * .5, state.height * .48 + 27);
      ctx.textAlign = "left";
    }
  }

  function alignment() {
    const target = activeTarget();
    return target ? distance(state.player, target) : Infinity;
  }

  function formatTime(seconds) {
    const total = Math.ceil(Math.max(0, seconds));
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }

  function updateHud() {
    const offset = alignment();
    const percent = clamp(1 - offset / 150, 0, 1);
    const targetCount = state.elevationTargets.length || 3;
    offsetValue.innerHTML = `${Number.isFinite(offset) ? Math.round(offset) : "—"}<small> px</small>`;
    alignmentMeter.style.width = `${Math.round(percent * 100)}%`;
    alignmentLabel.textContent = state.phase === "won" ? "CALIBRATED"
      : state.phase === "over" ? "SIGNAL LOST"
        : offset <= TARGET_TOLERANCE ? "LOCK READY" : offset < 70 ? "PENUMBRA" : "SEARCHING";
    levelValue.innerHTML = `${String(Math.min(state.level, MAX_LEVEL)).padStart(2, "0")} <small>/ ${String(MAX_LEVEL).padStart(2, "0")}</small>`;
    progressValue.innerHTML = `${String(Math.min(state.progress + 1, targetCount)).padStart(2, "0")} <small>/ ${String(targetCount).padStart(2, "0")}</small>`;
    scoreValue.textContent = String(state.score).padStart(4, "0");
    timerValue.textContent = formatTime(state.timer.remaining);
    measureButton.disabled = state.phase !== "playing";
    if (state.phase === "won") {
      hint.textContent = `All elevations calibrated. Final score: ${state.score}.`;
      measureButton.textContent = "Observatory calibrated";
    } else if (state.phase === "over") {
      hint.textContent = "The observation window closed. Restart to try again.";
      measureButton.textContent = "Signal lost";
    } else {
      measureButton.innerHTML = 'Record reading <span aria-hidden="true">↗</span>';
    }
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(state.toastTimeout);
    state.toastTimeout = window.setTimeout(() => toast.classList.remove("visible"), 1900);
  }

  function hitSentry() {
    const sentry = state.sentries.find(item => distance(state.player, item) < 20);
    if (!sentry || state.player.invulnerable > 0) return false;
    state.timer.remaining = Math.max(0, state.timer.remaining - 5);
    state.player.invulnerable = 1.4;
    const bounds = windowBounds();
    state.player.x = bounds.left + (bounds.right - bounds.left) * .5;
    state.player.y = bounds.top + (bounds.bottom - bounds.top) * .5;
    showToast("Sentry interference · 5 seconds lost");
    return true;
  }

  function recordReading() {
    if (state.phase !== "playing") return;
    const target = activeTarget();
    if (!target) return;
    const offset = distance(state.player, target);
    if (offset > TARGET_TOLERANCE) {
      state.score = Math.max(0, state.score - 10);
      showToast("Out of range · align the reticle with the elevation marker");
      updateHud();
      return;
    }

    const precision = clamp(Math.round(100 - offset * 1.7), 45, 100);
    const device = state.hyposometerDevices[state.progress % state.hyposometerDevices.length];
    device.readings += 1;
    device.precision = precision;
    state.score += precision + Math.ceil(state.timer.remaining / 10);
    state.progress += 1;

    if (state.progress >= state.elevationTargets.length) {
      if (state.level >= MAX_LEVEL) {
        state.phase = "won";
        showToast("All three observatory levels calibrated");
      } else {
        state.score += 150;
        state.timer.remaining = Math.min(120, state.timer.remaining + 20);
        showToast(`Level ${state.level} calibrated · next sky sector unlocked`);
        startLevel(state.level + 1);
      }
    } else {
      state.player.x = target.x;
      state.player.y = target.y;
      showToast(`Target calibrated · ${precision}% precision`);
    }
    updateHud();
  }

  function restartGame() {
    state.score = 0;
    state.timer.remaining = 90;
    state.timer.elapsed = 0;
    state.phase = "playing";
    state.player.invulnerable = 0;
    state.hyposometerDevices = [];
    startLevel(1);
    updateHud();
  }

  function movePlayer(dx, dy) {
    if (state.phase !== "playing") return;
    const bounds = windowBounds();
    state.player.x = clamp(state.player.x + dx, bounds.left + 18, bounds.right - 18);
    state.player.y = clamp(state.player.y + dy, bounds.top + 18, bounds.bottom - 18);
  }

  function handleInput() {
    window.addEventListener("keydown", event => {
      const key = event.key.toLowerCase();
      if (["arrowleft", "arrowright", "arrowup", "arrowdown", " "].includes(key)) event.preventDefault();
      if (key === " " && !event.repeat) recordReading();
      state.keys.add(key);
    });
    window.addEventListener("keyup", event => state.keys.delete(event.key.toLowerCase()));
    window.addEventListener("blur", () => state.keys.clear());

    canvas.addEventListener("pointerdown", event => {
      state.pointerDown = true;
      canvas.setPointerCapture(event.pointerId);
      aimFromPointer(event);
    });
    canvas.addEventListener("pointermove", event => {
      if (state.pointerDown) aimFromPointer(event);
    });
    canvas.addEventListener("pointerup", () => { state.pointerDown = false; });
    canvas.addEventListener("pointercancel", () => { state.pointerDown = false; });
    measureButton.addEventListener("click", recordReading);
    resetButton.addEventListener("click", restartGame);
  }

  function aimFromPointer(event) {
    if (state.phase !== "playing") return;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const bounds = windowBounds();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return;
    state.player.x = x;
    state.player.y = y;
  }

  function update(dt) {
    if (state.phase !== "playing") return;
    state.timer.elapsed += dt;
    state.timer.remaining -= dt;
    state.player.invulnerable = Math.max(0, state.player.invulnerable - dt);

    const direction = { x: 0, y: 0 };
    if (state.keys.has("arrowleft") || state.keys.has("a")) direction.x -= 1;
    if (state.keys.has("arrowright") || state.keys.has("d")) direction.x += 1;
    if (state.keys.has("arrowup") || state.keys.has("w")) direction.y -= 1;
    if (state.keys.has("arrowdown") || state.keys.has("s")) direction.y += 1;
    const magnitude = Math.hypot(direction.x, direction.y) || 1;
    movePlayer(direction.x / magnitude * state.player.speed * dt, direction.y / magnitude * state.player.speed * dt);

    const bounds = windowBounds();
    for (const sentry of state.sentries) {
      sentry.x = sentry.baseX + Math.sin(state.timer.elapsed * sentry.speed + sentry.phase) * sentry.range;
      sentry.y = sentry.baseY + Math.cos(state.timer.elapsed * sentry.speed * .72 + sentry.phase) * 12;
      sentry.x = clamp(sentry.x, bounds.left + 14, bounds.right - 14);
      sentry.y = clamp(sentry.y, bounds.top + 14, bounds.bottom - 14);
    }
    for (const shadow of state.solarShadows) {
      shadow.x += shadow.vx * dt;
      shadow.y += shadow.vy * dt;
      if (shadow.x < bounds.left - 20 || shadow.x > bounds.right + 20) shadow.vx *= -1;
      if (shadow.y < bounds.top + 10 || shadow.y > bounds.bottom - 10) shadow.vy *= -1;
    }

    hitSentry();
    if (state.timer.remaining <= 0) {
      state.timer.remaining = 0;
      state.phase = "over";
      showToast("Observation window closed");
    }

    state.uiElapsed += dt;
    if (state.uiElapsed >= .1) {
      state.uiElapsed = 0;
      updateHud();
    }
  }

  function gameLoop(timestamp) {
    const dt = state.lastFrame ? Math.min((timestamp - state.lastFrame) / 1000, .05) : 0;
    state.lastFrame = timestamp;
    update(dt);
    render();
    window.requestAnimationFrame(gameLoop);
  }

  window.addEventListener("resize", resize);
  handleInput();
  resize();
  startLevel(1);
  updateHud();
  window.requestAnimationFrame(gameLoop);
})();
