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

// ---------- Solver (optimal node-splitting + SPFA max-flow, matches Go antfarm.Solve) ----------
function solve(farm) {
  const t0 = performance.now();

  const seen = new Set();
  const links = [];
  for (const r1 of farm.roomOrder) {
    for (const r2 of (farm.links[r1] || [])) {
      const a = r1 < r2 ? r1 : r2;
      const b = r1 < r2 ? r2 : r1;
      const key = a + "\0" + b;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push([r1, r2]);
    }
  }

  const n = farm.roomOrder.length;
  const roomID = new Map();
  farm.roomOrder.forEach((name, idx) => roomID.set(name, idx));
  const startID = roomID.get(farm.start);
  const endID = roomID.get(farm.end);

  // Fast path: direct link start -> end
  if ((farm.links[farm.start] || []).includes(farm.end)) {
    const turn = [];
    for (let ant = 1; ant <= farm.ants; ant++) {
      turn.push({ ant, room: farm.end });
    }
    return {
      ants: farm.ants,
      rooms: farm.rooms,
      links,
      start: farm.start,
      end: farm.end,
      paths: [[farm.start, farm.end]],
      turns: [turn],
      solveTimeMs: performance.now() - t0,
    };
  }

  const totalNodes = 2 * n;
  const adj = Array.from({ length: totalNodes }, () => []);
  const edges = [];

  function addEdge(u, v, cap, cost) {
    const fwdIdx = edges.length;
    const revIdx = fwdIdx + 1;
    edges.push({ to: v, rev: revIdx, cap, flow: 0, cost });
    edges.push({ to: u, rev: fwdIdx, cap: 0, flow: 0, cost: -cost });
    adj[u].push(fwdIdx);
    adj[v].push(revIdx);
  }

  for (let v = 0; v < n; v++) {
    if (v === startID || v === endID) continue;
    addEdge(2 * v, 2 * v + 1, 1, 0);
  }

  for (const [r1, r2] of links) {
    const u = roomID.get(r1);
    const v = roomID.get(r2);
    if (u !== endID && v !== startID) addEdge(2 * u + 1, 2 * v, 1, 1);
    if (v !== endID && u !== startID) addEdge(2 * v + 1, 2 * u, 1, 1);
  }

  const source = 2 * startID + 1;
  const sink = 2 * endID;
  const INF = 1e9;
  const dist = new Array(totalNodes);
  const parentNode = new Array(totalNodes);
  const parentEdge = new Array(totalNodes);
  const inQueue = new Array(totalNodes);

  let bestPaths = [];
  let bestTurns = -1;

  while (true) {
    dist.fill(INF);
    inQueue.fill(false);
    dist[source] = 0;
    const queue = [source];
    inQueue[source] = true;

    for (let head = 0; head < queue.length; head++) {
      const u = queue[head];
      inQueue[u] = false;
      const du = dist[u];
      for (const eIdx of adj[u]) {
        const e = edges[eIdx];
        if (e.cap > e.flow && du + e.cost < dist[e.to]) {
          dist[e.to] = du + e.cost;
          parentNode[e.to] = u;
          parentEdge[e.to] = eIdx;
          if (!inQueue[e.to]) {
            queue.push(e.to);
            inQueue[e.to] = true;
          }
        }
      }
    }

    if (dist[sink] === INF) break;

    for (let cur = sink; cur !== source; cur = parentNode[cur]) {
      const eIdx = parentEdge[cur];
      edges[eIdx].flow++;
      edges[edges[eIdx].rev].flow--;
    }

    const currentPaths = extractFlowPaths(startID, endID, adj, edges);
    currentPaths.sort((a, b) => a.length - b.length);

    const k = currentPaths.length;
    let sumL = 0;
    for (const p of currentPaths) sumL += p.length - 1;
    const turns = Math.ceil((farm.ants + sumL) / k) - 1;
    const longest = currentPaths[k - 1].length - 1;

    if (bestTurns === -1 || (turns < bestTurns && longest <= turns)) {
      bestTurns = turns;
      bestPaths = currentPaths;
    } else if (longest >= bestTurns) {
      break;
    }
  }

  if (bestPaths.length === 0) {
    throw new Error("ERROR: invalid data format, no path between start and end");
  }

  const namedPaths = bestPaths.map(p => p.map(id => farm.roomOrder[id]));
  const turns = simulateDisjointPaths(farm.ants, namedPaths, bestTurns);

  return {
    ants: farm.ants,
    rooms: farm.rooms,
    links,
    start: farm.start,
    end: farm.end,
    paths: namedPaths,
    turns,
    solveTimeMs: performance.now() - t0,
  };
}

function extractFlowPaths(startID, endID, adj, edges) {
  const paths = [];
  const source = 2 * startID + 1;
  for (const eIdx of adj[source]) {
    const e = edges[eIdx];
    if (e.cap > 0 && e.flow === 1) {
      let curr = Math.floor(e.to / 2);
      const p = [startID, curr];
      while (curr !== endID) {
        const outNode = 2 * curr + 1;
        let next = -1;
        for (const neIdx of adj[outNode]) {
          const ne = edges[neIdx];
          if (ne.cap > 0 && ne.flow === 1) {
            next = Math.floor(ne.to / 2);
            break;
          }
        }
        if (next === -1) break;
        p.push(next);
        curr = next;
      }
      paths.push(p);
    }
  }
  return paths;
}

function simulateDisjointPaths(antCount, paths, totalTurns) {
  const k = paths.length;
  const counts = paths.map(p => Math.max(0, totalTurns - (p.length - 1) + 1));
  let sumCap = counts.reduce((a, b) => a + b, 0);
  let excess = sumCap - antCount;
  for (let i = k - 1; i >= 0 && excess > 0; i--) {
    if (counts[i] > 0) {
      const take = Math.min(counts[i], excess);
      counts[i] -= take;
      excess -= take;
    }
  }

  let antID = 1;
  const rem = [...counts];
  const turns = [];
  let inFlight = [];

  while (antID <= antCount || inFlight.length > 0) {
    const moves = [];
    const nextInFlight = [];

    for (const a of inFlight) {
      const pos = a.pos + 1;
      const p = paths[a.pathIdx];
      moves.push({ ant: a.id, room: p[pos] });
      if (pos < p.length - 1) {
        nextInFlight.push({ id: a.id, pathIdx: a.pathIdx, pos });
      }
    }

    for (let i = 0; i < k; i++) {
      if (rem[i] > 0 && antID <= antCount) {
        const p = paths[i];
        moves.push({ ant: antID, room: p[1] });
        if (p.length > 2) {
          nextInFlight.push({ id: antID, pathIdx: i, pos: 1 });
        }
        antID++;
        rem[i]--;
      }
    }

    turns.push(moves);
    inFlight = nextInFlight;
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
const fitViewBtn = document.getElementById('fitViewBtn');
const focusPathsToggle = document.getElementById('focusPathsToggle');
const layoutModeSelect = document.getElementById('layoutMode');

const PATH_COLORS = [
  '#38bdf8', '#34d399', '#fbbf24', '#a78bfa',
  '#fb7185', '#22d3ee', '#a3e635', '#fb923c',
  '#e879f9', '#60a5fa'
];

// ---------- State ----------
let solution = null;
let svg = null;
let viewport = null;
let antLayer = null;
let antCircles = {}; // antId -> <circle>
let startBadge = null;
let endBadge = null;
let roomElements = {}; // name -> room <g> element
let linkElements = []; // {el, a, b}
let roomPositions = {};
let layoutMetrics = { nodeRadius: 14, antRadius: 5, fontSize: 10, hideLabels: false, isDense: false, mode: 'coords' };
let viewState = { x: 0, y: 0, k: 1 };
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
function resolveLayoutMode(sol) {
  const pref = layoutModeSelect ? layoutModeSelect.value : 'auto';
  if (pref === 'lanes' && sol.paths && sol.paths.length > 0) return 'lanes';
  if (pref === 'coords') return 'coords';
  const roomCount = Object.keys(sol.rooms || {}).length;
  if (roomCount > 45 && sol.paths && sol.paths.length > 0) return 'lanes';
  return 'coords';
}

function computeLayout(sol) {
  if (!sol || !sol.rooms || Object.keys(sol.rooms).length === 0) {
    throw new Error('No rooms to render');
  }
  const mode = resolveLayoutMode(sol);
  if (mode === 'lanes') {
    return computePathLanesLayout(sol);
  }
  return computeCoordsLayout(sol);
}

function computePathLanesLayout(sol) {
  const rect = vizWrap ? vizWrap.getBoundingClientRect() : { width: 0, height: 0 };
  const width = rect.width || 900;
  const height = rect.height || 560;
  const padX = 76;
  const padY = 56;
  const paths = sol.paths || [];
  const k = Math.max(1, paths.length);
  const startX = padX;
  const endX = width - padX;
  const midY = height / 2;

  const pos = {};
  pos[sol.start] = { x: startX, y: midY };
  pos[sol.end] = { x: endX, y: midY };

  const availH = Math.max(height - 2 * padY, 120);
  const laneStep = k === 1 ? 0 : availH / (k - 1);

  let maxHops = 1;
  for (const p of paths) {
    if (p.length - 1 > maxHops) maxHops = p.length - 1;
  }

  paths.forEach((p, idx) => {
    const laneY = k === 1 ? midY : padY + idx * laneStep;
    const hops = p.length - 1;
    for (let i = 1; i < hops; i++) {
      const t = i / hops;
      pos[p[i]] = {
        x: startX + (endX - startX) * t,
        y: laneY,
      };
    }
  });

  const minHorizGap = (endX - startX) / Math.max(maxHops, 2);
  const minVertGap = k > 1 ? laneStep : availH;
  const minGap = Math.min(minHorizGap, minVertGap);
  const nodeRadius = Math.max(7, Math.min(16, minGap * 0.34));
  const antRadius = Math.max(4.5, Math.min(8, nodeRadius * 0.55));
  const fontSize = Math.max(8, Math.min(11, nodeRadius * 0.72));

  layoutMetrics = {
    nodeRadius,
    antRadius,
    fontSize,
    hideLabels: nodeRadius < 9,
    isDense: false,
    mode: 'lanes',
  };
  return pos;
}

function computeCoordsLayout(sol) {
  const rooms = sol.rooms;
  const entries = Object.entries(rooms);
  const xs = [], ys = [];
  for (const [, r] of entries) { xs.push(r.x); ys.push(r.y); }
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const rect = vizWrap ? vizWrap.getBoundingClientRect() : { width: 0, height: 0 };
  const width = rect.width || 900;
  const height = rect.height || 560;
  const pad = entries.length > 40 ? 40 : 64;
  const availW = Math.max(width - 2 * pad, 120);
  const availH = Math.max(height - 2 * pad, 120);
  const rangeX = maxX - minX || 1;
  const rangeY = maxY - minY || 1;
  const scale = Math.min(availW / rangeX, availH / rangeY);
  const offsetX = (width - rangeX * scale) / 2;
  const offsetY = (height - rangeY * scale) / 2;

  const pos = {};
  const coordCounts = new Map();
  for (const [name, r] of entries) {
    let px = offsetX + (r.x - minX) * scale;
    let py = offsetY + (r.y - minY) * scale;
    const cKey = `${Math.round(px * 10)},${Math.round(py * 10)}`;
    const dupIdx = coordCounts.get(cKey) || 0;
    coordCounts.set(cKey, dupIdx + 1);
    if (dupIdx > 0) {
      const angle = dupIdx * 2.39996;
      const dist = 10 + Math.sqrt(dupIdx) * 6;
      px += Math.cos(angle) * dist;
      py += Math.sin(angle) * dist;
    }
    pos[name] = { x: px, y: py };
  }

  // Compute adaptive node sizing from nearest-neighbor spacing across all rooms
  const pts = Object.values(pos);
  let minDist = Infinity;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[i].x - pts[j].x;
      const dy = pts[i].y - pts[j].y;
      const d = Math.hypot(dx, dy);
      if (d > 0.5 && d < minDist) minDist = d;
    }
  }
  if (!Number.isFinite(minDist)) minDist = 60;

  const nodeRadius = Math.max(2.6, Math.min(16, minDist * 0.36));
  const antRadius = Math.max(2.4, Math.min(6, nodeRadius * 0.55));
  const fontSize = Math.max(6, Math.min(11, nodeRadius * 0.72));
  layoutMetrics = {
    nodeRadius,
    antRadius,
    fontSize,
    hideLabels: nodeRadius < 7.5 || entries.length > 50,
    isDense: entries.length > 60,
    mode: 'coords',
  };
  return pos;
}

function applyViewportTransform() {
  if (!viewport) return;
  viewport.setAttribute('transform', `translate(${viewState.x},${viewState.y}) scale(${viewState.k})`);
  if (svg) {
    const showLabelsNow = !layoutMetrics.hideLabels || (layoutMetrics.nodeRadius * viewState.k >= 8.5);
    svg.classList.toggle('hide-labels', !showLabelsNow);
  }
}

function resetView() {
  viewState = { x: 0, y: 0, k: 1 };
  applyViewportTransform();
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
  if (layoutMetrics.mode === 'lanes' && Math.abs(p0.y - p1.y) > 0.5) {
    const mx = (p0.x + p1.x) / 2;
    const u = 1 - t;
    return {
      x: u * u * u * p0.x + 3 * u * u * t * mx + 3 * u * t * t * mx + t * t * t * p1.x,
      y: u * u * u * p0.y + 3 * u * u * t * p0.y + 3 * u * t * t * p1.y + t * t * t * p1.y,
    };
  }
  return { x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t };
}

// ---------- Render ----------
function clearViz() {
  viz.innerHTML = '';
  svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  if (layoutMetrics.isDense) svg.classList.add('dense-graph');
  if (layoutMetrics.hideLabels) svg.classList.add('hide-labels');
  if (!focusPathsToggle || focusPathsToggle.checked) svg.classList.add('focus-paths');

  viewport = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  viewport.setAttribute('class', 'viewport');
  svg.appendChild(viewport);

  antLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  antLayer.setAttribute('class', 'ant-layer');

  viz.appendChild(svg);
  roomElements = {};
  linkElements = [];
  antCircles = {};
  startBadge = null;
  endBadge = null;
  applyViewportTransform();
}

function drawStatic(sol) {
  // Map edges and intermediate rooms to their disjoint path color
  const pathEdgeColor = new Map();
  const pathRoomColor = new Map();
  if (sol.paths) {
    sol.paths.forEach((p, idx) => {
      const color = PATH_COLORS[idx % PATH_COLORS.length];
      for (let i = 0; i < p.length; i++) {
        if (p[i] !== sol.start && p[i] !== sol.end) {
          pathRoomColor.set(p[i], color);
        }
        if (i < p.length - 1) {
          const a = p[i], b = p[i + 1];
          pathEdgeColor.set(a < b ? a + '\0' + b : b + '\0' + a, color);
        }
      }
    });
  }

  const linkStroke = Math.max(0.6, Math.min(1.5, layoutMetrics.nodeRadius * 0.14));
  const isLanes = layoutMetrics.mode === 'lanes';

  // Links
  if (isLanes && sol.paths) {
    sol.paths.forEach((p, idx) => {
      const pColor = PATH_COLORS[idx % PATH_COLORS.length];
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1];
        const pa = roomPositions[a], pb = roomPositions[b];
        if (!pa || !pb) continue;
        const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const mx = (pa.x + pb.x) / 2;
        const d = `M ${pa.x} ${pa.y} C ${mx} ${pa.y}, ${mx} ${pb.y}, ${pb.x} ${pb.y}`;
        pathEl.setAttribute('d', d);
        pathEl.setAttribute('class', 'link on-path');
        pathEl.style.stroke = pColor;
        pathEl.style.strokeWidth = `${Math.max(1.8, linkStroke * 1.6)}`;
        viewport.appendChild(pathEl);
        linkElements.push({ el: pathEl, a, b });
      }
    });
  } else {
    for (const [a, b] of sol.links) {
      const pa = roomPositions[a], pb = roomPositions[b];
      if (!pa || !pb) continue;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      const edgeKey = a < b ? a + '\0' + b : b + '\0' + a;
      const pColor = pathEdgeColor.get(edgeKey);
      line.setAttribute('class', pColor ? 'link on-path' : 'link');
      if (pColor) {
        line.style.stroke = pColor;
        line.style.strokeWidth = `${Math.max(1.4, linkStroke * 1.6)}`;
      } else {
        line.style.strokeWidth = `${linkStroke}`;
      }
      line.setAttribute('x1', pa.x); line.setAttribute('y1', pa.y);
      line.setAttribute('x2', pb.x); line.setAttribute('y2', pb.y);
      viewport.appendChild(line);
      linkElements.push({ el: line, a, b });
    }
  }

  // Rooms
  const baseR = layoutMetrics.nodeRadius;
  const strokeW = Math.max(0.6, Math.min(1.8, baseR * 0.14));
  for (const [name, r] of Object.entries(sol.rooms)) {
    const p = roomPositions[name];
    if (!p) continue; // In lanes mode, skip unused rooms
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const isStart = name === sol.start;
    const isEnd = name === sol.end;
    const pColor = pathRoomColor.get(name);

    let cls = 'room';
    let rSize = baseR;
    if (isStart) { cls += ' start'; rSize = Math.max(baseR * 1.45, 7); }
    else if (isEnd) { cls += ' end'; rSize = Math.max(baseR * 1.45, 7); }
    else if (pColor) { cls += ' on-path'; rSize = Math.max(baseR * 1.05, 3.2); }
    else if (layoutMetrics.isDense) { rSize = Math.max(2.2, baseR * 0.72); }

    g.setAttribute('class', cls);
    g.setAttribute('transform', `translate(${p.x},${p.y})`);

    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    title.textContent = `${name} (${r.x}, ${r.y})`;
    g.appendChild(title);

    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('r', rSize);
    circle.style.strokeWidth = `${strokeW}`;
    if (pColor && !isStart && !isEnd) {
      circle.style.fill = pColor;
    }
    g.appendChild(circle);

    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.textContent = name;
    text.style.fontSize = `${layoutMetrics.fontSize}px`;
    g.appendChild(text);

    if (isStart || isEnd) {
      const badge = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      badge.setAttribute('class', 'room-badge');
      badge.setAttribute('y', -(rSize + 7));
      badge.textContent = '';
      g.appendChild(badge);
      if (isStart) startBadge = badge;
      if (isEnd) endBadge = badge;
    }

    viewport.appendChild(g);
    roomElements[name] = g;
  }

  // Keep ant layer on top of rooms & links
  viewport.appendChild(antLayer);
}

function renderAnts() {
  if (!antLayer) return;

  const totalFrames = frames.length;
  const t = progress;

  // Highlight active links & rooms for current frame
  const activeRooms = new Set();
  const activeLinks = new Set();
  if (solution && currentFrame < frames.length) {
    const frame = frames[currentFrame];
    const nextFrame = frames[Math.min(currentFrame + 1, totalFrames - 1)];
    for (const [antId, room] of Object.entries(frame)) {
      if (room !== solution.start && room !== solution.end) {
        activeRooms.add(room);
      }
      const nxt = nextFrame[antId];
      if (nxt && nxt !== room) {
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

  // Update moving ants (hide ants sitting stationary at start or end to avoid giant blobs,
  // except on frame 0 so users can see where ants begin)
  if (solution) {
    const antR = layoutMetrics.antRadius;
    const frame = frames[currentFrame] || {};
    const nextFrame = frames[Math.min(currentFrame + 1, totalFrames - 1)] || frame;
    let atStart = 0;
    let atEnd = 0;
    const isFirstFrame = currentFrame === 0 && t === 0;

    for (let a = 1; a <= solution.ants; a++) {
      const r0 = frame[a];
      const r1 = nextFrame[a];
      if (r0 === solution.start && (r1 === solution.start || t === 0)) atStart++;
      if (r0 === solution.end && r1 === solution.end) atEnd++;

      const stationaryAtStart = r0 === solution.start && r1 === solution.start;
      const stationaryAtEnd = r0 === solution.end && r1 === solution.end;

      // Don't hide ants on the very first frame — users need to see them at start
      const hideStationary = (stationaryAtStart || stationaryAtEnd) && !isFirstFrame;

      let circle = antCircles[a];
      if (!circle) {
        circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('class', 'ant');
        circle.setAttribute('r', antR);
        antLayer.appendChild(circle);
        antCircles[a] = circle;
      }

      if (hideStationary) {
        circle.style.display = 'none';
        continue;
      }

      const p = antPosInterpolated(currentFrame, t, a);
      if (!p) {
        circle.style.display = 'none';
        continue;
      }
      circle.style.display = '';
      circle.setAttribute('cx', p.x);
      circle.setAttribute('cy', p.y);
      // Add 'moving' class when ant is traveling between rooms
      const isMoving = t > 0 && r0 !== r1;
      circle.classList.toggle('moving', isMoving);
    }

    if (startBadge) startBadge.textContent = atStart > 0 ? `${atStart}` : '';
    if (endBadge) endBadge.textContent = atEnd > 0 ? `${atEnd}` : '';
  }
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
    paths: data.paths != null ? data.paths : data.Paths,
    turns: data.turns != null ? data.turns : data.Turns,
    solveTimeMs: data.solveTimeMs != null ? data.solveTimeMs : data.SolveTimeMs,
  };
}

function showSolution(sol) {
  try {
    solution = sol;
    roomPositions = computeLayout(sol);
    viewState = { x: 0, y: 0, k: 1 };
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
    const pathInfo = sol.paths ? ` • ${sol.paths.length} path${sol.paths.length === 1 ? '' : 's'}` : '';
    vizMeta.textContent = `${sol.ants ?? '?'} ants • ${sol.rooms ? Object.keys(sol.rooms).length : '?'} rooms • ${sol.links ? sol.links.length : '?'} links${pathInfo} • ${sol.turns ? sol.turns.length : '?'} turns`;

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
        console.log('[Lem-in] Local solve result:', {ants: sol.ants, rooms: Object.keys(sol.rooms).length, links: sol.links.length, paths: sol.paths?.length, turns: sol.turns.length});
        showSolution(sol);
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
    .then(r => {
      if (!r.ok) throw new Error('Sample not found');
      return r.text();
    })
    .then(text => { pasteInput.value = text; solveInput(text); })
    .catch(() => {
      const sample = `6\n##start\n0 0 2\n1 2 0\n2 4 0\n3 2 4\n4 4 4\n##end\n5 6 2\n0-1\n1-2\n2-5\n0-3\n3-4\n4-5`;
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

// ---------- Pan & Zoom ----------
if (fitViewBtn) {
  fitViewBtn.addEventListener('click', resetView);
}
if (focusPathsToggle) {
  focusPathsToggle.addEventListener('change', () => {
    if (svg) svg.classList.toggle('focus-paths', focusPathsToggle.checked);
  });
}
if (layoutModeSelect) {
  layoutModeSelect.addEventListener('change', () => {
    if (!solution) return;
    roomPositions = computeLayout(solution);
    viewState = { x: 0, y: 0, k: 1 };
    clearViz();
    drawStatic(solution);
    renderAnts();
  });
}
if (vizWrap) {
  let isPanning = false;
  let panStart = { x: 0, y: 0 };

  vizWrap.addEventListener('wheel', (e) => {
    if (!solution) return;
    e.preventDefault();
    const rect = vizWrap.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextK = Math.max(0.2, Math.min(14, viewState.k * factor));
    const ratio = nextK / viewState.k;
    viewState.x = mx - (mx - viewState.x) * ratio;
    viewState.y = my - (my - viewState.y) * ratio;
    viewState.k = nextK;
    applyViewportTransform();
  }, { passive: false });

  vizWrap.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !solution) return;
    isPanning = true;
    panStart = { x: e.clientX - viewState.x, y: e.clientY - viewState.y };
    vizWrap.classList.add('panning');
  });

  window.addEventListener('mousemove', (e) => {
    if (!isPanning) return;
    viewState.x = e.clientX - panStart.x;
    viewState.y = e.clientY - panStart.y;
    applyViewportTransform();
  });

  window.addEventListener('mouseup', () => {
    if (!isPanning) return;
    isPanning = false;
    vizWrap.classList.remove('panning');
  });

  vizWrap.addEventListener('dblclick', resetView);
}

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
