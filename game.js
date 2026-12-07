(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";

  // --- Board Geometry ---
  const COL_START_X = 95;
  const ROW_BOTTOM_Y = 915;
  const CELL_W = 90;
  const CELL_H = 90;

  // Classic balanced 7 ladders and 7 snakes (zero endpoint collisions)
  const LADDERS = [
    { from: 4, to: 25 },
    { from: 13, to: 46 },
    { from: 33, to: 49 },
    { from: 42, to: 63 },
    { from: 50, to: 69 },
    { from: 62, to: 81 },
    { from: 74, to: 92 },
  ];

  const SNAKES = [
    { from: 27, to: 5, body: "#FF6B4A", belly: "#FFD2B8", spot: "#C93518", curve: 42 },
    { from: 40, to: 3, body: "#9B5DE5", belly: "#E2C9FF", spot: "#5E2B9E", curve: -48 },
    { from: 43, to: 18, body: "#00B4D8", belly: "#BDF2FF", spot: "#00708C", curve: 38 },
    { from: 54, to: 31, body: "#F15BB5", belly: "#FFD4EE", spot: "#A92272", curve: -44 },
    { from: 66, to: 45, body: "#FF8C24", belly: "#FFE2BA", spot: "#BA5400", curve: 36 },
    { from: 89, to: 53, body: "#7B61FF", belly: "#D8D0FF", spot: "#432BC2", curve: -52 },
    { from: 97, to: 78, body: "#EF476F", belly: "#FFC9D6", spot: "#A8173A", curve: 38 },
  ];

  const BONUS_COIN_TILES = new Set([9, 22, 36, 58, 72, 85]);

  // Row island segmentation: each row (0=bottom..9=top) is split into floating island groups connected by wooden bridges
  const ROW_SEGMENTS = [
    [[0, 3], [4, 6], [7, 9]],
    [[0, 2], [3, 6], [7, 9]],
    [[0, 4], [5, 9]],
    [[0, 2], [3, 5], [6, 9]],
    [[0, 3], [4, 9]],
    [[0, 4], [5, 7], [8, 9]],
    [[0, 2], [3, 6], [7, 9]],
    [[0, 5], [6, 9]],
    [[0, 3], [4, 6], [7, 9]],
    [[0, 3], [4, 7], [8, 9]],
  ];

  const PLAYER_PRESETS = [
    { id: "p1", name: "Ruby Explorer", color: "#E84838", rim: "#8F1D14", icon: "🧭" },
    { id: "p2", name: "Azure Knight", color: "#2D8CFF", rim: "#124894", icon: "🛡️" },
    { id: "p3", name: "Golden Fox", color: "#F5A623", rim: "#945B00", icon: "🦊" },
    { id: "p4", name: "Violet Mage", color: "#9B5DE5", rim: "#53238C", icon: "✨" },
  ];

  // --- DOM References ---
  const svgBoard = document.getElementById("game-board-svg");
  const layerBackdrop = document.getElementById("layer-backdrop-props");
  const layerIslands = document.getElementById("layer-islands");
  const layerBridges = document.getElementById("layer-bridges");
  const layerTiles = document.getElementById("layer-tiles");
  const layerLadders = document.getElementById("layer-ladders");
  const layerSnakes = document.getElementById("layer-snakes");
  const layerTileLabels = document.getElementById("layer-tile-labels");
  const layerDecor = document.getElementById("layer-decor");
  const layerHighlight = document.getElementById("layer-highlight");
  const layerTokens = document.getElementById("layer-tokens");

  const boardToast = document.getElementById("board-toast");
  const dieCube = document.getElementById("die-cube");
  const dieShadow = document.getElementById("die-shadow");
  const rollBtn = document.getElementById("btn-roll");
  const rollResultBadge = document.getElementById("roll-result-badge");
  const turnDot = document.getElementById("turn-dot");
  const turnPlayerName = document.getElementById("turn-player-name");
  const turnTilePill = document.getElementById("turn-tile-pill");
  const playerListEl = document.getElementById("player-list");
  const logEl = document.getElementById("adventure-log");
  const turnCounterEl = document.getElementById("turn-counter");

  const setupModal = document.getElementById("setup-modal");
  const rulesModal = document.getElementById("rules-modal");
  const victoryModal = document.getElementById("victory-modal");
  const victorySummary = document.getElementById("victory-summary");
  const victoryStats = document.getElementById("victory-stats");

  const soundBtn = document.getElementById("btn-sound");
  const soundIcon = document.getElementById("sound-icon");

  // --- Game State ---
  const state = {
    mode: "cpu",
    bonusSix: true,
    exactFinish: true,
    soundEnabled: true,
    players: [],
    currentPlayerIndex: 0,
    turnNumber: 1,
    isAnimating: false,
    isGameOver: false,
    collectedCoins: new Set(),
    snakePaths: new Map(), // tileFrom -> SVGPathElement
  };

  // --- Audio Synthesizer (Web Audio API, zero external assets needed) ---
  let audioCtx = null;
  function getAudioCtx() {
    if (!state.soundEnabled) return null;
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = "sine", volume = 0.08, delay = 0) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function sfxDiceRoll() {
    [220, 290, 250, 340, 280, 410].forEach((f, i) => {
      playTone(f, 0.06, "triangle", 0.06, i * 0.075);
    });
  }

  function sfxHop(stepIndex) {
    playTone(440 + stepIndex * 35, 0.09, "sine", 0.08);
  }

  function sfxLadderClimb() {
    [392, 440, 523.25, 587.33, 659.25, 783.99].forEach((f, i) => {
      playTone(f, 0.14, "triangle", 0.09, i * 0.075);
    });
  }

  function sfxSnakeSlide() {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.55);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  function sfxCoin() {
    playTone(987.77, 0.09, "sine", 0.08, 0);
    playTone(1318.51, 0.16, "sine", 0.08, 0.07);
  }

  function sfxVictory() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      playTone(f, 0.25, "triangle", 0.1, i * 0.11);
    });
  }

  // --- Coordinate Helpers ---
  function getTileGridPos(tileNum) {
    const idx = tileNum - 1;
    const rowFromBottom = Math.floor(idx / 10);
    const posInRow = idx % 10;
    const col = rowFromBottom % 2 === 0 ? posInRow : 9 - posInRow;
    return { rowFromBottom, col };
  }

  function getTileCenter(tileNum) {
    const { rowFromBottom, col } = getTileGridPos(tileNum);
    return {
      x: COL_START_X + col * CELL_W,
      y: ROW_BOTTOM_Y - rowFromBottom * CELL_H,
    };
  }

  function getRowColCenter(rowFromBottom, col) {
    return {
      x: COL_START_X + col * CELL_W,
      y: ROW_BOTTOM_Y - rowFromBottom * CELL_H,
    };
  }

  function svgEl(tag, attrs = {}, parent = null) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    if (parent) parent.appendChild(el);
    return el;
  }

  // --- Board Rendering (Platformer Floating Islands Style) ---
  function buildBoard() {
    layerBackdrop.innerHTML = "";
    layerIslands.innerHTML = "";
    layerBridges.innerHTML = "";
    layerTiles.innerHTML = "";
    layerLadders.innerHTML = "";
    layerSnakes.innerHTML = "";
    layerTileLabels.innerHTML = "";
    layerDecor.innerHTML = "";
    layerHighlight.innerHTML = "";
    state.snakePaths.clear();

    renderBackdropAccents();
    renderFloatingIslandsAndBridges();
    renderTiles();
    renderLadders();
    renderSnakes();
    renderPlatformerDecor();
  }

  function renderBackdropAccents() {
    // Subtle platformer clouds & crane accent behind top-right like reference
    const craneX = 875;
    const craneY = 58;
    const craneG = svgEl("g", { opacity: "0.9" }, layerBackdrop);
    // Wooden crane tower behind row 9
    svgEl("rect", { x: craneX - 6, y: craneY - 26, width: 12, height: 68, fill: "url(#woodGrad)", stroke: "#552908", "stroke-width": 2 }, craneG);
    svgEl("rect", { x: craneX - 42, y: craneY - 26, width: 88, height: 10, rx: 3, fill: "url(#woodGrad)", stroke: "#552908", "stroke-width": 2 }, craneG);
    svgEl("line", { x1: craneX + 36, y1: craneY - 16, x2: craneX + 36, y2: craneY + 18, stroke: "#8A4B15", "stroke-width": 2.5 }, craneG);
    svgEl("rect", { x: craneX + 26, y: craneY + 16, width: 20, height: 18, rx: 3, fill: "#D48938", stroke: "#552908", "stroke-width": 2 }, craneG);
  }

  function renderFloatingIslandsAndBridges() {
    for (let r = 0; r < 10; r++) {
      const segments = ROW_SEGMENTS[r];
      const yCenter = ROW_BOTTOM_Y - r * CELL_H;

      // Render wooden / rope bridges between island segments in this row
      for (let s = 0; s < segments.length - 1; s++) {
        const leftEndCol = segments[s][1];
        const rightStartCol = segments[s + 1][0];
        const x1 = COL_START_X + leftEndCol * CELL_W + 36;
        const x2 = COL_START_X + rightStartCol * CELL_W - 36;
        const bridgeY = yCenter + 14;
        const isTruss = (r + s) % 2 === 0;
        drawBridge(x1, x2, bridgeY, isTruss);
      }

      // Render each floating island chunk
      segments.forEach(([cStart, cEnd], segIdx) => {
        const xLeft = COL_START_X + cStart * CELL_W - 40;
        const xRight = COL_START_X + cEnd * CELL_W + 40;
        const width = xRight - xLeft;
        const topY = yCenter + 10;
        const islandG = svgEl("g", { filter: "url(#islandShadow)" }, layerIslands);

        // Organic bumpy brown earth underside
        const earthPath = buildEarthPath(xLeft, topY + 10, width, 28, r * 7 + segIdx);
        svgEl("path", {
          d: earthPath,
          fill: "url(#earthGrad)",
          stroke: "#381A09",
          "stroke-width": 2.4,
          "stroke-linejoin": "round",
        }, islandG);

        // Rocky facets / soil highlights inside earth
        const rockCount = Math.max(2, Math.floor(width / 85));
        for (let i = 0; i < rockCount; i++) {
          const rx = xLeft + 24 + i * (width / rockCount) + ((r * 13 + i * 19) % 18);
          const ry = topY + 18 + ((i + r) % 2) * 5;
          svgEl("ellipse", {
            cx: Math.min(xRight - 20, rx),
            cy: ry,
            rx: 10 + ((i + r) % 6),
            ry: 4.5,
            fill: "#8A4C28",
            opacity: "0.48",
          }, islandG);
        }

        // Dangling roots beneath earth
        const rootCount = Math.max(2, Math.floor(width / 110));
        for (let i = 0; i < rootCount; i++) {
          const rootX = xLeft + 34 + i * (width / rootCount) + ((r * 11) % 20);
          const rootY = topY + 35;
          svgEl("path", {
            d: `M ${rootX} ${rootY} Q ${rootX - 4} ${rootY + 8} ${rootX + 2} ${rootY + 13}`,
            fill: "none",
            stroke: "#46220D",
            "stroke-width": 2,
            "stroke-linecap": "round",
          }, islandG);
        }

        // Lush green grass cap with hanging scalloped tufts
        const grassPath = buildGrassPath(xLeft - 2, topY, width + 4, 15);
        svgEl("path", {
          d: grassPath,
          fill: "url(#grassTopGrad)",
          stroke: "#2E6A06",
          "stroke-width": 2.2,
          "stroke-linejoin": "round",
        }, islandG);

        // Top grass highlight strip
        svgEl("rect", {
          x: xLeft + 8,
          y: topY + 2.5,
          width: Math.max(20, width - 16),
          height: 4,
          rx: 2,
          fill: "#C4F862",
          opacity: "0.75",
        }, islandG);
      });

      // Serpentine turn-around connector cue between rows
      if (r < 9) {
        const turnCol = r % 2 === 0 ? 9 : 0;
        const pFrom = getRowColCenter(r, turnCol);
        const pTo = getRowColCenter(r + 1, turnCol);
        const sideOffset = turnCol === 9 ? 46 : -46;
        const arcX = pFrom.x + sideOffset;
        svgEl("path", {
          d: `M ${pFrom.x + (turnCol === 9 ? 28 : -28)} ${pFrom.y - 6} Q ${arcX} ${(pFrom.y + pTo.y) / 2} ${pTo.x + (turnCol === 9 ? 28 : -28)} ${pTo.y + 8}`,
          fill: "none",
          stroke: "#FFFFFF",
          "stroke-width": 3,
          "stroke-dasharray": "5 5",
          opacity: "0.75",
        }, layerBridges);
      }
    }
  }

  function buildEarthPath(x, y, w, h, seed) {
    const steps = Math.max(4, Math.floor(w / 36));
    const stepW = w / steps;
    let d = `M ${x} ${y} L ${x + w} ${y} L ${x + w - 4} ${y + h - 8}`;
    for (let i = steps; i > 0; i--) {
      const px = x + (i - 0.5) * stepW;
      const bump = ((seed + i * 7) % 3) * 3.5;
      const nx = x + (i - 1) * stepW;
      d += ` Q ${px} ${y + h + bump} ${nx + 2} ${y + h - 5}`;
    }
    d += " Z";
    return d;
  }

  function buildGrassPath(x, y, w, h) {
    const scallops = Math.max(5, Math.floor(w / 24));
    const step = w / scallops;
    let d = `M ${x + 8} ${y} L ${x + w - 8} ${y} Q ${x + w} ${y} ${x + w} ${y + 8} L ${x + w} ${y + h - 3}`;
    for (let i = scallops; i > 0; i--) {
      const midX = x + (i - 0.5) * step;
      const endX = x + (i - 1) * step;
      const drop = i % 2 === 0 ? 6 : 3;
      d += ` Q ${midX} ${y + h + drop} ${endX} ${y + h - 2}`;
    }
    d += ` L ${x} ${y + 8} Q ${x} ${y} ${x + 8} ${y} Z`;
    return d;
  }

  function drawBridge(x1, x2, y, isTruss) {
    const g = svgEl("g", {}, layerBridges);
    const span = x2 - x1;
    if (isTruss) {
      // Wooden lattice/truss bridge from reference
      svgEl("rect", { x: x1 - 4, y: y - 1, width: span + 8, height: 7, rx: 2, fill: "#BA7024", stroke: "#552908", "stroke-width": 1.8 }, g);
      svgEl("line", { x1: x1, y1: y + 12, x2: x2, y2: y + 12, stroke: "#874712", "stroke-width": 3 }, g);
      const zig = 3;
      const segW = span / zig;
      for (let i = 0; i < zig; i++) {
        const bx = x1 + i * segW;
        svgEl("line", { x1: bx, y1: y + 4, x2: bx + segW, y2: y + 12, stroke: "#A9601D", "stroke-width": 2.2 }, g);
        svgEl("line", { x1: bx + segW, y1: y + 4, x2: bx, y2: y + 12, stroke: "#A9601D", "stroke-width": 2.2 }, g);
      }
    } else {
      // Suspension rope bridge
      svgEl("line", { x1: x1, y1: y - 14, x2: x1, y2: y + 3, stroke: "#552908", "stroke-width": 3.5, "stroke-linecap": "round" }, g);
      svgEl("line", { x1: x2, y1: y - 14, x2: x2, y2: y + 3, stroke: "#552908", "stroke-width": 3.5, "stroke-linecap": "round" }, g);
      svgEl("path", { d: `M ${x1} ${y - 12} Q ${(x1 + x2) / 2} ${y - 5} ${x2} ${y - 12}`, fill: "none", stroke: "#8A4B15", "stroke-width": 2.2 }, g);
      svgEl("rect", { x: x1 - 2, y: y - 1, width: span + 4, height: 6, rx: 2, fill: "#D48938", stroke: "#552908", "stroke-width": 1.8 }, g);
    }
  }

  function renderTiles() {
    const ladderStarts = new Set(LADDERS.map((l) => l.from));
    const snakeHeads = new Set(SNAKES.map((s) => s.from));

    for (let n = 1; n <= 100; n++) {
      const { x, y } = getTileCenter(n);
      const tileG = svgEl("g", { class: "board-tile", "data-tile": n }, layerTiles);

      let fill = n % 2 === 0 ? "#FFF9EA" : "#F3E4C6";
      let stroke = "#9A5B22";
      if (n === 1) {
        fill = "#D9FAD1";
        stroke = "#2F7A0D";
      } else if (n === 100) {
        fill = "#FFE98A";
        stroke = "#B86E00";
      } else if (ladderStarts.has(n)) {
        fill = "#E9FAD3";
        stroke = "#45960E";
      } else if (snakeHeads.has(n)) {
        fill = "#FFE4DF";
        stroke = "#C93518";
      }

      // Tile wooden/parchment stepping plaque resting on the grass platform
      svgEl("rect", {
        x: x - 29,
        y: y - 24,
        width: 58,
        height: 40,
        rx: 10,
        fill: stroke,
        opacity: "0.25",
        transform: "translate(0, 3)",
      }, tileG);

      svgEl("rect", {
        x: x - 29,
        y: y - 24,
        width: 58,
        height: 40,
        rx: 10,
        fill,
        stroke,
        "stroke-width": 2.2,
      }, tileG);

      // Subtle inner highlight
      svgEl("rect", {
        x: x - 25,
        y: y - 21,
        width: 50,
        height: 5,
        rx: 3,
        fill: "#FFFFFF",
        opacity: "0.65",
      }, tileG);

      // Tile number rendered in crisp top-left corner layer above snakes & ladders
      const text = svgEl("text", {
        x: n === 1 || n === 100 ? x : x - 22,
        y: n === 1 || n === 100 ? y - 6 : y - 10,
        "text-anchor": n === 1 || n === 100 ? "middle" : "start",
        "dominant-baseline": "middle",
        "font-family": "Fredoka, sans-serif",
        "font-weight": "700",
        "font-size": n === 1 || n === 100 ? "16" : "14",
        fill: n === 100 ? "#8C4A00" : "#3E220D",
        stroke: fill,
        "stroke-width": "3.8",
        "paint-order": "stroke",
        "stroke-linejoin": "round",
      }, layerTileLabels);
      text.textContent = String(n);

      // Special tags
      if (n === 1) {
        const lbl = svgEl("text", {
          x,
          y: y + 9,
          "text-anchor": "middle",
          "font-family": "Nunito, sans-serif",
          "font-weight": "900",
          "font-size": "8.5",
          fill: "#266308",
        }, layerTileLabels);
        lbl.textContent = "START";
      } else if (n === 100) {
        const lbl = svgEl("text", {
          x,
          y: y + 9,
          "text-anchor": "middle",
          "font-family": "Nunito, sans-serif",
          "font-weight": "900",
          "font-size": "8.5",
          fill: "#8C4A00",
        }, layerTileLabels);
        lbl.textContent = "GOAL";
      } else if (BONUS_COIN_TILES.has(n)) {
        drawCoinBadge(x + 21, y - 19, tileG, n);
      }
    }
  }

  function drawCoinBadge(cx, cy, parent, tileNum) {
    const coinG = svgEl("g", { class: "svg-coin", id: `coin-tile-${tileNum}` }, parent);
    svgEl("circle", { cx, cy, r: 8.5, fill: "url(#goldGrad)", stroke: "#8F5200", "stroke-width": 1.6 }, coinG);
    svgEl("ellipse", { cx, cy, rx: 3, ry: 5, fill: "none", stroke: "#FFF4B0", "stroke-width": 1.4 }, coinG);
  }

  function getFeatureAnchor(tileNum) {
    const c = getTileCenter(tileNum);
    return { x: c.x + 6, y: c.y + 5 };
  }

  function renderLadders() {
    LADDERS.forEach(({ from, to }) => {
      const p1 = getFeatureAnchor(from);
      const p2 = getFeatureAnchor(to);
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      // Normal perpendicular vector for ladder width
      const nx = -uy;
      const ny = ux;
      const halfW = 11;

      const ladderG = svgEl("g", { filter: "url(#softShadow)" }, layerLadders);

      // Left & right rails
      [-1, 1].forEach((side) => {
        const rx1 = p1.x + nx * halfW * side;
        const ry1 = p1.y + ny * halfW * side;
        const rx2 = p2.x + nx * halfW * side;
        const ry2 = p2.y + ny * halfW * side;

        svgEl("line", {
          x1: rx1, y1: ry1, x2: rx2, y2: ry2,
          stroke: "#552908", "stroke-width": 7.5, "stroke-linecap": "round",
        }, ladderG);
        svgEl("line", {
          x1: rx1, y1: ry1, x2: rx2, y2: ry2,
          stroke: "#D48938", "stroke-width": 4.2, "stroke-linecap": "round",
        }, ladderG);
      });

      // Wooden rungs
      const rungCount = Math.max(4, Math.floor(len / 22));
      for (let i = 1; i < rungCount; i++) {
        const t = i / rungCount;
        const cx = p1.x + dx * t;
        const cy = p1.y + dy * t;
        const xA = cx - nx * (halfW - 1);
        const yA = cy - ny * (halfW - 1);
        const xB = cx + nx * (halfW - 1);
        const yB = cy + ny * (halfW - 1);

        svgEl("line", {
          x1: xA, y1: yA, x2: xB, y2: yB,
          stroke: "#552908", "stroke-width": 6, "stroke-linecap": "round",
        }, ladderG);
        svgEl("line", {
          x1: xA, y1: yA, x2: xB, y2: yB,
          stroke: "#E8A44E", "stroke-width": 3, "stroke-linecap": "round",
        }, ladderG);
      }
    });
  }

  function renderSnakes() {
    SNAKES.forEach((snake) => {
      const head = getFeatureAnchor(snake.from);
      const tail = getFeatureAnchor(snake.to);
      const dx = tail.x - head.x;
      const dy = tail.y - head.y;
      const len = Math.hypot(dx, dy);
      const nx = -dy / len;
      const ny = dx / len;

      // S-curve control points
      const c1x = head.x + dx * 0.33 + nx * snake.curve;
      const c1y = head.y + dy * 0.33 + ny * snake.curve;
      const c2x = head.x + dx * 0.67 - nx * snake.curve;
      const c2y = head.y + dy * 0.67 - ny * snake.curve;
      const d = `M ${head.x} ${head.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tail.x} ${tail.y}`;

      const snakeG = svgEl("g", { filter: "url(#softShadow)" }, layerSnakes);

      // Dark outline
      svgEl("path", {
        d,
        fill: "none",
        stroke: "#2C160B",
        "stroke-width": 17,
        "stroke-linecap": "round",
      }, snakeG);

      // Main colored body (stored for curve-slide animation!)
      const bodyPath = svgEl("path", {
        d,
        fill: "none",
        stroke: snake.body,
        "stroke-width": 12.5,
        "stroke-linecap": "round",
      }, snakeG);
      state.snakePaths.set(snake.from, bodyPath);

      // Belly/spot dashed markings
      svgEl("path", {
        d,
        fill: "none",
        stroke: snake.belly,
        "stroke-width": 5,
        "stroke-dasharray": "6 12",
        "stroke-linecap": "round",
        opacity: "0.9",
      }, snakeG);

      // Cute tapered tail tip
      svgEl("circle", {
        cx: tail.x,
        cy: tail.y,
        r: 4.5,
        fill: snake.spot,
        stroke: "#2C160B",
        "stroke-width": 1.6,
      }, snakeG);

      // Expressive Serpent Head at `head`
      const angleRad = Math.atan2(c1y - head.y, c1x - head.x);
      const angleDeg = (angleRad * 180) / Math.PI;
      const headG = svgEl("g", {
        transform: `translate(${head.x}, ${head.y}) rotate(${angleDeg - 90})`,
      }, snakeG);

      // Forked tongue pointing forward (away from neck)
      svgEl("path", {
        d: "M 0 -13 L 0 -22 M 0 -20 L -3.5 -24 M 0 -20 L 3.5 -24",
        fill: "none",
        stroke: "#FF2E54",
        "stroke-width": 2,
        "stroke-linecap": "round",
      }, headG);

      // Head oval
      svgEl("ellipse", {
        cx: 0,
        cy: 0,
        rx: 12,
        ry: 13.5,
        fill: snake.body,
        stroke: "#2C160B",
        "stroke-width": 2.4,
      }, headG);

      // Glossy cartoon eyes
      [-4.8, 4.8].forEach((ex) => {
        svgEl("circle", { cx: ex, cy: -3.5, r: 3.6, fill: "#FFFFFF", stroke: "#2C160B", "stroke-width": 1.2 }, headG);
        svgEl("circle", { cx: ex, cy: -4, r: 1.8, fill: "#1B120C" }, headG);
        svgEl("circle", { cx: ex + 0.7, cy: -4.7, r: 0.7, fill: "#FFFFFF" }, headG);
      });
    });
  }

  function renderPlatformerDecor() {
    // 1. Tile 100 Goal Landmark: Mountain Cave + Red Flag + Golden Treasure Chest + Star
    const goal = getTileCenter(100);
    const goalG = svgEl("g", { filter: "url(#softShadow)" }, layerDecor);
    // Mini mountain mound behind/above tile 100
    svgEl("path", {
      d: `M ${goal.x - 40} ${goal.y - 22} L ${goal.x - 16} ${goal.y - 54} Q ${goal.x - 6} ${goal.y - 60} ${goal.x + 4} ${goal.y - 52} L ${goal.x + 26} ${goal.y - 22} Z`,
      fill: "#7D4825",
      stroke: "#3D1D0A",
      "stroke-width": 2.2,
    }, goalG);
    svgEl("path", {
      d: `M ${goal.x - 28} ${goal.y - 36} Q ${goal.x - 6} ${goal.y - 58} ${goal.x + 14} ${goal.y - 36} Z`,
      fill: "#6CCB1B",
      stroke: "#2E6A06",
      "stroke-width": 1.8,
    }, goalG);
    // Waving red flag
    svgEl("line", { x1: goal.x - 6, y1: goal.y - 56, x2: goal.x - 6, y2: goal.y - 80, stroke: "#4A250B", "stroke-width": 2.6, "stroke-linecap": "round" }, goalG);
    svgEl("path", {
      class: "svg-flag-wave",
      d: `M ${goal.x - 5} ${goal.y - 80} L ${goal.x + 15} ${goal.y - 74} L ${goal.x - 5} ${goal.y - 68} Z`,
      fill: "#EE3A2B",
      stroke: "#8F180E",
      "stroke-width": 1.4,
    }, goalG);
    // Golden Treasure Chest next to tile 100
    const cx = goal.x + 25;
    const cy = goal.y - 32;
    svgEl("rect", { x: cx - 12, y: cy - 8, width: 24, height: 15, rx: 3, fill: "#BA6D20", stroke: "#4A250B", "stroke-width": 1.8 }, goalG);
    svgEl("rect", { x: cx - 12, y: cy - 2, width: 24, height: 3.5, fill: "#FFD038", stroke: "#8F5200", "stroke-width": 1 }, goalG);
    svgEl("rect", { x: cx - 3, y: cy - 4, width: 6, height: 6, rx: 1.2, fill: "#FFE66D", stroke: "#8F5200", "stroke-width": 1 }, goalG);

    // 2. Tile 1 Start Signpost
    const start = getTileCenter(1);
    const signG = svgEl("g", {}, layerDecor);
    svgEl("rect", { x: start.x - 42, y: start.y - 26, width: 4, height: 22, fill: "#6D3A13", stroke: "#381A09", "stroke-width": 1.2 }, signG);
    svgEl("path", {
      d: `M ${start.x - 48} ${start.y - 33} L ${start.x - 30} ${start.y - 33} L ${start.x - 25} ${start.y - 27} L ${start.x - 30} ${start.y - 21} L ${start.x - 48} ${start.y - 21} Z`,
      fill: "#D48938",
      stroke: "#552908",
      "stroke-width": 1.5,
    }, signG);

    // 3. Cute spotted mushrooms, wooden crates, and bushes on island edges
    const mushroomSpots = [
      getRowColCenter(0, 6),
      getRowColCenter(3, 1),
      getRowColCenter(5, 8),
      getRowColCenter(8, 2),
    ];
    mushroomSpots.forEach((pt, idx) => {
      const mx = pt.x + (idx % 2 === 0 ? 33 : -34);
      const my = pt.y + 8;
      const mG = svgEl("g", {}, layerDecor);
      svgEl("rect", { x: mx - 3, y: my - 8, width: 6, height: 9, rx: 2, fill: "#FFF3DC", stroke: "#694121", "stroke-width": 1.2 }, mG);
      svgEl("path", {
        d: `M ${mx - 9} ${my - 7} Q ${mx} ${my - 19} ${mx + 9} ${my - 7} Z`,
        fill: "#EE3A2B",
        stroke: "#7C150C",
        "stroke-width": 1.3,
      }, mG);
      svgEl("circle", { cx: mx - 3, cy: my - 11, r: 1.6, fill: "#FFFFFF" }, mG);
      svgEl("circle", { cx: mx + 3, cy: my - 10, r: 1.4, fill: "#FFFFFF" }, mG);
    });

    const crateSpots = [
      getRowColCenter(1, 5),
      getRowColCenter(4, 6),
      getRowColCenter(7, 4),
    ];
    crateSpots.forEach((pt) => {
      const bx = pt.x + 34;
      const by = pt.y + 1;
      const cG = svgEl("g", {}, layerDecor);
      svgEl("rect", { x: bx - 8, y: by - 8, width: 16, height: 16, rx: 2, fill: "#D48938", stroke: "#552908", "stroke-width": 1.5 }, cG);
      svgEl("line", { x1: bx - 6, y1: by - 6, x2: bx + 6, y2: by + 6, stroke: "#874712", "stroke-width": 1.5 }, cG);
      svgEl("line", { x1: bx + 6, y1: by - 6, x2: bx - 6, y2: by + 6, stroke: "#874712", "stroke-width": 1.5 }, cG);
    });
  }

  // --- Player & Token Rendering ---
  function getTokenOffset(playerIndex, tileNum) {
    const occupants = state.players.filter((p) => p.pos === tileNum);
    if (occupants.length <= 1) return { dx: 0, dy: -8 };
    const slot = occupants.findIndex((p) => p.id === state.players[playerIndex].id);
    const offsets = [
      { dx: -13, dy: -12 },
      { dx: 13, dy: -12 },
      { dx: -13, dy: 4 },
      { dx: 13, dy: 4 },
    ];
    return offsets[slot % offsets.length];
  }

  function renderTokens(overrideCoords = null) {
    layerTokens.innerHTML = "";
    layerHighlight.innerHTML = "";

    const activePlayer = state.players[state.currentPlayerIndex];
    if (activePlayer && !state.isGameOver) {
      const center = overrideCoords && overrideCoords.playerId === activePlayer.id
        ? { x: overrideCoords.x, y: overrideCoords.y }
        : getTileCenter(activePlayer.pos);
      svgEl("circle", {
        cx: center.x,
        cy: center.y - 4,
        r: 23,
        fill: "none",
        stroke: "#FFE66D",
        "stroke-width": 3.5,
        class: "svg-token-active-ring",
      }, layerHighlight);
    }

    state.players.forEach((player, idx) => {
      const isOverride = overrideCoords && overrideCoords.playerId === player.id;
      const base = isOverride ? { x: overrideCoords.x, y: overrideCoords.y } : getTileCenter(player.pos);
      const off = isOverride ? { dx: 0, dy: -8 } : getTokenOffset(idx, player.pos);
      const tx = base.x + off.dx;
      const ty = base.y + off.dy;

      const tokenG = svgEl("g", {
        transform: `translate(${tx}, ${ty})`,
        filter: "url(#softShadow)",
      }, layerTokens);

      // Ground shadow
      svgEl("ellipse", { cx: 0, cy: 13, rx: 11, ry: 4, fill: "rgba(32, 16, 6, 0.35)" }, tokenG);
      // Explorer pin body
      svgEl("circle", {
        cx: 0,
        cy: 0,
        r: 14,
        fill: player.color,
        stroke: "#FFFFFF",
        "stroke-width": 2.5,
      }, tokenG);
      svgEl("circle", {
        cx: 0,
        cy: 0,
        r: 15.5,
        fill: "none",
        stroke: player.rim,
        "stroke-width": 1.8,
      }, tokenG);

      const iconTxt = svgEl("text", {
        x: 0,
        y: 1.5,
        "text-anchor": "middle",
        "dominant-baseline": "middle",
        "font-size": "13",
      }, tokenG);
      iconTxt.textContent = player.icon;
    });
  }

  // --- Match Setup & HUD ---
  function startNewGame() {
    const count = state.mode === "cpu" ? 2 : Number.parseInt(state.mode[0], 10);
    state.players = [];
    for (let i = 0; i < count; i++) {
      const preset = PLAYER_PRESETS[i];
      const isBot = state.mode === "cpu" && i === 1;
      state.players.push({
        id: preset.id,
        name: isBot ? "Sky Bot" : preset.name,
        color: preset.color,
        rim: preset.rim,
        icon: isBot ? "🤖" : preset.icon,
        isBot,
        pos: 1,
        coins: 0,
        laddersClimbed: 0,
        snakesSlid: 0,
        rolls: 0,
      });
    }

    state.currentPlayerIndex = 0;
    state.turnNumber = 1;
    state.isAnimating = false;
    state.isGameOver = false;
    state.collectedCoins.clear();

    // Reset coin visuals
    BONUS_COIN_TILES.forEach((tileNum) => {
      const c = document.getElementById(`coin-tile-${tileNum}`);
      if (c) c.style.opacity = "1";
    });

    logEl.innerHTML = "";
    addLog("🏝️ Expedition begins at Tile 1! Roll the die to move.", "");
    setDieFace(1);
    rollResultBadge.textContent = "Ready to Roll!";
    victoryModal.hidden = true;
    setupModal.hidden = true;

    renderTokens();
    updateHUD();
  }

  function updateHUD() {
    const current = state.players[state.currentPlayerIndex];
    turnCounterEl.textContent = `Turn ${state.turnNumber}`;

    if (current) {
      turnDot.style.background = current.color;
      turnPlayerName.textContent = current.isBot ? `${current.name} (Thinking...)` : current.name;
      turnTilePill.textContent = `Tile ${current.pos}`;
    }

    const canRoll = !state.isAnimating && !state.isGameOver && current && !current.isBot;
    rollBtn.disabled = !canRoll;

    playerListEl.innerHTML = "";
    state.players.forEach((p, idx) => {
      const li = document.createElement("li");
      li.className = `player-row${idx === state.currentPlayerIndex && !state.isGameOver ? " active" : ""}`;

      const av = document.createElement("div");
      av.className = "player-avatar";
      av.style.background = p.color;
      av.textContent = p.icon;

      const meta = document.createElement("div");
      meta.className = "player-meta";

      const nameDiv = document.createElement("div");
      nameDiv.className = "player-name";
      const nameSpan = document.createElement("span");
      nameSpan.textContent = p.name;
      nameDiv.appendChild(nameSpan);
      if (p.isBot) {
        const tag = document.createElement("span");
        tag.className = "bot-tag";
        tag.textContent = "BOT";
        nameDiv.appendChild(tag);
      }

      const subDiv = document.createElement("div");
      subDiv.className = "player-sub";
      subDiv.textContent = `🪙 ${p.coins}  •  🪜 ${p.laddersClimbed}  •  🐍 ${p.snakesSlid}`;

      meta.appendChild(nameDiv);
      meta.appendChild(subDiv);

      const posBadge = document.createElement("div");
      posBadge.className = "player-pos-badge";
      posBadge.textContent = `#${p.pos}`;

      li.appendChild(av);
      li.appendChild(meta);
      li.appendChild(posBadge);
      playerListEl.appendChild(li);
    });
  }

  function addLog(message, type = "") {
    const li = document.createElement("li");
    if (type) li.className = type;
    li.textContent = message;
    logEl.prepend(li);
    while (logEl.children.length > 25) {
      logEl.removeChild(logEl.lastChild);
    }
  }

  let toastTimer = null;
  function showToast(text) {
    boardToast.textContent = text;
    boardToast.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      boardToast.classList.remove("visible");
    }, 1850);
  }

  function setDieFace(value) {
    dieCube.classList.remove("show-1", "show-2", "show-3", "show-4", "show-5", "show-6");
    dieCube.classList.add(`show-${value}`);
    dieCube.setAttribute("aria-label", `Die showing ${value}`);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  // --- Turn & Animation Engine ---
  async function handleRoll() {
    if (state.isAnimating || state.isGameOver) return;
    const player = state.players[state.currentPlayerIndex];
    if (!player) return;

    state.isAnimating = true;
    updateHUD();

    const roll = Math.floor(Math.random() * 6) + 1;
    player.rolls += 1;

    // 1. Animate 3D die tumble
    rollResultBadge.textContent = `${player.name} is rolling...`;
    sfxDiceRoll();
    dieCube.classList.remove("rolling");
    dieShadow.classList.remove("bouncing");
    void dieCube.offsetWidth; // trigger reflow
    dieCube.classList.add("rolling");
    dieShadow.classList.add("bouncing");

    await sleep(620);
    dieCube.classList.remove("rolling");
    setDieFace(roll);
    rollResultBadge.textContent = `${player.name} rolled a ${roll}!`;

    const target = player.pos + roll;

    // 2. Check exact-finish rule
    if (state.exactFinish && target > 100) {
      const needed = 100 - player.pos;
      showToast(`Need ${needed} to unlock Tile 100!`);
      addLog(`🎲 ${player.name} rolled ${roll} at Tile ${player.pos} (needs ${needed} for 100).`);
      await sleep(550);
      advanceTurn(roll);
      return;
    }

    const clampedTarget = Math.min(100, target);

    // 3. Hop step-by-step across tiles
    for (let step = player.pos + 1, idx = 0; step <= clampedTarget; step++, idx++) {
      player.pos = step;
      sfxHop(idx);
      const pCenter = getTileCenter(step);
      // Slight upward arc feel on hop
      renderTokens({ playerId: player.id, x: pCenter.x, y: pCenter.y - 10 });
      await sleep(110);
      renderTokens();
      updateHUD();
      await sleep(105);

      if (BONUS_COIN_TILES.has(step) && !state.collectedCoins.has(step)) {
        state.collectedCoins.add(step);
        player.coins += 10;
        const coinNode = document.getElementById(`coin-tile-${step}`);
        if (coinNode) coinNode.style.opacity = "0.2";
        sfxCoin();
        showToast(`🪙 +10 Bonus Coins at Tile ${step}!`);
      }
    }

    // 4. Check Ladder or Snake at landing tile
    const ladder = LADDERS.find((l) => l.from === player.pos);
    const snake = SNAKES.find((s) => s.from === player.pos);

    if (ladder) {
      await sleep(180);
      showToast(`🪜 Ladder Climb! ${ladder.from} → ${ladder.to}`);
      sfxLadderClimb();
      await animateAlongLine(player, ladder.from, ladder.to, 580);
      player.pos = ladder.to;
      player.laddersClimbed += 1;
      player.coins += 5;
      renderTokens();
      addLog(`🪜 ${player.name} rolled ${roll}, landed on ${ladder.from} & climbed to ${ladder.to}! (+5🪙)`, "log-ladder");
    } else if (snake) {
      await sleep(180);
      showToast(`🐍 Sky Serpent Slide! ${snake.from} → ${snake.to}`);
      sfxSnakeSlide();
      await animateAlongSnake(player, snake.from, snake.to, 680);
      player.pos = snake.to;
      player.snakesSlid += 1;
      renderTokens();
      addLog(`🐍 ${player.name} rolled ${roll}, hit serpent at ${snake.from} & slid to ${snake.to}!`, "log-snake");
    } else {
      addLog(`🎲 ${player.name} rolled ${roll} and moved to Tile ${player.pos}.`);
    }

    updateHUD();

    // 5. Check Victory
    if (player.pos === 100) {
      state.isGameOver = true;
      state.isAnimating = false;
      sfxVictory();
      showToast(`🏆 ${player.name} unlocked the Treasure Chest!`);
      addLog(`🏆 ${player.name} reached Tile 100 and won the expedition!`, "log-win");
      updateHUD();
      await sleep(420);
      showVictoryModal(player);
      return;
    }

    // 6. Advance Turn (or Bonus Roll on 6)
    await sleep(220);
    advanceTurn(roll);
  }

  async function animateAlongLine(player, fromTile, toTile, durationMs) {
    const start = getTileCenter(fromTile);
    const end = getTileCenter(toTile);
    const frames = 22;
    for (let i = 1; i <= frames; i++) {
      const t = i / frames;
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      renderTokens({
        playerId: player.id,
        x: start.x + (end.x - start.x) * ease,
        y: start.y + (end.y - start.y) * ease,
      });
      await sleep(durationMs / frames);
    }
  }

  async function animateAlongSnake(player, fromTile, toTile, durationMs) {
    const pathEl = state.snakePaths.get(fromTile);
    if (!pathEl || typeof pathEl.getTotalLength !== "function") {
      return animateAlongLine(player, fromTile, toTile, durationMs);
    }
    const totalLen = pathEl.getTotalLength();
    const frames = 26;
    for (let i = 1; i <= frames; i++) {
      const pt = pathEl.getPointAtLength((totalLen * i) / frames);
      renderTokens({ playerId: player.id, x: pt.x, y: pt.y });
      await sleep(durationMs / frames);
    }
  }

  function advanceTurn(lastRoll) {
    const current = state.players[state.currentPlayerIndex];
    if (state.bonusSix && lastRoll === 6) {
      showToast(`⭐ Rolled a 6! Bonus roll for ${current.name}!`);
      rollResultBadge.textContent = `Bonus roll for ${current.name}!`;
    } else {
      state.currentPlayerIndex = (state.currentPlayerIndex + 1) % state.players.length;
      if (state.currentPlayerIndex === 0) {
        state.turnNumber += 1;
      }
      const next = state.players[state.currentPlayerIndex];
      rollResultBadge.textContent = `${next.name}'s turn!`;
    }

    state.isAnimating = false;
    renderTokens();
    updateHUD();

    const active = state.players[state.currentPlayerIndex];
    if (active && active.isBot && !state.isGameOver) {
      setTimeout(() => {
        if (!state.isAnimating && !state.isGameOver) {
          handleRoll();
        }
      }, 650);
    }
  }

  function showVictoryModal(winner) {
    victorySummary.textContent = `${winner.name} conquered the floating islands and unlocked the Golden Treasure Chest at Tile 100!`;
    victoryStats.innerHTML = `
      <div class="stat-box"><strong>${winner.rolls}</strong><span>Rolls</span></div>
      <div class="stat-box"><strong>${winner.laddersClimbed}</strong><span>Ladders</span></div>
      <div class="stat-box"><strong>${winner.coins} 🪙</strong><span>Coins</span></div>
    `;
    victoryModal.hidden = false;
  }

  // --- Event Listeners ---
  rollBtn.addEventListener("click", () => handleRoll());

  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "Enter") {
      const anyModalOpen = !setupModal.hidden || !rulesModal.hidden || !victoryModal.hidden;
      if (anyModalOpen) return;
      const active = state.players[state.currentPlayerIndex];
      if (active && !active.isBot && !state.isAnimating && !state.isGameOver) {
        e.preventDefault();
        handleRoll();
      }
    }
  });

  soundBtn.addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    soundBtn.setAttribute("aria-pressed", String(state.soundEnabled));
    soundIcon.textContent = state.soundEnabled ? "🔊" : "🔇";
  });

  document.getElementById("btn-new-game").addEventListener("click", () => {
    setupModal.hidden = false;
  });

  document.getElementById("btn-cancel-setup").addEventListener("click", () => {
    setupModal.hidden = true;
  });

  document.getElementById("mode-grid").addEventListener("click", (e) => {
    const btn = e.target.closest(".mode-pill");
    if (!btn) return;
    document.querySelectorAll(".mode-pill").forEach((el) => el.classList.remove("active"));
    btn.classList.add("active");
    state.mode = btn.dataset.mode;
  });

  document.getElementById("btn-start-match").addEventListener("click", () => {
    state.bonusSix = document.getElementById("opt-bonus-six").checked;
    state.exactFinish = document.getElementById("opt-exact-finish").checked;
    startNewGame();
  });

  document.getElementById("btn-rules").addEventListener("click", () => {
    rulesModal.hidden = false;
  });

  document.getElementById("btn-close-rules").addEventListener("click", () => {
    rulesModal.hidden = true;
  });

  document.getElementById("btn-play-again").addEventListener("click", () => {
    startNewGame();
  });

  document.getElementById("btn-change-mode").addEventListener("click", () => {
    victoryModal.hidden = true;
    setupModal.hidden = false;
  });

  // --- Boot ---
  buildBoard();
  startNewGame();
})();
