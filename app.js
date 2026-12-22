// AI-Based No Parking Vehicle Detection — Pure Software Simulation
(() => {
  const canvas = document.getElementById('simCanvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  // UI elements
  const playPauseBtn = document.getElementById('playPauseBtn');
  const spawnViolatorBtn = document.getElementById('spawnViolatorBtn');
  const lightingBtn = document.getElementById('lightingBtn');
  const clearViolatorsBtn = document.getElementById('clearViolatorsBtn');
  const soundToggle = document.getElementById('soundToggle');
  const soundIconOn = document.getElementById('soundIconOn');
  const soundIconOff = document.getElementById('soundIconOff');
  const toggleBoxes = document.getElementById('toggleBoxes');
  const toggleROI = document.getElementById('toggleROI');
  const toggleMotion = document.getElementById('toggleMotion');
  const toggleHUD = document.getElementById('toggleHUD');
  const thresholdSlider = document.getElementById('thresholdSlider');
  const thresholdVal = document.getElementById('thresholdVal');
  const kpiActive = document.getElementById('kpiActive');
  const kpiInZone = document.getElementById('kpiInZone');
  const kpiViolations = document.getElementById('kpiViolations');
  const kpiConfidence = document.getElementById('kpiConfidence');
  const eventFeed = document.getElementById('eventFeed');
  const frameStats = document.getElementById('frameStats');
  const recIndicator = document.getElementById('recIndicator');
  const recText = document.getElementById('recText');
  const recBar = document.getElementById('recBar');
  const recBarFill = document.getElementById('recBarFill');
  const toastStack = document.getElementById('toastStack');
  const logTableBody = document.getElementById('logTableBody');
  const exportCsvBtn = document.getElementById('exportCsvBtn');

  // State
  let running = true;
  let soundEnabled = true;
  let dwellThreshold = 5.0;
  let frameCount = 0;
  let trackSeq = 101;
  let totalViolations = 0;
  let lightingFlash = 0;
  let recordingTimer = 0; // 0..10s
  let lastTime = performance.now();
  let vehicles = [];
  let violationLogs = [];
  const typeCounts = { Car: 0, SUV: 0, Bike: 0, Van: 0 };

  // No-Parking Polygon ROI (lower curb lane area)
  const ROI = [
    { x: 240, y: 318 },
    { x: 740, y: 318 },
    { x: 775, y: 422 },
    { x: 205, y: 422 }
  ];

  // Vehicle types
  const TYPES = [
    { name: 'Car', w: 78, h: 38, colors: ['#38bdf8', '#e2e8f0', '#a78bfa', '#34d399'] },
    { name: 'SUV', w: 90, h: 44, colors: ['#94a3b8', '#f59e0b', '#60a5fa'] },
    { name: 'Bike', w: 46, h: 20, colors: ['#f43f5e', '#22d3ee', '#fbbf24'] },
    { name: 'Van', w: 104, h: 46, colors: ['#cbd5e1', '#fb923c'] }
  ];

  // Audio alarm (Web Audio API)
  let audioCtx = null;
  function playAlarmBeep() {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(780, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(520, audioCtx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.25);
    } catch (_) {
      // Audio blocked until user gesture
    }
  }

  function nowClock() {
    return new Date().toLocaleTimeString('en-GB', { hour12: false });
  }

  function addEvent(msg, level = 'info') {
    const li = document.createElement('li');
    li.className = `event-item ${level}`;
    li.innerHTML = `<span class="ev-time">${nowClock()}</span><span class="ev-msg">${msg}</span>`;
    eventFeed.prepend(li);
    while (eventFeed.children.length > 24) eventFeed.removeChild(eventFeed.lastChild);
  }

  function showToast(title, body, variant = 'danger') {
    const div = document.createElement('div');
    div.className = `toast ${variant}`;
    div.innerHTML = `<strong>${title}</strong><span>${body}</span>`;
    toastStack.appendChild(div);
    setTimeout(() => {
      div.style.opacity = '0';
      div.style.transition = 'opacity 0.3s';
      setTimeout(() => div.remove(), 320);
    }, 3600);
  }

  function pointInPolygon(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y;
      const xj = poly[j].x, yj = poly[j].y;
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function spawnVehicle({ forcePark = false } = {}) {
    const t = TYPES[Math.floor(Math.random() * TYPES.length)];
    const color = t.colors[Math.floor(Math.random() * t.colors.length)];
    const lane = forcePark ? 2 : Math.floor(Math.random() * 3);
    const laneY = lane === 0 ? 185 : lane === 1 ? 255 : 368;
    const dir = lane === 0 ? -1 : 1;
    const x = dir === 1 ? -t.w - 30 : W + 30;
    const speed = dir * (1.7 + Math.random() * 1.4);
    const willPark = forcePark || (lane === 2 && Math.random() < 0.55);
    const parkTargetX = 330 + Math.random() * 320;

    vehicles.push({
      id: `TRK-${trackSeq++}`,
      type: t.name,
      w: t.w,
      h: t.h,
      color,
      x,
      y: laneY,
      vx: speed,
      baseSpeed: speed,
      dir,
      lane,
      willPark,
      parkTargetX,
      parked: false,
      dwell: 0,
      inROI: false,
      violated: false,
      confidence: (0.91 + Math.random() * 0.08)
    });
  }

  function logViolation(v) {
    totalViolations++;
    typeCounts[v.type] = (typeCounts[v.type] || 0) + 1;
    const entry = {
      time: nowClock(),
      id: v.id,
      type: v.type,
      confidence: `${Math.round(v.confidence * 100)}%`,
      dwell: `${v.dwell.toFixed(1)}s`,
      clip: '10s MP4 Saved',
      alert: 'WhatsApp Sent'
    };
    violationLogs.unshift(entry);
    recordingTimer = 10.0;

    playAlarmBeep();
    addEvent(`VIOLATION: ${v.type} (${v.id}) parked > ${dwellThreshold.toFixed(1)}s in No-Parking ROI.`, 'danger');
    addEvent(`Audio alarm triggered & 10s MP4 clip recording started.`, 'warn');
    addEvent(`PyWhatKit WhatsApp notification dispatched to campus security.`, 'success');

    showToast('🚨 NO-PARKING VIOLATION', `${v.type} [${v.id}] exceeded ${dwellThreshold.toFixed(1)}s dwell limit.`);
    setTimeout(() => {
      showToast('📲 WhatsApp Alert Sent', `Security notified with snapshot & 10s clip (${v.id}).`, 'whatsapp');
    }, 900);

    renderLogTable();
    renderChart();
  }

  function renderLogTable() {
    if (!violationLogs.length) return;
    logTableBody.innerHTML = violationLogs.map(r => `
      <tr>
        <td class="mono">${r.time}</td>
        <td class="mono">${r.id}</td>
        <td>${r.type}</td>
        <td class="mono">${r.confidence}</td>
        <td class="mono">${r.dwell}</td>
        <td><span class="status-chip">${r.clip}</span></td>
        <td><span class="status-chip">${r.alert}</span></td>
      </tr>
    `).join('');
  }

  function renderChart() {
    const c = document.getElementById('chartCanvas');
    if (!c) return;
    const g = c.getContext('2d');
    const cw = c.width, ch = c.height;
    g.clearRect(0, 0, cw, ch);

    const keys = Object.keys(typeCounts);
    const maxVal = Math.max(1, ...Object.values(typeCounts));
    const pad = 42;
    const barW = 72;
    const gap = (cw - pad * 2 - barW * keys.length) / (keys.length - 1 || 1);
    const colors = ['#22d3ee', '#3b82f6', '#f59e0b', '#ef4444'];

    g.strokeStyle = 'rgba(148,163,184,0.2)';
    g.beginPath();
    g.moveTo(pad, ch - 34);
    g.lineTo(cw - pad, ch - 34);
    g.stroke();

    keys.forEach((k, i) => {
      const val = typeCounts[k];
      const barH = ((ch - 90) * val) / maxVal;
      const x = pad + i * (barW + gap);
      const y = ch - 34 - barH;

      g.fillStyle = colors[i % colors.length];
      g.beginPath();
      g.roundRect(x, y, barW, Math.max(barH, 4), [8, 8, 0, 0]);
      g.fill();

      g.fillStyle = '#e2e8f0';
      g.font = 'bold 14px Inter, sans-serif';
      g.textAlign = 'center';
      g.fillText(String(val), x + barW / 2, y - 8);

      g.fillStyle = '#94a3b8';
      g.font = '13px Inter, sans-serif';
      g.fillText(k, x + barW / 2, ch - 12);
    });
  }

  // Drawing helpers
  function drawScene(t) {
    // Campus grass & curb
    ctx.fillStyle = '#0d1a20';
    ctx.fillRect(0, 0, W, H);

    // Top campus building silhouette
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, W, 118);
    ctx.fillStyle = '#1e293b';
    for (let x = 32; x < W - 40; x += 120) {
      ctx.fillRect(x, 22, 86, 72);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
      ctx.fillRect(x + 12, 34, 24, 20);
      ctx.fillRect(x + 48, 34, 24, 20);
      ctx.fillStyle = '#1e293b';
    }

    // Sidewalks
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, 118, W, 24);
    ctx.fillRect(0, 424, W, 30);

    // Asphalt road
    const roadGrad = ctx.createLinearGradient(0, 142, 0, 424);
    roadGrad.addColorStop(0, '#161c28');
    roadGrad.addColorStop(0.5, '#1b2230');
    roadGrad.addColorStop(1, '#141923');
    ctx.fillStyle = roadGrad;
    ctx.fillRect(0, 142, W, 282);

    // Lane dividers
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([28, 22]);
    ctx.beginPath();
    ctx.moveTo(0, 220);
    ctx.lineTo(W, 220);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.setLineDash([22, 18]);
    ctx.beginPath();
    ctx.moveTo(0, 308);
    ctx.lineTo(W, 308);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crosswalk
    ctx.fillStyle = 'rgba(226, 232, 240, 0.2)';
    for (let y = 152; y < 410; y += 26) {
      ctx.fillRect(108, y, 52, 14);
    }

    // Bottom green strip
    ctx.fillStyle = '#0c1f1a';
    ctx.fillRect(0, 454, W, H - 454);

    // Polygon ROI (No-Parking Zone)
    const anyViol = vehicles.some(v => v.violated);
    const anyIn = vehicles.some(v => v.inROI && v.parked);
    if (toggleROI.checked) {
      ctx.save();
      ctx.beginPath();
      ROI.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();

      const pulse = 0.14 + 0.08 * Math.sin(t * 0.006);
      ctx.fillStyle = anyViol
        ? `rgba(239, 68, 68, ${pulse + 0.08})`
        : anyIn
          ? 'rgba(245, 158, 11, 0.18)'
          : 'rgba(239, 68, 68, 0.09)';
      ctx.fill();

      ctx.strokeStyle = anyViol ? '#ef4444' : anyIn ? '#f59e0b' : 'rgba(239, 68, 68, 0.78)';
      ctx.lineWidth = anyViol ? 3 : 2;
      ctx.setLineDash([10, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      // ROI label
      ctx.fillStyle = anyViol ? '#fca5a5' : '#fecaca';
      ctx.font = 'bold 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NO PARKING ZONE • POLYGON ROI', 490, 336);
      ctx.restore();
    }

    // Draw vehicles
    vehicles.forEach(v => {
      // Optional Motion Heatmap (OpenCV frame-diff style)
      if (toggleMotion.checked && Math.abs(v.vx) > 0.15) {
        ctx.save();
        const grad = ctx.createRadialGradient(v.x, v.y, 4, v.x, v.y, v.w * 0.8);
        grad.addColorStop(0, 'rgba(34, 211, 238, 0.45)');
        grad.addColorStop(0.5, 'rgba(16, 185, 129, 0.25)');
        grad.addColorStop(1, 'rgba(16, 185, 129, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(v.x - v.w, v.y - v.h, v.w * 2, v.h * 2);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(v.x, v.y);

      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.roundRect(-v.w / 2 + 3, -v.h / 2 + 4, v.w, v.h, 7);
      ctx.fill();

      // Body
      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.roundRect(-v.w / 2, -v.h / 2, v.w, v.h, v.type === 'Bike' ? 5 : 8);
      ctx.fill();

      // Windshield / details
      if (v.type !== 'Bike') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        const wx = v.dir === 1 ? 6 : -v.w / 2 + 12;
        ctx.beginPath();
        ctx.roundRect(wx, -v.h / 2 + 5, v.w * 0.26, v.h - 10, 4);
        ctx.fill();
      }

      // Headlights
      ctx.fillStyle = '#fef08a';
      const hx = v.dir === 1 ? v.w / 2 - 3 : -v.w / 2 - 1;
      ctx.fillRect(hx, -v.h / 2 + 4, 4, 6);
      ctx.fillRect(hx, v.h / 2 - 10, 4, 6);

      // Brake lights if parked
      if (v.parked) {
        ctx.fillStyle = '#ef4444';
        const bx = v.dir === 1 ? -v.w / 2 - 1 : v.w / 2 - 3;
        ctx.fillRect(bx, -v.h / 2 + 4, 4, 7);
        ctx.fillRect(bx, v.h / 2 - 11, 4, 7);
      }
      ctx.restore();

      // YOLO Bounding Box & Label
      if (toggleBoxes.checked) {
        const bx = v.x - v.w / 2 - 7;
        const by = v.y - v.h / 2 - 7;
        const bw = v.w + 14;
        const bh = v.h + 14;
        const boxColor = v.violated ? '#ef4444' : v.inROI && v.parked ? '#f59e0b' : '#22d3ee';

        ctx.save();
        ctx.strokeStyle = boxColor;
        ctx.lineWidth = v.violated ? 2.5 : 1.8;
        ctx.strokeRect(bx, by, bw, bh);

        const label = v.inROI && v.parked
          ? `${v.type} ${Math.round(v.confidence * 100)}% • ${v.dwell.toFixed(1)}s`
          : `${v.type} ${Math.round(v.confidence * 100)}% [${v.id}]`;

        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        const tw = ctx.measureText(label).width + 10;
        ctx.fillStyle = boxColor;
        ctx.fillRect(bx, by - 19, tw, 18);
        ctx.fillStyle = '#070b14';
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 5, by - 6);
        ctx.restore();
      }
    });

    // Lighting variation flash overlay (demonstrates Abstract note)
    if (lightingFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 240, ${lightingFlash * 0.45})`;
      ctx.fillRect(0, 0, W, H);
    }

    // CCTV HUD overlay
    if (toggleHUD.checked) {
      ctx.save();
      ctx.fillStyle = 'rgba(7, 11, 20, 0.55)';
      ctx.fillRect(14, 14, 232, 26);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`CAM-01  ${nowClock()}  ROI:ACTIVE`, 22, 31);

      // Subtle radar sweep corner
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(W - 44, 14);
      ctx.lineTo(W - 14, 14);
      ctx.lineTo(W - 14, 44);
      ctx.stroke();
      ctx.restore();
    }
  }

  function step(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (running) {
      frameCount++;

      // Occasional auto traffic spawn
      if (vehicles.length < 5 && Math.random() < 0.018) {
        spawnVehicle();
      }

      if (lightingFlash > 0) lightingFlash = Math.max(0, lightingFlash - dt * 2.2);

      // Recording progress
      if (recordingTimer > 0) {
        recordingTimer = Math.max(0, recordingTimer - dt);
        recIndicator.classList.add('recording');
        recText.textContent = `REC ${(10 - recordingTimer).toFixed(1)}s / 10s`;
        recBar.classList.remove('hidden');
        recBarFill.style.width = `${((10 - recordingTimer) / 10) * 100}%`;
      } else {
        recIndicator.classList.remove('recording');
        recText.textContent = 'STANDBY';
        recBar.classList.add('hidden');
      }

      // Update vehicles
      vehicles.forEach(v => {
        if (v.willPark && !v.parked && Math.abs(v.x - v.parkTargetX) < 12) {
          v.parked = true;
          v.vx = 0;
          addEvent(`${v.type} (${v.id}) stopped inside monitoring zone.`, 'warn');
        }
        v.x += v.vx;
        v.inROI = pointInPolygon(v.x, v.y, ROI);

        if (v.inROI && v.parked) {
          v.dwell += dt;
          if (!v.violated && v.dwell >= dwellThreshold) {
            v.violated = true;
            logViolation(v);
          }
        }
      });

      // Remove off-screen vehicles
      vehicles = vehicles.filter(v => v.x > -160 && v.x < W + 160);

      // Update KPIs
      const inZoneCount = vehicles.filter(v => v.inROI).length;
      const avgConf = vehicles.length
        ? Math.round((vehicles.reduce((s, v) => s + v.confidence, 0) / vehicles.length) * 100)
        : 96;

      kpiActive.textContent = String(vehicles.length);
      kpiInZone.textContent = String(inZoneCount);
      kpiViolations.textContent = String(totalViolations);
      kpiConfidence.textContent = `${avgConf}%`;
      frameStats.textContent = `FPS: 60 • Frame #${String(frameCount).padStart(4, '0')}`;
    }

    drawScene(now);
    requestAnimationFrame(step);
  }

  // Controls
  playPauseBtn.addEventListener('click', () => {
    running = !running;
    playPauseBtn.textContent = running ? 'Pause' : 'Resume';
  });

  spawnViolatorBtn.addEventListener('click', () => {
    spawnVehicle({ forcePark: true });
    addEvent('Simulated violator vehicle dispatched toward No-Parking ROI.', 'info');
  });

  lightingBtn.addEventListener('click', () => {
    lightingFlash = 1.0;
    addEvent('Sudden lighting variation detected — filtering false motion alert.', 'warn');
  });

  clearViolatorsBtn.addEventListener('click', () => {
    vehicles = vehicles.filter(v => !v.parked);
    addEvent('Cleared all parked vehicles from No-Parking Zone.', 'info');
  });

  soundToggle.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    soundIconOn.classList.toggle('hidden', !soundEnabled);
    soundIconOff.classList.toggle('hidden', soundEnabled);
  });

  thresholdSlider.addEventListener('input', e => {
    dwellThreshold = parseFloat(e.target.value);
    thresholdVal.textContent = `${dwellThreshold.toFixed(1)}s`;
  });

  // Navigation Tabs
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.nav-tab').forEach(b => {
        b.classList.toggle('active', b === btn);
        b.setAttribute('aria-selected', b === btn ? 'true' : 'false');
      });
      document.querySelectorAll('.tab-panel').forEach(p => {
        p.classList.toggle('active', p.id === `tab-${target}`);
      });
      if (target === 'analytics') renderChart();
    });
  });

  // Interactive Architecture Diagram
  const STAGES = {
    camera: {
      title: '01. Video Input Stream',
      desc: 'Captures real-time frames from a designated campus area. In this pure-software deployment, an interactive HTML5 Canvas engine synthesizes traffic, lighting changes, and parking behavior at 60 FPS with zero hardware required.',
      tags: ['OpenCV VideoCapture', '60 FPS Simulation', 'No Hardware Required']
    },
    preprocess: {
      title: '02. Pre-Processing Module',
      desc: 'Resizes frames, converts color spaces, applies Gaussian blur, and normalizes brightness so downstream motion and object detection remain resilient.',
      tags: ['Noise Reduction', 'Frame Normalization', 'Lighting Filter']
    },
    motion: {
      title: '03. Motion Detection & Background Subtraction',
      desc: 'Identifies moving objects by analysing consecutive video frame differences. Toggle "Frame-Diff Heatmap" in the Live Monitor to visualize it.',
      tags: ['Frame Differencing', 'Background Subtraction', 'Blob Detection']
    },
    yolo: {
      title: '04. Object Classification (YOLO / OpenCV DNN)',
      desc: 'Classifies detected regions into Car, SUV, Bike, and Van with bounding boxes, confidence scores, and persistent tracking IDs.',
      tags: ['YOLOv8', 'OpenCV DNN', 'Multi-Class Tracking']
    },
    roi: {
      title: '05. No-Parking Zone Violation Checker',
      desc: 'Uses point-in-polygon geometry against the defined ROI and tracks dwell time. Once a vehicle stays parked past the configured threshold, a violation is confirmed.',
      tags: ['Polygon ROI', 'Dwell-Time Validation', 'False-Alert Reduction']
    },
    alert: {
      title: '06. Alerts, Alarm & Data Logging',
      desc: 'Triggers an audio alarm (Web Audio API), starts a 10-second MP4 clip recording, dispatches a WhatsApp alert (PyWhatKit concept), and logs the event to the CSV-exportable table.',
      tags: ['Audio Alarm', '10s MP4 Clip', 'PyWhatKit WhatsApp', 'CSV Logging']
    }
  };

  document.querySelectorAll('.arch-node').forEach(node => {
    node.addEventListener('click', () => {
      document.querySelectorAll('.arch-node').forEach(n => n.classList.remove('active'));
      node.classList.add('active');
      const s = STAGES[node.dataset.stage];
      if (!s) return;
      document.getElementById('detailTitle').textContent = s.title;
      document.getElementById('detailDesc').textContent = s.desc;
      document.getElementById('detailTags').innerHTML = s.tags.map(t => `<span class="tag">${t}</span>`).join('');
    });
  });

  // Export CSV
  exportCsvBtn.addEventListener('click', () => {
    const header = 'Time,Track ID,Type,Confidence,Dwell,Clip,Alert\n';
    const rows = violationLogs.map(r => `${r.time},${r.id},${r.type},${r.confidence},${r.dwell},${r.clip},${r.alert}`).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nopark-ai-violations.csv';
    a.click();
    URL.revokeObjectURL(url);
  });

  // Seed initial traffic
  spawnVehicle({ forcePark: true });
  spawnVehicle();
  spawnVehicle();
  renderChart();
  requestAnimationFrame(step);
})();
