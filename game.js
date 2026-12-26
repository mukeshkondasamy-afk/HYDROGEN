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
    background.addColorStop(0, "#111a27");
    background.addColorStop(.48, "#26313a");
    background.addColorStop(1, "#090f17");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);

    const glow = ctx.createRadialGradient(w * .52, h * .4, 10, w * .52, h * .4, w * .64);
    glow.addColorStop(0, "rgba(116, 144, 157, .20)");
    glow.addColorStop(.48, "rgba(67, 87, 100, .10)");
    glow.addColorStop(1, "rgba(8, 13, 20, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    const sideShade = ctx.createLinearGradient(0, 0, w, 0);
    sideShade.addColorStop(0, "rgba(4, 8, 13, .78)");
    sideShade.addColorStop(.16, "rgba(12, 19, 27, .08)");
    sideShade.addColorStop(.84, "rgba(12, 19, 27, .08)");
    sideShade.addColorStop(1, "rgba(4, 8, 13, .72)");
    ctx.fillStyle = sideShade;
    ctx.fillRect(0, 0, w, h);

    const vault = ctx.createLinearGradient(0, 0, 0, h * .3);
    vault.addColorStop(0, "#121922");
    vault.addColorStop(1, "rgba(21, 31, 39, .12)");
    ctx.fillStyle = vault;
    ctx.beginPath();
    ctx.moveTo(0, h * .47);
    ctx.quadraticCurveTo(w * .5, -h * .32, w, h * .47);
    ctx.lineTo(w, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();

    for (let i = 0; i <= 8; i++) {
      const x = w * i / 8;
      ctx.beginPath();
      ctx.moveTo(w * .5, -h * .15);
      ctx.quadraticCurveTo(w * .5 + (x - w * .5) * .46, h * .07, x, h * .43);
      ctx.strokeStyle = i % 2 ? "rgba(191, 165, 126, .09)" : "rgba(217, 193, 153, .15)";
      ctx.lineWidth = i % 2 ? 1 : 2;
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(211, 183, 139, .25)";
    ctx.lineWidth = Math.max(2, w * .003);
    ctx.beginPath();
    ctx.moveTo(w * .14, h * .68);
    ctx.lineTo(w * .14, h * .36);
    ctx.quadraticCurveTo(w * .14, h * .07, w * .5, h * .055);
    ctx.quadraticCurveTo(w * .86, h * .07, w * .86, h * .36);
    ctx.lineTo(w * .86, h * .68);
    ctx.stroke();

    const beam = ctx.createLinearGradient(w * .54, h * .1, w * .64, h * .76);
    beam.addColorStop(0, "rgba(210, 218, 198, .08)");
    beam.addColorStop(.68, "rgba(204, 194, 159, .025)");
    beam.addColorStop(1, "rgba(204, 194, 159, 0)");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(w * .47, h * .16);
    ctx.lineTo(w * .59, h * .16);
    ctx.lineTo(w * .74, h * .73);
    ctx.lineTo(w * .34, h * .73);
    ctx.closePath();
    ctx.fill();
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
    const x = w * .14;
    const y = h * .07;
    const ww = w * .72;
    const wh = h * .66;
    const arch = () => {
      ctx.beginPath();
      ctx.moveTo(x, y + wh);
      ctx.lineTo(x, y + wh * .43);
      ctx.bezierCurveTo(x, y - wh * .13, x + ww, y - wh * .13, x + ww, y + wh * .43);
      ctx.lineTo(x + ww, y + wh);
      ctx.closePath();
    };
    const sky = ctx.createLinearGradient(x, y, x + ww * .8, y + wh);
    sky.addColorStop(0, "#121e31");
    sky.addColorStop(.48, "#26354a");
    sky.addColorStop(1, "#141e2e");
    arch();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = sky;
    ctx.fillRect(x, y - wh * .2, ww, wh * 1.2);

    const atmosphere = ctx.createRadialGradient(x + ww * .62, y + wh * .35, 2, x + ww * .62, y + wh * .35, ww * .55);
    atmosphere.addColorStop(0, "rgba(196, 175, 139, .15)");
    atmosphere.addColorStop(.45, "rgba(117, 141, 160, .08)");
    atmosphere.addColorStop(1, "rgba(117, 141, 160, 0)");
    ctx.fillStyle = atmosphere;
    ctx.fillRect(x, y, ww, wh);

    const horizon = ctx.createLinearGradient(0, y + wh * .66, 0, y + wh);
    horizon.addColorStop(0, "rgba(82, 102, 117, .12)");
    horizon.addColorStop(1, "rgba(7, 13, 21, .94)");
    ctx.fillStyle = horizon;
    ctx.fillRect(x, y + wh * .66, ww, wh * .34);
    ctx.beginPath();
    ctx.moveTo(x, y + wh * .82);
    ctx.lineTo(x + ww * .16, y + wh * .72);
    ctx.lineTo(x + ww * .31, y + wh * .78);
    ctx.lineTo(x + ww * .49, y + wh * .68);
    ctx.lineTo(x + ww * .65, y + wh * .79);
    ctx.lineTo(x + ww * .83, y + wh * .7);
    ctx.lineTo(x + ww, y + wh * .76);
    ctx.lineTo(x + ww, y + wh);
    ctx.lineTo(x, y + wh);
    ctx.closePath();
    ctx.fillStyle = "rgba(9, 15, 23, .62)";
    ctx.fill();

    for (let i = 0; i < 105; i++) {
      const sx = x + ((i * 97 + 31) % 997) / 997 * ww;
      const sy = y + ((i * 61 + 17) % 613) / 613 * wh * .7;
      const radius = i % 13 === 0 ? 1.5 : i % 3 === 0 ? 1 : .65;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fillStyle = i % 5 === 0 ? "rgba(245, 220, 174, .9)" : "rgba(198, 215, 228, .68)";
      ctx.fill();
    }

    const distantGlow = ctx.createRadialGradient(x + ww * .71, y + wh * .63, 2, x + ww * .71, y + wh * .63, ww * .2);
    distantGlow.addColorStop(0, "rgba(227, 188, 130, .24)");
    distantGlow.addColorStop(1, "rgba(227, 188, 130, 0)");
    ctx.fillStyle = distantGlow;
    ctx.fillRect(x, y + wh * .42, ww, wh * .4);
    drawSolarShadows();
    drawEclipse();
    drawTargets();
    drawSentries();
    drawPlayer();
    ctx.restore();

    arch();
    ctx.strokeStyle = "rgba(42, 48, 52, .94)";
    ctx.lineWidth = Math.max(18, w * .026);
    ctx.stroke();
    arch();
    ctx.strokeStyle = "rgba(179, 150, 106, .78)";
    ctx.lineWidth = Math.max(2, w * .003);
    ctx.stroke();
    arch();
    ctx.strokeStyle = "rgba(235, 207, 159, .16)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "rgba(201, 188, 162, .46)";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.letterSpacing = "2px";
    ctx.fillText("OPEN DOME  ·  NORTH OBSERVATION DECK", x + 15, y + wh - 12);
  }

  function drawBalcony() {
    const w = state.width;
    const h = state.height;
    const top = h * .68;
    const floor = ctx.createLinearGradient(0, top, 0, h);
    floor.addColorStop(0, "#55534b");
    floor.addColorStop(.16, "#383a39");
    floor.addColorStop(1, "#171e24");
    ctx.fillStyle = floor;
    ctx.beginPath();
    ctx.moveTo(0, top);
    ctx.lineTo(w, top);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    const walkway = ctx.createLinearGradient(0, top, 0, h);
    walkway.addColorStop(0, "rgba(171, 153, 122, .16)");
    walkway.addColorStop(.45, "rgba(119, 111, 95, .18)");
    walkway.addColorStop(1, "rgba(71, 72, 67, .2)");
    ctx.fillStyle = walkway;
    ctx.beginPath();
    ctx.moveTo(w * .43, top);
    ctx.lineTo(w * .59, top);
    ctx.lineTo(w * .78, h);
    ctx.lineTo(w * .22, h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(219, 189, 138, .36)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w * .43, top);
    ctx.lineTo(w * .22, h);
    ctx.moveTo(w * .59, top);
    ctx.lineTo(w * .78, h);
    ctx.stroke();

    ctx.strokeStyle = "rgba(210, 194, 164, .13)";
    ctx.lineWidth = 1;
    for (let i = 1; i <= 7; i++) {
      const t = i / 8;
      const y = top + (h - top) * t * t;
      const left = w * (.43 - .21 * t);
      const right = w * (.59 + .19 * t);
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
    }
    for (const fraction of [.08, .19, .81, .92]) {
      const x = w * fraction;
      ctx.strokeStyle = "rgba(221, 204, 171, .10)";
      ctx.beginPath();
      ctx.moveTo(x, top + 8);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    drawMeasurementShaft(w * .30, h * .24, h * .42);
    drawMeasurementShaft(w * .91, h * .29, h * .36);
    drawBalconyRail(w * .015, w * .27, top + 3);
    drawBalconyRail(w * .73, w * .985, top + 3);
    drawGear(w * .18, h * .76, Math.min(w, h) * .045);
    drawGear(w * .32, h * .68, Math.min(w, h) * .027);
    drawLantern(w * .075, h * .635, Math.min(w, h) * .022);
    drawLantern(w * .925, h * .635, Math.min(w, h) * .022);

    ctx.fillStyle = "rgba(218, 197, 163, .16)";
    ctx.fillRect(0, top, w, 3);
    ctx.fillStyle = "rgba(16, 20, 22, .45)";
    ctx.fillRect(0, top + 4, w, 7);
    const edgeLight = ctx.createLinearGradient(0, top, 0, top + 30);
    edgeLight.addColorStop(0, "rgba(238, 202, 144, .12)");
    edgeLight.addColorStop(1, "rgba(238, 202, 144, 0)");
    ctx.fillStyle = edgeLight;
    ctx.fillRect(0, top, w, 30);
  }

  function drawMeasurementShaft(x, y, height) {
    const scale = Math.min(state.width / 1440, state.height / 900);
    const shaftWidth = Math.max(17, 25 * scale);
    const gradient = ctx.createLinearGradient(x - shaftWidth / 2, 0, x + shaftWidth / 2, 0);
    gradient.addColorStop(0, "#242c2e");
    gradient.addColorStop(.25, "#887957");
    gradient.addColorStop(.48, "#c1a477");
    gradient.addColorStop(.72, "#665d4a");
    gradient.addColorStop(1, "#20282b");
    ctx.fillStyle = gradient;
    ctx.fillRect(x - shaftWidth / 2, y, shaftWidth, height);
    ctx.strokeStyle = "rgba(231, 207, 161, .55)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - shaftWidth / 2, y, shaftWidth, height);
    ctx.fillStyle = "#343a37";
    ctx.fillRect(x - shaftWidth * .95, y - 5 * scale, shaftWidth * 1.9, 8 * scale);
    ctx.fillRect(x - shaftWidth * .95, y + height - 3 * scale, shaftWidth * 1.9, 9 * scale);

    const tickX = x + shaftWidth * .8;
    const tickCount = 10;
    ctx.strokeStyle = "rgba(237, 218, 179, .76)";
    ctx.fillStyle = "rgba(221, 211, 190, .7)";
    ctx.font = `${Math.max(7, 8 * scale)}px 'DM Mono', monospace`;
    for (let i = 0; i <= tickCount; i++) {
      const tickY = y + height * i / tickCount;
      const major = i % 2 === 0;
      ctx.beginPath();
      ctx.moveTo(tickX, tickY);
      ctx.lineTo(tickX + (major ? 11 : 6) * scale, tickY);
      ctx.stroke();
      if (major && i < tickCount) {
        ctx.fillText(`${65 - i * 11}°`, tickX + 14 * scale, tickY + 3 * scale);
      }
    }

    if (x < state.width * .5) {
      const elevation = elevationAt(state.player.y);
      const markerY = y + height * (65 - elevation) / 55;
      ctx.fillStyle = "#e5bf74";
      ctx.beginPath();
      ctx.moveTo(x - shaftWidth, markerY);
      ctx.lineTo(x - shaftWidth - 8 * scale, markerY - 5 * scale);
      ctx.lineTo(x - shaftWidth - 8 * scale, markerY + 5 * scale);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(16, 22, 24, .8)";
      ctx.fillRect(x - 25 * scale, markerY - 7 * scale, 20 * scale, 14 * scale);
      ctx.fillStyle = "#f0d397";
      ctx.fillText(`${Math.round(elevation)}°`, x - 24 * scale, markerY + 3 * scale);
    }
  }

  function drawBalconyRail(left, right, y) {
    const h = state.height;
    ctx.fillStyle = "#393d3b";
    ctx.fillRect(left, y, right - left, h * .055);
    ctx.fillStyle = "rgba(218, 192, 148, .65)";
    ctx.fillRect(left, y, right - left, 2);
    ctx.fillStyle = "rgba(22, 28, 29, .9)";
    ctx.fillRect(left, y + h * .055, right - left, 4);
    const count = Math.max(4, Math.floor((right - left) / 38));
    for (let i = 0; i <= count; i++) {
      const x = left + (right - left) * i / count;
      ctx.fillStyle = "#5b594f";
      ctx.fillRect(x - 3, y + 3, 6, h * .058);
      ctx.fillStyle = "rgba(232, 205, 159, .3)";
      ctx.fillRect(x - 2, y + 4, 1, h * .05);
      ctx.beginPath();
      ctx.arc(x, y + 3, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#b29160";
      ctx.fill();
    }
  }

  function drawGear(x, y, radius) {
    const teeth = 12;
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    for (let i = 0; i < teeth * 2; i++) {
      const angle = i * Math.PI / teeth;
      const r = i % 2 ? radius * .83 : radius;
      const px = Math.cos(angle) * r;
      const py = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = "#514a3c";
    ctx.fill();
    ctx.strokeStyle = "rgba(218, 184, 126, .65)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius * .47, 0, Math.PI * 2);
    ctx.fillStyle = "#232b2e";
    ctx.fill();
    ctx.strokeStyle = "rgba(204, 176, 127, .6)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius * .15, 0, Math.PI * 2);
    ctx.fillStyle = "#c09b63";
    ctx.fill();
    ctx.restore();
  }

  function drawLantern(x, y, size) {
    const glow = ctx.createRadialGradient(x, y, 1, x, y, size * 4);
    glow.addColorStop(0, "rgba(240, 190, 111, .25)");
    glow.addColorStop(1, "rgba(240, 190, 111, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - size * 4, y - size * 4, size * 8, size * 8);
    ctx.fillStyle = "#3b3932";
    ctx.fillRect(x - size * .5, y - size, size, size * 2);
    ctx.strokeStyle = "rgba(211, 179, 125, .8)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - size * .5, y - size, size, size * 2);
    ctx.fillStyle = "#e6b96f";
    ctx.fillRect(x - size * .2, y - size * .55, size * .4, size * 1.1);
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
    const mountX = x + 13 * scale;
    const mountY = y + 18 * scale;

    ctx.save();
    ctx.translate(mountX, mountY);
    ctx.strokeStyle = "rgba(214, 180, 119, .86)";
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 0, 49 * scale, 63 * scale, -.24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(177, 154, 111, .55)";
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 0, 37 * scale, 63 * scale, .7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, 49 * scale, 23 * scale, .12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(209, 195, 164, .38)";
    ctx.beginPath();
    ctx.moveTo(-53 * scale, 0);
    ctx.lineTo(53 * scale, 0);
    ctx.moveTo(0, -66 * scale);
    ctx.lineTo(0, 66 * scale);
    ctx.stroke();
    ctx.fillStyle = "#b9945d";
    ctx.beginPath();
    ctx.arc(0, 0, 7 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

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
    ctx.fillStyle = "rgba(173, 206, 215, .42)";
    ctx.beginPath();
    ctx.ellipse(143 * scale, 0, 4 * scale, 22 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(224, 209, 179, .7)";
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.moveTo(125 * scale, -22 * scale);
    ctx.lineTo(125 * scale, 22 * scale);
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
    ctx.fillStyle = "rgba(224, 202, 165, .74)";
    ctx.font = `${Math.max(6, 7 * scale)}px 'DM Mono', monospace`;
    ctx.letterSpacing = `${scale}px`;
    ctx.fillText("MERIDIAN IV", -51 * scale, 4 * scale);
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
    ctx.fillStyle = "#252a29";
    ctx.fillRect(x - 58 * scale, h * .945, 135 * scale, 12 * scale);
    ctx.strokeStyle = "rgba(203, 174, 126, .56)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 58 * scale, h * .945, 135 * scale, 12 * scale);
    ctx.lineCap = "butt";
  }

  function render() {
    if (!state.width || !state.height) return;
    ctx.clearRect(0, 0, state.width, state.height);
    drawRoom();
    drawSky();
    drawBalcony();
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
