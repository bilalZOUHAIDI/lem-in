/*======================================================================
  Lem-in Visualizer — Application Logic
  Self-contained JS parser + solver + SVG animation.
  Falls back to the Go /api/solve endpoint when a backend is running.
======================================================================*/

// ---------- Parser (ports Go antfarm.ParseInput) ----------
function parseInput(input) {
  const lines = input.split("\n");
  const farm = {
    ants: 0,
    rooms: {},
    links: {},
    start: null,
    end: null,
    roomOrder: [],
  };
  let expectStart = false;
  let expectEnd = false;
  let antsParsed = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line === "##start") { expectStart = true; continue; }
    if (line === "##end")   { expectEnd = true;  continue; }
    if (line.startsWith("#")) continue;

    if (!antsParsed) {
      const n = Number(line);
      if (!Number.isInteger(n) || n <= 0) {
        throw new Error("ERROR: invalid data format, invalid number of ants");
      }
      farm.ants = n;
      antsParsed = true;
      continue;
    }

    if (isLink(line)) {
      const [r1, r2] = line.split("-");
      if (!(r1 in farm.rooms)) throw new Error("ERROR: invalid data format, link to unknown room: " + r1);
      if (!(r2 in farm.rooms)) throw new Error("ERROR: invalid data format, link to unknown room: " + r2);
      if (r1 === r2) throw new Error("ERROR: invalid data format, room links to itself: " + r1);
      addLink(farm, r1, r2);
      continue;
    }

    const room = parseRoom(line);
    if (room.name.startsWith("L") || room.name.startsWith("#")) {
      throw new Error("ERROR: invalid data format, invalid room name: " + room.name);
    }
    if (room.name.includes(" ")) {
      throw new Error("ERROR: invalid data format, room name contains spaces: " + room.name);
    }
    if (room.name in farm.rooms) {
      throw new Error("ERROR: invalid data format, duplicate room: " + room.name);
    }
    farm.rooms[room.name] = room;
    farm.roomOrder.push(room.name);

    if (expectStart) { farm.start = room.name; expectStart = false; }
    if (expectEnd)   { farm.end   = room.name; expectEnd = false; }
  }

  if (!antsParsed) throw new Error("ERROR: invalid data format, no number of ants found");
  if (!farm.start) throw new Error("ERROR: invalid data format, no start room found");
  if (!farm.end)   throw new Error("ERROR: invalid data format, no end room found");

  return farm;
}

function isLink(line) {
  if (line.includes(" ")) return false;
  const parts = line.split("-");
  return parts.length === 2 && parts[0] !== "" && parts[1] !== "";
}

function parseRoom(line) {
  const parts = line.split(/\s+/);
  if (parts.length !== 3) throw new Error("invalid room line: " + line);
  return { name: parts[0], x: Number(parts[1]), y: Number(parts[2]) };
}

function addLink(farm, r1, r2) {
  if (!farm.links[r1]) farm.links[r1] = [];
  if (!farm.links[r2]) farm.links[r2] = [];
  if (!farm.links[r1].includes(r2)) farm.links[r1].push(r2);
  if (!farm.links[r2].includes(r1)) farm.links[r2].push(r1);
}

// ---------- Solver (ports Go antfarm.Solve) ----------
function solve(farm) {
  const paths = findShortestPaths(farm);
  if (paths.length === 0) {
    throw new Error("ERROR: invalid data format, no path between start and end");
  }
  paths.sort((a, b) => a.length - b.length);

  const turns = simulateAnts(farm, paths);

  const seen = new Set();
  const links = [];
  for (const r1 of Object.keys(farm.links)) {
    for (const r2 of farm.links[r1]) {
      const key = r1 < r2 ? r1 + "-" + r2 : r2 + "-" + r1;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push([r1, r2]);
    }
  }

  return {
    ants: farm.ants,
    rooms: farm.rooms,
    links,
    start: farm.start,
    end: farm.end,
    turns,
  };
}

function findShortestPaths(farm) {
  const dist = bfsDistances(farm, farm.start);
  if (!(farm.end in dist)) return [];

  const paths = [];
  const current = [];
  const visited = {};

  function dfs(node) {
    current.push(node);
    visited[node] = true;
    if (node === farm.end) {
      paths.push([...current]);
    } else {
      for (const neighbor of farm.links[node] || []) {
        if (!visited[neighbor] && dist[neighbor] === dist[node] + 1) {
          dfs(neighbor);
        }
      }
    }
    visited[node] = false;
    current.pop();
  }

  dfs(farm.start);
  return paths;
}

function bfsDistances(farm, start) {
  const dist = { [start]: 0 };
  const q = [start];
  while (q.length) {
    const node = q.shift();
    for (const neighbor of farm.links[node] || []) {
      if (!(neighbor in dist)) {
        dist[neighbor] = dist[node] + 1;
        q.push(neighbor);
      }
    }
  }
  return dist;
}

function simulateAnts(farm, paths) {
  const antCount = farm.ants;
  const end = farm.end;

  const antPath = new Array(antCount + 1);
  for (let i = 1; i <= antCount; i++) antPath[i] = (i - 1) % paths.length;

  const antPos = new Array(antCount + 1).fill(0);
  const finished = new Array(antCount + 1).fill(false);
  let finishedCount = 0;
  const roomOccupant = {};

  const turns = [];

  while (finishedCount < antCount) {
    const moves = [];
    for (let ant = antCount; ant >= 1; ant--) {
      if (finished[ant]) continue;
      const p = paths[antPath[ant]];

      if (antPos[ant] === 0) {
        if (p.length < 2) continue;
        const firstRoom = p[1];
        if (firstRoom === end) {
          moves.push({ ant, room: end });
          finished[ant] = true; finishedCount++; antPos[ant] = -1;
        } else if (roomOccupant[firstRoom] === undefined || roomOccupant[firstRoom] === 0) {
          roomOccupant[firstRoom] = ant;
          antPos[ant] = 1;
          moves.push({ ant, room: firstRoom });
        }
      } else if (antPos[ant] > 0) {
        const curIdx = antPos[ant];
        if (curIdx >= p.length - 1) continue;
        const nextRoom = p[curIdx + 1];
        const curRoom = p[curIdx];
        if (nextRoom === end) {
          roomOccupant[curRoom] = 0;
          moves.push({ ant, room: end });
          finished[ant] = true; finishedCount++; antPos[ant] = -1;
        } else if (roomOccupant[nextRoom] === undefined || roomOccupant[nextRoom] === 0) {
          roomOccupant[curRoom] = 0;
          roomOccupant[nextRoom] = ant;
          antPos[ant] = curIdx + 1;
          moves.push({ ant, room: nextRoom });
        }
      }
    }
    if (moves.length) turns.push(moves);
    if (turns.length > 10000) break;
  }
  return turns;
}

// ---------- DOM refs ----------
const fileInput = document.getElementById('fileInput');
const pasteInput = document.getElementById('pasteInput');
const loadSample = document.getElementById('loadSample');
const solveBtn = document.getElementById('solveBtn');
const playBtn = document.getElementById('playBtn');
const stepBackBtn = document.getElementById('stepBack');
const stepFwdBtn = document.getElementById('stepFwd');
const resetBtn = document.getElementById('resetBtn');
const speedInput = document.getElementById('speed');
const speedValue = document.getElementById('speedValue');
const vizWrap = document.getElementById('vizWrap');
const viz = document.getElementById('viz');
const headerStatus = document.getElementById('headerStatus');
const cornerText = document.getElementById('cornerText');
const cornerDot = document.getElementById('cornerDot');
const turnNumEl = document.getElementById('turnNum');
const turnTotalEl = document.getElementById('turnTotal');
const antsAtEndEl = document.getElementById('antsAtEnd');
const antsTotalEl = document.getElementById('antsTotal');
const statAnts = document.getElementById('statAnts');
const statRooms = document.getElementById('statRooms');
const statLinks = document.getElementById('statLinks');
const statTurns = document.getElementById('statTurns');
const metaStart = document.getElementById('metaStart');
const metaEnd = document.getElementById('metaEnd');
const moveLog = document.getElementById('moveLog');
const clearLog = document.getElementById('clearLog');
const vizMeta = document.getElementById('vizMeta');

// ---------- State ----------
let solution = null;
let svg = null;
let roomElements = {}; // name -> room <g> element
let linkElements = []; // {el, a, b}
let roomPositions = {};
let frames = [];
let currentFrame = 0;
let progress = 0;
let playing = false;
let lastTime = 0;
let animId = null;

// ---------- Build frames ----------
function buildFrames(sol) {
  const ants = sol.ants;
  const frames = [];
  const initial = {};
  for (let a = 1; a <= ants; a++) initial[a] = sol.start;
  frames.push(initial);
  for (const turn of sol.turns) {
    const prev = frames[frames.length - 1];
    const next = { ...prev };
    for (const m of turn) next[m.ant] = m.room;
    frames.push(next);
  }
  return frames;
}

function countAtEnd(frame) {
  let c = 0;
  for (const a of Object.keys(frame)) {
    if (frame[a] === solution.end) c++;
  }
  return c;
}

// ---------- Layout ----------
function computeLayout(sol) {
  if (!sol || !sol.rooms || Object.keys(sol.rooms).length === 0) {
    throw new Error('No rooms to render');
  }
  const rooms = sol.rooms;
  const xs = [], ys = [];
  for (const r of Object.values(rooms)) { xs.push(r.x); ys.push(r.y); }
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const rect = vizWrap ? vizWrap.getBoundingClientRect() : { width: 0, height: 0 };
  const width = rect.width || 900;
  const height = rect.height || 560;
  const pad = 70;
  const rangeX = maxX - minX || 1;
  const rangeY = maxY - minY || 1;
  const scale = Math.min((width - 2 * pad) / rangeX, (height - 2 * pad) / rangeY);
  const pos = {};
  for (const [name, r] of Object.entries(rooms)) {
    pos[name] = { x: pad + (r.x - minX) * scale, y: pad + (r.y - minY) * scale };
  }
  return pos;
}

function antPosAt(frameIndex, antId) {
  const frame = frames[frameIndex];
  if (!frame) return null;
  return roomPositions[frame[antId]] || null;
}
function antPosInterpolated(frameIndex, t, antId) {
  const p0 = antPosAt(frameIndex, antId);
  const p1 = antPosAt(frameIndex + 1, antId);
  if (!p0 || !p1) return p0;
  return { x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t };
}

// ---------- Render ----------
function clearViz() {
  viz.innerHTML = '';
  svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  viz.appendChild(svg);
  roomElements = {};
  linkElements = [];
}

function drawStatic(sol) {
  // Links
  for (const [a, b] of sol.links) {
    const pa = roomPositions[a], pb = roomPositions[b];
    if (!pa || !pb) continue;
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('class', 'link');
    line.setAttribute('x1', pa.x); line.setAttribute('y1', pa.y);
    line.setAttribute('x2', pb.x); line.setAttribute('y2', pb.y);
    svg.appendChild(line);
    linkElements.push({ el: line, a, b });
  }

  // Rooms
  for (const [name, r] of Object.entries(sol.rooms)) {
    const p = roomPositions[name];
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    let cls = 'room';
    if (name === sol.start) cls += ' start';
    if (name === sol.end)   cls += ' end';
    g.setAttribute('class', cls);
    g.setAttribute('transform', `translate(${p.x},${p.y})`);
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('r', 14);
    g.appendChild(circle);
    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.textContent = name;
    g.appendChild(text);
    svg.appendChild(g);
    roomElements[name] = g;
  }
}

function renderAnts() {
  const old = svg.querySelectorAll('.ant-layer');
  old.forEach(el => el.remove());

  const layer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  layer.setAttribute('class', 'ant-layer');

  const totalFrames = frames.length;
  const t = progress;

  // Highlight active links & rooms for current frame
  const activeRooms = new Set();
  const activeLinks = new Set();
  if (solution && currentFrame < frames.length) {
    const frame = frames[currentFrame];
    const nextFrame = frames[Math.min(currentFrame + 1, totalFrames - 1)];
    for (const [antId, room] of Object.entries(frame)) {
      activeRooms.add(room);
      const nxt = nextFrame[antId];
      if (nxt && nxt !== room) {
        const key = antId < nxt ? antId + "-" + nxt : nxt + "-" + antId;
        // We want room-link, not ant-link. Store by room pair.
        const rkey = room < nxt ? room + "-" + nxt : nxt + "-" + room;
        activeLinks.add(rkey);
      }
    }
  }

  // Update link styles
  for (const le of linkElements) {
    const key = le.a < le.b ? le.a + "-" + le.b : le.b + "-" + le.a;
    le.el.classList.toggle('active', activeLinks.has(key));
  }

  // Update room styles
  for (const [name, g] of Object.entries(roomElements)) {
    g.classList.toggle('active', activeRooms.has(name));
  }

  // Draw ants
  if (solution) {
    for (let a = 1; a <= solution.ants; a++) {
      const p = antPosInterpolated(currentFrame, t, a);
      if (!p) continue;
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('class', 'ant');
      circle.setAttribute('cx', p.x);
      circle.setAttribute('cy', p.y);
      circle.setAttribute('r', 5);
      layer.appendChild(circle);
    }
  }

  svg.appendChild(layer);
}

function updateUI() {
  if (!turnNumEl || !turnTotalEl || !antsAtEndEl || !antsTotalEl || !playBtn ||
      !stepBackBtn || !stepFwdBtn || !resetBtn || !headerStatus || !cornerText || !cornerDot) {
    return;
  }
  turnNumEl.textContent = currentFrame;
  turnTotalEl.textContent = frames.length - 1;
  antsTotalEl.textContent = solution ? solution.ants : 0;
  antsAtEndEl.textContent = frames.length ? countAtEnd(frames[currentFrame]) : 0;

  playBtn.textContent = playing ? '⏸' : '▶';
  stepBackBtn.disabled = playing || currentFrame <= 0;
  stepFwdBtn.disabled = playing || currentFrame >= frames.length - 1;
  resetBtn.disabled = playing || currentFrame <= 0 && frames.length <= 1;

  // Highlight current turn in log
  const turns = moveLog ? moveLog.querySelectorAll('.turn') : [];
  turns.forEach((el, i) => {
    el.classList.toggle('current', i === currentFrame - 1);
  });
  if (turns[currentFrame - 1]) {
    turns[currentFrame - 1].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  headerStatus.className = 'pill status-pill' + (playing ? ' running' : ' ok');
  const dot = headerStatus.querySelector('.dot');
  if (dot) dot.className = 'dot' + (playing ? '' : '');
  cornerText.textContent = playing ? 'Animating…' : 'Ready';
  cornerDot.className = 'corner-dot' + (playing ? ' active' : '');
}

function setStatus(msg) {
  if (cornerText) cornerText.textContent = msg;
}

function showError(msg) {
  const banner = document.getElementById('errorBanner');
  const msgEl = document.getElementById('errorMessage');
  if (banner && msgEl) {
    msgEl.textContent = msg;
    banner.style.display = 'flex';
  }
  console.error('[Lem-in] ' + msg);
}

// Normalize API response (Go uses capitalized keys) to lowercase format
function normalizeSolution(data) {
  if (!data) throw new Error('No solution data received');
  if (data.OK === false || data.error) throw new Error(data.Error || data.error || 'API error');
  return {
    ants: data.ants != null ? data.ants : data.Ants,
    rooms: data.rooms != null ? data.rooms : data.Rooms,
    links: data.links != null ? data.links : data.Links,
    start: data.start != null ? data.start : data.Start,
    end: data.end != null ? data.end : data.End,
    turns: data.turns != null ? data.turns : data.Turns,
  };
}

function showSolution(sol) {
  try {
    solution = sol;
    roomPositions = computeLayout(sol);
    frames = buildFrames(sol);
    currentFrame = 0;
    progress = 0;
    playing = false;

    statAnts.textContent = sol.ants ?? '?';
    statRooms.textContent = sol.rooms ? Object.keys(sol.rooms).length : '?';
    statLinks.textContent = sol.links ? sol.links.length : '?';
    statTurns.textContent = sol.turns ? sol.turns.length : '?';
    metaStart.textContent = sol.start ?? '?';
    metaEnd.textContent = sol.end ?? '?';
    vizMeta.textContent = `${sol.ants ?? '?'} ants • ${sol.rooms ? Object.keys(sol.rooms).length : '?'} rooms • ${sol.links ? sol.links.length : '?'} links • ${sol.turns ? sol.turns.length : '?'} turns`;

    moveLog.innerHTML = '';
    const turns = sol.turns || [];
    turns.forEach((turn, i) => {
      const div = document.createElement('div');
      div.className = 'turn';
      const no = document.createElement('span');
      no.className = 'turn-no';
      no.textContent = `Turn ${i + 1}`;
      const moves = document.createElement('span');
      moves.className = 'moves';
      moves.textContent = (turn || []).map(m => `L${m.ant}-${m.room}`).join(' ');
      div.appendChild(no);
      div.appendChild(moves);
      moveLog.appendChild(div);
    });

    clearViz();
    drawStatic(sol);
    renderAnts();
    updateUI();
    setStatus('Farm loaded — press Play');
  } catch (err) {
    console.error('[Lem-in] showSolution failed:', err);
    showError('Visualization failed: ' + err.message);
    alert('Visualization failed: ' + err.message);
  }
}

// ---------- Solve input (API first, then local JS) ----------
function solveInput(input) {
  solveBtn.disabled = true;
  solveBtn.textContent = 'Solving…';
  setStatus('Solving…');
  console.log('[Lem-in] Solving input:');

  // Try the Go API first; fall back to the local JS solver.
  fetch('/api/solve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input }),
  })
    .then(r => {
      if (!r.ok) throw new Error('API returned ' + r.status);
      return r.json();
    })
    .then(data => {
      console.log('[Lem-in] API response:', data);
      solveBtn.disabled = false;
      solveBtn.textContent = 'Solve & Visualize';
      try {
        const sol = normalizeSolution(data);
        showSolution(sol);
      } catch (e) {
        throw e; // fall through to local solver
      }
    })
    .catch(err => {
      console.log('[Lem-in] API unavailable or error:', err.message, '— using local JS solver');
      solveBtn.disabled = false;
      solveBtn.textContent = 'Solve & Visualize';
      try {
        const farm = parseInput(input);
        const sol = solve(farm);
        console.log('[Lem-in] Local solve result:', {ants: sol.ants, rooms: Object.keys(sol.rooms).length, links: sol.links.length, turns: sol.turns.length});
        showSolution({
          ants: sol.ants,
          rooms: sol.rooms,
          links: sol.links,
          start: sol.start,
          end: sol.end,
          turns: sol.turns,
        });
      } catch (err2) {
        console.error('[Lem-in] Solve failed:', err2);
        showError('Solve failed: ' + err2.message);
        alert('Solve failed: ' + err2.message);
      }
    });
}

// ---------- Playback ----------
function stepForward() {
  if (currentFrame < frames.length - 1) {
    currentFrame++; progress = 0; renderAnts(); updateUI();
  }
}
function stepBackward() {
  if (currentFrame > 0) {
    currentFrame--; progress = 0; renderAnts(); updateUI();
  }
}
function reset() {
  currentFrame = 0; progress = 0; playing = false;
  renderAnts(); updateUI();
}

function loop(timestamp) {
  if (!lastTime) lastTime = timestamp;
  const dt = timestamp - lastTime;
  lastTime = timestamp;

  if (playing && frames.length > 1) {
    const speed = parseInt(speedInput.value, 10) || 8;
    progress += dt * speed / 2000;
    if (progress >= 1) {
      progress = 0;
      if (currentFrame < frames.length - 1) currentFrame++;
      else playing = false;
      updateUI();
    }
    renderAnts();
  }
  animId = requestAnimationFrame(loop);
}

function togglePlay() {
  if (!frames.length) return;
  playing = !playing;
  lastTime = 0;
  updateUI();
  if (playing && !animId) animId = requestAnimationFrame(loop);
}

// ---------- Events ----------
solveBtn.addEventListener('click', () => {
  const text = pasteInput.value.trim();
  if (!text) { alert('Please paste or load a lem-in map first.'); return; }
  solveInput(text);
});

fileInput.addEventListener('change', (e) => {
  const f = e.target.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = (ev) => { pasteInput.value = ev.target.result; solveInput(ev.target.result); };
  reader.readAsText(f);
});

loadSample.addEventListener('click', () => {
  fetch('test0.txt')
    .then(r => r.text())
    .then(text => { pasteInput.value = text; solveInput(text); })
    .catch(() => {
      const sample = `3\n##start\n0 1 0\n1 5 0\n##end\n2 9 0\n0-1\n1-2`;
      pasteInput.value = sample; solveInput(sample);
    });
});

playBtn.addEventListener('click', togglePlay);
stepBackBtn.addEventListener('click', stepBackward);
stepFwdBtn.addEventListener('click', stepForward);
resetBtn.addEventListener('click', reset);
clearLog.addEventListener('click', () => { moveLog.innerHTML = '<div class="log-empty">Log cleared.</div>'; });

speedInput.addEventListener('input', () => {
  speedValue.textContent = speedInput.value + '×';
});

window.addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  if (e.key === 'ArrowRight') stepForward();
  if (e.key === 'ArrowLeft') stepBackward();
  if (e.key === 'Home') reset();
});

window.addEventListener('resize', () => {
  if (!solution) return;
  roomPositions = computeLayout(solution);
  clearViz(); drawStatic(solution); renderAnts();
});

// ---------- Startup validation & auto-load ----------
function validateDOM() {
  const required = [
    'fileInput', 'pasteInput', 'loadSample', 'solveBtn', 'playBtn',
    'stepBack', 'stepFwd', 'resetBtn', 'speed', 'speedValue',
    'vizWrap', 'viz', 'headerStatus', 'cornerText', 'cornerDot',
    'turnNum', 'turnTotal', 'antsAtEnd', 'antsTotal',
    'statAnts', 'statRooms', 'statLinks', 'statTurns',
    'metaStart', 'metaEnd', 'moveLog', 'clearLog', 'vizMeta', 'errorBanner', 'errorMessage'
  ];
  const missing = required.filter(id => !document.getElementById(id));
  if (missing.length) {
    showError('Missing DOM elements: ' + missing.join(', '));
    console.error('[Lem-in] Missing DOM elements:', missing);
  }
}

window.addEventListener('error', (e) => {
  console.error('[Lem-in] Uncaught error:', e.message);
  showError('Error: ' + e.message);
});

window.addEventListener('unhandledrejection', (e) => {
  console.error('[Lem-in] Unhandled promise rejection:', e.reason);
  showError('Error: ' + (e.reason && e.reason.message ? e.reason.message : String(e.reason)));
});

validateDOM();

// Auto-load sample input on page load so users see it working immediately
fetch('test0.txt')
  .then(r => r.text())
  .then(text => {
    pasteInput.value = text;
    solveInput(text);
  })
  .catch(() => {
    const sample = `3\n##start\n0 1 0\n1 5 0\n##end\n2 9 0\n0-1\n1-2`;
    pasteInput.value = sample;
    solveInput(sample);
  });
