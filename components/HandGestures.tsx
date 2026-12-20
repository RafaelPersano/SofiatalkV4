import React from 'react';
import { BodyPose, BodyType, ClothingPattern, ClothingStyle, LightDirection } from '../types';
import {
  buildSleevePortion,
  buildTaperedLimbPath,
  computeArmIK,
  getBodyMetrics,
  getSleeveCoverage,
  inverseTransformTorsoPoint,
  RestPoseBlend,
  transformTorsoPoint,
} from './TorsoClothing';

export interface FingerState {
  /** 0 = straight extended, 1 = tightly curled into palm */
  curl: number;
  /** Splay angle in degrees relative to natural finger axis (negative = toward thumb, positive = toward pinky) */
  spread: number;
  /** Lateral tip curve in px (negative = curves inward toward thumb for pinch / OK ring) */
  tipBendX: number;
}

export interface ThumbState {
  /** Base abduction angle in degrees: -55 = wide open, -12 = upright thumbs-up, +22 = tucked inward */
  angle: number;
  /** 0 = straight thumb, 1 = curved inward */
  curl: number;
  /** 0 = side of palm, 0.55 = opposed to index tip (pinch/OK), 0.95 = swept across curled fingers */
  oppose: number;
}

export interface HandArticulation {
  index: FingerState;
  middle: FingerState;
  ring: FingerState;
  pinky: FingerState;
  thumb: ThumbState;
  /** 0 = palm facing viewer, 1 = back/side of hand view (e.g. heart_chest / chin_think) */
  backView: number;
}

export type GestureChoreographyKind =
  | 'hair_flip'
  | 'hair_scratch'
  | 'chin_think'
  | 'hair_touch'
  | 'cheek_rest'
  | 'temple_think'
  | 'mouth_shy'
  | 'open_explain'
  | 'pinch_tap'
  | 'point_idea'
  | 'count_sequence'
  | 'air_quotes'
  | 'ok_sign'
  | 'thumbs_up'
  | 'wave_hello'
  | 'finger_ripple'
  | 'two_hands_frame'
  | 'two_hands_balance'
  | 'calm_palm'
  | 'heart_chest'
  | 'male_chop_emphasis'
  | 'male_confident_fist'
  | 'male_collar_adjust'
  | 'female_graceful_present'
  | 'female_ear_tuck'
  | 'female_collarbone_poise'
  | 'broadcast_sweep'
  | 'debate_counter'
  | 'shrug_playful'
  | 'mic_emphasis'
  | 'point_to_colleague'
  | 'hands_on_head_shock'
  | 'applause_ironic'
  | 'stop_wait_palm';

export const GESTURE_SHOWCASE_ORDER: { kind: GestureChoreographyKind; label: string }[] = [
  { kind: 'broadcast_sweep', label: 'Apresentação ampla (Duas mãos TV)' },
  { kind: 'debate_counter', label: 'Contraponto alternado (Debate)' },
  { kind: 'point_to_colleague', label: 'Apontando para o colega (Debate)' },
  { kind: 'stop_wait_palm', label: 'Palma "Calma lá / Espera aí"' },
  { kind: 'applause_ironic', label: 'Palmas irônicas (Deboche TV)' },
  { kind: 'hands_on_head_shock', label: 'Mão na testa (Espanto / Choque)' },
  { kind: 'shrug_playful', label: 'Dar de ombros irônico (Duas mãos)' },
  { kind: 'mic_emphasis', label: 'Ênfase rítmica de estúdio' },
  { kind: 'male_chop_emphasis', label: 'Ênfase firme (Masculino)' },
  { kind: 'male_confident_fist', label: 'Punho confiante (Masculino)' },
  { kind: 'male_collar_adjust', label: 'Ajeitando gola / postura (Masculino)' },
  { kind: 'female_graceful_present', label: 'Apresentação delicada (Feminino)' },
  { kind: 'female_ear_tuck', label: 'Mecha atrás da orelha (Feminino)' },
  { kind: 'female_collarbone_poise', label: 'Mão na clavícula (Feminino)' },
  { kind: 'hair_flip', label: 'Jogando os cabelos (expressiva)' },
  { kind: 'hair_scratch', label: 'Coçando os cabelos / cabeça' },
  { kind: 'chin_think', label: 'Mão no queixo pensativa (exagerada)' },
  { kind: 'hair_touch', label: 'Mão no cabelo (ajeitando mecha)' },
  { kind: 'cheek_rest', label: 'Mão apoiada no rosto' },
  { kind: 'temple_think', label: 'Dedo na têmpora (concentrada)' },
  { kind: 'mouth_shy', label: 'Mão perto da boca (surpresa)' },
  { kind: 'count_sequence', label: 'Contando nos dedos (1-2-3)' },
  { kind: 'pinch_tap', label: 'Pinça pulsante (Ênfase)' },
  { kind: 'air_quotes', label: 'Aspas no ar' },
  { kind: 'ok_sign', label: 'Sinal de OK (Perfeito)' },
  { kind: 'point_idea', label: 'Indicador (Ideia / Atenção)' },
  { kind: 'finger_ripple', label: 'Dedos articulando' },
  { kind: 'thumbs_up', label: 'Joinha positivo' },
  { kind: 'wave_hello', label: 'Aceno com dedos' },
  { kind: 'two_hands_balance', label: 'Ponderando opções' },
  { kind: 'two_hands_frame', label: 'Duas mãos explicando' },
  { kind: 'open_explain', label: 'Palma aberta acolhedora' },
  { kind: 'calm_palm', label: 'Palma calma' },
  { kind: 'heart_chest', label: 'Mão no coração' },
];

export type HandRenderMode = 'standard' | 'cupped-side' | 'cupped-tray';

export interface SingleHandState {
  x: number;
  y: number;
  rotate: number;
  scale: number;
  opacity: number;
  wristWave: number;
  fingers: HandArticulation;
  handMode?: HandRenderMode;
}

export interface HandsRenderState {
  left: SingleHandState;
  right: SingleHandState;
}

export const createRelaxedArticulation = (): HandArticulation => ({
  index: { curl: 0.24, spread: -3, tipBendX: 0 },
  middle: { curl: 0.28, spread: 0, tipBendX: 0 },
  ring: { curl: 0.34, spread: 3, tipBendX: 0 },
  pinky: { curl: 0.40, spread: 6, tipBendX: 0 },
  thumb: { angle: -22, curl: 0.28, oppose: 0.20 },
  // Lowered / resting hand naturally shows the dorsal back-of-hand ("dorso"), NEVER an open palm
  backView: 0.96,
});

export const cloneArticulation = (src: HandArticulation): HandArticulation => ({
  index: { ...src.index },
  middle: { ...src.middle },
  ring: { ...src.ring },
  pinky: { ...src.pinky },
  thumb: { ...src.thumb },
  backView: src.backView,
});

export const REST_HANDS_STATE: HandsRenderState = {
  left: {
    x: 65,
    y: 542,
    rotate: 168,
    scale: 1.05,
    opacity: 0,
    wristWave: 0,
    fingers: createRelaxedArticulation(),
    handMode: 'standard',
  },
  right: {
    x: 235,
    y: 542,
    rotate: -168,
    scale: 1.05,
    opacity: 0,
    wristWave: 0,
    fingers: createRelaxedArticulation(),
    handMode: 'standard',
  },
};

interface HandGesturesProps {
  uid: string;
  hands: HandsRenderState;
  skinColor: string;
  shirtColor: string;
  shirtSecondaryColor?: string;
  clothingStyle?: ClothingStyle;
  clothingPattern?: ClothingPattern;
  bodyType?: BodyType;
  bustSize?: number;
  bustSeparation?: number;
  shoulderWidth?: number;
  armMuscularity?: number;
  trapeziusSize?: number;
  bodyPose?: BodyPose;
  restPoseBlend?: RestPoseBlend;
  torsoYaw?: number;
  isMale: boolean;
  lightDir: LightDirection;
  shadeMult: number;
  shoulderShiftX?: number;
  shoulderBreathY?: number;
  shoulderBreathScale?: number;
  shoulderTilt?: number;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

interface FingerSpec {
  key: 'index' | 'middle' | 'ring' | 'pinky';
  bx: number;
  by: number;
  baseAngleDeg: number;
  l1: number;
  l2: number;
  w0: number;
  w1: number;
  w2: number;
}

const FINGER_SPECS: FingerSpec[] = [
  { key: 'index', bx: -9.8, by: -26.8, baseAngleDeg: -6.5, l1: 15.6, l2: 13.8, w0: 3.3, w1: 2.85, w2: 2.2 },
  { key: 'middle', bx: -2.9, by: -29.0, baseAngleDeg: -1.0, l1: 17.4, l2: 15.2, w0: 3.4, w1: 2.95, w2: 2.25 },
  { key: 'ring', bx: 4.1, by: -27.8, baseAngleDeg: 4.5, l1: 15.8, l2: 13.6, w0: 3.2, w1: 2.75, w2: 2.15 },
  { key: 'pinky', bx: 10.4, by: -24.2, baseAngleDeg: 11.5, l1: 12.6, l2: 11.0, w0: 2.75, w1: 2.35, w2: 1.85 },
];

/** Builds a smooth tapered rounded capsule polygon path from (x0,y0) radius r0 to (x1,y1) radius r1 */
function buildTaperedSegmentPath(
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number,
  bendX = 0,
  bendY = 0
): string {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.35) {
    const r = Math.max(r0, r1);
    return `M ${(x0 - r).toFixed(2)},${y0.toFixed(2)} A ${r.toFixed(2)},${r.toFixed(2)} 0 1,0 ${(x0 + r).toFixed(2)},${y0.toFixed(2)} A ${r.toFixed(2)},${r.toFixed(2)} 0 1,0 ${(x0 - r).toFixed(2)},${y0.toFixed(2)} Z`;
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const p0Lx = x0 + nx * r0;
  const p0Ly = y0 + ny * r0;
  const p0Rx = x0 - nx * r0;
  const p0Ry = y0 - ny * r0;

  const p1Lx = x1 + nx * r1;
  const p1Ly = y1 + ny * r1;
  const p1Rx = x1 - nx * r1;
  const p1Ry = y1 - ny * r1;

  const midLx = (p0Lx + p1Lx) * 0.5 + bendX;
  const midLy = (p0Ly + p1Ly) * 0.5 + bendY;
  const midRx = (p0Rx + p1Rx) * 0.5 + bendX;
  const midRy = (p0Ry + p1Ry) * 0.5 + bendY;

  // Rounded tip control points extending slightly past x1,y1
  const tipCap = r1 * 1.15;
  const tipCx1 = p1Lx + ux * tipCap;
  const tipCy1 = p1Ly + uy * tipCap;
  const tipCx2 = p1Rx + ux * tipCap;
  const tipCy2 = p1Ry + uy * tipCap;

  const baseCap = r0 * 0.85;
  const baseCx1 = p0Rx - ux * baseCap;
  const baseCy1 = p0Ry - uy * baseCap;
  const baseCx2 = p0Lx - ux * baseCap;
  const baseCy2 = p0Ly - uy * baseCap;

  return `M ${p0Lx.toFixed(2)},${p0Ly.toFixed(2)} Q ${midLx.toFixed(2)},${midLy.toFixed(2)} ${p1Lx.toFixed(2)},${p1Ly.toFixed(2)} C ${tipCx1.toFixed(2)},${tipCy1.toFixed(2)} ${tipCx2.toFixed(2)},${tipCy2.toFixed(2)} ${p1Rx.toFixed(2)},${p1Ry.toFixed(2)} Q ${midRx.toFixed(2)},${midRy.toFixed(2)} ${p0Rx.toFixed(2)},${p0Ry.toFixed(2)} C ${baseCx1.toFixed(2)},${baseCy1.toFixed(2)} ${baseCx2.toFixed(2)},${baseCy2.toFixed(2)} ${p0Lx.toFixed(2)},${p0Ly.toFixed(2)} Z`;
}

interface ComputedFinger {
  spec: FingerSpec;
  curl: number;
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  proximalPath: string;
  distalPath: string;
  fullExtendedPath: string | null;
  distalInFront: boolean;
  creasePath: string;
  tipAngleDeg: number;
}

function computeFingerGeometry(spec: FingerSpec, state: FingerState): ComputedFinger {
  const curl = clamp(state.curl, 0, 1);
  const angleDeg = spec.baseAngleDeg + state.spread;
  const rad = (angleDeg * Math.PI) / 180;
  // Direction vector pointing up along the finger axis
  const dirX = Math.sin(rad);
  const dirY = -Math.cos(rad);

  // 2.5D forward-kinematics foreshortening for realistic curling toward/onto palm
  const a1 = curl * 1.46; // MCP flex: 0 -> ~84 deg
  const a2 = curl * 1.64; // PIP flex: 0 -> ~94 deg

  const proj1 = Math.cos(a1);
  const proj2 = Math.cos(a1 + a2);

  // Slight natural convergence toward palm center when curling into a fist
  const convergeX = -spec.bx * 0.16 * curl;

  const p0x = spec.bx;
  const p0y = spec.by;
  const p1x = p0x + dirX * spec.l1 * proj1 + convergeX * 0.45 + state.tipBendX * 0.25;
  const p1y = p0y + dirY * spec.l1 * proj1;

  // When heavily curled, tuck the fingertip neatly onto the upper/mid palm
  const tuckY = curl > 0.55 ? (curl - 0.55) * 3.2 : 0;
  const p2x = p1x + dirX * spec.l2 * proj2 + convergeX * 0.55 + state.tipBendX;
  const p2y = p1y + dirY * spec.l2 * proj2 + tuckY;

  const distalInFront = curl > 0.44;
  const lateralBendX = state.tipBendX * 0.22;

  const proximalPath = buildTaperedSegmentPath(
    p0x,
    p0y + 2.2,
    spec.w0 * 1.04,
    p1x,
    p1y,
    spec.w1,
    lateralBendX * 0.4,
    0
  );

  // When nearly straight, draw one sleek unified finger silhouette so there is zero visible joint seam
  const fullExtendedPath =
    curl < 0.28
      ? buildTaperedSegmentPath(
          p0x,
          p0y + 2.5,
          spec.w0 * 1.05,
          p2x,
          p2y,
          spec.w2,
          lateralBendX + (p1x - (p0x + p2x) * 0.5) * 0.8,
          (p1y - (p0y + p2y) * 0.5) * 0.6
        )
      : null;

  const distalPath = buildTaperedSegmentPath(
    p1x,
    p1y,
    spec.w1 * (1 + Math.sin(a1) * 0.08),
    p2x,
    p2y,
    spec.w2 * (1 + curl * 0.12),
    lateralBendX * 0.55,
    0
  );

  // Subtle horizontal joint crease across PIP knuckle
  const perpX = -dirY;
  const perpY = dirX;
  const crW = spec.w1 * 0.72;
  const creasePath = `M ${(p1x - perpX * crW).toFixed(2)},${(p1y - perpY * crW).toFixed(2)} Q ${p1x.toFixed(2)},${(p1y + 0.6).toFixed(2)} ${(p1x + perpX * crW).toFixed(2)},${(p1y + perpY * crW).toFixed(2)}`;

  return {
    spec,
    curl,
    p0x,
    p0y,
    p1x,
    p1y,
    p2x,
    p2y,
    proximalPath,
    distalPath,
    fullExtendedPath,
    distalInFront,
    creasePath,
    tipAngleDeg: angleDeg,
  };
}

interface SingleHandSvgProps {
  side: 'left' | 'right';
  state: SingleHandState;
  uid: string;
  skinColor: string;
  shirtColor: string;
  shirtSecondaryColor: string;
  clothingStyle: ClothingStyle;
  clothingPattern: ClothingPattern;
  bodyType?: BodyType;
  bustSize?: number;
  bustSeparation?: number;
  shoulderWidth?: number;
  armMuscularity?: number;
  trapeziusSize?: number;
  bodyPose?: BodyPose;
  restPoseBlend?: RestPoseBlend;
  torsoYaw?: number;
  isMale: boolean;
  lightDir: LightDirection;
  shadeMult: number;
  shoulderShiftX: number;
  shoulderBreathY: number;
  shoulderBreathScale: number;
  shoulderTilt: number;
}

const SingleHandSvg: React.FC<SingleHandSvgProps> = ({
  side,
  state,
  uid,
  skinColor,
  shirtColor,
  shirtSecondaryColor,
  clothingStyle,
  clothingPattern,
  bodyType,
  bustSize,
  bustSeparation,
  shoulderWidth,
  armMuscularity = 0,
  trapeziusSize = 0,
  bodyPose = 'relaxed' as BodyPose,
  restPoseBlend,
  torsoYaw = 0,
  isMale,
  lightDir,
  shadeMult,
  shoulderShiftX,
  shoulderBreathY,
  shoulderBreathScale,
  shoulderTilt,
}) => {
  if (state.opacity <= 0.02) return null;

  const isLeft = side === 'left';
  const mirrorX = isLeft ? -1 : 1;
  // Noticeably larger, broader masculine gesturing hands vs slender feminine hands
  const genderScaleX = isMale ? 1.19 : 0.94;
  const genderScaleY = isMale ? 1.17 : 0.96;
  const sx = state.scale * genderScaleX * mirrorX;
  const sy = state.scale * genderScaleY;
  const gradId = `${uid}-handShade-${side}`;
  const fingerGradId = `${uid}-fingerCyl-${side}`;
  const palmVolId = `${uid}-palmVol-${side}`;
  const forearmGradId = `${uid}-forearmShade-${side}`;

  // World-consistent directional cast shadow offset in hand-local coordinates
  const rawShadowDx = lightDir === 'left' ? 3.2 : lightDir === 'right' ? -3.2 : 0.8;
  const shadowDx = rawShadowDx * mirrorX;
  const shadowDy = lightDir === 'bottom' ? -2.2 : lightDir === 'top' ? 4.0 : 3.2;

  const sm = clamp(shadeMult, 0.55, 1.45);
  const castShadowColor = `rgba(26, 10, 8, ${clamp(0.28 * sm, 0.16, 0.40).toFixed(3)})`;
  const rimOutline = `rgba(68, 28, 16, ${clamp(0.26 * sm, 0.16, 0.36).toFixed(3)})`;
  const creaseStroke = `rgba(68, 28, 16, ${clamp(0.32 * sm, 0.20, 0.44).toFixed(3)})`;
  const softCreaseStroke = `rgba(74, 32, 20, ${clamp(0.22 * sm, 0.14, 0.32).toFixed(3)})`;
  const foldShadowColor = `rgba(48, 18, 10, ${clamp(0.36 * sm, 0.22, 0.48).toFixed(3)})`;
  const aoBetweenFingers = `rgba(52, 20, 12, ${clamp(0.26 * sm, 0.14, 0.38).toFixed(3)})`;
  const nailFill = 'rgba(255, 245, 240, 0.48)';
  const nailRim = 'rgba(90, 42, 30, 0.22)';
  const padHighlight = 'rgba(255, 249, 244, 0.30)';
  const ridgeHighlight = 'rgba(255, 250, 245, 0.24)';
  // Light-side rim offset for cylindrical finger specular ridge
  const lightOnLocalLeft = (lightDir === 'left' && !isLeft) || (lightDir === 'right' && isLeft);
  const cylHighlightOffset = lightOnLocalLeft ? -0.9 : 0.9;

  const art = state.fingers;
  const backView = clamp(art.backView, 0, 1);

  const computedFingers = FINGER_SPECS.map((spec) =>
    computeFingerGeometry(spec, art[spec.key])
  );

  // Compute 2-segment articulated thumb anchored on outer radial side so all 5 fingers always read clearly
  const th = art.thumb;
  const oppose = clamp(th.oppose, 0, 1);
  const thCurl = clamp(th.curl, 0, 1);
  const thumbBaseX = -13.0 + oppose * 3.0;
  const thumbBaseY = -8.2 - oppose * 1.8;

  // Keeps thumb cleanly outside palm when open (oppose low) and sweeps gracefully across palm when opposing
  const thumbAngle1Deg = th.angle + oppose * 72;
  const thumbRad1 = (thumbAngle1Deg * Math.PI) / 180;
  const thumbL1 = 14.6 * (1 - oppose * 0.12);
  const thMidX = thumbBaseX + Math.sin(thumbRad1) * thumbL1;
  const thMidY = thumbBaseY - Math.cos(thumbRad1) * thumbL1;

  // Distal thumb curves naturally inward toward index/palm without collapsing into the palm silhouette
  const thumbAngle2Deg = thumbAngle1Deg + thCurl * 34 + oppose * 22;
  const thumbRad2 = (thumbAngle2Deg * Math.PI) / 180;
  const thumbL2 = 12.8 * (1 - thCurl * 0.12);
  const thTipX = thMidX + Math.sin(thumbRad2) * thumbL2;
  const thTipY = thMidY - Math.cos(thumbRad2) * thumbL2;

  const thumbSeg1Path = buildTaperedSegmentPath(
    thumbBaseX + 2.4,
    thumbBaseY + 2.8,
    4.9,
    thMidX,
    thMidY,
    3.55,
    -1.4 * (1 - oppose),
    0
  );
  const thumbSeg2Path = buildTaperedSegmentPath(
    thMidX,
    thMidY,
    3.45,
    thTipX,
    thTipY,
    2.65,
    0,
    0
  );

  // Compute exact 2-bone elbow-to-wrist forearm in torso-local space, then project elbow back to world SVG coordinates
  // so tilted/scaled torso upper arms and gesturing forearms stay pixel-locked with 0px detachment in every pose.
  const clampedYaw = clamp(torsoYaw, -34, 34);
  const yawRad = (clampedYaw * Math.PI) / 180;
  const yawSin = Math.sin(yawRad);
  const depthScale = isLeft ? 1 + yawSin * 0.08 : 1 - yawSin * 0.08;

  const localWrist = inverseTransformTorsoPoint(
    state.x,
    state.y,
    shoulderShiftX,
    shoulderBreathY,
    shoulderBreathScale,
    shoulderTilt
  );
  const arm = computeArmIK(
    side,
    isMale,
    localWrist.x,
    localWrist.y,
    true,
    0,
    0,
    bodyType,
    bustSize,
    clampedYaw,
    bustSeparation,
    shoulderWidth,
    bodyPose,
    restPoseBlend,
    clothingStyle,
    armMuscularity,
    trapeziusSize
  );
  const worldElbow = transformTorsoPoint(
    arm.ex,
    arm.ey,
    shoulderShiftX,
    shoulderBreathY,
    shoulderBreathScale,
    shoulderTilt
  );

  const bodyMetrics = getBodyMetrics(
    isMale,
    bodyType,
    bustSize,
    bustSeparation,
    shoulderWidth,
    armMuscularity,
    trapeziusSize
  );
  const sleeveCoverage = getSleeveCoverage(clothingStyle);
  const hasElbowSleeve = sleeveCoverage === 'long' || sleeveCoverage === 'off-shoulder';
  const upperR1 = bodyMetrics.armUpperR1 * depthScale;
  const lowerR0 = bodyMetrics.armLowerR0 * depthScale;
  const lowerR1 = bodyMetrics.armLowerR1 * depthScale;
  const elbowSleeveR = Math.max(upperR1, lowerR0) + 2.8;
  const skinStartT = sleeveCoverage === 'long' ? 0.50 : 0;
  const worldForearmPath = buildTaperedLimbPath(
    worldElbow.x + (state.x - worldElbow.x) * skinStartT,
    worldElbow.y + (state.y - worldElbow.y) * skinStartT,
    lowerR0 + (lowerR1 - lowerR0) * skinStartT,
    state.x,
    state.y,
    lowerR1,
    isLeft ? 1.0 : -1.0
  );

  const worldSleeve =
    sleeveCoverage === 'long'
      ? buildSleevePortion(worldElbow.x, worldElbow.y, lowerR0, state.x, state.y, lowerR1, -0.04, 0.88, 2.7)
      : sleeveCoverage === 'off-shoulder'
        ? buildSleevePortion(worldElbow.x, worldElbow.y, lowerR0, state.x, state.y, lowerR1, -0.04, 0.40, 2.5)
        : null;

  const hasInnerShirtCuff = clothingStyle === 'blazer' || clothingStyle === 'suit-tie';
  const innerCuff = hasInnerShirtCuff
    ? buildSleevePortion(worldElbow.x, worldElbow.y, lowerR0, state.x, state.y, lowerR1, 0.85, 0.94, 1.5)
    : null;
  const effectivePatternUrl =
    clothingPattern !== 'solid'
      ? `url(#${uid}-clothPat-${clothingPattern})`
      : clothingStyle === 'floral-dress'
        ? `url(#${uid}-clothPat-floral)`
        : clothingStyle === 'punk-newwave-dress'
          ? `url(#${uid}-clothPat-punk-tartan)`
          : clothingStyle === 'dark-goth-dress'
            ? `url(#${uid}-clothPat-lace-goth)`
            : null;

  // Anatomical forearm arrival angle so wrist rotation never kinks past realistic human biomechanics
  const forearmDx = state.x - worldElbow.x;
  const forearmDy = state.y - worldElbow.y;
  const forearmLen = Math.hypot(forearmDx, forearmDy);
  const forearmAngleDeg = forearmLen > 2 ? (Math.atan2(forearmDx, -forearmDy) * 180) / Math.PI : state.rotate;
  const rawWorldHandAngle = state.rotate + state.wristWave * mirrorX;
  let wristDeviation = rawWorldHandAngle - forearmAngleDeg;
  while (wristDeviation > 180) wristDeviation -= 360;
  while (wristDeviation < -180) wristDeviation += 360;
  const clampedDeviation = clamp(wristDeviation, -46, 46);
  const clampedWristWave = (forearmAngleDeg + clampedDeviation - state.rotate) * mirrorX;

  // Sculpted organic palm path matching all 4 knuckle anchors smoothly with anatomical wrist heel taper
  const palmPath =
    'M -9.8,1.0 C -14.2,-6.0 -16.0,-16.5 -13.4,-26.5 C -10.8,-30.5 -5.8,-31.4 -2.8,-31.6 C 1.2,-31.8 6.4,-30.8 10.8,-27.4 C 14.5,-24.5 15.4,-17.5 14.4,-10.2 C 13.4,-4.4 11.4,-0.8 9.2,1.0 Q 0,3.2 -9.8,1.0 Z';

  return (
    <g>
      {/* Connected elbow-to-wrist forearm & tailored sleeve in world SVG coordinates (zero floating/severed arms) */}
      <g>
        {/* Soft vector cast shadow separating raised forearm from torso */}
        <path
          d={worldForearmPath}
          fill={castShadowColor}
          transform={`translate(${(rawShadowDx * 1.1).toFixed(2)}, ${(shadowDy * 1.1).toFixed(2)})`}
          opacity="0.34"
        />
        <path d={worldForearmPath} fill={skinColor} stroke={rimOutline} strokeWidth="0.65" />
        <path d={worldForearmPath} fill={`url(#${forearmGradId})`} />
        {/* Seamless elbow skin joint cap bridging upper arm & forearm with zero gap or crease seam */}
        {!hasElbowSleeve && (
          <>
            <circle
              cx={worldElbow.x.toFixed(2)}
              cy={worldElbow.y.toFixed(2)}
              r={(lowerR0 * 0.99).toFixed(2)}
              fill={skinColor}
            />
            <circle
              cx={worldElbow.x.toFixed(2)}
              cy={worldElbow.y.toFixed(2)}
              r={(lowerR0 * 0.99).toFixed(2)}
              fill={`url(#${forearmGradId})`}
            />
          </>
        )}

        {/* Seamless anatomical wrist condyle bridge preventing pinch/kink gaps when flexing or rotating wrist */}
        <circle
          cx={state.x.toFixed(2)}
          cy={state.y.toFixed(2)}
          r={(lowerR1 * 1.03).toFixed(2)}
          fill={skinColor}
        />
        <circle
          cx={state.x.toFixed(2)}
          cy={state.y.toFixed(2)}
          r={(lowerR1 * 1.03).toFixed(2)}
          fill={`url(#${forearmGradId})`}
        />

        {/* Optional inner dress-shirt cuff peeking past blazer/suit sleeve */}
        {innerCuff && (
          <path
            d={innerCuff.path}
            fill={clothingStyle === 'suit-tie' ? '#F3F5F8' : shirtSecondaryColor}
            stroke="rgba(0,0,0,0.22)"
            strokeWidth="0.8"
          />
        )}

        {/* Forearm sleeve matching the selected clothing style */}
        {worldSleeve && (
          <g>
            <path
              d={worldSleeve.hemPath}
              stroke="rgba(35, 14, 10, 0.26)"
              strokeWidth="3.0"
              strokeLinecap="round"
              fill="none"
            />
            <path d={worldSleeve.path} fill={shirtColor} />
            {effectivePatternUrl && (
              <path
                d={worldSleeve.path}
                fill={effectivePatternUrl}
                opacity={clothingStyle === 'dark-goth-dress' ? '0.68' : '0.86'}
              />
            )}
            <path d={worldSleeve.path} fill={`url(#${uid}-shirtShade)`} opacity="0.72" />
            {hasElbowSleeve && (
              <>
                <circle
                  cx={worldElbow.x.toFixed(2)}
                  cy={worldElbow.y.toFixed(2)}
                  r={elbowSleeveR.toFixed(2)}
                  fill={shirtColor}
                />
                {effectivePatternUrl && (
                  <circle
                    cx={worldElbow.x.toFixed(2)}
                    cy={worldElbow.y.toFixed(2)}
                    r={elbowSleeveR.toFixed(2)}
                    fill={effectivePatternUrl}
                    opacity={clothingStyle === 'dark-goth-dress' ? '0.68' : '0.86'}
                  />
                )}
                <circle
                  cx={worldElbow.x.toFixed(2)}
                  cy={worldElbow.y.toFixed(2)}
                  r={elbowSleeveR.toFixed(2)}
                  fill={`url(#${uid}-shirtShade)`}
                  opacity="0.72"
                />
              </>
            )}
            {clothingStyle === 'dark-goth-dress' ? (
              <path
                d={worldSleeve.hemPath}
                stroke="#0D0B12"
                strokeWidth="2.8"
                strokeDasharray="2.2 1.8"
                strokeLinecap="round"
                fill="none"
              />
            ) : (
              <>
                <path
                  d={worldSleeve.hemPath}
                  stroke="rgba(0, 0, 0, 0.28)"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d={worldSleeve.hemPath}
                  stroke="rgba(255, 255, 255, 0.16)"
                  strokeWidth="0.9"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            )}
          </g>
        )}
      </g>

      {/* Wrist-pivoted articulated hand (always 100% opaque while active so hands never fade/vanish on waist handoff) */}
      <g
        transform={`translate(${state.x.toFixed(2)} ${state.y.toFixed(2)}) rotate(${state.rotate.toFixed(2)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)})`}
      >
        {/* Subtle anatomical wrist creases & flexor tendon contour */}
        <ellipse cx="0" cy="1.0" rx="8.6" ry="2.6" fill={aoBetweenFingers} opacity="0.28" />
        <path
          d="M -6.8,1.8 C -2.0,3.4 2.0,3.4 6.8,1.8"
          stroke={softCreaseStroke}
          strokeWidth="0.82"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M -2.2,4.5 L -1.8,0.2 M 1.8,4.6 L 1.6,0.3"
          stroke={ridgeHighlight}
          strokeWidth="0.95"
          strokeLinecap="round"
          fill="none"
          opacity="0.55"
        />

      {/* Wrist-pivoted articulated hand with biomechanically natural wrist deviation */}
      <g transform={`rotate(${clampedWristWave.toFixed(2)} 0 0)`}>
        {state.handMode === 'cupped-side' ? (
          /* ============================================================================
             ANATOMICAL CUPPED SIDE HAND ("concha de lado" — LAYER 1: BEHIND BURGER):
             Forearm arrives horizontally from the right (rotate ≈ -90°):
               +Y = right (wrist/forearm), -Y = left (under & past burger),
               +X = up (curling up around burger), -X = down (palm heel underside).
             Layer 1 renders ONLY the wrist, cupped palm cradle, and 4 fingers wrapping
             around the left side of the burger. The SINGLE front thumb ("dedão") is
             rendered in Layer 3 (HandForegroundOverlay) in front of the burger so
             every digit exists exactly once with true 3D occlusion.
             ============================================================================ */
          <g>
            {/* Soft cast shadow behind cupped hand */}
            <g
              transform={`translate(${(shadowDx * 0.85).toFixed(2)}, ${(shadowDy * 0.85).toFixed(2)})`}
              opacity="0.38"
            >
              <path
                d="M -8.6,1.6 C -11.4,-8.0 -11.6,-21.5 -9.4,-33.5 C -7.0,-44.0 0.5,-51.5 11.5,-54.8 C 19.5,-57.0 24.8,-53.5 23.0,-48.0 C 16.5,-44.5 9.5,-38.0 7.2,-27.0 C 6.2,-17.5 7.5,-7.5 8.6,1.6 Q 0,3.6 -8.6,1.6 Z"
                fill={castShadowColor}
              />
            </g>

            {/* 4 Staggered Anatomical Fingers (Index -> Middle -> Ring -> Pinky) curving UP around the left side of the burger */}
            <g>
              {/* Index Finger (highest/furthest up-left, cradling lower patty & upper bun rim) */}
              <path
                d="M 4.5,-38.0 C 10.6,-45.0 18.2,-50.6 24.4,-54.8 C 27.4,-56.6 26.6,-61.6 22.8,-60.8 C 14.8,-59.0 6.4,-52.6 -0.8,-44.2 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.64"
                strokeLinejoin="round"
              />
              <path
                d="M 4.5,-38.0 C 10.6,-45.0 18.2,-50.6 24.4,-54.8 C 27.4,-56.6 26.6,-61.6 22.8,-60.8 C 14.8,-59.0 6.4,-52.6 -0.8,-44.2 Z"
                fill={`url(#${fingerGradId})`}
                opacity="0.78"
              />
              <path
                d="M 15.2,-52.4 Q 16.6,-55.4 14.8,-58.0"
                stroke={softCreaseStroke}
                strokeWidth="0.75"
                strokeLinecap="round"
                fill="none"
              />

              {/* Middle Finger (longest, curving around the widest left contour of the bottom bun) */}
              <path
                d="M 0.2,-37.5 C 5.8,-44.8 13.0,-51.2 19.8,-56.4 C 22.8,-58.6 21.4,-63.6 17.4,-62.2 C 9.6,-59.4 1.4,-52.4 -4.6,-42.6 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.64"
                strokeLinejoin="round"
              />
              <path
                d="M 0.2,-37.5 C 5.8,-44.8 13.0,-51.2 19.8,-56.4 C 22.8,-58.6 21.4,-63.6 17.4,-62.2 C 9.6,-59.4 1.4,-52.4 -4.6,-42.6 Z"
                fill={`url(#${fingerGradId})`}
                opacity="0.82"
              />
              <path
                d="M 10.8,-53.8 Q 12.0,-56.8 10.0,-59.2"
                stroke={softCreaseStroke}
                strokeWidth="0.75"
                strokeLinecap="round"
                fill="none"
              />

              {/* Ring Finger (nestled right beneath middle, hugging lower-left bun curve) */}
              <path
                d="M -3.4,-35.6 C 1.4,-42.4 7.6,-49.0 13.4,-54.2 C 16.2,-56.6 14.2,-61.2 10.4,-59.6 C 3.6,-56.6 -3.2,-49.6 -7.6,-40.2 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.64"
                strokeLinejoin="round"
              />
              <path
                d="M -3.4,-35.6 C 1.4,-42.4 7.6,-49.0 13.4,-54.2 C 16.2,-56.6 14.2,-61.2 10.4,-59.6 C 3.6,-56.6 -3.2,-49.6 -7.6,-40.2 Z"
                fill={`url(#${gradId})`}
                opacity="0.76"
              />
              <path
                d="M 5.6,-51.2 Q 6.6,-54.0 4.8,-56.2"
                stroke={softCreaseStroke}
                strokeWidth="0.72"
                strokeLinecap="round"
                fill="none"
              />

              {/* Pinky Finger (shortest & lowest, tucking cleanly under the bottom-left edge of the deli paper) */}
              <path
                d="M -6.4,-32.0 C -2.6,-38.0 2.0,-44.2 6.8,-49.2 C 9.2,-51.6 6.8,-55.8 3.6,-54.0 C -2.4,-50.8 -7.4,-44.4 -9.8,-36.0 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.62"
                strokeLinejoin="round"
              />
              <path
                d="M -6.4,-32.0 C -2.6,-38.0 2.0,-44.2 6.8,-49.2 C 9.2,-51.6 6.8,-55.8 3.6,-54.0 C -2.4,-50.8 -7.4,-44.4 -9.8,-36.0 Z"
                fill={`url(#${gradId})`}
                opacity="0.72"
              />
            </g>

            {/* Sculpted horizontal cupped palm ("concha") extending continuously out of the wrist underneath the burger */}
            <path
              d="M -8.6,1.8 C -11.2,-8.0 -11.6,-21.8 -9.4,-33.5 C -8.0,-40.2 -3.0,-44.2 3.2,-43.2 C 7.6,-42.4 9.2,-36.8 8.0,-29.2 C 6.6,-19.8 7.6,-8.8 8.6,1.8 Q 0,3.8 -8.6,1.8 Z"
              fill={skinColor}
              stroke={rimOutline}
              strokeWidth="0.72"
              strokeLinejoin="round"
            />
            <path
              d="M -8.6,1.8 C -11.2,-8.0 -11.6,-21.8 -9.4,-33.5 C -8.0,-40.2 -3.0,-44.2 3.2,-43.2 C 7.6,-42.4 9.2,-36.8 8.0,-29.2 C 6.6,-19.8 7.6,-8.8 8.6,1.8 Q 0,3.8 -8.6,1.8 Z"
              fill={`url(#${gradId})`}
            />
            <path
              d="M -8.6,1.8 C -11.2,-8.0 -11.6,-21.8 -9.4,-33.5 C -8.0,-40.2 -3.0,-44.2 3.2,-43.2 C 7.6,-42.4 9.2,-36.8 8.0,-29.2 C 6.6,-19.8 7.6,-8.8 8.6,1.8 Q 0,3.8 -8.6,1.8 Z"
              fill={`url(#${palmVolId})`}
            />

            {/* Deep concave palm hollow shading directly under the burger */}
            <ellipse
              cx="0.8"
              cy="-23.5"
              rx="5.6"
              ry="13.8"
              fill={aoBetweenFingers}
              opacity="0.82"
            />
            {/* Fleshy underside palm heel contour highlight */}
            <path
              d="M -7.6,-3.5 C -9.6,-12.5 -9.8,-23.0 -8.0,-32.0"
              stroke={ridgeHighlight}
              strokeWidth="1.45"
              strokeLinecap="round"
              fill="none"
              opacity="0.58"
            />
          </g>
        ) : state.handMode === 'cupped-tray' ? (
          /* ============================================================================
             ANATOMICAL UPWARD-CUPPED TRAY HAND ("concha" — LAYER 1: BEHIND CHOC BOX):
             Forearm arrives horizontally from the right (rotate ≈ -92°):
               +Y = right (wrist/forearm), -Y = left (supporting bottom of box),
               +X = up (cupping upward toward box base), -X = down (palm underside).
             Layer 1 renders ONLY the wrist, flat-cupped supinated palm base, and
             softly curled distal fingertips supporting the left corner of the box.
             The SINGLE front thumb ("dedão") is rendered in Layer 3 (HandForegroundOverlay)
             pressing cleanly against the front burgundy wall of the box.
             ============================================================================ */
          <g>
            {/* Soft cast shadow behind cupped tray hand */}
            <g
              transform={`translate(${(shadowDx * 0.85).toFixed(2)}, ${(shadowDy * 0.85).toFixed(2)})`}
              opacity="0.36"
            >
              <path
                d="M -8.8,2.0 C -11.4,-9.0 -11.2,-25.5 -8.8,-39.5 C -6.8,-49.5 -0.8,-56.5 6.8,-56.8 C 12.2,-57.0 13.8,-51.0 11.4,-43.5 C 8.4,-33.5 7.2,-17.0 8.8,2.0 Q 0,4.0 -8.8,2.0 Z"
                fill={castShadowColor}
              />
            </g>

            {/* 4 Gently Cupped Fingers extending under the box base & curling softly up the LEFT bottom corner */}
            <g>
              {/* Index & Middle tips gently cradling the upper-left corner underside */}
              <path
                d="M 1.0,-40.5 C 5.2,-46.0 9.6,-51.5 12.2,-55.8 C 13.8,-58.4 10.2,-61.4 7.2,-59.2 C 2.6,-55.8 -2.0,-49.8 -5.0,-42.8 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.62"
                strokeLinejoin="round"
              />
              <path
                d="M 1.0,-40.5 C 5.2,-46.0 9.6,-51.5 12.2,-55.8 C 13.8,-58.4 10.2,-61.4 7.2,-59.2 C 2.6,-55.8 -2.0,-49.8 -5.0,-42.8 Z"
                fill={`url(#${fingerGradId})`}
                opacity="0.76"
              />
              {/* Ring Finger cradling lower-left corner */}
              <path
                d="M -3.2,-39.0 C 0.8,-44.8 4.8,-50.6 7.4,-55.2 C 9.0,-58.0 5.2,-60.6 2.2,-58.2 C -2.6,-54.4 -6.6,-48.0 -8.2,-40.8 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.62"
                strokeLinejoin="round"
              />
              <path
                d="M -3.2,-39.0 C 0.8,-44.8 4.8,-50.6 7.4,-55.2 C 9.0,-58.0 5.2,-60.6 2.2,-58.2 C -2.6,-54.4 -6.6,-48.0 -8.2,-40.8 Z"
                fill={`url(#${gradId})`}
                opacity="0.76"
              />
              {/* Pinky Finger tucking neatly under the front-left bottom edge */}
              <path
                d="M -6.4,-35.5 C -3.2,-41.2 0.2,-46.8 2.6,-51.4 C 4.0,-54.0 0.4,-56.4 -2.2,-53.8 C -6.4,-49.8 -9.4,-43.4 -9.8,-36.8 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.60"
                strokeLinejoin="round"
              />
              <path
                d="M -6.4,-35.5 C -3.2,-41.2 0.2,-46.8 2.6,-51.4 C 4.0,-54.0 0.4,-56.4 -2.2,-53.8 C -6.4,-49.8 -9.4,-43.4 -9.8,-36.8 Z"
                fill={`url(#${gradId})`}
                opacity="0.72"
              />
            </g>

            {/* Sculpted supinated palm cradle directly underneath the flat base of the velvet box */}
            <path
              d="M -8.8,2.0 C -11.4,-9.5 -11.2,-26.0 -8.8,-39.8 C -7.4,-45.2 -2.6,-47.4 2.8,-46.2 C 6.8,-45.2 8.4,-39.5 7.8,-31.5 C 6.8,-20.5 7.4,-9.0 8.8,2.0 Q 0,4.0 -8.8,2.0 Z"
              fill={skinColor}
              stroke={rimOutline}
              strokeWidth="0.72"
              strokeLinejoin="round"
            />
            <path
              d="M -8.8,2.0 C -11.4,-9.5 -11.2,-26.0 -8.8,-39.8 C -7.4,-45.2 -2.6,-47.4 2.8,-46.2 C 6.8,-45.2 8.4,-39.5 7.8,-31.5 C 6.8,-20.5 7.4,-9.0 8.8,2.0 Q 0,4.0 -8.8,2.0 Z"
              fill={`url(#${gradId})`}
            />
            <path
              d="M -8.8,2.0 C -11.4,-9.5 -11.2,-26.0 -8.8,-39.8 C -7.4,-45.2 -2.6,-47.4 2.8,-46.2 C 6.8,-45.2 8.4,-39.5 7.8,-31.5 C 6.8,-20.5 7.4,-9.0 8.8,2.0 Q 0,4.0 -8.8,2.0 Z"
              fill={`url(#${palmVolId})`}
            />

            {/* Soft upward-cupped palm hollow & fleshy heel highlight */}
            <ellipse
              cx="0.6"
              cy="-24.0"
              rx="5.2"
              ry="15.2"
              fill={aoBetweenFingers}
              opacity="0.78"
            />
            <path
              d="M -7.6,-4.0 C -9.6,-14.0 -9.6,-26.0 -7.6,-37.0"
              stroke={ridgeHighlight}
              strokeWidth="1.5"
              strokeLinecap="round"
              fill="none"
              opacity="0.60"
            />
          </g>
        ) : (
          <>
        {/* Layer 1: Lightweight soft 2-pass vector cast shadow separating the hand cleanly from face/hair/body */}
        <g
          transform={`translate(${(shadowDx * 1.4).toFixed(2)}, ${(shadowDy * 1.4).toFixed(2)})`}
          opacity="0.32"
        >
          <path d={palmPath} fill={castShadowColor} />
          {computedFingers.map((f) => (
            <React.Fragment key={`sh-far-${f.spec.key}`}>
              {f.fullExtendedPath ? (
                <path d={f.fullExtendedPath} fill={castShadowColor} />
              ) : (
                <>
                  <path d={f.proximalPath} fill={castShadowColor} />
                  <path d={f.distalPath} fill={castShadowColor} />
                </>
              )}
            </React.Fragment>
          ))}
          <path d={thumbSeg1Path} fill={castShadowColor} />
          <path d={thumbSeg2Path} fill={castShadowColor} />
        </g>
        <g
          transform={`translate(${(shadowDx * 0.65).toFixed(2)}, ${(shadowDy * 0.65).toFixed(2)})`}
          opacity="0.58"
        >
          <path d={palmPath} fill={castShadowColor} />
          {computedFingers.map((f) => (
            <React.Fragment key={`sh-${f.spec.key}`}>
              {f.fullExtendedPath ? (
                <path d={f.fullExtendedPath} fill={castShadowColor} />
              ) : (
                <>
                  <path d={f.proximalPath} fill={castShadowColor} />
                  <path d={f.distalPath} fill={castShadowColor} />
                </>
              )}
            </React.Fragment>
          ))}
          <path d={thumbSeg1Path} fill={castShadowColor} />
          <path d={thumbSeg2Path} fill={castShadowColor} />
        </g>

        {/* Layer 2: Extended & proximal finger segments with cylindrical volume shading + AO + highlights */}
        {computedFingers.map((f) => (
          <g key={`back-${f.spec.key}`}>
            {f.fullExtendedPath ? (
              <>
                <path
                  d={f.fullExtendedPath}
                  fill={skinColor}
                  stroke={rimOutline}
                  strokeWidth="0.68"
                />
                <path d={f.fullExtendedPath} fill={`url(#${fingerGradId})`} />
                <path d={f.fullExtendedPath} fill={`url(#${gradId})`} opacity="0.58" />
                {/* Soft cylindrical specular highlight running along the lit side of each finger */}
                <path
                  d={`M ${(f.p0x + cylHighlightOffset).toFixed(2)},${(f.p0y - 3.0).toFixed(2)} Q ${(f.p1x + cylHighlightOffset).toFixed(2)},${f.p1y.toFixed(2)} ${(f.p2x + cylHighlightOffset * 0.7).toFixed(2)},${(f.p2y + 3.2).toFixed(2)}`}
                  stroke={ridgeHighlight}
                  strokeWidth={(f.spec.w1 * 0.45).toFixed(2)}
                  strokeLinecap="round"
                  fill="none"
                />
                {/* Knuckle / PIP crease */}
                <path
                  d={f.creasePath}
                  stroke={softCreaseStroke}
                  strokeWidth="0.92"
                  strokeLinecap="round"
                  fill="none"
                />
                {/* Subtle knuckle base shadow where finger joins palm */}
                <ellipse
                  cx={f.p0x.toFixed(2)}
                  cy={(f.p0y - 0.6).toFixed(2)}
                  rx={(f.spec.w0 * 0.85).toFixed(2)}
                  ry="2.2"
                  fill={aoBetweenFingers}
                  opacity="0.45"
                />
                {/* Fingertip pad highlight (palm view) or sculpted fingernail (back view) */}
                <ellipse
                  cx={f.p2x.toFixed(2)}
                  cy={f.p2y.toFixed(2)}
                  rx={(f.spec.w2 * 0.68).toFixed(2)}
                  ry={(f.spec.w2 * 0.98).toFixed(2)}
                  transform={`rotate(${f.tipAngleDeg.toFixed(1)} ${f.p2x.toFixed(2)} ${f.p2y.toFixed(2)})`}
                  fill={backView > 0.45 ? nailFill : padHighlight}
                  stroke={backView > 0.45 ? nailRim : 'none'}
                  strokeWidth={backView > 0.45 ? '0.45' : '0'}
                />
              </>
            ) : (
              <>
                <path
                  d={f.proximalPath}
                  fill={skinColor}
                  stroke={rimOutline}
                  strokeWidth="0.68"
                />
                <path d={f.proximalPath} fill={`url(#${fingerGradId})`} />
                <path d={f.proximalPath} fill={`url(#${gradId})`} opacity="0.58" />
                {!f.distalInFront && (
                  <>
                    <path
                      d={f.distalPath}
                      fill={skinColor}
                      stroke={rimOutline}
                      strokeWidth="0.68"
                    />
                    <path d={f.distalPath} fill={`url(#${fingerGradId})`} />
                    <path d={f.distalPath} fill={`url(#${gradId})`} opacity="0.58" />
                    <path
                      d={`M ${(f.p1x + cylHighlightOffset).toFixed(2)},${f.p1y.toFixed(2)} L ${(f.p2x + cylHighlightOffset * 0.7).toFixed(2)},${(f.p2y + 1.8).toFixed(2)}`}
                      stroke={ridgeHighlight}
                      strokeWidth={(f.spec.w2 * 0.42).toFixed(2)}
                      strokeLinecap="round"
                      fill="none"
                    />
                    <path
                      d={f.creasePath}
                      stroke={creaseStroke}
                      strokeWidth="0.95"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <ellipse
                      cx={f.p2x.toFixed(2)}
                      cy={f.p2y.toFixed(2)}
                      rx={(f.spec.w2 * 0.66).toFixed(2)}
                      ry={(f.spec.w2 * 0.90).toFixed(2)}
                      transform={`rotate(${f.tipAngleDeg.toFixed(1)} ${f.p2x.toFixed(2)} ${f.p2y.toFixed(2)})`}
                      fill={backView > 0.45 ? nailFill : padHighlight}
                      stroke={backView > 0.45 ? nailRim : 'none'}
                      strokeWidth={backView > 0.45 ? '0.45' : '0'}
                    />
                  </>
                )}
              </>
            )}
          </g>
        ))}

        {/* When showing dorsal back-of-hand (dorso, backView > 0.55), the thumb naturally sits behind/at the radial edge rather than across the back of the palm */}
        {backView > 0.55 && (
          <g>
            <path d={thumbSeg1Path} fill={skinColor} stroke={rimOutline} strokeWidth="0.68" />
            <path d={thumbSeg1Path} fill={`url(#${fingerGradId})`} />
            <path d={thumbSeg1Path} fill={`url(#${gradId})`} opacity="0.64" />
            <path d={thumbSeg2Path} fill={skinColor} stroke={rimOutline} strokeWidth="0.68" />
            <path d={thumbSeg2Path} fill={`url(#${fingerGradId})`} />
            <path d={thumbSeg2Path} fill={`url(#${gradId})`} opacity="0.64" />
            <ellipse
              cx={thTipX.toFixed(2)}
              cy={thTipY.toFixed(2)}
              rx="1.75"
              ry="2.2"
              transform={`rotate(${thumbAngle2Deg.toFixed(1)} ${thTipX.toFixed(2)} ${thTipY.toFixed(2)})`}
              fill={nailFill}
              stroke={nailRim}
              strokeWidth="0.42"
            />
          </g>
        )}

        {/* Layer 3: Sculpted Palm with multi-tone 3D penumbra, radial dome/hollow volume & knuckle AO */}
        <path d={palmPath} fill={skinColor} stroke={rimOutline} strokeWidth="0.72" />
        <path d={palmPath} fill={`url(#${gradId})`} />
        <path d={palmPath} fill={`url(#${palmVolId})`} />

        {/* Deep inter-knuckle ambient occlusion web shadows separating the 4 fingers cleanly */}
        <path
          d="M -6.3,-29.2 L -6.0,-24.6 M 0.8,-29.8 L 0.9,-25.0 M 7.4,-27.8 L 7.1,-23.4"
          stroke={creaseStroke}
          strokeWidth="1.2"
          strokeLinecap="round"
          fill="none"
        />

        {backView < 0.5 ? (
          <>
            {/* Palm-facing sculpted anatomical hollow, thenar/hypothenar muscle pads & life/heart creases */}
            <ellipse
              cx="0.8"
              cy="-16.4"
              rx="8.6"
              ry="7.8"
              fill={`rgba(78, 30, 18, ${(0.18 * sm * (1 - backView * 2)).toFixed(3)})`}
            />
            {/* Warm lit thenar pad (thumb base mound) */}
            <ellipse
              cx="-7.8"
              cy="-11.4"
              rx="5.0"
              ry="6.6"
              transform="rotate(-18 -7.8 -11.4)"
              fill={padHighlight}
              opacity={(1 - backView * 1.8).toFixed(2)}
            />
            {/* Subtle hypothenar pad (pinky-side mound) */}
            <ellipse
              cx="9.2"
              cy="-13.2"
              rx="3.6"
              ry="6.4"
              transform="rotate(10 9.2 -13.2)"
              fill={padHighlight}
              opacity={(0.65 * (1 - backView * 1.8)).toFixed(2)}
            />
            {/* Sub-knuckle upper palm cushion shadow */}
            <path
              d="M -11.0,-25.2 Q 0,-27.5 11.2,-23.8"
              stroke={aoBetweenFingers}
              strokeWidth="2.2"
              strokeLinecap="round"
              fill="none"
              opacity={(0.65 * (1 - backView * 1.8)).toFixed(2)}
            />
            {/* Anatomical palm creases (thenar + transverse creases) */}
            <path
              d="M -10.8,-18.8 C -5.6,-15.6 -2.0,-10.8 -1.6,-5.2 M -9.2,-23.4 C -2.0,-22.2 5.2,-23.4 11.2,-21.0 M -7.2,-18.8 C -1.5,-17.8 4.2,-17.4 9.2,-15.2"
              stroke={creaseStroke}
              strokeWidth="1.05"
              strokeLinecap="round"
              fill="none"
              opacity={(1 - backView * 1.8).toFixed(2)}
            />
          </>
        ) : (
          /* Back-of-hand sculpted dorsal lighting, subtle tendon highlights & knuckle dimples */
          <g opacity={clamp((backView - 0.35) * 1.5, 0, 1).toFixed(2)}>
            <ellipse
              cx={lightOnLocalLeft ? '-2.2' : '2.2'}
              cy="-15.5"
              rx="8.2"
              ry="9.5"
              fill="rgba(255, 250, 245, 0.16)"
            />
            {/* Knuckle ridge soft specular mounds */}
            <ellipse cx="-9.4" cy="-26.2" rx="2.6" ry="1.8" fill={padHighlight} />
            <ellipse cx="-2.8" cy="-28.0" rx="2.7" ry="1.9" fill={padHighlight} />
            <ellipse cx="4.0" cy="-27.0" rx="2.5" ry="1.8" fill={padHighlight} />
            <ellipse cx="9.8" cy="-23.8" rx="2.1" ry="1.6" fill={padHighlight} />
            {/* Dorsal metacarpal tendon highlights & subtle valley shadows */}
            <path
              d="M -7,-22 C -6,-14 -5,-8 -4,-3 M 0.5,-22 C 0.8,-14 1,-8 1.2,-3 M 6.8,-21 C 6.4,-14 5.8,-8 5,-3"
              stroke="rgba(255, 250, 245, 0.24)"
              strokeWidth="1.35"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M -3.5,-22 C -3.0,-14 -2.4,-8 -1.8,-3 M 3.8,-22 C 3.6,-14 3.4,-8 3.0,-3"
              stroke={aoBetweenFingers}
              strokeWidth="1.15"
              strokeLinecap="round"
              fill="none"
              opacity="0.55"
            />
          </g>
        )}

        {/* Layer 4: Curled distal fingers folding cleanly IN FRONT of the palm with deep contact shadows */}
        {computedFingers.map((f) => {
          if (f.fullExtendedPath || !f.distalInFront) return null;
          const foldDepth = clamp((f.curl - 0.44) / 0.56, 0, 1);
          return (
            <g key={`front-${f.spec.key}`}>
              {/* Soft deeper contact shadow cast by folded finger onto palm */}
              <path
                d={f.distalPath}
                fill={foldShadowColor}
                transform={`translate(${(0.5 + shadowDx * 0.18).toFixed(2)}, ${(2.0 + foldDepth * 1.8).toFixed(2)})`}
                opacity={(0.55 + foldDepth * 0.42).toFixed(2)}
              />
              {/* Folded finger cushion with cylindrical shading & defining rim */}
              <path
                d={f.distalPath}
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.72"
              />
              <path d={f.distalPath} fill={`url(#${fingerGradId})`} />
              <path d={f.distalPath} fill={`url(#${gradId})`} opacity="0.62" />
              {/* Warm knuckle top highlight + deep bottom curl crease */}
              <ellipse
                cx={f.p1x.toFixed(2)}
                cy={(f.p1y - 0.4).toFixed(2)}
                rx={(f.spec.w1 * 0.78).toFixed(2)}
                ry={(f.spec.w1 * 0.52).toFixed(2)}
                fill={padHighlight}
              />
              <path
                d={`M ${(f.p2x - f.spec.w2 * 0.98).toFixed(2)},${(f.p2y + f.spec.w2 * 0.45).toFixed(2)} Q ${f.p2x.toFixed(2)},${(f.p2y + f.spec.w2 * 1.15).toFixed(2)} ${(f.p2x + f.spec.w2 * 0.98).toFixed(2)},${(f.p2y + f.spec.w2 * 0.45).toFixed(2)}`}
                stroke={creaseStroke}
                strokeWidth="1.1"
                strokeLinecap="round"
                fill="none"
              />
            </g>
          );
        })}

        {/* Layer 5: Independently articulated 2-segment Thumb in front when palm-facing (backView <= 0.55) */}
        {backView <= 0.55 && (
        <g>
          {/* Cast shadow from thumb onto palm / curled fingers */}
          <g
            transform={`translate(${(0.9 + oppose * 1.1).toFixed(2)}, ${(1.6 + oppose * 1.4).toFixed(2)})`}
            opacity={clamp(0.28 + oppose * 0.65, 0.25, 0.85).toFixed(2)}
          >
            <path d={thumbSeg1Path} fill={foldShadowColor} />
            <path d={thumbSeg2Path} fill={foldShadowColor} />
          </g>
          <path
            d={thumbSeg1Path}
            fill={skinColor}
            stroke={rimOutline}
            strokeWidth="0.7"
          />
          <path d={thumbSeg1Path} fill={`url(#${fingerGradId})`} />
          <path d={thumbSeg1Path} fill={`url(#${gradId})`} opacity="0.56" />
          <path
            d={thumbSeg2Path}
            fill={skinColor}
            stroke={rimOutline}
            strokeWidth="0.7"
          />
          <path d={thumbSeg2Path} fill={`url(#${fingerGradId})`} />
          <path d={thumbSeg2Path} fill={`url(#${gradId})`} opacity="0.56" />
          {/* Specular ridge highlight along thumb */}
          <path
            d={`M ${(thumbBaseX + 1.4).toFixed(2)},${thumbBaseY.toFixed(2)} Q ${(thMidX + cylHighlightOffset * 0.7).toFixed(2)},${thMidY.toFixed(2)} ${(thTipX + cylHighlightOffset * 0.5).toFixed(2)},${(thTipY + 1.5).toFixed(2)}`}
            stroke={ridgeHighlight}
            strokeWidth="1.35"
            strokeLinecap="round"
            fill="none"
          />
          {/* Thumb IP joint crease & tip pad/nail */}
          <path
            d={`M ${(thMidX - 2.0).toFixed(2)},${(thMidY - 0.6).toFixed(2)} Q ${thMidX.toFixed(2)},${(thMidY + 0.75).toFixed(2)} ${(thMidX + 2.0).toFixed(2)},${(thMidY - 0.4).toFixed(2)}`}
            stroke={creaseStroke}
            strokeWidth="0.95"
            strokeLinecap="round"
            fill="none"
          />
          <ellipse
            cx={thTipX.toFixed(2)}
            cy={thTipY.toFixed(2)}
            rx="1.85"
            ry="2.35"
            transform={`rotate(${thumbAngle2Deg.toFixed(1)} ${thTipX.toFixed(2)} ${thTipY.toFixed(2)})`}
            fill={backView > 0.45 ? nailFill : padHighlight}
            stroke={backView > 0.45 ? nailRim : 'none'}
            strokeWidth={backView > 0.45 ? '0.45' : '0'}
          />
          {/* Subtle inner thumb-to-palm web crease */}
          <path
            d={`M ${(thumbBaseX + 3.2).toFixed(2)},${(thumbBaseY - 2.5).toFixed(2)} Q ${(thumbBaseX + 5.8).toFixed(2)},${(thumbBaseY - 7.5).toFixed(2)} ${(thumbBaseX + 2.8).toFixed(2)},${(thumbBaseY - 12.2).toFixed(2)}`}
            stroke={creaseStroke}
            strokeWidth="0.95"
            strokeLinecap="round"
            fill="none"
            opacity="0.65"
          />
        </g>
        )}
          </>
        )}
      </g>
      </g>
    </g>
  );
};

export const HandGestures: React.FC<HandGesturesProps> = ({
  uid,
  hands,
  skinColor,
  shirtColor,
  shirtSecondaryColor = '#F1F5F9',
  clothingStyle = 'tshirt',
  clothingPattern = 'solid',
  bodyType,
  bustSize,
  bustSeparation,
  shoulderWidth,
  armMuscularity = 0,
  trapeziusSize = 0,
  bodyPose = 'relaxed' as BodyPose,
  restPoseBlend,
  torsoYaw = 0,
  isMale,
  lightDir,
  shadeMult,
  shoulderShiftX = 0,
  shoulderBreathY = 0,
  shoulderBreathScale = 1,
  shoulderTilt = 0,
}) => {
  const hasVisibleHand = hands.left.opacity > 0.02 || hands.right.opacity > 0.02;

  if (!hasVisibleHand) return null;

  // Compute world-consistent directional shading for left (mirrored) and right hands
  const getHandGradCoords = (isLeft: boolean) => {
    if (lightDir === 'top') return { x1: '45%', y1: '0%', x2: '55%', y2: '100%' };
    if (lightDir === 'bottom') return { x1: '45%', y1: '100%', x2: '55%', y2: '0%' };
    const lightOnLocalLeft = (lightDir === 'left' && !isLeft) || (lightDir === 'right' && isLeft);
    return lightOnLocalLeft
      ? { x1: '0%', y1: '15%', x2: '100%', y2: '85%' }
      : { x1: '100%', y1: '15%', x2: '0%', y2: '85%' };
  };

  const getFingerCylCoords = (isLeft: boolean) => {
    const lightOnLocalLeft = (lightDir === 'left' && !isLeft) || (lightDir === 'right' && isLeft);
    return lightOnLocalLeft
      ? { x1: '0%', y1: '50%', x2: '100%', y2: '50%' }
      : { x1: '100%', y1: '50%', x2: '0%', y2: '50%' };
  };

  const leftGrad = getHandGradCoords(true);
  const rightGrad = getHandGradCoords(false);
  const leftCyl = getFingerCylCoords(true);
  const rightCyl = getFingerCylCoords(false);

  const hlAlpha = clamp(0.28 * shadeMult, 0.14, 0.38).toFixed(3);
  const midAlpha = clamp(0.08 * shadeMult, 0.03, 0.16).toFixed(3);
  const shAlpha = clamp(0.40 * shadeMult, 0.22, 0.54).toFixed(3);
  const cylHlAlpha = clamp(0.26 * shadeMult, 0.12, 0.34).toFixed(3);
  const cylShAlpha = clamp(0.36 * shadeMult, 0.20, 0.48).toFixed(3);
  const edgeShadeAlpha = clamp(0.26 * shadeMult, 0.14, 0.38).toFixed(3);

  return (
    <g pointerEvents="none">
      <defs>
        {/* Directional 3D penumbra shading for left & right hands */}
        <linearGradient id={`${uid}-handShade-left`} {...leftGrad}>
          <stop offset="0%" stopColor="#FFF9F4" stopOpacity={hlAlpha} />
          <stop offset="38%" stopColor="#E6B296" stopOpacity={midAlpha} />
          <stop offset="76%" stopColor="#6D321E" stopOpacity={(Number(shAlpha) * 0.65).toFixed(3)} />
          <stop offset="100%" stopColor="#3B150B" stopOpacity={shAlpha} />
        </linearGradient>
        <linearGradient id={`${uid}-handShade-right`} {...rightGrad}>
          <stop offset="0%" stopColor="#FFF9F4" stopOpacity={hlAlpha} />
          <stop offset="38%" stopColor="#E6B296" stopOpacity={midAlpha} />
          <stop offset="76%" stopColor="#6D321E" stopOpacity={(Number(shAlpha) * 0.65).toFixed(3)} />
          <stop offset="100%" stopColor="#3B150B" stopOpacity={shAlpha} />
        </linearGradient>

        {/* Cylindrical cross-section volume shading for each finger & thumb */}
        <linearGradient id={`${uid}-fingerCyl-left`} {...leftCyl}>
          <stop offset="0%" stopColor="#FFF8F2" stopOpacity={cylHlAlpha} />
          <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.04" />
          <stop offset="72%" stopColor="#682E1C" stopOpacity={(Number(cylShAlpha) * 0.55).toFixed(3)} />
          <stop offset="100%" stopColor="#331108" stopOpacity={cylShAlpha} />
        </linearGradient>
        <linearGradient id={`${uid}-fingerCyl-right`} {...rightCyl}>
          <stop offset="0%" stopColor="#FFF8F2" stopOpacity={cylHlAlpha} />
          <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.04" />
          <stop offset="72%" stopColor="#682E1C" stopOpacity={(Number(cylShAlpha) * 0.55).toFixed(3)} />
          <stop offset="100%" stopColor="#331108" stopOpacity={cylShAlpha} />
        </linearGradient>

        {/* Sculpted radial palm volume (soft rounded perimeter shadow for realistic 3D depth) */}
        <radialGradient
          id={`${uid}-palmVol-left`}
          cx={lightDir === 'right' ? '34%' : '66%'}
          cy={lightDir === 'bottom' ? '68%' : '36%'}
          r="72%"
        >
          <stop offset="0%" stopColor="#FFF7F0" stopOpacity="0.16" />
          <stop offset="56%" stopColor="#8C4830" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#341209" stopOpacity={edgeShadeAlpha} />
        </radialGradient>
        <radialGradient
          id={`${uid}-palmVol-right`}
          cx={lightDir === 'left' ? '34%' : '66%'}
          cy={lightDir === 'bottom' ? '68%' : '36%'}
          r="72%"
        >
          <stop offset="0%" stopColor="#FFF7F0" stopOpacity="0.16" />
          <stop offset="56%" stopColor="#8C4830" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#341209" stopOpacity={edgeShadeAlpha} />
        </radialGradient>

        {/* Cylindrical forearm shading */}
        <linearGradient id={`${uid}-forearmShade-left`} x1={leftCyl.x1} y1="0%" x2={leftCyl.x2} y2="0%">
          <stop offset="0%" stopColor="#FFF8F2" stopOpacity={hlAlpha} />
          <stop offset="44%" stopColor="#B87A5C" stopOpacity={midAlpha} />
          <stop offset="100%" stopColor="#34130A" stopOpacity={shAlpha} />
        </linearGradient>
        <linearGradient id={`${uid}-forearmShade-right`} x1={rightCyl.x1} y1="0%" x2={rightCyl.x2} y2="0%">
          <stop offset="0%" stopColor="#FFF8F2" stopOpacity={hlAlpha} />
          <stop offset="44%" stopColor="#B87A5C" stopOpacity={midAlpha} />
          <stop offset="100%" stopColor="#34130A" stopOpacity={shAlpha} />
        </linearGradient>
      </defs>

      <SingleHandSvg
        side="left"
        state={hands.left}
        uid={uid}
        skinColor={skinColor}
        shirtColor={shirtColor}
        shirtSecondaryColor={shirtSecondaryColor}
        clothingStyle={clothingStyle}
        clothingPattern={clothingPattern}
        bodyType={bodyType}
        bustSize={bustSize}
        bustSeparation={bustSeparation}
        shoulderWidth={shoulderWidth}
        armMuscularity={armMuscularity}
        trapeziusSize={trapeziusSize}
        bodyPose={bodyPose}
        restPoseBlend={restPoseBlend}
        torsoYaw={torsoYaw}
        isMale={isMale}
        lightDir={lightDir}
        shadeMult={shadeMult}
        shoulderShiftX={shoulderShiftX}
        shoulderBreathY={shoulderBreathY}
        shoulderBreathScale={shoulderBreathScale}
        shoulderTilt={shoulderTilt}
      />
      <SingleHandSvg
        side="right"
        state={hands.right}
        uid={uid}
        skinColor={skinColor}
        shirtColor={shirtColor}
        shirtSecondaryColor={shirtSecondaryColor}
        clothingStyle={clothingStyle}
        clothingPattern={clothingPattern}
        bodyType={bodyType}
        bustSize={bustSize}
        bustSeparation={bustSeparation}
        shoulderWidth={shoulderWidth}
        armMuscularity={armMuscularity}
        trapeziusSize={trapeziusSize}
        bodyPose={bodyPose}
        restPoseBlend={restPoseBlend}
        torsoYaw={torsoYaw}
        isMale={isMale}
        lightDir={lightDir}
        shadeMult={shadeMult}
        shoulderShiftX={shoulderShiftX}
        shoulderBreathY={shoulderBreathY}
        shoulderBreathScale={shoulderBreathScale}
        shoulderTilt={shoulderTilt}
      />
    </g>
  );
};

const MemoizedHandGestures = React.memo(HandGestures);
export default MemoizedHandGestures;

/**
 * Layer-3 Foreground Thumb Overlay (rendered AFTER AvatarInteractiveProp in Face.tsx).
 * Uses the EXACT SAME wrist transform, clampedWristWave, skin color, and gradient IDs
 * as SingleHandSvg so the front thumb ("dedão à frente") wraps cleanly in front of the
 * burger or chocolate box with ZERO duplication (the thumb is omitted from Layer 1).
 */
const HandForegroundOverlayComponent: React.FC<HandGesturesProps> = ({
  uid,
  hands,
  skinColor,
  clothingStyle,
  bodyType,
  bustSize,
  bustSeparation,
  shoulderWidth,
  armMuscularity = 0,
  trapeziusSize = 0,
  bodyPose = 'relaxed' as BodyPose,
  restPoseBlend,
  torsoYaw = 0,
  isMale,
  shadeMult,
  shoulderShiftX = 0,
  shoulderBreathY = 0,
  shoulderBreathScale = 1,
  shoulderTilt = 0,
}) => {
  const state = hands.right;
  if (
    state.opacity <= 0.02 ||
    (state.handMode !== 'cupped-side' && state.handMode !== 'cupped-tray')
  ) {
    return null;
  }

  const genderScaleX = isMale ? 1.19 : 0.94;
  const genderScaleY = isMale ? 1.17 : 0.96;
  const sx = state.scale * genderScaleX;
  const sy = state.scale * genderScaleY;

  const clampedYaw = clamp(torsoYaw, -1, 1);
  const localWrist = inverseTransformTorsoPoint(
    state.x,
    state.y,
    shoulderShiftX,
    shoulderBreathY,
    shoulderBreathScale,
    shoulderTilt
  );
  const arm = computeArmIK(
    'right',
    isMale,
    localWrist.x,
    localWrist.y,
    true,
    0,
    0,
    bodyType,
    bustSize,
    clampedYaw,
    bustSeparation,
    shoulderWidth,
    bodyPose,
    restPoseBlend,
    clothingStyle,
    armMuscularity,
    trapeziusSize
  );
  const worldElbow = transformTorsoPoint(
    arm.ex,
    arm.ey,
    shoulderShiftX,
    shoulderBreathY,
    shoulderBreathScale,
    shoulderTilt
  );

  const forearmDx = state.x - worldElbow.x;
  const forearmDy = state.y - worldElbow.y;
  const forearmLen = Math.hypot(forearmDx, forearmDy);
  const forearmAngleDeg = forearmLen > 2 ? (Math.atan2(forearmDx, -forearmDy) * 180) / Math.PI : state.rotate;
  const rawWorldHandAngle = state.rotate + state.wristWave;
  let wristDeviation = rawWorldHandAngle - forearmAngleDeg;
  while (wristDeviation > 180) wristDeviation -= 360;
  while (wristDeviation < -180) wristDeviation += 360;
  const clampedDeviation = clamp(wristDeviation, -46, 46);
  const clampedWristWave = forearmAngleDeg + clampedDeviation - state.rotate;

  const sm = clamp(shadeMult, 0.55, 1.45);
  const rimOutline = `rgba(68, 28, 16, ${clamp(0.26 * sm, 0.16, 0.36).toFixed(3)})`;
  const creaseStroke = `rgba(68, 28, 16, ${clamp(0.32 * sm, 0.20, 0.44).toFixed(3)})`;
  const softCreaseStroke = `rgba(74, 32, 20, ${clamp(0.22 * sm, 0.14, 0.32).toFixed(3)})`;
  const nailFill = 'rgba(255, 245, 240, 0.52)';
  const nailRim = 'rgba(90, 42, 30, 0.26)';
  const ridgeHighlight = 'rgba(255, 250, 245, 0.28)';
  const propContactShadow = `rgba(26, 10, 6, ${clamp(0.28 * sm, 0.18, 0.38).toFixed(3)})`;
  const gradId = `${uid}-handShade-right`;
  const fingerGradId = `${uid}-fingerCyl-right`;
  const palmVolId = `${uid}-palmVol-right`;

  return (
    <g pointerEvents="none">
      <g
        transform={`translate(${state.x.toFixed(2)} ${state.y.toFixed(2)}) rotate(${state.rotate.toFixed(2)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)})`}
      >
        <g transform={`rotate(${clampedWristWave.toFixed(2)} 0 0)`}>
          {state.handMode === 'cupped-side' ? (
            /* ==========================================================================
               LAYER 3 — BURGER FRONT THUMB ("DEDÃO À FRENTE") + FRONT CUP LIP:
               Exact wrist-aligned horizontal space (+X = up, -Y = left, +Y = right).
               Single sculpted radial thumb emerging seamlessly from the front thenar pad
               and sweeping up-and-left IN FRONT OF the bottom bun & deli paper!
               ========================================================================== */
            <g>
              {/* Soft contact shadow cast by the front thumb onto the bottom bun & deli paper */}
              <path
                d="M 1.2,-2.2 C 5.8,-6.0 10.6,-11.5 14.8,-17.8 C 17.4,-21.8 19.6,-25.6 17.6,-29.2 C 15.2,-32.4 10.6,-30.8 7.6,-26.6 C 4.2,-21.8 0.8,-16.8 -3.6,-12.0 Z"
                transform="translate(-1.8 -1.2)"
                fill={propContactShadow}
              />

              {/* Seamless front lower-palm cup lip & thenar eminence blending directly into wrist */}
              <path
                d="M -8.6,1.6 C -10.8,-6.5 -10.8,-17.5 -8.8,-27.2 C -7.8,-31.8 -5.4,-33.5 -3.6,-31.2 C -4.6,-23.5 -4.4,-14.8 -2.8,-8.8 C -0.4,-4.2 3.8,-2.2 8.2,0.4 Q 0,3.2 -8.6,1.6 Z"
                fill={skinColor}
              />
              <path
                d="M -8.6,1.6 C -10.8,-6.5 -10.8,-17.5 -8.8,-27.2 C -7.8,-31.8 -5.4,-33.5 -3.6,-31.2 C -4.6,-23.5 -4.4,-14.8 -2.8,-8.8 C -0.4,-4.2 3.8,-2.2 8.2,0.4 Q 0,3.2 -8.6,1.6 Z"
                fill={`url(#${palmVolId})`}
                opacity="0.72"
              />
              <path
                d="M -8.6,1.6 C -10.8,-6.5 -10.8,-17.5 -8.8,-27.2"
                stroke={rimOutline}
                strokeWidth="0.72"
                strokeLinecap="round"
                fill="none"
              />

              {/* Single sculpted anatomical THUMB ("dedão") gripping IN FRONT of the burger */}
              <path
                d="M -4.2,-1.2 C 0.2,-3.2 5.4,-2.4 9.2,-6.8 C 12.6,-10.8 15.6,-16.2 18.8,-22.2 C 21.0,-26.4 19.6,-30.6 15.8,-30.6 C 12.0,-30.6 8.4,-26.6 5.2,-21.4 C 2.0,-16.2 -0.8,-12.0 -5.2,-9.4 C -7.4,-8.0 -7.2,-2.2 -4.2,-1.2 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.70"
                strokeLinejoin="round"
              />
              <path
                d="M -4.2,-1.2 C 0.2,-3.2 5.4,-2.4 9.2,-6.8 C 12.6,-10.8 15.6,-16.2 18.8,-22.2 C 21.0,-26.4 19.6,-30.6 15.8,-30.6 C 12.0,-30.6 8.4,-26.6 5.2,-21.4 C 2.0,-16.2 -0.8,-12.0 -5.2,-9.4 C -7.4,-8.0 -7.2,-2.2 -4.2,-1.2 Z"
                fill={`url(#${fingerGradId})`}
                opacity="0.76"
              />
              <path
                d="M -4.2,-1.2 C 0.2,-3.2 5.4,-2.4 9.2,-6.8 C 12.6,-10.8 15.6,-16.2 18.8,-22.2 C 21.0,-26.4 19.6,-30.6 15.8,-30.6 C 12.0,-30.6 8.4,-26.6 5.2,-21.4 C 2.0,-16.2 -0.8,-12.0 -5.2,-9.4 C -7.4,-8.0 -7.2,-2.2 -4.2,-1.2 Z"
                fill={`url(#${gradId})`}
                opacity="0.45"
              />

              {/* Cylindrical top-edge specular ridge highlight along the thumb */}
              <path
                d="M 4.5,-6.2 C 8.8,-10.2 12.5,-15.8 15.6,-21.6"
                stroke={ridgeHighlight}
                strokeWidth="1.45"
                strokeLinecap="round"
                fill="none"
              />
              {/* Anatomical thumb IP (interphalangeal) knuckle crease & thenar fold */}
              <path
                d="M 9.2,-17.8 Q 11.4,-19.5 14.0,-19.2"
                stroke={creaseStroke}
                strokeWidth="0.88"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M -2.2,-7.6 Q 1.6,-9.8 5.2,-11.2"
                stroke={softCreaseStroke}
                strokeWidth="0.78"
                strokeLinecap="round"
                fill="none"
              />
              {/* Sculpted 3/4 thumbnail resting naturally on the outer-upper side of the thumb tip */}
              <ellipse
                cx="17.2"
                cy="-26.2"
                rx="1.85"
                ry="2.65"
                transform="rotate(-32 17.2 -26.2)"
                fill={nailFill}
                stroke={nailRim}
                strokeWidth="0.38"
              />
            </g>
          ) : (
            /* ==========================================================================
               LAYER 3 — CHOCOLATE BOX FRONT THUMB ("DEDÃO À FRENTE") + FRONT CUP LIP:
               Exact wrist-aligned horizontal space (+X = up, -Y = left, +Y = right).
               Single sculpted radial thumb pressing cleanly against the FRONT burgundy
               velvet wall (below the top gold rim so all 9 bonbons remain 100% visible!).
               ========================================================================== */
            <g>
              {/* Soft contact shadow cast by the front thumb onto the burgundy box wall */}
              <path
                d="M 0.2,-3.2 C 3.8,-6.8 7.2,-12.2 10.0,-18.0 C 11.6,-21.6 12.8,-25.2 10.8,-28.2 C 8.6,-30.8 4.6,-29.0 2.4,-24.8 C 0.2,-20.4 -2.0,-15.6 -5.2,-11.4 Z"
                transform="translate(-1.5 -1.0)"
                fill={propContactShadow}
              />

              {/* Seamless front lower-palm cradle lip blending continuously into the wrist */}
              <path
                d="M -8.8,1.8 C -10.8,-7.8 -10.6,-20.5 -8.4,-32.5 C -7.4,-37.0 -4.8,-38.2 -3.4,-35.6 C -4.4,-26.5 -4.4,-16.5 -3.0,-9.8 C -0.8,-4.8 3.6,-2.4 8.4,0.4 Q 0,3.4 -8.8,1.8 Z"
                fill={skinColor}
              />
              <path
                d="M -8.8,1.8 C -10.8,-7.8 -10.6,-20.5 -8.4,-32.5 C -7.4,-37.0 -4.8,-38.2 -3.4,-35.6 C -4.4,-26.5 -4.4,-16.5 -3.0,-9.8 C -0.8,-4.8 3.6,-2.4 8.4,0.4 Q 0,3.4 -8.8,1.8 Z"
                fill={`url(#${palmVolId})`}
                opacity="0.72"
              />
              <path
                d="M -8.8,1.8 C -10.8,-7.8 -10.6,-20.5 -8.4,-32.5"
                stroke={rimOutline}
                strokeWidth="0.72"
                strokeLinecap="round"
                fill="none"
              />

              {/* Single sculpted anatomical THUMB ("dedão") steadying the FRONT burgundy wall of the box */}
              <path
                d="M -4.6,-1.6 C -0.6,-3.8 3.8,-3.6 6.8,-7.8 C 9.2,-11.4 11.0,-16.8 12.4,-22.2 C 13.6,-26.2 11.6,-29.8 8.4,-29.2 C 5.0,-28.6 2.2,-24.6 0.2,-19.6 C -1.8,-14.6 -3.2,-11.2 -6.2,-8.8 C -8.0,-7.4 -7.4,-2.4 -4.6,-1.6 Z"
                fill={skinColor}
                stroke={rimOutline}
                strokeWidth="0.70"
                strokeLinejoin="round"
              />
              <path
                d="M -4.6,-1.6 C -0.6,-3.8 3.8,-3.6 6.8,-7.8 C 9.2,-11.4 11.0,-16.8 12.4,-22.2 C 13.6,-26.2 11.6,-29.8 8.4,-29.2 C 5.0,-28.6 2.2,-24.6 0.2,-19.6 C -1.8,-14.6 -3.2,-11.2 -6.2,-8.8 C -8.0,-7.4 -7.4,-2.4 -4.6,-1.6 Z"
                fill={`url(#${fingerGradId})`}
                opacity="0.76"
              />
              <path
                d="M -4.6,-1.6 C -0.6,-3.8 3.8,-3.6 6.8,-7.8 C 9.2,-11.4 11.0,-16.8 12.4,-22.2 C 13.6,-26.2 11.6,-29.8 8.4,-29.2 C 5.0,-28.6 2.2,-24.6 0.2,-19.6 C -1.8,-14.6 -3.2,-11.2 -6.2,-8.8 C -8.0,-7.4 -7.4,-2.4 -4.6,-1.6 Z"
                fill={`url(#${gradId})`}
                opacity="0.45"
              />

              {/* Cylindrical upper highlight & anatomical IP knuckle crease */}
              <path
                d="M 2.6,-6.8 C 5.8,-10.8 8.2,-16.0 10.0,-21.2"
                stroke={ridgeHighlight}
                strokeWidth="1.4"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 4.4,-17.8 Q 6.4,-19.2 8.8,-18.8"
                stroke={creaseStroke}
                strokeWidth="0.86"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M -2.6,-7.8 Q 0.8,-9.8 3.8,-11.0"
                stroke={softCreaseStroke}
                strokeWidth="0.76"
                strokeLinecap="round"
                fill="none"
              />
              {/* Sculpted 3/4 thumbnail along the upper-distal edge of the thumb tip */}
              <ellipse
                cx="10.8"
                cy="-25.4"
                rx="1.75"
                ry="2.55"
                transform="rotate(-22 10.8 -25.4)"
                fill={nailFill}
                stroke={nailRim}
                strokeWidth="0.38"
              />
            </g>
          )}
        </g>
      </g>
    </g>
  );
};

export const HandForegroundOverlay = React.memo(HandForegroundOverlayComponent);

