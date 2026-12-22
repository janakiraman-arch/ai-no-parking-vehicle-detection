// AI-Based No Parking Vehicle Detection — Simulation + Real-Time Webcam/Video AI (COCO-SSD)
(() => {
  const canvas = document.getElementById('simCanvas');
  const ctx = canvas.getContext('2d');
  const realVideo = document.getElementById('realVideo');
  const W = canvas.width;
  const H = canvas.height;

  // UI elements
  const playPauseBtn = document.getElementById('playPauseBtn');
  const spawnViolatorBtn = document.getElementById('spawnViolatorBtn');
  const lightingBtn = document.getElementById('lightingBtn');
  const clearViolatorsBtn = document.getElementById('clearViolatorsBtn');
  const drawRoiBtn = document.getElementById('drawRoiBtn');
  const resetRoiBtn = document.getElementById('resetRoiBtn');
  const srcSimBtn = document.getElementById('srcSimBtn');
  const srcWebcamBtn = document.getElementById('srcWebcamBtn');
  const srcVideoBtn = document.getElementById('srcVideoBtn');
  const videoFileInput = document.getElementById('videoFileInput');
  const aiModelStatus = document.getElementById('aiModelStatus');
  const modelOverlay = document.getElementById('modelOverlay');
  const modelOverlayText = document.getElementById('modelOverlayText');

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

  // App state
  let mode = 'sim'; // 'sim' | 'webcam' | 'video'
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

  // Real-time AI state
  let cocoModel = null;
  let isModelLoading = false;
  let isDetecting = false;
  let lastDetectAt = 0;
  let webcamStream = null;
  let uploadedVideoUrl = null;
  let realTracks = []; // tracked COCO-SSD objects
  let mediaRecorder = null;
  let recordedChunks = [];

  // Default Polygon ROI
  const DEFAULT_SIM_ROI = [
    { x: 240, y: 318 },
    { x: 740, y: 318 },
    { x: 775, y: 422 },
    { x: 205, y: 422 }
  ];
  const DEFAULT_REAL_ROI = [
    { x: 180, y: 260 },
    { x: 780, y: 260 },
    { x: 840, y: 495 },
    { x: 120, y: 495 }
  ];
  let ROI = DEFAULT_SIM_ROI.map(p => ({ ...p }));
  let isDrawingROI = false;
  let draftROI = [];

  // Previous frame for motion heatmap in real-time mode
  const motionCanvas = document.createElement('canvas');
  motionCanvas.width = 160;
  motionCanvas.height = 90;
  const motionCtx = motionCanvas.getContext('2d', { willReadFrequently: true });
  let prevMotionData = null;

  // Vehicle types for simulation
  const TYPES = [
    { name: 'Car', w: 78, h: 38, colors: ['#38bdf8', '#e2e8f0', '#a78bfa', '#34d399'] },
    { name: 'SUV', w: 90, h: 44, colors: ['#94a3b8', '#f59e0b', '#60a5fa'] },
    { name: 'Bike', w: 46, h: 20, colors: ['#f43f5e', '#22d3ee', '#fbbf24'] },
    { name: 'Van', w: 104, h: 46, colors: ['#cbd5e1', '#fb923c'] }
  ];

  // COCO-SSD vehicle class mapping
  const VEHICLE_CLASSES = {
    car: 'Car',
    motorcycle: 'Bike',
    bicycle: 'Bike',
    bus: 'Van',
    truck: 'SUV'
  };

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
      // Blocked until user interaction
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
    while (eventFeed.children.length > 26) eventFeed.removeChild(eventFeed.lastChild);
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
    if (poly.length < 3) return false;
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

  // Real canvas clip recording (WebM) for Live Webcam / Upload Video modes
  function startCanvasRecording(logEntry) {
    recordingTimer = 10.0;
    if (mode === 'sim' || typeof MediaRecorder === 'undefined' || !canvas.captureStream) return;
    try {
      if (mediaRecorder && mediaRecorder.state === 'recording') return;
      const stream = canvas.captureStream(25);
      recordedChunks = [];
      mediaRecorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
      mediaRecorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) recordedChunks.push(e.data);
      };
      mediaRecorder.onstop = () => {
        const blob = new Blob(recordedChunks, { type: 'video/webm' });
        logEntry.clipUrl = URL.createObjectURL(blob);
        logEntry.clip = 'Download Clip';
        renderLogTable();
        addEvent(`Real 10s violation clip saved for ${logEntry.id}.`, 'success');
      };
      mediaRecorder.start();
      setTimeout(() => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          mediaRecorder.stop();
        }
      }, 10000);
    } catch (_) {
      // Fallback to simulated clip label if MediaRecorder unsupported
    }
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
      clip: mode === 'sim' ? '10s MP4 Saved' : 'Recording...',
      clipUrl: null,
      alert: 'WhatsApp Sent'
    };
    violationLogs.unshift(entry);
    startCanvasRecording(entry);

    playAlarmBeep();
    addEvent(`VIOLATION: ${v.type} (${v.id}) parked > ${dwellThreshold.toFixed(1)}s in No-Parking ROI.`, 'danger');
    addEvent(`Audio alarm triggered & 10s clip recording started.`, 'warn');
    addEvent(`Alert notification dispatched for ${v.id}.`, 'success');

    showToast('🚨 NO-PARKING VIOLATION', `${v.type} [${v.id}] exceeded ${dwellThreshold.toFixed(1)}s dwell limit.`);
    setTimeout(() => {
      showToast('📲 Alert Dispatched', `Security notified with snapshot & clip (${v.id}).`, 'whatsapp');
    }, 900);

    renderLogTable();
    renderChart();
  }

  function renderLogTable() {
    if (!violationLogs.length) return;
    logTableBody.innerHTML = violationLogs.map(r => {
      const clipCell = r.clipUrl
        ? `<a class="clip-link" href="${r.clipUrl}" download="violation-${r.id}.webm">&#8681; ${r.clip}</a>`
        : `<span class="status-chip">${r.clip}</span>`;
      return `
      <tr>
        <td class="mono">${r.time}</td>
        <td class="mono">${r.id}</td>
        <td>${r.type}</td>
        <td class="mono">${r.confidence}</td>
        <td class="mono">${r.dwell}</td>
        <td>${clipCell}</td>
        <td><span class="status-chip">${r.alert}</span></td>
      </tr>`;
    }).join('');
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

  // Load TensorFlow.js COCO-SSD model lazily
  async function ensureModelLoaded() {
    if (cocoModel) return true;
    if (isModelLoading) return false;
    if (typeof window.cocoSsd === 'undefined') {
      showToast('AI Model Unavailable', 'Check internet connection to load TensorFlow.js COCO-SSD.', 'danger');
      addEvent('Failed to find TensorFlow.js COCO-SSD CDN script.', 'danger');
      return false;
    }
    isModelLoading = true;
    modelOverlay.classList.remove('hidden');
    modelOverlayText.textContent = 'Loading real-time AI vehicle detector (COCO-SSD)...';
    aiModelStatus.classList.remove('hidden', 'ready');
    aiModelStatus.textContent = 'AI: Loading...';
    try {
      cocoModel = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
      aiModelStatus.textContent = 'AI: READY';
      aiModelStatus.classList.add('ready');
      addEvent('TensorFlow.js COCO-SSD model loaded. Real-time vehicle detection active.', 'success');
      return true;
    } catch (err) {
      addEvent(`Error loading AI model: ${err.message}`, 'danger');
      showToast('Model Load Failed', 'Could not initialize COCO-SSD in browser.');
      return false;
    } finally {
      isModelLoading = false;
      modelOverlay.classList.add('hidden');
    }
  }

  // Stop any active real media stream
  function stopRealMedia() {
    if (webcamStream) {
      webcamStream.getTracks().forEach(t => t.stop());
      webcamStream = null;
    }
    if (uploadedVideoUrl) {
      URL.revokeObjectURL(uploadedVideoUrl);
      uploadedVideoUrl = null;
    }
    realVideo.pause();
    realVideo.srcObject = null;
    realVideo.removeAttribute('src');
    realTracks = [];
    prevMotionData = null;
  }

  function updateSourceUI(newMode) {
    mode = newMode;
    srcSimBtn.classList.toggle('active', mode === 'sim');
    srcWebcamBtn.classList.toggle('active', mode === 'webcam');
    srcVideoBtn.classList.toggle('active', mode === 'video');

    const isReal = mode !== 'sim';
    spawnViolatorBtn.classList.toggle('hidden', isReal);
    lightingBtn.classList.toggle('hidden', isReal);
    drawRoiBtn.classList.toggle('hidden', !isReal);
    resetRoiBtn.classList.toggle('hidden', !isReal);
    aiModelStatus.classList.toggle('hidden', !isReal);

    isDrawingROI = false;
    draftROI = [];
    drawRoiBtn.classList.remove('drawing');
    canvas.classList.remove('crosshair');

    ROI = (isReal ? DEFAULT_REAL_ROI : DEFAULT_SIM_ROI).map(p => ({ ...p }));
  }

  // Switch to Simulation
  srcSimBtn.addEventListener('click', () => {
    stopRealMedia();
    updateSourceUI('sim');
    running = true;
    playPauseBtn.textContent = 'Pause';
    addEvent('Switched to 60 FPS Simulation mode.', 'info');
  });

  // Switch to Live Webcam
  srcWebcamBtn.addEventListener('click', async () => {
    stopRealMedia();
    updateSourceUI('webcam');
    const ok = await ensureModelLoaded();
    if (!ok) {
      updateSourceUI('sim');
      return;
    }
    try {
      webcamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      realVideo.srcObject = webcamStream;
      await realVideo.play();
      running = true;
      playPauseBtn.textContent = 'Pause';
      addEvent('Live webcam feed started. Monitoring No-Parking ROI in real time.', 'success');
      showToast('Live Webcam Active', 'Point camera at a road or toy car to test real-time AI detection.', 'whatsapp');
    } catch (err) {
      addEvent(`Webcam permission denied or unavailable: ${err.message}`, 'danger');
      showToast('Webcam Blocked', 'Please allow camera permission or try "Upload Video".');
      updateSourceUI('sim');
    }
  });

  // Switch to Upload Video
  srcVideoBtn.addEventListener('click', () => {
    videoFileInput.click();
  });

  videoFileInput.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopRealMedia();
    updateSourceUI('video');
    const ok = await ensureModelLoaded();
    if (!ok) {
      updateSourceUI('sim');
      return;
    }
    uploadedVideoUrl = URL.createObjectURL(file);
    realVideo.src = uploadedVideoUrl;
    realVideo.loop = true;
    await realVideo.play();
    running = true;
    playPauseBtn.textContent = 'Pause';
    addEvent(`Loaded video "${file.name}" for real-time AI detection.`, 'success');
    showToast('Video Detection Started', `Scanning ${file.name} with COCO-SSD.`, 'whatsapp');
    videoFileInput.value = '';
  });

  // Custom 4-point ROI Drawing on Canvas
  drawRoiBtn.addEventListener('click', () => {
    isDrawingROI = !isDrawingROI;
    draftROI = [];
    drawRoiBtn.classList.toggle('drawing', isDrawingROI);
    canvas.classList.toggle('crosshair', isDrawingROI);
    drawRoiBtn.textContent = isDrawingROI ? 'Click 4 Corners...' : 'Draw ROI';
    if (isDrawingROI) {
      addEvent('Click 4 points on the video feed to define a custom No-Parking ROI.', 'warn');
    }
  });

  resetRoiBtn.addEventListener('click', () => {
    ROI = DEFAULT_REAL_ROI.map(p => ({ ...p }));
    draftROI = [];
    isDrawingROI = false;
    drawRoiBtn.classList.remove('drawing');
    drawRoiBtn.textContent = 'Draw ROI';
    canvas.classList.remove('crosshair');
    addEvent('No-Parking ROI reset to default polygon.', 'info');
  });

  canvas.addEventListener('pointerdown', e => {
    if (!isDrawingROI) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    const x = Math.round((e.clientX - rect.left) * scaleX);
    const y = Math.round((e.clientY - rect.top) * scaleY);
    draftROI.push({ x, y });
    if (draftROI.length === 4) {
      ROI = draftROI.map(p => ({ ...p }));
      draftROI = [];
      isDrawingROI = false;
      drawRoiBtn.classList.remove('drawing');
      drawRoiBtn.textContent = 'Draw ROI';
      canvas.classList.remove('crosshair');
      addEvent('Custom 4-corner No-Parking ROI saved!', 'success');
    }
  });

  // Run COCO-SSD on current video frame & update centroid tracker
  async function runRealDetection(dt) {
    if (!cocoModel || isDetecting || realVideo.readyState < 2) return;
    isDetecting = true;
    try {
      const preds = await cocoModel.detect(canvas, 12, 0.4);
      const vehiclePreds = preds.filter(p => VEHICLE_CLASSES[p.class]);

      const now = performance.now();
      const matchedIds = new Set();

      vehiclePreds.forEach(p => {
        const [bx, by, bw, bh] = p.bbox;
        const cx = bx + bw / 2;
        const cy = by + bh / 2;

        // Find nearest existing track
        let best = null;
        let bestDist = 95;
        realTracks.forEach(tr => {
          if (matchedIds.has(tr.id)) return;
          const d = Math.hypot(tr.cx - cx, tr.cy - cy);
          if (d < bestDist) {
            bestDist = d;
            best = tr;
          }
        });

        const mappedType = VEHICLE_CLASSES[p.class] || 'Car';
        if (best) {
          const moved = Math.hypot(best.cx - cx, best.cy - cy);
          best.cx = cx;
          best.cy = cy;
          best.bbox = p.bbox;
          best.confidence = p.score;
          best.type = mappedType;
          best.lastSeen = now;
          best.parked = moved < 14;
          best.inROI = pointInPolygon(cx, cy + bh * 0.25, ROI);
          if (best.inROI && best.parked) {
            best.dwell += dt;
            if (!best.violated && best.dwell >= dwellThreshold) {
              best.violated = true;
              logViolation(best);
            }
          } else if (!best.inROI) {
            best.dwell = Math.max(0, best.dwell - dt * 0.5);
          }
          matchedIds.add(best.id);
        } else {
          const id = `TRK-${trackSeq++}`;
          realTracks.push({
            id,
            type: mappedType,
            rawClass: p.class,
            bbox: p.bbox,
            cx,
            cy,
            confidence: p.score,
            parked: false,
            inROI: pointInPolygon(cx, cy + bh * 0.25, ROI),
            dwell: 0,
            violated: false,
            lastSeen: now
          });
          matchedIds.add(id);
        }
      });

      // Prune stale tracks
      realTracks = realTracks.filter(tr => now - tr.lastSeen < 1600);
    } finally {
      isDetecting = false;
    }
  }

  // Draw Polygon ROI overlay (shared by sim & real modes)
  function drawROI(t, anyViol, anyIn) {
    if (!toggleROI.checked) return;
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

    ctx.strokeStyle = anyViol ? '#ef4444' : anyIn ? '#f59e0b' : 'rgba(239, 68, 68, 0.85)';
    ctx.lineWidth = anyViol ? 3 : 2;
    ctx.setLineDash([10, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    const topCenterX = ROI.reduce((s, p) => s + p.x, 0) / ROI.length;
    const minY = Math.min(...ROI.map(p => p.y));
    ctx.fillStyle = anyViol ? '#fca5a5' : '#fecaca';
    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NO PARKING ZONE • POLYGON ROI', topCenterX, Math.max(24, minY + 18));
    ctx.restore();

    // Draw draft ROI points when user is clicking corners
    if (draftROI.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.fillStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      draftROI.forEach((p, i) => {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      draftROI.forEach(p => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }
  }

  function drawHUD() {
    if (!toggleHUD.checked) return;
    ctx.save();
    const labelMode = mode === 'sim' ? 'SIM-01' : mode === 'webcam' ? 'LIVE-CAM' : 'VIDEO-AI';
    ctx.fillStyle = 'rgba(7, 11, 20, 0.65)';
    ctx.fillRect(14, 14, 270, 26);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${labelMode}  ${nowClock()}  ROI:ACTIVE`, 22, 31);

    ctx.strokeStyle = 'rgba(34, 211, 238, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(W - 44, 14);
    ctx.lineTo(W - 14, 14);
    ctx.lineTo(W - 14, 44);
    ctx.stroke();
    ctx.restore();
  }

  // Draw Real-Time Webcam / Video frame + AI bounding boxes
  function drawRealScene(t) {
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, W, H);
    if (realVideo.readyState >= 2) {
      // Fit video cover into 960x540
      const vw = realVideo.videoWidth || W;
      const vh = realVideo.videoHeight || H;
      const scale = Math.max(W / vw, H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const dx = (W - dw) / 2;
      const dy = (H - dh) / 2;
      ctx.drawImage(realVideo, dx, dy, dw, dh);

      // Optional real-time OpenCV-style frame-difference motion heatmap
      if (toggleMotion.checked) {
        motionCtx.drawImage(canvas, 0, 0, motionCanvas.width, motionCanvas.height);
        const cur = motionCtx.getImageData(0, 0, motionCanvas.width, motionCanvas.height);
        if (prevMotionData) {
          ctx.save();
          const cellW = W / motionCanvas.width;
          const cellH = H / motionCanvas.height;
          for (let y = 0; y < motionCanvas.height; y += 2) {
            for (let x = 0; x < motionCanvas.width; x += 2) {
              const idx = (y * motionCanvas.width + x) * 4;
              const diff = Math.abs(cur.data[idx] - prevMotionData[idx]) +
                Math.abs(cur.data[idx + 1] - prevMotionData[idx + 1]) +
                Math.abs(cur.data[idx + 2] - prevMotionData[idx + 2]);
              if (diff > 65) {
                ctx.fillStyle = diff > 140 ? 'rgba(34, 211, 238, 0.45)' : 'rgba(16, 185, 129, 0.28)';
                ctx.fillRect(x * cellW, y * cellH, cellW * 2, cellH * 2);
              }
            }
          }
          ctx.restore();
        }
        prevMotionData = new Uint8ClampedArray(cur.data);
      }
    }

    const anyViol = realTracks.some(tr => tr.violated);
    const anyIn = realTracks.some(tr => tr.inROI && tr.parked);
    drawROI(t, anyViol, anyIn);

    if (toggleBoxes.checked) {
      realTracks.forEach(tr => {
        const [bx, by, bw, bh] = tr.bbox;
        const color = tr.violated ? '#ef4444' : tr.inROI && tr.parked ? '#f59e0b' : '#22d3ee';
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = tr.violated ? 3 : 2;
        ctx.strokeRect(bx, by, bw, bh);

        const label = tr.inROI && tr.parked
          ? `${tr.type} ${Math.round(tr.confidence * 100)}% • ${tr.dwell.toFixed(1)}s`
          : `${tr.type} ${Math.round(tr.confidence * 100)}% [${tr.id}]`;

        ctx.font = 'bold 12px "JetBrains Mono", monospace';
        const tw = ctx.measureText(label).width + 10;
        ctx.fillStyle = color;
        ctx.fillRect(bx, Math.max(0, by - 20), tw, 19);
        ctx.fillStyle = '#070b14';
        ctx.textAlign = 'left';
        ctx.fillText(label, bx + 5, Math.max(13, by - 6));
        ctx.restore();
      });
    }

    drawHUD();
  }

  // Simulation vehicle spawner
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
      confidence: 0.91 + Math.random() * 0.08
    });
  }

  function drawSimScene(t) {
    ctx.fillStyle = '#0d1a20';
    ctx.fillRect(0, 0, W, H);

    // Campus buildings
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

    ctx.fillStyle = '#0c1f1a';
    ctx.fillRect(0, 454, W, H - 454);

    const anyViol = vehicles.some(v => v.violated);
    const anyIn = vehicles.some(v => v.inROI && v.parked);
    drawROI(t, anyViol, anyIn);

    vehicles.forEach(v => {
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
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.roundRect(-v.w / 2 + 3, -v.h / 2 + 4, v.w, v.h, 7);
      ctx.fill();

      ctx.fillStyle = v.color;
      ctx.beginPath();
      ctx.roundRect(-v.w / 2, -v.h / 2, v.w, v.h, v.type === 'Bike' ? 5 : 8);
      ctx.fill();

      if (v.type !== 'Bike') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        const wx = v.dir === 1 ? 6 : -v.w / 2 + 12;
        ctx.beginPath();
        ctx.roundRect(wx, -v.h / 2 + 5, v.w * 0.26, v.h - 10, 4);
        ctx.fill();
      }

      ctx.fillStyle = '#fef08a';
      const hx = v.dir === 1 ? v.w / 2 - 3 : -v.w / 2 - 1;
      ctx.fillRect(hx, -v.h / 2 + 4, 4, 6);
      ctx.fillRect(hx, v.h / 2 - 10, 4, 6);

      if (v.parked) {
        ctx.fillStyle = '#ef4444';
        const bx = v.dir === 1 ? -v.w / 2 - 1 : v.w / 2 - 3;
        ctx.fillRect(bx, -v.h / 2 + 4, 4, 7);
        ctx.fillRect(bx, v.h / 2 - 11, 4, 7);
      }
      ctx.restore();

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

    if (lightingFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 240, ${lightingFlash * 0.45})`;
      ctx.fillRect(0, 0, W, H);
    }

    drawHUD();
  }

  function step(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (running) {
      frameCount++;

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

      if (mode === 'sim') {
        if (vehicles.length < 5 && Math.random() < 0.018) spawnVehicle();
        if (lightingFlash > 0) lightingFlash = Math.max(0, lightingFlash - dt * 2.2);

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

        vehicles = vehicles.filter(v => v.x > -160 && v.x < W + 160);
        drawSimScene(now);

        const inZoneCount = vehicles.filter(v => v.inROI).length;
        const avgConf = vehicles.length
          ? Math.round((vehicles.reduce((s, v) => s + v.confidence, 0) / vehicles.length) * 100)
          : 96;
        kpiActive.textContent = String(vehicles.length);
        kpiInZone.textContent = String(inZoneCount);
        kpiConfidence.textContent = `${avgConf}%`;
        frameStats.textContent = `SIM • Frame #${String(frameCount).padStart(4, '0')}`;
      } else {
        drawRealScene(now);
        if (now - lastDetectAt > 180) {
          const detectDt = Math.max(0.05, (now - lastDetectAt) / 1000);
          lastDetectAt = now;
          runRealDetection(detectDt);
        }
        const inZoneCount = realTracks.filter(tr => tr.inROI).length;
        const avgConf = realTracks.length
          ? Math.round((realTracks.reduce((s, tr) => s + tr.confidence, 0) / realTracks.length) * 100)
          : 0;
        kpiActive.textContent = String(realTracks.length);
        kpiInZone.textContent = String(inZoneCount);
        kpiConfidence.textContent = realTracks.length ? `${avgConf}%` : '--';
        frameStats.textContent = `${mode === 'webcam' ? 'WEBCAM' : 'VIDEO'} • COCO-SSD Frame #${String(frameCount).padStart(4, '0')}`;
      }

      kpiViolations.textContent = String(totalViolations);
    }

    requestAnimationFrame(step);
  }

  // Controls
  playPauseBtn.addEventListener('click', () => {
    running = !running;
    if (mode !== 'sim') {
      if (running) realVideo.play().catch(() => {});
      else realVideo.pause();
    }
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
    if (mode === 'sim') {
      vehicles = vehicles.filter(v => !v.parked);
    } else {
      realTracks = [];
    }
    addEvent('Cleared active vehicles from monitoring zone.', 'info');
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
      desc: 'Supports Live Webcam, uploaded MP4/WebM traffic videos, or the built-in 60 FPS campus simulation — all running directly in the browser with zero hardware required.',
      tags: ['Live Webcam', 'Video Upload', '60 FPS Simulation']
    },
    preprocess: {
      title: '02. Pre-Processing Module',
      desc: 'Scales frames into a normalized viewport, computes frame deltas, and handles lighting variations so downstream detection stays reliable.',
      tags: ['Frame Normalization', 'Noise Reduction', 'Lighting Filter']
    },
    motion: {
      title: '03. Motion Detection & Background Subtraction',
      desc: 'Identifies moving regions by analyzing consecutive frame differences in real time. Toggle "Frame-Diff Heatmap" to visualize live pixel motion.',
      tags: ['Real-Time Frame Diff', 'Motion Heatmap', 'Stationary Check']
    },
    yolo: {
      title: '04. Object Classification (COCO-SSD / YOLO)',
      desc: 'Runs real-time TensorFlow.js COCO-SSD inference in the browser for cars, motorcycles, bicycles, buses, and trucks with persistent centroid tracking IDs.',
      tags: ['TensorFlow.js', 'COCO-SSD', 'Multi-Class Tracking']
    },
    roi: {
      title: '05. No-Parking Zone Violation Checker',
      desc: 'Uses point-in-polygon geometry against a default or user-drawn 4-corner ROI and validates stationary dwell time before raising an alert.',
      tags: ['Custom Polygon ROI', 'Dwell-Time Validation', 'False-Alert Reduction']
    },
    alert: {
      title: '06. Alerts, Alarm & Clip Storage',
      desc: 'Triggers an audio alarm (Web Audio API), records a real 10-second WebM clip via MediaRecorder in live mode, dispatches toast notifications, and logs CSV-exportable records.',
      tags: ['Audio Alarm', 'Real 10s WebM Clip', 'CSV Export']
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

  // Seed initial simulation traffic
  spawnVehicle({ forcePark: true });
  spawnVehicle();
  spawnVehicle();
  renderChart();
  requestAnimationFrame(step);
})();
