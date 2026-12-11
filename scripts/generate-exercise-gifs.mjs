import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(PROJECT_ROOT, "public", "exercises");

const W = 320;
const H = 240;
const FRAMES = 24;
const DELAY_CS = 6; // 60ms per frame (~16.7 fps, 1.44s per cycle)

// 16-color IronLog palette (4-bit indexed GIF)
const PALETTE = [
  [13, 17, 23],    // 0: #0D1117 bg
  [22, 28, 38],    // 1: #161C26 subtle grid / bench fill
  [35, 44, 59],    // 2: #232C3B floor / dark frame
  [59, 72, 94],    // 3: #3B485E machine frame / bench pad
  [100, 116, 139], // 4: #64748B bar / cable
  [148, 163, 184], // 5: #94A3B8 rear limb (depth)
  [226, 232, 240], // 6: #E2E8F0 front limb / torso
  [248, 250, 252], // 7: #F8FAFC bright highlight
  [59, 130, 246],  // 8: #3B82F6 active muscle blue
  [96, 165, 250],  // 9: #60A5FA motion arrow / glow
  [16, 185, 129],  // 10: #10B981 emerald accent
  [52, 211, 153],  // 11: #34D399 bright emerald
  [245, 158, 11],  // 12: #F59E0B amber (kettlebell/rope/accent)
  [239, 68, 68],   // 13: #EF4444 plate rim
  [30, 58, 95],    // 14: #1E3A5F soft blue halo
  [71, 85, 105],   // 15: #475569 mid equipment
];

const C = {
  BG: 0,
  GRID: 1,
  FLOOR: 2,
  BENCH: 3,
  BAR: 4,
  REAR: 5,
  BODY: 6,
  BRIGHT: 7,
  ACTIVE: 8,
  ARROW: 9,
  EMERALD: 10,
  EMERALD_LT: 11,
  AMBER: 12,
  RED: 13,
  HALO: 14,
  EQUIP: 15,
};

// ============================================================
// Minimal GIF89a LZW Encoder (4-bit, 16 colors, infinite loop)
// ============================================================
function encodeGif(frames, width, height, delayCs) {
  const bytes = [];
  const pushStr = (s) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const pushU16 = (v) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header
  pushStr("GIF89a");
  // Logical Screen Descriptor
  pushU16(width);
  pushU16(height);
  bytes.push(0xf3); // Global Color Table flag (1), color res (7), sort (0), size (3 => 2^(3+1) = 16)
  bytes.push(0); // bg color index
  bytes.push(0); // pixel aspect ratio

  // Global Color Table (16 * 3 bytes)
  for (let i = 0; i < 16; i++) {
    const [r, g, b] = PALETTE[i];
    bytes.push(r, g, b);
  }

  // NETSCAPE2.0 Application Extension (infinite loop)
  bytes.push(0x21, 0xff, 0x0b);
  pushStr("NETSCAPE2.0");
  bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const pixels of frames) {
    // Graphic Control Extension
    bytes.push(0x21, 0xf9, 0x04, 0x04);
    pushU16(delayCs);
    bytes.push(0x00, 0x00);

    // Image Descriptor
    bytes.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    bytes.push(0x00); // no local color table

    // LZW Image Data (minCodeSize = 4)
    const minCodeSize = 4;
    bytes.push(minCodeSize);
    const lzw = lzwEncode(pixels, minCodeSize);
    let offset = 0;
    while (offset < lzw.length) {
      const chunk = Math.min(255, lzw.length - offset);
      bytes.push(chunk);
      for (let i = 0; i < chunk; i++) bytes.push(lzw[offset + i]);
      offset += chunk;
    }
    bytes.push(0x00); // block terminator
  }

  bytes.push(0x3b); // GIF Trailer
  return Buffer.from(bytes);
}

function lzwEncode(pixels, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  // Dictionary: key = (prefix << 4) | suffix -> code
  let dict = new Int32Array(4096 * 16).fill(-1);
  const out = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emit = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      out.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  emit(clearCode);
  let prefix = pixels[0];

  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i];
    const key = (prefix << 4) | k;
    const found = dict[key];
    if (found !== -1) {
      prefix = found;
    } else {
      emit(prefix);
      if (nextCode < 4096) {
        dict[key] = nextCode++;
        if (nextCode > 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        emit(clearCode);
        dict.fill(-1);
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      }
      prefix = k;
    }
  }

  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) out.push(bitBuf & 0xff);
  return out;
}

// ============================================================
// 2D Software Canvas
// ============================================================
class Canvas {
  constructor() {
    this.buf = new Uint8Array(W * H);
  }
  clear() {
    this.buf.fill(C.BG);
    // Subtle gym grid
    for (let x = 20; x < W; x += 40) {
      for (let y = 0; y < H; y += 2) this.px(x, y, C.GRID);
    }
    for (let y = 20; y < H; y += 40) {
      for (let x = 0; x < W; x += 2) this.px(x, y, C.GRID);
    }
  }
  px(x, y, col) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 0 && ix < W && iy >= 0 && iy < H) {
      this.buf[iy * W + ix] = col;
    }
  }
  rect(x, y, w, h, col) {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(W - 1, Math.ceil(x + w));
    const y1 = Math.min(H - 1, Math.ceil(y + h));
    for (let py = y0; py <= y1; py++) {
      const row = py * W;
      for (let px = x0; px <= x1; px++) this.buf[row + px] = col;
    }
  }
  circle(cx, cy, r, col) {
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(H - 1, Math.ceil(cy + r));
    const r2 = r * r;
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      const row = py * W;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        if (dx * dx + dy * dy <= r2) this.buf[row + px] = col;
      }
    }
  }
  ring(cx, cy, r, thickness, col) {
    const x0 = Math.max(0, Math.floor(cx - r - thickness));
    const x1 = Math.min(W - 1, Math.ceil(cx + r + thickness));
    const y0 = Math.max(0, Math.floor(cy - r - thickness));
    const y1 = Math.min(H - 1, Math.ceil(cy + r + thickness));
    const rIn2 = Math.max(0, r - thickness) ** 2;
    const rOut2 = (r + thickness) ** 2;
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      const row = py * W;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rIn2 && d2 <= rOut2) this.buf[row + px] = col;
      }
    }
  }
  capsule(x1, y1, x2, y2, r, col) {
    const x0 = Math.max(0, Math.floor(Math.min(x1, x2) - r - 1));
    const xMax = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + r + 1));
    const y0 = Math.max(0, Math.floor(Math.min(y1, y2) - r - 1));
    const yMax = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + r + 1));
    const vx = x2 - x1;
    const vy = y2 - y1;
    const len2 = vx * vx + vy * vy;
    const r2 = r * r;
    for (let py = y0; py <= yMax; py++) {
      const row = py * W;
      for (let px = x0; px <= xMax; px++) {
        let t = len2 > 0 ? ((px - x1) * vx + (py - y1) * vy) / len2 : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const dx = px - (x1 + t * vx);
        const dy = py - (y1 + t * vy);
        if (dx * dx + dy * dy <= r2) this.buf[row + px] = col;
      }
    }
  }
  dashedLine(x1, y1, x2, y2, col) {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(1, Math.floor(dist));
    for (let i = 0; i <= steps; i++) {
      if (Math.floor(i / 4) % 2 === 0) {
        const t = i / steps;
        this.circle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 1, col);
      }
    }
  }
  arrow(x1, y1, x2, y2, col = C.ARROW) {
    this.dashedLine(x1, y1, x2, y2, col);
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const len = 7;
    this.capsule(x2, y2, x2 - Math.cos(ang - 0.5) * len, y2 - Math.sin(ang - 0.5) * len, 1.2, col);
    this.capsule(x2, y2, x2 - Math.cos(ang + 0.5) * len, y2 - Math.sin(ang + 0.5) * len, 1.2, col);
  }
  floor(y = 206) {
    this.rect(18, y, W - 36, 4, C.FLOOR);
  }
  plate(cx, cy, r = 13, accent = C.EMERALD) {
    this.circle(cx, cy, r, C.EQUIP);
    this.ring(cx, cy, r - 2, 1.2, accent);
    this.circle(cx, cy, 3, C.BRIGHT);
  }
  dumbbell(cx, cy, angle = 0) {
    const dx = Math.cos(angle) * 7;
    const dy = Math.sin(angle) * 7;
    this.capsule(cx - dx, cy - dy, cx + dx, cy + dy, 2.5, C.BAR);
    this.circle(cx - dx, cy - dy, 5, C.EMERALD);
    this.circle(cx + dx, cy + dy, 5, C.EMERALD);
  }
  barbellSide(cx, cy, plateR = 14) {
    this.plate(cx, cy, plateR, C.EMERALD);
  }
  barbellFront(x1, y1, x2, y2) {
    this.capsule(x1 - 14, y1, x2 + 14, y2, 2.2, C.BAR);
    this.rect(x1 - 16, y1 - 11, 5, 22, C.EMERALD);
    this.rect(x1 - 22, y1 - 9, 4, 18, C.EQUIP);
    this.rect(x2 + 11, y2 - 11, 5, 22, C.EMERALD);
    this.rect(x2 + 18, y2 - 9, 4, 18, C.EQUIP);
  }
}

// Smooth rep cycle: 0 -> 1 -> 0 with natural athletic tempo
const rep = (t) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
const lerp = (a, b, t) => a + (b - a) * t;

// Two-bone 2D Inverse Kinematics solver for realistic elbows & knees
function solveIK(ax, ay, bx, by, l1, l2, flip = 1) {
  const dx = bx - ax;
  const dy = by - ay;
  let d = Math.hypot(dx, dy);
  const maxD = Math.max(0.01, l1 + l2 - 0.5);
  const minD = Math.abs(l1 - l2) + 0.5;
  d = Math.min(maxD, Math.max(minD, d));
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const base = Math.atan2(dy, dx);
  const ang = base + flip * a;
  return [ax + Math.cos(ang) * l1, ay + Math.sin(ang) * l1];
}

// Draw a side-view athletic figure from joint coordinates
function drawSideFigure(cv, j, activePart = "chest") {
  const col = (part, fallback = C.BODY) => (activePart === part ? C.ACTIVE : fallback);

  // Subtle active muscle glow
  const glow = (x, y) => cv.circle(x, y, 13, C.HALO);
  if (activePart === "chest" || activePart === "upper_back" || activePart === "lats") {
    glow(lerp(j.hip[0], j.sh[0], 0.65), lerp(j.hip[1], j.sh[1], 0.65));
  } else if (activePart === "quads" || activePart === "hamstrings") {
    glow(lerp(j.hip[0], j.knee[0], 0.5), lerp(j.hip[1], j.knee[1], 0.5));
  } else if (activePart === "glutes") {
    glow(j.hip[0], j.hip[1]);
  } else if (activePart === "abs" || activePart === "lower_back") {
    glow(lerp(j.hip[0], j.sh[0], 0.35), lerp(j.hip[1], j.sh[1], 0.35));
  } else if (activePart === "biceps" || activePart === "triceps") {
    glow(lerp(j.sh[0], j.elb[0], 0.55), lerp(j.sh[1], j.elb[1], 0.55));
  } else if (activePart === "delts") {
    glow(j.sh[0], j.sh[1]);
  } else if (activePart === "calves") {
    glow(lerp(j.knee[0], j.foot[0], 0.45), lerp(j.knee[1], j.foot[1], 0.45));
  }

  // Rear leg (if provided)
  if (j.knee2 && j.foot2) {
    cv.capsule(j.hip[0], j.hip[1], j.knee2[0], j.knee2[1], 6, C.REAR);
    cv.capsule(j.knee2[0], j.knee2[1], j.foot2[0], j.foot2[1], 5, C.REAR);
  }
  // Rear arm (if provided)
  if (j.elb2 && j.hand2) {
    cv.capsule(j.sh[0], j.sh[1], j.elb2[0], j.elb2[1], 4.5, C.REAR);
    cv.capsule(j.elb2[0], j.elb2[1], j.hand2[0], j.hand2[1], 4, C.REAR);
  }

  // Front leg
  const thighCol =
    activePart === "quads" || activePart === "hamstrings" ? C.ACTIVE : C.BODY;
  const shinCol = activePart === "calves" ? C.ACTIVE : C.BODY;
  cv.capsule(j.hip[0], j.hip[1], j.knee[0], j.knee[1], 7, thighCol);
  cv.capsule(j.knee[0], j.knee[1], j.foot[0], j.foot[1], 5.5, shinCol);
  // Foot shoe
  cv.capsule(j.foot[0] - 4, j.foot[1], j.foot[0] + 10, j.foot[1], 3.5, C.BRIGHT);

  // Torso
  const torsoCol =
    activePart === "chest" ||
    activePart === "lats" ||
    activePart === "upper_back" ||
    activePart === "abs" ||
    activePart === "lower_back"
      ? C.ACTIVE
      : C.BODY;
  cv.capsule(j.hip[0], j.hip[1], j.sh[0], j.sh[1], 9, torsoCol);
  if (activePart === "glutes") {
    cv.circle(j.hip[0], j.hip[1], 10, C.ACTIVE);
  }

  // Head
  cv.circle(j.head[0], j.head[1], 10.5, C.BODY);

  // Front arm
  const upperArmCol =
    activePart === "biceps" || activePart === "triceps" || activePart === "delts"
      ? C.ACTIVE
      : C.BODY;
  cv.capsule(j.sh[0], j.sh[1], j.elb[0], j.elb[1], 5.5, upperArmCol);
  cv.capsule(j.elb[0], j.elb[1], j.hand[0], j.hand[1], 4.5, C.BODY);
  if (activePart === "delts") {
    cv.circle(j.sh[0], j.sh[1], 8, C.ACTIVE);
  }

  // Joint dots
  cv.circle(j.sh[0], j.sh[1], 3, C.BRIGHT);
  cv.circle(j.elb[0], j.elb[1], 2.5, C.BRIGHT);
  cv.circle(j.hip[0], j.hip[1], 3, C.BRIGHT);
  cv.circle(j.knee[0], j.knee[1], 2.5, C.BRIGHT);
}

// ============================================================
// Exercise Animation Renderers (all 60 exercises)
// ============================================================
function drawBenchPress(cv, t, { incline = false, dumbbell = false, closeGrip = false }) {
  const p = rep(t);
  cv.floor(208);

  if (!incline) {
    // Flat bench
    cv.rect(86, 152, 132, 10, C.BENCH);
    cv.rect(100, 162, 10, 44, C.EQUIP);
    cv.rect(196, 162, 10, 44, C.EQUIP);
    const sh = [118, 144];
    const hip = [178, 145];
    const head = [96, 142];
    const knee = [220, 154];
    const foot = [226, 204];
    const handY = lerp(128, 78, p);
    const handX = closeGrip ? 132 : 124;
    const elb = solveIK(sh[0], sh[1], handX, handY, 32, 30, 1);
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, closeGrip ? "triceps" : "chest");
    if (dumbbell) {
      cv.dumbbell(handX, handY, 0);
    } else {
      cv.barbellSide(handX, handY, 14);
    }
    cv.arrow(handX + 30, 128, handX + 30, 78);
  } else {
    // Incline bench (30 deg)
    cv.capsule(100, 118, 174, 158, 6, C.BENCH);
    cv.rect(170, 156, 42, 10, C.BENCH);
    cv.rect(112, 130, 10, 76, C.EQUIP);
    cv.rect(196, 166, 10, 40, C.EQUIP);
    const sh = [122, 118];
    const hip = [176, 149];
    const head = [104, 104];
    const knee = [218, 160];
    const foot = [226, 204];
    const handX = lerp(136, 128, p);
    const handY = lerp(112, 60, p);
    const elb = solveIK(sh[0], sh[1], handX, handY, 32, 30, 1);
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "chest");
    if (dumbbell) {
      cv.dumbbell(handX, handY, 0);
    } else {
      cv.barbellSide(handX, handY, 13);
    }
    cv.arrow(160, 110, 156, 62);
  }
}

function drawCableFly(cv, t) {
  const p = rep(t);
  cv.floor(208);
  // Cable tower behind
  cv.rect(52, 32, 12, 174, C.EQUIP);
  cv.circle(64, 56, 6, C.BAR);
  const hip = [156, 136];
  const sh = [172, 82];
  const head = [180, 62];
  const knee = [176, 172];
  const foot = [178, 204];
  const knee2 = [138, 174];
  const foot2 = [126, 204];
  const handX = lerp(152, 224, p);
  const handY = lerp(78, 128, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 31, 30, 1);
  // Cable line
  cv.capsule(64, 56, handX, handY, 1.3, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY] }, "chest");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(182, 88, 224, 118);
}

function drawPecDeck(cv, t, reverse = false) {
  const p = rep(t);
  cv.floor(208);
  // Machine post & seat
  cv.rect(114, 56, 14, 150, C.EQUIP);
  cv.rect(128, 148, 52, 10, C.BENCH);
  const sh = [142, 92];
  const hip = [146, 144];
  const head = [142, 68];
  const knee = [188, 150];
  const foot = [190, 204];
  const handX = reverse ? lerp(196, 128, p) : lerp(136, 202, p);
  const handY = reverse ? lerp(94, 96, p) : lerp(92, 94, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 31, 30, 1);
  // Machine lever arm
  cv.capsule(126, 64, handX, handY, 2.5, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, reverse ? "delts" : "chest");
  cv.circle(handX, handY, 5, C.EMERALD);
  if (reverse) cv.arrow(194, 76, 134, 76);
  else cv.arrow(140, 76, 200, 76);
}

function drawDip(cv, t) {
  const p = rep(t);
  cv.floor(208);
  // Dip station bars
  cv.rect(112, 116, 10, 90, C.EQUIP);
  cv.rect(196, 116, 10, 90, C.EQUIP);
  cv.capsule(112, 116, 206, 116, 4, C.BAR);
  const drop = lerp(0, 32, p);
  const hand = [158, 116];
  const sh = [166, 76 + drop];
  const hip = [150, 126 + drop];
  const head = [174, 54 + drop];
  const knee = [148, 166 + drop * 0.7];
  const foot = [132, 184 + drop * 0.5];
  const elb = solveIK(sh[0], sh[1], hand[0], hand[1], 28, 28, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "chest");
  cv.arrow(224, 76, 224, 118);
}

function drawPushUp(cv, t) {
  const p = rep(t);
  cv.floor(200);
  const foot = [72, 196];
  const hand = [226, 196];
  const drop = lerp(0, 34, p);
  const sh = [218, 136 + drop];
  const hip = [146, 166 + drop * 0.52];
  const knee = [110, 182 + drop * 0.25];
  const head = [242, 128 + drop];
  const elb = solveIK(sh[0], sh[1], hand[0], hand[1], 32, 32, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "chest");
  cv.arrow(260, 134, 260, 174);
}

function drawMachineChestPress(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(104, 62, 16, 144, C.EQUIP);
  cv.rect(120, 148, 52, 10, C.BENCH);
  const sh = [134, 96];
  const hip = [138, 144];
  const head = [134, 72];
  const knee = [184, 150];
  const foot = [186, 204];
  const handX = lerp(148, 196, p);
  const handY = 98;
  const elb = solveIK(sh[0], sh[1], handX, handY, 31, 30, 1);
  cv.capsule(116, 70, handX, handY, 3, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "chest");
  cv.circle(handX, handY, 5, C.EMERALD);
  cv.arrow(152, 78, 198, 78);
}

function drawOverheadPress(cv, t, { seated = false, dumbbell = false, arnold = false }) {
  const p = rep(t);
  cv.floor(208);
  if (seated) {
    cv.rect(124, 90, 12, 66, C.BENCH);
    cv.rect(124, 152, 56, 10, C.BENCH);
    cv.rect(136, 162, 10, 44, C.EQUIP);
    cv.rect(164, 162, 10, 44, C.EQUIP);
  }
  const sh = seated ? [146, 98] : [156, 94];
  const hip = seated ? [148, 148] : [156, 146];
  const head = seated ? [148, 74] : [156, 70];
  const knee = seated ? [190, 152] : [158, 176];
  const foot = seated ? [192, 204] : [158, 204];
  const handX = arnold ? lerp(176, 150, p) : sh[0] + 6;
  const handY = lerp(sh[1] - 4, sh[1] - 56, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 29, 1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "delts");
  if (dumbbell) cv.dumbbell(handX, handY, 0);
  else cv.barbellSide(handX, handY, 13);
  cv.arrow(sh[0] + 42, sh[1] - 4, sh[0] + 42, sh[1] - 56);
}

function drawLateralRaise(cv, t, cable = false) {
  const p = rep(t);
  cv.floor(208);
  const cx = cable ? 182 : 160;
  if (cable) {
    cv.rect(62, 46, 12, 160, C.EQUIP);
    cv.circle(74, 194, 5, C.BAR);
  }
  // Front-facing athletic figure
  cv.circle(cx, 62, 11, C.BODY); // head
  cv.capsule(cx, 82, cx, 136, 12, C.BODY); // torso
  // Delts glow
  cv.circle(cx - 18, 84, 10, C.HALO);
  cv.circle(cx + 18, 84, 10, C.HALO);
  cv.circle(cx - 18, 84, 6, C.ACTIVE);
  cv.circle(cx + 18, 84, 6, C.ACTIVE);
  // Legs
  cv.capsule(cx - 8, 136, cx - 12, 204, 6.5, C.BODY);
  cv.capsule(cx + 8, 136, cx + 12, 204, 6.5, C.BODY);

  const ang = lerp(Math.PI * 0.45, 0.04, p);
  const armL = 48;
  // Right arm (always moves)
  const rx = cx + 18 + Math.cos(ang) * armL;
  const ry = 84 + Math.sin(ang) * armL;
  cv.capsule(cx + 18, 84, rx, ry, 5, C.BODY);
  if (cable) {
    cv.capsule(74, 194, rx, ry, 1.3, C.BAR);
    cv.circle(rx, ry, 4.5, C.AMBER);
    // Left arm rests on hip
    cv.capsule(cx - 18, 84, cx - 24, 132, 5, C.BODY);
  } else {
    cv.dumbbell(rx, ry, ang);
    const lx = cx - 18 - Math.cos(ang) * armL;
    const ly = 84 + Math.sin(ang) * armL;
    cv.capsule(cx - 18, 84, lx, ly, 5, C.BODY);
    cv.dumbbell(lx, ly, -ang);
  }
  cv.arrow(cx + 42, 132, cx + 68, 84);
}

function drawFacePull(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 36, 12, 170, C.EQUIP);
  cv.circle(74, 72, 6, C.BAR);
  const hip = [194, 138];
  const sh = [198, 84];
  const head = [196, 62];
  const knee = [184, 174];
  const foot = [180, 204];
  const knee2 = [208, 174];
  const foot2 = [216, 204];
  const handX = lerp(136, 178, p);
  const handY = lerp(74, 66, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 28, 1);
  cv.capsule(74, 72, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY] }, "delts");
  cv.circle(handX, handY, 5, C.AMBER);
  cv.arrow(136, 52, 180, 52);
}

function drawTricepPushdown(cv, t, overhead = false) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 34, 12, 172, C.EQUIP);
  cv.circle(74, overhead ? 120 : 48, 6, C.BAR);
  if (!overhead) {
    const hip = [174, 136];
    const sh = [168, 84];
    const head = [164, 62];
    const knee = [176, 174];
    const foot = [176, 204];
    const elb = [158, 114];
    const handX = lerp(130, 152, p);
    const handY = lerp(108, 144, p);
    cv.capsule(74, 48, handX, handY, 1.4, C.BAR);
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "triceps");
    cv.circle(handX, handY, 4.5, C.AMBER);
    cv.arrow(116, 108, 126, 144);
  } else {
    const hip = [168, 136];
    const sh = [184, 86];
    const head = [194, 66];
    const knee = [188, 174];
    const foot = [192, 204];
    const knee2 = [152, 174];
    const foot2 = [142, 204];
    const elb = [188, 62];
    const handX = lerp(164, 218, p);
    const handY = lerp(70, 56, p);
    cv.capsule(74, 120, handX, handY, 1.4, C.BAR);
    drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY] }, "triceps");
    cv.circle(handX, handY, 4.5, C.AMBER);
    cv.arrow(176, 42, 222, 42);
  }
}

function drawSkullcrusher(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(86, 152, 132, 10, C.BENCH);
  cv.rect(100, 162, 10, 44, C.EQUIP);
  cv.rect(196, 162, 10, 44, C.EQUIP);
  const sh = [120, 144];
  const hip = [178, 145];
  const head = [96, 142];
  const knee = [220, 154];
  const foot = [226, 204];
  const elb = [114, 112];
  const handX = lerp(92, 116, p);
  const handY = lerp(124, 80, p);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "triceps");
  cv.barbellSide(handX, handY, 10);
  cv.arrow(78, 118, 96, 82);
}

function drawPullUp(cv, t, { assisted = false, chinUp = false } = {}) {
  const p = rep(t);
  cv.floor(208);
  // Overhead pull-up bar
  cv.rect(112, 34, 96, 6, C.BAR);
  cv.rect(106, 34, 8, 172, C.EQUIP);
  cv.rect(206, 34, 8, 172, C.EQUIP);
  const lift = lerp(0, 38, p);
  const hand = [160, 38];
  const sh = [160, 92 - lift];
  const head = [160, 72 - lift];
  const hip = [160, 142 - lift];
  const knee = [164, 174 - lift];
  const foot = assisted ? [154, 180 - lift] : [156, 198 - lift * 0.7];
  if (assisted) {
    cv.rect(136, 178 - lift, 48, 8, C.BENCH);
  }
  const elb = solveIK(sh[0], sh[1], hand[0], hand[1], 29, 29, 1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, chinUp ? "biceps" : "lats");
  cv.arrow(230, 108, 230, 66);
}

function drawLatPulldown(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(152, 24, 10, 26, C.EQUIP);
  cv.circle(157, 46, 5, C.BAR);
  cv.rect(126, 152, 56, 10, C.BENCH);
  cv.rect(148, 162, 10, 44, C.EQUIP);
  const sh = [152, 102];
  const hip = [152, 148];
  const head = [154, 78];
  const knee = [194, 154];
  const foot = [196, 204];
  const handX = lerp(158, 166, p);
  const handY = lerp(52, 100, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 28, -1);
  cv.capsule(157, 46, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "lats");
  cv.capsule(handX - 10, handY, handX + 10, handY, 3, C.EMERALD);
  cv.arrow(196, 56, 196, 102);
}

function drawBentOverRow(cv, t) {
  const p = rep(t);
  cv.floor(208);
  const foot = [148, 204];
  const knee = [156, 168];
  const hip = [132, 132];
  const sh = [184, 106];
  const head = [204, 98];
  const handX = lerp(188, 166, p);
  const handY = lerp(164, 128, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 30, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "upper_back");
  cv.barbellSide(handX, handY, 13);
  cv.arrow(212, 162, 200, 126);
}

function drawSeatedCableRow(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(52, 56, 12, 150, C.EQUIP);
  cv.circle(64, 138, 6, C.BAR);
  cv.rect(144, 152, 66, 10, C.BENCH);
  cv.rect(172, 162, 10, 44, C.EQUIP);
  const hip = [180, 146];
  const sh = [lerp(168, 186, p), 96];
  const head = [sh[0] - 2, 74];
  const knee = [132, 158];
  const foot = [96, 174];
  const handX = lerp(114, 162, p);
  const handY = 132;
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 29, -1);
  cv.capsule(64, 138, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "upper_back");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(114, 114, 162, 114);
}

function drawChestSupportedRow(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.capsule(136, 154, 186, 104, 7, C.BENCH);
  cv.rect(152, 148, 10, 58, C.EQUIP);
  const hip = [136, 150];
  const sh = [174, 104];
  const head = [190, 88];
  const knee = [118, 178];
  const foot = [108, 204];
  const handX = lerp(218, 168, p);
  const handY = lerp(128, 124, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 29, 29, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "upper_back");
  cv.circle(handX, handY, 5, C.EMERALD);
  cv.arrow(218, 106, 172, 106);
}

function drawSingleArmRow(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(104, 148, 110, 10, C.BENCH);
  cv.rect(114, 158, 10, 48, C.EQUIP);
  cv.rect(194, 158, 10, 48, C.EQUIP);
  const hip = [128, 116];
  const sh = [184, 108];
  const head = [206, 104];
  const knee = [124, 146];
  const foot = [104, 148];
  const knee2 = [138, 166];
  const foot2 = [138, 204];
  const elb2 = [194, 128];
  const hand2 = [196, 148];
  const handX = lerp(182, 154, p);
  const handY = lerp(168, 124, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 30, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY], elb2, hand2 }, "lats");
  cv.dumbbell(handX, handY, 0);
  cv.arrow(222, 166, 222, 124);
}

function drawStraightArmPulldown(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 34, 12, 172, C.EQUIP);
  cv.circle(74, 48, 6, C.BAR);
  const foot = [186, 204];
  const knee = [182, 168];
  const hip = [196, 134];
  const sh = [166, 92];
  const head = [154, 74];
  const ang = lerp(-2.7, -1.9, p);
  const handX = sh[0] + Math.cos(ang + Math.PI * 0.5) * 54;
  const handY = sh[1] + Math.sin(ang + Math.PI * 0.5) * 54;
  const elb = [lerp(sh[0], handX, 0.52), lerp(sh[1], handY, 0.52) + 3];
  cv.capsule(74, 48, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "lats");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(112, 92, 134, 142);
}

function drawShrug(cv, t) {
  const p = rep(t);
  cv.floor(208);
  const lift = lerp(0, 14, p);
  const foot = [158, 204];
  const knee = [158, 170];
  const hip = [158, 134];
  const sh = [158, 86 - lift];
  const head = [158, 62];
  const hand = [162, 142 - lift];
  const elb = [160, 114 - lift];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "delts");
  cv.barbellSide(hand[0], hand[1], 13);
  cv.arrow(194, 92, 194, 68);
}

function drawBackExtension(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.capsule(104, 202, 164, 142, 5, C.EQUIP);
  cv.rect(146, 138, 26, 10, C.BENCH);
  const foot = [104, 196];
  const knee = [128, 168];
  const hip = [154, 136];
  const ang = lerp(0.9, -0.5, p);
  const sh = [hip[0] + Math.cos(ang) * 52, hip[1] + Math.sin(ang) * 52];
  const head = [sh[0] + Math.cos(ang) * 20, sh[1] + Math.sin(ang) * 20];
  const elb = [sh[0] - 8, sh[1] + 16];
  const hand = [sh[0] + 6, sh[1] + 10];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "lower_back");
  cv.arrow(204, 166, 212, 116);
}

function drawCurl(cv, t, mode = "barbell") {
  const p = rep(t);
  cv.floor(208);
  if (mode === "preacher") {
    cv.rect(112, 152, 46, 10, C.BENCH);
    cv.rect(128, 162, 10, 44, C.EQUIP);
    cv.capsule(168, 142, 194, 104, 7, C.BENCH);
    cv.rect(176, 134, 10, 72, C.EQUIP);
    const hip = [136, 146];
    const sh = [156, 98];
    const head = [158, 76];
    const knee = [156, 174];
    const foot = [148, 204];
    const elb = [180, 122];
    const ang = lerp(0.55, -1.2, p);
    const hand = [elb[0] + Math.cos(ang) * 30, elb[1] + Math.sin(ang) * 30];
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "biceps");
    cv.barbellSide(hand[0], hand[1], 10);
    cv.arrow(218, 136, 206, 92);
    return;
  }
  if (mode === "incline") {
    cv.capsule(104, 108, 168, 156, 6, C.BENCH);
    cv.rect(164, 154, 42, 10, C.BENCH);
    cv.rect(118, 124, 10, 82, C.EQUIP);
    cv.rect(192, 164, 10, 42, C.EQUIP);
    const sh = [126, 108];
    const hip = [168, 148];
    const head = [110, 92];
    const knee = [212, 158];
    const foot = [218, 204];
    const elb = [122, 140];
    const ang = lerp(1.5, -0.45, p);
    const hand = [elb[0] + Math.cos(ang) * 30, elb[1] + Math.sin(ang) * 30];
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "biceps");
    cv.dumbbell(hand[0], hand[1], ang);
    cv.arrow(158, 164, 166, 124);
    return;
  }
  if (mode === "cable") {
    cv.rect(244, 52, 12, 154, C.EQUIP);
    cv.circle(244, 194, 5, C.BAR);
  }
  const foot = [144, 204];
  const knee = [144, 170];
  const hip = [144, 134];
  const sh = [144, 84];
  const head = [144, 60];
  const elb = [148, 114];
  const ang = lerp(1.35, -0.85, p);
  const hand = [elb[0] + Math.cos(ang) * 30, elb[1] + Math.sin(ang) * 30];
  if (mode === "cable") cv.capsule(244, 194, hand[0], hand[1], 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "biceps");
  if (mode === "barbell") cv.barbellSide(hand[0], hand[1], 10);
  else if (mode === "hammer") cv.dumbbell(hand[0], hand[1], Math.PI * 0.5);
  else if (mode === "cable") cv.circle(hand[0], hand[1], 4.5, C.AMBER);
  cv.arrow(188, 144, 188, 92);
}

function drawSquat(cv, t, mode = "back") {
  const p = rep(t);
  cv.floor(208);
  const foot = [164, 204];
  const kneeX = lerp(166, 192, p);
  const kneeY = lerp(168, 162, p);
  const hipX = lerp(158, 126, p);
  const hipY = lerp(132, 162, p);
  const lean = mode === "front" ? lerp(0, 12, p) : lerp(0, 26, p);
  const sh = [hipX + lean, hipY - 50];
  const head = [sh[0] + 4, sh[1] - 22];
  const hand = mode === "front" ? [sh[0] + 12, sh[1] + 2] : [sh[0] - 8, sh[1] - 4];
  const elb = mode === "front" ? [sh[0] + 28, sh[1] + 4] : [sh[0] - 14, sh[1] + 20];
  drawSideFigure(cv, { head, sh, hip: [hipX, hipY], knee: [kneeX, kneeY], foot, elb, hand }, "quads");
  cv.barbellSide(mode === "front" ? sh[0] + 12 : sh[0] - 6, sh[1] - 4, 15);
  cv.arrow(228, 86, 228, 142);
}

function drawHackSquat(cv, t) {
  const p = rep(t);
  cv.floor(208);
  // 45 deg rails
  cv.capsule(110, 62, 212, 204, 4, C.EQUIP);
  const slide = lerp(0, 42, p);
  const sh = [132 + slide * 0.65, 96 + slide * 0.76];
  const hip = [160 + slide * 0.65, 136 + slide * 0.76];
  const head = [sh[0] - 10, sh[1] - 18];
  const foot = [224, 198];
  const knee = solveIK(hip[0], hip[1], foot[0], foot[1], 42, 42, -1);
  // Sled pad
  cv.capsule(sh[0] - 8, sh[1] + 4, hip[0] - 8, hip[1] + 4, 6, C.BENCH);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [sh[0] + 10, sh[1] + 24], hand: [sh[0] + 12, sh[1] + 6] }, "quads");
  cv.arrow(102, 118, 128, 154);
}

function drawLegPress(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.capsule(82, 126, 134, 178, 7, C.BENCH);
  cv.capsule(136, 184, 242, 82, 3, C.EQUIP);
  const sh = [96, 126];
  const hip = [134, 166];
  const head = [82, 110];
  const foot = [lerp(222, 184, p), lerp(104, 142, p)];
  const knee = solveIK(hip[0], hip[1], foot[0], foot[1], 48, 46, -1);
  // Sled platform
  cv.capsule(foot[0] + 6, foot[1] - 18, foot[0] + 18, foot[1] + 14, 5, C.EQUIP);
  cv.plate(foot[0] + 22, foot[1] - 4, 13, C.EMERALD);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [118, 152], hand: [134, 168] }, "quads");
  cv.arrow(176, 114, 214, 78);
}

function drawSplitSquat(cv, t) {
  const p = rep(t);
  cv.floor(208);
  // Rear bench
  cv.rect(68, 164, 54, 10, C.BENCH);
  cv.rect(86, 174, 10, 32, C.EQUIP);
  const drop = lerp(0, 32, p);
  const foot = [194, 204];
  const foot2 = [104, 162];
  const hip = [154, 132 + drop];
  const knee = solveIK(hip[0], hip[1], foot[0], foot[1], 44, 44, -1);
  const knee2 = solveIK(hip[0], hip[1], foot2[0], foot2[1], 42, 42, 1);
  const sh = [160, 82 + drop];
  const head = [162, 60 + drop];
  const elb = [160, 112 + drop];
  const hand = [160, 142 + drop];
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand }, "quads");
  cv.dumbbell(hand[0], hand[1], 0);
  cv.arrow(226, 86, 226, 128);
}

function drawLegExtension(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(108, 100, 12, 56, C.BENCH);
  cv.rect(108, 152, 62, 10, C.BENCH);
  cv.rect(134, 162, 10, 44, C.EQUIP);
  const sh = [126, 104];
  const hip = [128, 146];
  const head = [126, 80];
  const knee = [172, 150];
  const ang = lerp(1.52, 0.08, p);
  const foot = [knee[0] + Math.cos(ang) * 46, knee[1] + Math.sin(ang) * 46];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [128, 132], hand: [148, 152] }, "quads");
  cv.circle(foot[0], foot[1] - 4, 6, C.EMERALD);
  cv.arrow(204, 186, 224, 148);
}

function drawDeadlift(cv, t, mode = "conv") {
  const p = rep(t);
  cv.floor(208);
  const foot = [160, 204];
  const isRdl = mode === "rdl_bb" || mode === "rdl_db";
  const kneeX = isRdl ? lerp(164, 168, p) : lerp(178, 160, p);
  const kneeY = isRdl ? 168 : lerp(166, 168, p);
  const hipX = isRdl ? lerp(156, 118, p) : lerp(124, 158, p);
  const hipY = isRdl ? lerp(132, 138, p) : lerp(152, 132, p);
  const shX = isRdl ? lerp(158, 174, p) : lerp(mode === "trap" ? 158 : 174, 158, p);
  const shY = isRdl ? lerp(82, 118, p) : lerp(mode === "trap" ? 108 : 114, 82, p);
  const head = [shX + (isRdl ? lerp(0, 18, p) : lerp(16, 0, p)), shY - (isRdl ? lerp(22, 10, p) : lerp(12, 22, p))];
  const hand = [shX + 4, shY + 58];
  const elb = [shX + 2, shY + 29];
  drawSideFigure(cv, { head, sh: [shX, shY], hip: [hipX, hipY], knee: [kneeX, kneeY], foot, elb, hand }, "hamstrings");
  if (mode === "rdl_db") cv.dumbbell(hand[0], hand[1], 0);
  else cv.barbellSide(hand[0], Math.min(191, hand[1]), 15);
  cv.arrow(224, 178, 224, 126);
}

function drawLegCurl(cv, t, seated = false) {
  const p = rep(t);
  cv.floor(208);
  if (!seated) {
    cv.rect(86, 152, 136, 10, C.BENCH);
    cv.rect(104, 162, 10, 44, C.EQUIP);
    cv.rect(196, 162, 10, 44, C.EQUIP);
    const sh = [194, 144];
    const hip = [142, 144];
    const head = [218, 140];
    const knee = [100, 146];
    const ang = lerp(Math.PI - 0.08, Math.PI * 0.42, p);
    const foot = [knee[0] + Math.cos(ang) * 44, knee[1] - Math.sin(ang) * 44];
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [204, 158], hand: [216, 162] }, "hamstrings");
    cv.circle(foot[0], foot[1], 6, C.EMERALD);
    cv.arrow(62, 136, 86, 98);
  } else {
    cv.rect(108, 100, 12, 56, C.BENCH);
    cv.rect(108, 152, 62, 10, C.BENCH);
    cv.rect(134, 162, 10, 44, C.EQUIP);
    const sh = [126, 104];
    const hip = [128, 146];
    const head = [126, 80];
    const knee = [172, 150];
    const ang = lerp(0.15, 1.85, p);
    const foot = [knee[0] + Math.cos(ang) * 46, knee[1] + Math.sin(ang) * 46];
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [128, 132], hand: [148, 152] }, "hamstrings");
    cv.circle(foot[0], foot[1] + 5, 6, C.EMERALD);
    cv.arrow(218, 162, 178, 198);
  }
}

function drawHipThrust(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(72, 142, 46, 64, C.BENCH);
  const sh = [118, 140];
  const head = [104, 122];
  const hipY = lerp(186, 142, p);
  const hip = [166, hipY];
  const knee = [208, 144];
  const foot = [212, 204];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [142, 152], hand: [164, hipY - 4] }, "glutes");
  cv.barbellSide(hip[0], hip[1] - 6, 14);
  cv.arrow(166, 126, 166, 96);
}

function drawHipAdduction(cv, t) {
  const p = rep(t);
  cv.floor(208);
  // Front-facing seated machine
  cv.rect(128, 144, 64, 12, C.BENCH);
  cv.rect(154, 156, 12, 50, C.EQUIP);
  cv.circle(160, 68, 11, C.BODY);
  cv.capsule(160, 86, 160, 142, 12, C.BODY);
  const spread = lerp(42, 10, p);
  cv.circle(160, 148, 14, C.HALO);
  // Left & right thighs
  cv.capsule(152, 142, 160 - spread, 162, 7, C.ACTIVE);
  cv.capsule(168, 142, 160 + spread, 162, 7, C.ACTIVE);
  // Shins
  cv.capsule(160 - spread, 162, 160 - spread, 204, 5.5, C.BODY);
  cv.capsule(160 + spread, 162, 160 + spread, 204, 5.5, C.BODY);
  // Pads
  cv.circle(160 - spread + 7, 164, 5, C.EMERALD);
  cv.circle(160 + spread - 7, 164, 5, C.EMERALD);
  cv.arrow(108, 162, 138, 162);
  cv.arrow(212, 162, 182, 162);
}

function drawCalfRaise(cv, t, seated = false) {
  const p = rep(t);
  cv.floor(208);
  const lift = lerp(0, 16, p);
  if (!seated) {
    cv.rect(144, 196, 36, 10, C.EQUIP);
    const foot = [164, 196];
    const knee = [162, 156 - lift];
    const hip = [160, 118 - lift];
    const sh = [160, 72 - lift];
    const head = [160, 50 - lift];
    cv.rect(144, 56 - lift, 32, 10, C.BENCH);
    drawSideFigure(cv, { head, sh, hip, knee, foot: [164, 196 - lift * 0.5], elb: [160, 96 - lift], hand: [166, 74 - lift] }, "calves");
    cv.arrow(204, 188, 204, 156);
  } else {
    cv.rect(108, 152, 52, 10, C.BENCH);
    cv.rect(128, 162, 10, 44, C.EQUIP);
    cv.rect(176, 196, 30, 10, C.EQUIP);
    const sh = [126, 104];
    const hip = [128, 146];
    const head = [126, 80];
    const knee = [174, 150 - lift];
    const foot = [188, 196 - lift * 0.4];
    cv.rect(164, 134 - lift, 22, 10, C.BENCH);
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [142, 128], hand: [168, 138 - lift] }, "calves");
    cv.arrow(216, 166, 216, 136);
  }
}

function drawHangingLegRaise(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(112, 34, 96, 6, C.BAR);
  cv.rect(106, 34, 8, 172, C.EQUIP);
  cv.rect(206, 34, 8, 172, C.EQUIP);
  const hand = [156, 38];
  const sh = [156, 86];
  const head = [156, 68];
  const hip = [156, 134];
  const ang = lerp(1.52, -0.1, p);
  const knee = [hip[0] + Math.cos(ang) * 38, hip[1] + Math.sin(ang) * 38];
  const foot = [knee[0] + Math.cos(ang + 0.15) * 36, knee[1] + Math.sin(ang + 0.15) * 36];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [156, 62], hand }, "abs");
  cv.arrow(196, 186, 216, 134);
}

function drawCableCrunch(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 34, 12, 172, C.EQUIP);
  cv.circle(74, 48, 6, C.BAR);
  const knee = [164, 200];
  const foot = [204, 202];
  const hip = [174, 152];
  const ang = lerp(-1.5, -2.55, p);
  const sh = [hip[0] + Math.cos(ang) * 48, hip[1] + Math.sin(ang) * 48];
  const head = [sh[0] + Math.cos(ang) * 18, sh[1] + Math.sin(ang) * 18];
  const hand = [sh[0] - 8, sh[1] - 6];
  const elb = [sh[0] - 18, sh[1] + 12];
  cv.capsule(74, 48, hand[0], hand[1], 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "abs");
  cv.circle(hand[0], hand[1], 4.5, C.AMBER);
  cv.arrow(112, 118, 108, 160);
}

function drawAbWheel(cv, t) {
  const p = rep(t);
  cv.floor(204);
  const knee = [108, 198];
  const foot = [74, 198];
  const ext = lerp(0, 74, p);
  const hip = [lerp(116, 156, p), lerp(152, 174, p)];
  const sh = [lerp(152, 206, p), lerp(128, 168, p)];
  const head = [sh[0] + 18, sh[1] - 8];
  const hand = [168 + ext, 192];
  const elb = [lerp(sh[0], hand[0], 0.5), lerp(sh[1], hand[1], 0.5)];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "abs");
  cv.circle(hand[0], 196, 10, C.EMERALD);
  cv.circle(hand[0], 196, 4, C.BRIGHT);
  cv.arrow(170, 144, 240, 144);
}

function drawPlank(cv, t) {
  const p = rep(t);
  cv.floor(200);
  const foot = [72, 196];
  const elb = [216, 194];
  const hand = [242, 194];
  const sh = [212, 154];
  const hip = [144, 172];
  const knee = [108, 184];
  const head = [236, 146];
  // Straight posture alignment guide
  cv.dashedLine(72, 186, 236, 138, C.EMERALD_LT);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "abs");
  // Subtle isometric bracing pulse around core
  cv.ring(172, 164, 10 + p * 8, 1.3, C.ARROW);
}

function drawWoodchopper(cv, t) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 34, 12, 172, C.EQUIP);
  cv.circle(74, 58, 6, C.BAR);
  const hip = [174, 136];
  const sh = [174, 86];
  const head = [174, 62];
  const knee = [164, 172];
  const foot = [160, 204];
  const knee2 = [188, 172];
  const foot2 = [196, 204];
  const handX = lerp(128, 220, p);
  const handY = lerp(68, 144, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 28, 1);
  cv.capsule(74, 58, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY] }, "abs");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(134, 58, 220, 126);
}

function drawKettlebellSwing(cv, t) {
  const p = rep(t);
  cv.floor(208);
  const foot = [152, 204];
  const knee = [lerp(164, 152, p), 168];
  const hip = [lerp(128, 156, p), lerp(144, 132, p)];
  const sh = [lerp(166, 154, p), lerp(108, 84, p)];
  const head = [sh[0] + lerp(16, 2, p), sh[1] - lerp(12, 22, p)];
  const ang = lerp(1.9, -0.05, p);
  const hand = [sh[0] + Math.cos(ang) * 52, sh[1] + Math.sin(ang) * 52];
  const elb = [lerp(sh[0], hand[0], 0.5), lerp(sh[1], hand[1], 0.5)];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "glutes");
  // Kettlebell
  cv.circle(hand[0] + Math.cos(ang) * 9, hand[1] + Math.sin(ang) * 9, 9, C.AMBER);
  cv.ring(hand[0], hand[1], 5, 1.5, C.BRIGHT);
  cv.arrow(188, 154, 214, 96);
}

function drawTreadmill(cv, t) {
  cv.floor(208);
  // Treadmill deck & console
  cv.capsule(78, 198, 232, 186, 6, C.EQUIP);
  cv.capsule(222, 186, 238, 100, 4, C.EQUIP);
  cv.rect(218, 92, 26, 12, C.BENCH);
  const phase = 2 * Math.PI * t;
  const bounce = Math.abs(Math.sin(phase)) * 6;
  const hip = [152, 128 - bounce];
  const sh = [162, 78 - bounce];
  const head = [168, 56 - bounce];
  const lAng = Math.sin(phase) * 0.7;
  const rAng = -Math.sin(phase) * 0.7;
  const knee = [hip[0] + Math.sin(lAng) * 34, hip[1] + Math.cos(lAng) * 34];
  const foot = [knee[0] + Math.sin(lAng - 0.5) * 34, Math.min(190, knee[1] + Math.cos(lAng - 0.5) * 34)];
  const knee2 = [hip[0] + Math.sin(rAng) * 34, hip[1] + Math.cos(rAng) * 34];
  const foot2 = [knee2[0] + Math.sin(rAng - 0.5) * 34, Math.min(190, knee2[1] + Math.cos(rAng - 0.5) * 34)];
  const elb = [sh[0] - Math.sin(lAng) * 24, sh[1] + 22];
  const hand = [elb[0] + 20, elb[1] - 4];
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand }, "quads");
}

function drawRowingMachine(cv, t) {
  const p = rep(t);
  cv.floor(208);
  // Erg rail & flywheel
  cv.rect(74, 174, 168, 6, C.EQUIP);
  cv.circle(236, 152, 22, C.EQUIP);
  cv.ring(236, 152, 18, 2, C.EMERALD);
  const foot = [208, 168];
  const hipX = lerp(164, 108, p);
  const hip = [hipX, 156];
  const knee = solveIK(hip[0], hip[1], foot[0], foot[1], 38, 38, -1);
  const lean = lerp(0.35, -0.35, p);
  const sh = [hip[0] + Math.sin(lean) * 48, hip[1] - Math.cos(lean) * 48];
  const head = [sh[0] + Math.sin(lean) * 18, sh[1] - Math.cos(lean) * 18];
  const handX = lerp(206, 126, p);
  const handY = lerp(136, 126, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 28, 28, 1);
  cv.capsule(224, 146, handX, handY, 1.5, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "lats");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(194, 96, 134, 96);
}

// Map all 60 seeded exercise IDs to their exact biomechanical renderer
const RENDERERS = {
  "ex-barbell-bench-press": (cv, t) => drawBenchPress(cv, t, {}),
  "ex-incline-barbell-bench": (cv, t) => drawBenchPress(cv, t, { incline: true }),
  "ex-dumbbell-bench-press": (cv, t) => drawBenchPress(cv, t, { dumbbell: true }),
  "ex-incline-dumbbell-press": (cv, t) => drawBenchPress(cv, t, { incline: true, dumbbell: true }),
  "ex-cable-chest-fly": (cv, t) => drawCableFly(cv, t),
  "ex-pec-deck-fly": (cv, t) => drawPecDeck(cv, t, false),
  "ex-chest-dip": (cv, t) => drawDip(cv, t),
  "ex-push-up": (cv, t) => drawPushUp(cv, t),
  "ex-machine-chest-press": (cv, t) => drawMachineChestPress(cv, t),

  "ex-overhead-press-barbell": (cv, t) => drawOverheadPress(cv, t, {}),
  "ex-seated-db-shoulder-press": (cv, t) => drawOverheadPress(cv, t, { seated: true, dumbbell: true }),
  "ex-arnold-press": (cv, t) => drawOverheadPress(cv, t, { seated: true, dumbbell: true, arnold: true }),
  "ex-db-lateral-raise": (cv, t) => drawLateralRaise(cv, t, false),
  "ex-cable-lateral-raise": (cv, t) => drawLateralRaise(cv, t, true),
  "ex-face-pull": (cv, t) => drawFacePull(cv, t),
  "ex-reverse-pec-deck": (cv, t) => drawPecDeck(cv, t, true),

  "ex-tricep-pushdown-rope": (cv, t) => drawTricepPushdown(cv, t, false),
  "ex-overhead-cable-tricep-ext": (cv, t) => drawTricepPushdown(cv, t, true),
  "ex-ez-bar-skullcrusher": (cv, t) => drawSkullcrusher(cv, t),
  "ex-close-grip-bench": (cv, t) => drawBenchPress(cv, t, { closeGrip: true }),

  "ex-pull-up": (cv, t) => drawPullUp(cv, t, {}),
  "ex-assisted-pull-up": (cv, t) => drawPullUp(cv, t, { assisted: true }),
  "ex-chin-up": (cv, t) => drawPullUp(cv, t, { chinUp: true }),
  "ex-lat-pulldown": (cv, t) => drawLatPulldown(cv, t),
  "ex-barbell-bent-over-row": (cv, t) => drawBentOverRow(cv, t),
  "ex-seated-cable-row": (cv, t) => drawSeatedCableRow(cv, t),
  "ex-chest-supported-row": (cv, t) => drawChestSupportedRow(cv, t),
  "ex-single-arm-db-row": (cv, t) => drawSingleArmRow(cv, t),
  "ex-straight-arm-pulldown": (cv, t) => drawStraightArmPulldown(cv, t),
  "ex-barbell-shrug": (cv, t) => drawShrug(cv, t),
  "ex-back-extension": (cv, t) => drawBackExtension(cv, t),

  "ex-barbell-bicep-curl": (cv, t) => drawCurl(cv, t, "barbell"),
  "ex-ez-bar-preacher-curl": (cv, t) => drawCurl(cv, t, "preacher"),
  "ex-incline-db-curl": (cv, t) => drawCurl(cv, t, "incline"),
  "ex-hammer-curl": (cv, t) => drawCurl(cv, t, "hammer"),
  "ex-cable-bicep-curl": (cv, t) => drawCurl(cv, t, "cable"),

  "ex-barbell-back-squat": (cv, t) => drawSquat(cv, t, "back"),
  "ex-barbell-front-squat": (cv, t) => drawSquat(cv, t, "front"),
  "ex-hack-squat": (cv, t) => drawHackSquat(cv, t),
  "ex-leg-press": (cv, t) => drawLegPress(cv, t),
  "ex-bulgarian-split-squat": (cv, t) => drawSplitSquat(cv, t),
  "ex-leg-extension": (cv, t) => drawLegExtension(cv, t),
  "ex-conventional-deadlift": (cv, t) => drawDeadlift(cv, t, "conv"),
  "ex-trap-bar-deadlift": (cv, t) => drawDeadlift(cv, t, "trap"),
  "ex-romanian-deadlift-barbell": (cv, t) => drawDeadlift(cv, t, "rdl_bb"),
  "ex-romanian-deadlift-db": (cv, t) => drawDeadlift(cv, t, "rdl_db"),
  "ex-lying-leg-curl": (cv, t) => drawLegCurl(cv, t, false),
  "ex-seated-leg-curl": (cv, t) => drawLegCurl(cv, t, true),
  "ex-hip-thrust-barbell": (cv, t) => drawHipThrust(cv, t),
  "ex-hip-adduction": (cv, t) => drawHipAdduction(cv, t),
  "ex-standing-calf-raise": (cv, t) => drawCalfRaise(cv, t, false),
  "ex-seated-calf-raise": (cv, t) => drawCalfRaise(cv, t, true),

  "ex-hanging-leg-raise": (cv, t) => drawHangingLegRaise(cv, t),
  "ex-cable-crunch": (cv, t) => drawCableCrunch(cv, t),
  "ex-ab-wheel-rollout": (cv, t) => drawAbWheel(cv, t),
  "ex-plank": (cv, t) => drawPlank(cv, t),
  "ex-cable-woodchopper": (cv, t) => drawWoodchopper(cv, t),

  "ex-kettlebell-swing": (cv, t) => drawKettlebellSwing(cv, t),
  "ex-treadmill-run": (cv, t) => drawTreadmill(cv, t),
  "ex-rowing-machine": (cv, t) => drawRowingMachine(cv, t),
};

// Verify 100% coverage against seed_exercises.json
const seedPath = path.join(PROJECT_ROOT, "src-tauri", "src", "db", "seed_exercises.json");
const seed = JSON.parse(fs.readFileSync(seedPath, "utf8"));
const missing = seed.exercises.filter((e) => !RENDERERS[e.id]);
if (missing.length > 0) {
  console.error("Missing renderers for:", missing.map((m) => m.id));
  process.exit(1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

let totalBytes = 0;
const cv = new Canvas();

for (const ex of seed.exercises) {
  const frames = [];
  for (let f = 0; f < FRAMES; f++) {
    cv.clear();
    RENDERERS[ex.id](cv, f / FRAMES);
    frames.push(new Uint8Array(cv.buf));
  }
  const gif = encodeGif(frames, W, H, DELAY_CS);
  const outPath = path.join(OUT_DIR, `${ex.id}.gif`);
  fs.writeFileSync(outPath, gif);
  totalBytes += gif.length;
}

console.log(
  `Generated ${seed.exercises.length} exercise GIFs in ${OUT_DIR} (${(totalBytes / 1024).toFixed(1)} KB total)`,
);
