// Studio-grade Retina HTML5 Canvas renderer for IronLog's 60 biomechanical exercise rigs.
// Uses smooth tapered anatomical silhouettes, dynamic active-muscle contraction glow,
// shaded gym equipment, and animated force-trajectory guides at 60fps.

export const STAGE_W = 320;
export const STAGE_H = 240;

export const C = {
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
} as const;

export type ColorToken = (typeof C)[keyof typeof C];

const COLOR_HEX: Record<number, string> = {
  [C.BG]: "#0B101B",
  [C.GRID]: "rgba(148, 163, 184, 0.08)",
  [C.FLOOR]: "#1E293B",
  [C.BENCH]: "#334155",
  [C.BAR]: "#94A3B8",
  [C.REAR]: "#5B6B82",
  [C.BODY]: "#DDE6F2",
  [C.BRIGHT]: "#F8FAFC",
  [C.ACTIVE]: "#3B82F6",
  [C.ARROW]: "#60A5FA",
  [C.EMERALD]: "#10B981",
  [C.EMERALD_LT]: "#34D399",
  [C.AMBER]: "#F59E0B",
  [C.RED]: "#EF4444",
  [C.HALO]: "rgba(59, 130, 246, 0.28)",
  [C.EQUIP]: "#475569",
};

export const rep = (t: number) => 0.5 - 0.5 * Math.cos(2 * Math.PI * t);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export type Pt = readonly number[];

export function solveIK(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  l1: number,
  l2: number,
  flip = 1,
): Pt {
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

export interface SideFigureJoints {
  head: Pt;
  sh: Pt;
  hip: Pt;
  knee: Pt;
  foot: Pt;
  elb: Pt;
  hand: Pt;
  knee2?: Pt;
  foot2?: Pt;
  elb2?: Pt;
  hand2?: Pt;
}

export class HdStageCanvas {
  ctx: CanvasRenderingContext2D;
  t: number;
  pulse: number;

  constructor(ctx: CanvasRenderingContext2D, t = 0) {
    this.ctx = ctx;
    this.t = t;
    this.pulse = rep(t);
  }

  private fillFor(col: number): string {
    return COLOR_HEX[col] ?? "#E2E8F0";
  }

  clear() {
    const { ctx } = this;
    // Deep studio radial gradient backdrop
    const bgGrad = ctx.createRadialGradient(
      STAGE_W * 0.5,
      STAGE_H * 0.42,
      14,
      STAGE_W * 0.5,
      STAGE_H * 0.5,
      STAGE_W * 0.72,
    );
    bgGrad.addColorStop(0, "#162238");
    bgGrad.addColorStop(0.6, "#0E1525");
    bgGrad.addColorStop(1, "#080C14");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, STAGE_W, STAGE_H);

    // Crisp subtle studio blueprint grid
    ctx.save();
    ctx.strokeStyle = "rgba(148, 163, 184, 0.065)";
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let x = 20; x < STAGE_W; x += 32) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, STAGE_H);
    }
    for (let y = 20; y < STAGE_H; y += 32) {
      ctx.moveTo(0, y);
      ctx.lineTo(STAGE_W, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  floor(y = 206) {
    const { ctx } = this;
    // Soft ambient floor shadow beneath athlete
    ctx.save();
    const shadowGrad = ctx.createRadialGradient(
      STAGE_W * 0.5,
      y + 1,
      10,
      STAGE_W * 0.5,
      y + 1,
      115,
    );
    shadowGrad.addColorStop(0, "rgba(2, 6, 23, 0.65)");
    shadowGrad.addColorStop(1, "rgba(2, 6, 23, 0)");
    ctx.fillStyle = shadowGrad;
    ctx.fillRect(28, y - 6, STAGE_W - 56, 14);

    // Sleek gym floor platform line with subtle highlight
    const lineGrad = ctx.createLinearGradient(16, y, STAGE_W - 16, y);
    lineGrad.addColorStop(0, "rgba(51, 65, 85, 0.15)");
    lineGrad.addColorStop(0.2, "rgba(100, 116, 139, 0.55)");
    lineGrad.addColorStop(0.5, "rgba(148, 163, 184, 0.7)");
    lineGrad.addColorStop(0.8, "rgba(100, 116, 139, 0.55)");
    lineGrad.addColorStop(1, "rgba(51, 65, 85, 0.15)");
    ctx.fillStyle = lineGrad;
    ctx.beginPath();
    ctx.roundRect(16, y, STAGE_W - 32, 3, 1.5);
    ctx.fill();
    ctx.restore();
  }

  rect(x: number, y: number, w: number, h: number, col: number) {
    const { ctx } = this;
    ctx.save();
    const radius = Math.min(4, Math.min(Math.abs(w), Math.abs(h)) * 0.35);

    if (col === C.BENCH) {
      // Leather padded gym bench cushion with specular top edge
      const grad = ctx.createLinearGradient(x, y, x, y + h);
      grad.addColorStop(0, "#475569");
      grad.addColorStop(0.35, "#334155");
      grad.addColorStop(1, "#1E293B");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    } else if (col === C.EQUIP) {
      // Brushed steel machine frame
      const grad = ctx.createLinearGradient(x, y, x + w, y);
      grad.addColorStop(0, "#334155");
      grad.addColorStop(0.5, "#64748B");
      grad.addColorStop(1, "#334155");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, Math.min(3, radius));
      ctx.fill();
    } else if (col === C.ACTIVE) {
      this.fillActiveShape(() => {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, radius);
      }, x + w / 2, y + h / 2, Math.max(w, h) * 0.7);
    } else {
      ctx.fillStyle = this.fillFor(col);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, radius);
      ctx.fill();
    }
    ctx.restore();
  }

  circle(cx: number, cy: number, r: number, col: number) {
    const { ctx } = this;
    ctx.save();
    if (col === C.HALO) {
      const intensity = 0.24 + 0.22 * this.pulse;
      const rad = r * (1.25 + 0.15 * this.pulse);
      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, rad);
      grad.addColorStop(0, `rgba(56, 189, 248, ${intensity})`);
      grad.addColorStop(0.55, `rgba(37, 99, 235, ${intensity * 0.55})`);
      grad.addColorStop(1, "rgba(37, 99, 235, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    } else if (col === C.ACTIVE) {
      this.fillActiveShape(() => {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
      }, cx, cy, r);
    } else if (col === C.BODY) {
      const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
      grad.addColorStop(0, "#F8FAFC");
      grad.addColorStop(0.65, "#CBD5E1");
      grad.addColorStop(1, "#94A3B8");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (col === C.AMBER) {
      const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
      grad.addColorStop(0, "#FDE68A");
      grad.addColorStop(0.55, "#F59E0B");
      grad.addColorStop(1, "#B45309");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = this.fillFor(col);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ring(cx: number, cy: number, r: number, thickness: number, col: number) {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = this.fillFor(col);
    ctx.lineWidth = Math.max(1, thickness * 1.4);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  capsule(x1: number, y1: number, x2: number, y2: number, r: number, col: number) {
    const { ctx } = this;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1.2, r * 2);

    if (col === C.ACTIVE) {
      // Glowing active muscle segment
      const grad = ctx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, "#38BDF8");
      grad.addColorStop(0.5, "#3B82F6");
      grad.addColorStop(1, "#2563EB");
      ctx.shadowColor = "rgba(56, 189, 248, 0.6)";
      ctx.shadowBlur = 7 + 5 * this.pulse;
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Subtle inner specular muscle sheen
      ctx.strokeStyle = `rgba(224, 242, 254, ${0.32 + 0.25 * this.pulse})`;
      ctx.lineWidth = Math.max(1, r * 0.55);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else if (col === C.BODY) {
      const grad = ctx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, "#F1F5F9");
      grad.addColorStop(0.5, "#DCE5F0");
      grad.addColorStop(1, "#B8C7DA");
      ctx.strokeStyle = grad;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else if (col === C.BENCH) {
      ctx.strokeStyle = "#334155";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = Math.max(1, r * 0.5);
      ctx.beginPath();
      ctx.moveTo(x1, y1 - r * 0.45);
      ctx.lineTo(x2, y2 - r * 0.45);
      ctx.stroke();
    } else if (col === C.BAR) {
      ctx.strokeStyle = "#94A3B8";
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = this.fillFor(col);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Draws a smooth anatomically tapered limb/muscle belly from (x1,y1) to (x2,y2). */
  taperedLimb(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rStart: number,
    rMid: number,
    rEnd: number,
    col: number,
  ) {
    const { ctx } = this;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) {
      this.circle(x1, y1, rMid, col);
      return;
    }
    const nx = -dy / len;
    const ny = dx / len;
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;

    const buildPath = () => {
      ctx.beginPath();
      ctx.moveTo(x1 + nx * rStart, y1 + ny * rStart);
      ctx.quadraticCurveTo(mx + nx * rMid, my + ny * rMid, x2 + nx * rEnd, y2 + ny * rEnd);
      ctx.arc(x2, y2, rEnd, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
      ctx.quadraticCurveTo(mx - nx * rMid, my - ny * rMid, x1 - nx * rStart, y1 - ny * rStart);
      ctx.arc(x1, y1, rStart, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
      ctx.closePath();
    };

    ctx.save();
    if (col === C.ACTIVE) {
      this.fillActiveShape(buildPath, mx, my, Math.max(len * 0.55, rMid * 2));
      // Subtle contraction highlight streak
      ctx.strokeStyle = `rgba(224, 242, 254, ${0.35 + 0.3 * this.pulse})`;
      ctx.lineWidth = Math.max(1.2, rMid * 0.28);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(lerp(x1, x2, 0.22), lerp(y1, y2, 0.22));
      ctx.lineTo(lerp(x1, x2, 0.78), lerp(y1, y2, 0.78));
      ctx.stroke();
    } else if (col === C.BODY) {
      const grad = ctx.createLinearGradient(
        mx - nx * rMid,
        my - ny * rMid,
        mx + nx * rMid,
        my + ny * rMid,
      );
      grad.addColorStop(0, "#9EB0C7");
      grad.addColorStop(0.42, "#E2EAF4");
      grad.addColorStop(0.75, "#F8FAFC");
      grad.addColorStop(1, "#BCCADF");
      buildPath();
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = "rgba(15, 23, 42, 0.28)";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    } else if (col === C.REAR) {
      const grad = ctx.createLinearGradient(
        mx - nx * rMid,
        my - ny * rMid,
        mx + nx * rMid,
        my + ny * rMid,
      );
      grad.addColorStop(0, "#415066");
      grad.addColorStop(0.5, "#607089");
      grad.addColorStop(1, "#415066");
      buildPath();
      ctx.fillStyle = grad;
      ctx.fill();
    } else {
      buildPath();
      ctx.fillStyle = this.fillFor(col);
      ctx.fill();
    }
    ctx.restore();
  }

  private fillActiveShape(
    buildPath: () => void,
    cx: number,
    cy: number,
    radius: number,
  ) {
    const { ctx } = this;
    const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, Math.max(8, radius));
    grad.addColorStop(0, "#7DD3FC");
    grad.addColorStop(0.45, "#3B82F6");
    grad.addColorStop(1, "#1D4ED8");

    ctx.shadowColor = "rgba(56, 189, 248, 0.75)";
    ctx.shadowBlur = 8 + 7 * this.pulse;
    buildPath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(186, 230, 253, 0.55)";
    ctx.lineWidth = 0.9;
    ctx.stroke();
  }

  dashedLine(x1: number, y1: number, x2: number, y2: number, col: number) {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = this.fillFor(col);
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  arrow(x1: number, y1: number, x2: number, y2: number, col: number = C.ARROW) {
    const { ctx } = this;
    const baseHex = col === C.ARROW ? "#38BDF8" : this.fillFor(col);
    ctx.save();

    // Soft dashed trajectory guide
    const grad = ctx.createLinearGradient(x1, y1, x2, y2);
    grad.addColorStop(0, "rgba(56, 189, 248, 0.2)");
    grad.addColorStop(1, baseHex);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([4, 3.5]);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Start anchor dot
    ctx.fillStyle = "rgba(56, 189, 248, 0.45)";
    ctx.beginPath();
    ctx.arc(x1, y1, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Animated pulse bead travelling along the movement vector
    const px = lerp(x1, x2, this.pulse);
    const py = lerp(y1, y2, this.pulse);
    ctx.fillStyle = "#BAE6FD";
    ctx.shadowColor = "#38BDF8";
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(px, py, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Crisp chevron arrowhead
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const len = 7.5;
    ctx.strokeStyle = baseHex;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(x2 - Math.cos(ang - 0.55) * len, y2 - Math.sin(ang - 0.55) * len);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x2 - Math.cos(ang + 0.55) * len, y2 - Math.sin(ang + 0.55) * len);
    ctx.stroke();
    ctx.restore();
  }

  plate(cx: number, cy: number, r = 13, accent: number = C.EMERALD) {
    const { ctx } = this;
    ctx.save();
    ctx.shadowColor = "rgba(2, 6, 23, 0.55)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;

    // Outer bumper rubber plate
    const outerGrad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 1, cx, cy, r);
    outerGrad.addColorStop(0, "#475569");
    outerGrad.addColorStop(0.65, "#263143");
    outerGrad.addColorStop(1, "#131B28");
    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Colored weight-class accent ring
    ctx.strokeStyle = this.fillFor(accent);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(3, r - 2.3), 0, Math.PI * 2);
    ctx.stroke();

    // Inner steel dish ring
    ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    ctx.stroke();

    // Metallic center sleeve hub
    const hubGrad = ctx.createRadialGradient(cx - 1, cy - 1, 0.5, cx, cy, 3.6);
    hubGrad.addColorStop(0, "#F8FAFC");
    hubGrad.addColorStop(1, "#64748B");
    ctx.fillStyle = hubGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  dumbbell(cx: number, cy: number, angle = 0) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    // Knurled chrome handle
    ctx.fillStyle = "#CBD5E1";
    ctx.beginPath();
    ctx.roundRect(-8, -2, 16, 4, 1.5);
    ctx.fill();

    // Left & right beveled hex heads with emerald trim
    for (const side of [-1, 1]) {
      const hx = side * 7.5;
      const grad = ctx.createLinearGradient(hx - 3.5, -6, hx + 3.5, 6);
      grad.addColorStop(0, "#475569");
      grad.addColorStop(0.5, "#1E293B");
      grad.addColorStop(1, "#0F172A");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.roundRect(hx - 3.6, -5.8, 7.2, 11.6, 2.4);
      ctx.fill();
      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  barbellSide(cx: number, cy: number, plateR = 14) {
    this.plate(cx, cy, plateR, C.EMERALD);
  }

  barbellFront(x1: number, y1: number, x2: number, y2: number) {
    const { ctx } = this;
    ctx.save();
    // Chrome bar shaft
    const ang = Math.atan2(y2 - y1, x2 - x1);
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const sx = x1 - ux * 18;
    const sy = y1 - uy * 18;
    const ex = x2 + ux * 18;
    const ey = y2 + uy * 18;

    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 3.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.stroke();

    // Plates on both sleeves
    const drawSleevePlates = (px: number, py: number, dir: number) => {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      // Inner big plate
      ctx.fillStyle = "#1E293B";
      ctx.strokeStyle = "#10B981";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(dir > 0 ? 9 : -15, -12, 6, 24, 2);
      ctx.fill();
      ctx.stroke();
      // Outer medium plate
      ctx.fillStyle = "#334155";
      ctx.strokeStyle = "#64748B";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(dir > 0 ? 16 : -21, -9.5, 5, 19, 1.8);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawSleevePlates(x1, y1, -1);
    drawSleevePlates(x2, y2, 1);
    ctx.restore();
  }
}

export function drawSideFigure(
  cv: HdStageCanvas,
  j: SideFigureJoints,
  activePart = "chest",
) {
  const { ctx } = cv;

  // 1. Soft atmospheric radial glow behind active muscle
  const glow = (x: number, y: number, r = 18) => cv.circle(x, y, r, C.HALO);
  if (activePart === "chest" || activePart === "upper_back" || activePart === "lats") {
    glow(lerp(j.hip[0], j.sh[0], 0.68), lerp(j.hip[1], j.sh[1], 0.68), 22);
  } else if (activePart === "quads" || activePart === "hamstrings") {
    glow(lerp(j.hip[0], j.knee[0], 0.5), lerp(j.hip[1], j.knee[1], 0.5), 20);
  } else if (activePart === "glutes") {
    glow(j.hip[0], j.hip[1], 20);
  } else if (activePart === "abs" || activePart === "lower_back") {
    glow(lerp(j.hip[0], j.sh[0], 0.38), lerp(j.hip[1], j.sh[1], 0.38), 19);
  } else if (activePart === "biceps" || activePart === "triceps") {
    glow(lerp(j.sh[0], j.elb[0], 0.55), lerp(j.sh[1], j.elb[1], 0.55), 17);
  } else if (activePart === "delts") {
    glow(j.sh[0], j.sh[1], 18);
  } else if (activePart === "calves") {
    glow(lerp(j.knee[0], j.foot[0], 0.42), lerp(j.knee[1], j.foot[1], 0.42), 16);
  }

  // 2. Rear leg (muted cool slate for natural depth)
  if (j.knee2 && j.foot2) {
    cv.taperedLimb(j.hip[0], j.hip[1], j.knee2[0], j.knee2[1], 7.2, 7.6, 5.2, C.REAR);
    cv.taperedLimb(j.knee2[0], j.knee2[1], j.foot2[0], j.foot2[1], 5.0, 5.5, 3.6, C.REAR);
    cv.capsule(j.foot2[0] - 3, j.foot2[1], j.foot2[0] + 9, j.foot2[1], 3.2, C.REAR);
  }

  // 3. Rear arm (if present)
  if (j.elb2 && j.hand2) {
    cv.taperedLimb(j.sh[0], j.sh[1], j.elb2[0], j.elb2[1], 5.2, 5.4, 4.0, C.REAR);
    cv.taperedLimb(j.elb2[0], j.elb2[1], j.hand2[0], j.hand2[1], 4.0, 4.2, 3.2, C.REAR);
  }

  // 4. Front leg — anatomically tapered quad/hamstring + calf + sneaker
  const thighCol =
    activePart === "quads" || activePart === "hamstrings" ? C.ACTIVE : C.BODY;
  const shinCol = activePart === "calves" ? C.ACTIVE : C.BODY;
  cv.taperedLimb(j.hip[0], j.hip[1], j.knee[0], j.knee[1], 8.2, 8.8, 5.8, thighCol);
  cv.taperedLimb(j.knee[0], j.knee[1], j.foot[0], j.foot[1], 5.5, 6.4, 3.8, shinCol);

  // Athletic sneaker
  ctx.save();
  ctx.fillStyle = "#1E293B";
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(j.foot[0] - 6, j.foot[1] - 4, 18, 7.5, [3, 5, 2, 2]);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(j.foot[0] - 5, j.foot[1] + 1.5, 16, 2);
  ctx.restore();

  // 5. Sculpted V-tapered Torso (narrow waist at hip -> broader athletic chest/upper back at shoulder)
  const torsoCol =
    activePart === "chest" ||
    activePart === "lats" ||
    activePart === "upper_back" ||
    activePart === "abs" ||
    activePart === "lower_back"
      ? C.ACTIVE
      : C.BODY;
  cv.taperedLimb(j.hip[0], j.hip[1], j.sh[0], j.sh[1], 8.5, 10.6, 11.2, torsoCol);

  if (activePart === "glutes") {
    cv.circle(j.hip[0], j.hip[1], 10.5, C.ACTIVE);
  }

  // 6. Neck + Sculpted Head
  const neckX = lerp(j.sh[0], j.head[0], 0.45);
  const neckY = lerp(j.sh[1], j.head[1], 0.45);
  cv.capsule(j.sh[0], j.sh[1], neckX, neckY, 4.2, C.BODY);
  cv.circle(j.head[0], j.head[1], 10.5, C.BODY);
  // Subtle dark athletic cap/hair silhouette on crown for clear head orientation
  ctx.save();
  ctx.fillStyle = "#1E293B";
  ctx.beginPath();
  ctx.arc(j.head[0] - 1, j.head[1] - 2, 9.2, Math.PI * 0.95, Math.PI * 2.02);
  ctx.fill();
  ctx.restore();

  // 7. Front arm — sculpted deltoid cap + upper arm + tapered forearm + gripping hand
  const upperArmCol =
    activePart === "biceps" || activePart === "triceps" || activePart === "delts"
      ? C.ACTIVE
      : C.BODY;
  cv.taperedLimb(j.sh[0], j.sh[1], j.elb[0], j.elb[1], 6.4, 6.6, 4.8, upperArmCol);
  cv.taperedLimb(j.elb[0], j.elb[1], j.hand[0], j.hand[1], 4.8, 4.6, 3.4, C.BODY);

  if (activePart === "delts") {
    cv.circle(j.sh[0], j.sh[1], 8.5, C.ACTIVE);
  }

  // Gripping hand
  cv.circle(j.hand[0], j.hand[1], 3.8, C.BRIGHT);

  // 8. Clean Biomechanical Joint Pins (dark core + bright ring)
  const drawJoint = (pt: Pt, r = 2.8) => {
    ctx.save();
    ctx.fillStyle = "#0F172A";
    ctx.strokeStyle = "rgba(248, 250, 252, 0.85)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(pt[0], pt[1], r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
  drawJoint(j.sh, 3.0);
  drawJoint(j.elb, 2.4);
  drawJoint(j.hip, 3.0);
  drawJoint(j.knee, 2.4);
}
