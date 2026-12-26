(() => {
  const canvas = document.querySelector("#observatory");
  const ctx = canvas.getContext("2d");
  const offsetValue = document.querySelector("#offset-value");
  const alignmentLabel = document.querySelector("#alignment-label");
  const alignmentMeter = document.querySelector("#alignment-meter");
  const roundValue = document.querySelector("#round-value");
  const hint = document.querySelector("#hint");
  const measureButton = document.querySelector("#measure-button");
  const resetButton = document.querySelector("#reset-button");
  const toast = document.querySelector("#toast");

  const state = {
    width: 0,
    height: 0,
    dpr: 1,
    reticle: { x: 0, y: 0 },
    target: { x: 0, y: 0 },
    round: 1,
    readings: [],
    phase: "aiming",
    keys: new Set(),
    lastFrame: 0,
    toastTimeout: 0
  };

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const windowBounds = () => ({
    left: state.width * .39,
    top: state.height * .145,
    right: state.width * .83,
    bottom: state.height * .63
  });

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const previousBounds = state.width ? windowBounds() : null;
    const reticlePosition = { ...state.reticle };
    const targetPosition = { ...state.target };
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.width = rect.width;
    state.height = rect.height;
    canvas.width = Math.round(rect.width * state.dpr);
    canvas.height = Math.round(rect.height * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    if (previousBounds) {
      const bounds = windowBounds();
      const mapPosition = (position, key, min, max) => {
        const ratio = clamp((position[key] - previousBounds[min]) / (previousBounds[max] - previousBounds[min]), 0, 1);
        return bounds[min] + ratio * (bounds[max] - bounds[min]);
      };
      state.reticle.x = mapPosition(reticlePosition, "x", "left", "right");
      state.reticle.y = mapPosition(reticlePosition, "y", "top", "bottom");
      state.target.x = mapPosition(targetPosition, "x", "left", "right");
      state.target.y = mapPosition(targetPosition, "y", "top", "bottom");
    } else {
      state.reticle.x = state.width * .60;
      state.reticle.y = state.height * .40;
    }
    draw();
  }

  function setTarget() {
    const bounds = windowBounds();
    state.target.x = bounds.left + (bounds.right - bounds.left) * (.48 + Math.random() * .30);
    state.target.y = bounds.top + (bounds.bottom - bounds.top) * (.39 + Math.random() * .26);
    state.reticle.x = bounds.left + (bounds.right - bounds.left) * .49;
    state.reticle.y = bounds.top + (bounds.bottom - bounds.top) * .49;
  }

  function roundedRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function drawRoom() {
    const w = state.width;
    const h = state.height;
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, "#111b26");
    bg.addColorStop(.52, "#18232c");
    bg.addColorStop(1, "#0b1119");
    ctx.fillStyle = bg;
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
      const x = w * (i / 8);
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

  function drawWindow() {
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
      const radius = i % 9 === 0 ? 1.4 : .7;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fillStyle = i % 4 === 0 ? "rgba(238, 219, 180, .85)" : "rgba(197, 211, 220, .66)";
      ctx.fill();
    }
    const nebula = ctx.createRadialGradient(x + ww * .28, y + wh * .3, 2, x + ww * .28, y + wh * .3, ww * .35);
    nebula.addColorStop(0, "rgba(95, 116, 144, .12)");
    nebula.addColorStop(1, "rgba(95, 116, 144, 0)");
    ctx.fillStyle = nebula;
    ctx.fillRect(x, y, ww, wh);

    drawEclipse();
    drawReticle();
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
    const x = state.target.x;
    const y = state.target.y;
    const pulse = 1 + Math.sin(performance.now() * .0012) * .025;
    const penumbra = ctx.createRadialGradient(x, y, 13, x, y, 58 * pulse);
    penumbra.addColorStop(0, "rgba(24, 34, 50, .98)");
    penumbra.addColorStop(.45, "rgba(31, 43, 62, .83)");
    penumbra.addColorStop(.72, "rgba(128, 139, 151, .21)");
    penumbra.addColorStop(1, "rgba(170, 182, 191, 0)");
    ctx.beginPath();
    ctx.arc(x, y, 58 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = penumbra;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 24, 0, Math.PI * 2);
    ctx.fillStyle = "#141e2b";
    ctx.fill();
    ctx.strokeStyle = "rgba(220, 215, 198, .59)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x - 4, y - 4, 26, -.8, 2.45);
    ctx.stroke();
    ctx.fillStyle = "rgba(230, 221, 199, .77)";
    ctx.font = "9px 'DM Mono', monospace";
    ctx.letterSpacing = "1px";
    ctx.fillText("UMBRA", x + 35, y - 28);
    ctx.fillStyle = "rgba(172, 182, 192, .66)";
    ctx.fillText("PENUMBRA", x + 38, y - 15);
  }

  function drawReticle() {
    const { x, y } = state.reticle;
    const alignment = getAlignment();
    const color = alignment < .22 ? "#d4bd86" : "#b6c0bd";
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = color;
    ctx.globalAlpha = .86;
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
    for (const bx of [-112, -94, 92, 113]) {
      ctx.fillStyle = "#453d30";
      ctx.fillRect(bx * scale, -31 * scale, 7 * scale, 62 * scale);
      ctx.fillStyle = "rgba(226, 200, 154, .48)";
      ctx.fillRect((bx + 6) * scale, -29 * scale, 2 * scale, 58 * scale);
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

  function draw() {
    if (!state.width || !state.height) return;
    ctx.clearRect(0, 0, state.width, state.height);
    drawRoom();
    drawWindow();
    drawTelescope();
  }

  function getAlignment() {
    const dx = state.reticle.x - state.target.x;
    const dy = state.reticle.y - state.target.y;
    return Math.hypot(dx, dy);
  }

  function updateHud() {
    const offset = getAlignment();
    const quality = clamp(1 - offset / 150, 0, 1);
    offsetValue.innerHTML = `${Math.round(offset)}<small> px</small>`;
    alignmentMeter.style.width = `${Math.round(quality * 100)}%`;
    alignmentLabel.textContent = offset < 24 ? "UMBRA LOCK" : offset < 59 ? "PENUMBRA" : "SEARCHING";
    roundValue.innerHTML = `${String(Math.min(state.round, 3)).padStart(2, "0")} <small>/ 03</small>`;
    draw();
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(state.toastTimeout);
    state.toastTimeout = window.setTimeout(() => toast.classList.remove("visible"), 2100);
  }

  function measure() {
    if (state.phase !== "aiming") return;
    const offset = getAlignment();
    const accuracy = Math.max(0, Math.round(100 - offset * .65));
    state.readings.push(accuracy);

    if (state.round >= 3) {
      state.phase = "complete";
      const average = Math.round(state.readings.reduce((sum, score) => sum + score, 0) / state.readings.length);
      hint.textContent = `Observation complete. Mean precision: ${average}%.`;
      measureButton.textContent = "Observation complete";
      measureButton.disabled = true;
      showToast(`Three shadows measured · ${average}% mean precision`);
      updateHud();
      return;
    }

    showToast(offset < 24 ? "Umbra measured · excellent precision" : offset < 59 ? "Penumbra measured · good precision" : "Reading logged · keep calibrating");
    state.round += 1;
    setTarget();
    hint.textContent = "A new shadow is forming. Recalibrate the reticle.";
    updateHud();
  }

  function reset() {
    state.round = 1;
    state.readings = [];
    state.phase = "aiming";
    measureButton.disabled = false;
    measureButton.innerHTML = 'Take reading <span aria-hidden="true">↗</span>';
    hint.textContent = "Center the reticle over the eclipse shadow.";
    setTarget();
    updateHud();
  }

  function moveReticle(dx, dy) {
    if (state.phase !== "aiming") return;
    const bounds = windowBounds();
    state.reticle.x = clamp(state.reticle.x + dx, bounds.left + 21, bounds.right - 21);
    state.reticle.y = clamp(state.reticle.y + dy, bounds.top + 21, bounds.bottom - 21);
    updateHud();
  }

  function frame(time) {
    const dt = Math.min((time - state.lastFrame) / 16.67, 2);
    state.lastFrame = time;
    const speed = 3.1 * dt;
    let dx = 0;
    let dy = 0;
    if (state.keys.has("ArrowLeft") || state.keys.has("a")) dx -= speed;
    if (state.keys.has("ArrowRight") || state.keys.has("d")) dx += speed;
    if (state.keys.has("ArrowUp") || state.keys.has("w")) dy -= speed;
    if (state.keys.has("ArrowDown") || state.keys.has("s")) dy += speed;
    if (dx || dy) moveReticle(dx, dy);
    else draw();
    window.requestAnimationFrame(frame);
  }

  window.addEventListener("resize", resize);
  window.addEventListener("keydown", event => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(event.key)) event.preventDefault();
    if (event.key === " " && !event.repeat) measure();
    state.keys.add(event.key);
  });
  window.addEventListener("keyup", event => state.keys.delete(event.key));
  window.addEventListener("blur", () => state.keys.clear());
  measureButton.addEventListener("click", measure);
  resetButton.addEventListener("click", reset);

  resize();
  setTarget();
  updateHud();
  window.requestAnimationFrame(frame);
})();
