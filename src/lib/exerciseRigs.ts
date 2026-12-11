/* eslint-disable @typescript-eslint/no-unused-vars */
import {
  C,
  drawSideFigure,
  HdStageCanvas,
  lerp,
  Pt,
  rep,
  solveIK,
  STAGE_H,
  STAGE_W,
} from "./exerciseStageCanvas";

// Exercise Animation Renderers (all 60 exercises)
// ============================================================
function drawBenchPress(cv: HdStageCanvas, t: number, { incline = false, dumbbell = false, closeGrip = false }: { incline?: boolean; dumbbell?: boolean; closeGrip?: boolean; seated?: boolean; arnold?: boolean; assisted?: boolean; chinUp?: boolean } = {}) {
  const p = rep(t);
  cv.floor(208);

  if (!incline) {
    // Flat bench
    cv.rect(86, 152, 132, 10, C.BENCH);
    cv.rect(100, 162, 10, 44, C.EQUIP);
    cv.rect(196, 162, 10, 44, C.EQUIP);
    const sh: Pt = [118, 144];
    const hip: Pt = [178, 145];
    const head: Pt = [96, 142];
    const knee: Pt = [220, 154];
    const foot: Pt = [226, 204];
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
    const sh: Pt = [122, 118];
    const hip: Pt = [176, 149];
    const head: Pt = [104, 104];
    const knee: Pt = [218, 160];
    const foot: Pt = [226, 204];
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

function drawCableFly(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  // Cable tower behind
  cv.rect(52, 32, 12, 174, C.EQUIP);
  cv.circle(64, 56, 6, C.BAR);
  const hip: Pt = [156, 136];
  const sh: Pt = [172, 82];
  const head: Pt = [180, 62];
  const knee: Pt = [176, 172];
  const foot: Pt = [178, 204];
  const knee2: Pt = [138, 174];
  const foot2: Pt = [126, 204];
  const handX = lerp(152, 224, p);
  const handY = lerp(78, 128, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 31, 30, 1);
  // Cable line
  cv.capsule(64, 56, handX, handY, 1.3, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY] }, "chest");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(182, 88, 224, 118);
}

function drawPecDeck(cv: HdStageCanvas, t: number, reverse = false) {
  const p = rep(t);
  cv.floor(208);
  // Machine post & seat
  cv.rect(114, 56, 14, 150, C.EQUIP);
  cv.rect(128, 148, 52, 10, C.BENCH);
  const sh: Pt = [142, 92];
  const hip: Pt = [146, 144];
  const head: Pt = [142, 68];
  const knee: Pt = [188, 150];
  const foot: Pt = [190, 204];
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

function drawDip(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  // Dip station bars
  cv.rect(112, 116, 10, 90, C.EQUIP);
  cv.rect(196, 116, 10, 90, C.EQUIP);
  cv.capsule(112, 116, 206, 116, 4, C.BAR);
  const drop = lerp(0, 32, p);
  const hand: Pt = [158, 116];
  const sh: Pt = [166, 76 + drop];
  const hip: Pt = [150, 126 + drop];
  const head: Pt = [174, 54 + drop];
  const knee: Pt = [148, 166 + drop * 0.7];
  const foot: Pt = [132, 184 + drop * 0.5];
  const elb = solveIK(sh[0], sh[1], hand[0], hand[1], 28, 28, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "chest");
  cv.arrow(224, 76, 224, 118);
}

function drawPushUp(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(200);
  const foot: Pt = [72, 196];
  const hand: Pt = [226, 196];
  const drop = lerp(0, 34, p);
  const sh: Pt = [218, 136 + drop];
  const hip: Pt = [146, 166 + drop * 0.52];
  const knee: Pt = [110, 182 + drop * 0.25];
  const head: Pt = [242, 128 + drop];
  const elb = solveIK(sh[0], sh[1], hand[0], hand[1], 32, 32, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "chest");
  cv.arrow(260, 134, 260, 174);
}

function drawMachineChestPress(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(104, 62, 16, 144, C.EQUIP);
  cv.rect(120, 148, 52, 10, C.BENCH);
  const sh: Pt = [134, 96];
  const hip: Pt = [138, 144];
  const head: Pt = [134, 72];
  const knee: Pt = [184, 150];
  const foot: Pt = [186, 204];
  const handX = lerp(148, 196, p);
  const handY = 98;
  const elb = solveIK(sh[0], sh[1], handX, handY, 31, 30, 1);
  cv.capsule(116, 70, handX, handY, 3, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "chest");
  cv.circle(handX, handY, 5, C.EMERALD);
  cv.arrow(152, 78, 198, 78);
}

function drawOverheadPress(cv: HdStageCanvas, t: number, { seated = false, dumbbell = false, arnold = false }: { incline?: boolean; dumbbell?: boolean; closeGrip?: boolean; seated?: boolean; arnold?: boolean; assisted?: boolean; chinUp?: boolean } = {}) {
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

function drawLateralRaise(cv: HdStageCanvas, t: number, cable = false) {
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

function drawFacePull(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 36, 12, 170, C.EQUIP);
  cv.circle(74, 72, 6, C.BAR);
  const hip: Pt = [194, 138];
  const sh: Pt = [198, 84];
  const head: Pt = [196, 62];
  const knee: Pt = [184, 174];
  const foot: Pt = [180, 204];
  const knee2: Pt = [208, 174];
  const foot2: Pt = [216, 204];
  const handX = lerp(136, 178, p);
  const handY = lerp(74, 66, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 28, 1);
  cv.capsule(74, 72, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY] }, "delts");
  cv.circle(handX, handY, 5, C.AMBER);
  cv.arrow(136, 52, 180, 52);
}

function drawTricepPushdown(cv: HdStageCanvas, t: number, overhead = false) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 34, 12, 172, C.EQUIP);
  cv.circle(74, overhead ? 120 : 48, 6, C.BAR);
  if (!overhead) {
    const hip: Pt = [174, 136];
    const sh: Pt = [168, 84];
    const head: Pt = [164, 62];
    const knee: Pt = [176, 174];
    const foot: Pt = [176, 204];
    const elb: Pt = [158, 114];
    const handX = lerp(130, 152, p);
    const handY = lerp(108, 144, p);
    cv.capsule(74, 48, handX, handY, 1.4, C.BAR);
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "triceps");
    cv.circle(handX, handY, 4.5, C.AMBER);
    cv.arrow(116, 108, 126, 144);
  } else {
    const hip: Pt = [168, 136];
    const sh: Pt = [184, 86];
    const head: Pt = [194, 66];
    const knee: Pt = [188, 174];
    const foot: Pt = [192, 204];
    const knee2: Pt = [152, 174];
    const foot2: Pt = [142, 204];
    const elb: Pt = [188, 62];
    const handX = lerp(164, 218, p);
    const handY = lerp(70, 56, p);
    cv.capsule(74, 120, handX, handY, 1.4, C.BAR);
    drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY] }, "triceps");
    cv.circle(handX, handY, 4.5, C.AMBER);
    cv.arrow(176, 42, 222, 42);
  }
}

function drawSkullcrusher(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(86, 152, 132, 10, C.BENCH);
  cv.rect(100, 162, 10, 44, C.EQUIP);
  cv.rect(196, 162, 10, 44, C.EQUIP);
  const sh: Pt = [120, 144];
  const hip: Pt = [178, 145];
  const head: Pt = [96, 142];
  const knee: Pt = [220, 154];
  const foot: Pt = [226, 204];
  const elb: Pt = [114, 112];
  const handX = lerp(92, 116, p);
  const handY = lerp(124, 80, p);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "triceps");
  cv.barbellSide(handX, handY, 10);
  cv.arrow(78, 118, 96, 82);
}

function drawPullUp(cv: HdStageCanvas, t: number, { assisted = false, chinUp = false }: { incline?: boolean; dumbbell?: boolean; closeGrip?: boolean; seated?: boolean; arnold?: boolean; assisted?: boolean; chinUp?: boolean } = {}) {
  const p = rep(t);
  cv.floor(208);
  // Overhead pull-up bar
  cv.rect(112, 34, 96, 6, C.BAR);
  cv.rect(106, 34, 8, 172, C.EQUIP);
  cv.rect(206, 34, 8, 172, C.EQUIP);
  const lift = lerp(0, 38, p);
  const hand: Pt = [160, 38];
  const sh: Pt = [160, 92 - lift];
  const head: Pt = [160, 72 - lift];
  const hip: Pt = [160, 142 - lift];
  const knee: Pt = [164, 174 - lift];
  const foot = assisted ? [154, 180 - lift] : [156, 198 - lift * 0.7];
  if (assisted) {
    cv.rect(136, 178 - lift, 48, 8, C.BENCH);
  }
  const elb = solveIK(sh[0], sh[1], hand[0], hand[1], 29, 29, 1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, chinUp ? "biceps" : "lats");
  cv.arrow(230, 108, 230, 66);
}

function drawLatPulldown(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(152, 24, 10, 26, C.EQUIP);
  cv.circle(157, 46, 5, C.BAR);
  cv.rect(126, 152, 56, 10, C.BENCH);
  cv.rect(148, 162, 10, 44, C.EQUIP);
  const sh: Pt = [152, 102];
  const hip: Pt = [152, 148];
  const head: Pt = [154, 78];
  const knee: Pt = [194, 154];
  const foot: Pt = [196, 204];
  const handX = lerp(158, 166, p);
  const handY = lerp(52, 100, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 28, -1);
  cv.capsule(157, 46, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "lats");
  cv.capsule(handX - 10, handY, handX + 10, handY, 3, C.EMERALD);
  cv.arrow(196, 56, 196, 102);
}

function drawBentOverRow(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  const foot: Pt = [148, 204];
  const knee: Pt = [156, 168];
  const hip: Pt = [132, 132];
  const sh: Pt = [184, 106];
  const head: Pt = [204, 98];
  const handX = lerp(188, 166, p);
  const handY = lerp(164, 128, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 30, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "upper_back");
  cv.barbellSide(handX, handY, 13);
  cv.arrow(212, 162, 200, 126);
}

function drawSeatedCableRow(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(52, 56, 12, 150, C.EQUIP);
  cv.circle(64, 138, 6, C.BAR);
  cv.rect(144, 152, 66, 10, C.BENCH);
  cv.rect(172, 162, 10, 44, C.EQUIP);
  const hip: Pt = [180, 146];
  const sh: Pt = [lerp(168, 186, p), 96];
  const head: Pt = [sh[0] - 2, 74];
  const knee: Pt = [132, 158];
  const foot: Pt = [96, 174];
  const handX = lerp(114, 162, p);
  const handY = 132;
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 29, -1);
  cv.capsule(64, 138, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "upper_back");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(114, 114, 162, 114);
}

function drawChestSupportedRow(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.capsule(136, 154, 186, 104, 7, C.BENCH);
  cv.rect(152, 148, 10, 58, C.EQUIP);
  const hip: Pt = [136, 150];
  const sh: Pt = [174, 104];
  const head: Pt = [190, 88];
  const knee: Pt = [118, 178];
  const foot: Pt = [108, 204];
  const handX = lerp(218, 168, p);
  const handY = lerp(128, 124, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 29, 29, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "upper_back");
  cv.circle(handX, handY, 5, C.EMERALD);
  cv.arrow(218, 106, 172, 106);
}

function drawSingleArmRow(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(104, 148, 110, 10, C.BENCH);
  cv.rect(114, 158, 10, 48, C.EQUIP);
  cv.rect(194, 158, 10, 48, C.EQUIP);
  const hip: Pt = [128, 116];
  const sh: Pt = [184, 108];
  const head: Pt = [206, 104];
  const knee: Pt = [124, 146];
  const foot: Pt = [104, 148];
  const knee2: Pt = [138, 166];
  const foot2: Pt = [138, 204];
  const elb2: Pt = [194, 128];
  const hand2: Pt = [196, 148];
  const handX = lerp(182, 154, p);
  const handY = lerp(168, 124, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 30, -1);
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY], elb2, hand2 }, "lats");
  cv.dumbbell(handX, handY, 0);
  cv.arrow(222, 166, 222, 124);
}

function drawStraightArmPulldown(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 34, 12, 172, C.EQUIP);
  cv.circle(74, 48, 6, C.BAR);
  const foot: Pt = [186, 204];
  const knee: Pt = [182, 168];
  const hip: Pt = [196, 134];
  const sh: Pt = [166, 92];
  const head: Pt = [154, 74];
  const ang = lerp(-2.7, -1.9, p);
  const handX = sh[0] + Math.cos(ang + Math.PI * 0.5) * 54;
  const handY = sh[1] + Math.sin(ang + Math.PI * 0.5) * 54;
  const elb: Pt = [lerp(sh[0], handX, 0.52), lerp(sh[1], handY, 0.52) + 3];
  cv.capsule(74, 48, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "lats");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(112, 92, 134, 142);
}

function drawShrug(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  const lift = lerp(0, 14, p);
  const foot: Pt = [158, 204];
  const knee: Pt = [158, 170];
  const hip: Pt = [158, 134];
  const sh: Pt = [158, 86 - lift];
  const head: Pt = [158, 62];
  const hand: Pt = [162, 142 - lift];
  const elb: Pt = [160, 114 - lift];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "delts");
  cv.barbellSide(hand[0], hand[1], 13);
  cv.arrow(194, 92, 194, 68);
}

function drawBackExtension(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.capsule(104, 202, 164, 142, 5, C.EQUIP);
  cv.rect(146, 138, 26, 10, C.BENCH);
  const foot: Pt = [104, 196];
  const knee: Pt = [128, 168];
  const hip: Pt = [154, 136];
  const ang = lerp(0.9, -0.5, p);
  const sh: Pt = [hip[0] + Math.cos(ang) * 52, hip[1] + Math.sin(ang) * 52];
  const head: Pt = [sh[0] + Math.cos(ang) * 20, sh[1] + Math.sin(ang) * 20];
  const elb: Pt = [sh[0] - 8, sh[1] + 16];
  const hand: Pt = [sh[0] + 6, sh[1] + 10];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "lower_back");
  cv.arrow(204, 166, 212, 116);
}

function drawCurl(cv: HdStageCanvas, t: number, mode = "barbell") {
  const p = rep(t);
  cv.floor(208);
  if (mode === "preacher") {
    cv.rect(112, 152, 46, 10, C.BENCH);
    cv.rect(128, 162, 10, 44, C.EQUIP);
    cv.capsule(168, 142, 194, 104, 7, C.BENCH);
    cv.rect(176, 134, 10, 72, C.EQUIP);
    const hip: Pt = [136, 146];
    const sh: Pt = [156, 98];
    const head: Pt = [158, 76];
    const knee: Pt = [156, 174];
    const foot: Pt = [148, 204];
    const elb: Pt = [180, 122];
    const ang = lerp(0.55, -1.2, p);
    const hand: Pt = [elb[0] + Math.cos(ang) * 30, elb[1] + Math.sin(ang) * 30];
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
    const sh: Pt = [126, 108];
    const hip: Pt = [168, 148];
    const head: Pt = [110, 92];
    const knee: Pt = [212, 158];
    const foot: Pt = [218, 204];
    const elb: Pt = [122, 140];
    const ang = lerp(1.5, -0.45, p);
    const hand: Pt = [elb[0] + Math.cos(ang) * 30, elb[1] + Math.sin(ang) * 30];
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "biceps");
    cv.dumbbell(hand[0], hand[1], ang);
    cv.arrow(158, 164, 166, 124);
    return;
  }
  if (mode === "cable") {
    cv.rect(244, 52, 12, 154, C.EQUIP);
    cv.circle(244, 194, 5, C.BAR);
  }
  const foot: Pt = [144, 204];
  const knee: Pt = [144, 170];
  const hip: Pt = [144, 134];
  const sh: Pt = [144, 84];
  const head: Pt = [144, 60];
  const elb: Pt = [148, 114];
  const ang = lerp(1.35, -0.85, p);
  const hand: Pt = [elb[0] + Math.cos(ang) * 30, elb[1] + Math.sin(ang) * 30];
  if (mode === "cable") cv.capsule(244, 194, hand[0], hand[1], 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "biceps");
  if (mode === "barbell") cv.barbellSide(hand[0], hand[1], 10);
  else if (mode === "hammer") cv.dumbbell(hand[0], hand[1], Math.PI * 0.5);
  else if (mode === "cable") cv.circle(hand[0], hand[1], 4.5, C.AMBER);
  cv.arrow(188, 144, 188, 92);
}

function drawSquat(cv: HdStageCanvas, t: number, mode = "back") {
  const p = rep(t);
  cv.floor(208);
  const foot: Pt = [164, 204];
  const kneeX = lerp(166, 192, p);
  const kneeY = lerp(168, 162, p);
  const hipX = lerp(158, 126, p);
  const hipY = lerp(132, 162, p);
  const lean = mode === "front" ? lerp(0, 12, p) : lerp(0, 26, p);
  const sh: Pt = [hipX + lean, hipY - 50];
  const head: Pt = [sh[0] + 4, sh[1] - 22];
  const hand = mode === "front" ? [sh[0] + 12, sh[1] + 2] : [sh[0] - 8, sh[1] - 4];
  const elb = mode === "front" ? [sh[0] + 28, sh[1] + 4] : [sh[0] - 14, sh[1] + 20];
  drawSideFigure(cv, { head, sh, hip: [hipX, hipY], knee: [kneeX, kneeY], foot, elb, hand }, "quads");
  cv.barbellSide(mode === "front" ? sh[0] + 12 : sh[0] - 6, sh[1] - 4, 15);
  cv.arrow(228, 86, 228, 142);
}

function drawHackSquat(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  // 45 deg rails
  cv.capsule(110, 62, 212, 204, 4, C.EQUIP);
  const slide = lerp(0, 42, p);
  const sh: Pt = [132 + slide * 0.65, 96 + slide * 0.76];
  const hip: Pt = [160 + slide * 0.65, 136 + slide * 0.76];
  const head: Pt = [sh[0] - 10, sh[1] - 18];
  const foot: Pt = [224, 198];
  const knee = solveIK(hip[0], hip[1], foot[0], foot[1], 42, 42, -1);
  // Sled pad
  cv.capsule(sh[0] - 8, sh[1] + 4, hip[0] - 8, hip[1] + 4, 6, C.BENCH);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [sh[0] + 10, sh[1] + 24], hand: [sh[0] + 12, sh[1] + 6] }, "quads");
  cv.arrow(102, 118, 128, 154);
}

function drawLegPress(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.capsule(82, 126, 134, 178, 7, C.BENCH);
  cv.capsule(136, 184, 242, 82, 3, C.EQUIP);
  const sh: Pt = [96, 126];
  const hip: Pt = [134, 166];
  const head: Pt = [82, 110];
  const foot: Pt = [lerp(222, 184, p), lerp(104, 142, p)];
  const knee = solveIK(hip[0], hip[1], foot[0], foot[1], 48, 46, -1);
  // Sled platform
  cv.capsule(foot[0] + 6, foot[1] - 18, foot[0] + 18, foot[1] + 14, 5, C.EQUIP);
  cv.plate(foot[0] + 22, foot[1] - 4, 13, C.EMERALD);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [118, 152], hand: [134, 168] }, "quads");
  cv.arrow(176, 114, 214, 78);
}

function drawSplitSquat(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  // Rear bench
  cv.rect(68, 164, 54, 10, C.BENCH);
  cv.rect(86, 174, 10, 32, C.EQUIP);
  const drop = lerp(0, 32, p);
  const foot: Pt = [194, 204];
  const foot2: Pt = [104, 162];
  const hip: Pt = [154, 132 + drop];
  const knee = solveIK(hip[0], hip[1], foot[0], foot[1], 44, 44, -1);
  const knee2 = solveIK(hip[0], hip[1], foot2[0], foot2[1], 42, 42, 1);
  const sh: Pt = [160, 82 + drop];
  const head: Pt = [162, 60 + drop];
  const elb: Pt = [160, 112 + drop];
  const hand: Pt = [160, 142 + drop];
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand }, "quads");
  cv.dumbbell(hand[0], hand[1], 0);
  cv.arrow(226, 86, 226, 128);
}

function drawLegExtension(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(108, 100, 12, 56, C.BENCH);
  cv.rect(108, 152, 62, 10, C.BENCH);
  cv.rect(134, 162, 10, 44, C.EQUIP);
  const sh: Pt = [126, 104];
  const hip: Pt = [128, 146];
  const head: Pt = [126, 80];
  const knee: Pt = [172, 150];
  const ang = lerp(1.52, 0.08, p);
  const foot: Pt = [knee[0] + Math.cos(ang) * 46, knee[1] + Math.sin(ang) * 46];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [128, 132], hand: [148, 152] }, "quads");
  cv.circle(foot[0], foot[1] - 4, 6, C.EMERALD);
  cv.arrow(204, 186, 224, 148);
}

function drawDeadlift(cv: HdStageCanvas, t: number, mode = "conv") {
  const p = rep(t);
  cv.floor(208);
  const foot: Pt = [160, 204];
  const isRdl = mode === "rdl_bb" || mode === "rdl_db";
  const kneeX = isRdl ? lerp(164, 168, p) : lerp(178, 160, p);
  const kneeY = isRdl ? 168 : lerp(166, 168, p);
  const hipX = isRdl ? lerp(156, 118, p) : lerp(124, 158, p);
  const hipY = isRdl ? lerp(132, 138, p) : lerp(152, 132, p);
  const shX = isRdl ? lerp(158, 174, p) : lerp(mode === "trap" ? 158 : 174, 158, p);
  const shY = isRdl ? lerp(82, 118, p) : lerp(mode === "trap" ? 108 : 114, 82, p);
  const head: Pt = [shX + (isRdl ? lerp(0, 18, p) : lerp(16, 0, p)), shY - (isRdl ? lerp(22, 10, p) : lerp(12, 22, p))];
  const hand: Pt = [shX + 4, shY + 58];
  const elb: Pt = [shX + 2, shY + 29];
  drawSideFigure(cv, { head, sh: [shX, shY], hip: [hipX, hipY], knee: [kneeX, kneeY], foot, elb, hand }, "hamstrings");
  if (mode === "rdl_db") cv.dumbbell(hand[0], hand[1], 0);
  else cv.barbellSide(hand[0], Math.min(191, hand[1]), 15);
  cv.arrow(224, 178, 224, 126);
}

function drawLegCurl(cv: HdStageCanvas, t: number, seated = false) {
  const p = rep(t);
  cv.floor(208);
  if (!seated) {
    cv.rect(86, 152, 136, 10, C.BENCH);
    cv.rect(104, 162, 10, 44, C.EQUIP);
    cv.rect(196, 162, 10, 44, C.EQUIP);
    const sh: Pt = [194, 144];
    const hip: Pt = [142, 144];
    const head: Pt = [218, 140];
    const knee: Pt = [100, 146];
    const ang = lerp(Math.PI - 0.08, Math.PI * 0.42, p);
    const foot: Pt = [knee[0] + Math.cos(ang) * 44, knee[1] - Math.sin(ang) * 44];
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [204, 158], hand: [216, 162] }, "hamstrings");
    cv.circle(foot[0], foot[1], 6, C.EMERALD);
    cv.arrow(62, 136, 86, 98);
  } else {
    cv.rect(108, 100, 12, 56, C.BENCH);
    cv.rect(108, 152, 62, 10, C.BENCH);
    cv.rect(134, 162, 10, 44, C.EQUIP);
    const sh: Pt = [126, 104];
    const hip: Pt = [128, 146];
    const head: Pt = [126, 80];
    const knee: Pt = [172, 150];
    const ang = lerp(0.15, 1.85, p);
    const foot: Pt = [knee[0] + Math.cos(ang) * 46, knee[1] + Math.sin(ang) * 46];
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [128, 132], hand: [148, 152] }, "hamstrings");
    cv.circle(foot[0], foot[1] + 5, 6, C.EMERALD);
    cv.arrow(218, 162, 178, 198);
  }
}

function drawHipThrust(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(72, 142, 46, 64, C.BENCH);
  const sh: Pt = [118, 140];
  const head: Pt = [104, 122];
  const hipY = lerp(186, 142, p);
  const hip: Pt = [166, hipY];
  const knee: Pt = [208, 144];
  const foot: Pt = [212, 204];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [142, 152], hand: [164, hipY - 4] }, "glutes");
  cv.barbellSide(hip[0], hip[1] - 6, 14);
  cv.arrow(166, 126, 166, 96);
}

function drawHipAdduction(cv: HdStageCanvas, t: number) {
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

function drawCalfRaise(cv: HdStageCanvas, t: number, seated = false) {
  const p = rep(t);
  cv.floor(208);
  const lift = lerp(0, 16, p);
  if (!seated) {
    cv.rect(144, 196, 36, 10, C.EQUIP);
    const knee: Pt = [162, 156 - lift];
    const hip: Pt = [160, 118 - lift];
    const sh: Pt = [160, 72 - lift];
    const head: Pt = [160, 50 - lift];
    cv.rect(144, 56 - lift, 32, 10, C.BENCH);
    drawSideFigure(cv, { head, sh, hip, knee, foot: [164, 196 - lift * 0.5], elb: [160, 96 - lift], hand: [166, 74 - lift] }, "calves");
    cv.arrow(204, 188, 204, 156);
  } else {
    cv.rect(108, 152, 52, 10, C.BENCH);
    cv.rect(128, 162, 10, 44, C.EQUIP);
    cv.rect(176, 196, 30, 10, C.EQUIP);
    const sh: Pt = [126, 104];
    const hip: Pt = [128, 146];
    const head: Pt = [126, 80];
    const knee: Pt = [174, 150 - lift];
    const foot: Pt = [188, 196 - lift * 0.4];
    cv.rect(164, 134 - lift, 22, 10, C.BENCH);
    drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [142, 128], hand: [168, 138 - lift] }, "calves");
    cv.arrow(216, 166, 216, 136);
  }
}

function drawHangingLegRaise(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(112, 34, 96, 6, C.BAR);
  cv.rect(106, 34, 8, 172, C.EQUIP);
  cv.rect(206, 34, 8, 172, C.EQUIP);
  const hand: Pt = [156, 38];
  const sh: Pt = [156, 86];
  const head: Pt = [156, 68];
  const hip: Pt = [156, 134];
  const ang = lerp(1.52, -0.1, p);
  const knee: Pt = [hip[0] + Math.cos(ang) * 38, hip[1] + Math.sin(ang) * 38];
  const foot: Pt = [knee[0] + Math.cos(ang + 0.15) * 36, knee[1] + Math.sin(ang + 0.15) * 36];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb: [156, 62], hand }, "abs");
  cv.arrow(196, 186, 216, 134);
}

function drawCableCrunch(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 34, 12, 172, C.EQUIP);
  cv.circle(74, 48, 6, C.BAR);
  const knee: Pt = [164, 200];
  const foot: Pt = [204, 202];
  const hip: Pt = [174, 152];
  const ang = lerp(-1.5, -2.55, p);
  const sh: Pt = [hip[0] + Math.cos(ang) * 48, hip[1] + Math.sin(ang) * 48];
  const head: Pt = [sh[0] + Math.cos(ang) * 18, sh[1] + Math.sin(ang) * 18];
  const hand: Pt = [sh[0] - 8, sh[1] - 6];
  const elb: Pt = [sh[0] - 18, sh[1] + 12];
  cv.capsule(74, 48, hand[0], hand[1], 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "abs");
  cv.circle(hand[0], hand[1], 4.5, C.AMBER);
  cv.arrow(112, 118, 108, 160);
}

function drawAbWheel(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(204);
  const knee: Pt = [108, 198];
  const foot: Pt = [74, 198];
  const ext = lerp(0, 74, p);
  const hip: Pt = [lerp(116, 156, p), lerp(152, 174, p)];
  const sh: Pt = [lerp(152, 206, p), lerp(128, 168, p)];
  const head: Pt = [sh[0] + 18, sh[1] - 8];
  const hand: Pt = [168 + ext, 192];
  const elb: Pt = [lerp(sh[0], hand[0], 0.5), lerp(sh[1], hand[1], 0.5)];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "abs");
  cv.circle(hand[0], 196, 10, C.EMERALD);
  cv.circle(hand[0], 196, 4, C.BRIGHT);
  cv.arrow(170, 144, 240, 144);
}

function drawPlank(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(200);
  const foot: Pt = [72, 196];
  const elb: Pt = [216, 194];
  const hand: Pt = [242, 194];
  const sh: Pt = [212, 154];
  const hip: Pt = [144, 172];
  const knee: Pt = [108, 184];
  const head: Pt = [236, 146];
  // Straight posture alignment guide
  cv.dashedLine(72, 186, 236, 138, C.EMERALD_LT);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "abs");
  // Subtle isometric bracing pulse around core
  cv.ring(172, 164, 10 + p * 8, 1.3, C.ARROW);
}

function drawWoodchopper(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  cv.rect(62, 34, 12, 172, C.EQUIP);
  cv.circle(74, 58, 6, C.BAR);
  const hip: Pt = [174, 136];
  const sh: Pt = [174, 86];
  const head: Pt = [174, 62];
  const knee: Pt = [164, 172];
  const foot: Pt = [160, 204];
  const knee2: Pt = [188, 172];
  const foot2: Pt = [196, 204];
  const handX = lerp(128, 220, p);
  const handY = lerp(68, 144, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 30, 28, 1);
  cv.capsule(74, 58, handX, handY, 1.4, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand: [handX, handY] }, "abs");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(134, 58, 220, 126);
}

function drawKettlebellSwing(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  const foot: Pt = [152, 204];
  const knee: Pt = [lerp(164, 152, p), 168];
  const hip: Pt = [lerp(128, 156, p), lerp(144, 132, p)];
  const sh: Pt = [lerp(166, 154, p), lerp(108, 84, p)];
  const head: Pt = [sh[0] + lerp(16, 2, p), sh[1] - lerp(12, 22, p)];
  const ang = lerp(1.9, -0.05, p);
  const hand: Pt = [sh[0] + Math.cos(ang) * 52, sh[1] + Math.sin(ang) * 52];
  const elb: Pt = [lerp(sh[0], hand[0], 0.5), lerp(sh[1], hand[1], 0.5)];
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand }, "glutes");
  // Kettlebell
  cv.circle(hand[0] + Math.cos(ang) * 9, hand[1] + Math.sin(ang) * 9, 9, C.AMBER);
  cv.ring(hand[0], hand[1], 5, 1.5, C.BRIGHT);
  cv.arrow(188, 154, 214, 96);
}

function drawTreadmill(cv: HdStageCanvas, t: number) {
  cv.floor(208);
  // Treadmill deck & console
  cv.capsule(78, 198, 232, 186, 6, C.EQUIP);
  cv.capsule(222, 186, 238, 100, 4, C.EQUIP);
  cv.rect(218, 92, 26, 12, C.BENCH);
  const phase = 2 * Math.PI * t;
  const bounce = Math.abs(Math.sin(phase)) * 6;
  const hip: Pt = [152, 128 - bounce];
  const sh: Pt = [162, 78 - bounce];
  const head: Pt = [168, 56 - bounce];
  const lAng = Math.sin(phase) * 0.7;
  const rAng = -Math.sin(phase) * 0.7;
  const knee: Pt = [hip[0] + Math.sin(lAng) * 34, hip[1] + Math.cos(lAng) * 34];
  const foot: Pt = [knee[0] + Math.sin(lAng - 0.5) * 34, Math.min(190, knee[1] + Math.cos(lAng - 0.5) * 34)];
  const knee2: Pt = [hip[0] + Math.sin(rAng) * 34, hip[1] + Math.cos(rAng) * 34];
  const foot2: Pt = [knee2[0] + Math.sin(rAng - 0.5) * 34, Math.min(190, knee2[1] + Math.cos(rAng - 0.5) * 34)];
  const elb: Pt = [sh[0] - Math.sin(lAng) * 24, sh[1] + 22];
  const hand: Pt = [elb[0] + 20, elb[1] - 4];
  drawSideFigure(cv, { head, sh, hip, knee, foot, knee2, foot2, elb, hand }, "quads");
}

function drawRowingMachine(cv: HdStageCanvas, t: number) {
  const p = rep(t);
  cv.floor(208);
  // Erg rail & flywheel
  cv.rect(74, 174, 168, 6, C.EQUIP);
  cv.circle(236, 152, 22, C.EQUIP);
  cv.ring(236, 152, 18, 2, C.EMERALD);
  const foot: Pt = [208, 168];
  const hipX = lerp(164, 108, p);
  const hip: Pt = [hipX, 156];
  const knee = solveIK(hip[0], hip[1], foot[0], foot[1], 38, 38, -1);
  const lean = lerp(0.35, -0.35, p);
  const sh: Pt = [hip[0] + Math.sin(lean) * 48, hip[1] - Math.cos(lean) * 48];
  const head: Pt = [sh[0] + Math.sin(lean) * 18, sh[1] - Math.cos(lean) * 18];
  const handX = lerp(206, 126, p);
  const handY = lerp(136, 126, p);
  const elb = solveIK(sh[0], sh[1], handX, handY, 28, 28, 1);
  cv.capsule(224, 146, handX, handY, 1.5, C.BAR);
  drawSideFigure(cv, { head, sh, hip, knee, foot, elb, hand: [handX, handY] }, "lats");
  cv.circle(handX, handY, 4.5, C.AMBER);
  cv.arrow(194, 96, 134, 96);
}

// Map all 60 seeded exercise IDs to their exact biomechanical renderer
const RENDERERS: Record<string, (cv: HdStageCanvas, t: number) => void> = {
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



export function hasExerciseRig(exerciseId: string): boolean {
  return Boolean(RENDERERS[exerciseId]);
}

export function renderExerciseFrame(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  exerciseId: string,
  t: number,
): boolean {
  const renderer = RENDERERS[exerciseId];
  if (!renderer) return false;
  ctx.save();
  ctx.scale(cssWidth / STAGE_W, cssHeight / STAGE_H);
  const stage = new HdStageCanvas(ctx, t);
  stage.clear();
  renderer(stage, t);
  ctx.restore();
  return true;
}

const thumbCache = new Map<string, string>();

/** Renders and caches a crisp 2x Retina peak-action preview PNG for an exercise ID. */
export function getExerciseThumbDataUrl(exerciseId: string): string | null {
  if (!RENDERERS[exerciseId]) return null;
  const cached = thumbCache.get(exerciseId);
  if (cached) return cached;
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 120;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  renderExerciseFrame(ctx, 160, 120, exerciseId, 0.36);
  const url = canvas.toDataURL("image/png");
  thumbCache.set(exerciseId, url);
  return url;
}
