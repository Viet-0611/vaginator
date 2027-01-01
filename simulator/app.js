/* BandMap Studio — iPhone 14 + Xiaomi Smart Band 11 Dual Simulator */
(() => {
  'use strict';

  // ---- Presets & Fallback Route (TP.HCM) ----
  const PRESETS = {
    'ben-thanh':    { name: 'Chợ Bến Thành',     lat: 10.7725, lng: 106.6980 },
    'tan-son-nhat': { name: 'Sân bay Tân Sơn Nhất', lat: 10.8185, lng: 106.6588 },
    'landmark-81':  { name: 'Landmark 81',       lat: 10.7950, lng: 106.7218 },
    'ho-con-rua':   { name: 'Hồ Con Rùa',        lat: 10.7827, lng: 106.6959 }
  };

  // Fallback polyline Bến Thành -> Landmark 81 (used instantly before/without OSRM)
  const FALLBACK_ROUTE = [
    [10.7725, 106.6980], [10.7736, 106.7003], [10.7745, 106.7024],
    [10.7755, 106.7045], [10.7768, 106.7056], [10.7785, 106.7072],
    [10.7804, 106.7090], [10.7824, 106.7109], [10.7848, 106.7126],
    [10.7872, 106.7147], [10.7897, 106.7164], [10.7918, 106.7186],
    [10.7935, 106.7204], [10.7950, 106.7218]
  ];
  const FALLBACK_STEPS = [
    { dist: 450,  maneuver: 'straight', name: 'Lê Lợi',                loc: [10.7725, 106.6980] },
    { dist: 380,  maneuver: 'left',     name: 'Pasteur',               loc: [10.7745, 106.7024] },
    { dist: 820,  maneuver: 'right',    name: 'Lê Duẩn',               loc: [10.7768, 106.7056] },
    { dist: 1200, maneuver: 'left',     name: 'Nguyễn Hữu Cảnh',       loc: [10.7824, 106.7109] },
    { dist: 650,  maneuver: 'slight-right', name: 'Đường vào Vinhomes', loc: [10.7918, 106.7186] },
    { dist: 0,    maneuver: 'arrive',   name: 'Landmark 81',           loc: [10.7950, 106.7218] }
  ];

  // ---- App State ----
  const state = {
    origin: { ...PRESETS['ben-thanh'] },
    dest: { ...PRESETS['landmark-81'] },
    lat: PRESETS['ben-thanh'].lat,
    lng: PRESETS['ben-thanh'].lng,
    heading: 62,        // degrees 0..360 (0 = North)
    targetHeading: 62,
    speedKmh: 0,
    vehicle: 'driving', // driving (motorbike) | car | foot
    routeCoords: FALLBACK_ROUTE.slice(),
    routeSteps: FALLBACK_STEPS.slice(),
    routeCumDist: [],
    totalDistM: 0,
    totalDurationS: 720,
    routeIndexFloat: 0,
    simRunning: false,
    simSpeedMult: 1,
    bandMode: 'map',    // map | turn | compass
    bandRotate: true,   // heading-up
    bandLightMap: false,
    phoneHeadingMode: false,
    audioEnabled: true,
    usingRealGps: false,
    lastAlertKey: '',
    currentStepIdx: 0,
    manualKeys: { up: false, down: false, left: false, right: false }
  };

  // BroadcastChannel for popup Mi Band sync
  const bc = ('BroadcastChannel' in window) ? new BroadcastChannel('bandmap_sync') : null;
  const isPopMode = new URLSearchParams(location.search).get('mode') === 'band';

  // ---- DOM refs ----
  const $ = (id) => document.getElementById(id);
  const canvas = $('bandCanvas');
  const ctx = canvas.getContext('2d');

  // ---- Math / Geo Helpers ----
  const R = 6371000;
  const toRad = (d) => d * Math.PI / 180;
  const toDeg = (r) => r * 180 / Math.PI;

  function haversine(lat1, lng1, lat2, lng2) {
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 +
              Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function bearing(lat1, lng1, lat2, lng2) {
    const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
    const x = Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
              Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  function lerpAngle(a, b, t) {
    const diff = ((b - a + 540) % 360) - 180;
    return (a + diff * t + 360) % 360;
  }

  function formatDist(m) {
    if (m >= 1000) return (m / 1000).toFixed(1) + ' km';
    const r = Math.max(0, Math.round(m / 5) * 5);
    return r + ' m';
  }
  function formatDistShort(m) {
    if (m >= 1000) return (m / 1000).toFixed(1) + 'km';
    return Math.max(0, Math.round(m / 10) * 10) + 'm';
  }

  function maneuverArrow(type) {
    const map = {
      'left': '↰', 'sharp-left': '⮠', 'slight-left': '↖',
      'right': '↱', 'sharp-right': '⮢', 'slight-right': '↗',
      'uturn': '↶', 'roundabout': '⟳', 'arrive': '🏁', 'straight': '↑'
    };
    return map[type] || '↑';
  }

  function maneuverLabel(type) {
    const map = {
      'left': 'Rẽ trái', 'sharp-left': 'Rẽ gắt trái', 'slight-left': 'Chếch trái',
      'right': 'Rẽ phải', 'sharp-right': 'Rẽ gắt phải', 'slight-right': 'Chếch phải',
      'uturn': 'Quay đầu', 'roundabout': 'Vòng xuyến', 'arrive': 'Đã đến nơi', 'straight': 'Đi thẳng'
    };
    return map[type] || 'Đi thẳng';
  }

  function cardinalVi(deg) {
    const dirs = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
    return 'Hướng ' + dirs[Math.round(deg / 45) % 8];
  }

  function computeCumDist() {
    state.routeCumDist = [0];
    let total = 0;
    for (let i = 1; i < state.routeCoords.length; i++) {
      total += haversine(
        state.routeCoords[i - 1][0], state.routeCoords[i - 1][1],
        state.routeCoords[i][0], state.routeCoords[i][1]
      );
      state.routeCumDist.push(total);
    }
    state.totalDistM = total;
  }

  function findCoordAtDist(d) {
    if (!state.routeCoords.length) return { lat: state.lat, lng: state.lng, hdg: state.heading, idx: 0 };
    const clamped = Math.max(0, Math.min(state.totalDistM, d));
    for (let i = 1; i < state.routeCumDist.length; i++) {
      if (clamped <= state.routeCumDist[i]) {
        const segStart = state.routeCumDist[i - 1];
        const segLen = Math.max(0.001, state.routeCumDist[i] - segStart);
        const t = (clamped - segStart) / segLen;
        const p0 = state.routeCoords[i - 1];
        const p1 = state.routeCoords[i];
        return {
          lat: p0[0] + (p1[0] - p0[0]) * t,
          lng: p0[1] + (p1[1] - p0[1]) * t,
          hdg: bearing(p0[0], p0[1], p1[0], p1[1]),
          idx: i - 1 + t
        };
      }
    }
    const last = state.routeCoords[state.routeCoords.length - 1];
    return { lat: last[0], lng: last[1], hdg: state.heading, idx: state.routeCoords.length - 1 };
  }

  // ---- Audio Chime (Turn Alert) ----
  let audioCtx = null;
  function playChime(isUrgent = false) {
    if (!state.audioEnabled) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isUrgent ? 880 : 620, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(isUrgent ? 1120 : 780, audioCtx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.3);
    } catch (_) {}
  }

  function triggerBandVibe(text, urgent = false) {
    const bezel = $('bandBezel');
    const ring = $('bandVibeRing');
    const toast = $('bandToast');
    bezel.classList.remove('vibrating');
    void bezel.offsetWidth;
    bezel.classList.add('vibrating');

    ring.classList.remove('hidden');
    ring.style.animation = 'none';
    void ring.offsetWidth;
    ring.style.animation = '';

    toast.textContent = text;
    toast.classList.remove('hidden');
    clearTimeout(triggerBandVibe._t);
    triggerBandVibe._t = setTimeout(() => {
      toast.classList.add('hidden');
      ring.classList.add('hidden');
    }, 1800);

    playChime(urgent);
  }

  // ---- Leaflet Phone Map Setup ----
  const map = L.map('phoneMap', {
    center: [state.lat, state.lng],
    zoom: 15,
    zoomControl: false,
    attributionControl: true
  });

  // Clean Google-Maps-like light tiles (CartoDB Voyager)
  L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
    attribution: '© OpenStreetMap · CARTO',
    maxZoom: 19
  }).addTo(map);

  const routeLineBg = L.polyline(state.routeCoords, {
    color: '#1d4ed8', weight: 8, opacity: 0.28, lineJoin: 'round', lineCap: 'round'
  }).addTo(map);
  const routeLine = L.polyline(state.routeCoords, {
    color: '#007aff', weight: 5, opacity: 0.95, lineJoin: 'round', lineCap: 'round'
  }).addTo(map);

  const destMarker = L.circleMarker([state.dest.lat, state.dest.lng], {
    radius: 8, color: '#fff', weight: 3, fillColor: '#ef4444', fillOpacity: 1
  }).addTo(map);

  const userIcon = L.divIcon({
    className: '',
    html: `<div class="user-puck"><div class="puck-cone" id="puckCone"></div><div class="puck-dot"></div></div>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22]
  });
  const userMarker = L.marker([state.lat, state.lng], { icon: userIcon, draggable: true }).addTo(map);

  userMarker.on('drag', (e) => {
    const pos = e.target.getLatLng();
    state.targetHeading = bearing(state.lat, state.lng, pos.lat, pos.lng);
    state.lat = pos.lat;
    state.lng = pos.lng;
    state.simRunning = false;
    updateStartBtn();
  });

  map.on('click', (e) => {
    state.dest = {
      name: `Điểm chọn (${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)})`,
      lat: e.latlng.lat,
      lng: e.latlng.lng
    };
    destMarker.setLatLng([state.dest.lat, state.dest.lng]);
    fetchRoute(true);
  });

  // ---- Routing (OSRM real turn-by-turn) ----
  async function fetchRoute(fit = false) {
    state.origin = { name: 'Vị trí của tôi', lat: state.lat, lng: state.lng };
    const profile = state.vehicle === 'foot' ? 'foot' : 'driving';
    const url = `https://router.project-osrm.org/route/v1/${profile}/${state.origin.lng},${state.origin.lat};${state.dest.lng},${state.dest.lat}?overview=full&geometries=geojson&steps=true`;

    $('sheetDestName').textContent = `Đang tìm đường → ${state.dest.name}`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('OSRM failed');
      const data = await res.json();
      if (!data.routes || !data.routes.length) throw new Error('No route');

      const r = data.routes[0];
      state.routeCoords = r.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      state.totalDurationS = state.vehicle === 'driving' ? r.duration * 0.88 : r.duration;
      state.routeSteps = [];

      const rawSteps = r.legs[0].steps || [];
      rawSteps.forEach((s) => {
        const m = s.maneuver || {};
        let type = 'straight';
        if (m.type === 'arrive') type = 'arrive';
        else if (m.type === 'roundabout') type = 'roundabout';
        else if (m.modifier) {
          if (m.modifier.includes('sharp left')) type = 'sharp-left';
          else if (m.modifier.includes('slight left')) type = 'slight-left';
          else if (m.modifier.includes('left')) type = 'left';
          else if (m.modifier.includes('sharp right')) type = 'sharp-right';
          else if (m.modifier.includes('slight right')) type = 'slight-right';
          else if (m.modifier.includes('right')) type = 'right';
          else if (m.modifier.includes('uturn')) type = 'uturn';
        }
        state.routeSteps.push({
          dist: s.distance || 0,
          maneuver: type,
          name: s.name || (type === 'arrive' ? state.dest.name : 'Đường tiếp theo'),
          loc: [m.location[1], m.location[0]]
        });
      });

      applyRoute(fit);
    } catch (_) {
      // Offline / rate-limit fallback: build smooth direct route with turns
      state.routeCoords = buildFallbackPath(state.lat, state.lng, state.dest.lat, state.dest.lng);
      state.routeSteps = [
        { dist: 400, maneuver: 'straight', name: 'Lộ trình hiện tại', loc: [state.lat, state.lng] },
        { dist: 600, maneuver: 'right',    name: 'Đường hướng đích',  loc: state.routeCoords[Math.floor(state.routeCoords.length / 2)] },
        { dist: 0,   maneuver: 'arrive',   name: state.dest.name,     loc: [state.dest.lat, state.dest.lng] }
      ];
      applyRoute(fit);
    }
  }

  function buildFallbackPath(lat1, lng1, lat2, lng2) {
    const pts = [];
    const steps = 16;
    const midLat = (lat1 + lat2) / 2 + (lng2 - lng1) * 0.08;
    const midLng = (lng1 + lng2) / 2 - (lat2 - lat1) * 0.08;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const lat = (1 - t) * (1 - t) * lat1 + 2 * (1 - t) * t * midLat + t * t * lat2;
      const lng = (1 - t) * (1 - t) * lng1 + 2 * (1 - t) * t * midLng + t * t * lng2;
      pts.push([lat, lng]);
    }
    return pts;
  }

  function applyRoute(fit) {
    computeCumDist();
    routeLineBg.setLatLngs(state.routeCoords);
    routeLine.setLatLngs(state.routeCoords);
    destMarker.setLatLng([state.dest.lat, state.dest.lng]);
    state.routeProgressM = 0;
    state.lastAlertKey = '';
    if (state.routeCoords.length > 1) {
      state.targetHeading = bearing(state.routeCoords[0][0], state.routeCoords[0][1], state.routeCoords[1][0], state.routeCoords[1][1]);
      state.heading = state.targetHeading;
    }
    renderStepsDrawer();
    updateSheetSummary();
    if (fit) {
      map.fitBounds(routeLine.getBounds(), { padding: [55, 55] });
    }
  }

  function renderStepsDrawer() {
    const drawer = $('stepsDrawer');
    drawer.innerHTML = state.routeSteps.map((s, idx) => `
      <div class="step-row ${idx === state.currentStepIdx ? 'current' : ''}">
        <span>${maneuverArrow(s.maneuver)}</span>
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${maneuverLabel(s.maneuver)} · ${s.name}</span>
        <span class="sr-dist">${s.dist > 0 ? formatDistShort(s.dist) : ''}</span>
      </div>
    `).join('');
  }

  function updateSheetSummary() {
    const remainM = Math.max(0, state.totalDistM - (state.routeProgressM || 0));
    const speedBase = state.vehicle === 'foot' ? 1.4 : (state.vehicle === 'car' ? 9.5 : 8.2); // m/s
    const etaSec = remainM / speedBase;
    const mins = Math.max(1, Math.round(etaSec / 60));
    const arrive = new Date(Date.now() + etaSec * 1000);
    const hh = String(arrive.getHours()).padStart(2, '0');
    const mm = String(arrive.getMinutes()).padStart(2, '0');

    $('sheetDestName').textContent = `→ ${state.dest.name}`;
    $('sheetEta').textContent = remainM < 15 ? 'Đã đến!' : `${mins} phút`;
    $('sheetDist').textContent = formatDist(remainM);
    $('sheetArrive').textContent = `Đến ${hh}:${mm}`;
    return { remainM, mins, hh, mm };
  }

  // ---- Search (Nominatim OpenStreetMap) ----
  let searchTimer = null;
  $('searchInput').addEventListener('input', (e) => {
    const q = e.target.value.trim();
    $('btnClearSearch').classList.toggle('hidden', !q);
    clearTimeout(searchTimer);
    if (q.length < 2) {
      $('searchResults').classList.add('hidden');
      return;
    }
    searchTimer = setTimeout(async () => {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=vn&q=${encodeURIComponent(q)}`);
        const items = await res.json();
        const box = $('searchResults');
        if (!items.length) {
          box.innerHTML = `<div class="search-item"><strong>Không tìm thấy</strong><span>Thử từ khóa ngắn hơn (vd: Bến Thành, Quận 1)</span></div>`;
        } else {
          box.innerHTML = items.map(it => {
            const title = it.display_name.split(',')[0];
            const sub = it.display_name.split(',').slice(1, 3).join(',');
            return `<div class="search-item" data-lat="${it.lat}" data-lng="${it.lon}" data-name="${title}"><strong>${title}</strong><span>${sub}</span></div>`;
          }).join('');
        }
        box.classList.remove('hidden');
        box.querySelectorAll('.search-item[data-lat]').forEach(el => {
          el.addEventListener('click', () => {
            state.dest = { name: el.dataset.name, lat: parseFloat(el.dataset.lat), lng: parseFloat(el.dataset.lng) };
            $('searchInput').value = el.dataset.name;
            box.classList.add('hidden');
            fetchRoute(true);
          });
        });
      } catch (_) {}
    }, 350);
  });

  $('btnClearSearch').addEventListener('click', () => {
    $('searchInput').value = '';
    $('btnClearSearch').classList.add('hidden');
    $('searchResults').classList.add('hidden');
  });

  // ---- Turn Calculation ----
  function getNextTurnInfo() {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < state.routeSteps.length; i++) {
      const s = state.routeSteps[i];
      const d = haversine(state.lat, state.lng, s.loc[0], s.loc[1]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const nextIdx = Math.min(state.routeSteps.length - 1, bestIdx + 1);
    const cur = state.routeSteps[nextIdx] || state.routeSteps[0];
    const distToTurn = haversine(state.lat, state.lng, cur.loc[0], cur.loc[1]);
    const afterNext = state.routeSteps[Math.min(state.routeSteps.length - 1, nextIdx + 1)];
    if (nextIdx !== state.currentStepIdx) {
      state.currentStepIdx = nextIdx;
      renderStepsDrawer();
    }
    return { cur, distToTurn, afterNext, stepIdx: nextIdx };
  }

  // ---- Mi Band 11 High-FPS Canvas Mini-Map ----
  function drawBandMapCanvas(turnInfo) {
    const t0 = performance.now();
    const W = 212, H = 520;
    const cx = W / 2, cy = 315; // user sits lower-center like Google Maps
    const scale = 0.62;         // px per meter (approx zoom 16.5)

    // Theme palette (OLED dark vs clean daylight)
    const pal = state.bandLightMap ? {
      bg: '#eef2f6',
      grid: '#dbe4ee',
      gridMajor: '#cbd5e1',
      routeDone: '#94a3b8',
      routeGlow: 'rgba(2,132,199,0.22)',
      route: '#0284c7',
      text: '#0f172a'
    } : {
      bg: '#08101c',
      grid: 'rgba(148,163,184,0.10)',
      gridMajor: 'rgba(148,163,184,0.22)',
      routeDone: '#334155',
      routeGlow: 'rgba(56,189,248,0.26)',
      route: '#38bdf8',
      text: '#ffffff'
    };

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);

    // Project lat/lng -> local meters -> rotated canvas px
    const cosLat = Math.cos(toRad(state.lat));
    const rotRad = state.bandRotate ? toRad(-state.heading) : 0;
    const cosR = Math.cos(rotRad), sinR = Math.sin(rotRad);

    function project(lat, lng) {
      const mx = (lng - state.lng) * 111320 * cosLat;
      const my = (lat - state.lat) * 111320;
      const rx = mx * cosR - my * sinR;
      const ry = mx * sinR + my * cosR;
      return [cx + rx * scale, cy - ry * scale];
    }

    // Simplified vector road grid scrolling smoothly with real GPS movement
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotRad);
    const cellM = 120; // street block size
    const offX = ((state.lng * 111320 * cosLat) % cellM + cellM) % cellM;
    const offY = ((state.lat * 111320) % cellM + cellM) % cellM;
    const stepPx = cellM * scale;

    ctx.lineWidth = 4;
    ctx.strokeStyle = pal.grid;
    for (let x = -480; x <= 480; x += stepPx) {
      const px = x - offX * scale;
      ctx.beginPath(); ctx.moveTo(px, -480); ctx.lineTo(px, 480); ctx.stroke();
    }
    for (let y = -480; y <= 480; y += stepPx) {
      const py = y + offY * scale;
      ctx.beginPath(); ctx.moveTo(-480, py); ctx.lineTo(480, py); ctx.stroke();
    }
    // Major avenues every 3 blocks
    ctx.lineWidth = 7;
    ctx.strokeStyle = pal.gridMajor;
    for (let i = -3; i <= 3; i++) {
      const px = i * stepPx * 3 - offX * scale;
      const py = i * stepPx * 3 + offY * scale;
      ctx.beginPath(); ctx.moveTo(px, -480); ctx.lineTo(px, 480); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-480, py); ctx.lineTo(480, py); ctx.stroke();
    }
    ctx.restore();

    // Draw Route Polyline (simplified for speed)
    if (state.routeCoords.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Glow pass
      ctx.beginPath();
      state.routeCoords.forEach(([lat, lng], i) => {
        const [x, y] = project(lat, lng);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = pal.routeGlow;
      ctx.lineWidth = 14;
      ctx.stroke();

      // Core crisp line
      ctx.strokeStyle = pal.route;
      ctx.lineWidth = 6;
      ctx.stroke();
    }

    // Highlight next turn point
    if (turnInfo && turnInfo.cur && turnInfo.cur.loc) {
      const [tx, ty] = project(turnInfo.cur.loc[0], turnInfo.cur.loc[1]);
      ctx.beginPath();
      ctx.arc(tx, ty, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }

    // Destination pin
    const [dx, dy] = project(state.dest.lat, state.dest.lng);
    ctx.beginPath();
    ctx.arc(dx, dy, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();

    // User Heading Cone + Chevron Puck
    ctx.save();
    ctx.translate(cx, cy);
    const puckRot = state.bandRotate ? 0 : toRad(state.heading);
    ctx.rotate(puckRot);

    // Direction cone
    const grad = ctx.createRadialGradient(0, 0, 4, 0, 0, 52);
    grad.addColorStop(0, 'rgba(56,189,248,0.48)');
    grad.addColorStop(1, 'rgba(56,189,248,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 52, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
    ctx.closePath();
    ctx.fill();

    // Crisp arrow chevron
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(10, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-10, 10);
    ctx.closePath();
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();

    const renderMs = (performance.now() - t0);
    return renderMs;
  }

  // ---- Main Sync & Render Loop (60 FPS) ----
  let lastTs = performance.now();
  let lastPacketTs = 0;
  let frameCount = 0;
  let fpsTs = performance.now();

  function tick(ts) {
    const dt = Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;

    // 1. Handle Manual WASD / Arrow Keys
    const k = state.manualKeys;
    const manualActive = k.up || k.down || k.left || k.right;
    if (manualActive) {
      if (state.simRunning) { state.simRunning = false; updateStartBtn(); }
      if (k.left) state.targetHeading = (state.targetHeading - 110 * dt + 360) % 360;
      if (k.right) state.targetHeading = (state.targetHeading + 110 * dt) % 360;
      state.heading = lerpAngle(state.heading, state.targetHeading, 0.28);

      const moveSpeedMps = state.vehicle === 'foot' ? 3.5 : (state.vehicle === 'car' ? 18 : 14);
      let dir = 0;
      if (k.up) dir = 1;
      else if (k.down) dir = -0.6;
      if (dir !== 0) {
        const distM = dir * moveSpeedMps * dt * state.simSpeedMult;
        const rad = toRad(state.heading);
        state.lat += (Math.cos(rad) * distM) / 111320;
        state.lng += (Math.sin(rad) * distM) / (111320 * Math.cos(toRad(state.lat)));
        state.speedKmh = Math.abs(moveSpeedMps * 3.6 * dir * state.simSpeedMult);
      } else {
        state.speedKmh = 0;
      }
    }
    // 2. Handle Auto-Drive along route
    else if (state.simRunning && state.totalDistM > 0) {
      const baseMps = state.vehicle === 'foot' ? 2.2 : (state.vehicle === 'car' ? 11.5 : 9.8);
      const stepM = baseMps * state.simSpeedMult * dt;
      state.routeProgressM = (state.routeProgressM || 0) + stepM;
      if (state.routeProgressM >= state.totalDistM) {
        state.routeProgressM = state.totalDistM;
        state.simRunning = false;
        updateStartBtn();
        triggerBandVibe('🏁 Đã đến nơi!', true);
      }
      const pos = findCoordAtDist(state.routeProgressM);
      state.lat = pos.lat;
      state.lng = pos.lng;
      state.targetHeading = pos.hdg;
      state.heading = lerpAngle(state.heading, state.targetHeading, 0.16);
      state.speedKmh = Math.round(baseMps * 3.6 * state.simSpeedMult);
      $('routeScrubber').value = Math.round((state.routeProgressM / state.totalDistM) * 1000);
      $('routeProgressPct').textContent = Math.round((state.routeProgressM / state.totalDistM) * 100) + '%';
    } else if (!state.usingRealGps) {
      state.speedKmh = Math.max(0, state.speedKmh * 0.85);
      state.heading = lerpAngle(state.heading, state.targetHeading, 0.12);
    }

    // 3. Update iPhone Map marker + heading cone
    userMarker.setLatLng([state.lat, state.lng]);
    const cone = document.getElementById('puckCone');
    if (cone) cone.style.transform = `rotate(${state.heading}deg)`;
    if (state.simRunning || manualActive || state.phoneHeadingMode) {
      map.panTo([state.lat, state.lng], { animate: false });
    }

    // 4. Compute Turn & Update UI
    const turnInfo = getNextTurnInfo();
    const sum = updateSheetSummary();
    const arrow = maneuverArrow(turnInfo.cur.maneuver);
    const label = maneuverLabel(turnInfo.cur.maneuver);
    const distShort = formatDistShort(turnInfo.distToTurn);

    $('phoneSpeed').textContent = Math.round(state.speedKmh);
    $('tbArrow').textContent = arrow;
    $('tbDist').textContent = formatDist(turnInfo.distToTurn);
    $('tbRoad').textContent = `${label} · ${turnInfo.cur.name}`;

    // Dynamic Island
    $('diArrow').textContent = arrow;
    $('diDist').textContent = distShort;
    $('diEta').textContent = `${sum.mins}'`;
    const activeNav = state.simRunning || manualActive;
    $('dynamicIsland').classList.toggle('nav-active', activeNav);
    $('diNav').classList.toggle('hidden', !activeNav);
    $('phoneTurnBanner').classList.toggle('hidden', !activeNav);

    // Mi Band Mode 1 (Map)
    $('bmArrow').textContent = arrow;
    $('bmDist').textContent = distShort;
    $('bmRoad').textContent = turnInfo.cur.name;
    $('bmSpeed').textContent = Math.round(state.speedKmh);
    $('bmEta').textContent = `${sum.mins}'`;
    $('bmHeading').textContent = `${Math.round(state.heading)}°`;

    // Mi Band Mode 2 (Minimal Turn-by-Turn)
    $('btArrow').textContent = arrow;
    $('btDist').textContent = formatDist(turnInfo.distToTurn);
    $('btRoad').textContent = `${label} vào ${turnInfo.cur.name}`;
    const pct = Math.max(5, Math.min(100, 100 - (turnInfo.distToTurn / 500) * 100));
    $('btProgress').style.width = `${pct}%`;
    $('btNext').textContent = turnInfo.afterNext ? `Tiếp: ${maneuverArrow(turnInfo.afterNext.maneuver)} ${formatDistShort(turnInfo.afterNext.dist)}` : 'Sắp đến nơi';
    $('btSpeed').textContent = Math.round(state.speedKmh);
    $('btRemain').textContent = (sum.remainM / 1000).toFixed(1);
    $('btEta').textContent = `${sum.mins}'`;

    // Mi Band Mode 3 (Compass)
    $('compassDial').setAttribute('transform', `rotate(${-state.heading} 90 90)`);
    $('bcDeg').textContent = Math.round(state.heading);
    $('bcCard').textContent = cardinalVi(state.heading);
    $('bcCoords').textContent = `${state.lat.toFixed(4)}, ${state.lng.toFixed(4)}`;

    // Turn Alert Vibration Triggers (200m / 50m / arrive)
    if (state.simRunning && turnInfo.distToTurn < 55 && turnInfo.distToTurn > 10) {
      const key = `${turnInfo.stepIdx}-50`;
      if (state.lastAlertKey !== key) {
        state.lastAlertKey = key;
        triggerBandVibe(`${arrow} ${label} ngay`, true);
      }
    } else if (state.simRunning && turnInfo.distToTurn < 200 && turnInfo.distToTurn > 140) {
      const key = `${turnInfo.stepIdx}-200`;
      if (state.lastAlertKey !== key) {
        state.lastAlertKey = key;
        triggerBandVibe(`${arrow} ${distShort} · ${label}`, false);
      }
    }

    // Draw Canvas
    const renderMs = drawBandMapCanvas(turnInfo);

    // Packet Inspector (~6 Hz throttle for readability)
    if (ts - lastPacketTs > 160) {
      lastPacketTs = ts;
      const pkt = {
        lat: +state.lat.toFixed(5),
        lng: +state.lng.toFixed(5),
        hdg: Math.round(state.heading),
        spd: Math.round(state.speedKmh),
        trn: turnInfo.cur.maneuver,
        dst: Math.round(turnInfo.distToTurn),
        rd: turnInfo.cur.name.slice(0, 18),
        eta: sum.mins
      };
      const raw = JSON.stringify(pkt);
      const bytes = new Blob([raw]).size;
      $('packetBytes').textContent = `${bytes}B`;
      $('metricBytes').textContent = bytes;
      $('metricMs').textContent = renderMs.toFixed(1);
      $('packetBox').textContent = JSON.stringify(pkt, null, 2);

      if (bc && !isPopMode) {
        bc.postMessage({ type: 'sync', state: pkt, routeCoords: state.routeCoords, dest: state.dest });
      }
    }

    // FPS Counter
    frameCount++;
    if (ts - fpsTs >= 1000) {
      $('metricFps').textContent = Math.min(60, frameCount);
      frameCount = 0;
      fpsTs = ts;
    }

    requestAnimationFrame(tick);
  }

  // ---- BroadcastChannel receiver for popup Mi Band window ----
  if (isPopMode && bc) {
    document.body.classList.add('only-band');
    $('workspace').classList.add('only-band');
    $('panelControls').classList.add('hidden');
    bc.onmessage = (e) => {
      if (e.data && e.data.type === 'sync') {
        const p = e.data.state;
        state.lat = p.lat; state.lng = p.lng;
        state.heading = p.hdg; state.targetHeading = p.hdg;
        state.speedKmh = p.spd;
        if (e.data.routeCoords) state.routeCoords = e.data.routeCoords;
        if (e.data.dest) state.dest = e.data.dest;
      }
    };
  }

  // ---- Controls Wiring ----
  function updateStartBtn() {
    const btn = $('btnStartDrive');
    btn.classList.toggle('running', state.simRunning);
    $('btnStartLabel').textContent = state.simRunning ? 'Tạm dừng mô phỏng' : 'Chạy thử lộ trình';
  }

  $('btnStartDrive').addEventListener('click', () => {
    if (state.routeProgressM >= state.totalDistM - 5) state.routeProgressM = 0;
    state.simRunning = !state.simRunning;
    updateStartBtn();
  });

  $('btnStopNav').addEventListener('click', () => {
    state.simRunning = false;
    updateStartBtn();
  });

  $('btnNextStep').addEventListener('click', () => {
    $('stepsDrawer').classList.toggle('hidden');
  });

  $('routeScrubber').addEventListener('input', (e) => {
    const ratio = Number(e.target.value) / 1000;
    state.routeProgressM = state.totalDistM * ratio;
    const pos = findCoordAtDist(state.routeProgressM);
    state.lat = pos.lat; state.lng = pos.lng;
    state.heading = pos.hdg; state.targetHeading = pos.hdg;
    $('routeProgressPct').textContent = Math.round(ratio * 100) + '%';
    map.panTo([state.lat, state.lng], { animate: false });
  });

  // Preset Chips
  document.querySelectorAll('.poi-chips .chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const p = PRESETS[btn.dataset.dest];
      if (!p) return;
      state.dest = { ...p };
      $('searchInput').value = p.name;
      fetchRoute(true);
    });
  });

  // Vehicle mode
  document.querySelectorAll('#vehicleGroup .veh').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#vehicleGroup .veh').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.vehicle = btn.dataset.mode;
      fetchRoute(false);
    });
  });

  // View mode (Dual / Only Band)
  document.querySelectorAll('#viewModeGroup .seg').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#viewModeGroup .seg').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      $('workspace').classList.toggle('only-band', btn.dataset.view === 'band');
      setTimeout(() => map.invalidateSize(), 200);
    });
  });

  // Band mode switch (pills + tap screen)
  const bandModes = ['map', 'turn', 'compass'];
  function setBandMode(mode) {
    state.bandMode = mode;
    $('bandMapView').classList.toggle('active', mode === 'map');
    $('bandTurnView').classList.toggle('active', mode === 'turn');
    $('bandCompassView').classList.toggle('active', mode === 'compass');
    document.querySelectorAll('#bandModeGroup .seg').forEach(b => b.classList.toggle('active', b.dataset.bmode === mode));
    document.querySelectorAll('#bandDots .bdot').forEach(b => b.classList.toggle('active', b.dataset.bmode === mode));
  }
  document.querySelectorAll('#bandModeGroup .seg').forEach(btn => {
    btn.addEventListener('click', () => setBandMode(btn.dataset.bmode));
  });
  $('bandScreen').addEventListener('click', () => {
    const next = bandModes[(bandModes.indexOf(state.bandMode) + 1) % bandModes.length];
    setBandMode(next);
  });

  // Speed multiplier
  document.querySelectorAll('#speedGroup .seg').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#speedGroup .seg').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.simSpeedMult = Number(btn.dataset.speed);
    });
  });

  // Toggles
  $('btnBandRotate').addEventListener('click', () => {
    state.bandRotate = !state.bandRotate;
    $('btnBandRotate').classList.toggle('active', state.bandRotate);
    $('bandRotateState').textContent = state.bandRotate ? 'BẬT' : 'TẮT';
  });

  $('btnMuteAudio').addEventListener('click', () => {
    state.audioEnabled = !state.audioEnabled;
    $('btnMuteAudio').classList.toggle('active', state.audioEnabled);
    $('muteState').textContent = state.audioEnabled ? 'BẬT' : 'TẮT';
  });

  $('btnThemeToggle').addEventListener('click', () => {
    state.bandLightMap = !state.bandLightMap;
  });

  $('btnPopBand').addEventListener('click', () => {
    window.open(location.pathname + '?mode=band', 'MiBand11', 'width=380,height=720');
  });

  $('btnHeadingMode').addEventListener('click', () => {
    state.phoneHeadingMode = !state.phoneHeadingMode;
    $('btnHeadingMode').classList.toggle('active', state.phoneHeadingMode);
  });

  $('btnRecenter').addEventListener('click', () => {
    map.setView([state.lat, state.lng], 16, { animate: true });
  });

  // Real browser Geolocation + Heading
  let gpsWatchId = null;
  $('btnRealGps').addEventListener('click', () => {
    if (!navigator.geolocation) return alert('Trình duyệt không hỗ trợ GPS.');
    if (gpsWatchId !== null) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
      state.usingRealGps = false;
      $('btnRealGps').classList.remove('active');
      return;
    }
    state.usingRealGps = true;
    state.simRunning = false;
    updateStartBtn();
    $('btnRealGps').classList.add('active');
    gpsWatchId = navigator.geolocation.watchPosition((pos) => {
      const { latitude, longitude, heading, speed } = pos.coords;
      if (heading !== null && !Number.isNaN(heading)) {
        state.targetHeading = heading;
      } else {
        state.targetHeading = bearing(state.lat, state.lng, latitude, longitude);
      }
      state.lat = latitude;
      state.lng = longitude;
      if (speed !== null && !Number.isNaN(speed)) state.speedKmh = speed * 3.6;
      map.panTo([state.lat, state.lng], { animate: true });
    }, () => {
      alert('Không lấy được GPS (hãy cấp quyền vị trí hoặc dùng WASD để di chuyển thử).');
      state.usingRealGps = false;
      $('btnRealGps').classList.remove('active');
    }, { enableHighAccuracy: true, maximumAge: 500 });
  });

  // Keyboard WASD / Arrow Keys
  const keyMap = {
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right'
  };
  window.addEventListener('keydown', (e) => {
    if (document.activeElement === $('searchInput')) return;
    const k = keyMap[e.code];
    if (k) {
      e.preventDefault();
      state.manualKeys[k] = true;
      const btn = document.querySelector(`.dpad-btn[data-key="${k}"]`);
      if (btn) btn.classList.add('pressed');
    }
  });
  window.addEventListener('keyup', (e) => {
    const k = keyMap[e.code];
    if (k) {
      state.manualKeys[k] = false;
      const btn = document.querySelector(`.dpad-btn[data-key="${k}"]`);
      if (btn) btn.classList.remove('pressed');
    }
  });

  // D-Pad mouse/touch hold
  document.querySelectorAll('.dpad-btn[data-key]').forEach(btn => {
    const k = btn.dataset.key;
    const down = (e) => { e.preventDefault(); state.manualKeys[k] = true; btn.classList.add('pressed'); };
    const up = () => { state.manualKeys[k] = false; btn.classList.remove('pressed'); };
    btn.addEventListener('mousedown', down);
    btn.addEventListener('touchstart', down, { passive: false });
    window.addEventListener('mouseup', up);
    window.addEventListener('touchend', up);
  });
  $('btnPauseManual').addEventListener('click', () => {
    state.simRunning = false;
    state.speedKmh = 0;
    updateStartBtn();
  });

  // Live Clock on Band
  function updateClock() {
    const now = new Date();
    $('bandClock').textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  updateClock();
  setInterval(updateClock, 15000);

  // Init
  computeCumDist();
  fetchRoute(true);
  requestAnimationFrame(tick);
})();
