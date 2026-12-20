import React, { useState, useEffect, useRef, useId, useMemo } from 'react';
import { getSynchronizedLipSyncSample } from '../utils/streamingAudioPlayer';
import {
  AgentStatus,
  Sentiment,
  AvatarConfig,
  HairStyle,
  FaceShape,
  EyeShape,
  EyebrowShape,
  NoseShape,
  EarShape,
  EarSize,
  EarringStyle,
  FacialHairStyle,
  EyelashStyle,
  GlabellaCreaseStyle,
  LightDirection,
  SkinTexture,
  BeautyMarkStyle,
  ClothingStyle,
  ClothingPattern,
  ClothingAccessory,
  BodyType,
  BodyPose,
  LegPose,
  PersonalityMode,
} from '../types';
import { lerp } from '../utils';
import TorsoClothing, {
  BreathChannels,
  DEFAULT_BREATH_CHANNELS,
  DEFAULT_REST_POSE_BLEND,
  RestPoseBlend,
  getBodyMetrics,
  getPoseBaseTilt,
  getPoseBaseYaw,
  getRestPoseTargetBlend,
  getRestWristAnchor,
  transformTorsoPoint,
} from './TorsoClothing';
import {
  DEFAULT_LEG_POSE_STATE,
  LegPoseState,
  getTargetLegPoseState,
  lerpLegPoseState,
} from './LowerBodyLegs';
import HandGestures, {
  HandForegroundOverlay,
  HandsRenderState,
  REST_HANDS_STATE,
  GestureChoreographyKind,
  SingleHandState,
  HandArticulation,
  GESTURE_SHOWCASE_ORDER,
  createRelaxedArticulation,
  cloneArticulation,
} from './HandGestures';
import AvatarInteractiveProp from './AvatarInteractiveProp';
import StudioChair from './StudioChair';

interface FaceProps {
  status: AgentStatus;
  sentiment: Sentiment;
  analyserRef?: React.RefObject<AnalyserNode | null>;
  outputAudioContextRef?: React.RefObject<AudioContext | null>;
  config: AvatarConfig;
  mouseTarget?: { x: number; y: number };
  mouseTargetRef?: React.RefObject<{ x: number; y: number }>;
  isCameraOn: boolean;
  size?: number;
  framing?: 'full' | 'thighs' | 'waist' | 'bust' | 'portrait';
  cameraHeight?: number;
  stageMaxHeightScale?: number;
  className?: string;
  headYawOverride?: number | null;
  headPitchOverride?: number | null;
  bodyYawOverride?: number | null;
  microExpressionTrigger?: number;
  exaggeratedExprTrigger?: number;
  forcedMannerism?: { kind: MicroExpressionKind; seq: number } | null;
  handGestureTrigger?: number;
  danceTrigger?: number;
  latestContextText?: string;
  showTeethPreview?: boolean;
}

interface MouthState {
  width: number;
  open: number;
  upperLipThickness: number;
  lowerLipThickness: number;
  cornerCurve: number;
  vibration: number;
  lipContact: number;
}

interface ExpressionWeights {
  happy: number;
  angry: number;
  sad: number;
  surprised: number;
  doubtful: number;
}

interface MicroExpressionChannels {
  mouthQuirkX: number;
  mouthQuirkY: number;
  mouthCornerL: number;
  mouthCornerR: number;
  mouthWidthDelta: number;
  mouthOpenDelta: number;
  lipPress: number;
  poutAmount: number;
  tongueOut: number;
  laughBounce: number;
  lipBite: number;
  cheekPuff: number;
  noseTwitch: number;
  noseShiftX: number;
  nostrilFlare: number;
  noseScrunch: number;
  leftLidDelta: number;
  rightLidDelta: number;
  leftLowerSquint: number;
  rightLowerSquint: number;
  leftBrowY: number;
  rightBrowY: number;
  leftBrowTilt: number;
  rightBrowTilt: number;
  gazeX: number;
  gazeY: number;
  headTiltDelta: number;
  headYawDelta: number;
  headPitchDelta: number;
  eyeSquintBoost: number;
}

export type MicroExpressionKind =
  | 'warm_smirk'
  | 'nose_scrunch'
  | 'curious_brow'
  | 'thoughtful_pout'
  | 'listening_squint'
  | 'side_glance'
  | 'soft_wink_smile'
  | 'nostril_breath'
  | 'lip_press'
  | 'wry_mouth_shift'
  | 'nose_wiggle'
  | 'brow_flash'
  | 'lip_bite'
  | 'cheeky_wink_smile'
  | 'puffed_cheeks_pout'
  | 'flirty_smirk_brow'
  | 'big_laugh'
  | 'wide_gasp_tongue'
  | 'exaggerated_pout'
  | 'playful_tongue'
  | 'dramatic_thinking_pout'
  | 'eye_roll_skeptic'
  | 'shocked_blink_gasp'
  | 'smug_chuckle'
  | 'emphatic_brow_nod'
  | 'disbelief_headshake';

export const EXAGGERATED_EXPR_SHOWCASE_ORDER: { kind: MicroExpressionKind; label: string }[] = [
  { kind: 'lip_bite', label: 'Morder o lábio (brincalhão)' },
  { kind: 'big_laugh', label: 'Risada / Gargalhada (dentes + língua)' },
  { kind: 'smug_chuckle', label: 'Sorriso irônico + aceno confiante' },
  { kind: 'eye_roll_skeptic', label: 'Revirar de olhos cético (Debate)' },
  { kind: 'disbelief_headshake', label: 'Balançar cabeça em descrença' },
  { kind: 'shocked_blink_gasp', label: 'Espanto com piscada dupla' },
  { kind: 'emphatic_brow_nod', label: 'Ênfase jornalística + aceno firme' },
  { kind: 'cheeky_wink_smile', label: 'Piscadinha sapeca + sorriso aberto' },
  { kind: 'puffed_cheeks_pout', label: 'Bochechas infladas + biquinho fofo' },
  { kind: 'flirty_smirk_brow', label: 'Sobrancelha levantada + sorrisinho malandro' },
  { kind: 'wide_gasp_tongue', label: 'Boca bem aberta (espanto + língua)' },
  { kind: 'exaggerated_pout', label: 'Bico / Biquinho brincalhão' },
  { kind: 'playful_tongue', label: 'Careta com língua de fora' },
  { kind: 'dramatic_thinking_pout', label: 'Bico pensativo exagerado' },
];

const ZERO_MICRO_CHANNELS: MicroExpressionChannels = {
  mouthQuirkX: 0,
  mouthQuirkY: 0,
  mouthCornerL: 0,
  mouthCornerR: 0,
  mouthWidthDelta: 0,
  mouthOpenDelta: 0,
  lipPress: 0,
  poutAmount: 0,
  tongueOut: 0,
  laughBounce: 0,
  lipBite: 0,
  cheekPuff: 0,
  noseTwitch: 0,
  noseShiftX: 0,
  nostrilFlare: 0,
  noseScrunch: 0,
  leftLidDelta: 0,
  rightLidDelta: 0,
  leftLowerSquint: 0,
  rightLowerSquint: 0,
  leftBrowY: 0,
  rightBrowY: 0,
  leftBrowTilt: 0,
  rightBrowTilt: 0,
  gazeX: 0,
  gazeY: 0,
  headTiltDelta: 0,
  headYawDelta: 0,
  headPitchDelta: 0,
  eyeSquintBoost: 0,
};

interface EyeGeometry {
  p0: [number, number];
  p3: [number, number];
  up1: [number, number];
  up2: [number, number];
  lo1: [number, number];
  lo2: [number, number];
  size: { w: number; h: number };
  scleraV: number;
  irisRadiusRatio: number;
}

const LERP_FACTOR = 0.22;
const HEAD_LERP_FACTOR = 0.1;
const HEAD_YAW_LERP_FACTOR = 0.085;
const HEAD_PITCH_LERP_FACTOR = 0.085;
const MAX_HEAD_YAW = 45;
const MAX_HEAD_PITCH = 45;
const EYELID_REST_LERP_FACTOR = 0.18;
const PUPIL_LERP_FACTOR = 0.18;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const getHexLuminance = (hex: string): number => {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return 0.72;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return 0.72;
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

// Static organic freckle constellation across nose bridge & upper cheeks (zero per-frame allocation)
const FRECKLE_POINTS: ReadonlyArray<{ x: number; y: number; r: number; o: number }> = [
  // Nose bridge freckles
  { x: 144.2, y: 180.5, r: 1.05, o: 0.46 },
  { x: 147.8, y: 183.4, r: 0.85, o: 0.38 },
  { x: 151.4, y: 179.6, r: 1.15, o: 0.50 },
  { x: 154.9, y: 183.8, r: 0.90, o: 0.40 },
  { x: 149.2, y: 186.6, r: 0.75, o: 0.34 },
  { x: 153.2, y: 188.0, r: 0.95, o: 0.42 },
  { x: 145.6, y: 188.2, r: 0.80, o: 0.35 },
  // Left upper cheek freckles
  { x: 132.5, y: 181.2, r: 1.25, o: 0.52 },
  { x: 127.4, y: 185.0, r: 0.95, o: 0.44 },
  { x: 122.1, y: 182.8, r: 1.35, o: 0.54 },
  { x: 117.5, y: 187.4, r: 1.05, o: 0.45 },
  { x: 112.4, y: 184.6, r: 0.90, o: 0.36 },
  { x: 108.2, y: 189.8, r: 1.15, o: 0.38 },
  { x: 125.0, y: 191.5, r: 1.20, o: 0.48 },
  { x: 131.2, y: 193.6, r: 0.85, o: 0.36 },
  { x: 119.6, y: 195.8, r: 1.00, o: 0.40 },
  { x: 114.2, y: 192.4, r: 0.80, o: 0.32 },
  { x: 105.6, y: 195.0, r: 0.85, o: 0.28 },
  { x: 135.8, y: 188.6, r: 0.90, o: 0.40 },
  { x: 128.8, y: 198.2, r: 0.75, o: 0.30 },
  // Right upper cheek freckles (naturally asymmetric)
  { x: 166.8, y: 182.0, r: 1.20, o: 0.50 },
  { x: 172.2, y: 184.4, r: 1.00, o: 0.46 },
  { x: 177.4, y: 181.6, r: 1.30, o: 0.52 },
  { x: 182.8, y: 186.8, r: 1.10, o: 0.44 },
  { x: 187.6, y: 184.0, r: 0.85, o: 0.35 },
  { x: 191.8, y: 190.2, r: 1.05, o: 0.36 },
  { x: 174.6, y: 191.8, r: 1.25, o: 0.48 },
  { x: 168.4, y: 194.2, r: 0.85, o: 0.38 },
  { x: 180.6, y: 194.8, r: 0.95, o: 0.40 },
  { x: 186.0, y: 192.8, r: 0.80, o: 0.31 },
  { x: 194.2, y: 195.6, r: 0.80, o: 0.26 },
  { x: 163.8, y: 189.0, r: 0.90, o: 0.39 },
  { x: 171.6, y: 198.6, r: 0.75, o: 0.29 },
  // Subtle forehead & temple sun specks
  { x: 121.0, y: 112.4, r: 0.85, o: 0.24 },
  { x: 176.5, y: 115.2, r: 0.90, o: 0.25 },
  { x: 164.2, y: 108.6, r: 0.75, o: 0.22 },
];

const smoothstep = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const gauss = (y: number, center: number, sigma: number) => {
  const d = (y - center) / sigma;
  return Math.exp(-0.5 * d * d);
};

// Sculpt any frontal face contour with cheekbone/chin morphs and genuine 3D yaw (±45°) + vertical pitch (±45°) volumetric silhouette
function deformFacePoint(
  px: number,
  py: number,
  sinY: number,
  cosY: number,
  sinP = 0,
  cosP = 1,
  cheekAdj = 0,
  chinAdj = 0,
  jawAdj = 0
): [number, number] {
  const absSin = Math.abs(sinY);
  const absSinP = Math.abs(sinP);
  if (
    absSin < 0.001 &&
    absSinP < 0.001 &&
    Math.abs(cheekAdj) < 0.001 &&
    Math.abs(chinAdj) < 0.001 &&
    Math.abs(jawAdj) < 0.001
  ) {
    return [px, py];
  }

  let nx = px;
  let ny = py;

  // 1. User anatomical face sculpting: Cheekbone/Cheek fullness, Chin size & Sculpted Jawline (applied cleanly in frontal & rotated views)
  const rawDx = px - 150;
  const rawU = clamp(rawDx / 58, -1.25, 1.25);
  const absRawU = Math.abs(rawU);

  if (Math.abs(cheekAdj) > 0.001) {
    const cheekBand = gauss(py, 185, 25);
    const cheekSideWeight = smoothstep(0.16, 0.86, absRawU);
    nx += Math.sign(rawDx) * cheekSideWeight * cheekBand * cheekAdj * 10.5;
    ny -= cheekBand * cheekSideWeight * cheekAdj * 1.4;
  }

  if (Math.abs(chinAdj) > 0.001) {
    const chinVertBand = smoothstep(222, 272, py);
    const chinCenterWeight = 1 - smoothstep(0.38, 1.0, absRawU) * 0.45;
    ny += chinVertBand * chinCenterWeight * chinAdj * 10.5;
    const chinWidthBand = smoothstep(232, 272, py);
    nx += Math.sign(rawDx) * smoothstep(0.08, 0.78, absRawU) * chinWidthBand * chinAdj * 5.2;
  }

  if (Math.abs(jawAdj) > 0.001) {
    // Balanced sculpted gonial angle (mandibular corner) + crisp lower-jaw definition without anvil-like lateral flare
    const gonialBand = gauss(py, 232, 22);
    const gonialSideWeight = smoothstep(0.36, 0.92, absRawU);
    nx += Math.sign(rawDx) * gonialSideWeight * gonialBand * jawAdj * 6.0;
    ny += gonialSideWeight * gonialBand * jawAdj * 2.1;

    const buccalBand = gauss(py, 198, 15);
    const buccalSideWeight = smoothstep(0.52, 0.96, absRawU);
    nx -= Math.sign(rawDx) * buccalSideWeight * buccalBand * jawAdj * 2.4;

    const lowerChinSquareBand = smoothstep(245, 276, py);
    const chinSideWeight = smoothstep(0.14, 0.68, absRawU);
    nx += Math.sign(rawDx) * chinSideWeight * lowerChinSquareBand * jawAdj * 3.4;
  }

  // 2. Horizontal 3/4 Yaw Volumetric Silhouette (±45°)
  if (absSin >= 0.001) {
    const dir = sinY >= 0 ? 1 : -1;
    const dx = nx - 150;
    const u = clamp(dx / 58, -1.25, 1.25);
    const sideProd = u * dir; // >0 on FAR turning-away side, <0 on NEAR camera-facing side
    const farFactor = smoothstep(0.15, 0.92, sideProd);
    const nearFactor = smoothstep(0.15, 0.92, -sideProd);

    // Subtle cranial horizontal foreshortening
    nx = 150 + dx * (1 - (1 - cosY) * 0.14);

    // Far side 3/4 silhouette: brow ridge -> orbital/temple dip -> projecting cheekbone -> soft cheek transition -> forward-projecting maxilla & jawline
    const browRidge = gauss(py, 104, 16) * 2.4;
    const templeDip = gauss(py, 134, 17) * -6.0;
    const cheekboneBulge = gauss(py, 176, 22) * (12.6 + cheekAdj * 5.2);
    const subMalarHollow = gauss(py, 204, 16) * -2.6;
    const farJawProjection = gauss(py, 248, 22) * (4.2 + chinAdj * 1.8);
    nx += dir * absSin * farFactor * (browRidge + templeDip + cheekboneBulge + subMalarHollow + farJawProjection);
    ny += absSin * farFactor * (gauss(py, 174, 22) * -2.2 + gauss(py, 240, 24) * -1.4);

    // Near side 3/4 mandibular jaw angle & cheek plane sweeping cleanly toward ear without flattening jaw
    const nearJawFullness = gauss(py, 212, 28) * 3.8 + gauss(py, 232, 18) * jawAdj * 3.8 + gauss(py, 148, 32) * 2.2;
    nx -= dir * absSin * nearFactor * nearJawFullness;
    ny += absSin * nearFactor * gauss(py, 226, 26) * 1.3;

    // Forward Z-projection of facial midline, maxilla (mouth/upper jaw), and sculpted mandible/chin along turn direction
    const jawCenterWeight = 1 - smoothstep(0.32, 1.08, Math.abs(u)) * 0.42;
    const maxillaBand = gauss(py, 224, 24);
    const chinBand = smoothstep(198, 268, py);
    const foreheadBand = gauss(py, 92, 28) * 0.28;
    nx += sinY * ((chinBand * (24.0 + chinAdj * 6.5) + maxillaBand * 8.0) * jawCenterWeight + foreheadBand * 9.5);
    ny += absSin * chinBand * jawCenterWeight * 1.4;
  }

  // 3. Vertical ±45° Pitch Spherical Foreshortening (sinP > 0 looking UP, sinP < 0 looking DOWN)
  if (absSinP >= 0.001) {
    const foreheadTopBand = smoothstep(155, 76, py);
    const lowerJawBand = smoothstep(188, 274, py);

    // Spherical vertical foreshortening around head center y = 165
    ny = 165 + (ny - 165) * (1 - (1 - cosP) * 0.20);

    if (sinP > 0) {
      // Looking UP: forehead recedes & compresses downward; chin/jawline lifts cleanly upward exposing neck
      ny += sinP * foreheadTopBand * 16.5;
      nx = 150 + (nx - 150) * (1 - sinP * foreheadTopBand * 0.075);
      ny -= sinP * lowerJawBand * 18.5;
    } else {
      // Looking DOWN: forehead expands prominently toward viewer; chin & jaw tuck downward & taper softly
      const downP = -sinP;
      ny -= downP * foreheadTopBand * 9.0;
      nx = 150 + (nx - 150) * (1 + downP * foreheadTopBand * 0.06);
      ny += downP * lowerJawBand * 12.0;
      nx = 150 + (nx - 150) * (1 - downP * lowerJawBand * 0.085);
    }
  }

  return [nx, ny];
}

type ParsedFaceSeg = { cmd: string; pts: number[] };
const parsedFacePathCache = new Map<string, ParsedFaceSeg[]>();
const deformedFacePathCache = new Map<string, string>();
const MAX_DEFORM_CACHE = 256;

function getParsedFacePath(path: string): ParsedFaceSeg[] {
  const cached = parsedFacePathCache.get(path);
  if (cached) return cached;
  const tokens = path.match(/[a-zA-Z]|-?\d*\.?\d+/g);
  const segs: ParsedFaceSeg[] = [];
  if (tokens) {
    let i = 0;
    while (i < tokens.length) {
      const tok = tokens[i];
      if (/^[a-zA-Z]$/.test(tok)) {
        const pts: number[] = [];
        i++;
        if (tok !== 'Z' && tok !== 'z') {
          while (i + 1 < tokens.length && !/^[a-zA-Z]$/.test(tokens[i])) {
            pts.push(parseFloat(tokens[i]), parseFloat(tokens[i + 1]));
            i += 2;
          }
        }
        segs.push({ cmd: tok, pts });
      } else {
        i++;
      }
    }
  }
  if (parsedFacePathCache.size > 128) parsedFacePathCache.clear();
  parsedFacePathCache.set(path, segs);
  return segs;
}

function deformFacePath(
  path: string,
  sinY: number,
  cosY: number,
  sinP = 0,
  cosP = 1,
  cheekAdj = 0,
  chinAdj = 0,
  jawAdj = 0
): string {
  if (
    Math.abs(sinY) < 0.001 &&
    Math.abs(sinP) < 0.001 &&
    Math.abs(cheekAdj) < 0.001 &&
    Math.abs(chinAdj) < 0.001 &&
    Math.abs(jawAdj) < 0.001
  ) {
    return path;
  }

  const cacheKey = `${path}|${Math.round(sinY * 400)}|${Math.round(sinP * 400)}|${Math.round(cheekAdj * 100)}|${Math.round(chinAdj * 100)}|${Math.round(jawAdj * 100)}`;
  const cachedOut = deformedFacePathCache.get(cacheKey);
  if (cachedOut !== undefined) return cachedOut;

  const segs = getParsedFacePath(path);
  if (segs.length === 0) return path;

  const out: string[] = [];
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s];
    out.push(seg.cmd);
    const pts = seg.pts;
    for (let i = 0; i < pts.length; i += 2) {
      const [nx, ny] = deformFacePoint(pts[i], pts[i + 1], sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);
      out.push(`${nx.toFixed(2)},${ny.toFixed(2)}`);
    }
  }
  const result = out.join(' ');
  if (deformedFacePathCache.size >= MAX_DEFORM_CACHE) {
    deformedFacePathCache.clear();
  }
  deformedFacePathCache.set(cacheKey, result);
  return result;
}

const defaultSideburns =
  " M95,80 C 78,118, 78,154, 93,182 L 101,182 C 93,154, 93,118, 102,80 Z M205,80 C 222,118, 222,154, 207,182 L 199,182 C 207,154, 207,118, 198,80 Z";

// Delicate tapered side wisps for airy, soft female framing
const softSideWisps =
  " M96,88 C 88,114, 86,144, 90,174 C 93,152, 95,124, 101,94 Z M204,88 C 212,114, 214,144, 210,174 C 207,152, 205,124, 199,94 Z";

interface HairStyleDef {
  back: string;
  front: string;
  foreheadWisps?: string;
  shadows?: string;
  highlights: string;
  swayFactor: number;
  wispSwayFactor?: number;
}

const hairStyles: Record<HairStyle, HairStyleDef> = {
  'default': {
    back: "M96,82 C 68,144, 68,230, 88,268 C 106,274, 130,278, 150,276 C 170,278, 194,274, 212,268 C 232,230, 232,144, 204,82 C 190,48, 110,48, 96,82 Z",
    front: "M150,72 C 122,72, 98,84, 88,112 C 98,94, 122,84, 150,83 C 178,84, 202,94, 212,112 C 202,84, 178,72, 150,72 Z" + softSideWisps,
    foreheadWisps: "M144,76 C 134,88, 122,98, 110,104 C 120,94, 130,85, 138,75 Z M158,76 C 168,89, 180,98, 191,105 C 181,95, 171,86, 163,75 Z",
    shadows: "M94,132 C 88,176, 90,218, 98,254 M206,132 C 212,176, 210,218, 202,254",
    highlights: "M118,75 Q 150,65, 182,75 M98,136 C 94,174, 96,210, 102,242 M202,136 C 206,174, 204,210, 198,242",
    swayFactor: 1.0,
    wispSwayFactor: 1.35,
  },
  'side-part': {
    // Open, natural, airy parted hair sweeping cleanly outside eyebrows and eyes with tapered cheekbone layers
    back: "M88,82 C 66,144, 65,222, 82,264 C 102,272, 126,276, 150,274 C 174,276, 198,272, 218,264 C 235,222, 234,144, 212,82 C 196,49, 104,49, 88,82 Z",
    front:
      "M148,71 C 122,70, 96,81, 84,108 C 75,134, 74,174, 80,226 C 81,234, 84,242, 87,246 C 88,224, 86,184, 88,148 C 90,118, 101,95, 124,84 C 134,79, 142,76, 148,78 Z " +
      "M148,71 C 176,70, 204,81, 216,108 C 225,134, 226,174, 220,226 C 219,234, 216,242, 213,246 C 212,224, 214,184, 212,148 C 210,118, 199,95, 176,84 C 166,79, 156,76, 148,78 Z",
    foreheadWisps:
      "M147,75 C 134,84, 118,96, 106,109 C 115,96, 128,85, 141,76 Z " +
      "M151,75 C 166,84, 182,96, 194,108 C 184,96, 171,85, 157,76 Z " +
      "M98,96 C 90,112, 86,132, 88,154 C 91,134, 94,116, 102,100 Z " +
      "M202,96 C 210,112, 214,132, 212,154 C 209,134, 206,116, 198,100 Z",
    shadows: "M84,126 C 79,164, 80,202, 85,236 M216,126 C 221,164, 220,202, 215,236",
    highlights: "M142,77 C 122,82, 103,95, 92,118 M156,77 C 176,82, 197,95, 208,118 M87,144 C 84,176, 85,208, 89,232 M213,144 C 216,176, 215,208, 211,232",
    swayFactor: 1.08,
    wispSwayFactor: 1.5,
  },
  'curtain-bangs': {
    // Soft airy curtain bangs sweeping gracefully from center part past the temples with lively forehead flow
    back: "M88,82 C 66,144, 64,234, 82,282 C 104,289, 128,292, 150,289 C 172,292, 196,289, 218,282 C 236,234, 234,144, 212,82 C 196,49, 104,49, 88,82 Z",
    front:
      "M150,70 C 122,71, 96,84, 84,112 C 76,144, 76,192, 82,248 C 85,254, 89,254, 91,246 C 88,200, 88,154, 92,120 C 98,96, 120,83, 150,80 Z " +
      "M150,70 C 178,71, 204,84, 216,112 C 224,144, 224,192, 218,248 C 215,254, 211,254, 209,246 C 212,200, 212,154, 208,120 C 202,96, 180,83, 150,80 Z",
    foreheadWisps:
      "M149,75 C 134,85, 114,99, 98,121 C 109,105, 124,93, 141,83 C 145,80, 148,79, 149,75 Z " +
      "M151,75 C 166,85, 186,99, 202,121 C 191,105, 176,93, 159,83 C 155,80, 152,79, 151,75 Z " +
      "M143,78 C 131,90, 118,103, 108,113 C 117,100, 128,89, 138,79 Z " +
      "M157,78 C 169,90, 182,103, 192,113 C 183,100, 172,89, 162,79 Z",
    shadows: "M84,132 C 80,176, 81,218, 86,262 M216,132 C 220,176, 219,218, 214,262",
    highlights: "M144,77 C 124,84, 106,99, 95,122 M156,77 C 176,84, 194,99, 205,122 M88,156 C 85,192, 86,226, 90,256 M212,156 C 215,192, 214,226, 210,256",
    swayFactor: 1.22,
    wispSwayFactor: 1.7,
  },
  'side-swept': {
    // Romantic wispy diagonal side-swept bangs with natural separated locks falling lightly over forehead
    back: "M88,82 C 66,142, 65,228, 84,274 C 106,282, 128,284, 150,282 C 172,284, 194,282, 216,274 C 235,228, 234,142, 212,82 C 196,48, 104,48, 88,82 Z",
    front:
      "M120,74 C 102,80, 88,96, 82,122 C 76,154, 78,200, 86,246 C 89,250, 92,248, 93,240 C 89,198, 88,156, 92,124 C 96,102, 106,88, 122,82 Z " +
      "M120,74 C 154,68, 192,78, 212,106 C 224,134, 224,186, 216,244 C 213,250, 209,248, 208,240 C 212,194, 212,148, 206,118 C 194,92, 162,82, 122,82 Z",
    foreheadWisps:
      "M124,78 C 148,84, 174,94, 198,113 C 174,101, 148,93, 122,86 Z " +
      "M136,78 C 158,86, 180,99, 194,116 C 176,104, 154,94, 132,85 Z " +
      "M118,82 C 106,92, 96,104, 90,118 C 98,105, 108,94, 120,86 Z " +
      "M158,81 C 174,90, 188,101, 202,115 C 188,104, 172,94, 154,85 Z",
    shadows: "M84,136 C 80,174, 82,212, 88,244 M215,132 C 219,172, 218,210, 212,244",
    highlights: "M128,78 C 154,82, 180,92, 200,110 M92,138 C 88,172, 90,204, 94,234 M210,136 C 214,172, 212,206, 208,236",
    swayFactor: 1.2,
    wispSwayFactor: 1.85,
  },
  'layered-wisps': {
    // Light, feathered layered cut with soft wispy tendrils dancing lightly across the forehead
    back: "M90,82 C 70,136, 68,208, 86,254 C 102,262, 126,266, 150,264 C 174,266, 198,262, 214,254 C 232,208, 230,136, 210,82 C 194,50, 106,50, 90,82 Z",
    front:
      "M150,71 C 122,71, 98,83, 86,110 C 78,136, 78,174, 86,218 C 89,224, 93,222, 93,214 C 89,176, 89,140, 94,116 C 101,94, 122,82, 150,80 Z " +
      "M150,71 C 178,71, 202,83, 214,110 C 222,136, 222,174, 214,218 C 211,224, 207,222, 207,214 C 211,176, 211,140, 206,116 C 199,94, 178,82, 150,80 Z",
    foreheadWisps:
      "M136,77 C 128,90, 120,101, 113,110 C 122,100, 130,89, 141,78 Z " +
      "M150,76 C 148,90, 144,102, 138,111 C 146,101, 152,90, 155,77 Z " +
      "M164,77 C 172,90, 180,101, 187,110 C 178,100, 170,89, 159,78 Z " +
      "M116,84 C 106,96, 98,108, 93,120 C 101,108, 109,97, 120,86 Z " +
      "M184,84 C 194,96, 202,108, 207,120 C 199,108, 191,97, 180,86 Z",
    shadows: "M86,128 C 82,162, 84,192, 90,220 M214,128 C 218,162, 216,192, 210,220",
    highlights: "M120,76 Q 150,67, 180,76 M92,136 C 89,164, 90,188, 94,210 M208,136 C 211,164, 210,188, 206,210",
    swayFactor: 1.25,
    wispSwayFactor: 2.0,
  },
  'swept-back': {
    back: "M100,80 C 60,118, 240,118, 200,80 C 222,46, 78,46, 100,80 Z",
    front: "M100,85 C 130,65, 170,65, 200,85 C 204,142, 192,152, 186,144 L 186,90 C 170,80, 130,80, 114,90 L 114,144 C 108,152, 96,142, 100,85 Z" + defaultSideburns,
    shadows: "M120,90 C 120,118, 120,144, 120,168 M150,84 C 150,110, 150,136, 150,160 M180,90 C 180,118, 180,144, 180,168",
    highlights: "M112,83 C 122,74, 132,74, 142,83 M158,83 C 168,74, 178,74, 188,83",
    swayFactor: 0.35,
    wispSwayFactor: 0.4,
  },
  'bob': {
    // Sleek, light French bob tucked neatly behind the ears and curving gently around the jaw
    back: "M94,86 C 72,154, 76,222, 104,244 C 122,250, 178,250, 196,244 C 224,222, 228,154, 206,86 C 194,54, 106,54, 94,86 Z",
    front:
      "M148,72 C 120,73, 98,86, 88,116 C 84,132, 83,146, 86,162 C 89,154, 92,140, 96,120 C 103,97, 123,84, 148,80 Z " +
      "M148,72 C 176,73, 202,86, 212,116 C 216,132, 217,146, 214,162 C 211,154, 208,140, 204,120 C 197,97, 175,84, 148,80 Z",
    foreheadWisps: "M145,76 C 132,87, 118,98, 107,108 C 117,97, 129,86, 140,77 Z M153,77 C 166,87, 180,98, 190,108 C 180,97, 168,86, 158,78 Z",
    shadows: "M94,108 C 90,124, 88,138, 88,152 M206,108 C 210,124, 212,138, 212,152",
    highlights: "M118,80 Q 150,70, 182,80 M92,112 C 89,126, 88,140, 89,152 M208,112 C 211,126, 212,140, 211,152",
    swayFactor: 0.85,
    wispSwayFactor: 1.45,
  },
  'spiky': {
    back: "M105,80 C 75,115, 225,115, 195,80 C 220,50, 80,50, 105,80 Z",
    front: "M90,85 L115,50 L130,78 L150,40 L170,78 L185,50 L210,85 C 180,80, 120,80, 90,85 Z",
    shadows: "M120,65 L 128,75 M140,55 L 148,70 M160,65 L 168,75 M180,60 L 185,75",
    highlights: "M115,55 L120,70 M150,45 L150,65 M185,55 L180,70 M100,80 L108,65 M198,80 L190,65",
    swayFactor: 0.28,
    wispSwayFactor: 0.3,
  },
  'ponytail': {
    back: "M98,84 C 74,116, 226,116, 202,84 C 212,54, 88,54, 98,84 Z M130,188 C 110,262, 190,262, 170,188 Q 150,178, 130,188 Z",
    front: "M100,86 C 122,71, 178,71, 200,86 C 188,78, 168,75, 150,75 C 132,75, 112,78, 100,86 Z" + softSideWisps,
    foreheadWisps: "M116,82 C 107,94, 100,106, 97,118 C 103,106, 110,95, 120,84 Z M184,82 C 193,94, 200,106, 203,118 C 197,106, 190,95, 180,84 Z",
    shadows: "M142,198 C 138,218, 162,218, 158,198 M146,224 C 148,238, 152,238, 154,224",
    highlights: "M150,202 C 142,222, 158,222, 150,246 M120,80 Q 150,72, 180,80",
    swayFactor: 1.25,
    wispSwayFactor: 1.55,
  },
  'bun': {
    back: "M98,84 C 74,116, 226,116, 202,84 C 212,50, 88,50, 98,84 Z M127,64 C 122,50, 118,36, 128,28 A 36 36 0 1 1 172,28 C 182,36, 178,50, 173,64 Q 150,80, 127,64 Z",
    front: "M100,86 C 122,74, 178,74, 200,86 C 188,82, 112,82, 100,86 Z" + softSideWisps,
    foreheadWisps: "M114,83 C 106,96, 100,108, 97,120 C 103,107, 109,96, 118,85 Z M186,83 C 194,96, 200,108, 203,120 C 197,107, 191,96, 182,85 Z",
    shadows: "M132,46 C 136,36, 145,32, 150,30 C 155,32, 164,36, 168,46 M136,59 C 142,64, 158,64, 164,59",
    highlights: "M140,36 C 145,45, 155,45, 160,36 M126,55 C 136,50, 145,52, 150,57 C 155,52, 164,50, 174,55",
    swayFactor: 0.35,
    wispSwayFactor: 1.45,
  },
  'loose': {
    // Airy, natural flowing loose hair without heavy wide block ends
    back: "M90,78 C 66,144, 62,248, 78,296 C 100,304, 126,306, 150,303 C 174,306, 200,304, 222,296 C 238,248, 234,144, 210,78 C 194,46, 106,46, 90,78 Z",
    front:
      "M150,72 C 120,73, 96,86, 86,114 C 95,96, 118,84, 150,82 C 182,84, 205,96, 214,114 C 204,86, 180,73, 150,72 Z" +
      softSideWisps,
    foreheadWisps: "M142,78 C 132,90, 120,100, 109,108 C 119,98, 129,88, 138,78 Z M158,78 C 168,90, 180,100, 191,108 C 181,98, 171,88, 162,78 Z",
    shadows: "M84,136 C 78,190, 78,242, 84,284 M216,136 C 222,190, 222,242, 216,284",
    highlights: "M90,126 C 85,182, 85,232, 90,274 M210,126 C 215,182, 215,232, 210,274 M120,76 Q 150,67, 180,76",
    swayFactor: 1.25,
    wispSwayFactor: 1.6,
  },
  'bangs': {
    // Soft, feathery, airy bangs where forehead skin subtly peeks through instead of a heavy solid block
    back: "M94,82 C 74,142, 74,218, 94,248 C 114,254, 186,254, 206,248 C 226,218, 226,142, 206,82 C 188,52, 112,52, 94,82 Z",
    front:
      "M98,82 C 118,70, 182,70, 202,82 C 208,98, 210,114, 208,132 C 203,110, 196,95, 186,90 C 166,85, 134,85, 114,90 C 104,95, 97,110, 92,132 C 90,114, 92,98, 98,82 Z" +
      softSideWisps,
    foreheadWisps:
      "M112,81 C 108,94, 106,105, 108,113 C 113,104, 116,94, 120,82 Z " +
      "M125,80 C 123,94, 122,106, 125,115 C 130,105, 132,94, 134,80 Z " +
      "M140,79 C 139,94, 140,106, 143,114 C 148,105, 149,94, 150,79 Z " +
      "M154,79 C 155,94, 157,106, 161,114 C 164,105, 165,94, 164,79 Z " +
      "M169,80 C 171,94, 174,105, 179,113 C 181,104, 181,94, 178,81 Z " +
      "M183,82 C 186,94, 190,104, 195,112 C 195,103, 193,93, 189,82 Z",
    shadows: "M118,86 C 117,96, 117,104, 118,110 M148,84 C 148,94, 148,103, 149,110 M176,86 C 177,96, 178,104, 179,110",
    highlights: "M118,76 Q 150,68, 182,76 M128,88 L 128,104 M156,87 L 157,104 M182,90 L 185,104",
    swayFactor: 0.9,
    wispSwayFactor: 1.75,
  },
  'wavy-loose': {
    // Soft, airy S-waves with slenderer crown and feathered tendrils instead of bulky helmet
    back: "M88,82 C 66,128, 60,178, 70,224 C 64,254, 72,286, 90,298 C 112,304, 188,304, 210,298 C 228,286, 236,254, 230,224 C 240,178, 234,128, 212,82 C 194,50, 106,50, 88,82 Z",
    front:
      "M150,72 C 122,72, 98,84, 88,112 C 78,144, 86,184, 78,226 C 75,244, 78,258, 84,264 C 86,244, 92,208, 88,168 C 88,134, 96,102, 118,88 C 128,82, 139,79, 150,80 Z " +
      "M150,72 C 178,72, 202,84, 212,112 C 222,144, 214,184, 222,226 C 225,244, 222,258, 216,264 C 214,244, 208,208, 212,168 C 212,134, 204,102, 182,88 C 172,82, 161,79, 150,80 Z",
    foreheadWisps: "M144,77 C 132,88, 118,98, 106,110 C 118,98, 130,88, 140,78 Z M156,77 C 168,88, 182,98, 194,110 C 182,98, 170,88, 160,78 Z",
    shadows: "M84,128 C 78,166, 86,204, 80,248 M216,128 C 222,166, 214,204, 220,248",
    highlights: "M90,124 C 86,160, 92,196, 86,238 M210,124 C 214,160, 208,196, 214,238 M120,76 Q 150,67, 180,76",
    swayFactor: 1.3,
    wispSwayFactor: 1.65,
  },
  'wavy-full': {
    // Lush yet airy cascading waves with soft tapered silhouettes instead of thick solid side ribbons
    back: "M86,84 C 60,126, 56,178, 68,224 C 58,256, 68,288, 92,294 C 116,300, 184,300, 208,294 C 232,288, 242,256, 232,224 C 244,178, 240,126, 214,84 C 194,52, 106,52, 86,84 Z",
    front:
      "M150,72 C 120,72, 95,85, 84,114 C 72,150, 86,192, 74,242 C 72,258, 76,272, 84,278 C 88,252, 96,214, 90,170 C 89,136, 98,104, 120,88 C 130,82, 140,80, 150,81 Z " +
      "M150,72 C 180,72, 205,85, 216,114 C 228,150, 214,192, 226,242 C 228,258, 224,272, 216,278 C 212,252, 204,214, 210,170 C 211,136, 202,104, 180,88 C 170,82, 160,80, 150,81 Z",
    foreheadWisps: "M142,78 C 128,90, 114,102, 102,115 C 114,101, 127,90, 138,79 Z M158,78 C 172,90, 186,102, 198,115 C 186,101, 173,90, 162,79 Z",
    shadows: "M82,130 C 74,174, 86,212, 78,262 M218,130 C 226,174, 214,212, 222,262",
    highlights: "M90,128 C 84,170, 94,208, 86,252 M210,128 C 216,170, 206,208, 214,252 M122,76 Q 150,66, 178,76",
    swayFactor: 1.35,
    wispSwayFactor: 1.7,
  },
  'curly': {
    // Lighter, better-proportioned bouncy curls with delicate forehead curls
    back: "M86,88 C 64,98, 60,130, 72,148 C 56,166, 58,200, 74,218 C 62,240, 72,272, 98,278 C 116,286, 184,286, 202,278 C 228,272, 238,240, 226,218 C 242,200, 244,166, 228,148 C 240,130, 236,98, 214,88 C 204,54, 174,46, 150,52 C 126,46, 96,54, 86,88 Z",
    front: "M98,90 C 110,74, 130,72, 146,82 C 164,70, 188,74, 202,90 C 192,94, 178,90, 166,83 C 154,91, 138,91, 126,84 C 115,91, 105,94, 98,90 Z",
    foreheadWisps:
      "M116,84 C 109,94, 108,104, 114,108 C 112,102, 114,94, 120,86 Z " +
      "M140,81 C 135,92, 136,102, 143,106 C 140,100, 141,92, 145,82 Z " +
      "M166,82 C 172,92, 171,102, 165,107 C 168,100, 167,92, 161,83 Z " +
      "M186,86 C 192,96, 191,106, 185,110 C 188,103, 187,95, 181,87 Z",
    shadows: "M76,144 C 66,158, 70,176, 82,184 M74,198 C 64,212, 68,232, 82,240 M224,144 C 234,158, 230,176, 218,184 M226,198 C 236,212, 232,232, 218,240",
    highlights: "M82,120 C 76,132, 79,142, 88,144 M80,174 C 74,186, 77,198, 88,200 M218,120 C 224,132, 221,142, 212,144 M220,174 C 226,186, 223,198, 212,200 M124,68 Q 150,59, 176,68",
    swayFactor: 1.2,
    wispSwayFactor: 1.7,
  },
  'braids': {
    back: "M94,82 C 76,116, 78,162, 88,192 C 78,208, 80,226, 90,238 C 80,254, 82,274, 92,288 C 86,298, 88,310, 96,314 C 106,310, 108,296, 102,286 C 110,272, 110,252, 102,238 C 110,224, 110,206, 102,192 L 198,192 C 190,206, 190,224, 198,238 C 190,252, 190,272, 198,286 C 192,296, 194,310, 204,314 C 212,310, 214,298, 208,288 C 218,274, 220,254, 210,238 C 220,226, 222,208, 212,192 C 222,162, 224,116, 206,82 C 190,48, 110,48, 94,82 Z",
    front: "M150,74 C 122,74, 96,90, 88,122 C 98,104, 124,88, 150,84 C 176,88, 202,104, 212,122 C 204,90, 178,74, 150,74 Z",
    foreheadWisps: "M118,84 C 108,96, 101,108, 98,119 C 104,107, 111,96, 122,86 Z M182,84 C 192,96, 199,108, 202,119 C 196,107, 189,96, 178,86 Z",
    shadows: "M86,208 L 104,220 M104,226 L 86,238 M86,252 L 104,264 M104,270 L 88,282 M214,208 L 196,220 M196,226 L 214,238 M214,252 L 196,264 M196,270 L 212,282",
    highlights: "M90,198 L 100,210 M90,242 L 100,254 M210,198 L 200,210 M210,242 L 200,254 M120,76 Q 150,68, 180,76",
    swayFactor: 1.4,
    wispSwayFactor: 1.5,
  },
  'pixie': {
    back: "M96,86 C 78,118, 78,154, 92,178 C 110,164, 190,164, 208,178 C 222,154, 222,118, 204,86 C 188,52, 112,52, 96,86 Z",
    front: "M94,100 C 104,70, 148,60, 192,78 C 204,86, 208,102, 204,118 C 194,98, 166,84, 134,90 C 116,94, 104,104, 94,116 Z",
    foreheadWisps: "M122,82 C 138,88, 154,95, 168,105 C 154,97, 138,91, 120,87 Z M148,80 C 164,87, 178,96, 190,108 C 176,97, 162,89, 145,84 Z",
    shadows: "M114,82 C 134,74, 162,76, 186,88",
    highlights: "M116,74 C 140,66, 168,68, 190,82 M102,94 C 114,86, 128,84, 142,86",
    swayFactor: 0.45,
    wispSwayFactor: 1.4,
  },
  'long-straight': {
    // Sleek, silky tapered straight hair without heavy flat side blocks
    back: "M88,78 C 72,144, 68,236, 74,308 C 98,314, 126,315, 150,313 C 174,315, 202,314, 226,308 C 232,236, 228,144, 212,78 C 196,46, 104,46, 88,78 Z",
    front:
      "M150,72 C 118,74, 90,96, 82,148 C 79,188, 78,242, 82,286 C 86,292, 90,290, 91,280 C 90,236, 91,188, 93,152 C 97,112, 118,88, 150,82 Z " +
      "M150,72 C 182,74, 210,96, 218,148 C 221,188, 222,242, 218,286 C 214,292, 210,290, 209,280 C 210,236, 209,188, 207,152 C 203,112, 182,88, 150,82 Z",
    foreheadWisps: "M146,77 C 132,87, 117,98, 105,112 C 116,99, 129,88, 141,79 Z M154,77 C 168,87, 183,98, 195,112 C 184,99, 171,88, 159,79 Z",
    shadows: "M84,126 L 82,284 M216,126 L 218,284",
    highlights: "M90,118 L 89,272 M210,118 L 211,272 M122,76 Q 150,67, 178,76",
    swayFactor: 1.32,
    wispSwayFactor: 1.45,
  },
  'half-up': {
    // Graceful half-up with continuous crown-to-cheek tapered framing strands
    back: "M90,82 C 66,148, 66,252, 86,296 C 108,303, 192,303, 214,296 C 234,252, 234,148, 210,82 C 194,48, 106,48, 90,82 Z M128,64 C 130,45, 170,45, 172,64 Q 150,74, 128,64 Z",
    front:
      "M150,72 C 120,73, 94,88, 86,120 C 81,158, 83,198, 90,238 C 92,246, 96,246, 97,237 C 93,198, 92,162, 96,126 C 103,103, 124,89, 150,83 Z " +
      "M150,72 C 180,73, 206,88, 214,120 C 219,158, 217,198, 210,238 C 208,246, 204,246, 203,237 C 207,198, 208,162, 204,126 C 197,103, 176,89, 150,83 Z",
    foreheadWisps: "M142,78 C 130,90, 117,100, 106,112 C 117,100, 128,89, 138,79 Z M158,78 C 170,90, 183,100, 194,112 C 183,100, 172,89, 162,79 Z",
    shadows: "M88,120 C 84,162, 86,204, 91,236 M212,120 C 216,162, 214,204, 209,236",
    highlights: "M134,54 Q 150,48, 166,54 M124,77 Q 150,69, 176,77 M91,130 C 88,168, 90,204, 94,232 M209,130 C 212,168, 210,204, 206,232",
    swayFactor: 1.2,
    wispSwayFactor: 1.6,
  },
  // === Masculine Hairstyles ===
  'fade-short': {
    // Clean modern tapered fade with neat cropped crown and crisp masculine temple line
    back: "M96,88 C 86,112, 86,138, 93,156 L 207,156 C 214,138, 214,112, 204,88 C 194,54, 106,54, 96,88 Z",
    front:
      "M94,114 C 94,90, 106,66, 150,62 C 194,66, 206,90, 206,114 C 204,128, 201,138, 198,144 C 196,126, 197,108, 191,95 C 180,82, 120,82, 109,95 C 103,108, 104,126, 102,144 C 99,138, 96,128, 94,114 Z",
    foreheadWisps: "M116,85 C 122,90, 128,92, 134,88 M152,83 C 160,88, 168,89, 175,85",
    shadows: "M108,74 C 132,68, 168,68, 192,74 M98,108 L 101,134 M202,108 L 199,134",
    highlights: "M120,70 Q 150,62, 180,70 M126,77 Q 150,71, 174,77",
    swayFactor: 0.18,
    wispSwayFactor: 0.25,
  },
  'undercut': {
    // Sharp closely-cropped sides with sculpted swept-over volume on top
    back: "M96,90 C 89,112, 89,136, 94,152 L 206,152 C 211,136, 211,112, 204,90 C 198,52, 102,52, 96,90 Z",
    front:
      "M96,112 C 94,86, 106,60, 138,54 C 174,48, 208,64, 211,94 C 208,108, 204,120, 199,136 C 197,118, 196,101, 188,91 C 168,78, 128,80, 110,94 C 103,106, 102,122, 100,136 C 98,124, 96,118, 96,112 Z",
    foreheadWisps: "M116,84 C 138,76, 164,74, 192,86 C 168,82, 142,84, 118,90 Z M136,78 C 156,74, 176,77, 194,88",
    shadows: "M114,72 C 142,63, 174,64, 198,78 M100,104 L 102,130 M200,104 L 198,130",
    highlights: "M122,64 C 148,55, 178,58, 198,74 M128,74 C 152,68, 176,71, 192,82",
    swayFactor: 0.32,
    wispSwayFactor: 0.55,
  },
  'pompadour': {
    // Classic elevated swept-back pompadour wave with rich crown lift and sharp temples
    back: "M96,86 C 86,110, 86,138, 94,154 L 206,154 C 214,138, 214,110, 204,86 C 194,42, 106,42, 96,86 Z",
    front:
      "M95,112 C 92,80, 108,46, 150,42 C 192,46, 208,80, 205,112 C 203,126, 200,138, 197,146 C 195,126, 195,104, 187,90 C 172,77, 128,77, 113,90 C 105,104, 105,126, 103,146 C 100,138, 97,126, 95,112 Z",
    foreheadWisps: "M118,80 C 136,64, 168,62, 186,78 C 168,72, 136,72, 118,84 Z",
    shadows: "M110,74 C 134,58, 166,58, 190,74 M124,62 C 144,54, 164,56, 180,66",
    highlights: "M118,58 C 140,46, 166,46, 186,60 M124,69 C 144,61, 166,61, 182,72",
    swayFactor: 0.28,
    wispSwayFactor: 0.42,
  },
  'buzz-cut': {
    // Ultra-short masculine military/athletic buzz hugging the cranial dome closely
    back: "M98,92 C 92,110, 92,130, 96,144 L 204,144 C 208,130, 208,110, 202,92 C 192,64, 108,64, 98,92 Z",
    front:
      "M97,108 C 98,84, 114,68, 150,67 C 186,68, 202,84, 203,108 C 202,120, 200,130, 198,136 C 196,120, 195,104, 189,93 C 176,82, 124,82, 111,93 C 105,104, 104,120, 102,136 C 100,130, 98,120, 97,108 Z",
    shadows: "M112,78 Q 150,72, 188,78",
    highlights: "M124,74 Q 150,69, 176,74",
    swayFactor: 0.06,
    wispSwayFactor: 0.08,
  },
  'textured-crop': {
    // Modern French textured crop with choppy forward micro-fringe and clean faded sides
    back: "M95,88 C 86,112, 86,138, 93,154 L 207,154 C 214,138, 214,112, 205,88 C 194,54, 106,54, 95,88 Z",
    front:
      "M94,112 C 94,84, 110,58, 150,56 C 190,58, 206,84, 206,112 C 204,124, 201,136, 198,142 C 196,124, 196,106, 190,94 L 181,103 L 172,91 L 160,104 L 148,92 L 136,104 L 124,92 L 114,102 C 106,96, 104,114, 102,142 C 99,136, 96,124, 94,112 Z",
    foreheadWisps:
      "M116,88 L 123,103 L 130,90 Z M138,87 L 145,104 L 152,89 Z M160,87 L 167,103 L 174,89 Z M178,89 L 185,102 L 190,92 Z",
    shadows: "M112,74 Q 150,66, 188,74 M126,84 L 128,96 M152,82 L 154,96 M174,84 L 176,96",
    highlights: "M120,68 Q 150,60, 180,68 M132,80 L 138,94 M162,80 L 166,94",
    swayFactor: 0.24,
    wispSwayFactor: 0.6,
  },
  'slick-back-man': {
    // Sleek executive slicked-back cut with clean side contour and refined gloss streaks
    back: "M94,84 C 82,114, 82,148, 93,168 L 207,168 C 218,148, 218,114, 206,84 C 196,50, 104,50, 94,84 Z",
    front:
      "M94,116 C 92,84, 110,56, 150,55 C 190,56, 208,84, 206,116 C 204,134, 200,148, 196,156 C 195,134, 196,110, 188,92 C 176,78, 124,78, 112,92 C 104,110, 105,134, 104,156 C 100,148, 96,134, 94,116 Z",
    shadows: "M116,66 C 122,74, 126,80, 128,84 M150,60 C 150,70, 150,78, 150,82 M184,66 C 178,74, 174,80, 172,84",
    highlights: "M114,72 C 126,61, 140,59, 150,62 C 160,59, 174,61, 186,72 M124,78 C 138,71, 162,71, 176,78",
    swayFactor: 0.2,
    wispSwayFactor: 0.25,
  },
  'curly-fade': {
    // Natural tight curls stacked on the crown with crisp low-fade temples
    back: "M96,90 C 86,112, 86,138, 94,152 L 206,152 C 214,138, 214,112, 204,90 C 198,48, 102,48, 96,90 Z",
    front:
      "M95,112 C 92,94, 98,74, 110,64 C 118,52, 136,48, 150,53 C 164,48, 182,52, 190,64 C 202,74, 208,94, 205,112 C 203,124, 200,134, 198,140 C 196,122, 196,104, 189,94 C 178,86, 166,92, 154,86 C 142,92, 128,86, 116,92 C 107,98, 104,116, 102,140 C 100,134, 97,124, 95,112 Z",
    foreheadWisps:
      "M114,88 C 109,95, 111,102, 118,101 C 115,96, 116,92, 120,88 Z " +
      "M136,85 C 132,93, 135,100, 142,99 C 139,94, 140,89, 144,85 Z " +
      "M160,85 C 165,93, 163,100, 156,99 C 159,94, 158,89, 154,85 Z " +
      "M180,88 C 185,95, 183,102, 176,101 C 179,96, 178,92, 174,88 Z",
    shadows: "M114,68 C 122,60, 134,62, 140,70 M154,64 C 162,58, 176,60, 182,70",
    highlights: "M118,62 C 126,56, 136,56, 142,63 M154,60 C 164,54, 176,56, 182,64 M134,74 Q 150,69, 166,74",
    swayFactor: 0.32,
    wispSwayFactor: 0.72,
  },
  'military-cut': {
    // High-and-tight military crew cut: squared crown contour, razor-clean straight hairline, ultra-short tapered sides
    back: "M99,90 C 95,108, 95,126, 98,138 L 202,138 C 205,126, 205,108, 201,90 C 194,61, 106,61, 99,90 Z",
    front:
      "M98,104 C 98,78, 108,63, 128,60 L 172,60 C 192,63, 202,78, 202,104 C 201,112, 199,120, 197,125 C 196,110, 194,95, 188,87 L 112,87 C 106,95, 104,110, 103,125 C 101,120, 99,112, 98,104 Z",
    shadows: "M110,72 L 190,72 M104,82 L 196,82 M102,94 L 103,116 M198,94 L 197,116",
    highlights: "M122,66 Q 150,63, 178,66 M126,75 Q 150,72, 174,75",
    swayFactor: 0.05,
    wispSwayFactor: 0.06,
  },
  'high-fade': {
    // Crisp skin-fade / degradê navalhado with sculpted textured volume on top and clean high-faded temples
    back: "M98,86 C 92,106, 92,124, 96,136 L 204,136 C 208,124, 208,106, 202,86 C 196,49, 104,49, 98,86 Z",
    front:
      "M98,102 C 96,76, 108,52, 134,49 C 154,46, 178,49, 194,62 C 202,72, 204,88, 202,102 C 200,111, 198,118, 196,123 C 194,107, 194,93, 185,84 C 170,76, 130,76, 115,84 C 106,93, 106,107, 104,123 C 102,118, 100,111, 98,102 Z",
    foreheadWisps:
      "M118,82 C 128,74, 146,72, 166,76 C 152,79, 134,82, 118,86 Z M158,76 C 170,74, 180,78, 188,85 C 178,84, 168,81, 158,79 Z",
    shadows: "M112,68 C 136,59, 168,59, 190,70 M116,78 C 138,72, 164,72, 184,79",
    highlights: "M120,58 C 142,50, 168,51, 186,62 M126,68 C 146,61, 166,62, 180,70",
    swayFactor: 0.22,
    wispSwayFactor: 0.36,
  },
  'soft-mohawk': {
    // Modern soft mohawk / moicano suave: tapered sleek sides rising into a feathered, textured central crest
    back: "M99,88 C 93,108, 93,128, 97,140 L 203,140 C 207,128, 207,108, 201,88 C 192,40, 108,40, 99,88 Z",
    front:
      "M98,108 C 96,86, 104,68, 118,61 L 125,49 L 135,54 L 144,38 L 154,48 L 164,39 L 172,53 L 182,58 C 196,67, 204,86, 202,108 C 200,118, 198,126, 196,132 C 194,114, 193,96, 186,86 C 172,78, 128,78, 114,86 C 107,96, 106,114, 104,132 C 102,126, 100,118, 98,108 Z",
    foreheadWisps:
      "M128,78 L 136,62 L 143,78 Z M143,76 L 151,56 L 159,76 Z M158,78 L 167,62 L 174,80 Z",
    shadows: "M130,58 L 138,76 M150,48 L 152,74 M168,58 L 162,76 M103,96 L 105,120 M197,96 L 195,120",
    highlights: "M136,52 L 142,70 M150,44 L 154,68 M164,52 L 160,70",
    swayFactor: 0.30,
    wispSwayFactor: 0.52,
  },
  'wolf-cut': {
    // Layered shaggy wolf cut: textured crown volume, choppy curtain/shag bangs, wispy cheek layers & feathered nape flow
    back:
      "M90,82 C 74,116, 70,164, 78,208 L 88,224 L 96,206 L 104,230 L 116,214 L 184,214 L 196,230 L 204,206 L 212,224 L 222,208 C 230,164, 226,116, 210,82 C 196,44, 104,44, 90,82 Z",
    front:
      "M88,118 C 84,82, 104,50, 150,48 C 196,50, 216,82, 212,118 C 214,142, 210,168, 200,186 C 202,162, 202,132, 195,108 L 188,128 L 182,102 L 170,118 L 158,96 L 146,118 L 134,96 L 122,118 L 112,102 L 106,128 C 98,132, 98,162, 100,186 C 90,168, 86,142, 88,118 Z",
    foreheadWisps:
      "M106,96 C 102,114, 104,132, 110,144 C 110,126, 112,110, 118,98 Z " +
      "M120,88 C 122,104, 128,116, 134,122 C 132,108, 132,96, 138,88 Z " +
      "M162,88 C 168,96, 168,108, 166,122 C 172,116, 178,104, 180,88 Z " +
      "M194,96 C 198,114, 196,132, 190,144 C 190,126, 188,110, 182,98 Z",
    shadows:
      "M106,68 C 126,56, 174,56, 194,68 M96,112 C 92,138, 94,164, 98,184 M204,112 C 208,138, 206,164, 202,184 M136,78 L 142,104 M164,78 L 158,104",
    highlights:
      "M116,60 C 138,50, 162,50, 184,60 M112,84 C 124,74, 140,74, 148,88 M152,88 C 160,74, 176,74, 188,84 M94,132 C 92,150, 95,166, 99,176 M206,132 C 208,150, 205,166, 201,176",
    swayFactor: 0.52,
    wispSwayFactor: 0.85,
  },
  'gel-slick-back': {
    // Glossy combed-back wet-gel look: sleek tight sides, sculpted rearward crown lift & crisp comb-line highlights
    back: "M96,84 C 86,112, 86,144, 94,162 L 206,162 C 214,144, 214,112, 204,84 C 194,45, 106,45, 96,84 Z",
    front:
      "M95,112 C 93,78, 108,50, 150,48 C 192,50, 207,78, 205,112 C 203,128, 200,140, 197,148 C 196,126, 196,102, 187,86 C 172,72, 128,72, 113,86 C 104,102, 104,126, 103,148 C 100,140, 97,128, 95,112 Z",
    shadows:
      "M114,82 C 118,68, 126,58, 134,53 M132,78 C 135,64, 140,55, 145,51 M150,76 C 150,62, 150,54, 150,50 M168,78 C 165,64, 160,55, 155,51 M186,82 C 182,68, 174,58, 166,53",
    highlights:
      "M110,76 C 118,60, 134,52, 150,54 C 166,52, 182,60, 190,76 M120,80 C 134,68, 166,68, 180,80 M126,64 C 140,56, 160,56, 174,64 M102,102 C 103,116, 103,128, 102,138 M198,102 C 197,116, 197,128, 198,138",
    swayFactor: 0.12,
    wispSwayFactor: 0.14,
  },
};

const maleDefaultHair: HairStyleDef = {
  back: "M100,80 C 60,118, 240,118, 200,80 C 222,46, 78,46, 100,80 Z",
  front: "M100,80 C 120,75, 180,75, 200,80 C 180,85, 120,85, 100,80 Z",
  shadows: "",
  highlights: "M120,74 Q 150,66, 180,74",
  swayFactor: 0.25,
  wispSwayFactor: 0.3,
};

const shavedSidesPath =
  "M95,85 C 75,150, 75,220, 95,250 L 115, 250 C 95, 200, 95, 120, 115, 85 Z M205,85 C 225,150, 225,220, 205,250 L 185, 250 C 205, 200, 205, 120, 185, 85 Z";
const maleSquareFacePath =
  "M92,110 C 85,146, 86,192, 94,228 C 100,253, 118,274, 139,278 Q 150,280, 161,278 C 182,274, 200,253, 206,228 C 214,192, 215,146, 208,110 C 192,73, 108,73, 92,110 Z";
const maleOvalFacePath = "M90,110 C 74,178, 88,290, 150,290 C 212,290, 226,178, 210,110 C 190,70, 110,70, 90,110 Z";
const maleJawlinePath = "M97,232 C 103,254, 119,272, 139,276 M203,232 C 197,254, 181,272, 161,276";

const facePaths: Record<FaceShape, string> = {
  'delicate-oval':
    "M96,114 C 87,148, 88,186, 98,216 C 108,244, 129,270, 150,271 C 171,270, 192,244, 202,216 C 212,186, 213,148, 204,114 C 190,76, 110,76, 96,114 Z",
  'soft-v':
    "M94,112 C 86,144, 88,180, 100,212 C 112,242, 134,271, 150,273 C 166,271, 188,242, 200,212 C 212,180, 214,144, 206,112 C 191,75, 109,75, 94,112 Z",
  pear:
    "M95,112 C 86,144, 82,184, 90,214 C 98,242, 126,273, 150,274 C 174,273, 202,242, 210,214 C 218,184, 214,144, 205,112 C 192,76, 108,76, 95,112 Z",
  oval:
    "M92,115 C 82,150, 82,188, 92,216 C 101,242, 124,274, 150,275 C 176,274, 199,242, 208,216 C 218,188, 218,150, 208,115 C 192,74, 108,74, 92,115 Z",
  heart:
    "M92,106 C 79,144, 86,185, 100,216 C 112,244, 132,272, 150,274 C 168,272, 188,244, 200,216 C 214,185, 221,144, 208,106 C 190,74, 110,74, 92,106 Z",
  round:
    "M88,116 C 75,154, 77,202, 94,236 C 108,262, 128,276, 150,276 C 172,276, 192,262, 206,236 C 223,202, 225,154, 212,116 C 196,74, 104,74, 88,116 Z",
  diamond:
    "M98,108 C 86,136, 79,168, 88,198 C 96,230, 128,271, 150,273 C 172,271, 204,230, 212,198 C 221,168, 214,136, 202,108 C 188,74, 112,74, 98,108 Z",
  square:
    "M94,112 C 87,146, 88,190, 96,225 C 103,249, 122,270, 140,273 Q 150,275, 160,273 C 178,270, 197,249, 204,225 C 212,190, 213,146, 206,112 C 191,74, 109,74, 94,112 Z",
};

// Ear anchor X (left side) and cheek-ear separation curve tuned per face shape
const faceEarAnchors: Record<FaceShape, { earX: number; leftLine: string; rightLine: string }> = {
  'delicate-oval': {
    earX: 92,
    leftLine: "M90.5,157 C 89.5,172, 91,187, 94.5,200",
    rightLine: "M209.5,157 C 210.5,172, 209,187, 205.5,200",
  },
  'soft-v': {
    earX: 92,
    leftLine: "M90,157 C 89.5,172, 91.5,187, 95.5,200",
    rightLine: "M210,157 C 210.5,172, 208.5,187, 204.5,200",
  },
  pear: {
    earX: 90,
    leftLine: "M86.5,157 C 85,173, 86,188, 89.5,202",
    rightLine: "M213.5,157 C 215,173, 214,188, 210.5,202",
  },
  oval: {
    earX: 89,
    leftLine: "M85.5,157 C 84.5,173, 86,188, 89.5,202",
    rightLine: "M214.5,157 C 215.5,173, 214,188, 210.5,202",
  },
  heart: {
    earX: 89,
    leftLine: "M86,157 C 86,172, 88.5,188, 93,201",
    rightLine: "M214,157 C 214,172, 211.5,188, 207,201",
  },
  round: {
    earX: 86,
    leftLine: "M81.5,157 C 80,174, 81.5,190, 85.5,203",
    rightLine: "M218.5,157 C 220,174, 218.5,190, 214.5,203",
  },
  diamond: {
    earX: 88,
    leftLine: "M84.5,157 C 83.5,172, 85.5,188, 90,201",
    rightLine: "M215.5,157 C 216.5,172, 214.5,188, 210,201",
  },
  square: {
    earX: 93,
    leftLine: "M92,157 C 91,173, 92,188, 94,202",
    rightLine: "M208,157 C 209,173, 208,188, 206,202",
  },
};

const facialHairPaths: Record<Exclude<FacialHairStyle, 'none'>, string> = {
  'light-stubble':
    "M84,204 C 96,216, 110,225, 122,232 C 127,236, 134,244, 150,245 C 166,244, 173,236, 178,232 C 190,225, 204,216, 216,204 L 218,298 L 82,298 Z",
  unshaven:
    "M82,182 C 94,200, 108,214, 122,222 C 130,226, 138,221, 150,221 C 162,221, 170,226, 178,222 C 192,214, 206,200, 218,182 L 220,302 L 80,302 Z",
  stubble:
    "M84,196 C 98,212, 112,222, 124,227 C 134,225, 142,223, 150,223 C 158,223, 166,225, 176,227 C 188,222, 202,212, 216,196 L 218,300 L 82,300 Z",
  'short-boxed':
    "M86,190 C 98,208, 111,218, 123,225 C 131,226, 140,224, 150,224 C 160,224, 169,226, 177,225 C 189,218, 202,208, 214,190 L 215,302 L 85,302 Z",
  'boxed-beard':
    "M85,180 L 96,206 C 106,218, 117,223, 126,224 C 134,221, 142,220, 150,220 C 158,220, 166,221, 174,224 C 183,223, 194,218, 204,206 L 215,180 L 217,306 L 83,306 Z",
  goatee:
    "M133,245 C 141,259, 159,259, 167,245 L 165,289 Q 150,300, 135,289 Z M124,224 Q 150,214, 176,224 Q 171,231, 150,227 Q 129,231, 124,224 Z",
  'van-dyke':
    "M136,247 Q 150,255, 164,247 L 159,288 Q 150,301, 141,288 Z",
  anchor:
    "M92,232 C 102,254, 118,269, 136,274 L 143,254 L 145,244 Q 150,242, 155,244 L 157,254 L 164,274 C 182,269, 198,254, 208,232 L 212,246 C 200,270, 180,287, 150,296 C 120,287, 100,270, 88,246 Z",
  mustache:
    "M120,227 C 128,215, 141,214, 150,218 C 159,214, 172,215, 180,227 C 174,233, 161,229, 150,226 C 139,229, 126,233, 120,227 Z",
  'chin-strap':
    "M85,186 L 94,186 C 98,216, 108,242, 124,257 C 134,264, 142,267, 150,267 C 158,267, 166,264, 176,257 C 192,242, 202,216, 206,186 L 215,186 L 216,304 L 84,304 Z",
  beard:
    "M84,176 C 96,200, 108,216, 122,223 C 132,226, 140,222, 150,222 C 160,222, 168,226, 178,223 C 192,216, 204,200, 216,176 L 218,306 L 82,306 Z",
  lumberjack:
    "M82,168 C 94,196, 106,214, 121,222 C 131,225, 140,221, 150,221 C 160,221, 169,225, 179,222 C 194,214, 206,196, 218,168 L 219,264 C 215,286, 184,306, 150,315 C 116,306, 85,286, 81,264 Z",
};

const facialHairMustachePaths = {
  'light-stubble': "M127,223 Q 150,217, 173,223 Q 168,227, 150,225 Q 132,227, 127,223 Z",
  unshaven: "M124,224 Q 138,216, 150,218 Q 162,216, 176,224 Q 169,230, 150,226 Q 131,230, 124,224 Z",
  boxed: "M123,225 C 133,215, 143,215, 150,219 C 157,215, 167,215, 177,225 C 171,231, 160,228, 150,226 C 140,228, 129,231, 123,225 Z",
  vanDyke: "M119,226 C 127,215, 140,214, 150,219 C 160,214, 173,215, 181,226 C 176,232, 163,227, 150,225 C 137,227, 124,232, 119,226 Z",
  anchor: "M125,224 Q 139,216, 150,219 Q 161,216, 175,224 Q 168,229, 150,225 Q 132,229, 125,224 Z",
  soulPatch: "M144,244 Q 150,242, 156,244 L 154,255 Q 150,258, 146,255 Z",
};

// Exact parametric upper & lower Bezier curves for every eye shape so the eyelid and eye clip match seamlessly
const eyeGeometries: Record<EyeShape, EyeGeometry> = {
  round: {
    p0: [0, 0],
    p3: [40, 0],
    up1: [12, -15],
    up2: [28, -15],
    lo1: [12, 14],
    lo2: [28, 14],
    size: { w: 40, h: 27 },
    scleraV: 11.2,
    irisRadiusRatio: 0.235,
  },
  almond: {
    p0: [0, 0],
    p3: [46, 0],
    up1: [14, -12.5],
    up2: [32, -12.5],
    lo1: [14, 11.5],
    lo2: [32, 11.5],
    size: { w: 46, h: 22 },
    scleraV: 9.2,
    irisRadiusRatio: 0.215,
  },
  narrow: {
    p0: [0, 0],
    p3: [46, 0],
    up1: [14, -8.5],
    up2: [32, -8.5],
    lo1: [14, 7.8],
    lo2: [32, 7.8],
    size: { w: 46, h: 15 },
    scleraV: 6.4,
    irisRadiusRatio: 0.17,
  },
  cat: {
    p0: [-1, -3.5],
    p3: [46, 2],
    up1: [14, -13],
    up2: [32, -10.5],
    lo1: [14, 10],
    lo2: [32, 11.5],
    size: { w: 46, h: 20 },
    scleraV: 8.8,
    irisRadiusRatio: 0.21,
  },
  wide: {
    p0: [-1, 0],
    p3: [45, 0],
    up1: [13, -17],
    up2: [31, -17],
    lo1: [13, 15.5],
    lo2: [31, 15.5],
    size: { w: 44, h: 30 },
    scleraV: 12.6,
    irisRadiusRatio: 0.255,
  },
  hooded: {
    p0: [0, 1.5],
    p3: [46, 0],
    up1: [14, -9.8],
    up2: [33, -9.2],
    lo1: [14, 10.5],
    lo2: [32, 10],
    size: { w: 46, h: 18 },
    scleraV: 7.8,
    irisRadiusRatio: 0.195,
  },
};

const eyebrowPaths: Record<EyebrowShape, string> = {
  arched: "M0,5 C 15,-10 35,-10 45,5 L 43,8 C 35,-6 15,-8 2,7 Z",
  straight: "M0,1 L 45,2 L 45,7.5 L 0,6 Z",
  rounded: "M0,10 C 10,-2 35,-2 45,10 L 43,7 C 35,-5 10,-5 2,7 Z",
  thick: "M0,5 C 14,-7 34,-7 46,4 L 44,10 C 34,-1 14,-1 2,10 Z",
  'bold-male': "M-2,2.5 C 14,-7.5 34,-7.5 47,2 L 46,11.5 C 34,3 14,3 0,11.5 Z",
  'soft-angled': "M0,7 C 14,-5 24,-9 45,2 L 44,5.5 C 25,-4 15,-1 2,9.5 Z",
  thin: "M0,5 C 15,-8 35,-8 45,4 L 44,6 C 35,-5 15,-6 1,6.5 Z",
};

// Fuller, thicker, lower-set masculine eyebrow geometry with stronger brow-ridge density
const maleEyebrowPaths: Record<EyebrowShape, string> = {
  arched: "M-1,3.5 C 14,-9.5 34,-9.5 46,3.5 L 44.5,10.2 C 34,-1.5 14,-2.5 1,10.2 Z",
  straight: "M-2,-0.5 C 14,-2 32,-1.5 47,1.2 L 46,10.2 C 32,8 14,7.8 -1,8.8 Z",
  rounded: "M-1,6 C 12,-6 34,-6 46,6 L 44.5,11.8 C 34,1.2 12,1.2 0.5,11.8 Z",
  thick: "M-2,2.5 C 14,-8.2 35,-8.2 47,2.2 L 45.5,11.6 C 35,2.2 14,2.2 0,11.4 Z",
  'bold-male': "M-2.5,1 C 14,-9.5 35,-9 48,1.5 L 46.5,12.8 C 35,3.8 14,3.8 -0.5,12.5 Z",
  'soft-angled': "M-1.5,4.5 C 14,-6.8 25,-10 46.5,1.2 L 45,9.2 C 26,-1 15,1.6 1,11.2 Z",
  thin: "M-1,3.8 C 14,-7.8 34,-7.8 46,3.2 L 44.5,8.2 C 34,-2 14,-2.8 0.5,8.6 Z",
};

const Face: React.FC<FaceProps> = ({
  status,
  sentiment,
  analyserRef,
  outputAudioContextRef,
  config,
  mouseTarget,
  mouseTargetRef,
  isCameraOn,
  size = 300,
  framing = 'waist',
  cameraHeight,
  stageMaxHeightScale,
  className = '',
  headYawOverride = null,
  headPitchOverride = null,
  bodyYawOverride = null,
  microExpressionTrigger = 0,
  exaggeratedExprTrigger = 0,
  forcedMannerism = null,
  handGestureTrigger = 0,
  danceTrigger = 0,
  latestContextText = '',
  showTeethPreview = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const isMale = config.gender === 'male';

  const activeEye = eyeGeometries[config.eyeShape] || eyeGeometries.almond;
  const eyeSize = activeEye.size;

  const irisScaleFactor = isMale ? 0.92 : 1.0;
  const irisRadius = eyeSize.w * activeEye.irisRadiusRatio * irisScaleFactor;
  const pupilRadius = irisRadius * 0.42;

  const maxPupilY = Math.max(0.8, activeEye.scleraV * 0.45);
  const maxPupilX = Math.max(3.5, eyeSize.w * 0.16);

  const restLipBase = (() => {
    switch (config.mouthShape) {
      case 'thin':
        return { width: 43, upper: 3.9, lower: 5.2, curve: -0.6, cupidBoost: 1.0 };
      case 'smile':
        return { width: 49, upper: 5.5, lower: 7.5, curve: -4.8, cupidBoost: 1.02 };
      case 'full':
        return { width: 46, upper: 7.2, lower: 10.2, curve: -1.5, cupidBoost: 1.06 };
      case 'cupid':
        return { width: 45, upper: 6.2, lower: 8.2, curve: -1.8, cupidBoost: 1.32 };
      case 'wide-smile':
        return { width: 54, upper: 5.4, lower: 7.4, curve: -6.2, cupidBoost: 1.0 };
      case 'heart':
        return { width: 40, upper: 6.8, lower: 8.8, curve: -2.4, cupidBoost: 1.38 };
      case 'petite':
        return { width: 38, upper: 4.8, lower: 6.4, curve: -2.0, cupidBoost: 1.1 };
      case 'soft-pout':
        return { width: 43, upper: 6.1, lower: 10.6, curve: -0.9, cupidBoost: 1.12 };
      default:
        return { width: 46, upper: 5.6, lower: 7.8, curve: -1.0, cupidBoost: 1.0 };
    }
  })();

  // Single batched animation frame state (replaces 22 separate per-frame setState calls with 1 atomic commit)
  const [animFrame, setAnimFrame] = useState(() => ({
    bodySeq: 0,
    headTilt: 0,
    headYaw: 0,
    headPitch: 0,
    headNodY: 0,
    hairSway: 0,
    wispSway: 0,
    shoulderBreathY: 0,
    shoulderBreathScale: 1,
    shoulderShiftX: 0,
    shoulderTilt: 0,
    torsoYaw: 0,
    breathState: { ...DEFAULT_BREATH_CHANNELS } as BreathChannels,
    restPoseBlend: { ...DEFAULT_REST_POSE_BLEND } as RestPoseBlend,
    legPoseState: { ...DEFAULT_LEG_POSE_STATE } as LegPoseState,
    eyeLidPos: 0.68,
    pupilPos: { x: 0, y: 0 },
    eyeTilt: 0,
    eyebrowVPos: 0,
    eyebrowTilt: 0,
    mouthState: {
      width: restLipBase.width,
      open: 0.22,
      upperLipThickness: restLipBase.upper,
      lowerLipThickness: restLipBase.lower,
      cornerCurve: restLipBase.curve,
      vibration: 0,
      lipContact: 0.18,
    } as MouthState,
    mouthQuirk: { x: 0, y: 0 },
    noseTwitch: 0,
    microExpr: { ...ZERO_MICRO_CHANNELS } as MicroExpressionChannels,
    handsState: {
      left: { ...REST_HANDS_STATE.left, fingers: cloneArticulation(REST_HANDS_STATE.left.fingers) },
      right: { ...REST_HANDS_STATE.right, fingers: cloneArticulation(REST_HANDS_STATE.right.fingers) },
    } as HandsRenderState,
    exprWeights: {
      happy: 0,
      angry: 0,
      sad: 0,
      surprised: 0,
      doubtful: 0,
    } as ExpressionWeights,
    speechDynamics: {
      energy: 0,
      stress: 0,
      brightness: 0,
    },
  }));

  const {
    bodySeq,
    headTilt,
    headYaw,
    headPitch,
    headNodY,
    hairSway,
    wispSway,
    shoulderBreathY,
    shoulderBreathScale,
    shoulderShiftX,
    shoulderTilt,
    torsoYaw,
    breathState,
    eyeLidPos,
    pupilPos,
    eyeTilt,
    eyebrowVPos,
    eyebrowTilt,
    mouthState,
    mouthQuirk,
    noseTwitch,
    microExpr,
    handsState,
    restPoseBlend,
    legPoseState,
    exprWeights,
    speechDynamics,
  } = animFrame;

  // Caches head-follow props passed into <TorsoClothing> between 24fps body ticks so React.memo skips 8,600+ lines on pure 60fps lip-sync frames
  const cachedTorsoHeadPropsRef = useRef<{
    seq: number;
    faceShapeKey: string;
    facePath: string;
    relHeadToNeckX: number;
    relHeadToNeckY: number;
    headTilt: number;
    headNodY: number;
    sinY: number;
    sinP: number;
    pitchDownT: number;
    pitchUpT: number;
    chinDeltaY: number;
    neckCastShiftX: number;
    neckCastShiftY: number;
  } | null>(null);

  const smoothAnimRef = useRef({
    eyebrowVPos: 0,
    eyebrowTilt: 0,
    eyeTilt: 0,
    headNodY: 0,
    shoulderBreathY: 0,
    shoulderBreathScale: 1,
    shoulderShiftX: 0,
    shoulderTilt: 0,
    torsoYaw: 0,
    pupilX: 0,
    pupilY: 0,
  });

  // Keep latest status, sentiment, camera, pupil bounds, mouseTarget, micro-expression & hand gesture configs in refs
  // so the animation RAF loop NEVER tears down or restarts mid-speech
  const statusRef = useRef(status);
  statusRef.current = status;

  const sentimentRef = useRef(sentiment);
  sentimentRef.current = sentiment;

  const isCameraOnRef = useRef(isCameraOn);
  isCameraOnRef.current = isCameraOn;

  const maxPupilRef = useRef({ x: maxPupilX, y: maxPupilY });
  maxPupilRef.current.x = maxPupilX;
  maxPupilRef.current.y = maxPupilY;

  const mousePropRef = useRef(mouseTarget ?? { x: 0, y: 0 });
  if (mouseTarget) {
    mousePropRef.current = mouseTarget;
  }

  const microConfigRef = useRef({
    enabled: config.microExpressionsEnabled !== false,
    intensity: clamp(config.microExpressionsIntensity ?? 0.65, 0, 1),
  });
  microConfigRef.current = {
    enabled: config.microExpressionsEnabled !== false,
    intensity: clamp(config.microExpressionsIntensity ?? 0.65, 0, 1),
  };

  const microTriggerRef = useRef(microExpressionTrigger);
  microTriggerRef.current = microExpressionTrigger;

  const exaggeratedTriggerRef = useRef(exaggeratedExprTrigger);
  exaggeratedTriggerRef.current = exaggeratedExprTrigger;

  const forcedMannerismRef = useRef(forcedMannerism);
  forcedMannerismRef.current = forcedMannerism;

  const emotionalToneRef = useRef(clamp(config.emotionalTone ?? 0.55, 0, 1));
  emotionalToneRef.current = clamp(config.emotionalTone ?? 0.55, 0, 1);

  const resolvedInitialPersonality: PersonalityMode =
    config.personalityMode ??
    ((config.emotionalTone ?? 0.55) >= 0.65
      ? 'playful'
      : (config.emotionalTone ?? 0.55) <= 0.35
        ? 'serious'
        : 'balanced');
  const personalityModeRef = useRef<PersonalityMode>(resolvedInitialPersonality);
  personalityModeRef.current = resolvedInitialPersonality;

  const danceIntensityRef = useRef(clamp(config.danceIntensity ?? 0.6, 0, 1));
  danceIntensityRef.current = clamp(config.danceIntensity ?? 0.6, 0, 1);

  const danceTriggerRef = useRef(danceTrigger);
  danceTriggerRef.current = danceTrigger;

  const latestContextTextRef = useRef(latestContextText);
  latestContextTextRef.current = latestContextText;

  // Context-triggered personality & gender-differentiated mini-dance engine
  const danceEngineRef = useRef<{
    activeKind:
      | null
      | 'playful_shimmy'
      | 'playful_bounce'
      | 'smooth_sway'
      | 'cool_groove'
      | 'composed_rhythm'
      | 'stoic_beat';
    startedAt: number;
    durationMs: number;
    cooldownUntil: number;
    nextAutoAt: number;
    isPreview: boolean;
    lastTriggerSeen: number;
    lastContextSeen: string;
    lastSentiment: Sentiment;
    phaseDir: number;
  }>({
    activeKind: null,
    startedAt: 0,
    durationMs: 3400,
    cooldownUntil: 0,
    nextAutoAt: 0,
    isPreview: false,
    lastTriggerSeen: danceTrigger,
    lastContextSeen: latestContextText,
    lastSentiment: sentiment,
    phaseDir: 1,
  });

  const showTeethPreviewRef = useRef(showTeethPreview);
  showTeethPreviewRef.current = showTeethPreview;

  const bodyYawOverrideRef = useRef<number | null>(bodyYawOverride);
  bodyYawOverrideRef.current = bodyYawOverride;

  const bodyPoseRef = useRef<BodyPose>(config.bodyPose ?? 'relaxed');
  bodyPoseRef.current = config.bodyPose ?? 'relaxed';

  const legPoseRef = useRef<LegPose>(config.legPose ?? 'natural');
  legPoseRef.current = config.legPose ?? 'natural';

  const sceneModeRef = useRef(config.sceneMode ?? 'standing');
  sceneModeRef.current = config.sceneMode ?? 'standing';

  const legPoseStateRef = useRef<LegPoseState>({ ...DEFAULT_LEG_POSE_STATE });

  const bodyRotationRef = useRef<number>(config.bodyRotation ?? 0);
  bodyRotationRef.current = config.bodyRotation ?? 0;

  const hipRotationRef = useRef<number>(clamp(config.hipRotation ?? 0, -45, 45));
  hipRotationRef.current = clamp(config.hipRotation ?? 0, -45, 45);

  const bodyMetricsConfigRef = useRef(config);
  bodyMetricsConfigRef.current = config;

  // Multi-zone speech-synchronized respiratory engine (diaphragm/belly, lungs/ribcage, bust/chest)
  const breathEngineRef = useRef({
    wasTalking: false,
    silentMs: 1000,
    talkingMs: 0,
    lungReserve: 0.55,
    inhaleBoost: 0,
    lung: 0,
    bust: 0,
    belly: 0,
  });

  const bodyMicroTurnRef = useRef<{
    targetYaw: number;
    nextShiftAt: number;
    lastDir: number;
    targetHipShift: number;
    hipNextShiftAt: number;
    hipLastDir: number;
    currentHipMicro: number;
    targetHipYaw: number;
    hipYawNextAt: number;
    hipYawDir: number;
    kneeFlexSide: -1 | 0 | 1;
    kneeFlexAmount: number;
    kneeNextAt: number;
    restLegStance:
      | 'neutral'
      | 'relaxed-open'
      | 'weight-left'
      | 'weight-right'
      | 'soft-cross-right'
      | 'soft-cross-left'
      | 'step-relief-left'
      | 'step-relief-right';
    restLegNextShiftAt: number;
    lastCrossDir: -1 | 1;
    footAction:
      | 'none'
      | 'tap-left'
      | 'tap-right'
      | 'heel-left'
      | 'heel-right'
      | 'pivot-left'
      | 'pivot-right'
      | 'knee-bounce'
      | 'step-shift'
      | 'ankle-rock-left'
      | 'ankle-rock-right'
      | 'toe-scoot-left'
      | 'toe-scoot-right'
      | 'weight-transfer';
    footActionStartedAt: number;
    footActionDuration: number;
    footNextAt: number;
    footSideDir: number;
    lastGender: 'male' | 'female';
    lastPersonality: PersonalityMode;
  }>({
    targetYaw: 0,
    nextShiftAt: 0,
    lastDir: 1,
    targetHipShift: 0,
    hipNextShiftAt: 0,
    hipLastDir: -1,
    currentHipMicro: 0,
    targetHipYaw: 0,
    hipYawNextAt: 0,
    hipYawDir: 1,
    kneeFlexSide: 0,
    kneeFlexAmount: 0,
    kneeNextAt: 0,
    restLegStance: 'neutral',
    restLegNextShiftAt: 0,
    lastCrossDir: 1,
    footAction: 'none',
    footActionStartedAt: 0,
    footActionDuration: 1200,
    footNextAt: 0,
    footSideDir: 1,
    lastGender: config.gender as 'male' | 'female',
    lastPersonality: resolvedInitialPersonality,
  });

  // Autonomous natural resting pose engine (smoothly shifts between hand-on-hip, clasped hands, relaxed, contrapposto, etc. when at rest)
  const restPoseEngineRef = useRef<{
    autoPose: BodyPose;
    nextChangeAt: number;
    hasInitialShifted: boolean;
    blend: RestPoseBlend;
  }>({
    autoPose: 'relaxed',
    nextChangeAt: 0,
    hasInitialShifted: false,
    blend: { ...DEFAULT_REST_POSE_BLEND },
  });

  const handConfigRef = useRef({
    enabled: config.handGesturesEnabled !== false,
    intensity: clamp(config.handGesturesIntensity ?? 0.72, 0, 1),
  });
  handConfigRef.current = {
    enabled: config.handGesturesEnabled !== false,
    intensity: clamp(config.handGesturesIntensity ?? 0.72, 0, 1),
  };

  const handTriggerRef = useRef(handGestureTrigger);
  handTriggerRef.current = handGestureTrigger;

  const handEngineRef = useRef<{
    activeKind: GestureChoreographyKind | null;
    side: 'left' | 'right';
    startedAt: number;
    attackMs: number;
    holdMs: number;
    releaseMs: number;
    nextAt: number;
    lastKind: GestureChoreographyKind | null;
    showcaseIdx: number;
    lastTriggerSeen: number;
    isPreview: boolean;
    talkingSince: number;
    silentSince: number;
    current: HandsRenderState;
    vel: {
      left: { x: number; y: number };
      right: { x: number; y: number };
    };
    faceCoop: {
      headYaw: number;
      headPitch: number;
      headTilt: number;
      gazeX: number;
      gazeY: number;
      leftBrowY: number;
      rightBrowY: number;
      leftBrowTilt: number;
      rightBrowTilt: number;
      mouthQuirkX: number;
      mouthQuirkY: number;
      mouthCornerL: number;
      mouthCornerR: number;
      lipPress: number;
      poutAmount: number;
      leftLowerSquint: number;
      rightLowerSquint: number;
      eyeSquintBoost: number;
      hairImpulse: number;
    };
  }>({
    activeKind: null,
    side: 'right',
    startedAt: 0,
    attackMs: 520,
    holdMs: 1850,
    releaseMs: 600,
    nextAt: performance.now() + 450,
    lastKind: null,
    showcaseIdx: 0,
    lastTriggerSeen: handGestureTrigger,
    isPreview: false,
    talkingSince: 0,
    silentSince: 0,
    current: {
      left: { ...REST_HANDS_STATE.left, fingers: cloneArticulation(REST_HANDS_STATE.left.fingers) },
      right: { ...REST_HANDS_STATE.right, fingers: cloneArticulation(REST_HANDS_STATE.right.fingers) },
    },
    vel: {
      left: { x: 0, y: 0 },
      right: { x: 0, y: 0 },
    },
    faceCoop: {
      headYaw: 0,
      headPitch: 0,
      headTilt: 0,
      gazeX: 0,
      gazeY: 0,
      leftBrowY: 0,
      rightBrowY: 0,
      leftBrowTilt: 0,
      rightBrowTilt: 0,
      mouthQuirkX: 0,
      mouthQuirkY: 0,
      mouthCornerL: 0,
      mouthCornerR: 0,
      lipPress: 0,
      poutAmount: 0,
      leftLowerSquint: 0,
      rightLowerSquint: 0,
      eyeSquintBoost: 0,
      hairImpulse: 0,
    },
  });

  const headYawOverrideRef = useRef<number | null>(headYawOverride);
  headYawOverrideRef.current = headYawOverride;

  const headPitchOverrideRef = useRef<number | null>(headPitchOverride);
  headPitchOverrideRef.current = headPitchOverride;

  const dragStateRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    startYaw: 0,
    startPitch: 0,
    targetYaw: 0,
    targetPitch: 0,
  });

  const targetsRef = useRef({
    headTilt: 0,
    headYaw: 0,
    headPitch: 0,
    pupilX: 0,
    pupilY: 0,
    eyeTilt: 0,
    eyebrowVPos: 0,
    eyebrowTilt: 0,
    mouthQuirkX: 0,
    mouthQuirkY: 0,
    noseTwitch: 0,
    eyeLidPos: 0.68,
  });

  const speechStateRef = useRef({
    peakRms: 0.055,
    slowEnergy: 0,
    fastEnergy: 0,
    smoothStress: 0,
    smoothBrightness: 0,
    smoothSibilance: 0,
    smoothRoundness: 0,
    smoothSpread: 0,
    prevFastEnergy: 0,
    openSinceTime: 0,
    dipStart: 0,
    dipDur: 145,
    nextDipAllowedAt: 0,
    headPhase: 0,
    headTiltCurrent: 0,
    headYawCurrent: 0,
    headPitchCurrent: 0,
    lastMouseX: 0,
    lastMouseY: 0,
    lastMouseMoveTime: 0,
    mouseInfluence: 0,
    hairSwayPos: 0,
    hairSwayVel: 0,
    wispSwayPos: 0,
    wispSwayVel: 0,
    timeData: new Float32Array(512),
    freqData: new Uint8Array(256),
    mouth: {
      width: restLipBase.width,
      open: 0.22,
      upperLipThickness: restLipBase.upper,
      lowerLipThickness: restLipBase.lower,
      cornerCurve: restLipBase.curve,
      vibration: 0,
      lipContact: 0.18,
    },
    expr: {
      happy: 0,
      angry: 0,
      sad: 0,
      surprised: 0,
      doubtful: 0,
    },
  });

  const restLipRef = useRef(restLipBase);
  restLipRef.current = restLipBase;

  const idleMoveTimeoutRef = useRef<number | null>(null);
  const isBlinkingRef = useRef(false);
  const blinkStateRef = useRef<{
    phase: 'idle' | 'closing' | 'closed' | 'opening';
    phaseStart: number;
    closeDuration: number;
    holdDuration: number;
    openDuration: number;
    nextBlinkAt: number;
    doubleBlinkPending: boolean;
    blinkDepth: number;
    restingLid: number;
    closure: number;
  }>({
    phase: 'idle',
    phaseStart: 0,
    closeDuration: 76,
    holdDuration: 34,
    openDuration: 138,
    nextBlinkAt: performance.now() + 1100 + Math.random() * 1400,
    doubleBlinkPending: false,
    blinkDepth: 1,
    restingLid: 0.72,
    closure: 0,
  });

  const microEngineRef = useRef<{
    activeKind: MicroExpressionKind | null;
    side: 1 | -1;
    startedAt: number;
    attackMs: number;
    holdMs: number;
    releaseMs: number;
    nextAt: number;
    lastKind: MicroExpressionKind | null;
    showcaseIdx: number;
    lastTriggerSeen: number;
    exaggeratedShowcaseIdx: number;
    lastExaggeratedTriggerSeen: number;
    lastForcedSeq: number;
    isExaggeratedPreview: boolean;
    saccadeX: number;
    saccadeY: number;
    nextSaccadeAt: number;
    saccadeReleaseAt: number;
    current: MicroExpressionChannels;
  }>({
    activeKind: null,
    side: 1,
    startedAt: 0,
    attackMs: 220,
    holdMs: 520,
    releaseMs: 360,
    nextAt: performance.now() + 950 + Math.random() * 1100,
    lastKind: null,
    showcaseIdx: 0,
    lastTriggerSeen: microExpressionTrigger,
    exaggeratedShowcaseIdx: 0,
    lastExaggeratedTriggerSeen: exaggeratedExprTrigger,
    lastForcedSeq: forcedMannerism?.seq ?? 0,
    isExaggeratedPreview: false,
    saccadeX: 0,
    saccadeY: 0,
    nextSaccadeAt: performance.now() + 1400 + Math.random() * 1800,
    saccadeReleaseAt: 0,
    current: { ...ZERO_MICRO_CHANNELS },
  });

  useEffect(() => {
    const idleMove = () => {
      if (status === AgentStatus.IDLE || status === AgentStatus.LISTENING) {
        targetsRef.current.headTilt = (Math.random() - 0.5) * 3.0;
        const glanceRoll = Math.random();
        if (glanceRoll > 0.72) {
          targetsRef.current.headYaw = (Math.random() > 0.5 ? 1 : -1) * (20 + Math.random() * 18);
        } else {
          targetsRef.current.headYaw = (Math.random() - 0.5) * 30;
        }
      }
      idleMoveTimeoutRef.current = window.setTimeout(idleMove, 1800 + Math.random() * 3400);
    };

    idleMove();

    return () => {
      if (idleMoveTimeoutRef.current) clearTimeout(idleMoveTimeoutRef.current);
    };
  }, [status]);

  useEffect(() => {
    let targetEyebrowVPos = 0;
    let targetEyebrowTilt = 0;
    let targetEyeTilt = 0;
    let targetHeadTilt = targetsRef.current.headTilt;
    let targetHeadYaw = targetsRef.current.headYaw;
    let targetEyeLidPos =
      config.eyeShape === 'hooded' ? 0.58 :
      config.eyeShape === 'narrow' ? 0.72 :
      config.eyeShape === 'wide' ? 0.84 :
      0.72;

    switch (sentiment) {
      case Sentiment.HAPPY:
        targetEyebrowVPos = -7;
        targetEyeTilt = -3.5;
        targetEyeLidPos = Math.min(targetEyeLidPos, 0.64);
        break;
      case Sentiment.SURPRISED:
        targetEyebrowVPos = -15;
        targetEyeLidPos = 0.96;
        targetHeadYaw = 0;
        break;
      case Sentiment.DOUBTFUL:
        targetEyebrowTilt = 14;
        targetHeadTilt = -6;
        targetHeadYaw = -16;
        break;
      case Sentiment.ANGRY:
        targetEyebrowVPos = 6;
        targetEyebrowTilt = -18;
        targetEyeTilt = 4.5;
        targetEyeLidPos = Math.min(targetEyeLidPos, 0.58);
        break;
      case Sentiment.SAD:
        targetEyebrowVPos = 7;
        targetEyebrowTilt = 18;
        targetEyeTilt = 7.5;
        targetEyeLidPos = 0.52;
        targetHeadYaw = 12;
        break;
      case Sentiment.FEARFUL:
        targetEyebrowVPos = -16;
        targetEyeLidPos = 0.96;
        targetHeadYaw = 0;
        break;
    }

    if (status === AgentStatus.THINKING) {
      targetHeadTilt = 7;
      targetHeadYaw = 24;
      targetEyebrowVPos = -6;
      targetEyebrowTilt = 8;
    } else if (status === AgentStatus.LISTENING) {
      targetHeadTilt = 0;
    }

    targetsRef.current.eyebrowVPos = targetEyebrowVPos;
    targetsRef.current.eyebrowTilt = targetEyebrowTilt;
    targetsRef.current.eyeTilt = targetEyeTilt;
    targetsRef.current.headTilt = targetHeadTilt;
    targetsRef.current.headYaw = clamp(targetHeadYaw, -MAX_HEAD_YAW, MAX_HEAD_YAW);
    targetsRef.current.eyeLidPos = targetEyeLidPos;
  }, [sentiment, status, config.eyeShape]);

  // Unified smooth real-time facial expression, shadows, intonation, hair sway, and lip-vibration loop
  useEffect(() => {
    let animationFrameId = 0;
    let cancelled = false;
    let lastTickTime = performance.now();
    let lastCommitTime = 0;
    let lastBodyCommitTime = 0;
    let bodyCommitSeq = 0;
    let lastResumeAttempt = 0;
    let lastBreathRef: { lung: number; bust: number; belly: number } = { lung: 0.25, bust: 0.25, belly: 0.25 };
    let lastRestPoseRef: RestPoseBlend = { ...restPoseEngineRef.current.blend };
    let lastLegPoseRef: LegPoseState = { ...legPoseStateRef.current };
    let lastHandsRef: HandsRenderState = REST_HANDS_STATE;
    let lastBodyScalars = {
      shoulderBreathY: 0,
      shoulderBreathScale: 1,
      shoulderShiftX: 0,
      shoulderTilt: 0,
      torsoYaw: 0,
    };
    let lastExprWeights = {
      happy: 0,
      angry: 0,
      sad: 0,
      surprised: 0,
      doubtful: 0,
    };

    const animate = () => {
      if (cancelled) return;
      try {
      if (document.hidden) {
        lastTickTime = performance.now();
        return;
      }
      const time = performance.now();
      const curStatus = statusRef.current;
      const sp = speechStateRef.current;
      const analyser = analyserRef?.current ?? null;
      const outCtx = outputAudioContextRef?.current ?? null;

      // Primary path: speaker-clock-locked 10ms voiced/fricative acoustic sample (compensates OS/Bluetooth DAC latency!)
      const syncSample = getSynchronizedLipSyncSample(analyser, outCtx);
      const useSyncedTimeline = Boolean(syncSample && syncSample.active);

      // Pace non-speaking avatars to ~22fps JS physics so the speaking reporter keeps uninterrupted 60fps lip-sync headroom
      const isSpeakingFrame =
        useSyncedTimeline ||
        curStatus === AgentStatus.SPEAKING ||
        sp.fastEnergy > 0.015 ||
        sp.mouth.open > 0.65;
      if (!isSpeakingFrame && time - lastTickTime < 44) {
        return;
      }

      const dt = clamp((time - lastTickTime) / 16.667, 0.35, 3.0);
      lastTickTime = time;
      const dtLerp = (cur: number, tgt: number, k60: number) =>
        lerp(cur, tgt, clamp(1 - Math.pow(1 - k60, dt), 0.01, 0.96));

      const curSentiment = sentimentRef.current;
      const curIsCameraOn = isCameraOnRef.current;
      const curMaxPupilX = maxPupilRef.current.x;
      const curMaxPupilY = maxPupilRef.current.y;

      let rawRms = 0;
      let zcr = 0;
      let f1Energy = 0;
      let f2Energy = 0;
      let highEnergy = 0;

      if (
        !useSyncedTimeline &&
        analyser &&
        outCtx &&
        outCtx.state !== 'closed' &&
        (curStatus === AgentStatus.SPEAKING || sp.fastEnergy > 0.01)
      ) {
        if (outCtx.state === 'suspended' && curStatus === AgentStatus.SPEAKING && time - lastResumeAttempt > 450) {
          lastResumeAttempt = time;
          outCtx.resume().catch(() => {});
        }
        const fftSize = analyser.fftSize;
        if (sp.timeData.length !== fftSize) {
          sp.timeData = new Float32Array(fftSize);
        }
        const binCount = analyser.frequencyBinCount;
        if (sp.freqData.length !== binCount) {
          sp.freqData = new Uint8Array(binCount);
        }

        analyser.getFloatTimeDomainData(sp.timeData);
        analyser.getByteFrequencyData(sp.freqData);

        let sumSq = 0;
        let zeroCrossings = 0;
        let prevSample = sp.timeData[0] ?? 0;
        for (let i = 0; i < sp.timeData.length; i++) {
          const sample = sp.timeData[i];
          sumSq += sample * sample;
          if ((sample >= 0 && prevSample < 0) || (sample < 0 && prevSample >= 0)) {
            zeroCrossings++;
          }
          prevSample = sample;
        }
        rawRms = Math.sqrt(sumSq / sp.timeData.length);
        zcr = zeroCrossings / sp.timeData.length;

        const nyquist = outCtx.sampleRate / 2;
        const binWidth = nyquist / binCount;
        const getBand = (startHz: number, endHz: number) => {
          const startIdx = Math.max(1, Math.floor(startHz / binWidth));
          const endIdx = Math.min(binCount - 1, Math.floor(endHz / binWidth));
          if (startIdx >= endIdx) return 0;
          let total = 0;
          for (let i = startIdx; i <= endIdx; i++) {
            total += sp.freqData[i];
          }
          return total / (endIdx - startIdx + 1) / 255;
        };

        f1Energy = getBand(220, 920);
        f2Energy = getBand(920, 2500);
        highEnergy = getBand(2700, 7200);
      }

      // Fallback to frequency-band energy if FloatTimeDomainData ever drops out transiently
      const effectiveRms = useSyncedTimeline
        ? (syncSample?.rawRms ?? 0)
        : rawRms > 0.0012
          ? rawRms
          : (f1Energy * 0.55 + f2Energy * 0.35 + highEnergy * 0.15) * 0.28;

      if (!useSyncedTimeline) {
        sp.peakRms = Math.min(0.32, Math.max(effectiveRms, sp.peakRms * Math.pow(0.976, dt), 0.026));
      }
      const isAudible = useSyncedTimeline
        ? (syncSample?.voicedEnergy ?? 0) > 0.025 || (syncSample?.sibilance ?? 0) > 0.32
        : effectiveRms > 0.0038;
      const normEnergy = useSyncedTimeline
        ? clamp(syncSample?.voicedEnergy ?? 0, 0, 1.05)
        : isAudible
          ? clamp(effectiveRms / sp.peakRms, 0, 1.15)
          : 0;

      // Zero-lag direct tracking on precomputed speaker-clock timeline (eliminates cascaded frame lag & closes cleanly on pauses)
      if (useSyncedTimeline) {
        sp.fastEnergy =
          normEnergy >= sp.fastEnergy
            ? normEnergy
            : normEnergy < 0.01
              ? dtLerp(sp.fastEnergy, 0, 0.98)
              : dtLerp(sp.fastEnergy, normEnergy, 0.95);
      } else {
        const energyAlpha = normEnergy > sp.fastEnergy ? 0.90 : 0.80;
        sp.fastEnergy = dtLerp(sp.fastEnergy, normEnergy, energyAlpha);
      }
      sp.slowEnergy = dtLerp(sp.slowEnergy, normEnergy, 0.095);
      const rawStress = useSyncedTimeline
        ? Math.max(syncSample?.onset ?? 0, Math.max(0, sp.fastEnergy - sp.slowEnergy * 0.82))
        : Math.max(0, sp.fastEnergy - sp.slowEnergy * 0.84);
      sp.smoothStress = dtLerp(sp.smoothStress, rawStress, rawStress > sp.smoothStress ? 0.68 : 0.34);

      const rawSibilance = useSyncedTimeline
        ? syncSample?.sibilance ?? 0
        : isAudible
          ? clamp((zcr - 0.15) * 3.1 + Math.max(0, highEnergy - f1Energy * 0.65) * 1.35, 0, 1)
          : 0;
      const rawRoundness = useSyncedTimeline
        ? syncSample?.roundness ?? 0
        : isAudible
          ? clamp((f1Energy - f2Energy * 0.94) * 2.4, 0, 1) * (1 - rawSibilance * 0.8)
          : 0;
      const rawSpread = useSyncedTimeline
        ? syncSample?.spread ?? 0
        : isAudible
          ? clamp((f2Energy - f1Energy * 0.72) * 2.2, 0, 1)
          : 0;

      sp.smoothSibilance = dtLerp(sp.smoothSibilance, rawSibilance, useSyncedTimeline ? 0.92 : 0.74);
      sp.smoothRoundness = dtLerp(sp.smoothRoundness, rawRoundness, useSyncedTimeline ? 0.90 : 0.70);
      sp.smoothSpread = dtLerp(sp.smoothSpread, rawSpread, useSyncedTimeline ? 0.90 : 0.70);

      const brightnessTarget = useSyncedTimeline
        ? syncSample?.brightness ?? 0
        : isAudible
          ? clamp((f2Energy + highEnergy * 0.8) / (f1Energy + f2Energy + 0.08), 0, 1)
          : 0;
      sp.smoothBrightness = dtLerp(sp.smoothBrightness, brightnessTarget, 0.48);

      const isActivelyTalking =
        isAudible ||
        (curStatus === AgentStatus.SPEAKING && (sp.fastEnergy > 0.03 || sp.smoothSibilance > 0.35));

      // Organic Micro-Expression, Exaggerated Expression & Emotional Tone Engine
      const mc = microConfigRef.current;
      const microStrength = mc.enabled ? clamp(mc.intensity, 0, 1) : 0;
      const emotionalTone = emotionalToneRef.current; // 0 = Sério, 0.5 = Equilibrado, 1 = Muito Brincalhão
      const personalityMode = personalityModeRef.current;
      const basePlayful = clamp((emotionalTone - 0.45) / 0.55, 0, 1);
      const baseSerious = clamp((0.45 - emotionalTone) / 0.45, 0, 1);
      const playfulFactor =
        personalityMode === 'playful'
          ? Math.max(basePlayful, 0.80)
          : personalityMode === 'serious'
            ? 0
            : basePlayful;
      const seriousFactor =
        personalityMode === 'serious'
          ? Math.max(baseSerious, 0.80)
          : personalityMode === 'playful'
            ? 0
            : baseSerious;
      const me = microEngineRef.current;
      const breathPhase = (time / 1000) * 1.55; // ~4.0s natural breathing cycle
      const breathCycle = Math.pow(0.5 + 0.5 * Math.sin(breathPhase), 1.35) * 2 - 1; // -1..+1 organic curve

      const startMannerism = (kind: MicroExpressionKind, now: number, isExagPreview = false) => {
        me.activeKind = kind;
        me.lastKind = kind;
        me.isExaggeratedPreview = isExagPreview;
        me.side = Math.random() > 0.5 ? 1 : -1;
        me.startedAt = now;
        switch (kind) {
          case 'lip_bite':
            me.attackMs = 175;
            me.holdMs = isExagPreview ? 1800 : 1020 + Math.random() * 560;
            me.releaseMs = 360;
            break;
          case 'cheeky_wink_smile':
            me.attackMs = 135;
            me.holdMs = isExagPreview ? 1380 : 780 + Math.random() * 440;
            me.releaseMs = 310;
            break;
          case 'puffed_cheeks_pout':
            me.attackMs = 190;
            me.holdMs = isExagPreview ? 1480 : 940 + Math.random() * 520;
            me.releaseMs = 350;
            break;
          case 'flirty_smirk_brow':
            me.attackMs = 165;
            me.holdMs = isExagPreview ? 1420 : 880 + Math.random() * 520;
            me.releaseMs = 340;
            break;
          case 'big_laugh':
            me.attackMs = 150;
            me.holdMs = isExagPreview ? 1550 : 1050 + Math.random() * 650;
            me.releaseMs = 360;
            break;
          case 'wide_gasp_tongue':
            me.attackMs = 140;
            me.holdMs = isExagPreview ? 1350 : 880 + Math.random() * 480;
            me.releaseMs = 340;
            break;
          case 'exaggerated_pout':
          case 'dramatic_thinking_pout':
            me.attackMs = 200;
            me.holdMs = isExagPreview ? 1450 : 980 + Math.random() * 580;
            me.releaseMs = 360;
            break;
          case 'playful_tongue':
            me.attackMs = 150;
            me.holdMs = isExagPreview ? 1400 : 850 + Math.random() * 480;
            me.releaseMs = 320;
            break;
          case 'nose_scrunch':
            me.attackMs = 155;
            me.holdMs = 340 + Math.random() * 280;
            me.releaseMs = 260;
            break;
          case 'nose_wiggle':
            me.attackMs = 110;
            me.holdMs = 380 + Math.random() * 180;
            me.releaseMs = 220;
            break;
          case 'soft_wink_smile':
            me.attackMs = 130;
            me.holdMs = 240 + Math.random() * 180;
            me.releaseMs = 260;
            break;
          case 'brow_flash':
            me.attackMs = 140;
            me.holdMs = 230 + Math.random() * 180;
            me.releaseMs = 280;
            break;
          case 'side_glance':
            me.attackMs = 140;
            me.holdMs = 440 + Math.random() * 380;
            me.releaseMs = 300;
            break;
          case 'thoughtful_pout':
          case 'wry_mouth_shift':
          case 'curious_brow':
            me.attackMs = 240;
            me.holdMs = 620 + Math.random() * 520;
            me.releaseMs = 390;
            break;
          case 'eye_roll_skeptic':
            me.attackMs = 155;
            me.holdMs = isExagPreview ? 1320 : 880 + Math.random() * 440;
            me.releaseMs = 310;
            break;
          case 'shocked_blink_gasp':
            me.attackMs = 120;
            me.holdMs = isExagPreview ? 1280 : 820 + Math.random() * 420;
            me.releaseMs = 300;
            break;
          case 'smug_chuckle':
            me.attackMs = 145;
            me.holdMs = isExagPreview ? 1420 : 940 + Math.random() * 480;
            me.releaseMs = 330;
            break;
          case 'emphatic_brow_nod':
            me.attackMs = 135;
            me.holdMs = isExagPreview ? 1180 : 780 + Math.random() * 380;
            me.releaseMs = 280;
            break;
          case 'disbelief_headshake':
            me.attackMs = 150;
            me.holdMs = isExagPreview ? 1380 : 920 + Math.random() * 460;
            me.releaseMs = 320;
            break;
          default:
            me.attackMs = 210;
            me.holdMs = 480 + Math.random() * 440;
            me.releaseMs = 340;
            break;
        }
      };

      // Handle direct forced mannerism button (e.g., dedicated "Morder Lábio" trigger)
      const forcedMan = forcedMannerismRef.current;
      if (forcedMan && forcedMan.seq !== me.lastForcedSeq) {
        me.lastForcedSeq = forcedMan.seq;
        startMannerism(forcedMan.kind, time, true);
      }

      // Handle manual "Ver Expressão Exagerada" trigger from customizer or quick bar
      if (exaggeratedTriggerRef.current !== me.lastExaggeratedTriggerSeen) {
        me.lastExaggeratedTriggerSeen = exaggeratedTriggerRef.current;
        const idx = exaggeratedTriggerRef.current > 0
          ? (exaggeratedTriggerRef.current - 1) % EXAGGERATED_EXPR_SHOWCASE_ORDER.length
          : me.exaggeratedShowcaseIdx % EXAGGERATED_EXPR_SHOWCASE_ORDER.length;
        const chosen = EXAGGERATED_EXPR_SHOWCASE_ORDER[idx].kind;
        me.exaggeratedShowcaseIdx = idx + 1;
        startMannerism(chosen, time, true);
      }

      // Handle manual "Testar Trejeito" trigger from customizer preview
      if (microTriggerRef.current !== me.lastTriggerSeen) {
        me.lastTriggerSeen = microTriggerRef.current;
        if (microStrength > 0.01) {
          const showcaseOrder: MicroExpressionKind[] = [
            'lip_bite',
            'warm_smirk',
            'cheeky_wink_smile',
            'big_laugh',
            'puffed_cheeks_pout',
            'flirty_smirk_brow',
            'exaggerated_pout',
            'wide_gasp_tongue',
            'playful_tongue',
            'nose_scrunch',
            'curious_brow',
            'dramatic_thinking_pout',
            'soft_wink_smile',
            'wry_mouth_shift',
            'listening_squint',
            'nose_wiggle',
            'side_glance',
            'brow_flash',
          ];
          const chosen = showcaseOrder[me.showcaseIdx % showcaseOrder.length];
          me.showcaseIdx += 1;
          startMannerism(chosen, time, false);
        }
      }

      // Autonomous natural cadence scheduler shaped by situation + 4 intensity tiers of emotionalTone (Sério ↔ Brincalhão)
      if (microStrength > 0.01 || playfulFactor > 0.25) {
        if (!me.activeKind && time >= me.nextAt) {
          const isNegativeMood =
            curSentiment === Sentiment.ANGRY ||
            curSentiment === Sentiment.SAD ||
            curSentiment === Sentiment.FEARFUL;

          let pool: MicroExpressionKind[];
          if (isActivelyTalking) {
            if (isNegativeMood) {
              pool = ['disbelief_headshake', 'eye_roll_skeptic', 'curious_brow', 'listening_squint', 'nostril_breath', 'side_glance', 'nose_scrunch'];
            } else if (curSentiment === Sentiment.HAPPY && emotionalTone >= 0.6) {
              pool = ['smug_chuckle', 'big_laugh', 'emphatic_brow_nod', 'cheeky_wink_smile', 'flirty_smirk_brow', 'warm_smirk', 'brow_flash', 'nose_scrunch'];
            } else if (curSentiment === Sentiment.SURPRISED && emotionalTone > 0.35) {
              pool = ['shocked_blink_gasp', 'wide_gasp_tongue', 'brow_flash', 'curious_brow', 'emphatic_brow_nod'];
            } else if (curSentiment === Sentiment.DOUBTFUL) {
              pool = ['eye_roll_skeptic', 'disbelief_headshake', 'flirty_smirk_brow', 'curious_brow', 'emphatic_brow_nod', 'wry_mouth_shift'];
            } else if (emotionalTone >= 0.78) {
              pool = ['smug_chuckle', 'emphatic_brow_nod', 'eye_roll_skeptic', 'cheeky_wink_smile', 'flirty_smirk_brow', 'big_laugh', 'warm_smirk', 'brow_flash', 'nose_wiggle'];
            } else if (emotionalTone >= 0.56) {
              pool = ['emphatic_brow_nod', 'smug_chuckle', 'warm_smirk', 'flirty_smirk_brow', 'brow_flash', 'curious_brow', 'soft_wink_smile', 'side_glance'];
            } else {
              pool = ['emphatic_brow_nod', 'curious_brow', 'brow_flash', 'warm_smirk', 'listening_squint', 'side_glance', 'nostril_breath'];
            }
          } else if (curStatus === AgentStatus.THINKING) {
            pool = emotionalTone >= 0.65
              ? ['eye_roll_skeptic', 'lip_bite', 'dramatic_thinking_pout', 'puffed_cheeks_pout', 'exaggerated_pout', 'flirty_smirk_brow', 'side_glance']
              : emotionalTone >= 0.40
                ? ['dramatic_thinking_pout', 'thoughtful_pout', 'curious_brow', 'side_glance', 'wry_mouth_shift']
                : ['thoughtful_pout', 'curious_brow', 'side_glance', 'lip_press', 'listening_squint'];
          } else if (curSentiment === Sentiment.SURPRISED) {
            pool = emotionalTone > 0.25
              ? ['shocked_blink_gasp', 'wide_gasp_tongue', 'brow_flash', 'curious_brow']
              : ['shocked_blink_gasp', 'brow_flash', 'curious_brow', 'nostril_breath'];
          } else if (curSentiment === Sentiment.HAPPY) {
            pool = emotionalTone >= 0.78
              ? ['smug_chuckle', 'big_laugh', 'cheeky_wink_smile', 'lip_bite', 'playful_tongue', 'flirty_smirk_brow', 'puffed_cheeks_pout']
              : emotionalTone >= 0.45
                ? ['smug_chuckle', 'big_laugh', 'cheeky_wink_smile', 'warm_smirk', 'soft_wink_smile', 'brow_flash']
                : ['warm_smirk', 'brow_flash', 'listening_squint'];
          } else if (curSentiment === Sentiment.DOUBTFUL) {
            pool = emotionalTone >= 0.55
              ? ['eye_roll_skeptic', 'disbelief_headshake', 'flirty_smirk_brow', 'lip_bite', 'dramatic_thinking_pout', 'curious_brow', 'wry_mouth_shift']
              : ['eye_roll_skeptic', 'disbelief_headshake', 'curious_brow', 'lip_press', 'thoughtful_pout', 'side_glance'];
          } else if (isNegativeMood) {
            pool = emotionalTone >= 0.55
              ? ['disbelief_headshake', 'eye_roll_skeptic', 'puffed_cheeks_pout', 'exaggerated_pout', 'lip_press', 'side_glance']
              : ['disbelief_headshake', 'lip_press', 'nostril_breath', 'listening_squint', 'side_glance', 'curious_brow'];
          } else if (emotionalTone >= 0.80) {
            // Tier 4 — Muito Brincalhão: full lively repertoire of playful expressions!
            pool = [
              'smug_chuckle',
              'eye_roll_skeptic',
              'shocked_blink_gasp',
              'emphatic_brow_nod',
              'disbelief_headshake',
              'lip_bite',
              'cheeky_wink_smile',
              'puffed_cheeks_pout',
              'flirty_smirk_brow',
              'big_laugh',
              'playful_tongue',
              'exaggerated_pout',
              'wide_gasp_tongue',
              'dramatic_thinking_pout',
            ];
          } else if (emotionalTone >= 0.58) {
            // Tier 3 — Animado / Brincalhão moderado
            pool = [
              'lip_bite',
              'cheeky_wink_smile',
              'flirty_smirk_brow',
              'big_laugh',
              'exaggerated_pout',
              'puffed_cheeks_pout',
              'playful_tongue',
              'soft_wink_smile',
              'warm_smirk',
              'nose_wiggle',
              'brow_flash',
            ];
          } else if (emotionalTone < 0.30) {
            // Tier 1 — Sério: composed, restrained, focused mannerisms
            pool = [
              'listening_squint',
              'curious_brow',
              'lip_press',
              'side_glance',
              'nostril_breath',
              'thoughtful_pout',
            ];
          } else {
            // Tier 2 — Descontraído / Equilibrado
            pool = [
              'warm_smirk',
              'flirty_smirk_brow',
              'lip_bite',
              'nose_scrunch',
              'curious_brow',
              'thoughtful_pout',
              'exaggerated_pout',
              'big_laugh',
              'listening_squint',
              'side_glance',
              'soft_wink_smile',
              'nostril_breath',
              'lip_press',
              'wry_mouth_shift',
              'nose_wiggle',
              'brow_flash',
            ];
          }

          const filtered = pool.length > 1 ? pool.filter(k => k !== me.lastKind) : pool;
          const picked = filtered[Math.floor(Math.random() * filtered.length)];
          startMannerism(picked, time, false);
        }

        // Subtle continuous ocular micro-saccades (real eyes never stare frozen in place)
        const effMicro = Math.max(microStrength, playfulFactor * 0.45);
        if (time >= me.nextSaccadeAt) {
          me.saccadeX = (Math.random() - 0.5) * 2.1 * effMicro;
          me.saccadeY = (Math.random() - 0.5) * 1.1 * effMicro;
          me.saccadeReleaseAt = time + 260 + Math.random() * 440;
          me.nextSaccadeAt = time + lerp(3600, 1450, effMicro) + Math.random() * 2100;
        } else if (me.saccadeReleaseAt > 0 && time >= me.saccadeReleaseAt) {
          me.saccadeX = 0;
          me.saccadeY = 0;
          me.saccadeReleaseAt = 0;
        }
      } else {
        if (!me.isExaggeratedPreview) {
          me.activeKind = null;
        }
        me.saccadeX = 0;
        me.saccadeY = 0;
      }

      // Compute smooth target micro-expression channels for this frame
      const microTarget: MicroExpressionChannels = { ...ZERO_MICRO_CHANNELS };

      // Continuous predominant emotional state baseline (Sério ↔ Brincalhão)
      if (playfulFactor > 0.01) {
        microTarget.mouthCornerL += -2.8 * playfulFactor * (isActivelyTalking ? 0.55 : 1);
        microTarget.mouthCornerR += -2.8 * playfulFactor * (isActivelyTalking ? 0.55 : 1);
        microTarget.leftBrowY += -2.0 * playfulFactor;
        microTarget.rightBrowY += -2.0 * playfulFactor;
        microTarget.leftLowerSquint += 0.12 * playfulFactor;
        microTarget.rightLowerSquint += 0.12 * playfulFactor;
        microTarget.eyeSquintBoost += 0.14 * playfulFactor;
      } else if (seriousFactor > 0.01) {
        microTarget.mouthCornerL += 1.6 * seriousFactor * (isActivelyTalking ? 0.4 : 1);
        microTarget.mouthCornerR += 1.6 * seriousFactor * (isActivelyTalking ? 0.4 : 1);
        microTarget.mouthWidthDelta += -1.8 * seriousFactor * (isActivelyTalking ? 0.25 : 1);
        microTarget.leftBrowY += 2.2 * seriousFactor;
        microTarget.rightBrowY += 2.2 * seriousFactor;
        microTarget.leftBrowTilt += -2.6 * seriousFactor;
        microTarget.rightBrowTilt += -2.6 * seriousFactor;
        microTarget.leftLidDelta += -0.05 * seriousFactor;
        microTarget.rightLidDelta += -0.05 * seriousFactor;
      }

      const activeMicroCap = me.isExaggeratedPreview
        ? Math.max(0.88, microStrength)
        : Math.max(microStrength, playfulFactor * 0.55);

      if (activeMicroCap > 0.01) {
        // Gentle living baseline: tiny breathing nostril pulse & micro-saccades
        const toneAmpScale = me.isExaggeratedPreview ? 1.12 : lerp(0.62, 1.32, emotionalTone);
        const amp = lerp(0.32, 1.34, activeMicroCap) * toneAmpScale;
        microTarget.nostrilFlare += Math.max(0, breathCycle) * 0.045 * amp;
        microTarget.gazeX += me.saccadeX;
        microTarget.gazeY += me.saccadeY;

        if (me.activeKind) {
          const elapsed = time - me.startedAt;
          const totalMs = me.attackMs + me.holdMs + me.releaseMs;
          let env = 0;
          if (elapsed < me.attackMs) {
            const t = clamp(elapsed / me.attackMs, 0, 1);
            env = 1 - Math.pow(1 - t, 2.4);
          } else if (elapsed < me.attackMs + me.holdMs) {
            const holdT = (elapsed - me.attackMs) / Math.max(1, me.holdMs);
            env = 1 + Math.sin(holdT * Math.PI * 2) * 0.055;
          } else if (elapsed < totalMs) {
            const t = clamp((elapsed - me.attackMs - me.holdMs) / me.releaseMs, 0, 1);
            env = 0.5 * (1 + Math.cos(t * Math.PI));
          } else {
            me.activeKind = null;
            me.isExaggeratedPreview = false;
            const toneCadence = lerp(1.55, 0.58, emotionalTone);
            const minGap = lerp(3200, 720, activeMicroCap) * toneCadence;
            const randGap = lerp(3000, 1150, activeMicroCap) * toneCadence;
            me.nextAt = time + minGap + Math.random() * randGap;
          }

          if (me.activeKind && env > 0.001) {
            const w = env * amp;
            const exagW = env * clamp(lerp(0.75, 1.25, emotionalTone) * (me.isExaggeratedPreview ? 1.08 : 0.96), 0.65, 1.28);
            const s = me.side;
            // Attenuate mouth-occluding gestures during active speech so lip-sync stays crisp
            const mouthSafe = isActivelyTalking ? 0.25 : 1.0;

            switch (me.activeKind) {
              case 'warm_smirk':
                microTarget.mouthCornerL += (s < 0 ? -4.8 : -0.6) * w * (isActivelyTalking ? 0.55 : 1);
                microTarget.mouthCornerR += (s > 0 ? -4.8 : -0.6) * w * (isActivelyTalking ? 0.55 : 1);
                microTarget.mouthQuirkX += s * 2.5 * w * mouthSafe;
                microTarget.mouthQuirkY += -0.9 * w * mouthSafe;
                microTarget.mouthWidthDelta += 1.6 * w * mouthSafe;
                if (s < 0) {
                  microTarget.leftLowerSquint += 0.34 * w;
                  microTarget.leftLidDelta += -0.09 * w;
                  microTarget.rightLowerSquint += 0.12 * w;
                  microTarget.leftBrowY += -1.3 * w;
                } else {
                  microTarget.rightLowerSquint += 0.34 * w;
                  microTarget.rightLidDelta += -0.09 * w;
                  microTarget.leftLowerSquint += 0.12 * w;
                  microTarget.rightBrowY += -1.3 * w;
                }
                microTarget.eyeSquintBoost += 0.26 * w;
                microTarget.headTiltDelta += s * 2.4 * w;
                break;

              case 'nose_scrunch':
                microTarget.noseTwitch += 3.0 * w;
                microTarget.nostrilFlare += 0.17 * w;
                microTarget.noseScrunch += 0.85 * w;
                microTarget.mouthQuirkY += -1.4 * w * mouthSafe;
                microTarget.mouthCornerL += -1.8 * w * mouthSafe;
                microTarget.mouthCornerR += -1.8 * w * mouthSafe;
                microTarget.leftLowerSquint += 0.36 * w;
                microTarget.rightLowerSquint += 0.36 * w;
                microTarget.leftLidDelta += -0.10 * w;
                microTarget.rightLidDelta += -0.10 * w;
                microTarget.leftBrowY += 1.4 * w;
                microTarget.rightBrowY += 1.4 * w;
                microTarget.eyeSquintBoost += 0.34 * w;
                microTarget.headPitchDelta += 1.6 * w;
                break;

              case 'curious_brow':
                if (s < 0) {
                  microTarget.leftBrowY += -5.6 * w;
                  microTarget.leftBrowTilt += -6.5 * w;
                  microTarget.rightBrowY += 1.1 * w;
                  microTarget.leftLidDelta += 0.11 * w;
                  microTarget.rightLowerSquint += 0.16 * w;
                } else {
                  microTarget.rightBrowY += -5.6 * w;
                  microTarget.rightBrowTilt += -6.5 * w;
                  microTarget.leftBrowY += 1.1 * w;
                  microTarget.rightLidDelta += 0.11 * w;
                  microTarget.leftLowerSquint += 0.16 * w;
                }
                microTarget.mouthQuirkX += -s * 2.1 * w * mouthSafe;
                microTarget.mouthCornerL += (s < 0 ? 1.4 : -1.5) * w * mouthSafe;
                microTarget.mouthCornerR += (s > 0 ? 1.4 : -1.5) * w * mouthSafe;
                microTarget.headTiltDelta += s * 3.1 * w;
                microTarget.gazeX += s * 1.4 * w;
                break;

              case 'thoughtful_pout':
                microTarget.mouthWidthDelta += -6.2 * w * mouthSafe;
                microTarget.mouthQuirkX += s * 2.8 * w * mouthSafe;
                microTarget.mouthQuirkY += -1.7 * w * mouthSafe;
                microTarget.lipPress += -0.24 * w * mouthSafe; // negative lipPress = fuller puckered pout
                microTarget.gazeX += s * 2.6 * w;
                microTarget.gazeY += -1.4 * w;
                microTarget.leftBrowY += (s < 0 ? -2.2 : 0.8) * w;
                microTarget.rightBrowY += (s > 0 ? -2.2 : 0.8) * w;
                microTarget.headTiltDelta += -s * 2.2 * w;
                microTarget.headPitchDelta += 2.2 * w;
                break;

              case 'listening_squint':
                microTarget.leftLowerSquint += 0.42 * w;
                microTarget.rightLowerSquint += 0.42 * w;
                microTarget.leftLidDelta += -0.14 * w;
                microTarget.rightLidDelta += -0.14 * w;
                microTarget.eyeSquintBoost += 0.42 * w;
                microTarget.leftBrowY += 1.6 * w;
                microTarget.rightBrowY += 1.6 * w;
                microTarget.lipPress += 0.25 * w * mouthSafe;
                microTarget.mouthCornerL += -1.2 * w * mouthSafe;
                microTarget.mouthCornerR += -1.2 * w * mouthSafe;
                microTarget.headTiltDelta += s * 2.0 * w;
                microTarget.headPitchDelta += -1.5 * w;
                break;

              case 'side_glance':
                microTarget.gazeX += s * 3.8 * w;
                microTarget.gazeY += -0.7 * w;
                microTarget.mouthQuirkX += s * 1.8 * w * mouthSafe;
                microTarget.mouthCornerL += (s < 0 ? -2.4 : 0.6) * w * mouthSafe;
                microTarget.mouthCornerR += (s > 0 ? -2.4 : 0.6) * w * mouthSafe;
                microTarget.leftBrowY += (s < 0 ? -2.4 : -0.8) * w;
                microTarget.rightBrowY += (s > 0 ? -2.4 : -0.8) * w;
                microTarget.headYawDelta += -s * 2.8 * w;
                break;

              case 'soft_wink_smile':
                if (s < 0) {
                  microTarget.leftLidDelta += -0.58 * w;
                  microTarget.leftLowerSquint += 0.46 * w;
                  microTarget.rightLowerSquint += 0.16 * w;
                  microTarget.leftBrowY += 2.1 * w;
                  microTarget.rightBrowY += -2.0 * w;
                } else {
                  microTarget.rightLidDelta += -0.58 * w;
                  microTarget.rightLowerSquint += 0.46 * w;
                  microTarget.leftLowerSquint += 0.16 * w;
                  microTarget.rightBrowY += 2.1 * w;
                  microTarget.leftBrowY += -2.0 * w;
                }
                microTarget.mouthCornerL += (s < 0 ? -4.5 : -1.2) * w * mouthSafe;
                microTarget.mouthCornerR += (s > 0 ? -4.5 : -1.2) * w * mouthSafe;
                microTarget.mouthQuirkX += s * 2.0 * w * mouthSafe;
                microTarget.eyeSquintBoost += 0.32 * w;
                microTarget.headTiltDelta += s * 2.8 * w;
                break;

              case 'nostril_breath':
                microTarget.nostrilFlare += 0.20 * w;
                microTarget.noseTwitch += 0.9 * w;
                microTarget.mouthOpenDelta += 2.2 * w * mouthSafe;
                microTarget.leftBrowY += -1.5 * w;
                microTarget.rightBrowY += -1.5 * w;
                microTarget.headPitchDelta += 1.8 * w;
                break;

              case 'lip_press':
                microTarget.lipPress += 0.48 * w * mouthSafe;
                microTarget.mouthWidthDelta += 2.8 * w * mouthSafe;
                microTarget.mouthQuirkY += -0.8 * w * mouthSafe;
                microTarget.mouthCornerL += -1.0 * w * mouthSafe;
                microTarget.mouthCornerR += -1.0 * w * mouthSafe;
                microTarget.gazeX += s * 1.9 * w;
                microTarget.leftBrowY += 1.0 * w;
                microTarget.rightBrowY += -1.4 * w;
                microTarget.headTiltDelta += s * 1.6 * w;
                break;

              case 'wry_mouth_shift':
                microTarget.mouthQuirkX += s * 4.0 * w * mouthSafe;
                microTarget.mouthQuirkY += -0.9 * w * mouthSafe;
                microTarget.mouthCornerL += (s < 0 ? -3.4 : 1.8) * w * mouthSafe;
                microTarget.mouthCornerR += (s > 0 ? -3.4 : 1.8) * w * mouthSafe;
                microTarget.mouthWidthDelta += -2.4 * w * mouthSafe;
                microTarget.noseShiftX += s * 1.1 * w;
                microTarget.leftBrowY += (s > 0 ? -3.2 : 0.9) * w;
                microTarget.rightBrowY += (s < 0 ? -3.2 : 0.9) * w;
                microTarget.headTiltDelta += -s * 2.3 * w;
                break;

              case 'nose_wiggle': {
                const wiggleWave = Math.sin((time - me.startedAt) * 0.028);
                microTarget.noseShiftX += wiggleWave * 2.3 * w;
                microTarget.noseTwitch += (1.7 + Math.abs(wiggleWave) * 1.2) * w;
                microTarget.nostrilFlare += 0.14 * w;
                microTarget.noseScrunch += 0.55 * w;
                microTarget.mouthCornerL += -2.0 * w * mouthSafe;
                microTarget.mouthCornerR += -2.0 * w * mouthSafe;
                microTarget.leftLowerSquint += 0.22 * w;
                microTarget.rightLowerSquint += 0.22 * w;
                microTarget.eyeSquintBoost += 0.20 * w;
                break;
              }

              case 'brow_flash':
                microTarget.leftBrowY += -5.2 * w;
                microTarget.rightBrowY += -5.2 * w;
                microTarget.leftLidDelta += 0.12 * w;
                microTarget.rightLidDelta += 0.12 * w;
                microTarget.mouthCornerL += -2.6 * w * (isActivelyTalking ? 0.55 : 1);
                microTarget.mouthCornerR += -2.6 * w * (isActivelyTalking ? 0.55 : 1);
                microTarget.headPitchDelta += 2.0 * w;
                break;

              case 'big_laugh': {
                // Exaggerated joyful laugh: wide open curved grin showing teeth + tongue, squinting eyes & rhythmic bounce!
                const chuckle = 0.5 + 0.5 * Math.sin(elapsed * 0.022);
                const laughOpen = (16.5 + chuckle * 5.2) * exagW;
                microTarget.mouthOpenDelta += laughOpen * (isActivelyTalking ? 0.35 : 1);
                microTarget.mouthWidthDelta += (9.5 + chuckle * 2.2) * exagW * (isActivelyTalking ? 0.45 : 1);
                microTarget.mouthCornerL += (-9.2 - chuckle * 1.4) * exagW * (isActivelyTalking ? 0.65 : 1);
                microTarget.mouthCornerR += (-9.2 - chuckle * 1.4) * exagW * (isActivelyTalking ? 0.65 : 1);
                microTarget.mouthQuirkY += -2.2 * exagW * mouthSafe;
                microTarget.tongueOut += (0.58 + chuckle * 0.16) * exagW * (isActivelyTalking ? 0.4 : 1);
                microTarget.laughBounce += (0.55 + chuckle * 0.45) * exagW;
                microTarget.leftLowerSquint += 0.85 * exagW;
                microTarget.rightLowerSquint += 0.85 * exagW;
                microTarget.leftLidDelta += -0.32 * exagW;
                microTarget.rightLidDelta += -0.32 * exagW;
                microTarget.eyeSquintBoost += 0.78 * exagW;
                microTarget.leftBrowY += (-4.6 - chuckle * 1.2) * exagW;
                microTarget.rightBrowY += (-4.6 - chuckle * 1.2) * exagW;
                microTarget.noseTwitch += (2.4 + chuckle * 1.0) * exagW;
                microTarget.nostrilFlare += 0.18 * exagW;
                microTarget.noseScrunch += 0.52 * exagW;
                microTarget.headTiltDelta += (s * 4.5 + Math.sin(elapsed * 0.011) * 3.2) * exagW;
                microTarget.headPitchDelta += (4.8 + chuckle * 3.0) * exagW;
                break;
              }

              case 'wide_gasp_tongue': {
                // Exaggerated jaw-drop awe / surprise: wide-open mouth showing sculpted tongue inside + raised brows
                const gaspPulse = 0.5 + 0.5 * Math.sin(elapsed * 0.008);
                microTarget.mouthOpenDelta += (21.5 + gaspPulse * 2.8) * exagW * (isActivelyTalking ? 0.35 : 1);
                microTarget.mouthWidthDelta += -5.5 * exagW * mouthSafe;
                microTarget.mouthCornerL += 1.2 * exagW * mouthSafe;
                microTarget.mouthCornerR += 1.2 * exagW * mouthSafe;
                microTarget.tongueOut += 0.62 * exagW * (isActivelyTalking ? 0.45 : 1);
                microTarget.leftBrowY += -9.5 * exagW;
                microTarget.rightBrowY += -9.5 * exagW;
                microTarget.leftLidDelta += 0.28 * exagW;
                microTarget.rightLidDelta += 0.28 * exagW;
                microTarget.nostrilFlare += 0.22 * exagW;
                microTarget.headPitchDelta += 5.5 * exagW;
                microTarget.headTiltDelta += s * 3.2 * exagW;
                break;
              }

              case 'exaggerated_pout': {
                // Exaggerated cute / playful "bico" (puckered plump forward lips, tilted head & expressive gaze)
                const poutWiggle = Math.sin(elapsed * 0.009);
                microTarget.poutAmount += 1.0 * exagW * mouthSafe;
                microTarget.mouthQuirkX += (s * 3.0 + poutWiggle * 1.2) * exagW * mouthSafe;
                microTarget.mouthQuirkY += -1.8 * exagW * mouthSafe;
                microTarget.mouthCornerL += 2.6 * exagW * mouthSafe;
                microTarget.mouthCornerR += 2.6 * exagW * mouthSafe;
                microTarget.leftBrowY += (s < 0 ? -4.2 : 1.4) * exagW;
                microTarget.rightBrowY += (s > 0 ? -4.2 : 1.4) * exagW;
                microTarget.leftBrowTilt += 5.5 * exagW;
                microTarget.rightBrowTilt += 5.5 * exagW;
                microTarget.gazeX += s * 3.0 * exagW;
                microTarget.gazeY += -1.5 * exagW;
                microTarget.leftLowerSquint += 0.24 * exagW;
                microTarget.rightLowerSquint += 0.24 * exagW;
                microTarget.headTiltDelta += s * 7.2 * exagW;
                microTarget.headYawDelta += -s * 6.0 * exagW;
                break;
              }

              case 'playful_tongue': {
                // Cheeky playful wink + sculpted tongue playfully peeking out past lower lip!
                const wag = Math.sin(elapsed * 0.015);
                microTarget.mouthOpenDelta += 11.8 * exagW * mouthSafe;
                microTarget.mouthWidthDelta += 2.8 * exagW * mouthSafe;
                microTarget.mouthQuirkX += (s * 2.8 + wag * 1.1) * exagW * mouthSafe;
                microTarget.mouthCornerL += (s < 0 ? -5.8 : -1.5) * exagW * mouthSafe;
                microTarget.mouthCornerR += (s > 0 ? -5.8 : -1.5) * exagW * mouthSafe;
                microTarget.tongueOut += 1.0 * exagW * mouthSafe;
                if (s < 0) {
                  microTarget.leftLidDelta += -0.82 * exagW;
                  microTarget.leftLowerSquint += 0.72 * exagW;
                  microTarget.rightLidDelta += 0.14 * exagW;
                  microTarget.leftBrowY += 1.6 * exagW;
                  microTarget.rightBrowY += -5.5 * exagW;
                } else {
                  microTarget.rightLidDelta += -0.82 * exagW;
                  microTarget.rightLowerSquint += 0.72 * exagW;
                  microTarget.leftLidDelta += 0.14 * exagW;
                  microTarget.rightBrowY += 1.6 * exagW;
                  microTarget.leftBrowY += -5.5 * exagW;
                }
                microTarget.eyeSquintBoost += 0.45 * exagW;
                microTarget.noseTwitch += 1.8 * exagW;
                microTarget.headTiltDelta += s * 8.5 * exagW;
                microTarget.headYawDelta += -s * 5.0 * exagW;
                break;
              }

              case 'dramatic_thinking_pout': {
                // Strong contemplative thinking pout shifted sideways with dramatic asymmetric brows & upward gaze
                microTarget.poutAmount += 0.84 * exagW * mouthSafe;
                microTarget.mouthQuirkX += s * 5.2 * exagW * mouthSafe;
                microTarget.mouthQuirkY += -1.2 * exagW * mouthSafe;
                microTarget.leftBrowY += (s > 0 ? -6.8 : 3.2) * exagW;
                microTarget.rightBrowY += (s < 0 ? -6.8 : 3.2) * exagW;
                microTarget.leftBrowTilt += (s > 0 ? -4.0 : 5.5) * exagW;
                microTarget.rightBrowTilt += (s < 0 ? -4.0 : 5.5) * exagW;
                microTarget.gazeX += s * 3.8 * exagW;
                microTarget.gazeY += -3.0 * exagW;
                microTarget.leftLowerSquint += (s < 0 ? 0.34 : 0.12) * exagW;
                microTarget.rightLowerSquint += (s > 0 ? 0.34 : 0.12) * exagW;
                microTarget.headTiltDelta += -s * 6.8 * exagW;
                microTarget.headYawDelta += s * 9.0 * exagW;
                microTarget.headPitchDelta += 4.2 * exagW;
                break;
              }

              case 'lip_bite': {
                // Playful coy lip-bite: upper sculpted teeth resting over the tucked lower lip, raised brow & slight head tilt
                microTarget.lipBite += 1.0 * exagW * mouthSafe;
                microTarget.mouthWidthDelta += 2.6 * exagW * mouthSafe;
                microTarget.mouthCornerL += (s < 0 ? -4.2 : -1.8) * exagW * mouthSafe;
                microTarget.mouthCornerR += (s > 0 ? -4.2 : -1.8) * exagW * mouthSafe;
                microTarget.mouthQuirkX += s * 1.9 * exagW * mouthSafe;
                microTarget.mouthQuirkY += -0.6 * exagW * mouthSafe;
                if (s < 0) {
                  microTarget.leftBrowY += -5.2 * exagW;
                  microTarget.leftBrowTilt += -4.5 * exagW;
                  microTarget.rightBrowY += 1.0 * exagW;
                  microTarget.rightLowerSquint += 0.38 * exagW;
                  microTarget.leftLowerSquint += 0.22 * exagW;
                } else {
                  microTarget.rightBrowY += -5.2 * exagW;
                  microTarget.rightBrowTilt += -4.5 * exagW;
                  microTarget.leftBrowY += 1.0 * exagW;
                  microTarget.leftLowerSquint += 0.38 * exagW;
                  microTarget.rightLowerSquint += 0.22 * exagW;
                }
                microTarget.leftLidDelta += -0.10 * exagW;
                microTarget.rightLidDelta += -0.10 * exagW;
                microTarget.eyeSquintBoost += 0.34 * exagW;
                microTarget.gazeX += -s * 2.4 * exagW;
                microTarget.gazeY += -0.9 * exagW;
                microTarget.headTiltDelta += s * 6.6 * exagW;
                microTarget.headYawDelta += s * 5.2 * exagW;
                microTarget.headPitchDelta += -2.6 * exagW;
                break;
              }

              case 'cheeky_wink_smile': {
                // Big playful wink + wide teeth-showing smile
                microTarget.mouthOpenDelta += 9.8 * exagW * (isActivelyTalking ? 0.35 : 1);
                microTarget.mouthWidthDelta += 7.8 * exagW * (isActivelyTalking ? 0.45 : 1);
                microTarget.mouthCornerL += (s < 0 ? -8.4 : -5.6) * exagW * (isActivelyTalking ? 0.55 : 1);
                microTarget.mouthCornerR += (s > 0 ? -8.4 : -5.6) * exagW * (isActivelyTalking ? 0.55 : 1);
                microTarget.mouthQuirkX += s * 2.2 * exagW * mouthSafe;
                if (s < 0) {
                  microTarget.leftLidDelta += -0.88 * exagW;
                  microTarget.leftLowerSquint += 0.80 * exagW;
                  microTarget.rightLidDelta += 0.14 * exagW;
                  microTarget.rightLowerSquint += 0.28 * exagW;
                  microTarget.leftBrowY += 2.2 * exagW;
                  microTarget.rightBrowY += -5.4 * exagW;
                } else {
                  microTarget.rightLidDelta += -0.88 * exagW;
                  microTarget.rightLowerSquint += 0.80 * exagW;
                  microTarget.leftLidDelta += 0.14 * exagW;
                  microTarget.leftLowerSquint += 0.28 * exagW;
                  microTarget.rightBrowY += 2.2 * exagW;
                  microTarget.leftBrowY += -5.4 * exagW;
                }
                microTarget.eyeSquintBoost += 0.56 * exagW;
                microTarget.noseTwitch += 1.6 * exagW;
                microTarget.headTiltDelta += s * 7.8 * exagW;
                microTarget.headYawDelta += -s * 4.5 * exagW;
                break;
              }

              case 'puffed_cheeks_pout': {
                // Cute inflated cheeks + tiny pressed playful pout + big wide eyes
                const puffPulse = 0.5 + 0.5 * Math.sin(elapsed * 0.008);
                microTarget.cheekPuff += (0.94 + puffPulse * 0.14) * exagW * mouthSafe;
                microTarget.poutAmount += 0.92 * exagW * mouthSafe;
                microTarget.lipPress += 0.34 * exagW * mouthSafe;
                microTarget.mouthQuirkY += -1.5 * exagW * mouthSafe;
                microTarget.mouthCornerL += 2.0 * exagW * mouthSafe;
                microTarget.mouthCornerR += 2.0 * exagW * mouthSafe;
                microTarget.leftLidDelta += 0.22 * exagW;
                microTarget.rightLidDelta += 0.22 * exagW;
                microTarget.leftBrowY += -4.2 * exagW;
                microTarget.rightBrowY += -4.2 * exagW;
                microTarget.gazeX += s * 2.2 * exagW;
                microTarget.gazeY += -1.0 * exagW;
                microTarget.headTiltDelta += s * 5.8 * exagW;
                microTarget.headPitchDelta += -2.0 * exagW;
                break;
              }

              case 'flirty_smirk_brow': {
                // Dramatic single raised eyebrow + mischievous crooked grin
                microTarget.mouthOpenDelta += 4.2 * exagW * mouthSafe;
                microTarget.mouthWidthDelta += 4.8 * exagW * mouthSafe;
                microTarget.mouthQuirkX += s * 4.2 * exagW * mouthSafe;
                microTarget.mouthCornerL += (s < 0 ? -7.8 : 1.0) * exagW * (isActivelyTalking ? 0.55 : 1);
                microTarget.mouthCornerR += (s > 0 ? -7.8 : 1.0) * exagW * (isActivelyTalking ? 0.55 : 1);
                if (s > 0) {
                  microTarget.rightBrowY += -8.2 * exagW;
                  microTarget.rightBrowTilt += -7.5 * exagW;
                  microTarget.leftBrowY += 2.2 * exagW;
                  microTarget.leftLidDelta += -0.18 * exagW;
                  microTarget.leftLowerSquint += 0.44 * exagW;
                  microTarget.rightLidDelta += 0.14 * exagW;
                } else {
                  microTarget.leftBrowY += -8.2 * exagW;
                  microTarget.leftBrowTilt += -7.5 * exagW;
                  microTarget.rightBrowY += 2.2 * exagW;
                  microTarget.rightLidDelta += -0.18 * exagW;
                  microTarget.rightLowerSquint += 0.44 * exagW;
                  microTarget.leftLidDelta += 0.14 * exagW;
                }
                microTarget.eyeSquintBoost += 0.36 * exagW;
                microTarget.gazeX += -s * 2.2 * exagW;
                microTarget.headTiltDelta += -s * 5.4 * exagW;
                microTarget.headYawDelta += s * 6.5 * exagW;
                microTarget.headPitchDelta += -2.2 * exagW;
                break;
              }

              case 'eye_roll_skeptic': {
                // Classic live-debate skeptical eye-roll sweeping upward & sideways with raised brow + wry corner mouth
                const rollT = clamp(elapsed / Math.max(1, totalMs), 0, 1);
                const sweepAngle = rollT * Math.PI;
                microTarget.gazeX += Math.cos(sweepAngle) * s * 4.4 * exagW;
                microTarget.gazeY += (-3.8 * Math.sin(sweepAngle) - 1.2) * exagW;
                microTarget.leftBrowY += (s < 0 ? -6.4 : 1.6) * exagW;
                microTarget.rightBrowY += (s > 0 ? -6.4 : 1.6) * exagW;
                microTarget.leftLidDelta += -0.14 * exagW;
                microTarget.rightLidDelta += -0.14 * exagW;
                microTarget.mouthQuirkX += -s * 3.8 * exagW * mouthSafe;
                microTarget.lipPress += 0.34 * exagW * mouthSafe;
                microTarget.mouthCornerL += (s < 0 ? 2.2 : -1.8) * exagW * mouthSafe;
                microTarget.mouthCornerR += (s > 0 ? 2.2 : -1.8) * exagW * mouthSafe;
                microTarget.headTiltDelta += -s * 6.2 * exagW;
                microTarget.headPitchDelta += 2.8 * exagW;
                break;
              }

              case 'shocked_blink_gasp': {
                // Wide-eyed dramatic surprise with quick double-blink pulse, lifted brows & subtle recoil pitch
                const blinkPulse = Math.max(0, Math.sin(elapsed * 0.026));
                const blinkDip = blinkPulse > 0.84 ? -0.72 : 0.32;
                microTarget.leftLidDelta += blinkDip * exagW;
                microTarget.rightLidDelta += blinkDip * exagW;
                microTarget.leftBrowY += -8.8 * exagW;
                microTarget.rightBrowY += -8.8 * exagW;
                microTarget.mouthOpenDelta += 14.5 * exagW * (isActivelyTalking ? 0.35 : 1);
                microTarget.mouthWidthDelta += -4.2 * exagW * mouthSafe;
                microTarget.nostrilFlare += 0.24 * exagW;
                microTarget.headPitchDelta += 5.4 * exagW;
                microTarget.headTiltDelta += s * 3.8 * exagW;
                break;
              }

              case 'smug_chuckle': {
                // Confident amused chuckle with rhythmic head nod, asymmetric grin & twinkling eye squint
                const nodWave = Math.sin(elapsed * 0.017);
                const bounce = 0.5 + 0.5 * nodWave;
                microTarget.mouthCornerL += (s < 0 ? -7.4 : -3.4) * exagW * (isActivelyTalking ? 0.55 : 1);
                microTarget.mouthCornerR += (s > 0 ? -7.4 : -3.4) * exagW * (isActivelyTalking ? 0.55 : 1);
                microTarget.mouthOpenDelta += (7.5 + bounce * 3.2) * exagW * (isActivelyTalking ? 0.3 : 1);
                microTarget.mouthWidthDelta += 5.4 * exagW * (isActivelyTalking ? 0.45 : 1);
                microTarget.leftLowerSquint += (0.58 + bounce * 0.18) * exagW;
                microTarget.rightLowerSquint += (0.58 + bounce * 0.18) * exagW;
                microTarget.eyeSquintBoost += 0.52 * exagW;
                microTarget.leftBrowY += (-2.8 - bounce * 2.2) * exagW;
                microTarget.rightBrowY += (-4.2 - bounce * 2.2) * exagW;
                microTarget.headPitchDelta += (nodWave * 4.6 - 1.2) * exagW;
                microTarget.headTiltDelta += s * 4.8 * exagW;
                break;
              }

              case 'emphatic_brow_nod': {
                // Sharp journalistic emphasis: crisp double-nod + expressive brow lift driving a key point home
                const nodBeat = Math.sin(elapsed * 0.018);
                microTarget.leftBrowY += (-6.2 * Math.max(0, nodBeat) - 1.8) * exagW;
                microTarget.rightBrowY += (-6.2 * Math.max(0, nodBeat) - 1.8) * exagW;
                microTarget.leftLidDelta += 0.14 * exagW;
                microTarget.rightLidDelta += 0.14 * exagW;
                microTarget.headPitchDelta += (-4.8 * nodBeat - 1.5) * exagW;
                microTarget.headTiltDelta += s * 3.2 * exagW;
                microTarget.mouthCornerL += -1.8 * exagW * (isActivelyTalking ? 0.5 : 1);
                microTarget.mouthCornerR += -1.8 * exagW * (isActivelyTalking ? 0.5 : 1);
                break;
              }

              case 'disbelief_headshake': {
                // Expressive horizontal head-shake ("não acredito nisso!") with skeptical brows & pursed mouth
                const shake = Math.sin(elapsed * 0.019);
                microTarget.headYawDelta += shake * 11.5 * exagW;
                microTarget.headTiltDelta += (shake * 3.4 + s * 2.6) * exagW;
                microTarget.leftBrowY += (s < 0 ? -5.0 : 2.6) * exagW;
                microTarget.rightBrowY += (s > 0 ? -5.0 : 2.6) * exagW;
                microTarget.leftBrowTilt += 5.2 * exagW;
                microTarget.rightBrowTilt += 5.2 * exagW;
                microTarget.leftLowerSquint += 0.36 * exagW;
                microTarget.rightLowerSquint += 0.36 * exagW;
                microTarget.lipPress += 0.42 * exagW * mouthSafe;
                microTarget.mouthQuirkX += s * 3.2 * exagW * mouthSafe;
                microTarget.mouthCornerL += 1.8 * exagW * mouthSafe;
                microTarget.mouthCornerR += 1.8 * exagW * mouthSafe;
                break;
              }
            }
          }
        }
      }

      // Smoothly interpolate all micro-expression channels (dt-normalized)
      const mcCur = me.current;
      mcCur.mouthQuirkX = dtLerp(mcCur.mouthQuirkX, microTarget.mouthQuirkX, 0.19);
      mcCur.mouthQuirkY = dtLerp(mcCur.mouthQuirkY, microTarget.mouthQuirkY, 0.19);
      mcCur.mouthCornerL = dtLerp(mcCur.mouthCornerL, microTarget.mouthCornerL, 0.19);
      mcCur.mouthCornerR = dtLerp(mcCur.mouthCornerR, microTarget.mouthCornerR, 0.19);
      mcCur.mouthWidthDelta = dtLerp(mcCur.mouthWidthDelta, microTarget.mouthWidthDelta, 0.19);
      mcCur.mouthOpenDelta = dtLerp(mcCur.mouthOpenDelta, microTarget.mouthOpenDelta, 0.24);
      mcCur.lipPress = dtLerp(mcCur.lipPress, microTarget.lipPress, 0.19);
      mcCur.poutAmount = dtLerp(mcCur.poutAmount, microTarget.poutAmount, 0.22);
      mcCur.tongueOut = dtLerp(mcCur.tongueOut, microTarget.tongueOut, 0.24);
      mcCur.laughBounce = dtLerp(mcCur.laughBounce, microTarget.laughBounce, 0.24);
      mcCur.lipBite = dtLerp(mcCur.lipBite, microTarget.lipBite, 0.24);
      mcCur.cheekPuff = dtLerp(mcCur.cheekPuff, microTarget.cheekPuff, 0.20);
      mcCur.noseTwitch = dtLerp(mcCur.noseTwitch, microTarget.noseTwitch, 0.24);
      mcCur.noseShiftX = dtLerp(mcCur.noseShiftX, microTarget.noseShiftX, 0.28);
      mcCur.nostrilFlare = dtLerp(mcCur.nostrilFlare, microTarget.nostrilFlare, 0.22);
      mcCur.noseScrunch = dtLerp(mcCur.noseScrunch, microTarget.noseScrunch, 0.22);
      mcCur.leftLidDelta = dtLerp(mcCur.leftLidDelta, microTarget.leftLidDelta, 0.24);
      mcCur.rightLidDelta = dtLerp(mcCur.rightLidDelta, microTarget.rightLidDelta, 0.24);
      mcCur.leftLowerSquint = dtLerp(mcCur.leftLowerSquint, microTarget.leftLowerSquint, 0.22);
      mcCur.rightLowerSquint = dtLerp(mcCur.rightLowerSquint, microTarget.rightLowerSquint, 0.22);
      mcCur.leftBrowY = dtLerp(mcCur.leftBrowY, microTarget.leftBrowY, 0.22);
      mcCur.rightBrowY = dtLerp(mcCur.rightBrowY, microTarget.rightBrowY, 0.22);
      mcCur.leftBrowTilt = dtLerp(mcCur.leftBrowTilt, microTarget.leftBrowTilt, 0.22);
      mcCur.rightBrowTilt = dtLerp(mcCur.rightBrowTilt, microTarget.rightBrowTilt, 0.22);
      mcCur.gazeX = dtLerp(mcCur.gazeX, microTarget.gazeX, 0.24);
      mcCur.gazeY = dtLerp(mcCur.gazeY, microTarget.gazeY, 0.24);
      mcCur.headTiltDelta = dtLerp(mcCur.headTiltDelta, microTarget.headTiltDelta, 0.13);
      mcCur.headYawDelta = dtLerp(mcCur.headYawDelta, microTarget.headYawDelta, 0.13);
      mcCur.headPitchDelta = dtLerp(mcCur.headPitchDelta, microTarget.headPitchDelta, 0.13);
      mcCur.eyeSquintBoost = dtLerp(mcCur.eyeSquintBoost, microTarget.eyeSquintBoost, 0.20);

      // Responsive, natural formant-driven viseme + syllable-valley lip closure + exaggerated pout/open/lip-bite support
      const base = restLipRef.current;
      const totalPout = clamp(mcCur.poutAmount + handEngineRef.current.faceCoop.poutAmount, 0, 1.15);
      const totalLipBite = clamp(mcCur.lipBite, 0, 1.15);
      let targetWidth = base.width + mcCur.mouthWidthDelta - totalPout * 16.5;
      let targetOpen = 0.22 + (isActivelyTalking ? 0 : Math.max(0, mcCur.mouthOpenDelta));
      let targetUpperLip = base.upper * (1 - mcCur.lipPress * 0.26) + totalPout * 2.9 - totalLipBite * 0.55;
      let targetLowerLip = base.lower * (1 - mcCur.lipPress * 0.24) + totalPout * 3.8 + totalLipBite * 1.45;
      let targetCornerCurve = base.curve + totalPout * 2.2 - totalLipBite * 2.0;
      let targetVibration = 0;
      let targetLipContact = !isActivelyTalking
        ? clamp(0.18 + Math.max(0, mcCur.lipPress) * 0.8 + totalPout * 0.45 + totalLipBite * 0.35, 0, 1)
        : 0;

      if (showTeethPreviewRef.current && !isActivelyTalking && totalLipBite < 0.2) {
        targetOpen = Math.max(targetOpen, 8.8);
        targetWidth += 5.4;
        targetCornerCurve -= 4.8;
        targetLipContact = 0;
      }

      if (isActivelyTalking && (sp.fastEnergy > 0.02 || sp.smoothSibilance > 0.35)) {
        const energy = clamp(sp.fastEnergy, 0, 1.0);
        const sibilance = sp.smoothSibilance;
        const roundness = sp.smoothRoundness;
        const spread = sp.smoothSpread;

        // Crisp vowel-nucleus vs. consonant-closure articulation:
        // Timeline samples already have single-stage fricative rejection & ±60ms valley contrast; avoid double-gating soft syllables!
        const gatedEnergy = useSyncedTimeline
          ? clamp((energy - 0.025) / 0.975, 0, 1)
          : (() => {
              const adaptiveFloor = Math.min(0.30, sp.slowEnergy * 0.48 + 0.04);
              return clamp((energy - adaptiveFloor) / Math.max(0.26, 1 - adaptiveFloor), 0, 1);
            })();

        const syllableCurve = Math.pow(gatedEnergy, useSyncedTimeline ? 1.02 : 1.22);
        const stressBoost = gatedEnergy > 0.03 ? sp.smoothStress * 5.2 : 0;

        const baseOpen = syllableCurve * 21.8 + stressBoost;
        // Sibilants ('s', 'z', 'ch', 'f') hold a narrow dental aperture (~2.2px) while voiced vowels open full
        const sibilantAperture = sibilance > 0.40 && gatedEnergy < 0.14 ? 2.2 * sibilance : 0;
        const sibAtten = useSyncedTimeline ? 0.30 : 0.72;
        const shapedOpen = clamp(
          Math.max(sibilantAperture, baseOpen * (1 - sibilance * sibAtten) * (1 - roundness * 0.16)),
          0,
          24.5
        );
        targetOpen = shapedOpen;

        const closureBlend = clamp(smoothstep(2.4, 0.18, targetOpen), 0, 1);
        targetLipContact = closureBlend * 0.90;

        const openWidth = clamp(
          base.width + 1.4 + spread * 11.5 - roundness * 14.5 + sibilance * 4.2 + gatedEnergy * 2.0 + mcCur.mouthWidthDelta * 0.28,
          29,
          57
        );
        const closedWidth = clamp(
          base.width - 1.4 - roundness * 4.0 + spread * 2.2 + mcCur.mouthWidthDelta * 0.25,
          30,
          52
        );
        targetWidth = lerp(openWidth, closedWidth, closureBlend);

        targetUpperLip = lerp(base.upper + roundness * 1.8 - spread * 0.45 + gatedEnergy * 0.35, base.upper * 0.92, closureBlend);
        targetLowerLip = lerp(base.lower + roundness * 2.1 - spread * 0.4 + gatedEnergy * 0.5, base.lower * 0.92, closureBlend);
        targetCornerCurve = lerp(
          base.curve - spread * 3.0 - sp.smoothBrightness * 1.8 + roundness * 2.2,
          base.curve + 0.4 - spread * 1.0,
          closureBlend
        );

        const voicedFactor = gatedEnergy * (1 - sibilance * 0.55) * (1 - closureBlend);
        const vibWave = Math.sin(time * 0.044) * 0.65 + Math.cos(time * 0.074) * 0.35;
        targetVibration = vibWave * (voicedFactor * 0.72 + sp.smoothStress * 0.42);

        sp.prevFastEnergy = energy;
      } else {
        sp.openSinceTime = 0;
        sp.prevFastEnergy = 0;
      }

      if (curSentiment === Sentiment.HAPPY) {
        targetCornerCurve -= 6.2;
        targetWidth += 4.2;
      } else if (curSentiment === Sentiment.SURPRISED) {
        if (isActivelyTalking) {
          targetOpen = Math.min(25, targetOpen + smoothstep(2.5, 6.5, targetOpen) * 2.4);
        } else {
          targetOpen = Math.max(targetOpen, 6.5);
        }
        targetWidth -= 4.0;
      } else if (curSentiment === Sentiment.SAD || curSentiment === Sentiment.ANGRY) {
        targetCornerCurve += 5.2;
      } else if (curSentiment === Sentiment.DOUBTFUL) {
        targetCornerCurve += 2.2;
        targetWidth -= 3;
      }

      targetWidth = clamp(targetWidth, 21, 63);
      if (totalPout > 0.25 && !isActivelyTalking) {
        // Subtle tiny round center parting when doing a strong expressive "bico"
        targetOpen = Math.min(targetOpen, 0.65 + totalPout * 0.55);
      }
      if (totalLipBite > 0.12 && !isActivelyTalking) {
        // Gentle parting where the upper incisors rest playfully on top of the tucked lower lip
        targetOpen = Math.min(targetOpen, 1.45 + totalLipBite * 1.15);
      }
      if (mcCur.lipPress > 0.12 && !isActivelyTalking) {
        targetOpen = Math.min(targetOpen, 0.12);
        targetLipContact = Math.max(targetLipContact, clamp(mcCur.lipPress, 0, 1));
      }

      const openLerp = useSyncedTimeline
        ? targetOpen > sp.mouth.open
          ? 1.0
          : 0.99
        : targetOpen > sp.mouth.open
          ? 0.93
          : 0.86;
      const lipShapeLerp = useSyncedTimeline ? 0.94 : 0.78;
      sp.mouth = {
        width: dtLerp(sp.mouth.width, targetWidth, useSyncedTimeline ? 0.95 : 0.76),
        open: dtLerp(sp.mouth.open, targetOpen, openLerp),
        upperLipThickness: dtLerp(sp.mouth.upperLipThickness, targetUpperLip, lipShapeLerp),
        lowerLipThickness: dtLerp(sp.mouth.lowerLipThickness, targetLowerLip, lipShapeLerp),
        cornerCurve: dtLerp(sp.mouth.cornerCurve, targetCornerCurve, useSyncedTimeline ? 0.90 : 0.74),
        vibration: dtLerp(sp.mouth.vibration, targetVibration, 0.90),
        lipContact: dtLerp(sp.mouth.lipContact, targetLipContact, 0.98),
      };

      // Smoothly animate expression shadow intensities
      sp.expr = {
        happy: dtLerp(sp.expr.happy, curSentiment === Sentiment.HAPPY ? 1 : 0, 0.12),
        angry: dtLerp(sp.expr.angry, curSentiment === Sentiment.ANGRY ? 1 : 0, 0.12),
        sad: dtLerp(sp.expr.sad, curSentiment === Sentiment.SAD ? 1 : 0, 0.12),
        surprised: dtLerp(
          sp.expr.surprised,
          curSentiment === Sentiment.SURPRISED || curSentiment === Sentiment.FEARFUL ? 1 : 0,
          0.14
        ),
        doubtful: dtLerp(
          sp.expr.doubtful,
          curSentiment === Sentiment.DOUBTFUL || curStatus === AgentStatus.THINKING ? 1 : 0,
          0.12
        ),
      };

      // Speech-driven intonation & natural breathing gestures
      if (isActivelyTalking) {
        sp.headPhase += (0.045 + sp.fastEnergy * 0.04) * dt;
      } else {
        sp.headPhase += 0.012 * dt;
      }

      const speechEyebrowLift = isActivelyTalking
        ? -(sp.smoothStress * 13 + sp.fastEnergy * 3.0 + sp.smoothBrightness * 2.5)
        : 0;
      const speechEyebrowTilt = isActivelyTalking
        ? Math.sin(sp.headPhase * 0.7) * (sp.smoothStress * 7.5 + sp.fastEnergy * 2.2)
        : 0;
      const laughNodBounce = mcCur.laughBounce * Math.sin(time * 0.022) * 3.8;
      const speechHeadNodY = (isActivelyTalking
        ? sp.smoothStress * 4.2 + Math.sin(sp.headPhase * 1.4) * sp.fastEnergy * 1.8
        : Math.sin(time / 2200) * 1.1) + laughNodBounce;
      const speechHeadTilt = isActivelyTalking
        ? Math.sin(sp.headPhase * 0.55) * (2.6 + sp.fastEnergy * 3.4) + sp.smoothStress * 2.8 * Math.cos(sp.headPhase * 0.9)
        : Math.sin(time / 3100) * 1.1;
      const speechEyeWiden = isActivelyTalking && !isBlinkingRef.current
        ? clamp(sp.smoothStress * 0.22 + sp.fastEnergy * 0.05, 0, 0.24)
        : 0;

      // Eye gaze & interactive head yaw targets (read from ref for zero React re-renders)
      const activeMouse = mouseTargetRef?.current ?? mousePropRef.current;
      const mouseMoved =
        Math.abs(activeMouse.x - sp.lastMouseX) > 0.0025 ||
        Math.abs(activeMouse.y - sp.lastMouseY) > 0.0025;
      if (mouseMoved) {
        sp.lastMouseX = activeMouse.x;
        sp.lastMouseY = activeMouse.y;
        sp.lastMouseMoveTime = time;
      }

      const isMouseRecent =
        !curIsCameraOn &&
        sp.lastMouseMoveTime > 0 &&
        time - sp.lastMouseMoveTime < 2800;
      sp.mouseInfluence = dtLerp(
        sp.mouseInfluence,
        isMouseRecent ? 1 : 0,
        isMouseRecent ? 0.1 : 0.025
      );

      // Compute natural smooth head yaw rotation (up to ±45 degrees)
      const fc = handEngineRef.current.faceCoop;
      let finalHeadYawTarget = 0;
      if (headYawOverrideRef.current !== null && headYawOverrideRef.current !== undefined) {
        finalHeadYawTarget = clamp(headYawOverrideRef.current, -MAX_HEAD_YAW, MAX_HEAD_YAW);
      } else if (dragStateRef.current.active) {
        finalHeadYawTarget = clamp(dragStateRef.current.targetYaw, -MAX_HEAD_YAW, MAX_HEAD_YAW);
      } else {
        let autoYaw = 0;
        if (isActivelyTalking) {
          autoYaw =
            Math.sin(sp.headPhase * 0.36) * (10 + sp.fastEnergy * 14) +
            Math.cos(sp.headPhase * 0.2) * 6.5 +
            sp.smoothStress * 4.5 * Math.sin(sp.headPhase * 0.62);
        } else if (curStatus === AgentStatus.THINKING) {
          autoYaw = 24 + Math.sin(time / 1900) * 7.5;
        } else if (curIsCameraOn) {
          autoYaw = Math.sin(time / 3200) * 14 + Math.cos(time / 5400) * 5.5;
        } else {
          autoYaw =
            targetsRef.current.headYaw +
            Math.sin(time / 3600) * 11 +
            Math.cos(time / 6100) * 5.5;
        }

        const mouseYaw = clamp(activeMouse.x * 52, -MAX_HEAD_YAW, MAX_HEAD_YAW);
        const mouseBlend = isActivelyTalking ? sp.mouseInfluence * 0.38 : sp.mouseInfluence;
        finalHeadYawTarget = clamp(lerp(autoYaw, mouseYaw, mouseBlend) + mcCur.headYawDelta + fc.headYaw, -MAX_HEAD_YAW, MAX_HEAD_YAW);
      }

      const prevHeadYaw = sp.headYawCurrent;
      const yawLerp =
        dragStateRef.current.active || headYawOverrideRef.current !== null
          ? 0.22
          : HEAD_YAW_LERP_FACTOR;
      sp.headYawCurrent = dtLerp(sp.headYawCurrent, finalHeadYawTarget, yawLerp);
      const headYawVelocity = sp.headYawCurrent - prevHeadYaw;

      // Vertical head pitch up to ±45 degrees (+45° up, -45° down)
      let finalHeadPitchTarget = 0;
      if (headPitchOverrideRef.current !== null && headPitchOverrideRef.current !== undefined) {
        finalHeadPitchTarget = clamp(headPitchOverrideRef.current, -MAX_HEAD_PITCH, MAX_HEAD_PITCH);
      } else if (dragStateRef.current.active) {
        finalHeadPitchTarget = clamp(dragStateRef.current.targetPitch, -MAX_HEAD_PITCH, MAX_HEAD_PITCH);
      } else {
        let autoPitch = 0;
        if (isActivelyTalking) {
          autoPitch =
            Math.sin(sp.headPhase * 0.42) * (4.5 + sp.smoothStress * 6.5) +
            Math.cos(sp.headPhase * 0.24) * 2.8;
        } else if (curStatus === AgentStatus.THINKING) {
          autoPitch = 12 + Math.sin(time / 2100) * 4.0;
        } else if (curSentiment === Sentiment.SAD) {
          autoPitch = -9 + Math.sin(time / 3400) * 2.5;
        } else if (curSentiment === Sentiment.SURPRISED) {
          autoPitch = 6 + Math.sin(time / 2800) * 2.0;
        } else {
          autoPitch =
            targetsRef.current.headPitch +
            Math.sin(time / 4100) * 4.5 +
            Math.cos(time / 6800) * 2.2;
        }
        const mousePitch = clamp(-activeMouse.y * 26, -MAX_HEAD_PITCH, MAX_HEAD_PITCH);
        const mouseBlend = isActivelyTalking ? sp.mouseInfluence * 0.32 : sp.mouseInfluence * 0.72;
        finalHeadPitchTarget = clamp(lerp(autoPitch, mousePitch, mouseBlend) + mcCur.headPitchDelta + fc.headPitch, -MAX_HEAD_PITCH, MAX_HEAD_PITCH);
      }

      const pitchLerp =
        dragStateRef.current.active || headPitchOverrideRef.current !== null
          ? 0.22
          : HEAD_PITCH_LERP_FACTOR;
      sp.headPitchCurrent = dtLerp(sp.headPitchCurrent, finalHeadPitchTarget, pitchLerp);

      // Secondary spring-inertia physics for organic flowing hair sway
      const yawSympatheticTilt = sp.headYawCurrent * 0.055;
      const finalHeadTiltTarget = targetsRef.current.headTilt + speechHeadTilt + yawSympatheticTilt + mcCur.headTiltDelta + fc.headTilt;
      const prevHeadTilt = sp.headTiltCurrent;
      sp.headTiltCurrent = dtLerp(sp.headTiltCurrent, finalHeadTiltTarget, HEAD_LERP_FACTOR);
      const headTiltVelocity = sp.headTiltCurrent - prevHeadTilt;

      const gentleBreeze = Math.sin(time / 1750) * 1.7 + Math.cos(time / 2850) * 0.85;
      const speechBounce = isActivelyTalking ? Math.sin(sp.headPhase * 1.2) * (1.2 + sp.smoothStress * 2.4) : 0;
      const hairTarget =
        -sp.headTiltCurrent * 0.65 -
        headTiltVelocity * 6.5 -
        headYawVelocity * 2.1 +
        gentleBreeze +
        speechBounce +
        fc.hairImpulse;
      sp.hairSwayVel = (sp.hairSwayVel + (hairTarget - sp.hairSwayPos) * 0.055 * dt) * Math.pow(0.84, dt);
      sp.hairSwayPos += sp.hairSwayVel * dt;

      const yawGazeBias = (sp.headYawCurrent / MAX_HEAD_YAW) * curMaxPupilX * 0.35;
      if (curIsCameraOn) {
        targetsRef.current.pupilX = clamp(Math.sin(time / 2300) * 1.5 + mcCur.gazeX + fc.gazeX, -curMaxPupilX, curMaxPupilX);
        targetsRef.current.pupilY = clamp(-1.6 + Math.cos(time / 3100) * 0.8 + mcCur.gazeY + fc.gazeY, -curMaxPupilY, curMaxPupilY);
      } else if (curStatus === AgentStatus.IDLE || curStatus === AgentStatus.LISTENING) {
        const mousePupilX = clamp(activeMouse.x * curMaxPupilX, -curMaxPupilX, curMaxPupilX);
        targetsRef.current.pupilX = clamp(
          lerp(yawGazeBias, mousePupilX, Math.max(0.35, sp.mouseInfluence)) + mcCur.gazeX + fc.gazeX,
          -curMaxPupilX,
          curMaxPupilX
        );
        targetsRef.current.pupilY = clamp(activeMouse.y * curMaxPupilY + mcCur.gazeY + fc.gazeY, -curMaxPupilY, curMaxPupilY);
      } else if (curStatus === AgentStatus.THINKING) {
        targetsRef.current.pupilX = clamp(3 + Math.sin(time / 1300) * 1.8 + mcCur.gazeX * 0.7 + fc.gazeX * 0.6, -curMaxPupilX, curMaxPupilX);
        targetsRef.current.pupilY = clamp(-curMaxPupilY * 0.85 + mcCur.gazeY * 0.5 + fc.gazeY * 0.5, -curMaxPupilY, curMaxPupilY);
      } else {
        targetsRef.current.pupilX = clamp(
          Math.sin(time / 1500) * 2.4 + sp.smoothStress * Math.sin(sp.headPhase) * 1.2 + yawGazeBias * 0.5 + mcCur.gazeX * 0.8 + fc.gazeX * 0.85,
          -curMaxPupilX,
          curMaxPupilX
        );
        targetsRef.current.pupilY = clamp(Math.cos(time / 2200) * (curMaxPupilY * 0.45) - sp.smoothStress * 0.6 + mcCur.gazeY * 0.7 + fc.gazeY * 0.85, -curMaxPupilY, curMaxPupilY);
      }

      let finalEyebrowVPosTarget = targetsRef.current.eyebrowVPos + speechEyebrowLift;
      let finalEyebrowTiltTarget = targetsRef.current.eyebrowTilt + speechEyebrowTilt;

      if ((curStatus === AgentStatus.IDLE || curStatus === AgentStatus.LISTENING) && curSentiment === Sentiment.NEUTRAL) {
        finalEyebrowVPosTarget += Math.sin(time / 1500) * 1.6;
      } else if (curStatus === AgentStatus.THINKING) {
        finalEyebrowVPosTarget += Math.sin(time / 1100) * 2.2;
        finalEyebrowTiltTarget += Math.cos(time / 1400) * 2.8;
      }

      // Natural periodic biological blink engine (fast snap-close, brief full-closure beat, smoother ease-out reopen + occasional double-blink)
      const bl = blinkStateRef.current;
      if (bl.phase === 'idle') {
        bl.closure = 0;
        if (time >= bl.nextBlinkAt) {
          bl.phase = 'closing';
          bl.phaseStart = time;
          bl.closeDuration = 66 + Math.random() * 22;
          bl.holdDuration = 26 + Math.random() * 18;
          bl.openDuration = 120 + Math.random() * 48;
          if (!bl.doubleBlinkPending) {
            bl.blinkDepth = 1;
            bl.doubleBlinkPending = Math.random() < 0.18;
          } else {
            bl.blinkDepth = Math.random() < 0.65 ? 1 : 0.88;
            bl.doubleBlinkPending = false;
          }
        }
      } else if (bl.phase === 'closing') {
        const t = clamp((time - bl.phaseStart) / bl.closeDuration, 0, 1);
        bl.closure = (1 - Math.pow(1 - t, 2.2)) * bl.blinkDepth;
        if (t >= 1) {
          bl.phase = 'closed';
          bl.phaseStart = time;
          bl.closure = bl.blinkDepth;
        }
      } else if (bl.phase === 'closed') {
        bl.closure = bl.blinkDepth;
        if (time - bl.phaseStart >= bl.holdDuration) {
          bl.phase = 'opening';
          bl.phaseStart = time;
        }
      } else if (bl.phase === 'opening') {
        const t = clamp((time - bl.phaseStart) / bl.openDuration, 0, 1);
        bl.closure = Math.pow(1 - t, 2.35) * bl.blinkDepth;
        if (t >= 1) {
          bl.phase = 'idle';
          bl.closure = 0;
          if (bl.doubleBlinkPending) {
            bl.nextBlinkAt = time + 115 + Math.random() * 65;
          } else {
            const cadenceBase =
              curStatus === AgentStatus.SPEAKING || curStatus === AgentStatus.THINKING
                ? 2100 + Math.random() * 2800
                : 2500 + Math.random() * 3400;
            bl.nextBlinkAt = time + cadenceBase;
          }
        }
      }

      isBlinkingRef.current = bl.phase !== 'idle';
      const restingEyeLidTarget = clamp(targetsRef.current.eyeLidPos + speechEyeWiden, 0, 1);
      bl.restingLid = dtLerp(bl.restingLid, restingEyeLidTarget, EYELID_REST_LERP_FACTOR);
      const currentEyeLidPos = clamp(bl.restingLid * (1 - bl.closure), 0, 1);

      // Subtle orbicularis eyebrow micro-dip accompanying each blink
      finalEyebrowVPosTarget += bl.closure * 1.15;

      // Multi-zone natural breathing synchronized with speech (diaphragm/belly -> lungs/ribcage -> bust/chest)
      const be = breathEngineRef.current;
      const dtMs = dt * 16.667;
      const speechBreathActive = isActivelyTalking || (curStatus === AgentStatus.SPEAKING && sp.fastEnergy > 0.02);

      if (speechBreathActive) {
        // Trigger a crisp, natural pre-phrase inhale when speech starts or resumes after a sentence pause
        if (!be.wasTalking && be.silentMs > 190) {
          be.inhaleBoost = clamp(be.inhaleBoost + (be.silentMs > 650 ? 0.72 : 0.48), 0, 1.0);
          be.lungReserve = clamp(be.lungReserve + 0.34, 0, 1);
        }
        be.wasTalking = true;
        be.silentMs = 0;
        be.talkingMs += dtMs;
        // Gradual realistic lung air depletion proportional to voice energy during sustained phonation
        be.lungReserve = clamp(be.lungReserve - (0.000095 + sp.fastEnergy * 0.00038) * dtMs, 0.14, 1.0);
      } else {
        if (be.wasTalking && curStatus === AgentStatus.SPEAKING && be.lungReserve < 0.62) {
          // Catching a quick breath between spoken phrases
          be.inhaleBoost = clamp(be.inhaleBoost + 0.56, 0, 1.0);
        }
        be.wasTalking = false;
        be.silentMs += dtMs;
        be.talkingMs = 0;
        // Relax smoothly back to calm resting lung reserve
        be.lungReserve = dtLerp(be.lungReserve, 0.54 + breathCycle * 0.22, 0.045);
      }
      // Decay quick inspiratory boost organically
      be.inhaleBoost = dtLerp(be.inhaleBoost, 0, speechBreathActive ? 0.085 : 0.055);

      // Calm organic resting tidal phases: diaphragm/belly leads (+0.42 rad), lungs follow (0 rad), bust follows gently (-0.26 rad)
      const calmBellyWave = Math.pow(0.5 + 0.5 * Math.sin(breathPhase + 0.42), 1.30) * 2 - 1;
      const calmLungWave = breathCycle;
      const calmBustWave = Math.pow(0.5 + 0.5 * Math.sin(breathPhase - 0.26), 1.38) * 2 - 1;

      const laughPulse = mcCur.laughBounce * Math.sin(time * 0.024);
      const speechMix = curStatus === AgentStatus.SPEAKING ? 0.82 : isActivelyTalking ? 0.72 : 0;

      // Lung / ribcage channel: calm tidal breath + pre-phrase inhale fill & gradual speech exhalation
      const speechLungTarget = clamp((be.lungReserve - 0.48) * 1.45 + be.inhaleBoost * 0.62 - sp.fastEnergy * 0.14, -0.95, 1.05);
      const targetLungB = clamp(lerp(calmLungWave * 0.72, speechLungTarget, speechMix) + laughPulse * 0.35, -1.0, 1.05);

      // Belly / diaphragm channel: soft diaphragmatic rest breath + active abdominal speech support pulses synced to syllables
      const speechBellySupport =
        (be.lungReserve - 0.46) * 1.15 +
        be.inhaleBoost * 0.70 -
        sp.fastEnergy * 0.42 -
        sp.smoothStress * 0.22 +
        Math.sin(sp.headPhase * 1.25) * sp.fastEnergy * 0.18;
      const targetBellyB = clamp(lerp(calmBellyWave * 0.80, speechBellySupport, speechMix) - Math.abs(laughPulse) * 0.45, -1.0, 1.05);

      // Bust / chest channel: follows upper lung inflation & soft elastic lift with subtle speech emphasis
      const speechBustTarget = clamp((be.lungReserve - 0.48) * 1.15 + be.inhaleBoost * 0.66 + sp.smoothStress * 0.16, -0.88, 1.05);
      const targetBustB = clamp(lerp(calmBustWave * 0.68, speechBustTarget, speechMix) + Math.abs(laughPulse) * 0.38, -0.95, 1.05);

      be.belly = dtLerp(be.belly, targetBellyB, speechBreathActive ? 0.19 : 0.085);
      be.lung = dtLerp(be.lung, targetLungB, speechBreathActive ? 0.13 : 0.075);
      be.bust = dtLerp(be.bust, targetBustB, speechBreathActive ? 0.11 : 0.068);

      // Harmonize subtle global shoulder lift & rib scale with multi-zone respiratory channels
      const breathY = -(be.lung * 2.9 + be.bust * 0.9) + Math.sin(time / 2700) * 0.55;
      const targetBreathScale = 1 + be.lung * 0.011 + be.belly * 0.004 + (isActivelyTalking ? sp.fastEnergy * 0.008 : 0);

      // Light, airy independent spring physics for forehead strands & wisps
      const wispBreeze = Math.sin(time / 1280 + 0.8) * 2.3 + Math.cos(time / 2100) * 1.15;
      const wispSpeechFlutter = isActivelyTalking
        ? Math.sin(sp.headPhase * 1.65 + 0.6) * (1.8 + sp.smoothStress * 3.2)
        : 0;
      const wispTarget =
        -sp.headTiltCurrent * 0.85 -
        headTiltVelocity * 9.2 -
        headYawVelocity * 2.8 +
        wispBreeze +
        breathCycle * 0.9 +
        wispSpeechFlutter +
        fc.hairImpulse * 1.45;
      sp.wispSwayVel = (sp.wispSwayVel + (wispTarget - sp.wispSwayPos) * 0.085 * dt) * Math.pow(0.81, dt);
      sp.wispSwayPos += sp.wispSwayVel * dt;

      const speechShoulderLift = isActivelyTalking
        ? -(sp.smoothStress * 4.6 + sp.fastEnergy * 1.8)
        : 0;
      const sentimentShoulderY =
        curSentiment === Sentiment.SURPRISED || curSentiment === Sentiment.FEARFUL ? -4.8 :
        curSentiment === Sentiment.DOUBTFUL ? -3.4 :
        curSentiment === Sentiment.SAD ? 2.6 :
        curSentiment === Sentiment.HAPPY ? -1.6 :
        0;
      const targetShoulderY = breathY + speechShoulderLift + sentimentShoulderY - mcCur.laughBounce * Math.abs(Math.sin(time * 0.022)) * 4.2;

      const sentimentShoulderTilt =
        curSentiment === Sentiment.DOUBTFUL ? 3.2 :
        curSentiment === Sentiment.HAPPY ? Math.sin(time / 1500) * 1.8 :
        0;
      const curBodyCfg = bodyMetricsConfigRef.current;
      const isMaleNow = curBodyCfg.gender === 'male';
      const bmt = bodyMicroTurnRef.current;
      const personalityEnergy = clamp(1 + playfulFactor * 0.42 - seriousFactor * 0.48, 0.48, 1.48);

      // --- Context-Triggered Personality & Gender-Differentiated Mini-Dance Engine ---
      const de = danceEngineRef.current;
      const danceIntensity = danceIntensityRef.current;
      const pickDanceForPersona = (mode: PersonalityMode, male: boolean) => {
        if (mode === 'playful') {
          if (male) return Math.random() < 0.72 ? 'playful_bounce' as const : 'cool_groove' as const;
          return Math.random() < 0.68 ? 'playful_shimmy' as const : 'playful_bounce' as const;
        }
        if (mode === 'serious') {
          return male ? ('stoic_beat' as const) : ('composed_rhythm' as const);
        }
        return male ? ('cool_groove' as const) : ('smooth_sway' as const);
      };
      const triggerMiniDance = (now: number, preview = false) => {
        const chosen = pickDanceForPersona(personalityMode, isMaleNow);
        de.activeKind = chosen;
        de.startedAt = now;
        de.isPreview = preview;
        de.phaseDir = Math.random() < 0.5 ? 1 : -1;
        const baseDur =
          personalityMode === 'playful'
            ? 3400 + Math.random() * 1100
            : personalityMode === 'serious'
              ? 2500 + Math.random() * 700
              : 3000 + Math.random() * 900;
        de.durationMs = preview ? 3800 : baseDur;
        const coolBase = lerp(22000, 7500, danceIntensity) * (personalityMode === 'playful' ? 0.72 : personalityMode === 'serious' ? 1.45 : 1.0);
        de.cooldownUntil = now + de.durationMs + coolBase;
        de.nextAutoAt = now + de.durationMs + coolBase * (1.2 + Math.random() * 0.8);
      };

      // 1) Immediate manual preview from gear menu ("Testar Dancinha")
      if (danceTriggerRef.current !== de.lastTriggerSeen) {
        de.lastTriggerSeen = danceTriggerRef.current;
        triggerMiniDance(time, true);
      }

      // 2) Context-driven triggers (music, celebration, laughter, compliments, happy mood shift)
      const latestCtx = latestContextTextRef.current;
      const hasNewCtx = latestCtx !== de.lastContextSeen;
      if (hasNewCtx) {
        de.lastContextSeen = latestCtx;
      }
      const moodBlocked =
        curSentiment === Sentiment.SAD ||
        curSentiment === Sentiment.ANGRY ||
        curSentiment === Sentiment.FEARFUL;

      if (danceIntensity <= 0.02 && !de.isPreview) {
        de.activeKind = null;
      } else if (moodBlocked && !de.isPreview && de.activeKind) {
        de.activeKind = null;
      } else if (!de.activeKind && !moodBlocked && danceIntensity > 0.03) {
        if (de.nextAutoAt === 0) {
          de.nextAutoAt = time + lerp(24000, 7500, danceIntensity) * (personalityMode === 'playful' ? 0.75 : 1.35);
        }
        const ctxRegex =
          /m[úu]sic|dan[çc]|ritmo|batida|cantar|show|festa|balada|samba|funk|pagode|rock|pop|groove|dance|party|song|parab[ée]ns|consegu|vit[óo]ria|sucesso|uhu+|eba+|yes+|incr[íi]vel|demais|maravilh|sensacional|arraso|perfeit|amei|adoro|feliz|alegria|comemor|haha|hehe|kaka|kkk+|rsrs|engra[çc]ad|piada|divertid|legal|maneiro|massa|linda|lindo|gata|gato|bonit|charmos|elegante|estilos|obrigad|valeu|te amo|beijo/i;
        const ctxMatched = hasNewCtx && latestCtx.length > 0 && ctxRegex.test(latestCtx);
        const enteredHappy = curSentiment === Sentiment.HAPPY && de.lastSentiment !== Sentiment.HAPPY;
        const canTriggerNow = time >= de.cooldownUntil;

        if (ctxMatched && canTriggerNow) {
          const ctxChance = clamp(0.45 + danceIntensity * 0.55 - seriousFactor * 0.25, 0.2, 0.98);
          if (Math.random() < ctxChance) {
            triggerMiniDance(time, false);
          }
        } else if (enteredHappy && canTriggerNow && danceIntensity > 0.08) {
          const happyChance = clamp(0.28 + danceIntensity * 0.62 - seriousFactor * 0.30, 0.12, 0.92);
          if (Math.random() < happyChance) {
            triggerMiniDance(time, false);
          }
        } else if (
          time >= de.nextAutoAt &&
          canTriggerNow &&
          curStatus !== AgentStatus.THINKING &&
          (personalityMode === 'playful' || danceIntensity >= 0.62)
        ) {
          const autoChance = clamp(
            (personalityMode === 'playful' ? 0.55 : personalityMode === 'balanced' ? 0.32 : 0.14) *
              danceIntensity,
            0.05,
            0.85
          );
          if (Math.random() < autoChance) {
            triggerMiniDance(time, false);
          } else {
            de.nextAutoAt = time + lerp(19000, 6500, danceIntensity);
          }
        }
      }
      de.lastSentiment = curSentiment;

      // Evaluate smooth mini-dance motion channels (0 when idle)
      let danceEnv = 0;
      let danceHipYaw = 0;
      let danceTorsoYaw = 0;
      let danceShoulderY = 0;
      let danceShoulderTilt = 0;
      let danceShoulderShiftX = 0;
      let danceKneeL = 0;
      let danceKneeR = 0;
      let danceHeelL = 0;
      let danceHeelR = 0;
      let danceToeL = 0;
      let danceToeR = 0;
      let danceFootTurnL = 0;
      let danceFootTurnR = 0;
      let danceAnkleXL = 0;
      let danceAnkleXR = 0;
      let danceHeadTilt = 0;
      let danceHeadPitch = 0;
      let danceGrooveBeat = 0;

      if (de.activeKind) {
        const dElapsed = time - de.startedAt;
        if (dElapsed >= de.durationMs) {
          de.activeKind = null;
          de.isPreview = false;
        } else {
          const dp = clamp(dElapsed / Math.max(1, de.durationMs), 0, 1);
          const attack = smoothstep(0, 0.16, dp);
          const release = 1 - smoothstep(0.80, 1.0, dp);
          const ampScale = de.isPreview ? Math.max(0.72, danceIntensity) : clamp(0.28 + danceIntensity * 0.78, 0.25, 1.06);
          danceEnv = attack * release * ampScale;
          const dir = de.phaseDir;

          switch (de.activeKind) {
            case 'playful_shimmy': {
              // Lively feminine playful dance: figure-8 hip sway, double-time shoulder shimmy, bouncy knees & alternating heel-pop
              const beat = dElapsed * 0.0086;
              const doubleBeat = beat * 2.0;
              danceGrooveBeat = beat;
              danceHipYaw = Math.sin(beat) * 28 * dir * danceEnv;
              danceTorsoYaw = -Math.sin(beat - 0.35) * 10 * dir * danceEnv + Math.sin(doubleBeat) * 4.2 * danceEnv;
              danceShoulderY = -Math.abs(Math.sin(doubleBeat)) * 4.8 * danceEnv;
              danceShoulderTilt = Math.sin(doubleBeat) * 4.4 * danceEnv + Math.sin(beat) * 2.4 * dir * danceEnv;
              danceShoulderShiftX = Math.sin(beat) * 5.2 * dir * danceEnv;
              const stepL = Math.max(0, Math.sin(beat));
              const stepR = Math.max(0, -Math.sin(beat));
              danceKneeL = (0.14 + stepL * 0.34 + Math.max(0, Math.sin(doubleBeat)) * 0.14) * danceEnv;
              danceKneeR = (0.14 + stepR * 0.34 + Math.max(0, Math.sin(doubleBeat)) * 0.14) * danceEnv;
              danceHeelL = stepL * 0.56 * danceEnv;
              danceHeelR = stepR * 0.56 * danceEnv;
              danceFootTurnL = stepL * 0.26 * danceEnv;
              danceFootTurnR = -stepR * 0.26 * danceEnv;
              danceAnkleXL = -stepL * 5.0 * danceEnv;
              danceAnkleXR = stepR * 5.0 * danceEnv;
              danceHeadTilt = Math.sin(beat + 0.3) * 6.2 * dir * danceEnv;
              danceHeadPitch = Math.sin(doubleBeat) * 3.2 * danceEnv;
              break;
            }
            case 'playful_bounce': {
              // Energetic upbeat groove bounce (masculine-friendly & playful): crisp beat dip, shoulder pop, grounded tap-groove
              const beat = dElapsed * 0.0082;
              const doubleBeat = beat * 2.0;
              danceGrooveBeat = beat;
              danceHipYaw = Math.sin(beat) * (isMaleNow ? 15 : 22) * dir * danceEnv;
              danceTorsoYaw = Math.sin(beat + 0.25) * (isMaleNow ? 11 : 12) * dir * danceEnv;
              danceShoulderY = -Math.abs(Math.sin(doubleBeat)) * 5.6 * danceEnv;
              danceShoulderTilt = Math.sin(beat) * (isMaleNow ? 3.8 : 5.0) * dir * danceEnv;
              danceShoulderShiftX = Math.sin(beat) * (isMaleNow ? 4.4 : 5.2) * dir * danceEnv;
              const bounce = Math.max(0, Math.sin(doubleBeat));
              const altL = Math.max(0, Math.sin(beat));
              const altR = Math.max(0, -Math.sin(beat));
              danceKneeL = (bounce * 0.36 + altL * 0.16) * danceEnv;
              danceKneeR = (bounce * 0.36 + altR * 0.16) * danceEnv;
              danceToeL = altL * 0.42 * danceEnv;
              danceHeelR = altR * 0.44 * danceEnv;
              danceFootTurnL = Math.sin(beat) * 0.18 * danceEnv;
              danceFootTurnR = Math.sin(beat) * 0.18 * danceEnv;
              danceHeadTilt = Math.sin(beat) * (isMaleNow ? 3.4 : 5.5) * dir * danceEnv;
              danceHeadPitch = Math.sin(doubleBeat) * 4.4 * danceEnv;
              break;
            }
            case 'smooth_sway': {
              // Balanced feminine dance: fluid, graceful figure-8 hip sway, soft counter-shoulder roll & delicate heel pop
              const beat = dElapsed * 0.0062;
              danceGrooveBeat = beat;
              danceHipYaw = Math.sin(beat) * 24 * dir * danceEnv;
              danceTorsoYaw = -Math.sin(beat - 0.45) * 9.5 * dir * danceEnv;
              danceShoulderY = -Math.abs(Math.sin(beat * 2)) * 2.6 * danceEnv;
              danceShoulderTilt = Math.sin(beat + 0.35) * 3.8 * dir * danceEnv;
              danceShoulderShiftX = Math.sin(beat) * 4.5 * dir * danceEnv;
              const stepL = Math.max(0, Math.sin(beat));
              const stepR = Math.max(0, -Math.sin(beat));
              danceKneeL = stepL * 0.30 * danceEnv;
              danceKneeR = stepR * 0.30 * danceEnv;
              danceHeelL = stepL * 0.42 * danceEnv;
              danceHeelR = stepR * 0.42 * danceEnv;
              danceFootTurnL = stepL * 0.20 * danceEnv;
              danceFootTurnR = -stepR * 0.20 * danceEnv;
              danceHeadTilt = Math.sin(beat + 0.5) * 4.8 * dir * danceEnv;
              danceHeadPitch = Math.sin(beat * 2) * 2.0 * danceEnv;
              break;
            }
            case 'cool_groove': {
              // Balanced masculine dance: smooth confident shoulder-lean groove, rhythmic beat nod & steady knee pulse
              const beat = dElapsed * 0.0066;
              danceGrooveBeat = beat;
              danceHipYaw = Math.sin(beat) * 11 * dir * danceEnv;
              danceTorsoYaw = Math.sin(beat + 0.2) * 8.5 * dir * danceEnv;
              danceShoulderY = -Math.abs(Math.sin(beat * 2)) * 3.2 * danceEnv;
              danceShoulderTilt = Math.sin(beat) * 2.8 * dir * danceEnv;
              danceShoulderShiftX = Math.sin(beat) * 3.2 * dir * danceEnv;
              const pulse = Math.max(0, Math.sin(beat * 2));
              danceKneeL = pulse * 0.24 * danceEnv;
              danceKneeR = pulse * 0.24 * danceEnv;
              danceToeR = Math.max(0, Math.sin(beat * 2)) * 0.36 * danceEnv;
              danceHeelL = Math.max(0, Math.sin(beat)) * 0.20 * danceEnv;
              danceHeadTilt = Math.sin(beat) * 2.6 * dir * danceEnv;
              danceHeadPitch = Math.sin(beat * 2) * 3.8 * danceEnv;
              break;
            }
            case 'composed_rhythm': {
              // Serious feminine dance: refined, poised micro-sway & discreet rhythmic toe-tap
              const beat = dElapsed * 0.0056;
              danceGrooveBeat = beat;
              danceHipYaw = Math.sin(beat) * 10 * dir * danceEnv;
              danceTorsoYaw = -Math.sin(beat - 0.3) * 4.2 * dir * danceEnv;
              danceShoulderY = -Math.abs(Math.sin(beat * 2)) * 1.4 * danceEnv;
              danceShoulderTilt = Math.sin(beat) * 1.8 * dir * danceEnv;
              danceShoulderShiftX = Math.sin(beat) * 1.9 * dir * danceEnv;
              danceKneeR = Math.max(0, Math.sin(beat)) * 0.14 * danceEnv;
              danceToeR = Math.max(0, Math.sin(beat * 2)) * 0.32 * danceEnv;
              danceHeadTilt = Math.sin(beat + 0.4) * 2.4 * dir * danceEnv;
              danceHeadPitch = Math.sin(beat * 2) * 1.6 * danceEnv;
              break;
            }
            case 'stoic_beat': {
              // Serious masculine dance: cool composed beat head-nod, subtle chest pulse & discreet toe-tap
              const beat = dElapsed * 0.0060;
              danceGrooveBeat = beat;
              danceHipYaw = Math.sin(beat) * 4.5 * dir * danceEnv;
              danceTorsoYaw = Math.sin(beat) * 3.8 * dir * danceEnv;
              danceShoulderY = -Math.abs(Math.sin(beat * 2)) * 1.8 * danceEnv;
              danceShoulderTilt = Math.sin(beat) * 1.2 * dir * danceEnv;
              danceShoulderShiftX = Math.sin(beat) * 1.3 * dir * danceEnv;
              danceKneeL = Math.max(0, Math.sin(beat * 2)) * 0.11 * danceEnv;
              danceKneeR = Math.max(0, Math.sin(beat * 2)) * 0.11 * danceEnv;
              danceToeR = Math.max(0, Math.sin(beat * 2)) * 0.34 * danceEnv;
              danceHeadTilt = Math.sin(beat) * 1.2 * dir * danceEnv;
              danceHeadPitch = Math.sin(beat * 2) * 3.0 * danceEnv;
              break;
            }
          }
        }
      }

      const finalTargetShoulderY = targetShoulderY + danceShoulderY;

      // Re-seed autonomous posture, hip, knee & foot rhythm immediately if user toggles gender or personality
      if (bmt.lastGender !== curBodyCfg.gender || bmt.lastPersonality !== personalityMode) {
        bmt.lastGender = curBodyCfg.gender;
        bmt.lastPersonality = personalityMode;
        bmt.nextShiftAt = time + 550;
        bmt.hipNextShiftAt = time + 650;
        bmt.hipYawNextAt = time + 500;
        bmt.kneeNextAt = time + 600;
        bmt.footNextAt = time + (personalityMode === 'playful' ? 700 : 1800);
        if (bodyPoseRef.current === 'relaxed') {
          restPoseEngineRef.current.nextChangeAt = time + 850;
        }
        if (personalityMode === 'playful' && handEngineRef.current.activeKind === null) {
          handEngineRef.current.nextAt = Math.min(handEngineRef.current.nextAt, time + 1100);
        }
      }

      const speechShoulderSway = isActivelyTalking
        ? Math.sin(sp.headPhase * 0.52) *
            (isMaleNow ? (1.0 + sp.fastEnergy * 1.15) : (2.0 + sp.fastEnergy * 2.1)) *
            personalityEnergy
        : (isMaleNow
            ? Math.sin(time / 3900) * 0.62 + Math.cos(time / 6400) * 0.34
            : Math.sin(time / 2700) * 1.65 + Math.cos(time / 4400) * 0.90) *
            personalityEnergy;

      // Autonomous natural resting posture transitions shaped by gender AND personality (including thigh support & hip-and-thigh)
      const rpe = restPoseEngineRef.current;
      const userPose = bodyPoseRef.current;
      const isRestingMode = !isActivelyTalking && handEngineRef.current.activeKind === null;
      if (userPose === 'relaxed') {
        if (rpe.nextChangeAt === 0) {
          // Gently settle into a natural stance ~1.8s–2.4s after appearing
          rpe.nextChangeAt = time + (playfulFactor > 0.45 ? 1600 : 2300);
        } else if (time >= rpe.nextChangeAt && isRestingMode) {
          if (!rpe.hasInitialShifted) {
            rpe.hasInitialShifted = true;
            if (seriousFactor > 0.45) {
              const rSer = Math.random();
              rpe.autoPose = isMaleNow
                ? (rSer < 0.34 ? 'relaxed' : rSer < 0.62 ? 'hands-in-pockets' : rSer < 0.82 ? 'hands-clasped' : 'hands-on-thighs')
                : (rSer < 0.34 ? 'hands-clasped' : rSer < 0.58 ? 'hand-in-pocket-right' : rSer < 0.80 ? 'hand-on-thigh-right' : 'relaxed');
              rpe.nextChangeAt = time + 8600 + Math.random() * 4800;
            } else if (isMaleNow) {
              const rM = Math.random();
              rpe.autoPose = playfulFactor > 0.45
                ? (rM < 0.24 ? 'hands-in-pockets' : rM < 0.46 ? 'hand-in-pocket-right' : rM < 0.68 ? 'relaxed' : rM < 0.86 ? 'hands-on-thighs' : 'hands-clasped')
                : (rM < 0.30 ? 'hands-in-pockets' : rM < 0.54 ? 'relaxed' : rM < 0.78 ? 'hands-on-thighs' : 'hands-clasped');
              rpe.nextChangeAt = time + (playfulFactor > 0.45 ? 5200 : 7400) + Math.random() * 3600;
            } else {
              const rInit = Math.random();
              rpe.autoPose = playfulFactor > 0.45
                ? (rInit < 0.26 ? 'hand-on-hip' : rInit < 0.48 ? 'hip-and-thigh' : rInit < 0.68 ? 'hand-in-pocket-right' : rInit < 0.86 ? 'contrapposto' : 'hand-on-thigh-left')
                : (rInit < 0.26 ? 'hand-on-hip' : rInit < 0.48 ? 'hip-and-thigh' : rInit < 0.66 ? 'hand-in-pocket-left' : rInit < 0.84 ? 'hands-on-thighs' : 'contrapposto');
              rpe.nextChangeAt = time + (playfulFactor > 0.45 ? 4600 : 6400) + Math.random() * 3200;
            }
          } else {
            const allResting: { pose: BodyPose; weight: number }[] = seriousFactor > 0.45
              ? (isMaleNow
                  ? [
                      { pose: 'relaxed', weight: 0.24 },
                      { pose: 'hands-in-pockets', weight: 0.20 },
                      { pose: 'hand-in-pocket-right', weight: 0.10 },
                      { pose: 'hands-clasped', weight: 0.20 },
                      { pose: 'hands-on-thighs', weight: 0.12 },
                      { pose: 'crossed-arms', weight: 0.14 },
                    ]
                  : [
                      { pose: 'relaxed', weight: 0.22 },
                      { pose: 'hands-clasped', weight: 0.20 },
                      { pose: 'hand-in-pocket-right', weight: 0.12 },
                      { pose: 'hands-on-thighs', weight: 0.14 },
                      { pose: 'hand-on-thigh-right', weight: 0.10 },
                      { pose: 'crossed-arms', weight: 0.12 },
                      { pose: 'contrapposto', weight: 0.10 },
                    ])
              : playfulFactor > 0.45
                ? (isMaleNow
                    ? [
                        { pose: 'hands-in-pockets', weight: 0.18 },
                        { pose: 'hand-in-pocket-right', weight: 0.13 },
                        { pose: 'hand-in-pocket-left', weight: 0.11 },
                        { pose: 'relaxed', weight: 0.14 },
                        { pose: 'hands-on-thighs', weight: 0.14 },
                        { pose: 'hand-on-thigh-right', weight: 0.10 },
                        { pose: 'three-quarter-left', weight: 0.08 },
                        { pose: 'three-quarter-right', weight: 0.07 },
                        { pose: 'hands-clasped', weight: 0.05 },
                      ]
                    : [
                        { pose: 'hand-on-hip', weight: 0.16 },
                        { pose: 'hip-and-thigh', weight: 0.16 },
                        { pose: 'hands-in-pockets', weight: 0.10 },
                        { pose: 'hand-in-pocket-right', weight: 0.10 },
                        { pose: 'contrapposto', weight: 0.13 },
                        { pose: 'hand-on-thigh-right', weight: 0.10 },
                        { pose: 'hand-on-thigh-left', weight: 0.09 },
                        { pose: 'hands-on-thighs', weight: 0.07 },
                        { pose: 'hand-on-hip-left', weight: 0.05 },
                        { pose: 'both-hands-hips', weight: 0.04 },
                      ])
                : (isMaleNow
                    ? [
                        { pose: 'hands-in-pockets', weight: 0.20 },
                        { pose: 'hand-in-pocket-right', weight: 0.12 },
                        { pose: 'hand-in-pocket-left', weight: 0.10 },
                        { pose: 'relaxed', weight: 0.18 },
                        { pose: 'hands-on-thighs', weight: 0.14 },
                        { pose: 'hand-on-thigh-right', weight: 0.08 },
                        { pose: 'hands-clasped', weight: 0.10 },
                        { pose: 'crossed-arms', weight: 0.08 },
                      ]
                    : [
                        { pose: 'relaxed', weight: 0.12 },
                        { pose: 'hip-and-thigh', weight: 0.14 },
                        { pose: 'hand-on-hip', weight: 0.13 },
                        { pose: 'hands-in-pockets', weight: 0.10 },
                        { pose: 'hand-in-pocket-right', weight: 0.09 },
                        { pose: 'hands-on-thighs', weight: 0.11 },
                        { pose: 'hand-on-thigh-right', weight: 0.08 },
                        { pose: 'hand-on-thigh-left', weight: 0.07 },
                        { pose: 'contrapposto', weight: 0.08 },
                        { pose: 'hands-clasped', weight: 0.05 },
                        { pose: 'hand-on-hip-left', weight: 0.03 },
                      ]);
            const restingPool = allResting.filter(item => item.pose !== rpe.autoPose);
            const totalW = restingPool.reduce((sum, item) => sum + item.weight, 0);
            let pick = Math.random() * totalW;
            let chosen: BodyPose = restingPool[0].pose;
            for (const item of restingPool) {
              pick -= item.weight;
              if (pick <= 0) {
                chosen = item.pose;
                break;
              }
            }
            rpe.autoPose = chosen;
            const poseHoldBase = seriousFactor > 0.45
              ? (isMaleNow ? 9200 : 8400)
              : playfulFactor > 0.45
                ? (isMaleNow ? 5000 : 4200)
                : (isMaleNow ? 7400 : 6000);
            rpe.nextChangeAt = time + poseHoldBase + Math.random() * (seriousFactor > 0.45 ? 5000 : 3400);
          }
        }
      } else {
        rpe.autoPose = userPose;
        rpe.nextChangeAt = 0;
      }

      // Autonomous gender- and personality-differentiated shoulder micro-turns
      if (bmt.nextShiftAt === 0) {
        bmt.nextShiftAt = time + 1150;
      }
      if (time >= bmt.nextShiftAt) {
        const activeMult = (isActivelyTalking ? 1.22 : curStatus === AgentStatus.LISTENING ? 1.0 : 0.90) * personalityEnergy;
        const r = Math.random();
        const centerChance = seriousFactor > 0.45 ? 0.50 : isMaleNow ? 0.34 : 0.18;
        if (r < centerChance) {
          bmt.targetYaw = (Math.random() - 0.5) * (isMaleNow ? 2.2 : 3.8) * personalityEnergy;
        } else {
          bmt.lastDir = Math.random() < 0.74 ? -bmt.lastDir : bmt.lastDir;
          const minTurn = isMaleNow ? 3.2 : 6.4;
          const spanTurn = isMaleNow ? 3.2 : 6.4;
          bmt.targetYaw = bmt.lastDir * (minTurn + Math.random() * spanTurn) * activeMult;
        }
        const baseInterval = (isMaleNow
          ? (isActivelyTalking ? 3200 : 4200)
          : (isActivelyTalking ? 2300 : 3100)) * (seriousFactor > 0.45 ? 1.38 : playfulFactor > 0.45 ? 0.76 : 1.0);
        bmt.nextShiftAt = time + baseInterval + Math.random() * (isMaleNow ? 2600 : 2100);
      }

      // Autonomous 3D hip yaw turns up to ±45° (fluid expressive hip positioning in playful/female, grounded/composed in serious/male)
      const manualHipRot = hipRotationRef.current;
      if (bmt.hipYawNextAt === 0) {
        bmt.hipYawNextAt = time + 950;
      }
      if (time >= bmt.hipYawNextAt) {
        const rYaw = Math.random();
        if (Math.abs(manualHipRot) > 0.5) {
          // User set a manual hip angle: weave gentle organic micro-drift around it
          bmt.targetHipYaw = (Math.random() - 0.5) * (isMaleNow ? 4.5 : 8.5) * personalityEnergy;
          bmt.hipYawNextAt = time + 3200 + Math.random() * 2600;
        } else if (seriousFactor > 0.45) {
          // Serious personality: composed, restrained hip turns (±3°..12°)
          if (rYaw < 0.52) {
            bmt.targetHipYaw = (Math.random() - 0.5) * 4.5;
          } else {
            bmt.hipYawDir = -bmt.hipYawDir;
            bmt.targetHipYaw = bmt.hipYawDir * ((isMaleNow ? 4 : 6) + Math.random() * (isMaleNow ? 5 : 6.5));
          }
          bmt.hipYawNextAt = time + 5600 + Math.random() * 4000;
        } else if (playfulFactor > 0.45) {
          // Playful personality: expressive hip turns reaching up to ±45° (especially graceful for female)
          if (rYaw < 0.16) {
            bmt.targetHipYaw = (Math.random() - 0.5) * 8;
          } else {
            bmt.hipYawDir = Math.random() < 0.78 ? -bmt.hipYawDir : bmt.hipYawDir;
            const minYaw = isMaleNow ? 15 : 24;
            const spanYaw = isMaleNow ? 16 : 21; // female reaches 24°..45°, male 15°..31°
            bmt.targetHipYaw = bmt.hipYawDir * (minYaw + Math.random() * spanYaw);
          }
          bmt.hipYawNextAt = time + (isMaleNow ? 3100 : 2500) + Math.random() * 2400;
        } else {
          // Balanced personality: natural fluid hip positioning turns up to ±30° (female) / ±18° (male)
          if (rYaw < 0.26) {
            bmt.targetHipYaw = (Math.random() - 0.5) * 6;
          } else {
            bmt.hipYawDir = Math.random() < 0.75 ? -bmt.hipYawDir : bmt.hipYawDir;
            const minYaw = isMaleNow ? 7 : 14;
            const spanYaw = isMaleNow ? 11 : 17;
            bmt.targetHipYaw = bmt.hipYawDir * (minYaw + Math.random() * spanYaw);
          }
          bmt.hipYawNextAt = time + (isMaleNow ? 4300 : 3400) + Math.random() * 2800;
        }
      }

      // Organic horizontal hip positioning & weight-transfer engine
      if (bmt.hipNextShiftAt === 0) {
        bmt.hipNextShiftAt = time + 1450;
      }
      if (time >= bmt.hipNextShiftAt) {
        const rHip = Math.random();
        if (isMaleNow) {
          if (rHip < (seriousFactor > 0.45 ? 0.58 : 0.40)) {
            bmt.targetHipShift = 0;
          } else {
            bmt.hipLastDir = bmt.targetHipYaw !== 0 ? Math.sign(bmt.targetHipYaw) : -bmt.hipLastDir;
            bmt.targetHipShift = bmt.hipLastDir * (0.7 + Math.random() * 1.15) * personalityEnergy;
          }
          bmt.hipNextShiftAt = time + (seriousFactor > 0.45 ? 5800 : 4000) + Math.random() * 3000;
        } else {
          if (rHip < (seriousFactor > 0.45 ? 0.42 : 0.16)) {
            bmt.targetHipShift = (Math.random() - 0.5) * 2.2;
          } else {
            const preferredDir = Math.abs(bmt.targetYaw) > 2.2 ? -Math.sign(bmt.targetYaw) : -bmt.hipLastDir;
            bmt.hipLastDir = Math.random() < 0.76 ? preferredDir : -bmt.hipLastDir;
            bmt.targetHipShift = bmt.hipLastDir * (3.6 + Math.random() * 4.2) * personalityEnergy;
          }
          bmt.hipNextShiftAt = time + (playfulFactor > 0.45 ? 2300 : seriousFactor > 0.45 ? 4600 : 3000) + Math.random() * 2400;
        }
      }

      // Autonomous knee articulation scheduler (alternating unlocked weight-relief knee flexion)
      if (bmt.kneeNextAt === 0) {
        bmt.kneeNextAt = time + 1200;
      }
      if (time >= bmt.kneeNextAt) {
        const rKnee = Math.random();
        if (seriousFactor > 0.45) {
          if (rKnee < 0.60) {
            bmt.kneeFlexSide = 0;
            bmt.kneeFlexAmount = 0;
          } else {
            bmt.kneeFlexSide = bmt.kneeFlexSide === -1 ? 1 : -1;
            bmt.kneeFlexAmount = 0.06 + Math.random() * 0.08;
          }
          bmt.kneeNextAt = time + 6500 + Math.random() * 4500;
        } else if (playfulFactor > 0.45) {
          if (rKnee < 0.14) {
            bmt.kneeFlexSide = 0;
            bmt.kneeFlexAmount = 0.08;
          } else {
            bmt.kneeFlexSide = bmt.kneeFlexSide === -1 ? 1 : -1;
            bmt.kneeFlexAmount = (isMaleNow ? 0.18 : 0.26) + Math.random() * (isMaleNow ? 0.18 : 0.26);
          }
          bmt.kneeNextAt = time + 2600 + Math.random() * 2400;
        } else {
          if (rKnee < 0.28) {
            bmt.kneeFlexSide = 0;
            bmt.kneeFlexAmount = 0.03;
          } else {
            bmt.kneeFlexSide = bmt.kneeFlexSide === -1 ? 1 : -1;
            bmt.kneeFlexAmount = (isMaleNow ? 0.09 : 0.14) + Math.random() * (isMaleNow ? 0.11 : 0.16);
          }
          bmt.kneeNextAt = time + 4000 + Math.random() * 3200;
        }
      }

      // Autonomous posture-fatigue & standing rest-stance scheduler (alternating weight shifts left <-> right, step relief & subtle crossed feet!)
      const isWeightShiftAutoPre = legPoseRef.current === 'weight-shift-auto';
      const isNaturalLegPosePre = !legPoseRef.current || legPoseRef.current === 'natural';
      if (isWeightShiftAutoPre) {
        // Dedicated rhythmic weight-shifting rest stance: alternates smoothly between left leg and right leg
        if (bmt.restLegStance !== 'weight-left' && bmt.restLegStance !== 'weight-right') {
          bmt.restLegStance = 'weight-left';
          bmt.restLegNextShiftAt = time + 3600;
        } else if (time >= bmt.restLegNextShiftAt && !de.activeKind) {
          bmt.restLegStance = bmt.restLegStance === 'weight-left' ? 'weight-right' : 'weight-left';
          bmt.restLegNextShiftAt = time + 3400 + Math.random() * 1800;
        }
      } else if (!isNaturalLegPosePre) {
        bmt.restLegStance = 'neutral';
        bmt.restLegNextShiftAt = 0;
      } else {
        if (bmt.restLegNextShiftAt === 0) {
          // Shift naturally after standing in the initial neutral position for a few seconds
          bmt.restLegNextShiftAt = time + (isMaleNow ? 5200 : playfulFactor > 0.45 ? 3600 : seriousFactor > 0.45 ? 6400 : 4800);
        } else if (time >= bmt.restLegNextShiftAt && !de.activeKind) {
          const isCurrentlyCrossed = bmt.restLegStance === 'soft-cross-left' || bmt.restLegStance === 'soft-cross-right';
          // After holding a crossed-foot rest, smoothly uncross into a grounded weight-shift stance; otherwise pick a fresh comfortable stance!
          if (isCurrentlyCrossed) {
            const uncrossPool: Array<typeof bmt.restLegStance> = ['weight-left', 'weight-right', 'relaxed-open', 'step-relief-left', 'step-relief-right', 'neutral'];
            bmt.restLegStance = uncrossPool[Math.floor(Math.random() * uncrossPool.length)];
            bmt.restLegNextShiftAt = time + (isMaleNow ? 7500 : playfulFactor > 0.45 ? 5200 : seriousFactor > 0.45 ? 8400 : 6200) + Math.random() * 3200;
          } else {
            bmt.lastCrossDir = Math.random() < 0.72 ? (-bmt.lastCrossDir as -1 | 1) : bmt.lastCrossDir;
            const nextCross = bmt.lastCrossDir > 0 ? ('soft-cross-right' as const) : ('soft-cross-left' as const);
            // Male resting stance favors natural weight-shifting left <-> right & grounded open stances; zero ankle-crossing
            const crossWeight = isMaleNow
              ? 0
              : seriousFactor > 0.45
                ? 0.16
                : playfulFactor > 0.45
                  ? 0.28
                  : 0.22;
            const openRestWeight = isMaleNow ? 0.22 : 0.14;
            const neutralWeight = isMaleNow ? 0.12 : seriousFactor > 0.45 ? 0.14 : 0.06;
            const leftWeightBoost = bmt.restLegStance === 'weight-right' ? 1.65 : 1.0;
            const rightWeightBoost = bmt.restLegStance === 'weight-left' ? 1.65 : 1.0;
            const candidates: Array<{ stance: typeof bmt.restLegStance; w: number }> = [
              ...(crossWeight > 0 ? [{ stance: nextCross, w: crossWeight }] : []),
              { stance: 'relaxed-open', w: openRestWeight },
              { stance: 'weight-left', w: (isMaleNow ? 0.28 : 0.24) * leftWeightBoost },
              { stance: 'weight-right', w: (isMaleNow ? 0.28 : 0.24) * rightWeightBoost },
              { stance: 'step-relief-left', w: isMaleNow ? 0.08 : 0.10 },
              { stance: 'step-relief-right', w: isMaleNow ? 0.08 : 0.10 },
              { stance: 'neutral', w: neutralWeight },
            ].filter(c => c.stance !== bmt.restLegStance);
            const totalW = candidates.reduce((acc, item) => acc + item.w, 0);
            let pick = Math.random() * totalW;
            let chosenStance: typeof bmt.restLegStance = candidates[0].stance;
            for (const c of candidates) {
              pick -= c.w;
              if (pick <= 0) {
                chosenStance = c.stance;
                break;
              }
            }
            bmt.restLegStance = chosenStance;
            const holdBase = isMaleNow
              ? 6800
              : chosenStance === 'soft-cross-left' || chosenStance === 'soft-cross-right'
                ? (playfulFactor > 0.45 ? 5000 : 6600)
                : (playfulFactor > 0.45 ? 5400 : seriousFactor > 0.45 ? 8800 : 6800);
            bmt.restLegNextShiftAt = time + holdBase + Math.random() * (isMaleNow ? 3600 : 3400);
          }
        }
      }

      // Autonomous expressive foot micro-movements & foot actions (male keeps firmer planted heels/feet; female more fluid)
      if (bmt.footNextAt === 0) {
        bmt.footNextAt = time + (isMaleNow ? 6400 : playfulFactor > 0.45 ? 1500 : 2800);
      }
      if (bmt.footAction !== 'none' && time >= bmt.footActionStartedAt + bmt.footActionDuration) {
        bmt.footAction = 'none';
      }
      if (bmt.footAction === 'none' && time >= bmt.footNextAt) {
        bmt.footSideDir = Math.random() < 0.7 ? -bmt.footSideDir : bmt.footSideDir;
        const leftFavored = bmt.footSideDir < 0;
        const isCrossedStanceNow = bmt.restLegStance === 'soft-cross-left' || bmt.restLegStance === 'soft-cross-right';
        if (isCrossedStanceNow) {
          // While feet are casually crossed, keep foot motion to subtle relaxed heel/toe micro-sway on the crossed front foot
          const frontIsLeft = bmt.restLegStance === 'soft-cross-left';
          bmt.footAction = Math.random() < 0.55
            ? (frontIsLeft ? 'ankle-rock-left' : 'ankle-rock-right')
            : (frontIsLeft ? 'pivot-left' : 'pivot-right');
          bmt.footActionStartedAt = time;
          bmt.footActionDuration = 1600 + Math.random() * 800;
          bmt.footNextAt = time + bmt.footActionDuration + 2600 + Math.random() * 2600;
        } else if (isMaleNow) {
          // Stiff, firmly planted masculine foot adjustments (no dainty heel pops or bouncy toe-taps)
          const maleActions: Array<typeof bmt.footAction> = [
            leftFavored ? 'pivot-left' : 'pivot-right',
            'weight-transfer',
            leftFavored ? 'toe-scoot-left' : 'toe-scoot-right',
          ];
          bmt.footAction = maleActions[Math.floor(Math.random() * maleActions.length)];
          bmt.footActionStartedAt = time;
          bmt.footActionDuration = 1750 + Math.random() * 750;
          bmt.footNextAt = time + bmt.footActionDuration + 6800 + Math.random() * 5600;
        } else if (playfulFactor > 0.45) {
          const playfulActions: Array<typeof bmt.footAction> = [
            leftFavored ? 'tap-left' : 'tap-right',
            leftFavored ? 'heel-left' : 'heel-right',
            leftFavored ? 'pivot-left' : 'pivot-right',
            leftFavored ? 'ankle-rock-left' : 'ankle-rock-right',
            leftFavored ? 'toe-scoot-left' : 'toe-scoot-right',
            'weight-transfer',
            'knee-bounce',
            'step-shift',
          ];
          bmt.footAction = playfulActions[Math.floor(Math.random() * playfulActions.length)];
          bmt.footActionStartedAt = time;
          bmt.footActionDuration =
            bmt.footAction === 'tap-left' || bmt.footAction === 'tap-right'
              ? 1350 + Math.random() * 750
              : bmt.footAction === 'weight-transfer'
                ? 2100 + Math.random() * 800
                : bmt.footAction === 'heel-left' || bmt.footAction === 'heel-right'
                  ? 1750 + Math.random() * 950
                  : 1300 + Math.random() * 700;
          bmt.footNextAt = time + bmt.footActionDuration + 1300 + Math.random() * 2200;
        } else if (seriousFactor > 0.45) {
          const seriousActions: Array<typeof bmt.footAction> = [
            leftFavored ? 'pivot-left' : 'pivot-right',
            leftFavored ? 'ankle-rock-left' : 'ankle-rock-right',
            'weight-transfer',
            leftFavored ? 'heel-left' : 'heel-right',
          ];
          bmt.footAction = seriousActions[Math.floor(Math.random() * seriousActions.length)];
          bmt.footActionStartedAt = time;
          bmt.footActionDuration = bmt.footAction === 'weight-transfer' ? 2200 + Math.random() * 700 : 1650 + Math.random() * 800;
          bmt.footNextAt = time + bmt.footActionDuration + 5400 + Math.random() * 4800;
        } else {
          const balancedActions: Array<typeof bmt.footAction> = [
            leftFavored ? 'heel-left' : 'heel-right',
            leftFavored ? 'pivot-left' : 'pivot-right',
            leftFavored ? 'ankle-rock-left' : 'ankle-rock-right',
            leftFavored ? 'toe-scoot-left' : 'toe-scoot-right',
            leftFavored ? 'tap-left' : 'tap-right',
            'weight-transfer',
            'step-shift',
          ];
          bmt.footAction = balancedActions[Math.floor(Math.random() * balancedActions.length)];
          bmt.footActionStartedAt = time;
          bmt.footActionDuration = bmt.footAction === 'weight-transfer' ? 2050 + Math.random() * 800 : 1550 + Math.random() * 850;
          bmt.footNextAt = time + bmt.footActionDuration + 2800 + Math.random() * 3400;
        }
      }

      const curTorsoYawPre = smoothAnimRef.current.torsoYaw;
      const desiredHipMicro = isMaleNow
        ? clamp(
            bmt.targetHipShift +
              Math.sin(time / 5400) * 0.45 * personalityEnergy +
              clamp(curTorsoYawPre * 0.055, -0.85, 0.85),
            -2.8,
            2.8
          )
        : clamp(
            bmt.targetHipShift +
              Math.sin(time / 3600 + 0.85) * 2.15 * personalityEnergy +
              Math.cos(time / 6100) * 1.05 * personalityEnergy -
              clamp(curTorsoYawPre * 0.22, -3.5, 3.5),
            -10.5,
            10.5
          );
      bmt.currentHipMicro = dtLerp(bmt.currentHipMicro, desiredHipMicro, isMaleNow ? 0.030 : 0.040);

      const effectiveRestPose: BodyPose = userPose === 'relaxed' ? rpe.autoPose : userPose;
      const targetRestBlend = getRestPoseTargetBlend(effectiveRestPose);
      const restLerpRate = userPose === 'relaxed' ? (isMaleNow ? 0.036 : 0.032) : 0.056;
      const thighLerpRate = userPose === 'relaxed' ? (isMaleNow ? 0.025 : 0.023) : 0.038;
      const poseHipScale = isMaleNow ? 0.30 : 1.0;
      const poseShDropScale = isMaleNow ? 0.42 : 1.0;
      // Graceful contrapposto shoulder counter-drop when female hips glide; near-level shoulders for male
      const hipCounterShDrop = isMaleNow
        ? clamp(bmt.currentHipMicro * 0.14, -0.5, 0.5)
        : clamp(-bmt.currentHipMicro * 0.34, -3.2, 3.2);

      rpe.blend.leftHip = dtLerp(rpe.blend.leftHip, targetRestBlend.leftHip, restLerpRate);
      rpe.blend.rightHip = dtLerp(rpe.blend.rightHip, targetRestBlend.rightHip, restLerpRate);
      rpe.blend.leftThigh = dtLerp(rpe.blend.leftThigh, targetRestBlend.leftThigh, thighLerpRate);
      rpe.blend.rightThigh = dtLerp(rpe.blend.rightThigh, targetRestBlend.rightThigh, thighLerpRate);
      rpe.blend.leftPocket = dtLerp(rpe.blend.leftPocket, targetRestBlend.leftPocket, restLerpRate);
      rpe.blend.rightPocket = dtLerp(rpe.blend.rightPocket, targetRestBlend.rightPocket, restLerpRate);
      rpe.blend.clasped = dtLerp(rpe.blend.clasped, targetRestBlend.clasped, restLerpRate);
      rpe.blend.crossed = dtLerp(rpe.blend.crossed, targetRestBlend.crossed, restLerpRate);
      rpe.blend.hipShift = dtLerp(
        rpe.blend.hipShift,
        targetRestBlend.hipShift * poseHipScale + bmt.currentHipMicro,
        restLerpRate
      );
      rpe.blend.shPoseDyL = dtLerp(
        rpe.blend.shPoseDyL,
        targetRestBlend.shPoseDyL * poseShDropScale + hipCounterShDrop,
        restLerpRate
      );
      rpe.blend.shPoseDyR = dtLerp(
        rpe.blend.shPoseDyR,
        targetRestBlend.shPoseDyR * poseShDropScale - hipCounterShDrop,
        restLerpRate
      );

      // Compute active foot-action curves & continuous foot micro-movements
      let actToeL = 0;
      let actToeR = 0;
      let actHeelL = 0;
      let actHeelR = 0;
      let actTurnL = 0;
      let actTurnR = 0;
      let actKneeL = 0;
      let actKneeR = 0;
      let actAnkleXL = 0;
      let actAnkleXR = 0;

      if (bmt.footAction !== 'none') {
        const p = clamp((time - bmt.footActionStartedAt) / Math.max(1, bmt.footActionDuration), 0, 1);
        const env = Math.sin(p * Math.PI);
        const maleDamp = isMaleNow ? 0.48 : 1.0;
        const ampScale = (seriousFactor > 0.45 ? 0.44 : playfulFactor > 0.45 ? 1.12 : 0.80) * maleDamp;
        if (bmt.footAction === 'tap-left' || bmt.footAction === 'tap-right') {
          const taps = playfulFactor > 0.45 ? 3 : 2;
          const tapPulse = Math.pow(Math.max(0, Math.sin(p * Math.PI * taps)), 1.35) * (0.64 * ampScale);
          if (bmt.footAction === 'tap-left') {
            actToeL = tapPulse;
            actKneeL = tapPulse * 0.18;
            actTurnL = -env * 0.08 * ampScale;
          } else {
            actToeR = tapPulse;
            actKneeR = tapPulse * 0.18;
            actTurnR = env * 0.08 * ampScale;
          }
        } else if (bmt.footAction === 'heel-left' || bmt.footAction === 'heel-right') {
          const heelEnv = Math.pow(env, 0.85) * (0.62 * ampScale);
          if (bmt.footAction === 'heel-left') {
            actHeelL = heelEnv;
            actKneeL = heelEnv * 0.62;
            actTurnL = -heelEnv * 0.14;
          } else {
            actHeelR = heelEnv;
            actKneeR = heelEnv * 0.62;
            actTurnR = heelEnv * 0.14;
          }
        } else if (bmt.footAction === 'pivot-left' || bmt.footAction === 'pivot-right') {
          const pivotWave = Math.sin(p * Math.PI) * (0.30 * ampScale);
          const pivotLift = Math.sin(p * Math.PI * 2) * Math.sin(p * Math.PI);
          if (bmt.footAction === 'pivot-left') {
            actTurnL = -pivotWave;
            actToeL = Math.max(0, pivotLift) * 0.24 * ampScale;
            actKneeL = env * 0.12 * ampScale;
          } else {
            actTurnR = pivotWave;
            actToeR = Math.max(0, pivotLift) * 0.24 * ampScale;
            actKneeR = env * 0.12 * ampScale;
          }
        } else if (bmt.footAction === 'ankle-rock-left' || bmt.footAction === 'ankle-rock-right') {
          // Natural idle heel-to-toe ankle rocking to relieve standing tension
          const rockWave = Math.sin(p * Math.PI * 2) * env;
          const heelPart = Math.max(0, rockWave) * 0.44 * ampScale;
          const toePart = Math.max(0, -rockWave) * 0.36 * ampScale;
          if (bmt.footAction === 'ankle-rock-left') {
            actHeelL = heelPart;
            actToeL = toePart;
            actKneeL = heelPart * 0.48 + toePart * 0.14;
            actTurnL = -env * 0.10 * ampScale;
          } else {
            actHeelR = heelPart;
            actToeR = toePart;
            actKneeR = heelPart * 0.48 + toePart * 0.14;
            actTurnR = env * 0.10 * ampScale;
          }
        } else if (bmt.footAction === 'toe-scoot-left' || bmt.footAction === 'toe-scoot-right') {
          // Small comfortable foot adjustment scooting forefoot outward & settling back
          const scoot = Math.sin(p * Math.PI) * ampScale;
          const lift = Math.sin(p * Math.PI * 2) * Math.sin(p * Math.PI);
          if (bmt.footAction === 'toe-scoot-left') {
            actAnkleXL = -scoot * 5.2;
            actTurnL = -scoot * 0.26;
            actToeL = Math.max(0, lift) * 0.28 * ampScale;
            actKneeL = scoot * 0.18;
          } else {
            actAnkleXR = scoot * 5.2;
            actTurnR = scoot * 0.26;
            actToeR = Math.max(0, lift) * 0.28 * ampScale;
            actKneeR = scoot * 0.18;
          }
        } else if (bmt.footAction === 'weight-transfer') {
          // Smooth alternating leg weight relief (shift left -> settle right; male keeps heels firmly down)
          const transfer = Math.sin(p * Math.PI * 2) * env * ampScale;
          actHeelL = isMaleNow ? 0 : Math.max(0, transfer) * 0.38;
          actKneeL = Math.max(0, transfer) * (isMaleNow ? 0.18 : 0.34);
          actTurnL = -Math.max(0, transfer) * 0.12;
          actHeelR = isMaleNow ? 0 : Math.max(0, -transfer) * 0.38;
          actKneeR = Math.max(0, -transfer) * (isMaleNow ? 0.18 : 0.34);
          actTurnR = Math.max(0, -transfer) * 0.12;
        } else if (bmt.footAction === 'knee-bounce') {
          const bounce = Math.pow(Math.max(0, Math.sin(p * Math.PI * 2)), 1.2) * (0.28 * ampScale);
          actKneeL = bounce;
          actKneeR = bounce;
          actHeelL = bounce * 0.32;
          actHeelR = bounce * 0.32;
        } else if (bmt.footAction === 'step-shift') {
          const stepLift = Math.sin(p * Math.PI) * 0.34 * ampScale;
          const stepGlide = Math.sin(p * Math.PI) * 7.5 * ampScale;
          if (bmt.footSideDir < 0) {
            actAnkleXL = -stepGlide;
            actHeelL = stepLift;
            actKneeL = stepLift * 0.55;
            actTurnL = -stepLift * 0.24;
          } else {
            actAnkleXR = stepGlide;
            actHeelR = stepLift;
            actKneeR = stepLift * 0.55;
            actTurnR = stepLift * 0.24;
          }
        }
      }

      // Subtle continuous foot micro-life & upbeat playful knee-bounce (male feet remain steadier and stiffer)
      const maleMicroMult = isMaleNow ? 0.22 : 1.0;
      const microToeL = Math.max(0, Math.sin(time / 1350 + 0.4)) * (playfulFactor > 0.45 ? 0.08 : seriousFactor > 0.45 ? 0.01 : 0.03) * maleMicroMult;
      const microToeR = Math.max(0, Math.sin(time / 1620 + 2.3)) * (playfulFactor > 0.45 ? 0.07 : seriousFactor > 0.45 ? 0.01 : 0.03) * maleMicroMult;
      const microFootTurnL = Math.sin(time / 2700 + 0.6) * (0.045 * personalityEnergy) * (isMaleNow ? 0.32 : 1.0);
      const microFootTurnR = Math.cos(time / 3100 + 1.1) * (0.045 * personalityEnergy) * (isMaleNow ? 0.32 : 1.0);
      const playfulTalkBounce =
        !isMaleNow && playfulFactor > 0.35 && (isActivelyTalking || curSentiment === Sentiment.HAPPY || mcCur.laughBounce > 0.05)
          ? Math.max(0, Math.sin(time / 340)) * (0.10 + sp.fastEnergy * 0.14 + mcCur.laughBounce * 0.16) * playfulFactor
          : 0;

      // Compute unified 3D hip yaw up to ±45° (used identically by TorsoClothing hips AND LowerBodyLegs pelvis/legs)
      const poseHipYawBias =
        effectiveRestPose === 'three-quarter-left'
          ? -22
          : effectiveRestPose === 'three-quarter-right'
            ? 22
            : effectiveRestPose === 'contrapposto'
              ? 14
              : effectiveRestPose === 'hand-on-hip' || effectiveRestPose === 'hip-and-thigh'
                ? -12
                : effectiveRestPose === 'hand-on-hip-left'
                  ? 12
                  : effectiveRestPose === 'hand-on-thigh-right'
                    ? -7
                    : effectiveRestPose === 'hand-on-thigh-left'
                      ? 7
                      : effectiveRestPose === 'hand-in-pocket-right'
                        ? -9
                        : effectiveRestPose === 'hand-in-pocket-left'
                          ? 9
                          : 0;
      const restStanceYawBias =
        isNaturalLegPosePre && !de.activeKind
          ? bmt.restLegStance === 'soft-cross-right'
            ? 14
            : bmt.restLegStance === 'soft-cross-left'
              ? -14
              : bmt.restLegStance === 'weight-left'
                ? -8
                : bmt.restLegStance === 'weight-right'
                  ? 8
                  : bmt.restLegStance === 'step-relief-left'
                    ? -10
                    : bmt.restLegStance === 'step-relief-right'
                      ? 10
                      : 0
          : 0;
      const isSeatedNow =
        sceneModeRef.current === 'seated-chair' || sceneModeRef.current === 'talk-show';
      const hasBodyYawOverridePre =
        bodyYawOverrideRef.current !== null && bodyYawOverrideRef.current !== undefined;
      // Organic swivel-chair pivot when seated: gentle, independent rhythm per reporter, slightly livelier while speaking
      const chairPhaseSeed =
        (isMaleNow ? 2.15 : 0.45) + (hasBodyYawOverridePre ? (bodyYawOverrideRef.current as number) * 0.13 : 0);
      const chairSwivelBaseWave =
        Math.sin(time / 2500 + chairPhaseSeed) * 5.2 +
        Math.cos(time / 4400 + chairPhaseSeed * 1.65) * 3.1;
      const chairSpeechBoost = isActivelyTalking
        ? Math.sin(sp.headPhase * 0.36 + chairPhaseSeed) * (3.2 + sp.fastEnergy * 2.4)
        : curStatus === AgentStatus.LISTENING
          ? Math.sin(time / 3400 + chairPhaseSeed * 0.7) * 1.6
          : 0;
      const seatedSwivelDeg = isSeatedNow
        ? clamp(chairSwivelBaseWave + chairSpeechBoost, -11.5, 11.5)
        : 0;

      const organicHipYawWave =
        (isMaleNow
          ? Math.sin(time / 4800 + 0.4) * 2.2
          : Math.sin(time / 3300 + 0.7) * 5.2 + Math.cos(time / 5900) * 2.6) *
        personalityEnergy;
      const targetHipYawDeg = isSeatedNow
        ? clamp(
            (hasBodyYawOverridePre
              ? (bodyYawOverrideRef.current as number) * 0.62
              : manualHipRot) +
              seatedSwivelDeg * 1.05,
            -34,
            34
          )
        : clamp(
            manualHipRot +
              bmt.targetHipYaw +
              (Math.abs(manualHipRot) > 0.5 ? 0 : poseHipYawBias * (userPose === 'relaxed' ? 0.65 : 1.0) + restStanceYawBias) +
              organicHipYawWave +
              danceHipYaw,
            -45,
            45
          );
      const hipYawSin = Math.sin((targetHipYawDeg * Math.PI) / 180);

      // Smoothly animate full-body leg stance, 45° hip yaw, knee articulation, grounded foot micro-motion & resting foot crossing
      const legBodyMetrics = getBodyMetrics(
        isMaleNow,
        curBodyCfg.bodyType,
        curBodyCfg.bustSize,
        curBodyCfg.bustSeparation,
        curBodyCfg.shoulderWidth,
        curBodyCfg.armMuscularity,
        curBodyCfg.trapeziusSize
      );
      const rawTargetLegPose = getTargetLegPoseState(
        legPoseRef.current,
        effectiveRestPose,
        legBodyMetrics.hipHalfW,
        isMaleNow,
        isSeatedNow
      );
      const isNaturalLegPose = !legPoseRef.current || legPoseRef.current === 'natural' || legPoseRef.current === 'weight-shift-auto';
      const baseLegHalf = clamp(legBodyMetrics.hipHalfW * 0.56, 28, 44);
      // Differentiated masculine (broader, firmer, stiffer grounded stance) vs feminine (graceful tapered ankle line)
      const genderStanceSpread = isNaturalLegPose && !isSeatedNow ? (isMaleNow ? 9.0 : -2.5) : 0;

      // Apply autonomous resting / posture-fatigue leg stance (soft crossed ankles on female; grounded weight-shifting stances on both)
      let stanceKneeXL = rawTargetLegPose.leftKneeX - genderStanceSpread * 0.5;
      let stanceKneeXR = rawTargetLegPose.rightKneeX + genderStanceSpread * 0.5;
      let stanceKneeYL = rawTargetLegPose.leftKneeY;
      let stanceKneeYR = rawTargetLegPose.rightKneeY;
      let stanceAnkleXL = rawTargetLegPose.leftAnkleX - genderStanceSpread;
      let stanceAnkleXR = rawTargetLegPose.rightAnkleX + genderStanceSpread;
      let stanceAnkleYL = rawTargetLegPose.leftAnkleY;
      let stanceAnkleYR = rawTargetLegPose.rightAnkleY;
      let stanceKneeBendL = rawTargetLegPose.leftKneeBend;
      let stanceKneeBendR = rawTargetLegPose.rightKneeBend;
      let stanceHeelL = rawTargetLegPose.leftHeelLift;
      let stanceHeelR = rawTargetLegPose.rightHeelLift;
      let stanceFootTurnL = rawTargetLegPose.leftFootTurn;
      let stanceFootTurnR = rawTargetLegPose.rightFootTurn;
      let stanceFootScaleYL = rawTargetLegPose.leftFootScaleY;
      let stanceFootScaleYR = rawTargetLegPose.rightFootScaleY;
      let stanceCrossFront = rawTargetLegPose.crossFrontLeg;
      let stancePelvisShiftX = isNaturalLegPose || isSeatedNow ? 0 : rawTargetLegPose.pelvisShiftX * (isMaleNow ? 0.56 : 1.0);
      let stanceHipOffL = rawTargetLegPose.leftHipOffsetY;
      let stanceHipOffR = rawTargetLegPose.rightHipOffsetY;

      if (isNaturalLegPose && !de.activeKind && !isSeatedNow) {
        switch (bmt.restLegStance) {
          case 'soft-cross-right':
            // Casual subtle foot/ankle cross with right foot gracefully tucked in front of left ankle
            stancePelvisShiftX = isMaleNow ? -1.4 : -3.4;
            stanceHipOffL = -2.2;
            stanceHipOffR = 3.0;
            stanceKneeXL = 150 - baseLegHalf * 0.56;
            stanceKneeXR = 150 + baseLegHalf * 0.42;
            stanceKneeYR = 779;
            stanceKneeBendL = 0.06;
            stanceKneeBendR = 0.30;
            stanceAnkleXL = 150 + (isMaleNow ? 2 : 4);
            stanceAnkleXR = 150 - (isMaleNow ? 14 : 18);
            stanceAnkleYR = 975;
            stanceHeelR = isMaleNow ? 0.22 : 0.46;
            stanceFootTurnL = 0.14;
            stanceFootTurnR = -0.48;
            stanceFootScaleYL = 0.98;
            stanceFootScaleYR = 1.04;
            stanceCrossFront = 1;
            break;
          case 'soft-cross-left':
            // Mirror subtle foot/ankle cross with left foot gracefully tucked in front of right ankle
            stancePelvisShiftX = isMaleNow ? 1.4 : 3.4;
            stanceHipOffL = 3.0;
            stanceHipOffR = -2.2;
            stanceKneeXL = 150 - baseLegHalf * 0.42;
            stanceKneeXR = 150 + baseLegHalf * 0.56;
            stanceKneeYL = 779;
            stanceKneeBendL = 0.30;
            stanceKneeBendR = 0.06;
            stanceAnkleXL = 150 + (isMaleNow ? 14 : 18);
            stanceAnkleXR = 150 - (isMaleNow ? 2 : 4);
            stanceAnkleYL = 975;
            stanceHeelL = isMaleNow ? 0.22 : 0.46;
            stanceFootTurnL = 0.48;
            stanceFootTurnR = -0.14;
            stanceFootScaleYL = 1.04;
            stanceFootScaleYR = 0.98;
            stanceCrossFront = -1;
            break;
          case 'weight-left':
            // Resting body weight onto left supporting leg while right leg relaxes softly
            stancePelvisShiftX = isMaleNow ? -4.8 : -7.6;
            stanceHipOffL = isMaleNow ? -2.2 : -3.4;
            stanceHipOffR = isMaleNow ? 2.8 : 4.2;
            stanceKneeXR += isMaleNow ? 5.2 : 7.8;
            stanceKneeYR = isMaleNow ? 780 : 782;
            stanceKneeBendR = isMaleNow ? 0.24 : 0.36;
            stanceAnkleXR += isMaleNow ? 7.5 : 11.2;
            stanceAnkleYR = isMaleNow ? 977 : 975;
            stanceHeelR = isMaleNow ? 0.08 : 0.28;
            stanceFootTurnR = isMaleNow ? 0.42 : 0.56;
            break;
          case 'weight-right':
            // Resting body weight onto right supporting leg while left leg relaxes softly
            stancePelvisShiftX = isMaleNow ? 4.8 : 7.6;
            stanceHipOffL = isMaleNow ? 2.8 : 4.2;
            stanceHipOffR = isMaleNow ? -2.2 : -3.4;
            stanceKneeXL -= isMaleNow ? 5.2 : 7.8;
            stanceKneeYL = isMaleNow ? 780 : 782;
            stanceKneeBendL = isMaleNow ? 0.24 : 0.36;
            stanceAnkleXL -= isMaleNow ? 7.5 : 11.2;
            stanceAnkleYL = isMaleNow ? 977 : 975;
            stanceHeelL = isMaleNow ? 0.08 : 0.28;
            stanceFootTurnL = isMaleNow ? -0.42 : -0.56;
            break;
          case 'step-relief-left':
            stancePelvisShiftX = isMaleNow ? 0.8 : 2.8;
            stanceKneeXL -= isMaleNow ? 2.0 : 3.5;
            stanceKneeYL = isMaleNow ? 779 : 782;
            stanceKneeBendL = isMaleNow ? 0.10 : 0.24;
            stanceAnkleXL -= isMaleNow ? 3.8 : 6.0;
            stanceAnkleYL = isMaleNow ? 982 : 984;
            stanceAnkleYR = isMaleNow ? 976 : 974;
            stanceHeelR = isMaleNow ? 0 : 0.16;
            stanceFootTurnL = -0.16;
            stanceFootScaleYL = 1.05;
            stanceFootScaleYR = 0.96;
            break;
          case 'step-relief-right':
            stancePelvisShiftX = isMaleNow ? -0.8 : -2.8;
            stanceKneeXR += isMaleNow ? 2.0 : 3.5;
            stanceKneeYR = isMaleNow ? 779 : 782;
            stanceKneeBendR = isMaleNow ? 0.10 : 0.24;
            stanceAnkleXR += isMaleNow ? 3.8 : 6.0;
            stanceAnkleYR = isMaleNow ? 982 : 984;
            stanceAnkleYL = isMaleNow ? 976 : 974;
            stanceHeelL = isMaleNow ? 0 : 0.16;
            stanceFootTurnR = 0.16;
            stanceFootScaleYL = 0.96;
            stanceFootScaleYR = 1.05;
            break;
          case 'relaxed-open':
            // Firm wide masculine stance vs comfortable softly-open feminine stance
            stancePelvisShiftX = 0;
            stanceHipOffL = 0;
            stanceHipOffR = 0;
            stanceKneeXL = 150 - baseLegHalf * (isMaleNow ? 1.28 : 1.15) - (isMaleNow ? 6.5 : 3);
            stanceKneeXR = 150 + baseLegHalf * (isMaleNow ? 1.28 : 1.15) + (isMaleNow ? 6.5 : 3);
            stanceKneeYL = 776;
            stanceKneeYR = 776;
            stanceKneeBendL = isMaleNow ? 0.04 : 0.08;
            stanceKneeBendR = isMaleNow ? 0.04 : 0.08;
            stanceAnkleXL = 150 - baseLegHalf * (isMaleNow ? 1.48 : 1.28) - (isMaleNow ? 11 : 6);
            stanceAnkleXR = 150 + baseLegHalf * (isMaleNow ? 1.48 : 1.28) + (isMaleNow ? 11 : 6);
            stanceAnkleYL = 980;
            stanceAnkleYR = 980;
            stanceFootTurnL = isMaleNow ? -0.46 : -0.42;
            stanceFootTurnR = isMaleNow ? 0.46 : 0.42;
            break;
          case 'neutral':
          default:
            break;
        }
      }

      const kneeSwayFollow = bmt.currentHipMicro * (isMaleNow ? 0.07 : 0.44);
      const isCrossedNow = Math.abs(stanceCrossFront) > 0.35;
      const unlockedKneeL = ((bmt.kneeFlexSide === -1 ? bmt.kneeFlexAmount : 0) + (targetHipYawDeg > 14 ? (targetHipYawDeg - 14) / 145 : 0)) * (isMaleNow ? 0.45 : 1.0);
      const unlockedKneeR = ((bmt.kneeFlexSide === 1 ? bmt.kneeFlexAmount : 0) + (targetHipYawDeg < -14 ? (-targetHipYawDeg - 14) / 145 : 0)) * (isMaleNow ? 0.45 : 1.0);
      const finalKneeBendL = clamp(stanceKneeBendL + (isCrossedNow ? unlockedKneeL * 0.3 : unlockedKneeL) + actKneeL + playfulTalkBounce + danceKneeL, 0, 1);
      const finalKneeBendR = clamp(stanceKneeBendR + (isCrossedNow ? unlockedKneeR * 0.3 : unlockedKneeR) + actKneeR + playfulTalkBounce + danceKneeR, 0, 1);
      const hipTiltDy = bmt.currentHipMicro * (isMaleNow ? 0.05 : 0.34) + (finalKneeBendR - finalKneeBendL) * (isMaleNow ? 1.8 : 4.2);

      const targetLegPose: LegPoseState = {
        ...rawTargetLegPose,
        hipYawDeg: targetHipYawDeg,
        pelvisShiftX: stancePelvisShiftX,
        leftHipOffsetY: stanceHipOffL - hipTiltDy + finalKneeBendL * (isMaleNow ? 1.4 : 2.6),
        rightHipOffsetY: stanceHipOffR + hipTiltDy + finalKneeBendR * (isMaleNow ? 1.4 : 2.6),
        leftKneeX: stanceKneeXL + (isCrossedNow ? kneeSwayFollow * 0.35 : kneeSwayFollow) + hipYawSin * (isCrossedNow ? 3.5 : isMaleNow ? 4.0 : 6.5) - finalKneeBendL * (isCrossedNow ? 1.2 : isMaleNow ? 1.8 : 3.2),
        rightKneeX: stanceKneeXR + (isCrossedNow ? kneeSwayFollow * 0.35 : kneeSwayFollow) + hipYawSin * (isCrossedNow ? 3.5 : isMaleNow ? 4.0 : 6.5) + finalKneeBendR * (isCrossedNow ? 1.2 : isMaleNow ? 1.8 : 3.2),
        leftKneeY: stanceKneeYL,
        rightKneeY: stanceKneeYR,
        leftAnkleX: stanceAnkleXL + (isCrossedNow ? 0 : actAnkleXL) + danceAnkleXL,
        rightAnkleX: stanceAnkleXR + (isCrossedNow ? 0 : actAnkleXR) + danceAnkleXR,
        leftAnkleY: stanceAnkleYL,
        rightAnkleY: stanceAnkleYR,
        leftKneeBend: finalKneeBendL,
        rightKneeBend: finalKneeBendR,
        leftToeLift: clamp(rawTargetLegPose.leftToeLift + actToeL + microToeL + danceToeL, 0, 1),
        rightToeLift: clamp(rawTargetLegPose.rightToeLift + actToeR + microToeR + danceToeR, 0, 1),
        leftHeelLift: clamp(stanceHeelL + actHeelL + (isCrossedNow || isMaleNow ? 0 : unlockedKneeL * 0.24) + danceHeelL, 0, 1),
        rightHeelLift: clamp(stanceHeelR + actHeelR + (isCrossedNow || isMaleNow ? 0 : unlockedKneeR * 0.24) + danceHeelR, 0, 1),
        leftFootTurn: clamp(stanceFootTurnL + actTurnL + microFootTurnL + hipYawSin * (isMaleNow ? 0.12 : 0.20) + danceFootTurnL, -0.75, 0.75),
        rightFootTurn: clamp(stanceFootTurnR + actTurnR + microFootTurnR + hipYawSin * (isMaleNow ? 0.12 : 0.20) + danceFootTurnR, -0.75, 0.75),
        leftFootScaleY: stanceFootScaleYL,
        rightFootScaleY: stanceFootScaleYR,
        crossFrontLeg: stanceCrossFront,
        floorY: rawTargetLegPose.floorY,
      };
      const legAlpha = dtLerp(0, 1, de.activeKind || bmt.footAction !== 'none' ? (isMaleNow ? 0.11 : 0.14) : (isMaleNow ? 0.045 : 0.056));
      legPoseStateRef.current = lerpLegPoseState(legPoseStateRef.current, targetLegPose, legAlpha);

      const poseBaseYaw = getPoseBaseYaw(effectiveRestPose) * (userPose === 'relaxed' ? (isMaleNow ? 0.55 : 0.72) : 1);
      const poseBaseTilt = getPoseBaseTilt(effectiveRestPose) * (userPose === 'relaxed' ? (isMaleNow ? 0.35 : 0.80) : (isMaleNow ? 0.55 : 1));

      // Coordinate subtle torso turn with active hand gesture so the gesturing shoulder swings gracefully forward
      const hePre = handEngineRef.current;
      const gestureTurnBias =
        hePre.activeKind !== null
          ? (hePre.side === 'right' ? (isMaleNow ? -3.4 : -5.4) : (isMaleNow ? 3.4 : 5.4)) * personalityEnergy
          : 0;

      // Continuous organic spine/shoulder micro-rotation + head-follow harmony + natural upper-body counter-twist with 45° hip turns
      const organicMicroWave = (isMaleNow
        ? Math.sin(time / 4400) * 1.45 +
          Math.cos(time / 7600) * 0.85 +
          (isActivelyTalking ? Math.sin(sp.headPhase * 0.42) * 2.1 : 0)
        : Math.sin(time / 3100) * 3.8 +
          Math.cos(time / 5400) * 2.2 +
          (isActivelyTalking ? Math.sin(sp.headPhase * 0.42) * 3.8 : 0)) * personalityEnergy;

      // Upper torso naturally follows ~26% of hip yaw while leaving an expressive S-twist so face/shoulders stay engaging
      const hipTorsoFollow = clamp(legPoseStateRef.current.hipYawDeg * (isMaleNow ? 0.34 : 0.24), -12, 12);

      const harmonicTorsoFollow =
        clamp(sp.headYawCurrent * (isMaleNow ? 0.26 : 0.40), isMaleNow ? -9 : -15, isMaleNow ? 9 : 15) +
        bmt.targetYaw +
        gestureTurnBias +
        organicMicroWave +
        hipTorsoFollow +
        danceTorsoYaw;

      const hasBodyYawOverride = hasBodyYawOverridePre;
      const targetTorsoYaw = hasBodyYawOverride
        ? clamp(
            (bodyYawOverrideRef.current as number) +
              (isSeatedNow ? seatedSwivelDeg + gestureTurnBias * 0.42 : 0),
            -32,
            32
          )
        : clamp(
            poseBaseYaw +
              bodyRotationRef.current +
              harmonicTorsoFollow +
              (isSeatedNow ? seatedSwivelDeg * 0.82 : 0),
            isMaleNow ? -26 : -32,
            isMaleNow ? 26 : 32
          );

      const curTorsoYaw = smoothAnimRef.current.torsoYaw;
      const targetShoulderTilt = (isMaleNow
        ? sp.headTiltCurrent * 0.14 +
          speechShoulderSway +
          sentimentShoulderTilt * 0.55 +
          poseBaseTilt -
          curTorsoYaw * 0.045
        : sp.headTiltCurrent * (0.28 + playfulFactor * 0.12 - seriousFactor * 0.10) +
          speechShoulderSway +
          sentimentShoulderTilt +
          poseBaseTilt -
          curTorsoYaw * 0.14 -
          bmt.currentHipMicro * 0.15) + danceShoulderTilt;

      const targetShoulderShiftX = (isMaleNow
        ? Math.sin(time / 4500) * 0.95 * personalityEnergy +
          Math.sin((sp.headYawCurrent * Math.PI) / 180) * 1.9 +
          Math.sin((curTorsoYaw * Math.PI) / 180) * 1.8 +
          (isActivelyTalking ? Math.sin(sp.headPhase * 0.45) * 1.0 * personalityEnergy : 0)
        : Math.sin(time / 3200) * 2.4 * personalityEnergy +
          Math.sin((sp.headYawCurrent * Math.PI) / 180) * 3.6 +
          Math.sin((curTorsoYaw * Math.PI) / 180) * 3.4 -
          bmt.currentHipMicro * 0.18 +
          (isActivelyTalking ? Math.sin(sp.headPhase * 0.45) * 1.9 * personalityEnergy : 0)) + danceShoulderShiftX;

      // 60fps Speech-Synced & Emotion-Aware 5-Finger Hand Gesture Choreographer
      const hc = handConfigRef.current;
      const handStrength = hc.enabled ? clamp(hc.intensity, 0, 1) : 0;
      const he = handEngineRef.current;

      const startHandGesture = (
        kind: GestureChoreographyKind,
        now: number,
        preview = false
      ) => {
        he.activeKind = kind;
        he.lastKind = kind;
        he.startedAt = now;
        he.isPreview = preview;
        // Face-coordinated and greeting/heart gestures use the natural right hand cleanly
        if (
          kind === 'hair_flip' ||
          kind === 'hair_scratch' ||
          kind === 'hair_touch' ||
          kind === 'chin_think' ||
          kind === 'cheek_rest' ||
          kind === 'temple_think' ||
          kind === 'mouth_shy' ||
          kind === 'wave_hello' ||
          kind === 'heart_chest' ||
          kind === 'male_collar_adjust' ||
          kind === 'female_ear_tuck' ||
          kind === 'female_collarbone_poise'
        ) {
          he.side = 'right';
        } else {
          he.side = Math.random() < 0.56 ? (he.side === 'right' ? 'left' : 'right') : 'right';
        }
        switch (kind) {
          case 'hair_flip':
            he.attackMs = 520;
            he.holdMs = preview ? 2150 : 1750 + Math.random() * 450;
            he.releaseMs = 620;
            break;
          case 'hair_scratch':
            he.attackMs = 540;
            he.holdMs = preview ? 2250 : 1850 + Math.random() * 650;
            he.releaseMs = 600;
            break;
          case 'hair_touch':
            he.attackMs = 580;
            he.holdMs = preview ? 2350 : 2100 + Math.random() * 850;
            he.releaseMs = 640;
            break;
          case 'chin_think':
            he.attackMs = 560;
            he.holdMs = preview ? 2350 : 2250 + Math.random() * 1050;
            he.releaseMs = 640;
            break;
          case 'cheek_rest':
          case 'temple_think':
            he.attackMs = 560;
            he.holdMs = preview ? 2200 : 1950 + Math.random() * 900;
            he.releaseMs = 620;
            break;
          case 'mouth_shy':
            he.attackMs = 480;
            he.holdMs = preview ? 1950 : 1650 + Math.random() * 650;
            he.releaseMs = 580;
            break;
          case 'count_sequence':
            he.attackMs = 450;
            he.holdMs = preview ? 2150 : 1950 + Math.random() * 550;
            he.releaseMs = 560;
            break;
          case 'air_quotes':
            he.attackMs = 450;
            he.holdMs = preview ? 1750 : 1450 + Math.random() * 450;
            he.releaseMs = 540;
            break;
          case 'finger_ripple':
          case 'two_hands_balance':
            he.attackMs = 500;
            he.holdMs = preview ? 2100 : 1900 + Math.random() * 850;
            he.releaseMs = 580;
            break;
          case 'wave_hello':
            he.attackMs = 480;
            he.holdMs = preview ? 1750 : 1300 + Math.random() * 450;
            he.releaseMs = 580;
            break;
          case 'heart_chest':
            he.attackMs = 520;
            he.holdMs = preview ? 1800 : 1650 + Math.random() * 750;
            he.releaseMs = 620;
            break;
          case 'two_hands_frame':
          case 'broadcast_sweep':
          case 'debate_counter':
          case 'mic_emphasis':
            he.attackMs = 400;
            he.holdMs = preview ? 1950 : 1750 + Math.random() * 900;
            he.releaseMs = 460;
            break;
          case 'shrug_playful':
            he.attackMs = 360;
            he.holdMs = preview ? 1700 : 1400 + Math.random() * 650;
            he.releaseMs = 440;
            break;
          case 'thumbs_up':
          case 'ok_sign':
          case 'point_idea':
          case 'pinch_tap':
            he.attackMs = 460;
            he.holdMs = preview ? 1800 : 1450 + Math.random() * 750;
            he.releaseMs = 560;
            break;
          default:
            he.attackMs = 500;
            he.holdMs = preview ? 1800 : 1650 + Math.random() * 1050;
            he.releaseMs = 580;
            break;
        }
        // Adapt gesture tempo to personality: playful is snappier, serious is calmer & more deliberate
        const tempoScale = preview ? 1.0 : seriousFactor > 0.45 ? 1.14 : playfulFactor > 0.45 ? 0.86 : 1.0;
        he.attackMs = Math.round(he.attackMs * tempoScale);
        he.holdMs = Math.round(he.holdMs * tempoScale);
        he.releaseMs = Math.round(he.releaseMs * tempoScale);
      };

      const bmCfg = bodyMetricsConfigRef.current;
      const rawRestL = getRestWristAnchor(
        'left',
        bmCfg.gender === 'male',
        bmCfg.bodyType,
        bmCfg.bustSize,
        smoothAnimRef.current.torsoYaw,
        bmCfg.bustSeparation,
        bmCfg.shoulderWidth,
        effectiveRestPose,
        rpe.blend,
        bmCfg.clothingStyle
      );
      const rawRestR = getRestWristAnchor(
        'right',
        bmCfg.gender === 'male',
        bmCfg.bodyType,
        bmCfg.bustSize,
        smoothAnimRef.current.torsoYaw,
        bmCfg.bustSeparation,
        bmCfg.shoulderWidth,
        effectiveRestPose,
        rpe.blend,
        bmCfg.clothingStyle
      );
      const liveRestL = transformTorsoPoint(
        rawRestL.x,
        rawRestL.y,
        smoothAnimRef.current.shoulderShiftX,
        smoothAnimRef.current.shoulderBreathY,
        smoothAnimRef.current.shoulderBreathScale,
        smoothAnimRef.current.shoulderTilt
      );
      const liveRestR = transformTorsoPoint(
        rawRestR.x,
        rawRestR.y,
        smoothAnimRef.current.shoulderShiftX,
        smoothAnimRef.current.shoulderBreathY,
        smoothAnimRef.current.shoulderBreathScale,
        smoothAnimRef.current.shoulderTilt
      );
      const handLeftTarget: SingleHandState = {
        ...REST_HANDS_STATE.left,
        x: liveRestL.x,
        y: liveRestL.y,
        fingers: createRelaxedArticulation(),
      };
      const handRightTarget: SingleHandState = {
        ...REST_HANDS_STATE.right,
        x: liveRestR.x,
        y: liveRestR.y,
        fingers: createRelaxedArticulation(),
      };
      const faceCoopTarget = {
        headYaw: 0,
        headPitch: 0,
        headTilt: 0,
        gazeX: 0,
        gazeY: 0,
        leftBrowY: 0,
        rightBrowY: 0,
        leftBrowTilt: 0,
        rightBrowTilt: 0,
        mouthQuirkX: 0,
        mouthQuirkY: 0,
        mouthCornerL: 0,
        mouthCornerR: 0,
        lipPress: 0,
        poutAmount: 0,
        leftLowerSquint: 0,
        rightLowerSquint: 0,
        eyeSquintBoost: 0,
        hairImpulse: 0,
      };

      // Immediate live preview trigger from gear menu ("Ver Gesto" / "Gesto")
      if (handTriggerRef.current !== he.lastTriggerSeen) {
        he.lastTriggerSeen = handTriggerRef.current;
        const idx = handTriggerRef.current > 0
          ? (handTriggerRef.current - 1) % GESTURE_SHOWCASE_ORDER.length
          : he.showcaseIdx % GESTURE_SHOWCASE_ORDER.length;
        const chosen = GESTURE_SHOWCASE_ORDER[idx].kind;
        he.showcaseIdx = idx + 1;
        startHandGesture(chosen, time, true);
      }

      if (isActivelyTalking) {
        if (he.talkingSince === 0) he.talkingSince = time;
        he.silentSince = 0;
      } else {
        he.talkingSince = 0;
        if (he.silentSince === 0) he.silentSince = time;
      }

      const isReflectiveGesture = (k: GestureChoreographyKind | null) =>
        k === 'chin_think' ||
        k === 'temple_think' ||
        k === 'hair_touch' ||
        k === 'hair_scratch' ||
        k === 'hair_flip' ||
        k === 'cheek_rest' ||
        k === 'male_collar_adjust' ||
        k === 'female_ear_tuck' ||
        k === 'female_collarbone_poise';

      if (handStrength > 0.01) {
        // Trigger contextual gestures during speech, thinking, or attentive listening (distinct masculine vs feminine mannerisms!)
        if (!he.activeKind && !de.activeKind && time >= he.nextAt) {
          if (isActivelyTalking && time - he.talkingSince > 130) {
            let pool: GestureChoreographyKind[];
            if (curSentiment === Sentiment.HAPPY) {
              if (isMaleNow) {
                pool = playfulFactor > 0.35
                  ? ['broadcast_sweep', 'debate_counter', 'point_to_colleague', 'applause_ironic', 'shrug_playful', 'mic_emphasis', 'male_confident_fist', 'thumbs_up', 'ok_sign', 'male_chop_emphasis', 'two_hands_frame']
                  : ['broadcast_sweep', 'debate_counter', 'point_to_colleague', 'mic_emphasis', 'male_confident_fist', 'male_chop_emphasis', 'thumbs_up', 'open_explain', 'two_hands_frame'];
              } else {
                pool = playfulFactor > 0.35
                  ? ['broadcast_sweep', 'debate_counter', 'point_to_colleague', 'applause_ironic', 'shrug_playful', 'mic_emphasis', 'female_graceful_present', 'female_ear_tuck', 'hair_flip', 'ok_sign', 'two_hands_frame']
                  : ['broadcast_sweep', 'debate_counter', 'point_to_colleague', 'female_graceful_present', 'female_collarbone_poise', 'thumbs_up', 'open_explain', 'two_hands_frame', 'heart_chest'];
              }
            } else if (curSentiment === Sentiment.SAD || curSentiment === Sentiment.FEARFUL) {
              pool = isMaleNow
                ? ['calm_palm', 'open_explain', 'two_hands_balance', 'chin_think', 'heart_chest']
                : ['female_collarbone_poise', 'heart_chest', 'open_explain', 'calm_palm', 'two_hands_balance'];
            } else if (curSentiment === Sentiment.DOUBTFUL) {
              pool = isMaleNow
                ? ['stop_wait_palm', 'point_to_colleague', 'shrug_playful', 'debate_counter', 'applause_ironic', 'two_hands_balance', 'air_quotes', 'chin_think', 'male_chop_emphasis']
                : ['stop_wait_palm', 'point_to_colleague', 'shrug_playful', 'debate_counter', 'applause_ironic', 'two_hands_balance', 'air_quotes', 'chin_think', 'pinch_tap'];
            } else if (curSentiment === Sentiment.SURPRISED) {
              pool = isMaleNow
                ? ['hands_on_head_shock', 'stop_wait_palm', 'shrug_playful', 'broadcast_sweep', 'point_to_colleague', 'two_hands_frame', 'air_quotes']
                : ['hands_on_head_shock', 'stop_wait_palm', 'shrug_playful', 'broadcast_sweep', 'mouth_shy', 'point_to_colleague', 'two_hands_frame'];
            } else if (curSentiment === Sentiment.ANGRY) {
              pool = isMaleNow
                ? ['stop_wait_palm', 'point_to_colleague', 'mic_emphasis', 'debate_counter', 'male_chop_emphasis', 'male_confident_fist', 'point_idea']
                : ['stop_wait_palm', 'point_to_colleague', 'mic_emphasis', 'debate_counter', 'point_idea', 'pinch_tap', 'shrug_playful'];
            } else if (playfulFactor > 0.4) {
              pool = isMaleNow
                ? ['point_to_colleague', 'stop_wait_palm', 'applause_ironic', 'broadcast_sweep', 'debate_counter', 'shrug_playful', 'mic_emphasis', 'male_confident_fist', 'air_quotes', 'count_sequence']
                : ['point_to_colleague', 'stop_wait_palm', 'applause_ironic', 'broadcast_sweep', 'debate_counter', 'shrug_playful', 'mic_emphasis', 'female_graceful_present', 'air_quotes', 'finger_ripple'];
            } else if (seriousFactor > 0.45) {
              pool = isMaleNow
                ? ['broadcast_sweep', 'debate_counter', 'point_to_colleague', 'mic_emphasis', 'male_chop_emphasis', 'open_explain', 'two_hands_balance', 'point_idea']
                : ['broadcast_sweep', 'debate_counter', 'point_to_colleague', 'female_graceful_present', 'open_explain', 'two_hands_balance', 'pinch_tap'];
            } else {
              pool = isMaleNow
                ? ['broadcast_sweep', 'debate_counter', 'point_to_colleague', 'stop_wait_palm', 'mic_emphasis', 'shrug_playful', 'male_chop_emphasis', 'two_hands_balance', 'count_sequence']
                : ['broadcast_sweep', 'debate_counter', 'point_to_colleague', 'stop_wait_palm', 'mic_emphasis', 'shrug_playful', 'female_graceful_present', 'count_sequence', 'two_hands_balance'];
            }
            const filtered = pool.filter((k) => k !== he.lastKind);
            const pickPool = filtered.length > 0 ? filtered : pool;
            startHandGesture(pickPool[Math.floor(Math.random() * pickPool.length)], time, false);
          } else if (curStatus === AgentStatus.THINKING) {
            const thinkPool: GestureChoreographyKind[] = isMaleNow
              ? ['chin_think', 'male_collar_adjust', 'temple_think', 'hair_scratch']
              : emotionalTone > 0.45
                ? ['female_ear_tuck', 'chin_think', 'cheek_rest', 'female_collarbone_poise', 'hair_touch']
                : ['chin_think', 'female_collarbone_poise', 'temple_think', 'hair_scratch'];
            startHandGesture(thinkPool[Math.floor(Math.random() * thinkPool.length)], time, false);
          } else if (curStatus === AgentStatus.LISTENING && he.silentSince > 0 && time - he.silentSince > (playfulFactor > 0.35 ? 1150 : seriousFactor > 0.45 ? 3200 : 2100)) {
            // Expressive attentive listening reactions shaped by gender & personality
            const listenPool: GestureChoreographyKind[] = isMaleNow
              ? playfulFactor > 0.35
                ? ['applause_ironic', 'hands_on_head_shock', 'stop_wait_palm', 'shrug_playful', 'chin_think', 'two_hands_balance', 'thumbs_up', 'temple_think']
                : ['chin_think', 'male_collar_adjust', 'two_hands_balance', 'temple_think']
              : playfulFactor > 0.35
                ? ['applause_ironic', 'hands_on_head_shock', 'stop_wait_palm', 'shrug_playful', 'female_ear_tuck', 'chin_think', 'cheek_rest', 'hair_flip']
                : seriousFactor > 0.45
                  ? ['female_collarbone_poise', 'chin_think', 'temple_think']
                  : ['female_ear_tuck', 'chin_think', 'cheek_rest', 'two_hands_balance'];
            const filteredListen = listenPool.filter((k) => k !== he.lastKind);
            const pickListen = filteredListen.length > 0 ? filteredListen : listenPool;
            startHandGesture(pickListen[Math.floor(Math.random() * pickListen.length)], time, false);
          } else if (
            curStatus === AgentStatus.IDLE &&
            he.silentSince > 0 &&
            seriousFactor < 0.45 &&
            time - he.silentSince > (playfulFactor > 0.4 ? 2200 : 6200)
          ) {
            // Spontaneous natural idle mannerisms differentiated for male vs female
            const idlePool: GestureChoreographyKind[] = isMaleNow
              ? playfulFactor > 0.4
                ? ['male_collar_adjust', 'male_confident_fist', 'thumbs_up', 'ok_sign', 'wave_hello', 'chin_think']
                : ['male_collar_adjust', 'chin_think', 'temple_think']
              : playfulFactor > 0.4
                ? ['female_ear_tuck', 'female_graceful_present', 'female_collarbone_poise', 'hair_flip', 'wave_hello', 'cheek_rest', 'finger_ripple', 'hair_touch']
                : ['female_ear_tuck', 'female_collarbone_poise', 'hair_touch', 'cheek_rest'];
            const filteredIdle = idlePool.filter((k) => k !== he.lastKind);
            const pickIdle = filteredIdle.length > 0 ? filteredIdle : idlePool;
            startHandGesture(pickIdle[Math.floor(Math.random() * pickIdle.length)], time, false);
          }
        }

        // Gracefully wind down active speech gestures shortly after speaking stops
        if (he.activeKind && !he.isPreview) {
          const elapsed = time - he.startedAt;
          if (isReflectiveGesture(he.activeKind) && curStatus === AgentStatus.THINKING) {
            if (elapsed > he.attackMs + he.holdMs - 300) {
              he.holdMs += 600;
            }
          } else if (
            !isReflectiveGesture(he.activeKind) &&
            !isActivelyTalking &&
            curStatus !== AgentStatus.IDLE &&
            he.silentSince > 0 &&
            time - he.silentSince > 420 &&
            elapsed < he.attackMs + he.holdMs
          ) {
            he.holdMs = Math.max(0, elapsed - he.attackMs);
          } else if (
            (he.activeKind === 'chin_think' || he.activeKind === 'temple_think') &&
            curStatus !== AgentStatus.THINKING &&
            curStatus !== AgentStatus.LISTENING &&
            curStatus !== AgentStatus.IDLE &&
            !isActivelyTalking &&
            elapsed < he.attackMs + he.holdMs
          ) {
            he.holdMs = Math.max(0, elapsed - he.attackMs);
          }
        }

        if (he.activeKind) {
          const elapsed = time - he.startedAt;
          const totalMs = he.attackMs + he.holdMs + he.releaseMs;
          if (elapsed >= totalMs) {
            he.activeKind = null;
            he.isPreview = false;
            const personalityCadence = playfulFactor > 0.45 ? 0.65 : seriousFactor > 0.45 ? 1.38 : 0.92;
            const cadenceScale = lerp(1.75, 0.34, handStrength) * personalityCadence;
            const idleExtra =
              curStatus === AgentStatus.IDLE
                ? (playfulFactor > 0.45 ? 2800 + Math.random() * 2800 : 7000 + Math.random() * 5200)
                : curStatus === AgentStatus.LISTENING
                  ? (playfulFactor > 0.35 ? 1500 + Math.random() * 1600 : 3200 + Math.random() * 2800)
                  : 0;
            he.nextAt = time + (260 + Math.random() * 580) * cadenceScale + idleExtra;
          } else {
            const smootherstep = (x: number) => {
              const t = clamp(x, 0, 1);
              return t * t * t * (t * (t * 6 - 15) + 10);
            };
            let env = 0;
            if (elapsed < he.attackMs) {
              env = smootherstep(elapsed / he.attackMs);
            } else if (elapsed < he.attackMs + he.holdMs) {
              env = 1;
            } else {
              env = 1 - smootherstep((elapsed - he.attackMs - he.holdMs) / he.releaseMs);
            }

            const personalityAmp = playfulFactor > 0.45 ? 1.08 : seriousFactor > 0.45 ? 0.88 : 1.0;
            const effectiveAmp = (he.isPreview ? Math.max(0.82, handStrength) : 0.52 + handStrength * 0.54) * personalityAmp;
            const liftAmt = env * clamp(effectiveAmp, 0.48, 1.12);
            const speechStress = isActivelyTalking ? sp.smoothStress : 0;
            const speechFast = isActivelyTalking ? sp.fastEnergy : 0;
            const beatAmp = (speechFast * 3.8 + speechStress * 6.0) * effectiveAmp;
            const liveBeatY = -Math.sin(sp.headPhase * 1.05) * beatAmp - speechStress * 3.2 * effectiveAmp;
            const liveDriftX = Math.sin(elapsed * 0.0036) * 2.8 * effectiveAmp;
            const liveDriftY = Math.cos(elapsed * 0.0031) * 2.0 * effectiveAmp + breathY * 0.35;
            const liveTilt = Math.sin(sp.headPhase * 0.95) * (2.4 + beatAmp * 0.32);
            const torsoShift = targetShoulderShiftX * 0.45;
            // Live head translation offset so hand-to-face gestures stay locked to chin/cheek/hair/temple
            const headTrackX = targetShoulderShiftX * 0.55 + Math.sin((sp.headYawCurrent * Math.PI) / 180) * 5.5;
            const headTrackY = breathY * 0.55 + Math.sin((sp.headPitchCurrent * Math.PI) / 180) * 4.5;
            const talkMouthAtten = isActivelyTalking ? 0.32 : 1.0;

            const activeModalityNow = curBodyCfg.modality;
            const isFoodPropHeld =
              activeModalityNow === 'food-pizza' ||
              activeModalityNow === 'food-burger' ||
              activeModalityNow === 'food-sweets';

            const applyToSide = (
              rawSide: 'left' | 'right',
              fingers: HandArticulation,
              rawBaseX: number,
              baseY: number,
              rawBaseRot: number,
              extraWave = 0,
              baseScale = 1.19,
              isFaceAnchored = false
            ) => {
              // While the real right hand holds a food prop, route expressive gestures to the free left hand cleanly
              const redirectToLeft = isFoodPropHeld && rawSide === 'right';
              const side: 'left' | 'right' = redirectToLeft ? 'left' : rawSide;
              const baseX = redirectToLeft ? 300 - rawBaseX : rawBaseX;
              const baseRot = redirectToLeft ? -rawBaseRot : rawBaseRot;
              const tgt = side === 'left' ? handLeftTarget : handRightTarget;
              const restAnchor = side === 'left' ? liveRestL : liveRestR;
              const restX = restAnchor.x;
              const restY = restAnchor.y;
              const isSideOnHip = side === 'left' ? rpe.blend.leftHip > 0.28 : rpe.blend.rightHip > 0.28;
              const restRot = isSideOnHip
                ? (side === 'left' ? (isMaleNow ? -16 : -28) : (isMaleNow ? 16 : 28))
                : (side === 'left' ? 12 : -12);
              // Differentiate masculine (broader shoulder-aligned stance, firmer straighter wrist) vs feminine (graceful fluid S-arcs)
              const genderOutBias = isFaceAnchored ? 0 : (side === 'left' ? -1 : 1) * (isMaleNow ? 9.5 : -2.5);
              const genderYBias = isFaceAnchored ? 0 : (isMaleNow ? 6 : -3);
              const genderWaveScale = isMaleNow ? 0.62 : 1.24;
              const genderRotBias = isFaceAnchored ? 0 : (side === 'left' ? -1 : 1) * (isMaleNow ? -4 : 5);
              tgt.fingers = fingers;
              const anchorX = isFaceAnchored
                ? baseX + headTrackX + liveDriftX * 0.25
                : baseX + genderOutBias + torsoShift + liveDriftX * (side === 'left' ? -1 : 1);
              const anchorY = isFaceAnchored
                ? baseY + headTrackY + liveDriftY * 0.3
                : baseY + genderYBias + liveDriftY + liveBeatY * env;
              // Natural outward sweep arc while lifting/lowering so hands flow gracefully around torso & shoulders
              const arcSin = Math.sin(clamp(env, 0, 1) * Math.PI);
              const arcOutX = (side === 'left' ? -1 : 1) * arcSin * (isFaceAnchored ? 18 : isMaleNow ? 13 : 10);
              const yProgress = isFaceAnchored ? env : liftAmt;
              tgt.x = lerp(restX, anchorX, env) + arcOutX;
              tgt.y = lerp(restY, anchorY, yProgress);
              tgt.rotate = lerp(
                restRot,
                baseRot + genderRotBias + (isFaceAnchored ? sp.headTiltCurrent * 0.45 : liveTilt * (side === 'left' ? -0.65 : 0.65)),
                env
              );
              tgt.scale = baseScale * (0.95 + handStrength * 0.08);
              // Keep active hand solidly opaque (1.0) whenever lifted so waist handoff NEVER fades to invisible!
              tgt.opacity = env > 0.015 ? 1 : 0;
              tgt.wristWave = extraWave * genderWaveScale * env;
            };

            const s = he.side;
            const isRight = s === 'right';
            const coopEnv = env * clamp(effectiveAmp, 0.55, 1.0);

            switch (he.activeKind) {
              case 'hair_flip': {
                // Expressive 3-phase "jogando os cabelos": scoop near cheek -> dramatic outward flick & head whip -> sassy settle!
                const p = clamp(elapsed / Math.max(1, totalMs), 0, 1);
                const scoopT = smoothstep(0.06, 0.30, p);
                const flickT = smoothstep(0.30, 0.62, p);
                const settleT = smoothstep(0.62, 0.92, p);
                const whipImpulse = Math.sin(clamp((p - 0.28) / 0.36, 0, 1) * Math.PI);
                const handX = lerp(224, 266, flickT) - settleT * 10;
                const handY = lerp(230, 194, flickT) + settleT * 28;
                const handRot = lerp(-24, 20, flickT) - settleT * 8;
                const fingers: HandArticulation = {
                  index: { curl: lerp(0.34, 0.08, flickT), spread: lerp(-4, -15, flickT), tipBendX: -1.2 * (1 - flickT) },
                  middle: { curl: lerp(0.30, 0.06, flickT), spread: lerp(0, -3, flickT), tipBendX: 0 },
                  ring: { curl: lerp(0.34, 0.08, flickT), spread: lerp(5, 11, flickT), tipBendX: 0 },
                  pinky: { curl: lerp(0.42, 0.14, flickT), spread: lerp(10, 20, flickT), tipBendX: 0 },
                  thumb: { angle: lerp(-46, -62, flickT), curl: lerp(0.22, 0.08, flickT), oppose: 0.08 },
                  backView: lerp(0.35, 0.12, flickT),
                };
                applyToSide(
                  'right',
                  fingers,
                  handX,
                  handY,
                  handRot,
                  whipImpulse * 16,
                  1.20,
                  true
                );
                // Dramatic coordinated head whip + huge lush hair sway wave + playful sassy smirk
                const headTiltWave = lerp(8.5 * scoopT, -13.5, flickT) + settleT * 6.5;
                const headYawWave = lerp(-10.5 * scoopT, 16.5, flickT) - settleT * 6.5;
                faceCoopTarget.headTilt = headTiltWave * coopEnv;
                faceCoopTarget.headYaw = headYawWave * coopEnv;
                faceCoopTarget.headPitch = (whipImpulse * 7.5 + settleT * 2.0) * coopEnv;
                faceCoopTarget.gazeX = (flickT * -2.2 + settleT * 1.4) * coopEnv;
                faceCoopTarget.gazeY = -0.8 * coopEnv;
                faceCoopTarget.leftBrowY = -2.8 * coopEnv;
                faceCoopTarget.rightBrowY = (-4.8 * flickT - 2.2) * coopEnv;
                faceCoopTarget.mouthQuirkX = 2.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthQuirkY = -1.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerL = -2.2 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -5.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.leftLowerSquint = 0.28 * coopEnv;
                faceCoopTarget.rightLowerSquint = 0.36 * coopEnv;
                faceCoopTarget.eyeSquintBoost = 0.34 * coopEnv;
                faceCoopTarget.hairImpulse = (whipImpulse * 26 - settleT * 9.5) * coopEnv;
                break;
              }

              case 'hair_scratch': {
                // Expressive "coçando os cabelos / cabeça": curled fingers actively ruffle side-crown hair with playful perplexed face!
                const scratchOsc = Math.sin(elapsed * 0.0155);
                const scratchAlt = Math.cos(elapsed * 0.0155);
                const fingers: HandArticulation = {
                  index: { curl: 0.44 + scratchOsc * 0.18, spread: -8 + scratchAlt * 3, tipBendX: -1.8 },
                  middle: { curl: 0.50 - scratchOsc * 0.18, spread: -1 + scratchOsc * 2.5, tipBendX: -0.6 },
                  ring: { curl: 0.54 + scratchAlt * 0.16, spread: 6 + scratchOsc * 2.5, tipBendX: 0 },
                  pinky: { curl: 0.62 - scratchAlt * 0.14, spread: 12, tipBendX: 0 },
                  thumb: { angle: -54 + scratchOsc * 5, curl: 0.24, oppose: 0.10 },
                  backView: 0.45,
                };
                applyToSide(
                  'right',
                  fingers,
                  236 + scratchOsc * 5.2,
                  196 + scratchAlt * 4.5,
                  -30 + scratchOsc * 6.5,
                  scratchOsc * 9.5,
                  1.19,
                  true
                );
                // Coordinated puzzled / playful head lean + active hair ruffling + wry pout
                faceCoopTarget.headTilt = (10.5 + scratchOsc * 2.2) * coopEnv;
                faceCoopTarget.headYaw = -11.5 * coopEnv;
                faceCoopTarget.headPitch = (-3.5 + scratchAlt * 1.4) * coopEnv;
                faceCoopTarget.gazeX = -2.4 * coopEnv;
                faceCoopTarget.gazeY = -2.2 * coopEnv;
                faceCoopTarget.leftBrowY = 2.8 * coopEnv;
                faceCoopTarget.leftBrowTilt = 5.5 * coopEnv;
                faceCoopTarget.rightBrowY = -5.2 * coopEnv;
                faceCoopTarget.rightBrowTilt = -4.0 * coopEnv;
                faceCoopTarget.mouthQuirkX = -3.4 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthQuirkY = -0.8 * coopEnv * talkMouthAtten;
                faceCoopTarget.poutAmount = 0.42 * coopEnv * talkMouthAtten;
                faceCoopTarget.leftLowerSquint = 0.26 * coopEnv;
                faceCoopTarget.rightLowerSquint = 0.18 * coopEnv;
                faceCoopTarget.hairImpulse = (5.0 + scratchOsc * 13.5) * coopEnv;
                break;
              }

              case 'hair_touch': {
                // Coordinated hand-in-hair gesture: fingers comb & tuck a side strand while head tilts and hair sways!
                const strokePhase = elapsed * 0.0052;
                const stroke = Math.sin(strokePhase);
                const tuck = 0.5 + 0.5 * Math.sin(strokePhase - 0.5);
                const fingers: HandArticulation = {
                  index: { curl: 0.20 + tuck * 0.24, spread: -5 + stroke * 2.5, tipBendX: -2.2 * tuck },
                  middle: { curl: 0.16 + tuck * 0.28, spread: 1 + stroke * 2.0, tipBendX: 0 },
                  ring: { curl: 0.26 + tuck * 0.26, spread: 6, tipBendX: 0 },
                  pinky: { curl: 0.36 + tuck * 0.24, spread: 11, tipBendX: 0 },
                  thumb: { angle: -52 + stroke * 4, curl: 0.20 + tuck * 0.12, oppose: 0.12 + tuck * 0.08 },
                  backView: 0.32,
                };
                applyToSide(
                  'right',
                  fingers,
                  242 + stroke * 4.5,
                  236 + tuck * 7.5,
                  -15 + stroke * 4.5,
                  stroke * 5.2,
                  1.18,
                  true
                );
                // Coordinated face & hair physics reaction
                faceCoopTarget.headTilt = (7.5 + stroke * 1.6) * coopEnv;
                faceCoopTarget.headYaw = -8.5 * coopEnv;
                faceCoopTarget.headPitch = 3.5 * coopEnv;
                faceCoopTarget.gazeX = 1.2 * coopEnv;
                faceCoopTarget.gazeY = -0.5 * coopEnv;
                faceCoopTarget.leftBrowY = -1.8 * coopEnv;
                faceCoopTarget.rightBrowY = -2.6 * coopEnv;
                faceCoopTarget.mouthQuirkX = 1.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthQuirkY = -1.5 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerL = -1.8 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -3.0 * coopEnv * talkMouthAtten;
                faceCoopTarget.leftLowerSquint = 0.18 * coopEnv;
                faceCoopTarget.rightLowerSquint = 0.22 * coopEnv;
                faceCoopTarget.eyeSquintBoost = 0.24 * coopEnv;
                faceCoopTarget.hairImpulse = (4.2 + stroke * 7.5) * coopEnv;
                break;
              }

              case 'chin_think': {
                // Exaggerated thoughtful hand on chin: stroking/tapping chin with dramatic brow asymmetry, deep tilt, upward gaze & thinking pout!
                const thinkTap = 0.5 + 0.5 * Math.sin(elapsed * 0.0056);
                const chinStroke = Math.sin(elapsed * 0.0038);
                const fingers: HandArticulation = {
                  index: { curl: 0.26 + thinkTap * 0.22, spread: -4, tipBendX: -2.4 },
                  middle: { curl: 0.72 + thinkTap * 0.10, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.86, spread: 4, tipBendX: 0 },
                  pinky: { curl: 0.92, spread: 7, tipBendX: 0 },
                  thumb: { angle: -44 + chinStroke * 4, curl: 0.16, oppose: 0.08 },
                  backView: 0.72,
                };
                applyToSide(
                  'right',
                  fingers,
                  184 + chinStroke * 2.5,
                  314 + thinkTap * 2.2,
                  -22 + chinStroke * 3.0,
                  chinStroke * 3.5,
                  1.20,
                  true
                );
                // Exaggerated contemplative face expression (deep tilt + asymmetric brows + sideways thinking pout!)
                faceCoopTarget.headYaw = 14.0 * coopEnv;
                faceCoopTarget.headTilt = -9.2 * coopEnv;
                faceCoopTarget.headPitch = 7.2 * coopEnv;
                faceCoopTarget.gazeX = 3.4 * coopEnv;
                faceCoopTarget.gazeY = -3.1 * coopEnv;
                faceCoopTarget.leftBrowY = 3.2 * coopEnv;
                faceCoopTarget.leftBrowTilt = 6.2 * coopEnv;
                faceCoopTarget.rightBrowY = -6.0 * coopEnv;
                faceCoopTarget.rightBrowTilt = -4.5 * coopEnv;
                faceCoopTarget.mouthQuirkX = -3.4 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthQuirkY = -0.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.poutAmount = 0.54 * coopEnv * talkMouthAtten;
                faceCoopTarget.lipPress = 0.24 * coopEnv * talkMouthAtten;
                faceCoopTarget.leftLowerSquint = 0.30 * coopEnv;
                break;
              }

              case 'cheek_rest': {
                // Affectionate hand cupping right cheek while head leans warmly into palm with gentle smile
                const breathFlex = Math.sin(elapsed * 0.0044);
                const fingers: HandArticulation = {
                  index: { curl: 0.18 + breathFlex * 0.05, spread: -3, tipBendX: -1.0 },
                  middle: { curl: 0.16 + breathFlex * 0.05, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.24 + breathFlex * 0.06, spread: 4, tipBendX: 0 },
                  pinky: { curl: 0.32 + breathFlex * 0.06, spread: 8, tipBendX: 0 },
                  thumb: { angle: -48, curl: 0.16, oppose: 0.08 },
                  backView: 0.58,
                };
                applyToSide(
                  'right',
                  fingers,
                  222,
                  278 + breathFlex * 1.5,
                  -16,
                  breathFlex * 2.0,
                  1.18,
                  true
                );
                faceCoopTarget.headTilt = 9.5 * coopEnv;
                faceCoopTarget.headYaw = -6.5 * coopEnv;
                faceCoopTarget.headPitch = -2.5 * coopEnv;
                faceCoopTarget.gazeX = -0.6 * coopEnv;
                faceCoopTarget.gazeY = 0.2 * coopEnv;
                faceCoopTarget.leftBrowY = -1.6 * coopEnv;
                faceCoopTarget.rightBrowY = -2.0 * coopEnv;
                faceCoopTarget.mouthQuirkY = -1.8 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerL = -2.2 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -2.8 * coopEnv * talkMouthAtten;
                faceCoopTarget.leftLowerSquint = 0.22 * coopEnv;
                faceCoopTarget.rightLowerSquint = 0.26 * coopEnv;
                faceCoopTarget.eyeSquintBoost = 0.28 * coopEnv;
                break;
              }

              case 'temple_think': {
                // Focused finger tapping right temple with concentrated brows and upward thoughtful glance
                const tap = 0.5 + 0.5 * Math.sin(elapsed * 0.0088);
                const fingers: HandArticulation = {
                  index: { curl: 0.10 + tap * 0.20, spread: -5, tipBendX: -1.4 },
                  middle: { curl: 0.20 + tap * 0.18, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.90, spread: 5, tipBendX: 0 },
                  pinky: { curl: 0.94, spread: 9, tipBendX: 0 },
                  thumb: { angle: -24, curl: 0.44, oppose: 0.78 },
                  backView: 0.22,
                };
                applyToSide(
                  'right',
                  fingers,
                  238 - tap * 2.5,
                  204,
                  -16,
                  -tap * 3.8,
                  1.16,
                  true
                );
                faceCoopTarget.headYaw = -7.5 * coopEnv;
                faceCoopTarget.headTilt = -4.5 * coopEnv;
                faceCoopTarget.headPitch = 2.8 * coopEnv;
                faceCoopTarget.gazeX = 1.6 * coopEnv;
                faceCoopTarget.gazeY = -1.9 * coopEnv;
                faceCoopTarget.leftBrowY = (1.8 - tap * 0.8) * coopEnv;
                faceCoopTarget.rightBrowY = (1.0 - tap * 1.2) * coopEnv;
                faceCoopTarget.leftBrowTilt = 4.2 * coopEnv;
                faceCoopTarget.rightBrowTilt = 3.6 * coopEnv;
                faceCoopTarget.leftLowerSquint = 0.24 * coopEnv;
                faceCoopTarget.rightLowerSquint = 0.24 * coopEnv;
                faceCoopTarget.lipPress = 0.26 * coopEnv * talkMouthAtten;
                break;
              }

              case 'mouth_shy': {
                // Graceful back-of-hand fingers rising near the mouth corner for shy laugh / pleasant surprise
                const flutter = Math.sin(elapsed * 0.0075);
                const fingers: HandArticulation = {
                  index: { curl: 0.20 + flutter * 0.05, spread: 2, tipBendX: 0 },
                  middle: { curl: 0.18 + flutter * 0.05, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.24 + flutter * 0.06, spread: -1, tipBendX: 0 },
                  pinky: { curl: 0.30 + flutter * 0.06, spread: -4, tipBendX: 0 },
                  thumb: { angle: -44, curl: 0.16, oppose: 0.06 },
                  backView: 0.92,
                };
                applyToSide(
                  'right',
                  fingers,
                  194,
                  294 + flutter * 2.0,
                  -22,
                  flutter * 2.8,
                  1.17,
                  true
                );
                faceCoopTarget.headTilt = 6.5 * coopEnv;
                faceCoopTarget.headYaw = -5.5 * coopEnv;
                faceCoopTarget.headPitch = -2.0 * coopEnv;
                faceCoopTarget.leftBrowY = -3.4 * coopEnv;
                faceCoopTarget.rightBrowY = -3.8 * coopEnv;
                faceCoopTarget.mouthCornerL = -2.0 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -2.4 * coopEnv * talkMouthAtten;
                faceCoopTarget.leftLowerSquint = 0.24 * coopEnv;
                faceCoopTarget.rightLowerSquint = 0.24 * coopEnv;
                faceCoopTarget.eyeSquintBoost = 0.30 * coopEnv;
                break;
              }

              case 'count_sequence': {
                // Sequentially unfolds Index (1) -> Middle (2) -> Ring (3) with crisp per-finger pops
                const holdElapsed = Math.max(0, elapsed - he.attackMs * 0.35);
                const oneUp = smoothstep(0, 220, holdElapsed);
                const twoUp = smoothstep(560, 790, holdElapsed);
                const threeUp = smoothstep(1150, 1380, holdElapsed);
                const popPulse =
                  Math.sin(clamp(holdElapsed / 220, 0, 1) * Math.PI) * 5.2 +
                  Math.sin(clamp((holdElapsed - 560) / 230, 0, 1) * Math.PI) * 5.2 +
                  Math.sin(clamp((holdElapsed - 1150) / 230, 0, 1) * Math.PI) * 5.2;

                const fingers: HandArticulation = {
                  index: { curl: lerp(0.88, 0.04, oneUp), spread: lerp(-2, -9, twoUp), tipBendX: 0 },
                  middle: { curl: lerp(0.94, 0.04, twoUp), spread: lerp(0, 1, threeUp), tipBendX: 0 },
                  ring: { curl: lerp(0.95, 0.06, threeUp), spread: lerp(2, 9, threeUp), tipBendX: 0 },
                  pinky: { curl: 0.96, spread: 7, tipBendX: 0 },
                  thumb: {
                    angle: lerp(-22, -32, threeUp),
                    curl: lerp(0.50, 0.38, threeUp),
                    oppose: lerp(0.88, 0.64, threeUp),
                  },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 236 : 64,
                  364 - popPulse * 0.9,
                  isRight ? -10 : 10,
                  Math.sin(elapsed * 0.008) * 3.5 + (isRight ? -popPulse * 0.8 : popPulse * 0.8),
                  1.12
                );
                break;
              }

              case 'pinch_tap': {
                // Precision thumb-index pinch that taps rhythmically with speech or heartbeat
                const tap = 0.5 + 0.5 * Math.sin(elapsed * 0.0125);
                const pinchClose = clamp(0.62 + tap * 0.34 + speechStress * 0.25, 0.45, 1);
                const fingers: HandArticulation = {
                  index: {
                    curl: lerp(0.28, 0.49, pinchClose),
                    spread: lerp(-8, -4, pinchClose),
                    tipBendX: lerp(-2.8, -5.8, pinchClose),
                  },
                  middle: {
                    curl: 0.24 + (1 - pinchClose) * 0.14 + Math.sin(elapsed * 0.0125 - 0.5) * 0.06,
                    spread: 3,
                    tipBendX: 0,
                  },
                  ring: {
                    curl: 0.34 + Math.sin(elapsed * 0.0125 - 1.0) * 0.07,
                    spread: 9,
                    tipBendX: 0,
                  },
                  pinky: {
                    curl: 0.44 + Math.sin(elapsed * 0.0125 - 1.5) * 0.08,
                    spread: 15,
                    tipBendX: 0,
                  },
                  thumb: {
                    angle: lerp(-50, -40, pinchClose),
                    curl: lerp(0.24, 0.46, pinchClose),
                    oppose: lerp(0.22, 0.40, pinchClose),
                  },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 228 : 72,
                  368 - pinchClose * 4.5,
                  isRight ? -16 : 16,
                  Math.sin(elapsed * 0.011) * 5.2 + speechStress * 8.5,
                  1.12
                );
                break;
              }

              case 'air_quotes': {
                // Both hands raised performing two crisp air-quote bends with index & middle fingers
                const holdT = Math.max(0, elapsed - he.attackMs * 0.5);
                const q1 = Math.sin(clamp((holdT - 120) / 300, 0, 1) * Math.PI);
                const q2 = Math.sin(clamp((holdT - 560) / 300, 0, 1) * Math.PI);
                const q3 = Math.sin(clamp((holdT - 1050) / 320, 0, 1) * Math.PI);
                const quoteBend = clamp(Math.max(q1, q2, q3), 0, 1);

                const makeQuoteHand = (offset: number): HandArticulation => ({
                  index: { curl: 0.07 + quoteBend * 0.52, spread: -7 - quoteBend * 2, tipBendX: 0 },
                  middle: { curl: 0.06 + clamp(quoteBend + offset, 0, 1) * 0.54, spread: 4 + quoteBend * 2, tipBendX: 0 },
                  ring: { curl: 0.94, spread: 4, tipBendX: 0 },
                  pinky: { curl: 0.96, spread: 8, tipBendX: 0 },
                  thumb: { angle: -22, curl: 0.48, oppose: 0.88 },
                  backView: 0,
                });

                applyToSide('left', makeQuoteHand(0.03), 66, 344 + quoteBend * 4, 10, quoteBend * 6.5, 1.10);
                applyToSide('right', makeQuoteHand(-0.02), 234, 344 + quoteBend * 4, -10, -quoteBend * 6.5, 1.10);
                break;
              }

              case 'ok_sign': {
                // Index & thumb form a clean OK ring while middle, ring, and pinky fan expressively
                const fanWave = Math.sin(elapsed * 0.0085);
                const fingers: HandArticulation = {
                  index: { curl: 0.47, spread: -5, tipBendX: -6.2 },
                  middle: { curl: 0.05 + Math.max(0, fanWave) * 0.06, spread: 3 + fanWave * 1.8, tipBendX: 0 },
                  ring: { curl: 0.08 + Math.max(0, Math.sin(elapsed * 0.0085 - 0.6)) * 0.07, spread: 10 + fanWave * 2, tipBendX: 0 },
                  pinky: { curl: 0.13 + Math.max(0, Math.sin(elapsed * 0.0085 - 1.2)) * 0.08, spread: 17 + fanWave * 2.2, tipBendX: 0 },
                  thumb: { angle: -44, curl: 0.46, oppose: 0.34 },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 234 : 66,
                  362,
                  isRight ? -11 : 11,
                  Math.sin(elapsed * 0.0075) * 4.5 + speechStress * 5.0,
                  1.12
                );
                break;
              }

              case 'point_idea': {
                // Index finger raised straight upright with an emphasizing nod; other fingers neatly closed
                const nod = 0.5 + 0.5 * Math.sin(elapsed * 0.0115);
                const fingers: HandArticulation = {
                  index: { curl: 0.03 + nod * 0.09, spread: -3, tipBendX: 0 },
                  middle: { curl: 0.94, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.96, spread: 5, tipBendX: 0 },
                  pinky: { curl: 0.97, spread: 9, tipBendX: 0 },
                  thumb: { angle: -22, curl: 0.48, oppose: 0.90 },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 238 : 62,
                  354 - nod * 4.2,
                  isRight ? -8 : 8,
                  Math.sin(elapsed * 0.0105) * 5.5 + speechStress * 7.5,
                  1.12
                );
                break;
              }

              case 'finger_ripple': {
                // Continuous sequential finger wave (index -> middle -> ring -> pinky) like enumerating nuances
                const w = elapsed * 0.0092;
                const c0 = 0.10 + (0.5 + 0.5 * Math.sin(w)) * 0.48;
                const c1 = 0.10 + (0.5 + 0.5 * Math.sin(w - 0.95)) * 0.50;
                const c2 = 0.12 + (0.5 + 0.5 * Math.sin(w - 1.90)) * 0.52;
                const c3 = 0.16 + (0.5 + 0.5 * Math.sin(w - 2.85)) * 0.52;
                const fingers: HandArticulation = {
                  index: { curl: c0, spread: -8 + c0 * 5, tipBendX: 0 },
                  middle: { curl: c1, spread: -1 + c1 * 2, tipBendX: 0 },
                  ring: { curl: c2, spread: 5 + (1 - c2) * 3, tipBendX: 0 },
                  pinky: { curl: c3, spread: 12 + (1 - c3) * 4, tipBendX: 0 },
                  thumb: {
                    angle: -44 + Math.sin(w + 0.7) * 7,
                    curl: 0.18 + (0.5 + 0.5 * Math.sin(w + 0.7)) * 0.18,
                    oppose: 0.18 + (0.5 + 0.5 * Math.sin(w + 0.7)) * 0.16,
                  },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 236 : 64,
                  368,
                  isRight ? -15 : 15,
                  Math.sin(w * 0.5) * 4.8,
                  1.12
                );
                break;
              }

              case 'thumbs_up': {
                // Crisp positive thumbs-up with all four fingers curled into fist & joyful bounce
                const bounce = Math.sin(elapsed * 0.011);
                const fingers: HandArticulation = {
                  index: { curl: 0.95, spread: -2, tipBendX: 0 },
                  middle: { curl: 0.96, spread: 0, tipBendX: 0 },
                  ring: { curl: 0.97, spread: 3, tipBendX: 0 },
                  pinky: { curl: 0.98, spread: 6, tipBendX: 0 },
                  thumb: { angle: -20 + bounce * 3.5, curl: 0.05, oppose: 0.02 },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 236 : 64,
                  360 - Math.max(0, bounce) * 5.0,
                  isRight ? -18 + bounce * 4.5 : 18 - bounce * 4.5,
                  bounce * 5.5,
                  1.14
                );
                break;
              }

              case 'wave_hello': {
                // Friendly raised wave with fluttering, slightly splayed fingers
                const wave = Math.sin(elapsed * 0.0155);
                const fingers: HandArticulation = {
                  index: { curl: 0.05 + (0.5 + 0.5 * Math.sin(elapsed * 0.0155 + 0.2)) * 0.14, spread: -9, tipBendX: 0 },
                  middle: { curl: 0.04 + (0.5 + 0.5 * Math.sin(elapsed * 0.0155 - 0.3)) * 0.15, spread: -1, tipBendX: 0 },
                  ring: { curl: 0.06 + (0.5 + 0.5 * Math.sin(elapsed * 0.0155 - 0.8)) * 0.17, spread: 6, tipBendX: 0 },
                  pinky: { curl: 0.10 + (0.5 + 0.5 * Math.sin(elapsed * 0.0155 - 1.3)) * 0.20, spread: 13, tipBendX: 0 },
                  thumb: { angle: -48 + wave * 4, curl: 0.10, oppose: 0.06 },
                  backView: 0,
                };
                applyToSide(
                  'right',
                  fingers,
                  252,
                  322,
                  -10,
                  wave * 15.5,
                  1.14
                );
                faceCoopTarget.headTilt = 4.5 * coopEnv;
                faceCoopTarget.mouthCornerL = -1.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -1.8 * coopEnv * talkMouthAtten;
                break;
              }

              case 'two_hands_balance': {
                // Two hands weighing options like a scale; fingers open as a hand rises and curl gently as it lowers
                const scaleWave = Math.sin(elapsed * 0.0064);
                const makeScaleFingers = (rise: number): HandArticulation => {
                  const openFactor = 0.5 + 0.5 * rise;
                  return {
                    index: { curl: lerp(0.32, 0.08, openFactor), spread: lerp(-4, -9, openFactor), tipBendX: 0 },
                    middle: { curl: lerp(0.30, 0.07, openFactor), spread: -1, tipBendX: 0 },
                    ring: { curl: lerp(0.36, 0.11, openFactor), spread: lerp(3, 7, openFactor), tipBendX: 0 },
                    pinky: { curl: lerp(0.44, 0.16, openFactor), spread: lerp(8, 14, openFactor), tipBendX: 0 },
                    thumb: { angle: lerp(-36, -48, openFactor), curl: lerp(0.24, 0.12, openFactor), oppose: lerp(0.22, 0.10, openFactor) },
                    backView: 0,
                  };
                };
                applyToSide(
                  'left',
                  makeScaleFingers(scaleWave),
                  62,
                  376 - scaleWave * 9.5,
                  18 - scaleWave * 5,
                  scaleWave * 4.5,
                  1.10
                );
                applyToSide(
                  'right',
                  makeScaleFingers(-scaleWave),
                  238,
                  376 + scaleWave * 9.5,
                  -18 - scaleWave * 5,
                  -scaleWave * 4.5,
                  1.10
                );
                faceCoopTarget.headTilt = -scaleWave * 4.0 * coopEnv;
                break;
              }

              case 'two_hands_frame': {
                // Both hands framing an explanation with coordinated finger expansion on speech stress
                const spreadPulse = Math.sin(elapsed * 0.0058) * 6.0 + speechStress * 7.5;
                const openAmt = clamp(0.55 + Math.sin(elapsed * 0.0068) * 0.25 + speechStress * 0.25, 0.2, 1);
                const makeFrameHand = (phaseOffset: number): HandArticulation => ({
                  index: { curl: lerp(0.28, 0.06, openAmt) + Math.sin(elapsed * 0.009 + phaseOffset) * 0.05, spread: -8, tipBendX: 0 },
                  middle: { curl: lerp(0.25, 0.05, openAmt) + Math.sin(elapsed * 0.009 + phaseOffset - 0.4) * 0.05, spread: -1, tipBendX: 0 },
                  ring: { curl: lerp(0.32, 0.10, openAmt) + Math.sin(elapsed * 0.009 + phaseOffset - 0.8) * 0.06, spread: 6, tipBendX: 0 },
                  pinky: { curl: lerp(0.40, 0.16, openAmt) + Math.sin(elapsed * 0.009 + phaseOffset - 1.2) * 0.07, spread: 13, tipBendX: 0 },
                  thumb: { angle: lerp(-38, -48, openAmt), curl: 0.14, oppose: 0.12 },
                  backView: 0,
                });
                applyToSide(
                  'left',
                  makeFrameHand(0),
                  64 - spreadPulse * 0.6,
                  378,
                  16 - spreadPulse * 0.35,
                  Math.sin(elapsed * 0.007) * 4.6,
                  1.10
                );
                applyToSide(
                  'right',
                  makeFrameHand(0.7),
                  236 + spreadPulse * 0.6,
                  378,
                  -16 + spreadPulse * 0.35,
                  -Math.sin(elapsed * 0.007 + 0.5) * 4.6,
                  1.10
                );
                break;
              }

              case 'open_explain': {
                // Warm open explanatory palm with natural organic finger breathing
                const w = elapsed * 0.0078;
                const stressFlex = speechStress * 0.14;
                const fingers: HandArticulation = {
                  index: { curl: clamp(0.11 - stressFlex + Math.sin(w) * 0.08, 0.02, 0.45), spread: -7, tipBendX: 0 },
                  middle: { curl: clamp(0.09 - stressFlex + Math.sin(w - 0.5) * 0.08, 0.02, 0.45), spread: -1, tipBendX: 0 },
                  ring: { curl: clamp(0.15 - stressFlex * 0.8 + Math.sin(w - 1.0) * 0.09, 0.04, 0.55), spread: 5, tipBendX: 0 },
                  pinky: { curl: clamp(0.22 - stressFlex * 0.7 + Math.sin(w - 1.5) * 0.10, 0.06, 0.65), spread: 12, tipBendX: 0 },
                  thumb: { angle: -44 - speechStress * 5, curl: 0.14, oppose: 0.12 },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 236 : 64,
                  372,
                  isRight ? -14 : 14,
                  Math.sin(w) * 5.2 + speechStress * 6.8,
                  1.12
                );
                break;
              }

              case 'calm_palm': {
                // Reassuring steady palm with gently splayed fingers and slow calming downward cadence
                const calmPulse = 0.5 + 0.5 * Math.sin(elapsed * 0.0052);
                const fingers: HandArticulation = {
                  index: { curl: 0.06 + calmPulse * 0.10, spread: -10, tipBendX: 0 },
                  middle: { curl: 0.05 + calmPulse * 0.09, spread: -2, tipBendX: 0 },
                  ring: { curl: 0.07 + calmPulse * 0.11, spread: 6, tipBendX: 0 },
                  pinky: { curl: 0.10 + calmPulse * 0.13, spread: 14, tipBendX: 0 },
                  thumb: { angle: -50, curl: 0.10, oppose: 0.08 },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 232 : 68,
                  374 + calmPulse * 6.5,
                  isRight ? -12 : 12,
                  Math.sin(elapsed * 0.0052) * 3.8,
                  1.12
                );
                break;
              }

              case 'heart_chest': {
                // Back-of-hand gentle placement over chest with fingers closed warmly together
                const pulse = Math.sin(elapsed * 0.0046);
                const fingers: HandArticulation = {
                  index: { curl: 0.18 + pulse * 0.03, spread: 2, tipBendX: 0 },
                  middle: { curl: 0.16 + pulse * 0.03, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.20 + pulse * 0.03, spread: -1, tipBendX: 0 },
                  pinky: { curl: 0.25 + pulse * 0.04, spread: -4, tipBendX: 0 },
                  thumb: { angle: -44, curl: 0.16, oppose: 0.06 },
                  backView: 1,
                };
                applyToSide(
                  'right',
                  fingers,
                  184,
                  390 + pulse * 1.6,
                  -44,
                  pulse * 2.4,
                  1.12
                );
                faceCoopTarget.headTilt = 4.5 * coopEnv;
                faceCoopTarget.headPitch = -2.5 * coopEnv;
                faceCoopTarget.eyeSquintBoost = 0.20 * coopEnv;
                break;
              }

              case 'male_chop_emphasis': {
                // Firm masculine executive edge-hand vertical emphasis chop (fingers tightly aligned, crisp rhythmic beat)
                const beat = Math.sin(elapsed * 0.0115);
                const fingers: HandArticulation = {
                  index: { curl: 0.08, spread: -1, tipBendX: 0 },
                  middle: { curl: 0.08, spread: 0, tipBendX: 0 },
                  ring: { curl: 0.11, spread: 1, tipBendX: 0 },
                  pinky: { curl: 0.14, spread: 2, tipBendX: 0 },
                  thumb: { angle: -18, curl: 0.28, oppose: 0.34 },
                  backView: 0.62,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 222 : 78,
                  364 + beat * 11,
                  isRight ? -24 + beat * 8 : 24 - beat * 8,
                  beat * 5.2,
                  1.15
                );
                faceCoopTarget.headPitch = -2.2 * coopEnv + beat * 1.4 * coopEnv;
                faceCoopTarget.leftBrowY = 1.2 * coopEnv;
                faceCoopTarget.rightBrowY = 1.2 * coopEnv;
                break;
              }

              case 'male_confident_fist': {
                // Assured masculine chest-level closed-fist nod of determination & enthusiasm
                const pump = Math.sin(elapsed * 0.0095);
                const fingers: HandArticulation = {
                  index: { curl: 0.94, spread: 0, tipBendX: 0 },
                  middle: { curl: 0.96, spread: 0, tipBendX: 0 },
                  ring: { curl: 0.96, spread: 0, tipBendX: 0 },
                  pinky: { curl: 0.92, spread: 0, tipBendX: 0 },
                  thumb: { angle: -16, curl: 0.62, oppose: 0.88 },
                  backView: 0.15,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 214 : 86,
                  362 + pump * 8,
                  isRight ? -18 + pump * 6 : 18 - pump * 6,
                  pump * 3.5,
                  1.14
                );
                faceCoopTarget.headPitch = -2.8 * coopEnv + pump * 1.8 * coopEnv;
                faceCoopTarget.mouthCornerL = -1.4 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -1.4 * coopEnv * talkMouthAtten;
                break;
              }

              case 'male_collar_adjust': {
                // Classic masculine confident collar / neck-line adjustment with squared chin & slight yaw
                const tug = Math.sin(elapsed * 0.0072);
                const fingers: HandArticulation = {
                  index: { curl: 0.56, spread: -3, tipBendX: -3.5 },
                  middle: { curl: 0.64, spread: 0, tipBendX: 0 },
                  ring: { curl: 0.72, spread: 3, tipBendX: 0 },
                  pinky: { curl: 0.78, spread: 6, tipBendX: 0 },
                  thumb: { angle: -26, curl: 0.42, oppose: 0.52 },
                  backView: 0.72,
                };
                applyToSide(
                  'right',
                  fingers,
                  168 + tug * 3.5,
                  326 + tug * 2.5,
                  -34 + tug * 5,
                  tug * 2.2,
                  1.10
                );
                faceCoopTarget.headYaw = -5.5 * coopEnv;
                faceCoopTarget.headPitch = 3.2 * coopEnv;
                faceCoopTarget.headTilt = -3.2 * coopEnv;
                break;
              }

              case 'female_graceful_present': {
                // Refined feminine open presentation palm with gracefully tapered fingers & gentle outward sweep
                const sway = Math.sin(elapsed * 0.0064);
                const fingers: HandArticulation = {
                  index: { curl: 0.08 + sway * 0.03, spread: -9, tipBendX: 0 },
                  middle: { curl: 0.06 + sway * 0.03, spread: -1, tipBendX: 0 },
                  ring: { curl: 0.14 + sway * 0.04, spread: 7, tipBendX: 0 },
                  pinky: { curl: 0.20 + sway * 0.05, spread: 14, tipBendX: 0 },
                  thumb: { angle: -48, curl: 0.14, oppose: 0.10 },
                  backView: 0,
                };
                applyToSide(
                  s,
                  fingers,
                  isRight ? 236 + sway * 5 : 64 - sway * 5,
                  366 - sway * 4.5,
                  isRight ? -28 + sway * 7 : 28 - sway * 7,
                  sway * 7.5,
                  1.10
                );
                faceCoopTarget.headTilt = (isRight ? 5.2 : -5.2) * coopEnv;
                faceCoopTarget.mouthCornerL = -1.3 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -1.3 * coopEnv * talkMouthAtten;
                faceCoopTarget.eyeSquintBoost = 0.14 * coopEnv;
                break;
              }

              case 'female_ear_tuck': {
                // Delicate feminine gesture tucking a loose hair strand behind the ear with warm head tilt
                const tuck = Math.sin(elapsed * 0.0058);
                const fingers: HandArticulation = {
                  index: { curl: 0.14 + tuck * 0.05, spread: -4, tipBendX: -1.5 },
                  middle: { curl: 0.18 + tuck * 0.05, spread: 2, tipBendX: 0 },
                  ring: { curl: 0.34, spread: 6, tipBendX: 0 },
                  pinky: { curl: 0.42, spread: 11, tipBendX: 0 },
                  thumb: { angle: -38, curl: 0.22, oppose: 0.24 },
                  backView: 0.65,
                };
                applyToSide(
                  'right',
                  fingers,
                  210 + tuck * 4.2,
                  198 + tuck * 5.0,
                  -22 + tuck * 6,
                  tuck * 4.2,
                  1.06
                );
                faceCoopTarget.headTilt = -7.8 * coopEnv;
                faceCoopTarget.headYaw = -4.2 * coopEnv;
                faceCoopTarget.mouthCornerL = -1.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -1.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.eyeSquintBoost = 0.16 * coopEnv;
                break;
              }

              case 'female_collarbone_poise': {
                // Elegant feminine fingertips resting lightly near the upper collarbone / neckline
                const breathe = Math.sin(elapsed * 0.0048);
                const fingers: HandArticulation = {
                  index: { curl: 0.22 + breathe * 0.03, spread: -4, tipBendX: 0 },
                  middle: { curl: 0.18 + breathe * 0.03, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.26 + breathe * 0.04, spread: 6, tipBendX: 0 },
                  pinky: { curl: 0.34 + breathe * 0.04, spread: 12, tipBendX: 0 },
                  thumb: { angle: -42, curl: 0.20, oppose: 0.18 },
                  backView: 0.85,
                };
                applyToSide(
                  'right',
                  fingers,
                  174 + breathe * 2,
                  346 + breathe * 2,
                  -48 + breathe * 3,
                  breathe * 2.5,
                  1.06
                );
                faceCoopTarget.headTilt = 6.2 * coopEnv;
                faceCoopTarget.headPitch = -1.8 * coopEnv;
                faceCoopTarget.mouthCornerL = -1.2 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -1.2 * coopEnv * talkMouthAtten;
                break;
              }

              case 'broadcast_sweep': {
                // Wide charismatic TV presenter double-hand sweep opening outward on vocal peaks
                const sweep = Math.sin(elapsed * 0.0052) * 14 + speechStress * 12;
                const lift = Math.cos(elapsed * 0.0064) * 8 + speechStress * 10;
                const makeSweepHand = (phaseOffset: number): HandArticulation => ({
                  index: { curl: clamp(0.08 + Math.sin(elapsed * 0.008 + phaseOffset) * 0.06, 0.02, 0.35), spread: -9, tipBendX: 0 },
                  middle: { curl: clamp(0.06 + Math.sin(elapsed * 0.008 + phaseOffset - 0.3) * 0.06, 0.02, 0.35), spread: -1, tipBendX: 0 },
                  ring: { curl: clamp(0.11 + Math.sin(elapsed * 0.008 + phaseOffset - 0.6) * 0.07, 0.03, 0.42), spread: 7, tipBendX: 0 },
                  pinky: { curl: clamp(0.16 + Math.sin(elapsed * 0.008 + phaseOffset - 0.9) * 0.08, 0.04, 0.48), spread: 15, tipBendX: 0 },
                  thumb: { angle: -48, curl: 0.12, oppose: 0.10 },
                  backView: 0,
                });
                applyToSide('left', makeSweepHand(0), 50 - sweep * 0.85, 360 - lift * 0.7, 22 - sweep * 0.45, Math.sin(elapsed * 0.0075) * 6.5, 1.14);
                applyToSide('right', makeSweepHand(0.8), 250 + sweep * 0.85, 360 - lift * 0.7, -22 + sweep * 0.45, -Math.sin(elapsed * 0.0075 + 0.5) * 6.5, 1.14);
                faceCoopTarget.headPitch = -2.2 * coopEnv;
                faceCoopTarget.leftBrowY = -2.0 * coopEnv;
                faceCoopTarget.rightBrowY = -2.0 * coopEnv;
                break;
              }

              case 'debate_counter': {
                // Rhythmic alternating double-hand debate counterpoint (left argues, then right counters)
                const alt = Math.sin(elapsed * 0.0088);
                const leftPulse = Math.max(0, alt) * (12 + speechStress * 10);
                const rightPulse = Math.max(0, -alt) * (12 + speechStress * 10);
                const makeCounterHand = (activeBoost: number): HandArticulation => ({
                  index: { curl: clamp(0.14 - activeBoost * 0.005, 0.03, 0.40), spread: -8, tipBendX: 0 },
                  middle: { curl: clamp(0.12 - activeBoost * 0.005, 0.03, 0.40), spread: 0, tipBendX: 0 },
                  ring: { curl: clamp(0.20, 0.06, 0.48), spread: 6, tipBendX: 0 },
                  pinky: { curl: clamp(0.28, 0.10, 0.54), spread: 13, tipBendX: 0 },
                  thumb: { angle: -42, curl: 0.16, oppose: 0.16 },
                  backView: 0,
                });
                applyToSide('left', makeCounterHand(leftPulse), 68 - leftPulse * 0.5, 376 - leftPulse * 1.1, 14 + alt * 10, alt * 7.5, 1.12);
                applyToSide('right', makeCounterHand(rightPulse), 232 + rightPulse * 0.5, 376 - rightPulse * 1.1, -14 + alt * 10, -alt * 7.5, 1.12);
                faceCoopTarget.headTilt = alt * 5.2 * coopEnv;
                faceCoopTarget.headYaw = alt * 3.8 * coopEnv;
                break;
              }

              case 'shrug_playful': {
                // Expressive comedic/ironic palms-up double-hand shrug for punchlines & deboche
                const bob = Math.sin(elapsed * 0.0072) * 5.5;
                const shrugHand: HandArticulation = {
                  index: { curl: 0.10, spread: -10, tipBendX: 0 },
                  middle: { curl: 0.09, spread: -2, tipBendX: 0 },
                  ring: { curl: 0.13, spread: 7, tipBendX: 0 },
                  pinky: { curl: 0.18, spread: 16, tipBendX: 0 },
                  thumb: { angle: -52, curl: 0.12, oppose: 0.08 },
                  backView: 0,
                };
                applyToSide('left', shrugHand, 54, 344 - bob, 32 + bob * 0.8, 6 + bob * 0.6, 1.14);
                applyToSide('right', shrugHand, 246, 344 - bob, -32 - bob * 0.8, -6 - bob * 0.6, 1.14);
                faceCoopTarget.headTilt = 8.4 * coopEnv;
                faceCoopTarget.leftBrowY = -3.4 * coopEnv;
                faceCoopTarget.rightBrowY = -3.4 * coopEnv;
                faceCoopTarget.mouthCornerL = -1.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -1.6 * coopEnv * talkMouthAtten;
                break;
              }

              case 'mic_emphasis': {
                // Energetic broadcast double-hand rhythmic emphasis synced to voice stress
                const beat = Math.sin(elapsed * 0.0115) * (6.5 + speechStress * 9.5);
                const emphHand: HandArticulation = {
                  index: { curl: 0.34, spread: -4, tipBendX: -4 },
                  middle: { curl: 0.42, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.56, spread: 5, tipBendX: 0 },
                  pinky: { curl: 0.66, spread: 9, tipBendX: 0 },
                  thumb: { angle: -24, curl: 0.38, oppose: 0.56 },
                  backView: 0.12,
                };
                applyToSide('left', emphHand, 78, 368 + beat, 12 + beat * 0.6, beat * 0.9, 1.12);
                applyToSide('right', emphHand, 222, 368 + beat, -12 - beat * 0.6, -beat * 0.9, 1.12);
                faceCoopTarget.headPitch = (2.4 + speechStress * 2.6) * coopEnv;
                break;
              }

              case 'point_to_colleague': {
                // Expressive debate gesture extending open/pointing hand across toward the co-host with sharp punctuation
                const jab = Math.sin(elapsed * 0.0125) * (6.5 + speechStress * 7.5);
                const pointTowardRight = (bodyYawOverrideRef.current ?? curBodyCfg.bodyRotation ?? 0) >= 0;
                const activeSide: 'left' | 'right' = pointTowardRight ? 'right' : 'left';
                const offSide: 'left' | 'right' = pointTowardRight ? 'left' : 'right';
                const pointHand: HandArticulation = {
                  index: { curl: 0.04, spread: -5, tipBendX: 0 },
                  middle: { curl: 0.88, spread: 1, tipBendX: 0 },
                  ring: { curl: 0.92, spread: 5, tipBendX: 0 },
                  pinky: { curl: 0.94, spread: 9, tipBendX: 0 },
                  thumb: { angle: -28, curl: 0.40, oppose: 0.78 },
                  backView: 0.14,
                };
                const supportHand: HandArticulation = {
                  index: { curl: 0.14, spread: -8, tipBendX: 0 },
                  middle: { curl: 0.12, spread: 0, tipBendX: 0 },
                  ring: { curl: 0.18, spread: 7, tipBendX: 0 },
                  pinky: { curl: 0.24, spread: 14, tipBendX: 0 },
                  thumb: { angle: -44, curl: 0.16, oppose: 0.14 },
                  backView: 0,
                };
                applyToSide(
                  activeSide,
                  pointHand,
                  pointTowardRight ? 252 + jab * 0.65 : 48 - jab * 0.65,
                  346 - Math.abs(jab) * 0.5,
                  pointTowardRight ? -42 : 42,
                  (pointTowardRight ? -1 : 1) * jab * 0.9,
                  1.15
                );
                applyToSide(
                  offSide,
                  supportHand,
                  pointTowardRight ? 74 : 226,
                  388,
                  pointTowardRight ? 16 : -16,
                  Math.sin(elapsed * 0.007) * 4,
                  1.08
                );
                faceCoopTarget.headTilt = (pointTowardRight ? 4.8 : -4.8) * coopEnv;
                faceCoopTarget.leftBrowY = -3.4 * coopEnv;
                faceCoopTarget.rightBrowY = -2.2 * coopEnv;
                break;
              }

              case 'hands_on_head_shock': {
                // Dramatic disbelief: hand rises near forehead/temple with splayed fingers & shocked brow lift!
                const tremor = Math.sin(elapsed * 0.011) * 3.5;
                const shockHand: HandArticulation = {
                  index: { curl: 0.14, spread: -12, tipBendX: 0 },
                  middle: { curl: 0.12, spread: -2, tipBendX: 0 },
                  ring: { curl: 0.16, spread: 8, tipBendX: 0 },
                  pinky: { curl: 0.20, spread: 17, tipBendX: 0 },
                  thumb: { angle: -54, curl: 0.14, oppose: 0.08 },
                  backView: 0.32,
                };
                applyToSide('right', shockHand, 224 + tremor * 0.6, 198 + Math.abs(tremor) * 0.4, -28 + tremor, tremor * 1.4, 1.16, true);
                applyToSide('left', shockHand, 58, 344 - Math.abs(tremor) * 0.8, 28, -tremor * 1.1, 1.10);
                faceCoopTarget.leftBrowY = -6.8 * coopEnv;
                faceCoopTarget.rightBrowY = -6.8 * coopEnv;
                faceCoopTarget.headPitch = 4.5 * coopEnv;
                faceCoopTarget.headTilt = -6.4 * coopEnv;
                break;
              }

              case 'applause_ironic': {
                // Playful sarcastic double-hand clap in front of chest for debate zingers & ironic praise!
                const clapWave = Math.pow(0.5 + 0.5 * Math.sin(elapsed * 0.016), 2);
                const clapGap = lerp(34, 6, clapWave);
                const clapHand: HandArticulation = {
                  index: { curl: 0.10, spread: -5, tipBendX: 0 },
                  middle: { curl: 0.09, spread: 0, tipBendX: 0 },
                  ring: { curl: 0.12, spread: 4, tipBendX: 0 },
                  pinky: { curl: 0.16, spread: 9, tipBendX: 0 },
                  thumb: { angle: -42, curl: 0.16, oppose: 0.14 },
                  backView: 0.24,
                };
                applyToSide('left', clapHand, 150 - clapGap, 356 - clapWave * 5, 22 - clapWave * 8, clapWave * 8, 1.12);
                applyToSide('right', clapHand, 150 + clapGap, 356 - clapWave * 5, -22 + clapWave * 8, -clapWave * 8, 1.12);
                faceCoopTarget.headTilt = (5.2 + Math.sin(elapsed * 0.008) * 3.0) * coopEnv;
                faceCoopTarget.mouthCornerL = -2.4 * coopEnv * talkMouthAtten;
                faceCoopTarget.mouthCornerR = -4.6 * coopEnv * talkMouthAtten;
                faceCoopTarget.rightBrowY = -4.2 * coopEnv;
                break;
              }

              case 'stop_wait_palm': {
                // Emphatic "calma lá / espera aí!" raised flat open palm forward to interrupt a point
                const pulse = Math.sin(elapsed * 0.010) * 5.2;
                const stopHand: HandArticulation = {
                  index: { curl: 0.04, spread: -9, tipBendX: 0 },
                  middle: { curl: 0.04, spread: -1, tipBendX: 0 },
                  ring: { curl: 0.06, spread: 7, tipBendX: 0 },
                  pinky: { curl: 0.10, spread: 14, tipBendX: 0 },
                  thumb: { angle: -50, curl: 0.10, oppose: 0.06 },
                  backView: 0,
                };
                applyToSide(s, stopHand, isRight ? 236 + pulse * 0.4 : 64 - pulse * 0.4, 332 - Math.abs(pulse) * 0.6, isRight ? -10 : 10, pulse * 1.1, 1.18);
                faceCoopTarget.leftBrowY = -4.2 * coopEnv;
                faceCoopTarget.rightBrowY = -4.2 * coopEnv;
                faceCoopTarget.headPitch = 2.6 * coopEnv;
                faceCoopTarget.headTilt = (isRight ? -4.5 : 4.5) * coopEnv;
                break;
              }
            }
          }
        }
      } else {
        he.activeKind = null;
      }

      // Coordinate lively dance hand choreography & happy head-groove when a mini-dance is active
      if (de.activeKind && danceEnv > 0.02) {
        faceCoopTarget.headTilt += danceHeadTilt;
        faceCoopTarget.headPitch += danceHeadPitch;
        faceCoopTarget.mouthCornerL += 0.28 * danceEnv;
        faceCoopTarget.mouthCornerR += 0.28 * danceEnv;
        faceCoopTarget.eyeSquintBoost += 0.16 * danceEnv;

        if (!he.activeKind && handStrength > 0.05 && de.activeKind !== 'stoic_beat' && de.activeKind !== 'composed_rhythm') {
          const b = danceGrooveBeat;
          const dir = de.phaseDir;
          if (de.activeKind === 'playful_shimmy') {
            // Feminine playful raised wavy rhythmic dance hands
            const femHand = (phase: number): HandArticulation => ({
              index: { curl: 0.12 + 0.08 * Math.sin(phase), spread: -10, tipBendX: 0 },
              middle: { curl: 0.10 + 0.07 * Math.sin(phase - 0.4), spread: -2, tipBendX: 0 },
              ring: { curl: 0.16 + 0.08 * Math.sin(phase - 0.8), spread: 6, tipBendX: 0 },
              pinky: { curl: 0.20 + 0.08 * Math.sin(phase - 1.2), spread: 14, tipBendX: 0 },
              thumb: { angle: -44, curl: 0.14, oppose: 0.12 },
              backView: 0,
            });
            handLeftTarget.fingers = femHand(b * 2);
            handLeftTarget.x = lerp(liveRestL.x, 56 + Math.sin(b) * 14 * dir, danceEnv);
            handLeftTarget.y = lerp(liveRestL.y, 344 - Math.sin(b * 2) * 14, danceEnv);
            handLeftTarget.rotate = lerp(12, 18 + Math.sin(b * 2) * 14, danceEnv);
            handLeftTarget.wristWave = Math.sin(b * 2) * 12 * danceEnv;
            handLeftTarget.scale = 1.12;
            handLeftTarget.opacity = danceEnv > 0.05 ? 1 : 0;

            handRightTarget.fingers = femHand(b * 2 + Math.PI);
            handRightTarget.x = lerp(liveRestR.x, 244 + Math.sin(b) * 14 * dir, danceEnv);
            handRightTarget.y = lerp(liveRestR.y, 344 + Math.sin(b * 2) * 14, danceEnv);
            handRightTarget.rotate = lerp(-12, -18 - Math.sin(b * 2) * 14, danceEnv);
            handRightTarget.wristWave = -Math.sin(b * 2) * 12 * danceEnv;
            handRightTarget.scale = 1.12;
            handRightTarget.opacity = danceEnv > 0.05 ? 1 : 0;
          } else if (de.activeKind === 'playful_bounce') {
            // Energetic double-beat groove hands (masculine fist-pump / open-beat vs feminine bouncy open-palm)
            const grooveHand = (phase: number): HandArticulation =>
              isMaleNow
                ? {
                    index: { curl: 0.68 + 0.12 * Math.sin(phase), spread: -2, tipBendX: 0 },
                    middle: { curl: 0.72 + 0.12 * Math.sin(phase), spread: 0, tipBendX: 0 },
                    ring: { curl: 0.76 + 0.10 * Math.sin(phase), spread: 2, tipBendX: 0 },
                    pinky: { curl: 0.80 + 0.10 * Math.sin(phase), spread: 4, tipBendX: 0 },
                    thumb: { angle: -18, curl: 0.45, oppose: 0.65 },
                    backView: 0,
                  }
                : {
                    index: { curl: 0.16 + 0.10 * Math.sin(phase), spread: -8, tipBendX: 0 },
                    middle: { curl: 0.14 + 0.10 * Math.sin(phase), spread: -1, tipBendX: 0 },
                    ring: { curl: 0.20 + 0.10 * Math.sin(phase), spread: 6, tipBendX: 0 },
                    pinky: { curl: 0.26 + 0.10 * Math.sin(phase), spread: 13, tipBendX: 0 },
                    thumb: { angle: -42, curl: 0.16, oppose: 0.14 },
                    backView: 0,
                  };
            const pump = Math.sin(b * 2);
            handLeftTarget.fingers = grooveHand(b * 2);
            handLeftTarget.x = lerp(liveRestL.x, (isMaleNow ? 48 : 58) + Math.sin(b) * 10 * dir, danceEnv);
            handLeftTarget.y = lerp(liveRestL.y, (isMaleNow ? 368 : 356) - pump * 16, danceEnv);
            handLeftTarget.rotate = lerp(12, (isMaleNow ? 10 : 18) + pump * 8, danceEnv);
            handLeftTarget.wristWave = pump * (isMaleNow ? 5 : 10) * danceEnv;
            handLeftTarget.scale = 1.12;
            handLeftTarget.opacity = danceEnv > 0.05 ? 1 : 0;

            handRightTarget.fingers = grooveHand(b * 2 + 0.5);
            handRightTarget.x = lerp(liveRestR.x, (isMaleNow ? 252 : 242) + Math.sin(b) * 10 * dir, danceEnv);
            handRightTarget.y = lerp(liveRestR.y, (isMaleNow ? 368 : 356) - pump * 16, danceEnv);
            handRightTarget.rotate = lerp(-12, (isMaleNow ? -10 : -18) - pump * 8, danceEnv);
            handRightTarget.wristWave = -pump * (isMaleNow ? 5 : 10) * danceEnv;
            handRightTarget.scale = 1.12;
            handRightTarget.opacity = danceEnv > 0.05 ? 1 : 0;
          } else if (de.activeKind === 'smooth_sway' || de.activeKind === 'cool_groove') {
            // Balanced smooth single-hand rhythmic groove accent (feminine soft wrist arc vs masculine cool beat palm)
            const beatHand: HandArticulation = isMaleNow
              ? {
                  index: { curl: 0.26, spread: -5, tipBendX: 0 },
                  middle: { curl: 0.24, spread: 0, tipBendX: 0 },
                  ring: { curl: 0.30, spread: 4, tipBendX: 0 },
                  pinky: { curl: 0.36, spread: 8, tipBendX: 0 },
                  thumb: { angle: -36, curl: 0.22, oppose: 0.22 },
                  backView: 0,
                }
              : {
                  index: { curl: 0.14, spread: -9, tipBendX: 0 },
                  middle: { curl: 0.12, spread: -2, tipBendX: 0 },
                  ring: { curl: 0.18, spread: 6, tipBendX: 0 },
                  pinky: { curl: 0.24, spread: 13, tipBendX: 0 },
                  thumb: { angle: -44, curl: 0.15, oppose: 0.12 },
                  backView: 0,
                };
            handRightTarget.fingers = beatHand;
            handRightTarget.x = lerp(liveRestR.x, (isMaleNow ? 248 : 238) + Math.sin(b) * 10 * dir, danceEnv);
            handRightTarget.y = lerp(liveRestR.y, (isMaleNow ? 386 : 374) - Math.sin(b * 2) * 10, danceEnv);
            handRightTarget.rotate = lerp(-12, (isMaleNow ? -10 : -18) + Math.sin(b) * 9, danceEnv);
            handRightTarget.wristWave = Math.sin(b * 2) * (isMaleNow ? 4.5 : 9.5) * danceEnv;
            handRightTarget.scale = 1.10;
            handRightTarget.opacity = danceEnv > 0.05 ? 1 : 0;
          }
        }
      }

      // Dedicated anatomical right-arm & wrist choreography when holding food props
      // so the avatar's OWN shoulder -> elbow -> forearm -> wrist -> fingers hold & animate the prop (zero detached hands!)
      const modalityForHand = curBodyCfg.modality;
      const isHoldingFoodProp =
        modalityForHand === 'food-pizza' ||
        modalityForHand === 'food-burger' ||
        modalityForHand === 'food-sweets';

      // Default both hands to standard articulated rendering unless holding a cupped food prop
      handLeftTarget.handMode = 'standard';
      handRightTarget.handMode = 'standard';

      if (isHoldingFoodProp) {
        const talkBoostY = isActivelyTalking ? -(sp.fastEnergy * 3.4 + sp.smoothStress * 2.2) : 0;
        const torsoFollowX = targetShoulderShiftX * 0.58;
        const breathFollowY = breathY * 0.85;

        if (modalityForHand === 'food-pizza') {
          // Pizzaiolo raised index finger actively balancing & twirling the spinning pizza!
          const twirlPhase = time * 0.0056;
          const tossWave = Math.sin(time * 0.0035);
          const tossImpulse = Math.max(0, tossWave) * 5.4;
          const orbitX = Math.cos(twirlPhase) * 2.4;
          const orbitY = Math.sin(twirlPhase) * 1.4;
          handRightTarget.handMode = 'standard';
          handRightTarget.x = (isMaleNow ? 236 : 228) + torsoFollowX + orbitX;
          handRightTarget.y = (isMaleNow ? 416 : 408) + breathFollowY - tossImpulse + orbitY + talkBoostY;
          // Forearm arrives from elbow ~(248,468) at ~-16°, so wrist rotate ~-8° stays ergonomically straight
          handRightTarget.rotate = -9 + Math.sin(twirlPhase) * 3.2;
          handRightTarget.wristWave = Math.cos(twirlPhase) * 4.2 + (isActivelyTalking ? sp.smoothStress * 2.5 : 0);
          handRightTarget.scale = isMaleNow ? 1.06 : 1.12;
          handRightTarget.opacity = 1;
          handRightTarget.fingers = {
            // Index straight upright (baseAngleDeg -6.5 + spread +6.5 = 0°) balancing pizza center
            index: { curl: 0.02, spread: 6.5, tipBendX: 0 },
            middle: { curl: 0.90, spread: 0, tipBendX: 0 },
            ring: { curl: 0.93, spread: 2, tipBendX: 0 },
            pinky: { curl: 0.96, spread: 5, tipBendX: 0 },
            thumb: { angle: -24, curl: 0.44, oppose: 0.56 },
            backView: 0.08,
          };
        } else if (modalityForHand === 'food-burger') {
          // Horizontal forearm-aligned cupped hand ("concha de lado"): forearm enters from right at ~-94°,
          // wrist stays anatomically straight at -90°, 4 fingers curl around the left edge of the bun,
          // and the single front thumb ("dedão") wraps across the front via HandForegroundOverlay.
          const offerWave = 0.5 + 0.5 * Math.sin(time * 0.0017);
          const tiltWave = Math.sin(time * 0.0022);
          handRightTarget.handMode = 'cupped-side';
          handRightTarget.x = (isMaleNow ? 248 : 238) - offerWave * 4.8 + torsoFollowX;
          handRightTarget.y = (isMaleNow ? 414 : 404) - offerWave * 3.8 + breathFollowY + talkBoostY * 0.85;
          handRightTarget.rotate = -90 + tiltWave * 2.6;
          handRightTarget.wristWave = Math.sin(time * 0.0024 + 0.4) * 2.8;
          handRightTarget.scale = (isMaleNow ? 1.14 : 1.22) * (1 + offerWave * 0.055);
          handRightTarget.opacity = 1;
          handRightTarget.fingers = {
            index: { curl: 0.34, spread: -10, tipBendX: 0 },
            middle: { curl: 0.30, spread: -2, tipBendX: 0 },
            ring: { curl: 0.38, spread: 6, tipBendX: 0 },
            pinky: { curl: 0.46, spread: 13, tipBendX: 0 },
            thumb: { angle: -54, curl: 0.28, oppose: 0.18 },
            backView: 0.04,
          };
        } else if (modalityForHand === 'food-sweets') {
          // Horizontal supinated cupped tray hand ("mão em formato de concha"): forearm enters from right,
          // palm cradles directly under the luxury bonbon box, fingertips curl softly around the left bottom
          // corner, and the single front thumb ("dedão") steadies the front burgundy wall.
          const sway = Math.sin(time * 0.0020);
          handRightTarget.handMode = 'cupped-tray';
          handRightTarget.x = (isMaleNow ? 246 : 236) + sway * 2.6 + torsoFollowX;
          handRightTarget.y = (isMaleNow ? 422 : 412) + breathFollowY - Math.abs(sway) * 2.0 + talkBoostY * 0.75;
          handRightTarget.rotate = -92 + sway * 2.2;
          handRightTarget.wristWave = sway * 2.4;
          handRightTarget.scale = isMaleNow ? 1.14 : 1.22;
          handRightTarget.opacity = 1;
          handRightTarget.fingers = {
            index: { curl: 0.16, spread: -9, tipBendX: 0 },
            middle: { curl: 0.13, spread: -1, tipBendX: 0 },
            ring: { curl: 0.19, spread: 6, tipBendX: 0 },
            pinky: { curl: 0.26, spread: 13, tipBendX: 0 },
            thumb: { angle: -48, curl: 0.16, oppose: 0.10 },
            backView: 0.04,
          };
        }
      }

      // Smoothly interpolate face-coordination channels driven by hand gestures (dt-normalized)
      const cLerp = clamp(1 - Math.pow(1 - 0.14, dt), 0.01, 0.94);
      he.faceCoop.headYaw = lerp(he.faceCoop.headYaw, faceCoopTarget.headYaw, cLerp);
      he.faceCoop.headPitch = lerp(he.faceCoop.headPitch, faceCoopTarget.headPitch, cLerp);
      he.faceCoop.headTilt = lerp(he.faceCoop.headTilt, faceCoopTarget.headTilt, cLerp);
      he.faceCoop.gazeX = lerp(he.faceCoop.gazeX, faceCoopTarget.gazeX, cLerp);
      he.faceCoop.gazeY = lerp(he.faceCoop.gazeY, faceCoopTarget.gazeY, cLerp);
      he.faceCoop.leftBrowY = lerp(he.faceCoop.leftBrowY, faceCoopTarget.leftBrowY, cLerp);
      he.faceCoop.rightBrowY = lerp(he.faceCoop.rightBrowY, faceCoopTarget.rightBrowY, cLerp);
      he.faceCoop.leftBrowTilt = lerp(he.faceCoop.leftBrowTilt, faceCoopTarget.leftBrowTilt, cLerp);
      he.faceCoop.rightBrowTilt = lerp(he.faceCoop.rightBrowTilt, faceCoopTarget.rightBrowTilt, cLerp);
      he.faceCoop.mouthQuirkX = lerp(he.faceCoop.mouthQuirkX, faceCoopTarget.mouthQuirkX, cLerp);
      he.faceCoop.mouthQuirkY = lerp(he.faceCoop.mouthQuirkY, faceCoopTarget.mouthQuirkY, cLerp);
      he.faceCoop.mouthCornerL = lerp(he.faceCoop.mouthCornerL, faceCoopTarget.mouthCornerL, cLerp);
      he.faceCoop.mouthCornerR = lerp(he.faceCoop.mouthCornerR, faceCoopTarget.mouthCornerR, cLerp);
      he.faceCoop.lipPress = lerp(he.faceCoop.lipPress, faceCoopTarget.lipPress, cLerp);
      he.faceCoop.poutAmount = lerp(he.faceCoop.poutAmount, faceCoopTarget.poutAmount, cLerp);
      he.faceCoop.leftLowerSquint = lerp(he.faceCoop.leftLowerSquint, faceCoopTarget.leftLowerSquint, cLerp);
      he.faceCoop.rightLowerSquint = lerp(he.faceCoop.rightLowerSquint, faceCoopTarget.rightLowerSquint, cLerp);
      he.faceCoop.eyeSquintBoost = lerp(he.faceCoop.eyeSquintBoost, faceCoopTarget.eyeSquintBoost, cLerp);
      he.faceCoop.hairImpulse = dtLerp(he.faceCoop.hairImpulse, faceCoopTarget.hairImpulse, 0.22);

      // Smoothly interpolate left & right hand transforms with C1-continuous critically damped springs
      // so arms accelerate & decelerate organically with zero sudden direction kinks or rest-handoff snaps.
      const dtSec = clamp((dt * 16.6667) / 1000, 0.001, 0.05);
      const wristOmega = 9.4;
      const stepCriticallyDamped = (
        pos: number,
        vel: number,
        target: number,
        omega: number
      ): [number, number] => {
        const delta = pos - target;
        const temp = (vel + omega * delta) * dtSec;
        const exp = Math.exp(-omega * dtSec);
        return [target + (delta + temp) * exp, (vel - omega * temp) * exp];
      };

      const hk = clamp(1 - Math.pow(1 - 0.135, dt), 0.01, 0.88);
      const hWristK = clamp(1 - Math.pow(1 - 0.17, dt), 0.01, 0.92);
      const fk = clamp(1 - Math.pow(1 - 0.21, dt), 0.01, 0.92);
      const navelWorldY =
        getBodyMetrics(
          bmCfg.gender === 'male',
          bmCfg.bodyType,
          bmCfg.bustSize,
          bmCfg.bustSeparation,
          bmCfg.shoulderWidth,
          bmCfg.armMuscularity,
          bmCfg.trapeziusSize
        ).waistY +
        6 +
        smoothAnimRef.current.shoulderBreathY;
      const lerpAngleDeg = (a: number, b: number, t: number) => {
        let diff = b - a;
        while (diff > 180) diff -= 360;
        while (diff < -180) diff += 360;
        return a + diff * t;
      };
      const blendHand = (
        side: 'left' | 'right',
        cur: SingleHandState,
        tgt: SingleHandState,
        vel: { x: number; y: number },
        restAnchor: { x: number; y: number }
      ) => {
        const isIdleAtRest = cur.opacity <= 0.02 && tgt.opacity <= 0.02;
        const isLoweringToRest = tgt.opacity <= 0.02 && !isIdleAtRest;
        const isStandardMode = (tgt.handMode ?? 'standard') === 'standard';
        // Start rotating into dorsal view ("girar em dorso") right from navel height ("altura do umbigo") BEFORE landing on thigh/rest
        const rawBelowNavel = clamp((cur.y - (navelWorldY - 22)) / 54, 0, 1);
        const belowNavelT = rawBelowNavel * rawBelowNavel * (3 - 2 * rawBelowNavel);
        const enforceDorsalT = isStandardMode
          ? isLoweringToRest
            ? Math.max(belowNavelT, 0.35)
            : belowNavelT
          : 0;
        const naturalDownRot = side === 'left' ? 168 : -168;
        const effTargetRot = isLoweringToRest
          ? lerpAngleDeg(tgt.rotate, naturalDownRot, Math.max(0.55, belowNavelT))
          : tgt.rotate;

        if (isIdleAtRest) {
          // Stay locked to live resting wrist in natural downward dorsal orientation so starting any gesture launches cleanly
          cur.x = restAnchor.x;
          cur.y = restAnchor.y;
          vel.x = 0;
          vel.y = 0;
          cur.opacity = 0;
          cur.rotate = lerpAngleDeg(cur.rotate, naturalDownRot, hk);
          cur.scale = lerp(cur.scale, tgt.scale, hk);
          cur.wristWave = lerp(cur.wristWave, 0, hWristK);
        } else {
          const [nx, nvx] = stepCriticallyDamped(cur.x, vel.x, tgt.x, wristOmega);
          const [ny, nvy] = stepCriticallyDamped(cur.y, vel.y, tgt.y, wristOmega);
          cur.x = nx;
          cur.y = ny;
          vel.x = nvx;
          vel.y = nvy;
          cur.rotate = lerpAngleDeg(cur.rotate, effTargetRot, hk);
          cur.scale = lerp(cur.scale, tgt.scale, hk);
          let nextOpacity = tgt.opacity > 0.02 ? 1 : cur.opacity;
          // Keep active hand 100% solid while traveling back to restAnchor (waist/hip/thigh/relaxed), then hand off cleanly with ZERO ghost frame!
          if (tgt.opacity <= 0.02) {
            const distToRest = Math.hypot(cur.x - restAnchor.x, cur.y - restAnchor.y);
            if (distToRest >= 4.2) {
              nextOpacity = 1;
            } else {
              nextOpacity = 0;
              cur.x = restAnchor.x;
              cur.y = restAnchor.y;
              vel.x = 0;
              vel.y = 0;
            }
          }
          cur.opacity = nextOpacity;
          cur.wristWave = lerp(cur.wristWave, isLoweringToRest ? 0 : tgt.wristWave, hWristK);
        }
        // Softly curl lowered fingers into natural physiological flexion (never a flat open palm when hand is lowered)
        const minCurlBoost = enforceDorsalT * 0.24;
        cur.fingers.index.curl = lerp(cur.fingers.index.curl, Math.max(tgt.fingers.index.curl, minCurlBoost), fk);
        cur.fingers.index.spread = lerp(cur.fingers.index.spread, lerp(tgt.fingers.index.spread, -3, enforceDorsalT), fk);
        cur.fingers.index.tipBendX = lerp(cur.fingers.index.tipBendX, tgt.fingers.index.tipBendX, fk);
        cur.fingers.middle.curl = lerp(cur.fingers.middle.curl, Math.max(tgt.fingers.middle.curl, minCurlBoost + 0.04 * enforceDorsalT), fk);
        cur.fingers.middle.spread = lerp(cur.fingers.middle.spread, lerp(tgt.fingers.middle.spread, 0, enforceDorsalT), fk);
        cur.fingers.middle.tipBendX = lerp(cur.fingers.middle.tipBendX, tgt.fingers.middle.tipBendX, fk);
        cur.fingers.ring.curl = lerp(cur.fingers.ring.curl, Math.max(tgt.fingers.ring.curl, minCurlBoost + 0.09 * enforceDorsalT), fk);
        cur.fingers.ring.spread = lerp(cur.fingers.ring.spread, lerp(tgt.fingers.ring.spread, 3, enforceDorsalT), fk);
        cur.fingers.ring.tipBendX = lerp(cur.fingers.ring.tipBendX, tgt.fingers.ring.tipBendX, fk);
        cur.fingers.pinky.curl = lerp(cur.fingers.pinky.curl, Math.max(tgt.fingers.pinky.curl, minCurlBoost + 0.14 * enforceDorsalT), fk);
        cur.fingers.pinky.spread = lerp(cur.fingers.pinky.spread, lerp(tgt.fingers.pinky.spread, 6, enforceDorsalT), fk);
        cur.fingers.pinky.tipBendX = lerp(cur.fingers.pinky.tipBendX, tgt.fingers.pinky.tipBendX, fk);
        cur.fingers.thumb.angle = lerp(cur.fingers.thumb.angle, lerp(tgt.fingers.thumb.angle, -22, enforceDorsalT), fk);
        cur.fingers.thumb.curl = lerp(cur.fingers.thumb.curl, Math.max(tgt.fingers.thumb.curl, 0.26 * enforceDorsalT), fk);
        cur.fingers.thumb.oppose = lerp(cur.fingers.thumb.oppose, lerp(tgt.fingers.thumb.oppose, 0.20, enforceDorsalT), fk);
        const effBackViewTarget = isIdleAtRest ? 0.96 : Math.max(tgt.fingers.backView, enforceDorsalT);
        cur.fingers.backView = lerp(cur.fingers.backView, effBackViewTarget, hWristK);
        cur.handMode = tgt.handMode ?? 'standard';
      };
      blendHand('left', he.current.left, handLeftTarget, he.vel.left, liveRestL);
      blendHand('right', he.current.right, handRightTarget, he.vel.right, liveRestR);

      // Update smoothed scalar channels in-place with dt normalization
      const sa = smoothAnimRef.current;
      sa.eyebrowVPos = dtLerp(sa.eyebrowVPos, finalEyebrowVPosTarget, LERP_FACTOR);
      sa.eyebrowTilt = dtLerp(sa.eyebrowTilt, finalEyebrowTiltTarget, LERP_FACTOR);
      sa.eyeTilt = dtLerp(sa.eyeTilt, targetsRef.current.eyeTilt, LERP_FACTOR);
      sa.headNodY = dtLerp(sa.headNodY, speechHeadNodY, 0.16);
      sa.shoulderBreathY = dtLerp(sa.shoulderBreathY, finalTargetShoulderY, 0.12);
      sa.shoulderBreathScale = dtLerp(sa.shoulderBreathScale, targetBreathScale, 0.12);
      sa.shoulderShiftX = dtLerp(sa.shoulderShiftX, targetShoulderShiftX, 0.08);
      sa.shoulderTilt = dtLerp(sa.shoulderTilt, targetShoulderTilt, 0.11);
      sa.torsoYaw = dtLerp(
        sa.torsoYaw,
        targetTorsoYaw,
        hasBodyYawOverride ? (isSeatedNow ? 0.085 : 0.18) : isSeatedNow ? 0.065 : 0.045
      );
      sa.pupilX = dtLerp(sa.pupilX, targetsRef.current.pupilX, PUPIL_LERP_FACTOR);
      sa.pupilY = dtLerp(sa.pupilY, targetsRef.current.pupilY, PUPIL_LERP_FACTOR);

      // Prioritize true 60fps mouth/face commits (15ms) for the speaking reporter while pacing heavy body/chair/hands updates (~10fps),
      // and pacing the listening reporter to ~6.5fps so dual-reporter debates run completely stutter-free!
      const isLiveSpeechCommit =
        isActivelyTalking || useSyncedTimeline || curStatus === AgentStatus.SPEAKING;
      const minCommitMs = isLiveSpeechCommit
        ? 15
        : he.activeKind !== null || isHoldingFoodProp
          ? 110
          : 155;
      if (time - lastCommitTime >= minCommitMs) {
        lastCommitTime = time;

        const shouldCommitBody = time - lastBodyCommitTime >= (isLiveSpeechCommit ? 95 : 135) || bodyCommitSeq === 0;
        if (shouldCommitBody) {
          lastBodyCommitTime = time;
          bodyCommitSeq += 1;

          const qBreathLung = Math.round(be.lung * 200) / 200;
          const qBreathBust = Math.round(be.bust * 200) / 200;
          const qBreathBelly = Math.round(be.belly * 200) / 200;
          if (
            qBreathLung !== lastBreathRef.lung ||
            qBreathBust !== lastBreathRef.bust ||
            qBreathBelly !== lastBreathRef.belly
          ) {
            lastBreathRef = { lung: qBreathLung, bust: qBreathBust, belly: qBreathBelly };
          }

          const rb = rpe.blend;
          if (
            Math.abs(rb.leftHip - lastRestPoseRef.leftHip) > 0.004 ||
            Math.abs(rb.rightHip - lastRestPoseRef.rightHip) > 0.004 ||
            Math.abs(rb.leftThigh - lastRestPoseRef.leftThigh) > 0.004 ||
            Math.abs(rb.rightThigh - lastRestPoseRef.rightThigh) > 0.004 ||
            Math.abs(rb.leftPocket - lastRestPoseRef.leftPocket) > 0.004 ||
            Math.abs(rb.rightPocket - lastRestPoseRef.rightPocket) > 0.004 ||
            Math.abs(rb.clasped - lastRestPoseRef.clasped) > 0.004 ||
            Math.abs(rb.crossed - lastRestPoseRef.crossed) > 0.004 ||
            Math.abs(rb.hipShift - lastRestPoseRef.hipShift) > 0.004 ||
            Math.abs(rb.shPoseDyL - lastRestPoseRef.shPoseDyL) > 0.02 ||
            Math.abs(rb.shPoseDyR - lastRestPoseRef.shPoseDyR) > 0.02
          ) {
            lastRestPoseRef = { ...rb };
          }

          const lp = legPoseStateRef.current;
          if (
            Math.abs(lp.pelvisShiftX - lastLegPoseRef.pelvisShiftX) > 0.03 ||
            Math.abs(lp.pelvisTilt - lastLegPoseRef.pelvisTilt) > 0.01 ||
            Math.abs(lp.hipYawDeg - lastLegPoseRef.hipYawDeg) > 0.05 ||
            Math.abs(lp.leftHipOffsetY - lastLegPoseRef.leftHipOffsetY) > 0.03 ||
            Math.abs(lp.rightHipOffsetY - lastLegPoseRef.rightHipOffsetY) > 0.03 ||
            Math.abs(lp.leftKneeX - lastLegPoseRef.leftKneeX) > 0.05 ||
            Math.abs(lp.leftKneeY - lastLegPoseRef.leftKneeY) > 0.05 ||
            Math.abs(lp.rightKneeX - lastLegPoseRef.rightKneeX) > 0.05 ||
            Math.abs(lp.rightKneeY - lastLegPoseRef.rightKneeY) > 0.05 ||
            Math.abs(lp.leftKneeBend - lastLegPoseRef.leftKneeBend) > 0.005 ||
            Math.abs(lp.rightKneeBend - lastLegPoseRef.rightKneeBend) > 0.005 ||
            Math.abs(lp.leftAnkleX - lastLegPoseRef.leftAnkleX) > 0.05 ||
            Math.abs(lp.leftAnkleY - lastLegPoseRef.leftAnkleY) > 0.05 ||
            Math.abs(lp.rightAnkleX - lastLegPoseRef.rightAnkleX) > 0.05 ||
            Math.abs(lp.rightAnkleY - lastLegPoseRef.rightAnkleY) > 0.05 ||
            Math.abs(lp.leftFootTurn - lastLegPoseRef.leftFootTurn) > 0.005 ||
            Math.abs(lp.rightFootTurn - lastLegPoseRef.rightFootTurn) > 0.005 ||
            Math.abs(lp.leftHeelLift - lastLegPoseRef.leftHeelLift) > 0.005 ||
            Math.abs(lp.rightHeelLift - lastLegPoseRef.rightHeelLift) > 0.005 ||
            Math.abs(lp.leftToeLift - lastLegPoseRef.leftToeLift) > 0.005 ||
            Math.abs(lp.rightToeLift - lastLegPoseRef.rightToeLift) > 0.005 ||
            Math.abs(lp.leftFootScaleY - lastLegPoseRef.leftFootScaleY) > 0.005 ||
            Math.abs(lp.rightFootScaleY - lastLegPoseRef.rightFootScaleY) > 0.005 ||
            Math.abs(lp.crossFrontLeg - lastLegPoseRef.crossFrontLeg) > 0.005
          ) {
            lastLegPoseRef = { ...lp };
          }

          const handsAreIdle = he.current.left.opacity <= 0.01 && he.current.right.opacity <= 0.01;
          lastHandsRef = handsAreIdle
            ? REST_HANDS_STATE
            : {
                left: { ...he.current.left, fingers: cloneArticulation(he.current.left.fingers) },
                right: { ...he.current.right, fingers: cloneArticulation(he.current.right.fingers) },
              };

          lastBodyScalars = {
            shoulderBreathY: sa.shoulderBreathY,
            shoulderBreathScale: sa.shoulderBreathScale,
            shoulderShiftX: sa.shoulderShiftX,
            shoulderTilt: sa.shoulderTilt,
            torsoYaw: sa.torsoYaw,
          };
        }

        if (
          Math.abs(sp.expr.happy - lastExprWeights.happy) > 0.005 ||
          Math.abs(sp.expr.angry - lastExprWeights.angry) > 0.005 ||
          Math.abs(sp.expr.sad - lastExprWeights.sad) > 0.005 ||
          Math.abs(sp.expr.surprised - lastExprWeights.surprised) > 0.005 ||
          Math.abs(sp.expr.doubtful - lastExprWeights.doubtful) > 0.005
        ) {
          lastExprWeights = { ...sp.expr };
        }

        setAnimFrame({
          bodySeq: bodyCommitSeq,
          headTilt: sp.headTiltCurrent,
          headYaw: sp.headYawCurrent,
          headPitch: sp.headPitchCurrent,
          headNodY: sa.headNodY,
          hairSway: sp.hairSwayPos,
          wispSway: sp.wispSwayPos,
          shoulderBreathY: lastBodyScalars.shoulderBreathY,
          shoulderBreathScale: lastBodyScalars.shoulderBreathScale,
          shoulderShiftX: lastBodyScalars.shoulderShiftX,
          shoulderTilt: lastBodyScalars.shoulderTilt,
          torsoYaw: lastBodyScalars.torsoYaw,
          breathState: lastBreathRef,
          restPoseBlend: lastRestPoseRef,
          legPoseState: lastLegPoseRef,
          eyeLidPos: currentEyeLidPos,
          pupilPos: { x: sa.pupilX, y: sa.pupilY },
          eyeTilt: sa.eyeTilt,
          eyebrowVPos: sa.eyebrowVPos,
          eyebrowTilt: sa.eyebrowTilt,
          mouthState: { ...sp.mouth },
          mouthQuirk: {
            x: mcCur.mouthQuirkX + he.faceCoop.mouthQuirkX,
            y: mcCur.mouthQuirkY + he.faceCoop.mouthQuirkY,
          },
          noseTwitch: mcCur.noseTwitch,
          microExpr: {
            ...mcCur,
            mouthQuirkX: mcCur.mouthQuirkX + he.faceCoop.mouthQuirkX,
            mouthQuirkY: mcCur.mouthQuirkY + he.faceCoop.mouthQuirkY,
            mouthCornerL: mcCur.mouthCornerL + he.faceCoop.mouthCornerL,
            mouthCornerR: mcCur.mouthCornerR + he.faceCoop.mouthCornerR,
            lipPress: clamp(mcCur.lipPress + he.faceCoop.lipPress, 0, 1),
            poutAmount: clamp(mcCur.poutAmount + he.faceCoop.poutAmount, 0, 1.15),
            leftBrowY: mcCur.leftBrowY + he.faceCoop.leftBrowY,
            rightBrowY: mcCur.rightBrowY + he.faceCoop.rightBrowY,
            leftBrowTilt: mcCur.leftBrowTilt + he.faceCoop.leftBrowTilt,
            rightBrowTilt: mcCur.rightBrowTilt + he.faceCoop.rightBrowTilt,
            leftLowerSquint: clamp(mcCur.leftLowerSquint + he.faceCoop.leftLowerSquint, 0, 1),
            rightLowerSquint: clamp(mcCur.rightLowerSquint + he.faceCoop.rightLowerSquint, 0, 1),
            eyeSquintBoost: clamp(mcCur.eyeSquintBoost + he.faceCoop.eyeSquintBoost, 0, 1),
          },
          handsState: lastHandsRef,
          exprWeights: lastExprWeights,
          speechDynamics: {
            energy: sp.fastEnergy,
            stress: sp.smoothStress,
            brightness: sp.smoothBrightness,
          },
        });
      }
      } finally {
        if (!cancelled) {
          animationFrameId = requestAnimationFrame(animate);
        }
      }
    };

    animationFrameId = requestAnimationFrame(animate);
    return () => {
      cancelled = true;
      cancelAnimationFrame(animationFrameId);
    };
  }, [analyserRef, outputAudioContextRef, mouseTargetRef]);

  const hairStyle = (isMale && config.hairStyle === 'default')
    ? maleDefaultHair
    : hairStyles[config.hairStyle] || hairStyles['side-part'];

  // 2.5D cylindrical/ellipsoidal head yaw & vertical pitch projection (up to ±45 degrees each)
  const clampedYaw = clamp(headYaw, -MAX_HEAD_YAW, MAX_HEAD_YAW);
  const yawRad = (clampedYaw * Math.PI) / 180;
  const sinY = Math.sin(yawRad);
  const cosY = Math.cos(yawRad);
  const absSinY = Math.abs(sinY);
  const yawTurnT = clamp(absSinY / 0.7071, 0, 1);
  const yawDir = sinY >= 0 ? 1 : -1;

  const clampedPitch = clamp(headPitch, -MAX_HEAD_PITCH, MAX_HEAD_PITCH);
  const pitchRad = (clampedPitch * Math.PI) / 180;
  const sinP = Math.sin(pitchRad); // > 0 looking UP, < 0 looking DOWN
  const cosP = Math.cos(pitchRad);
  const absSinP = Math.abs(sinP);
  const pitchUpT = clamp(sinP / 0.7071, 0, 1);
  const pitchDownT = clamp(-sinP / 0.7071, 0, 1);

  // User-customizable cheekbone/cheek fullness (-1..1), chin size (-1..1) and jawline definition (0..1.4 male / 0..1 female)
  const cheekAdj = clamp(config.cheekboneFullness ?? 0, -1, 1);
  const chinAdj = clamp(config.chinSize ?? 0, -1, 1);
  const jawDefRaw = clamp(config.jawDefinition ?? (isMale ? 0.65 : 0.22), 0, isMale ? 1.4 : 1.0);
  const jawAdj = isMale ? (jawDefRaw - 0.12) * 1.32 : (jawDefRaw - 0.25) * 0.62;
  const chinDeltaY = chinAdj * 9.5;

  let rawFacePath: string;
  if (isMale) {
    if (config.faceShape === 'square') {
      rawFacePath = maleSquareFacePath;
    } else if (config.faceShape === 'oval') {
      rawFacePath = maleOvalFacePath;
    } else {
      rawFacePath = facePaths[config.faceShape] || facePaths.oval;
    }
  } else {
    rawFacePath = facePaths[config.faceShape] || facePaths['delicate-oval'];
  }

  // Dynamically sculpted 3D volumetric face silhouette (cheekbones, chin, jaw definition, ±45° yaw & ±45° pitch)
  const facePath = deformFacePath(rawFacePath, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);
  const deformedMaleJawline = deformFacePath(maleJawlinePath, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);

  const earAnchor = faceEarAnchors[config.faceShape] || faceEarAnchors.pear;
  const deformedLeftCheekLine = deformFacePath(earAnchor.leftLine, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);
  const deformedRightCheekLine = deformFacePath(earAnchor.rightLine, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);
  const leftEarX = isMale && config.faceShape === 'square' ? 92 : earAnchor.earX;
  const rightEarX = 300 - leftEarX;

  const eyebrowPath = isMale
    ? (maleEyebrowPaths[config.eyebrowShape] || maleEyebrowPaths.thick)
    : (eyebrowPaths[config.eyebrowShape] || eyebrowPaths.arched);

  // Build exact sclera clip path for the selected eye model (upper/lower lids computed per-eye in renderEye)
  const { p0, p3, up1, up2, lo1, lo2 } = activeEye;
  const scleraPath = `M${p0[0]},${p0[1]} C${up1[0]},${up1[1]} ${up2[0]},${up2[1]} ${p3[0]},${p3[1]} C${lo2[0]},${lo2[1]} ${lo1[0]},${lo1[1]} ${p0[0]},${p0[1]} Z`;

  // Anatomical lip & jaw geometry with true 3D cylindrical wrap around the dental arch (near half full, far half foreshortened)
  const mouthSizeAdj = clamp(config.mouthSize ?? 0, -1, 1);
  const lipFullnessAdj = clamp(config.lipFullness ?? 0, -1, 1);
  const mouthWidthScale = 1 + mouthSizeAdj * 0.28;
  const mouthLipProportion = 1 + mouthSizeAdj * 0.10;
  const upperFullnessScale = 1 + lipFullnessAdj * 0.48;
  const lowerFullnessScale = 1 + lipFullnessAdj * 0.56;

  const w = mouthState.width * mouthWidthScale;
  const hw = w / 2;
  const mouthArcRad = (30 * Math.PI) / 180;
  const sinMouthArc = Math.sin(mouthArcRad);
  const leftCornerProj = (Math.sin(yawRad - mouthArcRad) - sinY) / -sinMouthArc;
  const rightCornerProj = (Math.sin(yawRad + mouthArcRad) - sinY) / sinMouthArc;
  const hwL = hw * leftCornerProj;
  const hwR = hw * rightCornerProj;
  const mouthProjectedW = hwL + hwR;

  const o = mouthState.open > 1.2 ? mouthState.open * (1 + mouthSizeAdj * 0.14) : mouthState.open;
  const vib = mouthState.vibration * smoothstep(1.4, 5.5, o);
  const lipContact = clamp(mouthState.lipContact ?? 0, 0, 1);
  const pitchMouthArch = sinP * 3.6; // Spherical mouth arch wrap on pitch (upward look curves corners gently down relative to center)
  const cornerY = mouthState.cornerCurve + o * 0.08 + pitchMouthArch;
  const leftCornerY = cornerY - (sinY < 0 ? absSinY * 0.75 : 0) + microExpr.mouthCornerL;
  const rightCornerY = cornerY - (sinY > 0 ? absSinY * 0.75 : 0) + microExpr.mouthCornerR;
  const ult = mouthState.upperLipThickness * (isMale ? 0.72 : 1.0) * mouthLipProportion * upperFullnessScale;
  const llt = mouthState.lowerLipThickness * (isMale ? 0.78 : 1.0) * mouthLipProportion * lowerFullnessScale;
  const cupidBoost = restLipBase.cupidBoost * (1 + lipFullnessAdj * 0.08);

  const noseTwitchOffset = noseTwitch;
  const sealOverlap = clamp((1.5 - o) * 0.48 + lipContact * 0.35, 0, 0.95);

  const upperInnerCtrlY = -o * 0.26 - vib * 0.32 - noseTwitchOffset * 0.16 + sealOverlap;
  const lowerInnerCtrlY = o * 0.74 + vib * 0.68 - sealOverlap;
  const innerCtrlXL = hwL * 0.64;
  const innerCtrlXR = hwR * 0.64;

  const avgCornerY = (leftCornerY + rightCornerY) / 2;
  const upperInnerMidY = 0.25 * avgCornerY + 0.75 * upperInnerCtrlY;
  const lowerInnerMidY = 0.25 * avgCornerY + 0.75 * lowerInnerCtrlY;

  // Forward 3D muzzle bulge: central lips & Cupid's bow project outward ahead of mouth corners on head turns (fuller lips project even more naturally)
  const lipCenterBulge = sinY * (2.5 + Math.max(0, lipFullnessAdj) * 1.15);
  const cupidPeakXL = hwL * 0.33;
  const cupidPeakXR = hwR * 0.33;
  const cupidDipY = upperInnerMidY - ult * (isMale ? 0.72 : 0.82) - noseTwitchOffset * 0.22;
  const cupidPeakY = upperInnerMidY - ult * (isMale ? 0.92 : 1.24 * cupidBoost) - noseTwitchOffset * 0.26;
  const upperSlopeCtrlXL = hwL * 0.72;
  const upperSlopeCtrlXR = hwR * 0.72;
  const upperSlopeCtrlYL = lerp(leftCornerY, cupidPeakY, 0.52);
  const upperSlopeCtrlYR = lerp(rightCornerY, cupidPeakY, 0.52);

  const upperLipPath = `
    M ${-hwL.toFixed(2)}, ${leftCornerY.toFixed(2)}
    C ${(-upperSlopeCtrlXL + lipCenterBulge * 0.45).toFixed(2)}, ${upperSlopeCtrlYL.toFixed(2)}, ${(-cupidPeakXL + lipCenterBulge).toFixed(2)}, ${cupidPeakY.toFixed(2)}, ${lipCenterBulge.toFixed(2)}, ${cupidDipY.toFixed(2)}
    C ${(cupidPeakXR + lipCenterBulge * 0.85).toFixed(2)}, ${cupidPeakY.toFixed(2)}, ${(upperSlopeCtrlXR + lipCenterBulge * 0.35).toFixed(2)}, ${upperSlopeCtrlYR.toFixed(2)}, ${hwR.toFixed(2)}, ${rightCornerY.toFixed(2)}
    C ${(innerCtrlXR + lipCenterBulge * 0.55).toFixed(2)}, ${upperInnerCtrlY.toFixed(2)}, ${(-innerCtrlXL + lipCenterBulge * 0.55).toFixed(2)}, ${upperInnerCtrlY.toFixed(2)}, ${-hwL.toFixed(2)}, ${leftCornerY.toFixed(2)}
    Z`;

  const lowerOuterCtrlXL = hwL * 0.62;
  const lowerOuterCtrlXR = hwR * 0.62;
  const lowerOuterCtrlY = lowerInnerMidY + llt * 1.38;

  const lowerLipPath = `
    M ${-hwL.toFixed(2)}, ${leftCornerY.toFixed(2)}
    C ${(-lowerOuterCtrlXL + lipCenterBulge * 0.95).toFixed(2)}, ${lowerOuterCtrlY.toFixed(2)}, ${(lowerOuterCtrlXR + lipCenterBulge * 0.85).toFixed(2)}, ${lowerOuterCtrlY.toFixed(2)}, ${hwR.toFixed(2)}, ${rightCornerY.toFixed(2)}
    C ${(innerCtrlXR + lipCenterBulge * 0.55).toFixed(2)}, ${lowerInnerCtrlY.toFixed(2)}, ${(-innerCtrlXL + lipCenterBulge * 0.55).toFixed(2)}, ${lowerInnerCtrlY.toFixed(2)}, ${-hwL.toFixed(2)}, ${leftCornerY.toFixed(2)}
    Z`;

  const mouthCavityOpacity = smoothstep(0.55, 2.5, o);
  const closedLipSeamOpacity = smoothstep(2.2, 0.35, o) * (0.36 + lipContact * 0.16);
  const mouthGapePath = mouthCavityOpacity > 0.01 ? `
    M ${(-hwL + 0.55).toFixed(2)}, ${leftCornerY.toFixed(2)}
    C ${(-innerCtrlXL + lipCenterBulge * 0.55).toFixed(2)}, ${(upperInnerCtrlY - 1.6).toFixed(2)}, ${(innerCtrlXR + lipCenterBulge * 0.55).toFixed(2)}, ${(upperInnerCtrlY - 1.6).toFixed(2)}, ${(hwR - 0.55).toFixed(2)}, ${rightCornerY.toFixed(2)}
    C ${(innerCtrlXR + lipCenterBulge * 0.55).toFixed(2)}, ${(lowerInnerCtrlY + 1.6).toFixed(2)}, ${(-innerCtrlXL + lipCenterBulge * 0.55).toFixed(2)}, ${(lowerInnerCtrlY + 1.6).toFixed(2)}, ${(-hwL + 0.55).toFixed(2)}, ${leftCornerY.toFixed(2)}
    Z` : '';

  const showUpperTeethThreshold = 1.9;
  const showLowerTeethThreshold = 7.4;
  const upperTeethOpacity = smoothstep(1.9, 4.9, o);
  const lowerTeethOpacity = smoothstep(7.4, 11.6, o) * 0.84;
  const tongueBoost = clamp(microExpr.tongueOut ?? 0, 0, 1.2);
  const lipBiteAmount = clamp(microExpr.lipBite ?? 0, 0, 1.15);
  const cheekPuffAmount = clamp(microExpr.cheekPuff ?? 0, 0, 1.15);
  const toothGapAmount = clamp(config.toothGap ?? 0, 0, 1);
  const activeBeautyMarks: BeautyMarkStyle = config.beautyMarks ?? 'none';
  const beautyMarkColor = '#2C1710';
  const beautyMarkHalo = '#4C2A1E';
  const tongueOpacity = clamp(Math.max(smoothstep(7.2, 12.2, o) * 0.90, smoothstep(0.08, 0.45, tongueBoost) * 0.96), 0, 0.96);
  const playfulTonguePeek = clamp((tongueBoost - 0.68) / 0.32, 0, 1);

  // Delicate, anatomically scaled dental arch tucked naturally inside the buccal corridors
  const teethLeft = hwL * 0.78;
  const teethRight = hwR * 0.78;
  const smileArchLift = clamp(-cornerY * 0.24, -0.6, 2.4);
  const upperTeethHeight = Math.max(0, Math.min(o * 0.44, (o - showUpperTeethThreshold) * 0.84, 6.9));
  const lowerTeethHeight = Math.max(0, Math.min(o * 0.26, (o - showLowerTeethThreshold) * 0.66, 4.5));
  const upperTeethTopY = upperInnerMidY - 1.9;
  const lowerTeethBottomY = lowerInnerMidY + 1.8;

  // Helper rendering delicate, anatomically fitted upper dental arch (8 sculpted teeth following the curved maxillary smile arc)
  const renderSculptedUpperTeeth = (
    topY: number,
    toothH: number,
    rowOpacity: number,
    isBiteMode = false
  ) => {
    if (toothH <= 0.35 || rowOpacity <= 0.01) return null;
    const centerX = lipCenterBulge * 0.68;
    const leftSpan = Math.max(4.5, teethLeft + centerX);
    const rightSpan = Math.max(4.5, teethRight - centerX);
    const avgSpan = (leftSpan + rightSpan) * 0.5;
    // Refined central diastema gap (0 = snugly touching with delicate embrasure, 1 = natural expressive gap)
    const halfGap = toothGapAmount * clamp(avgSpan * 0.095, 1.15, 1.85);
    const tightSeam = 0.08;

    // 4 anatomically proportioned teeth per side wrapping in 3D perspective:
    // Central incisor -> narrower/shorter Lateral incisor -> gently rounded Canine -> receding 1st Premolar
    const sideSpecs = [
      { wFrac: 0.295, hMult: 1.0, edgeCurve: 0.36, neckTaper: 0.10, shade: 0.0 },
      { wFrac: 0.235, hMult: 0.88, edgeCurve: 0.26, neckTaper: 0.11, shade: 0.05 },
      { wFrac: 0.220, hMult: 0.93, edgeCurve: 0.42, neckTaper: 0.13, shade: 0.14 },
      { wFrac: 0.195, hMult: 0.80, edgeCurve: 0.16, neckTaper: 0.14, shade: 0.30 },
    ];

    const teethNodes: React.ReactNode[] = [];
    const gumArchLeftX = centerX - leftSpan * 0.96;
    const gumArchRightX = centerX + rightSpan * 0.96;
    const gumCornerY = topY + 0.6 - smileArchLift * 0.45;
    const gumMidY = topY + 1.65;

    ([-1, 1] as const).forEach((dir) => {
      const span = dir < 0 ? leftSpan : rightSpan;
      const usableSpan = Math.max(3.5, span - halfGap);
      let cursor = centerX + dir * (halfGap + (toothGapAmount <= 0.01 ? 0.04 : 0));

      sideSpecs.forEach((spec, idx) => {
        if (isBiteMode && idx >= 2) return; // Lip-bite subtly nestles only the 4 delicate front incisors on the lower lip
        const toothW = Math.max(1.35, usableSpan * spec.wFrac - tightSeam);
        const x0 = cursor;
        const x1 = cursor + dir * toothW;
        const xLeft = Math.min(x0, x1);
        const xRight = Math.max(x0, x1);
        const midX = (xLeft + xRight) * 0.5;

        // Cylindrical smile-arc curve: outer teeth rise gently following the natural lip curvature
        const normPos = clamp(Math.abs(midX - centerX) / Math.max(4, span), 0, 1);
        const archLiftY = normPos * normPos * (1.85 + smileArchLift * 0.85);
        // Inner edge follows slightly lower than outer edge so adjacent teeth lock seamlessly along the curved arch
        const toothTopY = topY - archLiftY * 0.55;
        const h = toothH * spec.hMult;
        const botY = toothTopY + h - archLiftY * 0.45;

        // Delicate cervical taper at the gumline + softly rounded incisal corners (creates realistic tiny V-embrasures!)
        const neckInset = toothW * spec.neckTaper;
        const rInner = Math.min(toothW * 0.28, h * 0.34, 1.15);
        const rOuter = Math.min(toothW * 0.36, h * 0.40, 1.38);
        const rLeft = dir < 0 ? rOuter : rInner;
        const rRight = dir < 0 ? rInner : rOuter;
        const isCanine = idx === 2;

        const d = isCanine
          ? `M ${(xLeft + neckInset).toFixed(2)},${toothTopY.toFixed(2)}
             L ${(xRight - neckInset).toFixed(2)},${toothTopY.toFixed(2)}
             Q ${(xRight + 0.08).toFixed(2)},${(toothTopY + h * 0.48).toFixed(2)} ${(xRight - rRight * 0.35).toFixed(2)},${(botY - rRight * 0.88).toFixed(2)}
             Q ${midX.toFixed(2)},${(botY + spec.edgeCurve).toFixed(2)} ${(xLeft + rLeft * 0.35).toFixed(2)},${(botY - rLeft * 0.88).toFixed(2)}
             Q ${(xLeft - 0.08).toFixed(2)},${(toothTopY + h * 0.48).toFixed(2)} ${(xLeft + neckInset).toFixed(2)},${toothTopY.toFixed(2)} Z`
          : `M ${(xLeft + neckInset).toFixed(2)},${toothTopY.toFixed(2)}
             L ${(xRight - neckInset).toFixed(2)},${toothTopY.toFixed(2)}
             Q ${(xRight + 0.06).toFixed(2)},${(toothTopY + h * 0.52).toFixed(2)} ${xRight.toFixed(2)},${(botY - rRight).toFixed(2)}
             Q ${xRight.toFixed(2)},${botY.toFixed(2)} ${(xRight - rRight).toFixed(2)},${(botY + spec.edgeCurve * 0.35).toFixed(2)}
             Q ${midX.toFixed(2)},${(botY + spec.edgeCurve).toFixed(2)} ${(xLeft + rLeft).toFixed(2)},${(botY + spec.edgeCurve * 0.35).toFixed(2)}
             Q ${xLeft.toFixed(2)},${botY.toFixed(2)} ${xLeft.toFixed(2)},${(botY - rLeft).toFixed(2)}
             Q ${(xLeft - 0.06).toFixed(2)},${(toothTopY + h * 0.52).toFixed(2)} ${(xLeft + neckInset).toFixed(2)},${toothTopY.toFixed(2)} Z`;

        teethNodes.push(
          <g key={`ut-${dir}-${idx}`}>
            <path
              d={d}
              fill={`url(#${uid}-teethGrad)`}
              stroke="rgba(162, 144, 134, 0.24)"
              strokeWidth="0.30"
              strokeLinejoin="round"
            />
            {spec.shade > 0 && (
              <path
                d={d}
                fill={`rgba(78, 52, 44, ${spec.shade.toFixed(2)})`}
              />
            )}
            {/* Subtle vertical enamel luster on front incisors */}
            {idx <= 1 && (
              <ellipse
                cx={(midX - dir * toothW * 0.12).toFixed(2)}
                cy={(toothTopY + h * 0.56).toFixed(2)}
                rx={(toothW * 0.18).toFixed(2)}
                ry={(h * 0.20).toFixed(2)}
                fill="#FFFFFF"
                opacity={idx === 0 ? '0.50' : '0.32'}
              />
            )}
          </g>
        );
        cursor = x1 + dir * tightSeam;
      });
    });

    return (
      <g opacity={rowOpacity.toFixed(3)}>
        {/* Soft natural gumline tucked high beneath the upper lip (visible only on wide smiles/laughs so teeth feel rooted) */}
        {!isBiteMode && (
          <path
            d={`M ${gumArchLeftX.toFixed(2)},${(topY - 2.2).toFixed(2)} L ${gumArchRightX.toFixed(2)},${(topY - 2.2).toFixed(2)} L ${gumArchRightX.toFixed(2)},${gumCornerY.toFixed(2)} Q ${centerX.toFixed(2)},${gumMidY.toFixed(2)} ${gumArchLeftX.toFixed(2)},${gumCornerY.toFixed(2)} Z`}
            fill="#C97C7A"
            opacity="0.52"
          />
        )}
        {teethNodes}
        {/* Curved anatomical upper-lip cast shadow hugging the top of the dental arch so teeth sit nestled behind the lip */}
        <path
          d={`M ${gumArchLeftX.toFixed(2)},${(topY - 1.5).toFixed(2)} L ${gumArchRightX.toFixed(2)},${(topY - 1.5).toFixed(2)} L ${gumArchRightX.toFixed(2)},${(topY + Math.min(2.1, toothH * 0.36) - smileArchLift * 0.35).toFixed(2)} Q ${centerX.toFixed(2)},${(topY + Math.min(2.7, toothH * 0.44)).toFixed(2)} ${gumArchLeftX.toFixed(2)},${(topY + Math.min(2.1, toothH * 0.36) - smileArchLift * 0.35).toFixed(2)} Z`}
          fill={isBiteMode ? 'rgba(68, 26, 24, 0.22)' : 'rgba(66, 26, 22, 0.28)'}
        />
      </g>
    );
  };

  // Helper rendering delicate, narrower lower teeth row recessed naturally behind the upper arch
  const renderSculptedLowerTeeth = (bottomY: number, toothH: number, rowOpacity: number) => {
    if (toothH <= 0.35 || rowOpacity <= 0.01) return null;
    const centerX = lipCenterBulge * 0.62;
    const leftSpan = Math.max(3.8, teethLeft * 0.84 + centerX);
    const rightSpan = Math.max(3.8, teethRight * 0.84 - centerX);
    const tightSeam = 0.08;
    // Lower incisors are naturally slimmer, uniform, and softly shaded in the lower oral cavity
    const sideSpecs = [
      { wFrac: 0.23, hMult: 0.94, shade: 0.16 },
      { wFrac: 0.24, hMult: 0.96, shade: 0.20 },
      { wFrac: 0.24, hMult: 0.92, shade: 0.28 },
      { wFrac: 0.22, hMult: 0.82, shade: 0.40 },
    ];

    const nodes: React.ReactNode[] = [];
    ([-1, 1] as const).forEach((dir) => {
      const span = dir < 0 ? leftSpan : rightSpan;
      let cursor = centerX + dir * 0.05;
      sideSpecs.forEach((spec, idx) => {
        const toothW = Math.max(1.2, span * spec.wFrac - tightSeam);
        const x0 = cursor;
        const x1 = cursor + dir * toothW;
        const xLeft = Math.min(x0, x1);
        const xRight = Math.max(x0, x1);
        const midX = (xLeft + xRight) * 0.5;
        const normPos = clamp(Math.abs(midX - centerX) / Math.max(3.5, span), 0, 1);
        const archLiftY = normPos * normPos * (1.25 + smileArchLift * 0.45);
        const h = toothH * spec.hMult;
        const topEdgeY = bottomY - h - archLiftY * 0.45;
        const r = Math.min(toothW * 0.30, h * 0.32, 0.95);

        const d = `M ${xLeft.toFixed(2)},${(bottomY + 0.6).toFixed(2)} L ${xRight.toFixed(2)},${(bottomY + 0.6).toFixed(2)} L ${xRight.toFixed(2)},${(topEdgeY + r).toFixed(2)} Q ${xRight.toFixed(2)},${topEdgeY.toFixed(2)} ${(xRight - r).toFixed(2)},${topEdgeY.toFixed(2)} L ${(xLeft + r).toFixed(2)},${topEdgeY.toFixed(2)} Q ${xLeft.toFixed(2)},${topEdgeY.toFixed(2)} ${xLeft.toFixed(2)},${(topEdgeY + r).toFixed(2)} Z`;

        nodes.push(
          <g key={`lt-${dir}-${idx}`}>
            <path
              d={d}
              fill={`url(#${uid}-teethGrad)`}
              stroke="rgba(140, 118, 108, 0.22)"
              strokeWidth="0.26"
            />
            <path d={d} fill={`rgba(76, 48, 40, ${spec.shade.toFixed(2)})`} />
          </g>
        );
        cursor = x1 + dir * tightSeam;
      });
    });

    return <g opacity={rowOpacity.toFixed(3)}>{nodes}</g>;
  };

  const tongueLeft = hwL * (0.60 + tongueBoost * 0.08);
  const tongueRight = hwR * (0.60 + tongueBoost * 0.08);
  const tongueHeight = Math.min(14.5, o * 0.48 + tongueBoost * 4.2);
  const tongueY = lowerInnerMidY + 1.2;
  const tonguePath = `
    M ${-tongueLeft.toFixed(2)}, ${tongueY.toFixed(2)}
    C ${(-tongueLeft * 0.72).toFixed(2)}, ${(tongueY - tongueHeight * 1.12).toFixed(2)}, ${(tongueRight * 0.72).toFixed(2)}, ${(tongueY - tongueHeight * 1.12).toFixed(2)}, ${tongueRight.toFixed(2)}, ${tongueY.toFixed(2)}
    Q 0, ${(tongueY + tongueHeight * 0.48).toFixed(2)}, ${-tongueLeft.toFixed(2)}, ${tongueY.toFixed(2)}
    Z`;
  const tongueCreasePath = `
    M ${lipCenterBulge.toFixed(2)}, ${(tongueY - tongueHeight * 0.80).toFixed(2)}
    Q ${(lipCenterBulge * 0.8).toFixed(2)}, ${(tongueY - tongueHeight * 0.36).toFixed(2)}, ${lipCenterBulge.toFixed(2)}, ${(tongueY - 0.5).toFixed(2)}`;

  // Playful peeking tongue tip extending cheekily over the lower lip during 'playful_tongue'
  const peekShiftX = lipCenterBulge + clamp(mouthQuirk.x * 0.75, -5.5, 5.5);
  const peekBaseY = lowerInnerMidY - 2.4;
  const peekDrop = 5.5 + playfulTonguePeek * 7.8;
  const peekHalfW = 7.4 + playfulTonguePeek * 2.2;
  const playfulTonguePath = playfulTonguePeek > 0.02 ? `
    M ${(peekShiftX - peekHalfW).toFixed(2)}, ${peekBaseY.toFixed(2)}
    C ${(peekShiftX - peekHalfW * 0.92).toFixed(2)}, ${(peekBaseY + peekDrop * 0.92).toFixed(2)}, ${(peekShiftX - peekHalfW * 0.45).toFixed(2)}, ${(peekBaseY + peekDrop * 1.22).toFixed(2)}, ${peekShiftX.toFixed(2)}, ${(peekBaseY + peekDrop * 1.20).toFixed(2)}
    C ${(peekShiftX + peekHalfW * 0.45).toFixed(2)}, ${(peekBaseY + peekDrop * 1.22).toFixed(2)}, ${(peekShiftX + peekHalfW * 0.92).toFixed(2)}, ${(peekBaseY + peekDrop * 0.92).toFixed(2)}, ${(peekShiftX + peekHalfW).toFixed(2)}, ${peekBaseY.toFixed(2)}
    Q ${peekShiftX.toFixed(2)}, ${(peekBaseY - 2.6).toFixed(2)}, ${(peekShiftX - peekHalfW).toFixed(2)}, ${peekBaseY.toFixed(2)}
    Z` : '';

  const lipHighlightY = lowerInnerMidY + llt * 0.48;
  const lipHighlightOpacity = Math.max(0.18, 1 - o / 26);
  const underLipShadowY = lowerInnerMidY + llt * 1.28;

  const effectiveLashStyle: EyelashStyle = config.eyelashStyle ?? (config.hasEyelashes ? 'natural' : 'none');

  const renderLashes = (
    currentLidPos: number,
    c1x: number,
    c1y: number,
    c2x: number,
    c2y: number
  ) => {
    if (effectiveLashStyle === 'none') return null;

    const pt0 = { x: p0[0], y: p0[1] };
    const pt1 = { x: c1x, y: c1y };
    const pt2 = { x: c2x, y: c2y };
    const pt3 = { x: p3[0], y: p3[1] };

    const getPointOnCubicBezier = (t: number) => {
      const u = 1 - t;
      const tt = t * t;
      const uu = u * u;
      const uuu = uu * u;
      const ttt = tt * t;
      return {
        x: uuu * pt0.x + 3 * uu * t * pt1.x + 3 * u * tt * pt2.x + ttt * pt3.x,
        y: uuu * pt0.y + 3 * uu * t * pt1.y + 3 * u * tt * pt2.y + ttt * pt3.y,
      };
    };

    const lashSpec = {
      natural: { count: 10, minLen: isMale ? 1.0 : 2.0, maxLen: isMale ? 3.5 : 8.2, stroke: 1.2 },
      long: { count: 13, minLen: isMale ? 1.5 : 2.8, maxLen: isMale ? 5.0 : 12.8, stroke: 1.4 },
      voluminous: { count: 17, minLen: isMale ? 2.0 : 3.4, maxLen: isMale ? 6.2 : 14.8, stroke: 1.68 },
    }[effectiveLashStyle];

    const lashes = [];
    for (let i = 0; i < lashSpec.count; i++) {
      const tForDrawing = (i / (lashSpec.count - 1)) * 0.9 + 0.05;
      const tInnerToOuter = 1 - tForDrawing;
      const startPoint = getPointOnCubicBezier(tForDrawing);
      const blinkLashForeshorten = lerp(0.84, 1.0, clamp(Math.abs(currentLidPos - 0.32) / 0.68, 0, 1));
      const lashLength = lerp(lashSpec.minLen, lashSpec.maxLen, Math.pow(tInnerToOuter, 0.85)) * blinkLashForeshorten;

      // In local eye space p0 is the outer corner (-x) and p3 is the inner corner (+x);
      // renderEye already mirrors the avatar's left eye via scale(-rightEyeScaleX, 1),
      // so both eyes share the exact same outward-sweeping local angle.
      const finalAngle = lerp(128, 242, currentLidPos);

      const angleRad = finalAngle * (Math.PI / 180);
      const endPoint = {
        x: startPoint.x + lashLength * Math.cos(angleRad),
        y: startPoint.y + lashLength * Math.sin(angleRad),
      };
      const controlPoint = {
        x: (startPoint.x + endPoint.x) / 2 + Math.sin(angleRad) * lashLength * 0.45,
        y: (startPoint.y + endPoint.y) / 2 - Math.cos(angleRad) * lashLength * 0.45,
      };

      const d = `M ${startPoint.x.toFixed(2)} ${startPoint.y.toFixed(2)} Q ${controlPoint.x.toFixed(2)} ${controlPoint.y.toFixed(2)} ${endPoint.x.toFixed(2)} ${endPoint.y.toFixed(2)}`;
      lashes.push(
        <path
          key={i}
          d={d}
          stroke="#15100E"
          strokeWidth={lashSpec.stroke}
          fill="none"
          strokeLinecap="round"
        />
      );
    }
    return <g>{lashes}</g>;
  };

  const renderLowerLashes = (
    currentLidPos: number,
    low1x: number,
    low1y: number,
    low2x: number,
    low2y: number
  ) => {
    if (effectiveLashStyle === 'none') return null;

    const pt0 = { x: p0[0], y: p0[1] };
    const pt1 = { x: low1x, y: low1y };
    const pt2 = { x: low2x, y: low2y };
    const pt3 = { x: p3[0], y: p3[1] };

    const getLowerPoint = (t: number) => {
      const u = 1 - t;
      const tt = t * t;
      const uu = u * u;
      const uuu = uu * u;
      const ttt = tt * t;
      return {
        x: uuu * pt0.x + 3 * uu * t * pt1.x + 3 * u * tt * pt2.x + ttt * pt3.x,
        y: uuu * pt0.y + 3 * uu * t * pt1.y + 3 * u * tt * pt2.y + ttt * pt3.y,
      };
    };

    const lowerSpec = {
      natural: { count: 8, minLen: isMale ? 0.7 : 1.1, maxLen: isMale ? 1.6 : 2.8, stroke: 0.62, opacity: isMale ? 0.3 : 0.42 },
      long: { count: 10, minLen: isMale ? 0.9 : 1.4, maxLen: isMale ? 2.0 : 3.6, stroke: 0.7, opacity: isMale ? 0.34 : 0.48 },
      voluminous: { count: 12, minLen: isMale ? 1.0 : 1.6, maxLen: isMale ? 2.3 : 4.2, stroke: 0.78, opacity: isMale ? 0.38 : 0.54 },
    }[effectiveLashStyle];

    const blinkSoften = lerp(0.55, 1, currentLidPos);
    const lashes = [];

    for (let i = 0; i < lowerSpec.count; i++) {
      const frac = i / (lowerSpec.count - 1); // 0 = outer corner, 1 = inner third
      const t = lerp(0.08, 0.78, frac);
      const start = getLowerPoint(t);

      // Longest around outer-middle, delicately tapering near inner tear duct
      const outerWeight = Math.sin(clamp(1 - frac * 0.85, 0, 1) * Math.PI * 0.65);
      const organicJitter = 1 + Math.sin(i * 2.4) * 0.12;
      const len = lerp(lowerSpec.minLen, lowerSpec.maxLen, outerWeight) * organicJitter;

      // Local coordinates are mirrored for the right eye via scale(-1, 1), so 114deg -> 74deg fans naturally on BOTH eyes
      const angleDeg = lerp(114, 74, frac);
      const angleRad = angleDeg * (Math.PI / 180);

      const end = {
        x: start.x + len * Math.cos(angleRad),
        y: start.y + len * Math.sin(angleRad),
      };
      const ctrl = {
        x: (start.x + end.x) / 2 - len * 0.14 * (1 - frac),
        y: (start.y + end.y) / 2 + len * 0.12,
      };

      const lashOpacity = lowerSpec.opacity * lerp(1, 0.55, frac) * blinkSoften;
      const d = `M ${start.x.toFixed(2)} ${(start.y + 0.35).toFixed(2)} Q ${ctrl.x.toFixed(2)} ${ctrl.y.toFixed(2)} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
      lashes.push(
        <path
          key={i}
          d={d}
          stroke="#231714"
          strokeWidth={lowerSpec.stroke}
          strokeOpacity={lashOpacity.toFixed(3)}
          fill="none"
          strokeLinecap="round"
        />
      );
    }

    return <g>{lashes}</g>;
  };

  // Layer-by-layer 3D depth parallax offsets tuned to the sculpted ±45° yaw & ±45° pitch head sphere
  const headTurnShiftX = sinY * 3.8;
  const headTurnDropY = absSinY * 1.2 - sinP * 5.5;

  const backHairYawShiftX = -sinY * 15;
  const backHairYawScaleX = 1 - (1 - cosY) * 0.1;
  const backHairPitchShiftY = sinP * 18.0;
  const backHairPitchScaleY = 1 + sinP * 0.08;

  const frontHairYawShiftX = sinY * 4.4;
  const frontHairYawScaleX = 1 - (1 - cosY) * 0.14;
  const frontHairPitchShiftY = -sinP * 20.0;
  const frontHairPitchScaleY = 1 - sinP * 0.16;

  const wispYawShiftX = sinY * 10.5;
  const wispYawScaleX = 1 - absSinY * 0.13;
  const wispPitchShiftY = -sinP * 22.0;

  const eyePlaneShiftX = sinY * 16.5;
  const eyePitchShiftY = -sinP * 26.0;
  const eyePitchScaleY = 1 - (1 - cosP) * 0.24;
  const browPitchShiftY = -sinP * 25.0;
  const earPitchShiftY = sinP * 25.0; // Opposite vertical sphere parallax: ears drop when looking UP, rise when looking DOWN

  const eyeSpacingAdj = clamp(config.eyeSpacing ?? 0, -1, 1);
  const eyeBagsSetting = clamp(config.eyeBagsIntensity ?? 0, 0, 1);
  const darkCirclesSetting = clamp(config.darkCirclesIntensity ?? 0, 0, 1);
  const deepSetEyesSetting = clamp(config.deepSetEyesIntensity ?? 0, 0, 1);

  const baseEyeHalfW = (eyeSize.w * 0.9) / 2;
  const baseEyeCenterOffset = 55 - baseEyeHalfW + eyeSpacingAdj * 7.5;

  const leftEyeIsFar = sinY < 0;
  const leftEyeScaleX = leftEyeIsFar ? 1 - absSinY * 0.31 : 1 - absSinY * 0.04;
  const leftEyeSpacing = baseEyeCenterOffset * (leftEyeIsFar ? 1 - absSinY * 0.25 : 1 - absSinY * 0.08);
  const leftEyeCenterX = eyePlaneShiftX - leftEyeSpacing;

  const rightEyeIsFar = sinY > 0;
  const rightEyeScaleX = rightEyeIsFar ? 1 - absSinY * 0.31 : 1 - absSinY * 0.04;
  const rightEyeSpacing = baseEyeCenterOffset * (rightEyeIsFar ? 1 - absSinY * 0.25 : 1 - absSinY * 0.08);
  const rightEyeCenterX = eyePlaneShiftX + rightEyeSpacing;

  const leftBrowCenterX = 150 + leftEyeCenterX - 8.2 * leftEyeScaleX;
  const rightBrowCenterX = 150 + rightEyeCenterX + 8.2 * rightEyeScaleX;

  const noseYawShiftX = sinY * 25.5;
  const nosePitchShiftY = -sinP * 30.0;
  const nosePitchScaleY = 1 - sinP * 0.22 + pitchDownT * 0.09;

  const mouthYawShiftX = sinY * 25.0;
  const mouthPitchShiftY = -sinP * 25.0;
  const mouthPitchScaleY = 1 - (1 - cosP) * 0.20;

  const chinApexX = 150 + sinY * (24.6 + chinAdj * 5.2);
  const chinPitchY = -sinP * 20.5 + chinDeltaY;

  const faceSurfaceShiftX = sinY * 15.2;
  const faceSurfaceShiftY = -sinP * 23.0;
  const faceSurfaceScaleX = 1 - absSinY * 0.13;
  const faceSurfaceScaleY = 1 - (1 - cosP) * 0.18;
  const jawSurfaceShiftX = sinY * 22.0;
  const jawSurfaceShiftY = -sinP * 23.0 + chinDeltaY * 0.35;

  const canDragHead = headYawOverride === null || headPitchOverride === null;

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const yawLocked = headYawOverrideRef.current !== null && headYawOverrideRef.current !== undefined;
    const pitchLocked = headPitchOverrideRef.current !== null && headPitchOverrideRef.current !== undefined;
    if (yawLocked && pitchLocked) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startYaw: speechStateRef.current.headYawCurrent,
      startPitch: speechStateRef.current.headPitchCurrent,
      targetYaw: speechStateRef.current.headYawCurrent,
      targetPitch: speechStateRef.current.headPitchCurrent,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    dragStateRef.current.targetYaw = clamp(
      dragStateRef.current.startYaw + dx * 0.42,
      -MAX_HEAD_YAW,
      MAX_HEAD_YAW
    );
    dragStateRef.current.targetPitch = clamp(
      dragStateRef.current.startPitch - dy * 0.42,
      -MAX_HEAD_PITCH,
      MAX_HEAD_PITCH
    );
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
  };

  // Render one complete anatomically clipped eye (supports independent asymmetric lid squint, soft winks & Duchenne lower-lid lift)
  const renderEye = (isRightEye: boolean) => {
    const gazeX = isRightEye ? eyeSize.w / 2 - pupilPos.x : eyeSize.w / 2 + pupilPos.x;
    const gazeY = pupilPos.y;
    const eyeCenterX = (p0[0] + p3[0]) / 2;
    const eyePosX = isRightEye ? rightEyeCenterX : leftEyeCenterX;
    const eyeSX = isRightEye ? -rightEyeScaleX : leftEyeScaleX;

    // Independent per-eye eyelid & lower-lid orbicularis squint driven by micro-expressions
    const lidDelta = isRightEye ? microExpr.rightLidDelta : microExpr.leftLidDelta;
    const lowerSquintRaw = clamp((isRightEye ? microExpr.rightLowerSquint : microExpr.leftLowerSquint) + exprWeights.happy * 0.16, 0, 0.52);
    const localEyeLidPos = clamp(eyeLidPos + lidDelta * (0.28 + eyeLidPos * 0.72), 0, 1);
    const localCloseT = clamp(1 - localEyeLidPos, 0, 1);

    // Lower lid rises gently toward eye midline during warm smiles or attentive squints
    const lowerLiftT = lowerSquintRaw * 0.34;
    const localLo1x = lo1[0];
    const localLo1y = lerp(lo1[1], p0[1] + 0.6, lowerLiftT);
    const localLo2x = lo2[0];
    const localLo2y = lerp(lo2[1], p3[1] + 0.6, lowerLiftT);
    const localLowerLidPath = `M${p0[0]},${p0[1]} C${localLo1x.toFixed(2)},${localLo1y.toFixed(2)} ${localLo2x.toFixed(2)},${localLo2y.toFixed(2)} ${p3[0]},${p3[1]}`;
    const lowerLidCoverPath = lowerLiftT > 0.01
      ? `M${p0[0] - 4},34 L${p3[0] + 4},34 L${p3[0] + 4},${p3[1] - 1} L${p3[0]},${p3[1]} C${localLo2x.toFixed(2)},${localLo2y.toFixed(2)} ${localLo1x.toFixed(2)},${localLo1y.toFixed(2)} ${p0[0]},${p0[1]} L${p0[0] - 4},${p0[1] - 1} Z`
      : '';

    const localLidC1x = lerp(up1[0], localLo1x, localCloseT);
    const localLidC1y = lerp(up1[1], localLo1y, localCloseT);
    const localLidC2x = lerp(up2[0], localLo2x, localCloseT);
    const localLidC2y = lerp(up2[1], localLo2y, localCloseT);
    const localSealPad = localCloseT > 0.9 ? (localCloseT - 0.9) * 20 : 0;

    const localUpperLidMarginPath = `M${p0[0]},${p0[1]} C${localLidC1x.toFixed(2)},${localLidC1y.toFixed(2)} ${localLidC2x.toFixed(2)},${localLidC2y.toFixed(2)} ${p3[0]},${p3[1]}`;
    const localEyelidFillPath = `M${p0[0] - 4},-34 L${p3[0] + 4},-34 L${p3[0] + 4},${p3[1] + 2} L${p3[0]},${p3[1]} C${localLidC2x.toFixed(2)},${(localLidC2y + localSealPad).toFixed(2)} ${localLidC1x.toFixed(2)},${(localLidC1y + localSealPad).toFixed(2)} ${p0[0]},${p0[1]} L${p0[0] - 4},${p0[1] + 2} Z`;
    const localBrowV = eyebrowVPos + (isRightEye ? microExpr.rightBrowY : microExpr.leftBrowY);
    const localCreaseLift = localCloseT * 2.5 - localBrowV * 0.1;
    const localUpperCreasePath = `M${p0[0] + 3},${(p0[1] - 4.2 + localCreaseLift).toFixed(2)} C${up1[0]},${(up1[1] - 5.2 + localCreaseLift).toFixed(2)} ${up2[0]},${(up2[1] - 5.2 + localCreaseLift).toFixed(2)} ${p3[0] - 3},${(p3[1] - 3.8 + localCreaseLift).toFixed(2)}`;

    return (
      <g
        transform={`translate(${eyePosX.toFixed(2)}, 0) scale(${eyeSX.toFixed(4)}, 1) rotate(${eyeTilt.toFixed(2)}) scale(0.9) translate(${(-eyeSize.w / 2).toFixed(2)}, 0)`}
      >
        {/* Delicate upper orbital eyeshadow + Deep-set orbital hollow ("olhos fundos") */}
        <ellipse
          cx={eyeCenterX}
          cy={-11 + localCloseT * 1.5}
          rx={eyeSize.w * (0.56 + deepSetEyesSetting * 0.12)}
          ry={8.5 + deepSetEyesSetting * 3.6}
          fill={`url(#${uid}-eyeSocketShadow)`}
        />
        {deepSetEyesSetting > 0.02 && (
          <>
            {/* Recessed supraorbital hollow beneath the brow ridge for deep-set eyes */}
            <path
              d={`M${p0[0] - 2},${p0[1] - 3.5} C${up1[0] - 2},${(up1[1] - 11.5 - deepSetEyesSetting * 2.5).toFixed(2)} ${up2[0] + 2},${(up2[1] - 10.5 - deepSetEyesSetting * 2.2).toFixed(2)} ${p3[0] + 2},${p3[1] - 2.5} C${up2[0]},${(up2[1] - 2.5).toFixed(2)} ${up1[0]},${(up1[1] - 2.5).toFixed(2)} ${p0[0] - 2},${p0[1] - 3.5} Z`}
              fill={`rgba(42, 18, 12, ${(deepSetEyesSetting * 0.30).toFixed(3)})`}
            />
            {/* Inner orbital recess shadow next to nasal bridge */}
            <ellipse
              cx={p3[0] - 3}
              cy={-2.2}
              rx={7.2}
              ry={7.6}
              fill={`rgba(48, 22, 16, ${(deepSetEyesSetting * 0.22).toFixed(3)})`}
            />
          </>
        )}

        {/* Under-eye dark circles ("olheiras"): natural tear-trough cool vascular crescent */}
        {darkCirclesSetting > 0.02 && (
          <>
            <path
              d={`M${p0[0] + 2},${p0[1] + 2.5} C${localLo1x},${(localLo1y + 11.5 + darkCirclesSetting * 3.2 - smileCheekLift * 0.5).toFixed(2)} ${localLo2x},${(localLo2y + 12.2 + darkCirclesSetting * 3.5 - smileCheekLift * 0.5).toFixed(2)} ${p3[0] + 1.5},${p3[1] + 2.5} C${localLo2x},${(localLo2y + 2.0).toFixed(2)} ${localLo1x},${(localLo1y + 2.0).toFixed(2)} ${p0[0] + 2},${p0[1] + 2.5} Z`}
              fill={`rgba(56, 32, 46, ${(darkCirclesSetting * 0.28).toFixed(3)})`}
            />
            <path
              d={`M${p0[0] + 5},${p0[1] + 4.8} Q${eyeCenterX + 2},${(localLo1y + 10.2 + darkCirclesSetting * 2.2 - smileCheekLift * 0.4).toFixed(2)} ${p3[0] - 1.5},${p3[1] + 3.8}`}
              stroke={`rgba(44, 24, 38, ${(darkCirclesSetting * 0.22).toFixed(3)})`}
              strokeWidth={(3.2 + darkCirclesSetting * 2.2).toFixed(2)}
              strokeLinecap="round"
              fill="none"
            />
          </>
        )}

        {/* Sculpted lower-eyelid eye bags ("bolsas nos olhos"): subtle puffiness cushion + palpebromalar crease */}
        {eyeBagsSetting > 0.02 && (
          <>
            {/* Soft puffed lower-lid cushion highlight */}
            <path
              d={`M${p0[0] + 4.5},${p0[1] + 3.6} Q${eyeCenterX},${(localLo1y + 6.4 + eyeBagsSetting * 1.6 - smileCheekLift * 0.45 - lowerSquintRaw * 1.8).toFixed(2)} ${p3[0] - 3.5},${p3[1] + 3.2}`}
              stroke={`rgba(255, 246, 236, ${(eyeBagsSetting * 0.24).toFixed(3)})`}
              strokeWidth={(2.4 + eyeBagsSetting * 1.6).toFixed(2)}
              strokeLinecap="round"
              fill="none"
            />
            {/* Distinct lower eye-bag shadow groove */}
            <path
              d={`M${p0[0] + 3.5},${p0[1] + 5.6} C${localLo1x},${(localLo1y + 9.8 + eyeBagsSetting * 3.0 - smileCheekLift * 0.5 - lowerSquintRaw * 2.1).toFixed(2)} ${localLo2x},${(localLo2y + 10.2 + eyeBagsSetting * 3.2 - smileCheekLift * 0.5 - lowerSquintRaw * 2.1).toFixed(2)} ${p3[0] - 2.5},${p3[1] + 4.8}`}
              stroke={`rgba(64, 30, 22, ${(0.12 + eyeBagsSetting * 0.34).toFixed(3)})`}
              strokeWidth={(1.5 + eyeBagsSetting * 1.45).toFixed(2)}
              strokeLinecap="round"
              fill="none"
            />
            {/* Soft under-bag penumbra */}
            <path
              d={`M${p0[0] + 6},${p0[1] + 7.2} Q${eyeCenterX},${(localLo1y + 11.4 + eyeBagsSetting * 3.2 - smileCheekLift * 0.5).toFixed(2)} ${p3[0] - 5},${p3[1] + 6.2}`}
              stroke={`rgba(72, 34, 24, ${(eyeBagsSetting * 0.16).toFixed(3)})`}
              strokeWidth="3.0"
              strokeLinecap="round"
              fill="none"
            />
          </>
        )}

        <path
          d={`M${p0[0] + 4},${p0[1] + 5.5} Q${eyeCenterX},${(localLo1y + 6.5 - smileCheekLift * 0.5 - lowerSquintRaw * 2.4).toFixed(2)} ${p3[0] - 4},${p3[1] + 4.5}`}
          stroke="rgba(85, 45, 32, 0.1)"
          strokeWidth="3.2"
          strokeLinecap="round"
          fill="none"
        />

        {/* Sclera base */}
        <path d={scleraPath} fill="#FAF9F6" />

        {/* Everything inside the eye aperture is STRICTLY clipped to the sclera shape */}
        <g clipPath={`url(#${uid}-eyeClip)`}>
          {/* Subtle sclera ambient tint at corners for 3D spherical eyeball look */}
          <path d={scleraPath} fill={`url(#${uid}-scleraSphere)`} />

          {/* Iris */}
          <circle
            cx={gazeX}
            cy={gazeY}
            r={irisRadius}
            fill={config.irisColor}
            stroke="rgba(0,0,0,0.34)"
            strokeWidth="1.15"
          />
          {/* Iris lower crescent sheen */}
          <circle
            cx={gazeX}
            cy={gazeY + irisRadius * 0.16}
            r={irisRadius * 0.68}
            fill="white"
            fillOpacity="0.14"
          />
          {/* Pupil */}
          <circle cx={gazeX} cy={gazeY} r={pupilRadius} fill="#0F0E0E" />
          {/* Primary & secondary catchlights */}
          <circle cx={gazeX + irisRadius * 0.24} cy={gazeY - irisRadius * 0.24} r={Math.max(1.2, irisRadius * 0.17)} fill="white" fillOpacity="0.86" />
          <circle cx={gazeX - irisRadius * 0.18} cy={gazeY + irisRadius * 0.18} r={Math.max(0.6, irisRadius * 0.08)} fill="white" fillOpacity="0.48" />

          {/* Subtle Duchenne lower-eyelid cheek cushion rising naturally on smiles & attentive squints */}
          {lowerLidCoverPath && (
            <>
              <path d={lowerLidCoverPath} fill={config.skinColor} />
              <path d={lowerLidCoverPath} fill="rgba(95, 50, 36, 0.05)" />
            </>
          )}

          {/* Soft shadow cast by upper eyelid onto sclera & upper iris */}
          <path
            d={`M${p0[0]},${p0[1] + 1.4} C${localLidC1x.toFixed(2)},${(localLidC1y + 2.4).toFixed(2)} ${localLidC2x.toFixed(2)},${(localLidC2y + 2.4).toFixed(2)} ${p3[0]},${p3[1] + 1.4}`}
            stroke="rgba(30, 16, 12, 0.22)"
            strokeWidth="3.4"
            fill="none"
          />

          {/* Moving upper eyelid skin fill (clipped cleanly inside sclera aperture) */}
          <path d={localEyelidFillPath} fill={config.skinColor} />
          {/* Gentle warmth gradient on upper eyelid skin */}
          <path d={localEyelidFillPath} fill="rgba(95, 50, 36, 0.06)" />
          {/* Soft spherical skin sheen across the closed eyelid dome during blinks */}
          {localCloseT > 0.2 && (
            <ellipse
              cx={eyeCenterX}
              cy={lerp(-5, 0.5, localCloseT)}
              rx={eyeSize.w * 0.34}
              ry={4.2}
              fill="rgba(255, 250, 244, 0.16)"
              opacity={((localCloseT - 0.2) / 0.8).toFixed(3)}
            />
          )}
        </g>

        {/* Subtle lower lash-line rim shadow */}
        <path
          d={localLowerLidPath}
          stroke="rgba(68, 36, 26, 0.22)"
          strokeWidth="0.9"
          fill="none"
          strokeLinecap="round"
        />

        {/* Delicate, soft natural lower eyelashes riding the lower lid margin */}
        {renderLowerLashes(localEyeLidPos, localLo1x, localLo1y, localLo2x, localLo2y)}

        {/* Delicate upper eyelid crease line (accentuated cleanly when deep-set eyes are enabled) */}
        <path
          d={localUpperCreasePath}
          stroke={`rgba(64, 32, 22, ${lerp(0.22 + deepSetEyesSetting * 0.34, 0.10 + deepSetEyesSetting * 0.14, localCloseT).toFixed(3)})`}
          strokeWidth={(1.05 + deepSetEyesSetting * 0.72).toFixed(2)}
          fill="none"
          strokeLinecap="round"
        />

        {/* Crisp moving upper lash line */}
        <path
          d={localUpperLidMarginPath}
          stroke="#1B1412"
          strokeWidth={isMale ? 1.25 : 1.45}
          fill="none"
          strokeLinecap="round"
        />

        {/* Dynamic eyelashes attached directly to the moving upper eyelid margin */}
        {renderLashes(localEyeLidPos, localLidC1x, localLidC1y, localLidC2x, localLidC2y)}
      </g>
    );
  };

  // Adjustable facial shading & independent expression-line controls (eyes, forehead, mouth)
  const faceShade = clamp(config.faceShadingIntensity ?? 0.68, 0, 1);
  const exprLineSetting = clamp(config.expressionLinesIntensity ?? 0.35, 0, 1);
  const eyeLinesSetting = clamp(config.eyeLinesIntensity ?? exprLineSetting, 0, 1);
  const mouthLinesSetting = clamp(config.mouthLinesIntensity ?? exprLineSetting, 0, 1);
  const glabellaStyle: GlabellaCreaseStyle = config.glabellaCreaseStyle ?? 'single';
  const foreheadLineSetting = clamp(config.foreheadLinesIntensity ?? 0.35, 0, 1);
  // Maps 0..1 slider into a wide dramatic chiaroscuro multiplier (0.14 soft .. 2.45 high-drama)
  const shadeMult = lerp(0.14, 2.45, faceShade);
  const dramaBoost = smoothstep(0.15, 1.0, faceShade);

  // Physically-grounded 3D Directional Light & Penumbra engine
  // World light vector points FROM the avatar TOWARD the light source (+X right, +Y down, +Z camera)
  const lightDir: LightDirection = config.lightDirection ?? 'left';
  const hasCustomBulb = config.lightBulbX !== undefined || config.lightBulbY !== undefined;
  const activeLightIntensity = clamp(config.lightIntensity ?? 0.78, 0.15, 1.25);
  const activeBodyShadowIntensity = clamp(config.bodyShadowIntensity ?? 0.55, 0, 1);
  const worldLight = useMemo(() => {
    if (hasCustomBulb) {
      const bx = clamp(config.lightBulbX ?? -0.75, -1, 1);
      const by = clamp(config.lightBulbY ?? -0.2, -1, 1);
      const r2 = Math.min(0.88, bx * bx + by * by);
      const bz = Math.sqrt(Math.max(0.12, 1 - r2));
      const mag = Math.hypot(bx, by, bz) || 1;
      return { x: bx / mag, y: by / mag, z: bz / mag };
    }
    switch (lightDir) {
      case 'right':
        return { x: 0.87, y: -0.18, z: 0.46 };
      case 'top':
        return { x: 0.0, y: -0.89, z: 0.45 };
      case 'bottom':
        return { x: 0.0, y: 0.89, z: 0.45 };
      case 'left':
      default:
        return { x: -0.87, y: -0.18, z: 0.46 };
    }
  }, [hasCustomBulb, config.lightBulbX, config.lightBulbY, lightDir]);

  // Transform fixed world-space light vector into the rotating head's local coordinate space (inverse Yaw then inverse Pitch)
  const lightAfterInvYawX = worldLight.x * cosY - worldLight.z * sinY;
  const lightAfterInvYawZ = worldLight.x * sinY + worldLight.z * cosY;
  const localLx = lightAfterInvYawX;
  const localLy = worldLight.y * cosP + lightAfterInvYawZ * sinP;
  const localLz = -worldLight.y * sinP + lightAfterInvYawZ * cosP;

  // Projected 2D directional light axis across the facial plane for continuous penumbra gradient
  const lateralLightMag = Math.hypot(localLx, localLy);
  const normLightDx = lateralLightMag > 0.001 ? localLx / lateralLightMag : (lightDir === 'right' ? 1 : lightDir === 'left' ? -1 : 0);
  const normLightDy = lateralLightMag > 0.001 ? localLy / lateralLightMag : (lightDir === 'top' ? -1 : lightDir === 'bottom' ? 1 : 0);
  const penX1 = clamp(0.5 + normLightDx * 0.54, 0, 1);
  const penY1 = clamp(0.5 + normLightDy * 0.54, 0, 1);
  const penX2 = clamp(0.5 - normLightDx * 0.54, 0, 1);
  const penY2 = clamp(0.5 - normLightDy * 0.54, 0, 1);

  // Terminator shift along gradient: grazing / back-angled light (lower localLz) pulls the penumbra deeper across the face
  const grazingPenumbraT = clamp(1 - (localLz + 0.35) / 1.25, 0, 1);
  const terminatorMidPct = clamp(lerp(56, 36, grazingPenumbraT), 30, 62);
  const penumbraStrength = clamp(lateralLightMag * 0.92 + grazingPenumbraT * 0.32, 0.25, 1.18);

  // Lambertian illumination on primary anatomical head planes (left, right, upper forehead, lower jaw/chin)
  const dotLeftPlane = clamp(-0.66 * localLx - 0.06 * localLy + 0.74 * localLz, -1, 1);
  const dotRightPlane = clamp(0.66 * localLx - 0.06 * localLy + 0.74 * localLz, -1, 1);
  const dotTopPlane = clamp(-0.72 * localLy + 0.69 * localLz, -1, 1);
  const dotBottomPlane = clamp(0.72 * localLy + 0.69 * localLz, -1, 1);

  const leftLitT = smoothstep(-0.35, 0.78, dotLeftPlane);
  const rightLitT = smoothstep(-0.35, 0.78, dotRightPlane);
  const topLitT = smoothstep(-0.32, 0.78, dotTopPlane);
  const bottomLitT = smoothstep(-0.32, 0.78, dotBottomPlane);

  const leftSideLightMult = lerp(0.14, 1.46, leftLitT);
  const rightSideLightMult = lerp(0.14, 1.46, rightLitT);
  const leftSideShadowMult = lerp(1.52, 0.16, leftLitT);
  const rightSideShadowMult = lerp(1.52, 0.16, rightLitT);

  const topLightMult = lerp(0.18, 1.42, topLitT);
  const bottomLightMult = lerp(0.18, 1.42, bottomLitT);
  const topShadowMult = lerp(1.48, 0.22, topLitT);
  const bottomShadowMult = lerp(1.48, 0.22, bottomLitT);

  const turnLightT = smoothstep(0.03, 0.52, yawTurnT);
  // Activates prominent cheekbone (infraorbital malar) and chin bone highlights gracefully when turning
  const turnBoneGlowT = smoothstep(0.04, 0.42, Math.max(yawTurnT, absSinP * 0.82));
  const isTopLight = lightDir === 'top';
  const isBottomLight = lightDir === 'bottom';

  // Skin texture configuration & adaptive tone contrast
  const activeSkinTexture: SkinTexture = config.skinTexture ?? 'smooth';
  const skinTexIntensity = activeSkinTexture === 'smooth'
    ? 0
    : clamp(config.skinTextureIntensity ?? 0.6, 0, 1);
  const skinLum = getHexLuminance(config.skinColor);
  const poreDarkColor = skinLum > 0.56 ? '#6E3E26' : '#261008';
  const freckleColor = skinLum > 0.62 ? '#8B4B28' : skinLum > 0.38 ? '#5E2E17' : '#2A1208';
  const poreLightOpacity = skinLum > 0.62 ? 0.14 : 0.20;
  const poreDarkOpacity = skinLum > 0.62 ? 0.15 : 0.21;

  // Nostril / nose-wing width adjustment (-0.8 = narrower .. 0 = natural .. +1.3 = wide flared alar wings) + live micro-expression flare
  const nostrilAdj = clamp(config.nostrilWidth ?? 0, -0.8, 1.3);
  const nostrilScaleX = (1 + nostrilAdj * (nostrilAdj >= 0 ? 0.74 : 0.34)) * (1 + microExpr.nostrilFlare);
  const nostrilOpenScaleY = (1 + nostrilAdj * (nostrilAdj >= 0 ? 0.28 : 0.12)) * (1 + microExpr.nostrilFlare * 0.65);

  // Render selected Nose model with expressive bridge, wings, tip highlight, and richer sculptural shading
  const activeNoseShape: NoseShape = config.noseShape ?? (isMale ? 'defined' : 'delicate');

  const noseProfileMap: Record<NoseShape, {
    baseY: number;
    bridgeTopY: number;
    tipY: number;
    underY: number;
    projection: number;
    bridgeArch: number;
    tipCurve: number;
    wingW: number;
    bridgeHalfW: number;
  }> = {
    delicate:         { baseY: 188, bridgeTopY: -17, tipY: 4.0, underY: 9.4,  projection: 15.8, bridgeArch: -0.9, tipCurve: 3.1, wingW: 7.2,  bridgeHalfW: 3.4 },
    button:           { baseY: 187, bridgeTopY: -13, tipY: 3.2, underY: 8.6,  projection: 13.6, bridgeArch: -2.0, tipCurve: 3.6, wingW: 7.4,  bridgeHalfW: 3.6 },
    upturned:         { baseY: 185, bridgeTopY: -16, tipY: 1.8, underY: 8.8,  projection: 15.4, bridgeArch: -2.8, tipCurve: 3.3, wingW: 7.5,  bridgeHalfW: 3.5 },
    straight:         { baseY: 189, bridgeTopY: -20, tipY: 4.8, underY: 10.4, projection: 17.8, bridgeArch: 0.0,  tipCurve: 3.2, wingW: 8.4,  bridgeHalfW: 3.9 },
    greek:            { baseY: 189, bridgeTopY: -25, tipY: 5.2, underY: 10.8, projection: 19.4, bridgeArch: 0.3,  tipCurve: 3.0, wingW: 8.6,  bridgeHalfW: 4.1 },
    italian:          { baseY: 190, bridgeTopY: -23, tipY: 6.4, underY: 11.8, projection: 20.4, bridgeArch: 3.0,  tipCurve: 3.3, wingW: 8.8,  bridgeHalfW: 4.2 },
    german:           { baseY: 189, bridgeTopY: -22, tipY: 5.0, underY: 11.0, projection: 19.2, bridgeArch: 0.7,  tipCurve: 3.6, wingW: 10.2, bridgeHalfW: 4.8 },
    latin:            { baseY: 189, bridgeTopY: -19, tipY: 5.0, underY: 10.6, projection: 17.2, bridgeArch: 1.2,  tipCurve: 3.8, wingW: 10.0, bridgeHalfW: 4.4 },
    'latin-american': { baseY: 190, bridgeTopY: -21, tipY: 5.6, underY: 11.4, projection: 18.8, bridgeArch: 2.2,  tipCurve: 4.0, wingW: 11.0, bridgeHalfW: 4.8 },
    afro:             { baseY: 189, bridgeTopY: -16, tipY: 4.5, underY: 10.8, projection: 15.2, bridgeArch: -0.5, tipCurve: 4.6, wingW: 12.4, bridgeHalfW: 5.5 },
    wide:             { baseY: 189, bridgeTopY: -18, tipY: 4.9, underY: 11.0, projection: 16.4, bridgeArch: 0.4,  tipCurve: 4.8, wingW: 13.6, bridgeHalfW: 5.2 },
    'broad-flared':   { baseY: 189, bridgeTopY: -17, tipY: 4.6, underY: 11.2, projection: 16.0, bridgeArch: 0.2,  tipCurve: 4.9, wingW: 14.8, bridgeHalfW: 5.4 },
    nubian:           { baseY: 190, bridgeTopY: -21, tipY: 5.6, underY: 11.8, projection: 18.2, bridgeArch: 0.8,  tipCurve: 4.7, wingW: 14.4, bridgeHalfW: 4.9 },
    'wide-flat':      { baseY: 189, bridgeTopY: -14, tipY: 4.2, underY: 10.6, projection: 13.6, bridgeArch: -0.8, tipCurve: 5.2, wingW: 15.4, bridgeHalfW: 6.1 },
    aquiline:         { baseY: 190, bridgeTopY: -22, tipY: 6.6, underY: 11.8, projection: 21.4, bridgeArch: 3.8,  tipCurve: 3.1, wingW: 7.6,  bridgeHalfW: 3.5 },
    defined:          { baseY: 189, bridgeTopY: -19, tipY: 5.2, underY: 10.8, projection: 18.4, bridgeArch: 0.6,  tipCurve: 3.6, wingW: 10.4, bridgeHalfW: 4.7 },
  };

  const baseNoseSpec = noseProfileMap[activeNoseShape] || noseProfileMap.delicate;
  const activeNoseSpec = {
    ...baseNoseSpec,
    wingW: baseNoseSpec.wingW * nostrilScaleX,
  };

  // Anatomical brow-to-eye "V" (supraorbital planes descending from inner brows to eyes/nasion) and sculpted nose contour shading stopping cleanly at eye height
  const renderNasoOrbitalContour = () => {
    const pr = activeNoseSpec;
    const tw = noseTwitchOffset;
    const noseCenterX = 150 + noseYawShiftX;
    const glabellaCenterX = 150 + faceSurfaceShiftX;
    const bridgeScale = 1 - absSinY * 0.22;

    // Eyebrow inner head & medial arch anchors (tracking exact eyebrow transform, expression lift & vertical pitch)
    const browHeadY = 133.5 + browPitchShiftY + eyebrowVPos;
    const browArchY = 128.5 + browPitchShiftY + eyebrowVPos;
    const leftInnerBrowX = leftBrowCenterX + 21.5 * leftEyeScaleX;
    const rightInnerBrowX = rightBrowCenterX - 21.5 * rightEyeScaleX;
    const leftInnerArchX = leftBrowCenterX + 9.5 * leftEyeScaleX;
    const rightInnerArchX = rightBrowCenterX - 9.5 * rightEyeScaleX;

    // Medial eye corner & upper orbital recess anchors (tracking eye level with vertical pitch)
    const leftInnerEyeX = 150 + leftEyeCenterX + (eyeSize.w * 0.45) * leftEyeScaleX;
    const rightInnerEyeX = 150 + rightEyeCenterX - (eyeSize.w * 0.45) * rightEyeScaleX;
    const upperEyeRecessY = 143.5 + eyePitchShiftY + eyebrowVPos * 0.22;
    const eyeLevelY = 150.5 + eyePitchShiftY;

    // Anatomical nasal wall widths stopping cleanly at the eye-level nasion (nothing extends vertically into the forehead above the V)
    const wingWallHalfW = lerp(pr.bridgeHalfW, pr.wingW, 0.72) * bridgeScale;
    const midBridgeHalfW = pr.bridgeHalfW * 1.1 * bridgeScale;
    const nasionHalfW = lerp(pr.bridgeHalfW, 3.8, 0.55) * (1 - absSinY * 0.18);

    const wingY = pr.baseY + nosePitchShiftY + (pr.tipY + 1.8 - tw * 0.35) * nosePitchScaleY;
    const midBridgeY = pr.baseY + nosePitchShiftY + (pr.bridgeTopY + 3.0) * nosePitchScaleY;
    const nasionTopY = eyeLevelY - 0.5;

    const midCenterX = lerp(noseCenterX, glabellaCenterX, 0.28);
    const nasionCenterX = lerp(noseCenterX, glabellaCenterX, 0.56);

    const leftWingX = noseCenterX - wingWallHalfW;
    const rightWingX = noseCenterX + wingWallHalfW;
    const leftMidX = midCenterX - midBridgeHalfW;
    const rightMidX = midCenterX + midBridgeHalfW;
    const leftNasionX = nasionCenterX - nasionHalfW;
    const rightNasionX = nasionCenterX + nasionHalfW;

    // Sculpted bilateral nasal contour paths rising from nostril flare -> mid-bridge -> merging cleanly into the eye-level V vertex (clean forehead above!)
    const leftNoseContourPath = `
      M ${leftWingX.toFixed(2)},${wingY.toFixed(2)}
      C ${(leftMidX - 1.2).toFixed(2)},${lerp(wingY, midBridgeY, 0.54).toFixed(2)},
        ${(leftMidX - 0.3).toFixed(2)},${midBridgeY.toFixed(2)},
        ${leftNasionX.toFixed(2)},${nasionTopY.toFixed(2)}`;

    const rightNoseContourPath = `
      M ${rightWingX.toFixed(2)},${wingY.toFixed(2)}
      C ${(rightMidX + 1.2).toFixed(2)},${lerp(wingY, midBridgeY, 0.54).toFixed(2)},
        ${(rightMidX + 0.3).toFixed(2)},${midBridgeY.toFixed(2)},
        ${rightNasionX.toFixed(2)},${nasionTopY.toFixed(2)}`;

    // Outer broad nasal slope shading feathering cleanly up to eye height beside the inner eye corners
    const leftOuterSlopePath = `
      M ${(leftWingX - 1.4).toFixed(2)},${(wingY + 0.6).toFixed(2)}
      C ${(leftMidX - 2.9).toFixed(2)},${lerp(wingY, midBridgeY, 0.52).toFixed(2)},
        ${(leftNasionX - 2.6).toFixed(2)},${lerp(midBridgeY, eyeLevelY, 0.65).toFixed(2)},
        ${lerp(leftNasionX, leftInnerEyeX, 0.38).toFixed(2)},${nasionTopY.toFixed(2)}`;

    const rightOuterSlopePath = `
      M ${(rightWingX + 1.4).toFixed(2)},${(wingY + 0.6).toFixed(2)}
      C ${(rightMidX + 2.9).toFixed(2)},${lerp(wingY, midBridgeY, 0.52).toFixed(2)},
        ${(rightNasionX + 2.6).toFixed(2)},${lerp(midBridgeY, eyeLevelY, 0.65).toFixed(2)},
        ${lerp(rightNasionX, rightInnerEyeX, 0.38).toFixed(2)},${nasionTopY.toFixed(2)}`;

    // Anatomical Brow-to-Eye "V" flaring outward & upward from the nasal root toward the inner eyebrow heads (leaving the upper forehead bone open & clean)
    const leftBrowToEyeVPath = `
      M ${(leftInnerBrowX - 1.0).toFixed(2)},${(browHeadY - 0.4).toFixed(2)}
      C ${lerp(leftInnerBrowX, leftNasionX, 0.36).toFixed(2)},${lerp(browHeadY, upperEyeRecessY, 0.68).toFixed(2)},
        ${lerp(leftInnerEyeX, leftNasionX, 0.56).toFixed(2)},${lerp(upperEyeRecessY, eyeLevelY, 0.68).toFixed(2)},
        ${leftNasionX.toFixed(2)},${(eyeLevelY + 1.4).toFixed(2)}`;

    const rightBrowToEyeVPath = `
      M ${(rightInnerBrowX + 1.0).toFixed(2)},${(browHeadY - 0.4).toFixed(2)}
      C ${lerp(rightInnerBrowX, rightNasionX, 0.36).toFixed(2)},${lerp(browHeadY, upperEyeRecessY, 0.68).toFixed(2)},
        ${lerp(rightInnerEyeX, rightNasionX, 0.56).toFixed(2)},${lerp(upperEyeRecessY, eyeLevelY, 0.68).toFixed(2)},
        ${rightNasionX.toFixed(2)},${(eyeLevelY + 1.4).toFixed(2)}`;

    // Soft anatomical supraorbital socket planes tucked naturally beneath the brow-to-eye V into the medial eye hollow
    const leftOrbitalVPlane = `
      M ${leftInnerArchX.toFixed(2)},${(browArchY + 2.4).toFixed(2)}
      Q ${lerp(leftInnerArchX, leftInnerBrowX, 0.58).toFixed(2)},${(browHeadY + 0.2).toFixed(2)},
        ${(leftInnerBrowX + 1.2).toFixed(2)},${(browHeadY + 1.2).toFixed(2)}
      C ${lerp(leftInnerBrowX, leftNasionX, 0.44).toFixed(2)},${lerp(browHeadY, eyeLevelY, 0.55).toFixed(2)},
        ${lerp(leftInnerEyeX, leftNasionX, 0.6).toFixed(2)},${(eyeLevelY - 1.0).toFixed(2)},
        ${leftNasionX.toFixed(2)},${(eyeLevelY + 2.0).toFixed(2)}
      Q ${lerp(leftNasionX, leftInnerEyeX, 0.72).toFixed(2)},${(eyeLevelY - 0.4).toFixed(2)},
        ${(leftInnerEyeX - 2.0).toFixed(2)},${(upperEyeRecessY + 1.8).toFixed(2)}
      Q ${lerp(leftInnerEyeX, leftInnerArchX, 0.55).toFixed(2)},${(upperEyeRecessY - 4.2).toFixed(2)},
        ${leftInnerArchX.toFixed(2)},${(browArchY + 2.4).toFixed(2)} Z`;

    const rightOrbitalVPlane = `
      M ${rightInnerArchX.toFixed(2)},${(browArchY + 2.4).toFixed(2)}
      Q ${lerp(rightInnerArchX, rightInnerBrowX, 0.58).toFixed(2)},${(browHeadY + 0.2).toFixed(2)},
        ${(rightInnerBrowX - 1.2).toFixed(2)},${(browHeadY + 1.2).toFixed(2)}
      C ${lerp(rightInnerBrowX, rightNasionX, 0.44).toFixed(2)},${lerp(browHeadY, eyeLevelY, 0.55).toFixed(2)},
        ${lerp(rightInnerEyeX, rightNasionX, 0.6).toFixed(2)},${(eyeLevelY - 1.0).toFixed(2)},
        ${rightNasionX.toFixed(2)},${(eyeLevelY + 2.0).toFixed(2)}
      Q ${lerp(rightNasionX, rightInnerEyeX, 0.72).toFixed(2)},${(eyeLevelY - 0.4).toFixed(2)},
        ${(rightInnerEyeX + 2.0).toFixed(2)},${(upperEyeRecessY + 1.8).toFixed(2)}
      Q ${lerp(rightInnerEyeX, rightInnerArchX, 0.55).toFixed(2)},${(upperEyeRecessY - 4.2).toFixed(2)},
        ${rightInnerArchX.toFixed(2)},${(browArchY + 2.4).toFixed(2)} Z`;

    // Subtle central dorsal bridge highlight strictly along the nose bridge below the nasion (no stripe into forehead)
    const dorsalRidgeHighlightPath = `
      M ${lerp(nasionCenterX, midCenterX, 0.35).toFixed(2)},${(eyeLevelY + 6.0).toFixed(2)}
      C ${midCenterX.toFixed(2)},${(midBridgeY + 2.0).toFixed(2)},
        ${lerp(midCenterX, noseCenterX, 0.6).toFixed(2)},${(pr.baseY + pr.tipY - 8.0).toFixed(2)},
        ${noseCenterX.toFixed(2)},${(pr.baseY + pr.tipY - 3.5).toFixed(2)}`;

    // Directional 3D lighting & yaw modulation following true 3D light vector (top light deepens brow sockets; bottom lifts them)
    const verticalSocketMult = lerp(0.62, 1.38, clamp((0.5 - localLy * 0.55), 0, 1));
    const leftWeight = clamp((sinY >= 0 ? lerp(1.0, 0.72, yawTurnT) : lerp(1.0, 0.22, yawTurnT)) * lerp(0.55, 1.25, leftSideShadowMult / 1.5) * verticalSocketMult, 0.14, 1.45);
    const rightWeight = clamp((sinY <= 0 ? lerp(1.0, 0.72, yawTurnT) : lerp(1.0, 0.22, yawTurnT)) * lerp(0.55, 1.25, rightSideShadowMult / 1.5) * verticalSocketMult, 0.14, 1.45);
    // Lateral nose-bridge walls MUST dissolve seamlessly on the lit side AND fade out cleanly as 3D nose relief takes over on turns
    // (prevents any hard dark line between the nose bridge and cheek on the lit side)
    const noseYawWallFade = lerp(1.0, 0.06, smoothstep(0.06, 0.46, yawTurnT));
    const leftWallLitSuppress = clamp(1 - leftLitT * 0.92, 0.05, 1);
    const rightWallLitSuppress = clamp(1 - rightLitT * 0.92, 0.05, 1);
    const leftNoseWallWeight = leftWeight * noseYawWallFade * leftWallLitSuppress;
    const rightNoseWallWeight = rightWeight * noseYawWallFade * rightWallLitSuppress;
    const leftCrispWallWeight = leftNoseWallWeight * clamp(1 - yawTurnT * 1.15, 0, 1) * clamp(1 - leftLitT * 1.1, 0, 1);
    const rightCrispWallWeight = rightNoseWallWeight * clamp(1 - yawTurnT * 1.15, 0, 1) * clamp(1 - rightLitT * 1.1, 0, 1);
    const exprBoost = 1 + glabellaCreaseStrength * 0.24;
    const s = (base: number, w: number) => clamp(base * lerp(0.58, 1.98, faceShade) * w * exprBoost, 0.0, 0.54).toFixed(3);
    const h = (base: number) => clamp(base * lerp(0.65, 1.62, faceShade) * lerp(1, 0.45, yawTurnT) * lerp(0.75, 1.25, topLitT), 0.03, 0.36).toFixed(3);

    return (
      <g>
        {/* Consolidated single-pass soft blur group for broad nasal/orbital shading (replaces 13 separate blur passes) */}
        <g>
          {/* 1. Broad anatomical lateral nasal slope shadows tapering cleanly into eye level (dissolves on lit cheek & during turns) */}
          {leftNoseWallWeight > 0.04 && (
            <path
              d={leftOuterSlopePath}
              stroke={`rgba(62, 29, 17, ${s(0.145, leftNoseWallWeight)})`}
              strokeWidth="6.4"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {rightNoseWallWeight > 0.04 && (
            <path
              d={rightOuterSlopePath}
              stroke={`rgba(62, 29, 17, ${s(0.125, rightNoseWallWeight)})`}
              strokeWidth="6.4"
              strokeLinecap="round"
              fill="none"
            />
          )}

          {/* 2. Sculpted supraorbital brow-to-eye V recessed shadow planes */}
          <path
            d={leftOrbitalVPlane}
            fill={`rgba(60, 28, 16, ${s(0.15, leftWeight)})`}
          />
          <path
            d={rightOrbitalVPlane}
            fill={`rgba(60, 28, 16, ${s(0.13, rightWeight)})`}
          />

          {/* 3. Anatomical brow-to-eye V tonal contour sweeping from inner eyebrows down into the eyes & nasal root */}
          <path
            d={leftBrowToEyeVPath}
            stroke={`rgba(64, 30, 18, ${s(0.145, leftWeight)})`}
            strokeWidth="4.2"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={rightBrowToEyeVPath}
            stroke={`rgba(64, 30, 18, ${s(0.128, rightWeight)})`}
            strokeWidth="4.2"
            strokeLinecap="round"
            fill="none"
          />

          {/* 4. Sculpted bilateral nasal contour shadows stopping cleanly at eye height (suppressed on lit side & turns) */}
          {leftNoseWallWeight > 0.04 && (
            <path
              d={leftNoseContourPath}
              stroke={`rgba(58, 26, 15, ${s(0.165, leftNoseWallWeight)})`}
              strokeWidth="4.8"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {rightNoseWallWeight > 0.04 && (
            <path
              d={rightNoseContourPath}
              stroke={`rgba(58, 26, 15, ${s(0.14, rightNoseWallWeight)})`}
              strokeWidth="4.8"
              strokeLinecap="round"
              fill="none"
            />
          )}

          {/* 5. Delicate central nasal bridge highlight strictly below the nasion for natural 3D lift */}
          <path
            d={dorsalRidgeHighlightPath}
            stroke={`rgba(255, 250, 244, ${h(0.16)})`}
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
        </g>

        {/* Fine semi-transparent inner definition strokes (zero extra blur cost; nasal side walls strictly shaded-side frontal only) */}
        <path
          d={leftBrowToEyeVPath}
          stroke={`rgba(68, 33, 20, ${s(0.092, leftWeight)})`}
          strokeWidth="1.7"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d={rightBrowToEyeVPath}
          stroke={`rgba(68, 33, 20, ${s(0.082, rightWeight)})`}
          strokeWidth="1.7"
          strokeLinecap="round"
          fill="none"
        />
        {leftCrispWallWeight > 0.05 && (
          <path
            d={leftNoseContourPath}
            stroke={`rgba(66, 31, 19, ${s(0.095, leftCrispWallWeight)})`}
            strokeWidth="1.65"
            strokeLinecap="round"
            fill="none"
          />
        )}
        {rightCrispWallWeight > 0.05 && (
          <path
            d={rightNoseContourPath}
            stroke={`rgba(66, 31, 19, ${s(0.082, rightCrispWallWeight)})`}
            strokeWidth="1.65"
            strokeLinecap="round"
            fill="none"
          />
        )}
      </g>
    );
  };

  // Rich bilateral sculpted shading for the nasal slopes, supra-tip break, alar grooves, and directional cast shadow
  const renderNoseFrontalShading = () => {
    const pr = activeNoseSpec;
    const tw = noseTwitchOffset;
    const s = (base: number, mult = 1) => clamp(base * lerp(0.68, 2.05, faceShade) * mult, 0.02, 0.76).toFixed(3);
    const bw = pr.bridgeHalfW;
    const ww = pr.wingW;

    // Shadow falls on the side opposite to localLx, and under-nose butterfly shadow deepens under top light / casts upward under bottom light
    const leftWallShade = clamp(lerp(0.52, 1.38, leftSideShadowMult / 1.5), 0.32, 1.45);
    const rightWallShade = clamp(lerp(0.52, 1.38, rightSideShadowMult / 1.5), 0.32, 1.45);
    const castDirX = -localLx * 7.8;
    const castDirY = -localLy * 5.2;
    const underNoseShadowMult = clamp(lerp(0.32, 1.55, clamp(0.55 - localLy * 0.65, 0, 1)), 0.22, 1.55);
    const upCastOpacity = clamp(Math.max(0, localLy - 0.18) * 0.48 * lerp(0.65, 1.65, faceShade), 0, 0.44);

    return (
      <g transform={`translate(150, ${pr.baseY})`}>
        {/* Single consolidated blur pass for all frontal nasal shading (replaces 8 separate blur passes) */}
        <g>
          {/* Physically cast frontal nose shadow projected opposite to the active light vector */}
          <path
            d={`M ${(castDirX * 0.22).toFixed(2)},${(pr.bridgeTopY + 3 + Math.min(0, castDirY * 0.4)).toFixed(2)} C ${(castDirX * 0.85 + (castDirX >= 0 ? bw : -bw)).toFixed(2)},${(pr.tipY * 0.4 + castDirY * 0.5).toFixed(2)}, ${(castDirX * 1.15 + (castDirX >= 0 ? ww * 0.62 : -ww * 0.62)).toFixed(2)},${(pr.tipY + 3.2 + castDirY * 0.75).toFixed(2)}, ${(castDirX * 0.92).toFixed(2)},${(pr.underY + 2.8 + Math.max(0, castDirY * 0.95)).toFixed(2)} C ${(castDirX * 0.15).toFixed(2)},${(pr.underY + 1.8).toFixed(2)}, ${(-castDirX * 0.12).toFixed(2)},${(pr.tipY + 2.0).toFixed(2)}, ${(castDirX * 0.22).toFixed(2)},${(pr.bridgeTopY + 3 + Math.min(0, castDirY * 0.4)).toFixed(2)} Z`}
            fill={`rgba(44, 18, 9, ${s(0.24 * clamp(lateralLightMag, 0.35, 1.0))})`}
          />
          {/* Upward nasal cast shadow along upper bridge/glabella when lit from below */}
          {upCastOpacity > 0.02 && (
            <ellipse
              cx={(castDirX * 0.25).toFixed(2)}
              cy={(pr.bridgeTopY - 3.5).toFixed(2)}
              rx={(bw * 1.55).toFixed(2)}
              ry="7.5"
              fill={`rgba(42, 17, 9, ${upCastOpacity.toFixed(3)})`}
            />
          )}
          {/* Soft lateral nasal wall shading planes giving dimensional bridge lift */}
          <path
            d={`M ${(-bw * 0.88).toFixed(2)},${(pr.bridgeTopY - 6).toFixed(2)} C ${(-bw * 1.16).toFixed(2)},${(pr.bridgeTopY * 0.32).toFixed(2)}, ${(-bw * 1.38).toFixed(2)},${(pr.tipY - 2.4).toFixed(2)}, ${(-ww * 0.94).toFixed(2)},${(pr.tipY + 3.4 - tw * 0.4).toFixed(2)}`}
            stroke={`rgba(60, 27, 16, ${s(0.26, leftWallShade)})`}
            strokeWidth="4.8"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${(bw * 0.88).toFixed(2)},${(pr.bridgeTopY - 6).toFixed(2)} C ${(bw * 1.16).toFixed(2)},${(pr.bridgeTopY * 0.32).toFixed(2)}, ${(bw * 1.38).toFixed(2)},${(pr.tipY - 2.4).toFixed(2)}, ${(ww * 0.94).toFixed(2)},${(pr.tipY + 3.4 - tw * 0.4).toFixed(2)}`}
            stroke={`rgba(60, 27, 16, ${s(0.26, rightWallShade)})`}
            strokeWidth="4.8"
            strokeLinecap="round"
            fill="none"
          />
          {/* Deeper sculptural under-nose & columella cast shadow */}
          <ellipse
            cx={(castDirX * 0.32).toFixed(2)}
            cy={(pr.underY + 1.2 - tw * 0.25 + Math.max(0, -localLy) * 2.4).toFixed(2)}
            rx={(ww * (1.02 + Math.max(0, -localLy) * 0.16)).toFixed(2)}
            ry={(pr.tipCurve * (1.28 + Math.max(0, -localLy) * 0.45)).toFixed(2)}
            fill={`rgba(46, 19, 10, ${s(0.24, underNoseShadowMult)})`}
          />
          {/* Subtle upward warm bounce illumination on nasal underside when lit from below */}
          {localLy > 0.22 && (
            <ellipse
              cx="0"
              cy={(pr.underY - 1.2 - tw * 0.25).toFixed(2)}
              rx={(ww * 0.68).toFixed(2)}
              ry={(pr.tipCurve * 0.62).toFixed(2)}
              fill={`rgba(255, 248, 238, ${clamp(localLy * 0.30 * lerp(0.6, 1.4, faceShade), 0, 0.36).toFixed(3)})`}
            />
          )}
          {/* Sculpted alar-facial groove shadows cradling the outer rounded volume of each nostril wing into the cheek */}
          <path
            d={`M ${(-ww * 0.92).toFixed(2)},${(pr.underY - 1.35).toFixed(2)} C ${(-ww * 1.24).toFixed(2)},${(pr.tipY + 1.55).toFixed(2)}, ${(-ww * 1.06).toFixed(2)},${(pr.tipY - 1.25).toFixed(2)}, ${(-bw * 1.12).toFixed(2)},${(pr.tipY - 0.35).toFixed(2)}`}
            stroke={`rgba(56, 25, 15, ${s(0.20, leftWallShade)})`}
            strokeWidth="2.45"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${(ww * 0.92).toFixed(2)},${(pr.underY - 1.35).toFixed(2)} C ${(ww * 1.24).toFixed(2)},${(pr.tipY + 1.55).toFixed(2)}, ${(ww * 1.06).toFixed(2)},${(pr.tipY - 1.25).toFixed(2)}, ${(bw * 1.12).toFixed(2)},${(pr.tipY - 0.35).toFixed(2)}`}
            stroke={`rgba(56, 25, 15, ${s(0.20, rightWallShade)})`}
            strokeWidth="2.45"
            strokeLinecap="round"
            fill="none"
          />
          {/* Subtle supra-alar dimples softly separating the rounded nose tip lobule from each fleshy alar cushion */}
          <path
            d={`M ${(-ww * 0.56).toFixed(2)},${(pr.tipY + 0.15 - tw * 0.38).toFixed(2)} Q ${(-ww * 0.68).toFixed(2)},${(pr.tipY + 1.55 - tw * 0.35).toFixed(2)}, ${(-ww * 0.52).toFixed(2)},${(pr.tipY + 2.75 - tw * 0.32).toFixed(2)}`}
            stroke={`rgba(58, 26, 15, ${s(0.11, leftWallShade)})`}
            strokeWidth="1.65"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${(ww * 0.56).toFixed(2)},${(pr.tipY + 0.15 - tw * 0.38).toFixed(2)} Q ${(ww * 0.68).toFixed(2)},${(pr.tipY + 1.55 - tw * 0.35).toFixed(2)}, ${(ww * 0.52).toFixed(2)},${(pr.tipY + 2.75 - tw * 0.32).toFixed(2)}`}
            stroke={`rgba(58, 26, 15, ${s(0.11, rightWallShade)})`}
            strokeWidth="1.65"
            strokeLinecap="round"
            fill="none"
          />
          {/* Soft infra-tip & supra-alar transition plane uniting the rounded nose tip lobule smoothly with both nostril wings */}
          <path
            d={`M ${(-ww * 0.74).toFixed(2)},${(pr.tipY + 2.4 - tw * 0.35).toFixed(2)} Q ${(-ww * 0.38).toFixed(2)},${(pr.tipY + 0.5 - tw * 0.4).toFixed(2)}, 0,${(pr.tipY + 2.7 - tw * 0.3).toFixed(2)} Q ${(ww * 0.38).toFixed(2)},${(pr.tipY + 0.5 - tw * 0.4).toFixed(2)}, ${(ww * 0.74).toFixed(2)},${(pr.tipY + 2.4 - tw * 0.35).toFixed(2)} Q 0,${(pr.underY + 0.4 - tw * 0.25).toFixed(2)}, ${(-ww * 0.74).toFixed(2)},${(pr.tipY + 2.4 - tw * 0.35).toFixed(2)} Z`}
            fill={`rgba(54, 24, 14, ${s(0.12, underNoseShadowMult)})`}
          />
        </g>
        {/* Subtle anatomical columella & rounded tip lobule cushion harmonizing the center bridge seamlessly between the nostrils */}
        <path
          d={`M ${(-Math.max(1.8, pr.tipCurve * 0.58)).toFixed(2)},${(pr.tipY + 1.2 - tw * 0.35).toFixed(2)} Q 0,${(pr.underY + 0.5 - tw * 0.2).toFixed(2)}, ${(Math.max(1.8, pr.tipCurve * 0.58)).toFixed(2)},${(pr.tipY + 1.2 - tw * 0.35).toFixed(2)} Q 0,${(pr.tipY - 1.4 - tw * 0.4).toFixed(2)}, ${(-Math.max(1.8, pr.tipCurve * 0.58)).toFixed(2)},${(pr.tipY + 1.2 - tw * 0.35).toFixed(2)} Z`}
          fill={config.skinColor}
          opacity="0.54"
        />
      </g>
    );
  };

  const renderNose = () => {
    const tw = noseTwitchOffset;
    const pr = activeNoseSpec;
    const s = (base: number) => clamp(base * lerp(0.70, 2.08, faceShade), 0.03, 0.76).toFixed(3);
    const h = (base: number) => clamp(base * lerp(0.72, 1.62, faceShade), 0.05, 0.54).toFixed(3);
    // Horizontal & subtle vertical scaling applied specifically to the lower nasal wings & nostril openings
    const nostrilGroupTransform =
      nostrilScaleX !== 1 || nostrilOpenScaleY !== 1
        ? `translate(0, 6.8) scale(${nostrilScaleX.toFixed(3)}, ${nostrilOpenScaleY.toFixed(3)}) translate(0, -6.8)`
        : undefined;
    // Subtle extra outer wing rim accent when nostrils are widened or shading is dramatic
    const wingRimOpacity = clamp((0.12 + Math.max(0, nostrilAdj) * 0.13) * lerp(0.65, 1.50, faceShade), 0.04, 0.34).toFixed(3);
    const leftAlaShadeMult = clamp(lerp(0.58, 1.32, leftSideShadowMult / 1.52), 0.45, 1.35);
    const rightAlaShadeMult = clamp(lerp(0.58, 1.32, rightSideShadowMult / 1.52), 0.45, 1.35);

    // Unified organic anatomical nostril, volumetric alar cushion & infra-tip harmony helper:
    // sculpts subtle rounded fleshy alar wings flanking each curved teardrop nostril, soft supra-alar transitions,
    // light-aware alar rims, and a continuous columella underside cradle beneath the nose tip lobule.
    const renderHarmonizedNostrils = (opts: {
      outerX: number;
      innerX: number;
      baseY: number;
      archLift: number;
      bottomDip: number;
      tipBaseY: number;
      holeOpacity: number;
      wingStroke?: number;
      wingAlphaL?: string;
      wingAlphaR?: string;
    }) => {
      const {
        outerX,
        innerX,
        baseY,
        archLift,
        bottomDip,
        tipBaseY,
        holeOpacity,
        wingStroke = 1.35,
        wingAlphaL = wingRimOpacity,
        wingAlphaR = wingRimOpacity,
      } = opts;
      const holeOuterX = outerX * 0.90;
      const holeMidOutX = lerp(holeOuterX, innerX, 0.34);
      const holeMidInX = lerp(holeOuterX, innerX, 0.74);
      // Slight rounded outward fullness on the lower-mid alar belly to give the wing gentle sculptural volume
      const wingPeakX = outerX + Math.min(2.65, outerX * 0.195);
      const wingUpperX = outerX * 0.98;
      const wingJoinX = Math.max(innerX + 1.35, outerX * 0.54);
      const yLift = baseY - tw * 0.32;
      const colDipY = yLift + bottomDip + 1.25;
      const softUnderAlpha = s(0.11);
      const colRimAlpha = s(0.15);
      const wingAlphaLMod = clamp(parseFloat(wingAlphaL) * leftAlaShadeMult, 0.035, 0.42).toFixed(3);
      const wingAlphaRMod = clamp(parseFloat(wingAlphaR) * rightAlaShadeMult, 0.035, 0.42).toFixed(3);

      // Closed anatomical teardrop-cushion path for each fleshy nasal ala (left: side=-1, right: side=+1)
      const buildAlaLobePath = (side: -1 | 1) => `
        M ${(side * outerX * 0.86).toFixed(2)},${(yLift + 0.92).toFixed(2)}
        C ${(side * (wingPeakX + 0.25)).toFixed(2)},${(yLift - archLift * 0.72).toFixed(2)},
          ${(side * (wingUpperX + 0.35)).toFixed(2)},${(yLift - archLift * 2.02).toFixed(2)},
          ${(side * wingJoinX).toFixed(2)},${(yLift - archLift * 1.24).toFixed(2)}
        C ${(side * lerp(wingJoinX, innerX, 0.22)).toFixed(2)},${(yLift - archLift * 0.75).toFixed(2)},
          ${(side * holeMidOutX).toFixed(2)},${(yLift - archLift * 1.15).toFixed(2)},
          ${(side * holeOuterX).toFixed(2)},${(yLift + 0.15).toFixed(2)}
        C ${(side * outerX * 0.92).toFixed(2)},${(yLift + 0.72).toFixed(2)},
          ${(side * outerX * 0.89).toFixed(2)},${(yLift + 0.95).toFixed(2)},
          ${(side * outerX * 0.86).toFixed(2)},${(yLift + 0.92).toFixed(2)} Z`;

      const leftAlaPath = buildAlaLobePath(-1);
      const rightAlaPath = buildAlaLobePath(1);
      const alaDomeX = lerp(wingJoinX, wingPeakX, 0.52);
      const alaDomeY = yLift - archLift * 0.92;
      const alaDomeRx = Math.max(1.5, (wingPeakX - wingJoinX) * 0.46);
      const alaDomeRy = Math.max(1.15, archLift * 0.72);

      return (
        <g transform={nostrilGroupTransform}>
          {/* Soft rounded underside crescent uniting alar bases & columella */}
          <ellipse
            cx="0"
            cy={(colDipY + 1.1).toFixed(2)}
            rx={(outerX * 0.94).toFixed(2)}
            ry={(2.6 + Math.min(2.0, pr.tipCurve * 0.38)).toFixed(2)}
            fill={`rgba(58, 28, 17, ${s(0.14)})`}
          />
          {/* Subtle gull-wing infra-tip shadow curving cleanly under the rounded tip lobule between the nostrils */}
          <path
            d={`M ${(-holeOuterX * 0.96).toFixed(2)},${(yLift + 0.1).toFixed(2)} C ${(-outerX * 0.56).toFixed(2)},${(tipBaseY - tw * 0.45).toFixed(2)}, ${(outerX * 0.56).toFixed(2)},${(tipBaseY - tw * 0.45).toFixed(2)}, ${(holeOuterX * 0.96).toFixed(2)},${(yLift + 0.1).toFixed(2)} C ${(outerX * 0.48).toFixed(2)},${(colDipY + 1.6).toFixed(2)}, ${(-outerX * 0.48).toFixed(2)},${(colDipY + 1.6).toFixed(2)}, ${(-holeOuterX * 0.96).toFixed(2)},${(yLift + 0.1).toFixed(2)} Z`}
            fill={`rgba(68, 33, 21, ${softUnderAlpha})`}
          />
          {/* Subtle sculpted fleshy alar wing cushions giving each ala gentle rounded 3D volume harmonized with the tip */}
          <g>
            {/* Soft cheek-crease grounding shadows tucked beneath the outer convex belly of each ala */}
            <path
              d={`M ${(-outerX * 0.88).toFixed(2)},${(yLift + 1.05).toFixed(2)} C ${(-wingPeakX - 0.55).toFixed(2)},${(yLift - archLift * 0.65).toFixed(2)}, ${(-wingUpperX - 0.3).toFixed(2)},${(yLift - archLift * 1.98).toFixed(2)}, ${(-wingJoinX).toFixed(2)},${(yLift - archLift * 1.18).toFixed(2)}`}
              stroke={`rgba(58, 26, 15, ${s(0.12 * leftAlaShadeMult)})`}
              strokeWidth={(wingStroke + 1.55).toFixed(2)}
              strokeLinecap="round"
              fill="none"
            />
            <path
              d={`M ${(outerX * 0.88).toFixed(2)},${(yLift + 1.05).toFixed(2)} C ${(wingPeakX + 0.55).toFixed(2)},${(yLift - archLift * 0.65).toFixed(2)}, ${(wingUpperX + 0.3).toFixed(2)},${(yLift - archLift * 1.98).toFixed(2)}, ${(wingJoinX).toFixed(2)},${(yLift - archLift * 1.18).toFixed(2)}`}
              stroke={`rgba(58, 26, 15, ${s(0.12 * rightAlaShadeMult)})`}
              strokeWidth={(wingStroke + 1.55).toFixed(2)}
              strokeLinecap="round"
              fill="none"
            />
            {/* Soft skin-tone alar cushions slightly lifting each rounded wing above the cheek groove */}
            <path
              d={leftAlaPath}
              fill={config.skinColor}
              opacity="0.72"
            />
            <path
              d={rightAlaPath}
              fill={config.skinColor}
              opacity="0.72"
            />
            {/* Directional volumetric form shading rounding the convex surface of each ala cleanly into shadow */}
            <path
              d={leftAlaPath}
              fill={`url(#${uid}-alarFormShade)`}
              opacity={clamp(lerp(0.55, 0.96, faceShade), 0.45, 0.98).toFixed(3)}
            />
            <path
              d={rightAlaPath}
              fill={`url(#${uid}-alarFormShade)`}
              opacity={clamp(lerp(0.55, 0.96, faceShade), 0.45, 0.98).toFixed(3)}
            />
            {/* Soft warm pillow crown glow on each ala volume — strictly gated by active light direction */}
            {leftLitT > 0.08 && (
              <ellipse
                cx={(-alaDomeX).toFixed(2)}
                cy={alaDomeY.toFixed(2)}
                rx={alaDomeRx.toFixed(2)}
                ry={alaDomeRy.toFixed(2)}
                transform={`rotate(-18 ${(-alaDomeX).toFixed(2)} ${alaDomeY.toFixed(2)})`}
                fill={`url(#${uid}-noseTipGlow)`}
                opacity={clamp(0.32 * lerp(0.75, 1.35, faceShade) * leftLitT, 0, 0.46).toFixed(3)}
              />
            )}
            {rightLitT > 0.08 && (
              <ellipse
                cx={alaDomeX.toFixed(2)}
                cy={alaDomeY.toFixed(2)}
                rx={alaDomeRx.toFixed(2)}
                ry={alaDomeRy.toFixed(2)}
                transform={`rotate(18 ${alaDomeX.toFixed(2)} ${alaDomeY.toFixed(2)})`}
                fill={`url(#${uid}-noseTipGlow)`}
                opacity={clamp(0.32 * lerp(0.75, 1.35, faceShade) * rightLitT, 0, 0.46).toFixed(3)}
              />
            )}
          </g>
          {/* Delicate curved alar wing contours wrapping smoothly around the rounded fleshy cushion into the nostril sill */}
          <path
            d={`M ${(-outerX * 0.87).toFixed(2)},${(yLift + 0.92).toFixed(2)} C ${(-wingPeakX - 0.25).toFixed(2)},${(yLift - archLift * 0.72).toFixed(2)}, ${(-wingUpperX - 0.35).toFixed(2)},${(yLift - archLift * 2.02).toFixed(2)}, ${(-wingJoinX).toFixed(2)},${(yLift - archLift * 1.24).toFixed(2)}`}
            stroke={`rgba(64, 31, 19, ${wingAlphaLMod})`}
            strokeWidth={wingStroke.toFixed(2)}
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={`M ${(outerX * 0.87).toFixed(2)},${(yLift + 0.92).toFixed(2)} C ${(wingPeakX + 0.25).toFixed(2)},${(yLift - archLift * 0.72).toFixed(2)}, ${(wingUpperX + 0.35).toFixed(2)},${(yLift - archLift * 2.02).toFixed(2)}, ${(wingJoinX).toFixed(2)},${(yLift - archLift * 1.24).toFixed(2)}`}
            stroke={`rgba(64, 31, 19, ${wingAlphaRMod})`}
            strokeWidth={Math.max(1.0, wingStroke - 0.12).toFixed(2)}
            strokeLinecap="round"
            fill="none"
          />
          {/* Organic comma/teardrop nostril openings nestled cleanly under each sculpted alar cushion */}
          <path
            d={`M ${(-holeOuterX).toFixed(2)},${(yLift + 0.15).toFixed(2)} C ${(-holeMidOutX).toFixed(2)},${(yLift - archLift * 1.12).toFixed(2)}, ${(-holeMidInX).toFixed(2)},${(yLift - archLift * 1.02).toFixed(2)}, ${(-innerX).toFixed(2)},${(yLift + bottomDip * 0.45).toFixed(2)} C ${(-holeMidInX).toFixed(2)},${(yLift + bottomDip * 0.95).toFixed(2)}, ${(-holeMidOutX * 0.98).toFixed(2)},${(yLift + bottomDip * 0.88).toFixed(2)}, ${(-holeOuterX).toFixed(2)},${(yLift + 0.15).toFixed(2)} Z`}
            fill={`rgba(46, 20, 13, ${holeOpacity.toFixed(3)})`}
          />
          <path
            d={`M ${(holeOuterX).toFixed(2)},${(yLift + 0.15).toFixed(2)} C ${(holeMidOutX).toFixed(2)},${(yLift - archLift * 1.12).toFixed(2)}, ${(holeMidInX).toFixed(2)},${(yLift - archLift * 1.02).toFixed(2)}, ${(innerX).toFixed(2)},${(yLift + bottomDip * 0.45).toFixed(2)} C ${(holeMidInX).toFixed(2)},${(yLift + bottomDip * 0.95).toFixed(2)}, ${(holeMidOutX * 0.98).toFixed(2)},${(yLift + bottomDip * 0.88).toFixed(2)}, ${(holeOuterX).toFixed(2)},${(yLift + 0.15).toFixed(2)} Z`}
            fill={`rgba(46, 20, 13, ${holeOpacity.toFixed(3)})`}
          />
          {/* Soft continuous columella underside cradle linking the two nostrils cleanly beneath the tip lobule */}
          <path
            d={`M ${(-innerX * 0.95).toFixed(2)},${(yLift + bottomDip * 0.55).toFixed(2)} Q 0,${(colDipY + 0.35).toFixed(2)}, ${(innerX * 0.95).toFixed(2)},${(yLift + bottomDip * 0.55).toFixed(2)}`}
            stroke={`rgba(56, 25, 16, ${colRimAlpha})`}
            strokeWidth="1.25"
            strokeLinecap="round"
            fill="none"
          />
          {/* Delicate warm reflected sheen along the fleshy upper nostril rim bridging tip & alar volume */}
          {leftLitT > 0.08 && (
            <path
              d={`M ${(-holeOuterX * 0.92).toFixed(2)},${(yLift - archLift * 0.55).toFixed(2)} Q ${(-holeMidOutX).toFixed(2)},${(yLift - archLift * 1.42).toFixed(2)}, ${(-innerX * 1.15).toFixed(2)},${(yLift - archLift * 0.42).toFixed(2)}`}
              stroke={`rgba(255, 246, 238, ${clamp(parseFloat(h(0.14)) * lerp(0.35, 1.15, leftLitT), 0, 0.24).toFixed(3)})`}
              strokeWidth="1.0"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {rightLitT > 0.08 && (
            <path
              d={`M ${(holeOuterX * 0.92).toFixed(2)},${(yLift - archLift * 0.55).toFixed(2)} Q ${(holeMidOutX).toFixed(2)},${(yLift - archLift * 1.42).toFixed(2)}, ${(innerX * 1.15).toFixed(2)},${(yLift - archLift * 0.42).toFixed(2)}`}
              stroke={`rgba(255, 246, 238, ${clamp(parseFloat(h(0.14)) * lerp(0.35, 1.15, rightLitT), 0, 0.24).toFixed(3)})`}
              strokeWidth="1.0"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </g>
      );
    };

    switch (activeNoseShape) {
      case 'button':
        return (
          <g transform="translate(150, 187)">
            <path d="M-2.2,-9 C -2.8,-3, -3.4,1, -4.4,4.2" stroke={`rgba(75, 40, 28, ${s(0.12)})`} strokeWidth="1.7" strokeLinecap="round" fill="none" />
            <path d="M2.2,-9 C 2.8,-3, 3.4,1, 4.4,4.2" stroke={`rgba(75, 40, 28, ${s(0.08)})`} strokeWidth="1.35" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 7.4, innerX: 2.5, baseY: 6.4, archLift: 1.75, bottomDip: 0.72, tipBaseY: 2.8, holeOpacity: 0.36, wingStroke: 1.25 })}
            <ellipse cx="0" cy={3.4 - tw * 0.4} rx="3.5" ry="2.7" fill={`rgba(255, 255, 255, ${h(0.22)})`} />
          </g>
        );

      case 'upturned':
        return (
          <g transform="translate(150, 185)">
            <path d="M-2,-13 C -2.8,-5, -2.4,0, -4.6,4.2" stroke={`rgba(75, 40, 28, ${s(0.13)})`} strokeWidth="1.75" strokeLinecap="round" fill="none" />
            <path d="M2,-13 C 2.8,-5, 2.4,0, 4.6,4.2" stroke={`rgba(75, 40, 28, ${s(0.08)})`} strokeWidth="1.3" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 7.5, innerX: 2.3, baseY: 6.7, archLift: 2.25, bottomDip: 0.88, tipBaseY: 2.2, holeOpacity: 0.40, wingStroke: 1.25 })}
            <ellipse cx="0" cy={2.4 - tw * 0.45} rx="3.1" ry="2.3" fill={`rgba(255, 255, 255, ${h(0.24)})`} />
          </g>
        );

      case 'straight':
        return (
          <g transform="translate(150, 189)">
            <path d="M-2.4,-17 L -3.5,5.0" stroke={`rgba(75, 40, 28, ${s(0.14)})`} strokeWidth="2.0" strokeLinecap="round" fill="none" />
            <path d="M2.4,-17 L 3.5,5.0" stroke={`rgba(75, 40, 28, ${s(0.09)})`} strokeWidth="1.5" strokeLinecap="round" fill="none" />
            <path d="M0,-15 L 0,4.5" stroke={`rgba(255, 255, 255, ${h(0.18)})`} strokeWidth="2.2" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 8.4, innerX: 2.7, baseY: 7.3, archLift: 1.85, bottomDip: 0.78, tipBaseY: 3.6, holeOpacity: 0.40, wingStroke: 1.35 })}
          </g>
        );

      case 'greek':
        // High straight classical bridge starting cleanly from brow line with sculpted side planes
        return (
          <g transform="translate(150, 189)">
            <path d="M-3.0,-24 L -3.2,6.0" stroke={`rgba(70, 36, 24, ${s(0.16)})`} strokeWidth="2.3" strokeLinecap="round" fill="none" />
            <path d="M3.0,-24 L 3.2,6.0" stroke={`rgba(70, 36, 24, ${s(0.10)})`} strokeWidth="1.8" strokeLinecap="round" fill="none" />
            <path d="M0,-23 L 0,5.8" stroke={`rgba(255, 255, 255, ${h(0.22)})`} strokeWidth="2.5" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 8.4, innerX: 2.6, baseY: 7.6, archLift: 1.85, bottomDip: 0.78, tipBaseY: 4.0, holeOpacity: 0.42, wingStroke: 1.35, wingAlphaL: s(0.15), wingAlphaR: s(0.11) })}
          </g>
        );

      case 'italian':
        // Expressive Roman/Mediterranean sculpted bridge with subtle dorsal arch & defined downward-refined tip
        return (
          <g transform="translate(150, 190)">
            <path d="M-2.2,-22 C -4.2,-12, -4.4,-3, -3.4,7.0" stroke={`rgba(68, 34, 22, ${s(0.17)})`} strokeWidth="2.2" strokeLinecap="round" fill="none" />
            <path d="M2.2,-22 C 4.2,-12, 4.4,-3, 3.4,7.0" stroke={`rgba(68, 34, 22, ${s(0.10)})`} strokeWidth="1.65" strokeLinecap="round" fill="none" />
            <ellipse cx="0" cy="-8.5" rx="2.0" ry="5.5" fill={`rgba(255, 255, 255, ${h(0.2)})`} />
            {renderHarmonizedNostrils({ outerX: 8.6, innerX: 2.7, baseY: 8.1, archLift: 1.75, bottomDip: 0.92, tipBaseY: 4.8, holeOpacity: 0.42, wingStroke: 1.4, wingAlphaL: s(0.15), wingAlphaR: s(0.11) })}
            <ellipse cx="0" cy={6.2 - tw * 0.35} rx="2.8" ry="2.3" fill={`rgba(255, 255, 255, ${h(0.17)})`} />
          </g>
        );

      case 'german':
        // Strong structured straight bridge with crisp angular planes & firm sculpted tip
        return (
          <g transform="translate(150, 189)">
            <path d="M-3.6,-21 L -4.5,5.4" stroke={`rgba(68, 34, 22, ${s(0.18)})`} strokeWidth="2.6" strokeLinecap="round" fill="none" />
            <path d="M3.6,-21 L 4.5,5.4" stroke={`rgba(68, 34, 22, ${s(0.11)})`} strokeWidth="1.95" strokeLinecap="round" fill="none" />
            <path d="M0,-19 L 0,5.2" stroke={`rgba(255, 255, 255, ${h(0.19)})`} strokeWidth="3.0" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 10.0, innerX: 3.1, baseY: 7.7, archLift: 1.95, bottomDip: 0.85, tipBaseY: 3.5, holeOpacity: 0.44, wingStroke: 1.45, wingAlphaL: s(0.16), wingAlphaR: s(0.12) })}
          </g>
        );

      case 'latin':
        // Warm expressive curved bridge with softly rounded fuller tip & graceful curved nostrils
        return (
          <g transform="translate(150, 189)">
            <path d="M-2.8,-17 C -3.4,-9, -4.4,-2, -5.4,4.8" stroke={`rgba(70, 36, 24, ${s(0.15)})`} strokeWidth="2.1" strokeLinecap="round" fill="none" />
            <path d="M2.8,-17 C 3.4,-9, 4.4,-2, 5.4,4.8" stroke={`rgba(70, 36, 24, ${s(0.095)})`} strokeWidth="1.55" strokeLinecap="round" fill="none" />
            <path d="M0,-15 C 0,-8, 0,-2, 0,4.0" stroke={`rgba(255, 255, 255, ${h(0.16)})`} strokeWidth="2.2" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 9.8, innerX: 3.1, baseY: 7.5, archLift: 2.05, bottomDip: 0.85, tipBaseY: 3.0, holeOpacity: 0.42, wingStroke: 1.45, wingAlphaL: s(0.16), wingAlphaR: s(0.12) })}
            <ellipse cx="0" cy={5.2 - tw * 0.4} rx="4.2" ry="3.0" fill={`rgba(255, 255, 255, ${h(0.2)})`} />
          </g>
        );

      case 'latin-american':
        // Prominent warm bridge with natural expressive convexity, fuller sculpted tip & natural wings
        return (
          <g transform="translate(150, 190)">
            <path d="M-3.0,-20 C -4.8,-11, -5.2,-2, -6.0,5.4" stroke={`rgba(68, 34, 22, ${s(0.17)})`} strokeWidth="2.35" strokeLinecap="round" fill="none" />
            <path d="M3.0,-20 C 4.8,-11, 5.2,-2, 6.0,5.4" stroke={`rgba(68, 34, 22, ${s(0.11)})`} strokeWidth="1.8" strokeLinecap="round" fill="none" />
            <ellipse cx="0" cy="-7" rx="2.4" ry="6.2" fill={`rgba(255, 255, 255, ${h(0.18)})`} />
            {renderHarmonizedNostrils({ outerX: 10.8, innerX: 3.4, baseY: 7.9, archLift: 2.1, bottomDip: 0.92, tipBaseY: 3.4, holeOpacity: 0.44, wingStroke: 1.55, wingAlphaL: s(0.17), wingAlphaR: s(0.13) })}
            <ellipse cx="0" cy={5.8 - tw * 0.4} rx="4.5" ry="3.2" fill={`rgba(255, 255, 255, ${h(0.19)})`} />
          </g>
        );

      case 'afro':
        // Expressive Black / Afro nose: softer broader bridge, fuller rounded luminous tip, graceful wider curved wings
        return (
          <g transform="translate(150, 189)">
            <path d="M-4.2,-15 C -5.0,-8, -6.2,-1, -7.5,4.4" stroke={`rgba(64, 32, 20, ${s(0.15)})`} strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M4.2,-15 C 5.0,-8, 6.2,-1, 7.5,4.4" stroke={`rgba(64, 32, 20, ${s(0.10)})`} strokeWidth="1.85" strokeLinecap="round" fill="none" />
            <ellipse cx="0" cy="-6" rx="3.0" ry="5.5" fill={`rgba(255, 255, 255, ${h(0.15)})`} />
            {renderHarmonizedNostrils({ outerX: 12.2, innerX: 3.9, baseY: 7.4, archLift: 2.35, bottomDip: 0.95, tipBaseY: 2.3, holeOpacity: 0.46, wingStroke: 1.65, wingAlphaL: s(0.19), wingAlphaR: s(0.15) })}
            <ellipse cx="0" cy={4.6 - tw * 0.4} rx="5.4" ry="3.6" fill={`rgba(255, 255, 255, ${h(0.21)})`} />
          </g>
        );

      case 'wide':
        // Balanced wide nose: medium structured bridge opening into generous rounded nostril wings
        return (
          <g transform="translate(150, 189)">
            <path d="M-3.6,-17 C -4.6,-9, -6.2,-2, -8.3,4.6" stroke={`rgba(64, 32, 20, ${s(0.16)})`} strokeWidth="2.35" strokeLinecap="round" fill="none" />
            <path d="M3.6,-17 C 4.6,-9, 6.2,-2, 8.3,4.6" stroke={`rgba(64, 32, 20, ${s(0.11)})`} strokeWidth="1.8" strokeLinecap="round" fill="none" />
            <ellipse cx="0" cy="-7" rx="2.8" ry="6.2" fill={`rgba(255, 255, 255, ${h(0.16)})`} />
            {renderHarmonizedNostrils({ outerX: 13.4, innerX: 4.1, baseY: 7.6, archLift: 2.55, bottomDip: 0.98, tipBaseY: 2.5, holeOpacity: 0.48, wingStroke: 1.75, wingAlphaL: s(0.20), wingAlphaR: s(0.16) })}
            <ellipse cx="0" cy={4.8 - tw * 0.4} rx="5.5" ry="3.7" fill={`rgba(255, 255, 255, ${h(0.21)})`} />
          </g>
        );

      case 'broad-flared':
        // Expressive flared wide nostrils with prominent curved alae and deep sculpted nostril openings
        return (
          <g transform="translate(150, 189)">
            <path d="M-3.8,-16 C -4.8,-9, -6.6,-2, -9.0,4.5" stroke={`rgba(64, 31, 19, ${s(0.16)})`} strokeWidth="2.35" strokeLinecap="round" fill="none" />
            <path d="M3.8,-16 C 4.8,-9, 6.6,-2, 9.0,4.5" stroke={`rgba(64, 31, 19, ${s(0.11)})`} strokeWidth="1.8" strokeLinecap="round" fill="none" />
            <ellipse cx="0" cy="-6.5" rx="2.9" ry="5.8" fill={`rgba(255, 255, 255, ${h(0.16)})`} />
            {renderHarmonizedNostrils({ outerX: 14.5, innerX: 4.3, baseY: 7.7, archLift: 2.85, bottomDip: 1.15, tipBaseY: 2.2, holeOpacity: 0.50, wingStroke: 1.85, wingAlphaL: s(0.22), wingAlphaR: s(0.18) })}
            <ellipse cx="0" cy={4.6 - tw * 0.4} rx="5.8" ry="3.8" fill={`rgba(255, 255, 255, ${h(0.22)})`} />
          </g>
        );

      case 'nubian':
        // Sculpted longer bridge flaring cleanly into wide graceful wings & full rounded lower tip
        return (
          <g transform="translate(150, 190)">
            <path d="M-3.1,-20 C -4.0,-11, -5.8,-2, -8.4,5.2" stroke={`rgba(64, 32, 20, ${s(0.17)})`} strokeWidth="2.35" strokeLinecap="round" fill="none" />
            <path d="M3.1,-20 C 4.0,-11, 5.8,-2, 8.4,5.2" stroke={`rgba(64, 32, 20, ${s(0.11)})`} strokeWidth="1.8" strokeLinecap="round" fill="none" />
            <path d="M0,-18 L 0,4.5" stroke={`rgba(255, 255, 255, ${h(0.19)})`} strokeWidth="2.6" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 14.0, innerX: 4.3, baseY: 8.1, archLift: 2.65, bottomDip: 1.05, tipBaseY: 3.1, holeOpacity: 0.49, wingStroke: 1.8, wingAlphaL: s(0.21), wingAlphaR: s(0.17) })}
            <ellipse cx="0" cy={5.6 - tw * 0.4} rx="5.4" ry="3.7" fill={`rgba(255, 255, 255, ${h(0.21)})`} />
          </g>
        );

      case 'wide-flat':
        // Soft broad low-bridge nose with wide full rounded tip and generous horizontal nostril span
        return (
          <g transform="translate(150, 189)">
            <path d="M-4.8,-13 C -5.8,-7, -7.4,-1, -9.4,4.2" stroke={`rgba(64, 32, 20, ${s(0.14)})`} strokeWidth="2.6" strokeLinecap="round" fill="none" />
            <path d="M4.8,-13 C 5.8,-7, 7.4,-1, 9.4,4.2" stroke={`rgba(64, 32, 20, ${s(0.095)})`} strokeWidth="1.95" strokeLinecap="round" fill="none" />
            <ellipse cx="0" cy="-5.2" rx="3.8" ry="5.0" fill={`rgba(255, 255, 255, ${h(0.14)})`} />
            {renderHarmonizedNostrils({ outerX: 15.0, innerX: 4.7, baseY: 7.3, archLift: 2.65, bottomDip: 1.08, tipBaseY: 2.1, holeOpacity: 0.49, wingStroke: 1.8, wingAlphaL: s(0.21), wingAlphaR: s(0.17) })}
            <ellipse cx="0" cy={4.2 - tw * 0.4} rx="6.4" ry="3.8" fill={`rgba(255, 255, 255, ${h(0.21)})`} />
          </g>
        );

      case 'aquiline':
        return (
          <g transform="translate(150, 190)">
            <path d="M-1.8,-19 C -2.6,-10, -3.2,-1, -2.8,6.6" stroke={`rgba(75, 40, 28, ${s(0.15)})`} strokeWidth="1.9" strokeLinecap="round" fill="none" />
            <path d="M1.8,-19 C 2.6,-10, 3.2,-1, 2.8,6.6" stroke={`rgba(75, 40, 28, ${s(0.085)})`} strokeWidth="1.45" strokeLinecap="round" fill="none" />
            <path d="M0,-17 L 0,6" stroke={`rgba(255, 255, 255, ${h(0.17)})`} strokeWidth="1.7" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 7.6, innerX: 2.5, baseY: 8.0, archLift: 1.65, bottomDip: 0.85, tipBaseY: 4.5, holeOpacity: 0.38, wingStroke: 1.25 })}
          </g>
        );

      case 'defined':
        return (
          <g transform="translate(150, 189)">
            <path d="M-3.5,-16 C -4,-8, -4.5,0, -5.6,6.0" stroke={`rgba(70, 36, 24, ${s(0.16)})`} strokeWidth="2.35" strokeLinecap="round" fill="none" />
            <path d="M3.5,-16 C 4,-8, 4.5,0, 5.6,6.0" stroke={`rgba(70, 36, 24, ${s(0.095)})`} strokeWidth="1.8" strokeLinecap="round" fill="none" />
            <path d="M0,-14 L 0,5.5" stroke={`rgba(255, 255, 255, ${h(0.15)})`} strokeWidth="2.6" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 10.2, innerX: 3.3, baseY: 7.3, archLift: 2.0, bottomDip: 0.84, tipBaseY: 3.2, holeOpacity: 0.44, wingStroke: 1.4 })}
          </g>
        );

      case 'delicate':
      default:
        return (
          <g transform="translate(150, 188)">
            <path d="M-1.9,-14 C -2.2,-6, -2.6,0, -3.5,4.8" stroke={`rgba(75, 40, 28, ${s(0.115)})`} strokeWidth="1.65" strokeLinecap="round" fill="none" />
            <path d="M1.9,-14 C 2.2,-6, 2.6,0, 3.5,4.8" stroke={`rgba(75, 40, 28, ${s(0.07)})`} strokeWidth="1.2" strokeLinecap="round" fill="none" />
            <path d="M0,-12 L 0,3.2" stroke={`rgba(255, 255, 255, ${h(0.16)})`} strokeWidth="1.8" strokeLinecap="round" fill="none" />
            {renderHarmonizedNostrils({ outerX: 7.2, innerX: 2.4, baseY: 6.9, archLift: 1.65, bottomDip: 0.72, tipBaseY: 3.3, holeOpacity: 0.36, wingStroke: 1.2 })}
            <ellipse cx="0" cy={4.6 - tw * 0.35} rx="2.6" ry="2.0" fill={`rgba(255, 255, 255, ${h(0.19)})`} />
          </g>
        );
    }
  };

  // Dedicated luminous nose tip + harmonized alar skin specular highlights tracking the active 3D light direction & head pose
  const wideNostrilFactor = clamp((activeNoseSpec.wingW - 9.0) / 6.0, 0, 1.45);

  const renderNoseTipSpecular = () => {
    const pr = activeNoseSpec;
    const tw = noseTwitchOffset;
    const glossFactor = (isMale ? 0.72 : 1.0) * clamp(lerp(0.62, 1.12, (localLz + 0.4) / 1.3), 0.45, 1.12);
    const tipCx = localLx * 1.65 + sinY * 0.85;
    const tipCy = pr.tipY - 0.1 - tw * 0.42 + localLy * 1.55 - sinP * 0.8;
    const primaryCx = tipCx + localLx * 0.65;
    const primaryCy = tipCy + localLy * 0.72;
    const alarGlowY = pr.tipY + 1.28 - tw * 0.32 + localLy * 0.78;
    const alarOffsetX = pr.wingW * 0.76;
    // Continuous skin sheen across both sculpted alar cushions (gentle on narrow noses, richer on wide nostrils), strictly obeying light direction
    const alarSheenBase = clamp(0.22 + wideNostrilFactor * 0.44, 0.22, 0.78);

    return (
      <g transform={`translate(150, ${pr.baseY})`}>
        {/* Soft warm dewy sheen pooling across the lit facet of the nasal tip lobule */}
        <ellipse
          cx={tipCx.toFixed(2)}
          cy={tipCy.toFixed(2)}
          rx={Math.max(2.9, pr.tipCurve * 1.08).toFixed(2)}
          ry={Math.max(2.2, pr.tipCurve * 0.80).toFixed(2)}
          fill={`url(#${uid}-noseTipGlow)`}
          opacity={clamp(0.88 * glossFactor, 0.25, 0.92).toFixed(3)}
        />
        {/* Crisp primary specular highlight spot aligned to the chosen light orientation */}
        <ellipse
          cx={primaryCx.toFixed(2)}
          cy={primaryCy.toFixed(2)}
          rx={Math.max(1.35, pr.tipCurve * 0.43).toFixed(2)}
          ry={Math.max(0.88, pr.tipCurve * 0.28).toFixed(2)}
          transform={`rotate(${(localLx * 16).toFixed(1)} ${primaryCx.toFixed(2)} ${primaryCy.toFixed(2)})`}
          fill="#FFFFFF"
          opacity={clamp(0.74 * glossFactor, 0.24, 0.82).toFixed(3)}
        />
        {/* Tiny micro-catchlight sparkle on the brightest dome peak */}
        <circle
          cx={(primaryCx + localLx * 0.45).toFixed(2)}
          cy={(primaryCy + localLy * 0.35).toFixed(2)}
          r={Math.max(0.55, pr.tipCurve * 0.165).toFixed(2)}
          fill="#FFFFFF"
          opacity={clamp(0.92 * glossFactor, 0.30, 0.96).toFixed(3)}
        />
        {/* Delicate secondary balance glint */}
        <ellipse
          cx={(tipCx - localLx * pr.tipCurve * 0.38).toFixed(2)}
          cy={(tipCy + 0.18).toFixed(2)}
          rx={Math.max(0.65, pr.tipCurve * 0.20).toFixed(2)}
          ry={Math.max(0.45, pr.tipCurve * 0.14).toFixed(2)}
          fill="#FFFFFF"
          opacity={clamp(0.36 * glossFactor, 0.10, 0.44).toFixed(3)}
        />
        {/* Harmonized alar wing volume dome reflections sitting on the convex pillow crown of each nostril wing */}
        {leftLitT > 0.10 && (
          <ellipse
            cx={(-alarOffsetX + localLx * 0.42).toFixed(2)}
            cy={alarGlowY.toFixed(2)}
            rx={(1.75 + wideNostrilFactor * 1.45).toFixed(2)}
            ry={(1.32 + wideNostrilFactor * 0.92).toFixed(2)}
            transform={`rotate(-20 ${(-alarOffsetX).toFixed(2)} ${alarGlowY.toFixed(2)})`}
            fill={`url(#${uid}-noseTipGlow)`}
            opacity={clamp(alarSheenBase * glossFactor * leftLitT * 1.12, 0, 0.78).toFixed(3)}
          />
        )}
        {rightLitT > 0.10 && (
          <ellipse
            cx={(alarOffsetX + localLx * 0.42).toFixed(2)}
            cy={alarGlowY.toFixed(2)}
            rx={(1.75 + wideNostrilFactor * 1.45).toFixed(2)}
            ry={(1.32 + wideNostrilFactor * 0.92).toFixed(2)}
            transform={`rotate(20 ${alarOffsetX.toFixed(2)} ${alarGlowY.toFixed(2)})`}
            fill={`url(#${uid}-noseTipGlow)`}
            opacity={clamp(alarSheenBase * glossFactor * rightLitT * 1.12, 0, 0.78).toFixed(3)}
          />
        )}
        {/* Delicate convex micro-catchlight on the sculpted alar cushion peak (soft on slim noses, brighter on wide nostrils) */}
        {leftLitT > 0.16 && (
          <ellipse
            cx={(-alarOffsetX - 0.18 + localLx * 0.42).toFixed(2)}
            cy={(alarGlowY - 0.42).toFixed(2)}
            rx={(0.72 + wideNostrilFactor * 0.62).toFixed(2)}
            ry={(0.42 + wideNostrilFactor * 0.36).toFixed(2)}
            transform={`rotate(-24 ${(-alarOffsetX).toFixed(2)} ${(alarGlowY - 0.42).toFixed(2)})`}
            fill="#FFFFFF"
            opacity={clamp((0.16 + wideNostrilFactor * 0.34) * glossFactor * leftLitT * 1.08, 0, 0.56).toFixed(3)}
          />
        )}
        {rightLitT > 0.16 && (
          <ellipse
            cx={(alarOffsetX + 0.18 + localLx * 0.42).toFixed(2)}
            cy={(alarGlowY - 0.42).toFixed(2)}
            rx={(0.72 + wideNostrilFactor * 0.62).toFixed(2)}
            ry={(0.42 + wideNostrilFactor * 0.36).toFixed(2)}
            transform={`rotate(24 ${alarOffsetX.toFixed(2)} ${(alarGlowY - 0.42).toFixed(2)})`}
            fill="#FFFFFF"
            opacity={clamp((0.16 + wideNostrilFactor * 0.34) * glossFactor * rightLitT * 1.08, 0, 0.56).toFixed(3)}
          />
        )}
      </g>
    );
  };

  // Sculpted 3D volumetric nose relief geometry projecting the FULL anatomical bridge contour from eye height (nasion) to tip, side wall & wing
  const noseReliefData = (() => {
    const reliefAlpha = smoothstep(0.025, 0.26, yawTurnT);
    if (reliefAlpha <= 0.005) return null;

    const tw = noseTwitchOffset;
    const s = (base: number) => clamp(base * lerp(0.75, 1.62, faceShade), 0.03, 0.66).toFixed(3);
    const h = (base: number) => clamp(base * lerp(0.78, 1.42, faceShade), 0.06, 0.50).toFixed(3);

    const pr = activeNoseSpec;
    const p = sinY * pr.projection; // Signed 3D forward protrusion of nose tip

    // Anchor the nasal root right at pitched eye level so the ENTIRE nose bridge projects cleanly in 3D across both yaw & pitch
    const rootY = (150 + eyePitchShiftY) - (pr.baseY + nosePitchShiftY);
    const rootX = (faceSurfaceShiftX - noseYawShiftX) * 0.62 + yawDir * 1.4 * yawTurnT;
    const tipX = p;
    const tipY = pr.tipY - tw * 0.4 - sinP * 6.5;
    const colX = p * 0.34;
    const colY = pr.underY - tw * 0.2 - sinP * 1.8;

    // Anatomical nasal bone (upper third) & cartilaginous mid-bridge projecting smoothly forward along the full dorsal slope
    const upperBridgeY = lerp(rootY, tipY, 0.34);
    const upperBridgeX = lerp(rootX, tipX, 0.42) + yawDir * (1.8 + Math.max(0, pr.bridgeArch) * 0.45) * yawTurnT;
    const midY = lerp(rootY, tipY, 0.68);
    const midX = lerp(rootX, tipX, 0.76) + yawDir * (1.3 + pr.bridgeArch * 0.9) * yawTurnT;

    // Full-length dorsal contour curve sweeping smoothly from eye-height nasion -> nasal bone -> mid-bridge -> protruding tip -> columella
    const dorsalOutlinePath = `
      M ${rootX.toFixed(2)},${rootY.toFixed(2)}
      C ${lerp(rootX, upperBridgeX, 0.62).toFixed(2)},${lerp(rootY, upperBridgeY, 0.56).toFixed(2)},
        ${upperBridgeX.toFixed(2)},${upperBridgeY.toFixed(2)},
        ${midX.toFixed(2)},${midY.toFixed(2)}
      C ${lerp(midX, tipX, 0.55).toFixed(2)},${lerp(midY, tipY, 0.52).toFixed(2)},
        ${(tipX - yawDir * 0.4).toFixed(2)},${(tipY - pr.tipCurve * 0.42).toFixed(2)},
        ${tipX.toFixed(2)},${(tipY - pr.tipCurve * 0.14).toFixed(2)}
      C ${(tipX + yawDir * pr.tipCurve * 0.94).toFixed(2)},${(tipY + pr.tipCurve * 0.40).toFixed(2)},
        ${(tipX + yawDir * pr.tipCurve * 0.44).toFixed(2)},${(colY - 0.30).toFixed(2)},
        ${colX.toFixed(2)},${colY.toFixed(2)}`;

    // Solid skin-colored 3D nasal pyramid extending from eye-level nasion down to the wing & tip (broader alar mass when nostrils are wide)
    const wingMassMult = 0.74 + wideNostrilFactor * 0.24;
    const nearRootWallX = rootX - yawDir * (pr.bridgeHalfW * 1.15);
    const nearUpperWallX = lerp(nearRootWallX, -yawDir * (pr.bridgeHalfW * 1.38), 0.55);
    const nearMidWallX = -yawDir * (pr.bridgeHalfW * (1.48 + wideNostrilFactor * 0.18));
    const noseVolumePath = `
      ${dorsalOutlinePath}
      C ${(-yawDir * (3.0 + wideNostrilFactor * 2.2)).toFixed(2)},${(colY - 0.4).toFixed(2)},
        ${(-yawDir * (pr.wingW * wingMassMult)).toFixed(2)},${(tipY + 1.9).toFixed(2)},
        ${nearMidWallX.toFixed(2)},${midY.toFixed(2)}
      C ${nearUpperWallX.toFixed(2)},${upperBridgeY.toFixed(2)},
        ${nearRootWallX.toFixed(2)},${(rootY + 3.5).toFixed(2)},
        ${rootX.toFixed(2)},${rootY.toFixed(2)}
      Z`;

    // Sculpted underside base plane (between protruding tip and columella/upper lip) for strong 3D lift
    const noseUndersidePath = `
      M ${(tipX + yawDir * pr.tipCurve * 0.35).toFixed(2)},${(tipY + pr.tipCurve * 0.44).toFixed(2)}
      C ${(tipX + yawDir * pr.tipCurve * 0.12).toFixed(2)},${(colY - 0.1).toFixed(2)},
        ${(colX + yawDir * 0.85).toFixed(2)},${(colY + 0.45).toFixed(2)},
        ${(-yawDir * (pr.wingW * (0.64 + wideNostrilFactor * 0.16))).toFixed(2)},${(colY - 1.2).toFixed(2)}
      C ${(-yawDir * (pr.wingW * 0.2)).toFixed(2)},${(tipY + pr.tipCurve * 0.85).toFixed(2)},
        ${(tipX * 0.48).toFixed(2)},${(tipY + pr.tipCurve * 0.55).toFixed(2)},
        ${(tipX + yawDir * pr.tipCurve * 0.35).toFixed(2)},${(tipY + pr.tipCurve * 0.44).toFixed(2)}
      Z`;

    // Full-length projected shadow cast by the protruding nasal bridge & tip away from the active 3D light vector
    const shadowCastX = -localLx * 7.2 + yawDir * 2.2;
    const shadowCastY = -localLy * 4.8 + 1.8;
    const noseCastShadowPath = `
      M ${(rootX + shadowCastX * 0.16).toFixed(2)},${(rootY + 2.2 + shadowCastY * 0.22).toFixed(2)}
      C ${(upperBridgeX + shadowCastX * 0.52).toFixed(2)},${(upperBridgeY + shadowCastY * 0.48).toFixed(2)},
        ${(midX + shadowCastX * 0.72).toFixed(2)},${(midY + shadowCastY * 0.62).toFixed(2)},
        ${(tipX + shadowCastX * 0.95).toFixed(2)},${(tipY + shadowCastY * 0.86).toFixed(2)}
      C ${(tipX + shadowCastX * 0.66).toFixed(2)},${(colY + shadowCastY * 0.75).toFixed(2)},
        ${(colX + shadowCastX * 0.72).toFixed(2)},${(colY + 3.2 + Math.max(-2.5, shadowCastY * 0.95)).toFixed(2)},
        ${(-yawDir * 3.8 + shadowCastX * 0.18).toFixed(2)},${(colY + 2.6 + Math.max(-2.0, shadowCastY * 0.45)).toFixed(2)}
      L ${(-yawDir * 4.4).toFixed(2)},${(colY - 0.8).toFixed(2)}
      C ${(rootX - yawDir * 1.2).toFixed(2)},${midY.toFixed(2)},
        ${(rootX - yawDir * 0.4).toFixed(2)},${upperBridgeY.toFixed(2)},
        ${(rootX + shadowCastX * 0.16).toFixed(2)},${(rootY + 2.2 + shadowCastY * 0.22).toFixed(2)}
      Z`;

    // Luminous full-length dorsal highlight gliding along the entire projecting bridge ridge from eye height to tip
    const dorsalHighlightPath = `
      M ${lerp(rootX, nearRootWallX, 0.25).toFixed(2)},${(rootY + 4.5).toFixed(2)}
      C ${lerp(upperBridgeX, nearUpperWallX, 0.26).toFixed(2)},${upperBridgeY.toFixed(2)},
        ${lerp(midX, nearMidWallX, 0.24).toFixed(2)},${midY.toFixed(2)},
        ${(tipX * 0.86).toFixed(2)},${(tipY + 0.2).toFixed(2)}`;

    // Full-length camera-facing lateral nasal wall shading ribbon defining the 3D side plane of the whole nose
    const nearBridgePlanePath = `
      M ${lerp(rootX, nearRootWallX, 0.78).toFixed(2)},${(rootY + 2.5).toFixed(2)}
      C ${lerp(upperBridgeX, nearUpperWallX, 0.82).toFixed(2)},${upperBridgeY.toFixed(2)},
        ${lerp(midX, nearMidWallX, 0.84).toFixed(2)},${midY.toFixed(2)},
        ${(-yawDir * (pr.wingW * (0.48 + wideNostrilFactor * 0.12))).toFixed(2)},${(tipY + 1.6).toFixed(2)}`;

    // Sculpted near alar wing volume, supra-alar dimple & teardrop nostril opening harmonized tightly with the protruding nose tip lobule
    const wingOuterX = -yawDir * (pr.wingW * (0.85 + wideNostrilFactor * 0.15));
    const wingBulgeX = wingOuterX - yawDir * (2.15 * nostrilScaleX + wideNostrilFactor * 1.25);
    const wingTopX = lerp(tipX * 0.24, -yawDir * (pr.wingW * (0.34 + wideNostrilFactor * 0.08)), 0.76);
    const alarBaseY = colY - 1.10;
    const alarCrownY = lerp(tipY + 0.45, alarBaseY, 0.30);
    const nostrilLift = (2.85 + wideNostrilFactor * 0.95) * nostrilOpenScaleY;
    const nostrilBackX = wingOuterX + yawDir * (1.28 + wideNostrilFactor * 0.34);
    const nostrilFrontX = lerp(colX, tipX, 0.24) - yawDir * 0.62;
    const nearWingCreasePath = `M ${(wingOuterX + yawDir * 0.52).toFixed(2)},${(alarBaseY + 0.35).toFixed(2)} C ${wingBulgeX.toFixed(2)},${(alarCrownY + 0.92).toFixed(2)}, ${(wingOuterX - yawDir * (0.45 + wideNostrilFactor * 0.62)).toFixed(2)},${(tipY - 0.78 - wideNostrilFactor * 0.38).toFixed(2)}, ${wingTopX.toFixed(2)},${(tipY + 0.48).toFixed(2)}`;
    // Closed fleshy 3D alar cushion wrapping gracefully from the supra-alar tuck around the convex wing belly down over the nostril rim
    const nearAlarVolumePath = `
      M ${(wingOuterX + yawDir * 0.52).toFixed(2)},${(alarBaseY + 0.35).toFixed(2)}
      C ${wingBulgeX.toFixed(2)},${(alarCrownY + 0.92).toFixed(2)},
        ${(wingOuterX - yawDir * (0.45 + wideNostrilFactor * 0.62)).toFixed(2)},${(tipY - 0.78 - wideNostrilFactor * 0.38).toFixed(2)},
        ${wingTopX.toFixed(2)},${(tipY + 0.48).toFixed(2)}
      C ${lerp(wingTopX, tipX * 0.58, 0.55).toFixed(2)},${(tipY + pr.tipCurve * 0.28).toFixed(2)},
        ${lerp(nostrilFrontX, nostrilBackX, 0.48).toFixed(2)},${(alarBaseY - nostrilLift * 0.85).toFixed(2)},
        ${nostrilBackX.toFixed(2)},${(alarBaseY - 0.08).toFixed(2)}
      C ${(wingOuterX + yawDir * 0.92).toFixed(2)},${(alarBaseY + 0.32).toFixed(2)},
        ${(wingOuterX + yawDir * 0.72).toFixed(2)},${(alarBaseY + 0.42).toFixed(2)},
        ${(wingOuterX + yawDir * 0.52).toFixed(2)},${(alarBaseY + 0.35).toFixed(2)} Z`;
    // Soft anatomical supra-alar dimple gently separating the rounded nose tip lobule from the fleshy alar cushion
    const nearSupraAlarPath = `M ${(wingTopX + yawDir * 0.45).toFixed(2)},${(tipY + 0.42).toFixed(2)} Q ${lerp(wingTopX, nostrilFrontX, 0.42).toFixed(2)},${(tipY + 1.65).toFixed(2)}, ${lerp(wingTopX, nostrilFrontX, 0.18).toFixed(2)},${(alarBaseY - nostrilLift * 0.52).toFixed(2)}`;
    // Soft anatomical teardrop nostril aperture tucked along the underside plane between columella and curved alar rim
    const nearNostrilPath = `M ${nostrilBackX.toFixed(2)},${(alarBaseY - 0.12).toFixed(2)} C ${lerp(nostrilBackX, nostrilFrontX, 0.32).toFixed(2)},${(alarBaseY - nostrilLift * 1.02).toFixed(2)}, ${lerp(nostrilBackX, nostrilFrontX, 0.74).toFixed(2)},${(alarBaseY - nostrilLift * 0.88).toFixed(2)}, ${nostrilFrontX.toFixed(2)},${(colY - 0.75).toFixed(2)} C ${lerp(nostrilFrontX, nostrilBackX, 0.36).toFixed(2)},${(colY + 0.15).toFixed(2)}, ${lerp(nostrilFrontX, nostrilBackX, 0.78).toFixed(2)},${(alarBaseY + 0.38).toFixed(2)}, ${nostrilBackX.toFixed(2)},${(alarBaseY - 0.12).toFixed(2)} Z`;
    // Fleshy alar rim highlight arc wrapping smoothly from the rounded tip lobule over the nostril opening into the wing
    const nearAlarRimArcPath = `M ${(tipX * 0.58).toFixed(2)},${(tipY + pr.tipCurve * 0.38).toFixed(2)} Q ${lerp(tipX * 0.35, wingOuterX, 0.48).toFixed(2)},${(alarBaseY - nostrilLift * 0.94).toFixed(2)}, ${(wingOuterX + yawDir * 0.82).toFixed(2)},${(alarBaseY - 0.42).toFixed(2)}`;

    // Rounded 3D skin lobe & specular highlight sweeping across the convex crown of the alar cushion
    const nearWingDomeCx = lerp(wingTopX, wingBulgeX, 0.46);
    const nearWingDomeCy = lerp(tipY + 0.58, alarBaseY - 0.32, 0.44);
    const nearWingDomeRx = 2.55 + wideNostrilFactor * 2.25;
    const nearWingDomeRy = 2.0 + wideNostrilFactor * 1.25;
    const nearWingSpecArcPath = `M ${(wingTopX - yawDir * 0.35).toFixed(2)},${(tipY + 0.82).toFixed(2)} Q ${(wingOuterX - yawDir * (0.35 + wideNostrilFactor * 0.42)).toFixed(2)},${(nearWingDomeCy - 0.62).toFixed(2)} ${(wingOuterX + yawDir * 0.72).toFixed(2)},${(alarBaseY - 0.82).toFixed(2)}`;
    // Subtle far-side peeking nostril lobe tucked closely behind the tip lobule at moderate head turns
    const farWingPeekAlpha = smoothstep(0.06, 0.24, yawTurnT) * (1 - smoothstep(0.46, 0.84, yawTurnT)) * clamp(0.24 + wideNostrilFactor * 0.66, 0.20, 1);
    const farWingPeekCx = tipX + yawDir * (pr.tipCurve * 0.36 + wideNostrilFactor * 1.25);
    const farWingPeekCy = tipY + 2.0;

    return {
      reliefAlpha,
      pr,
      s,
      h,
      tipX,
      tipY,
      colX,
      colY,
      dorsalOutlinePath,
      noseVolumePath,
      noseUndersidePath,
      noseCastShadowPath,
      dorsalHighlightPath,
      nearBridgePlanePath,
      nearWingCreasePath,
      nearAlarVolumePath,
      nearSupraAlarPath,
      nearNostrilPath,
      nearAlarRimArcPath,
      nearWingDomeCx,
      nearWingDomeCy,
      nearWingDomeRx,
      nearWingDomeRy,
      nearWingSpecArcPath,
      farWingPeekAlpha,
      farWingPeekCx,
      farWingPeekCy,
    };
  })();

  const renderNoseCastShadow = () => {
    if (!noseReliefData) return null;
    const { reliefAlpha, pr, s, noseCastShadowPath } = noseReliefData;
    return (
      <g transform={`translate(150, ${pr.baseY})`} opacity={reliefAlpha.toFixed(3)}>
        <path
          d={noseCastShadowPath}
          fill={`rgba(42, 16, 8, ${s(0.38 * yawTurnT * clamp(penumbraStrength, 0.55, 1.2))})`}
        />
      </g>
    );
  };

  const renderNose3DRelief = () => {
    if (!noseReliefData) return null;
    const {
      reliefAlpha,
      pr,
      s,
      h,
      tipX,
      tipY,
      colX,
      colY,
      dorsalOutlinePath,
      noseVolumePath,
      noseUndersidePath,
      dorsalHighlightPath,
      nearBridgePlanePath,
      nearWingCreasePath,
      nearAlarVolumePath,
      nearSupraAlarPath,
      nearNostrilPath,
      nearAlarRimArcPath,
      nearWingDomeCx,
      nearWingDomeCy,
      nearWingDomeRx,
      nearWingDomeRy,
      nearWingSpecArcPath,
      farWingPeekAlpha,
      farWingPeekCx,
      farWingPeekCy,
    } = noseReliefData;

    const undersideShadeMult = clamp(lerp(0.32, 1.42, clamp(0.55 - localLy * 0.65, 0, 1)), 0.24, 1.42);
    // Light-aware cheek-junction & alar-dome modulation:
    // when light strikes the camera-facing nasal wall, skin flows seamlessly into the cheek with ZERO dark wooden seam;
    // when the wing turns into shadow, alar reflections dim realistically!
    const nearWallLitT = yawDir > 0 ? leftLitT : rightLitT;
    const dorsalLitT = yawDir > 0 ? rightLitT : leftLitT;
    const nearWallShadowFactor = clamp(1 - nearWallLitT * 0.96, 0.0, 1);
    const alarSpecOpacity = clamp(
      (0.16 + wideNostrilFactor * 0.62) * yawTurnT * (isMale ? 0.80 : 1.0) * lerp(0.12, 1.15, nearWallLitT),
      0,
      0.88
    );

    return (
      <g transform={`translate(150, ${pr.baseY})`} opacity={reliefAlpha.toFixed(3)}>
        {/* Far-side peeking wide nostril dome tucked organically behind the tip lobule */}
        {farWingPeekAlpha > 0.02 && (
          <g opacity={farWingPeekAlpha.toFixed(3)}>
            <ellipse
              cx={farWingPeekCx.toFixed(2)}
              cy={farWingPeekCy.toFixed(2)}
              rx={(1.9 + wideNostrilFactor * 0.95).toFixed(2)}
              ry={(1.55 + wideNostrilFactor * 0.62).toFixed(2)}
              fill={config.skinColor}
              stroke={`rgba(58, 28, 16, ${s(0.18 * lerp(1.0, 0.45, dorsalLitT))})`}
              strokeWidth="0.7"
            />
            {dorsalLitT > 0.12 && (
              <ellipse
                cx={(farWingPeekCx + yawDir * 0.30).toFixed(2)}
                cy={(farWingPeekCy - 0.45).toFixed(2)}
                rx={(1.15 + wideNostrilFactor * 0.62).toFixed(2)}
                ry={(0.80 + wideNostrilFactor * 0.35).toFixed(2)}
                fill={`url(#${uid}-noseTipGlow)`}
                opacity={(0.65 * dorsalLitT).toFixed(3)}
              />
            )}
          </g>
        )}
        {/* Full-length 3D nose volume whose camera-facing cheek edge dissolves invisibly into the face skin via luminance fade mask */}
        <g mask={`url(#${uid}-noseCheekFadeMask)`}>
          <path d={noseVolumePath} fill={config.skinColor} />
          <path
            d={noseVolumePath}
            fill={`url(#${uid}-noseReliefDir)`}
            opacity={(0.84 * yawTurnT).toFixed(3)}
          />
        </g>
        {/* Rich sculpted underside base plane lifting the tip cleanly above the upper lip */}
        <path
          d={noseUndersidePath}
          fill={
            localLy > 0.35
              ? `rgba(255, 248, 240, ${clamp(localLy * 0.18 * yawTurnT, 0, 0.22).toFixed(3)})`
              : `rgba(50, 22, 12, ${s(0.26 * yawTurnT * undersideShadeMult)})`
          }
        />
        {/* Soft continuous underside columella cradle joining the rounded tip lobule smoothly into the nostril base */}
        <path
          d={`M ${(tipX * 0.90).toFixed(2)},${(tipY + pr.tipCurve * 0.56).toFixed(2)} Q ${(colX + yawDir * 0.75).toFixed(2)},${(colY + 0.85).toFixed(2)}, ${(-yawDir * 3.0).toFixed(2)},${(colY - 0.8).toFixed(2)}`}
          stroke={`rgba(48, 20, 11, ${s(0.26 * yawTurnT)})`}
          strokeWidth="2.0"
          strokeLinecap="round"
          fill="none"
        />
        {/* Lateral nasal wall shading ribbon: appears ONLY when that side is in shadow — vanishes completely on the lit side so the skin flows seamlessly into the cheek */}
        {nearWallShadowFactor > 0.06 && (
          <path
            d={nearBridgePlanePath}
            stroke={`rgba(62, 28, 17, ${s(0.16 * yawTurnT * nearWallShadowFactor)})`}
            strokeWidth="5.4"
            strokeLinecap="round"
            fill="none"
          />
        )}
        {/* Soft feathered dorsal contour shadow backing the projecting bridge (gentler on lit ridge for organic living skin) */}
        <path
          d={dorsalOutlinePath}
          stroke={`rgba(58, 26, 15, ${s(0.14 * yawTurnT * lerp(1.0, 0.42, dorsalLitT))})`}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {/* Delicate painterly 3D tip & bridge silhouette edge (light-modulated so it never looks hard or wooden) */}
        <path
          d={dorsalOutlinePath}
          stroke={`rgba(62, 30, 18, ${s(0.26 * yawTurnT * lerp(1.0, 0.44, dorsalLitT))})`}
          strokeWidth="1.05"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        {/* Luminous full-bridge dorsal ridge & protruding tip specular highlight */}
        <path
          d={dorsalHighlightPath}
          stroke={`rgba(255, 250, 244, ${h(0.26 * yawTurnT * lerp(0.35, 1.05, Math.max(nearWallLitT, dorsalLitT)))})`}
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
        />
        <ellipse
          cx={(tipX * 0.85).toFixed(2)}
          cy={(tipY + 0.15).toFixed(2)}
          rx={Math.max(2.7, pr.tipCurve * 0.98).toFixed(2)}
          ry={Math.max(2.1, pr.tipCurve * 0.74).toFixed(2)}
          fill={`url(#${uid}-noseTipGlow)`}
          opacity={(clamp((isMale ? 0.68 : 0.90) * yawTurnT * lerp(0.38, 1.05, Math.max(nearWallLitT, dorsalLitT)), 0.08, 0.92)).toFixed(3)}
        />
        <ellipse
          cx={(tipX * 0.88 - yawDir * 0.32).toFixed(2)}
          cy={(tipY - 0.42).toFixed(2)}
          rx={Math.max(1.32, pr.tipCurve * 0.42).toFixed(2)}
          ry={Math.max(0.86, pr.tipCurve * 0.27).toFixed(2)}
          transform={`rotate(${(yawDir * 16).toFixed(1)} ${(tipX * 0.88 - yawDir * 0.32).toFixed(2)} ${(tipY - 0.42).toFixed(2)})`}
          fill="#FFFFFF"
          opacity={(clamp((isMale ? 0.52 : 0.74) * yawTurnT * lerp(0.32, 1.05, Math.max(nearWallLitT, dorsalLitT)), 0.06, 0.80)).toFixed(3)}
        />
        <circle
          cx={(tipX * 0.92 - yawDir * 0.52).toFixed(2)}
          cy={(tipY - 0.72).toFixed(2)}
          r={Math.max(0.55, pr.tipCurve * 0.165).toFixed(2)}
          fill="#FFFFFF"
          opacity={(clamp((isMale ? 0.66 : 0.90) * yawTurnT * lerp(0.32, 1.05, Math.max(nearWallLitT, dorsalLitT)), 0.08, 0.94)).toFixed(3)}
        />
        {/* Sculpted 3D fleshy alar wing volume cushion rising gently above the cheek crease and harmonizing seamlessly with the nose tip */}
        <g>
          {/* Soft feathered cheek-junction shadow tucking the outer convex belly of the ala into the face */}
          <path
            d={nearWingCreasePath}
            stroke={`rgba(56, 26, 15, ${s((0.18 + wideNostrilFactor * 0.08) * yawTurnT * lerp(0.62, 1.08, nearWallShadowFactor))})`}
            strokeWidth={(3.35 + wideNostrilFactor * 0.55).toFixed(2)}
            strokeLinecap="round"
            fill="none"
          />
          {/* Solid skin-colored 3D alar cushion with soft organic feathering */}
          <path
            d={nearAlarVolumePath}
            fill={config.skinColor}
            opacity={(0.88 * yawTurnT).toFixed(3)}
          />
          {/* Directional volumetric form shading rounding the convex 3D alar pillow from light to shadow */}
          <path
            d={nearAlarVolumePath}
            fill={`url(#${uid}-alarFormShade)`}
            opacity={(clamp(lerp(0.60, 0.98, faceShade) * yawTurnT, 0, 0.96)).toFixed(3)}
          />
          {/* Subtle supra-alar dimple gracefully transitioning the rounded tip lobule into the convex alar wing */}
          <path
            d={nearSupraAlarPath}
            stroke={`rgba(58, 27, 16, ${s(0.14 * yawTurnT * lerp(0.55, 1.05, nearWallShadowFactor))})`}
            strokeWidth="1.65"
            strokeLinecap="round"
            fill="none"
          />
        </g>
        {/* 3D harmonized alar wing skin sheen & curved rim light uniting the convex alar cushion smoothly with the rounded tip */}
        {alarSpecOpacity > 0.03 && (
          <g>
            {/* Warm glossy skin reflection pooling seamlessly across the rounded alar cushion crown */}
            <ellipse
              cx={(nearWingDomeCx - yawDir * 0.22).toFixed(2)}
              cy={(nearWingDomeCy - 0.42).toFixed(2)}
              rx={(nearWingDomeRx * 1.04).toFixed(2)}
              ry={(nearWingDomeRy * 0.86).toFixed(2)}
              transform={`rotate(${(-yawDir * 18).toFixed(1)} ${(nearWingDomeCx - yawDir * 0.22).toFixed(2)} ${(nearWingDomeCy - 0.42).toFixed(2)})`}
              fill={`url(#${uid}-noseTipGlow)`}
              opacity={clamp(alarSpecOpacity * 1.12, 0, 0.88).toFixed(3)}
            />
            {/* Delicate fleshy alar rim highlight sweeping from the rounded tip lobule over the nostril opening */}
            <path
              d={nearAlarRimArcPath}
              stroke="#FFF9F2"
              strokeOpacity={clamp((0.18 + wideNostrilFactor * 0.24) * yawTurnT * nearWallLitT, 0, 0.48).toFixed(3)}
              strokeWidth={(1.1 + wideNostrilFactor * 0.35).toFixed(2)}
              strokeLinecap="round"
              fill="none"
            />
            {/* Subtle convex catchlight on the sculpted alar pillow crown (delicate on slim noses, brighter on wide nostrils) */}
            {nearWallLitT > 0.14 && (
              <ellipse
                cx={(nearWingDomeCx - yawDir * (0.35 + wideNostrilFactor * 0.30)).toFixed(2)}
                cy={(nearWingDomeCy - 0.72).toFixed(2)}
                rx={(0.72 + wideNostrilFactor * 0.68).toFixed(2)}
                ry={(0.42 + wideNostrilFactor * 0.34).toFixed(2)}
                transform={`rotate(${(-yawDir * 22).toFixed(1)} ${(nearWingDomeCx - yawDir * (0.35 + wideNostrilFactor * 0.30)).toFixed(2)} ${(nearWingDomeCy - 0.72).toFixed(2)})`}
                fill="#FFFFFF"
                opacity={clamp((0.18 + wideNostrilFactor * 0.48) * yawTurnT * (isMale ? 0.75 : 1.0) * lerp(0.15, 1.1, nearWallLitT), 0, 0.74).toFixed(3)}
              />
            )}
            {wideNostrilFactor > 0.06 && (
              <path
                d={nearWingSpecArcPath}
                stroke="#FFFFFF"
                strokeOpacity={clamp(wideNostrilFactor * 0.52 * yawTurnT * (isMale ? 0.78 : 1.0) * lerp(0.18, 1.1, nearWallLitT), 0, 0.68).toFixed(3)}
                strokeWidth={(1.10 + wideNostrilFactor * 0.80).toFixed(2)}
                strokeLinecap="round"
                fill="none"
              />
            )}
          </g>
        )}
        {/* Delicate crisp alar-facial groove contour defining the outer curve of the sculpted alar cushion */}
        <path
          d={nearWingCreasePath}
          stroke={`rgba(56, 26, 15, ${s((0.25 + wideNostrilFactor * 0.10) * yawTurnT * lerp(0.58, 1.05, nearWallShadowFactor))})`}
          strokeWidth={(1.25 + wideNostrilFactor * 0.30).toFixed(2)}
          strokeLinecap="round"
          fill="none"
        />
        {/* Harmonized teardrop camera-facing nostril aperture nestled cleanly under the fleshy alar rim */}
        <path
          d={nearNostrilPath}
          fill={`rgba(44, 19, 12, ${(0.44 * yawTurnT).toFixed(3)})`}
        />
      </g>
    );
  };

  // Ear shape, size, anatomical helix/antihelix/concha, flare angle (-1..+1) & earring geometry
  const activeEarShape: EarShape = config.earShape ?? 'natural';
  const activeEarSize: EarSize = config.earSize ?? 'medium';
  const activeEarAngle = clamp(config.earAngle ?? 0, -1, 1);
  const activeEarringStyle: EarringStyle = config.earringStyle ?? 'none';
  const earScale = activeEarSize === 'small' ? 0.8 : activeEarSize === 'large' ? 1.22 : 1.0;
  const earAngleScaleX = 1 + activeEarAngle * 0.34;
  const earAngleTiltDeg = activeEarAngle * 11.5; // local negative-X is outward, so negative rotate tilts top outward
  const earPitchScaleY = earScale * (1 - (1 - cosP) * 0.12);

  const earGeometry = (() => {
    switch (activeEarShape) {
      case 'round':
        return {
          outer: "M2,2 C -17,1, -20,34, -3,44 C 2,40, 4,14, 2,2 Z",
          helixRim: "M0.5,6 C -5,2.5, -14.5,4, -16.5,14.5 C -17.8,24, -14,34, -8,39.5",
          scaphaShadow: "M-1.5,9 C -6,6, -12.5,7.5, -13.8,15.5 C -14.6,23.5, -11.5,31.5, -6.5,36",
          antihelix: "M-2.5,13.5 C -7.5,10.5, -10.5,14, -10.5,20 C -10.5,25.5, -8,31, -4.5,33.5",
          antihelixCrus: "M-5.5,13.5 C -7.8,15.5, -9,18, -9.8,20.5",
          conchaFill: "M-1.5,16 C -7,15.5, -9,20, -8.5,25.5 C -8,30, -4.5,32.5, -1.5,31 Z",
          tragus: "M-1,19 C -4.6,20.2, -4.8,25.6, -1.2,27.5",
          antitragus: "M-3.2,32.5 C -5.8,33.2, -7.2,35.2, -5.2,37.2",
          lobeAnchor: [-5.8, 39.2] as [number, number],
          cuffAnchor: [-15.8, 20.5] as [number, number],
        };
      case 'slightly-pointed':
        return {
          outer: "M2,3 C -6,-2, -16,-4, -19,0 C -17,10, -16,32, -3,43 C 2,38, 4,14, 2,3 Z",
          helixRim: "M0.5,6 C -6,1.2, -14,-1, -17.2,2.2 C -15.5,12, -14.5,28, -7.5,38.5",
          scaphaShadow: "M-1.5,8.5 C -6.5,4.2, -12.5,3.2, -14.5,6.8 C -13.2,15, -12,26.5, -6.2,35",
          antihelix: "M-2.5,12.5 C -8,8.5, -11.2,11.5, -11,18.5 C -10.8,25, -8,30.5, -4.2,33",
          antihelixCrus: "M-6,12 C -8.5,14, -9.8,16.8, -10.2,19.5",
          conchaFill: "M-1.5,16 C -7.2,15.2, -9.2,19.8, -8.6,25.2 C -8,29.8, -4.5,32.2, -1.5,30.8 Z",
          tragus: "M-1,19 C -4.8,20.2, -4.8,25.6, -1.2,27.4",
          antitragus: "M-3.2,32.2 C -5.6,33, -7,34.8, -5.2,36.8",
          lobeAnchor: [-5.5, 38.6] as [number, number],
          cuffAnchor: [-15.2, 16.5] as [number, number],
        };
      case 'pointed':
        return {
          outer: "M2,4 C -8,-3, -20,-10, -27,-8 C -23,4, -17,28, -3,43 C 2,38, 4,15, 2,4 Z",
          helixRim: "M0.5,6.5 C -8,0, -18.5,-6.5, -24.5,-5.8 C -20.5,5, -15.5,25.5, -7.5,38.2",
          scaphaShadow: "M-1.5,9 C -9,2.5, -16.5,-2.2, -20.5,-1.2 C -17,8.5, -13,24, -6.5,34.5",
          antihelix: "M-2.5,12 C -9,6.5, -14.5,5.5, -13.5,14 C -12.5,22.5, -8.5,29.5, -4.2,33",
          antihelixCrus: "M-7,10.2 C -10,12.5, -11.5,15.5, -11.8,18.8",
          conchaFill: "M-1.5,16 C -7.4,15.2, -9.4,20, -8.8,25.2 C -8.1,29.8, -4.6,32.2, -1.5,30.8 Z",
          tragus: "M-1,19 C -4.8,20.2, -4.8,25.6, -1.2,27.4",
          antitragus: "M-3.2,32.2 C -5.6,33, -7,34.8, -5.2,36.8",
          lobeAnchor: [-5.5, 38.6] as [number, number],
          cuffAnchor: [-17.5, 12.5] as [number, number],
        };
      case 'natural':
      default:
        return {
          outer: isMale
            ? "M2,0 C -17,3, -18,36, -3,47 C 2,42, 4,14, 2,0 Z"
            : "M2,1 C -15,3, -16,33, -3,43 C 2,38, 4,14, 2,1 Z",
          helixRim: isMale
            ? "M0.8,5 C -5,2.2, -14.2,4.8, -15.6,15.2 C -16.6,25.5, -13.2,36.2, -7.2,42"
            : "M0.6,5.5 C -4.5,2.8, -12.8,5.2, -14,14.5 C -14.8,23.8, -12,33.2, -6.8,38.6",
          scaphaShadow: isMale
            ? "M-1.5,8.5 C -5.8,5.8, -11.8,8.2, -12.8,16.5 C -13.5,24.8, -10.8,33, -5.8,37.8"
            : "M-1.4,8.5 C -5.2,6, -10.8,8.2, -11.6,15.5 C -12.2,23, -9.8,30.5, -5.4,34.8",
          antihelix: isMale
            ? "M-2.2,13.5 C -7.2,10.8, -10.2,14.5, -10.2,21.2 C -10.2,27.5, -7.8,33, -4.2,35.8"
            : "M-2.2,12.8 C -6.6,10.2, -9.4,13.8, -9.4,19.8 C -9.4,25.5, -7.2,30.5, -4,33",
          antihelixCrus: isMale
            ? "M-5.2,13.2 C -7.5,15.4, -8.8,18.2, -9.4,21.2"
            : "M-4.8,12.6 C -6.8,14.6, -8,17.2, -8.6,19.8",
          conchaFill: isMale
            ? "M-1.4,16.5 C -7,15.8, -9,20.8, -8.4,26.8 C -7.8,31.8, -4.4,34.5, -1.4,32.8 Z"
            : "M-1.4,15.8 C -6.4,15.2, -8.2,19.8, -7.8,25 C -7.2,29.5, -4.2,31.8, -1.4,30.4 Z",
          tragus: isMale
            ? "M-1,19.5 C -5,20.8, -5,26.8, -1.2,28.8"
            : "M-1,18.6 C -4.6,19.8, -4.6,25.2, -1.2,27",
          antitragus: isMale
            ? "M-3.2,34.2 C -5.8,35, -7.2,37, -5.2,39.2"
            : "M-3,31.8 C -5.4,32.5, -6.6,34.4, -4.8,36.2",
          lobeAnchor: (isMale ? [-5.8, 41.8] : [-5.2, 38.4]) as [number, number],
          cuffAnchor: (isMale ? [-14.8, 21] : [-13.4, 19.5]) as [number, number],
        };
    }
  })();

  const renderEarEarring = (litT: number) => {
    if (activeEarringStyle === 'none') return null;
    const [lx, ly] = earGeometry.lobeAnchor;
    const [cx, cy] = earGeometry.cuffAnchor;
    const glintOpacity = clamp(0.48 + litT * 0.48, 0.35, 0.98).toFixed(2);
    switch (activeEarringStyle) {
      case 'stud-gold':
        return (
          <g>
            <circle cx={lx + 0.5} cy={ly + 0.8} r="2.6" fill="rgba(35, 16, 6, 0.28)" />
            <circle cx={lx} cy={ly} r="2.45" fill="#D4A237" stroke="#8C6214" strokeWidth="0.45" />
            <circle cx={lx - 0.65} cy={ly - 0.65} r="0.95" fill={`rgba(255, 250, 224, ${glintOpacity})`} />
          </g>
        );
      case 'stud-silver':
        return (
          <g>
            <circle cx={lx + 0.45} cy={ly + 0.75} r="2.55" fill="rgba(25, 28, 36, 0.28)" />
            <circle cx={lx} cy={ly} r="2.4" fill="#D9E2EC" stroke="#64748B" strokeWidth="0.45" />
            <circle cx={lx - 0.6} cy={ly - 0.65} r="1.05" fill={`rgba(255, 255, 255, ${glintOpacity})`} />
          </g>
        );
      case 'pearl':
        return (
          <g>
            <circle cx={lx + 0.6} cy={ly + 0.9} r="3.4" fill="rgba(40, 22, 14, 0.24)" />
            <circle cx={lx} cy={ly + 0.4} r="3.25" fill="#F6EFE6" stroke="#C8B9A6" strokeWidth="0.45" />
            <ellipse cx={lx - 0.9} cy={ly - 0.6} rx="1.15" ry="0.85" fill={`rgba(255, 255, 255, ${glintOpacity})`} />
          </g>
        );
      case 'small-hoop':
        return (
          <g>
            <path
              d={`M ${lx + 1.2},${ly - 0.5} C ${lx + 4.4},${ly + 2.5}, ${lx + 3.2},${ly + 8.8}, ${lx - 0.8},${ly + 9.2} C ${lx - 4.8},${ly + 8.8}, ${lx - 5.2},${ly + 2.2}, ${lx - 1.2},${ly - 0.3}`}
              fill="none"
              stroke="#D9A83E"
              strokeWidth="1.95"
              strokeLinecap="round"
            />
            <path
              d={`M ${lx - 3.3},${ly + 4.8} C ${lx - 3.1},${ly + 7.2}, ${lx - 1.2},${ly + 8.6}, ${lx + 0.8},${ly + 8.3}`}
              fill="none"
              stroke={`rgba(255, 248, 212, ${glintOpacity})`}
              strokeWidth="0.7"
              strokeLinecap="round"
            />
          </g>
        );
      case 'large-hoop':
        return (
          <g>
            <ellipse
              cx={lx - 0.6}
              cy={ly + 9.4}
              rx="6.8"
              ry="9.6"
              fill="none"
              stroke="#D8A73A"
              strokeWidth="1.55"
            />
            <path
              d={`M ${lx - 6.7},${ly + 7.4} C ${lx - 6.8},${ly + 12.8}, ${lx - 4.2},${ly + 17.6}, ${lx - 0.5},${ly + 18.7}`}
              fill="none"
              stroke={`rgba(255, 249, 216, ${glintOpacity})`}
              strokeWidth="0.65"
              strokeLinecap="round"
            />
          </g>
        );
      case 'drop-crystal':
        return (
          <g>
            <circle cx={lx} cy={ly} r="1.45" fill="#CBD5E1" stroke="#64748B" strokeWidth="0.35" />
            <line x1={lx} y1={ly + 1.4} x2={lx - 0.4} y2={ly + 6.2} stroke="#CBD5E1" strokeWidth="0.85" />
            <path
              d={`M ${lx - 0.4},${ly + 5.8} L ${lx - 3.6},${ly + 11.4} L ${lx - 0.4},${ly + 16.4} L ${lx + 2.8},${ly + 11.4} Z`}
              fill="#E0F2FE"
              stroke="#7DD3FC"
              strokeWidth="0.6"
            />
            <path
              d={`M ${lx - 0.4},${ly + 6.6} L ${lx - 2.2},${ly + 11.2} L ${lx - 0.4},${ly + 13.8} Z`}
              fill={`rgba(255, 255, 255, ${glintOpacity})`}
            />
          </g>
        );
      case 'ear-cuff':
        return (
          <g>
            <path
              d={`M ${cx + 2.6},${cy - 2.4} C ${cx - 1.6},${cy - 1.8}, ${cx - 2.2},${cy + 1.6}, ${cx + 2.2},${cy + 2.2}`}
              fill="none"
              stroke="#D8A73A"
              strokeWidth="2.0"
              strokeLinecap="round"
            />
            <path
              d={`M ${cx + 2.8},${cy + 1.4} C ${cx - 1.4},${cy + 2.0}, ${cx - 1.8},${cy + 4.8}, ${cx + 2.4},${cy + 5.4}`}
              fill="none"
              stroke="#E5B94C"
              strokeWidth="1.65"
              strokeLinecap="round"
            />
            <path
              d={`M ${cx - 0.6},${cy - 1.1} C ${cx - 1.2},${cy + 0.1}, ${cx - 0.8},${cy + 1.1}, ${cx + 0.4},${cy + 1.4}`}
              fill="none"
              stroke={`rgba(255, 250, 224, ${glintOpacity})`}
              strokeWidth="0.65"
              strokeLinecap="round"
            />
          </g>
        );
      case 'cross-stud':
        return (
          <g>
            <circle cx={lx} cy={ly} r="1.5" fill="#CBD5E1" stroke="#475569" strokeWidth="0.4" />
            <line x1={lx} y1={ly + 1.3} x2={lx} y2={ly + 11.4} stroke="#E2E8F0" strokeWidth="1.6" strokeLinecap="round" />
            <line x1={lx - 3.3} y1={ly + 5.2} x2={lx + 3.3} y2={ly + 5.2} stroke="#E2E8F0" strokeWidth="1.6" strokeLinecap="round" />
            <line x1={lx - 0.35} y1={ly + 2.0} x2={lx - 0.35} y2={ly + 10.6} stroke={`rgba(255,255,255,${glintOpacity})`} strokeWidth="0.5" />
          </g>
        );
      default:
        return null;
    }
  };

  const activeClothingStyle: ClothingStyle = config.clothingStyle ?? 'tshirt';
  const activeClothingPattern: ClothingPattern = config.clothingPattern ?? 'solid';
  const activeClothingAccessory: ClothingAccessory = config.clothingAccessory ?? 'none';
  const activeShirtSecondaryColor = config.shirtSecondaryColor ?? '#F1F5F9';
  const activeBodyType: BodyType = config.bodyType ?? (isMale ? 'balanced' : 'sculptural');
  const activeBustSize = config.bustSize ?? (isMale ? 0 : 0.35);
  const activeBustSeparation = config.bustSeparation ?? (isMale ? 0.2 : 0.25);
  const activeShoulderWidth = config.shoulderWidth ?? 0;
  const activeArmMuscularity = config.armMuscularity ?? 0;
  const activeTrapeziusSize = config.trapeziusSize ?? 0;
  const activeBodyPose: BodyPose = config.bodyPose ?? 'relaxed';
  const torsoNeckShiftX = Math.sin((clamp(torsoYaw, -34, 34) * Math.PI) / 180) * 3.5;

  // Pointed ears, flared ears, or earrings peek gracefully even with fuller hairstyles
  const isPointedEar = activeEarShape === 'pointed' || activeEarShape === 'slightly-pointed';
  const showEars =
    isPointedEar ||
    activeEarringStyle !== 'none' ||
    activeEarAngle > 0.22 ||
    ![
      'loose',
      'wavy-loose',
      'wavy-full',
      'curly',
      'long-straight',
      'curtain-bangs',
      'side-swept',
      'layered-wisps',
    ].includes(config.hairStyle);

  const backHairAngle = hairSway * hairStyle.swayFactor;
  const frontHairAngle = hairSway * hairStyle.swayFactor * 0.36;
  const wispAngle = wispSway * (hairStyle.wispSwayFactor ?? 1.2) * 0.52;

  // Real-time speech prosody & emotional dynamics driving animated expression lines (eyes, forehead, mouth)
  const speechEnergy = clamp(speechDynamics.energy, 0, 1);
  const speechStress = clamp(speechDynamics.stress, 0, 1);
  const speechTone = clamp(speechDynamics.brightness, 0, 1);

  const microSmirkLift = Math.max(0, -Math.min(microExpr.mouthCornerL, microExpr.mouthCornerR)) * 0.42;
  const smileIntensity = clamp(exprWeights.happy * 0.85 + Math.max(0, -cornerY - 1.5) * 0.1 + speechTone * 0.12 + microSmirkLift * 0.18, 0, 1);
  const smileCheekLift = Math.max(0, -cornerY) * 0.45 + exprWeights.happy * 2.2 + speechStress * 1.1 + microSmirkLift * 0.85 + microExpr.noseScrunch * 1.1;
  const furrowIntensity = clamp(
    exprWeights.angry * 0.95 +
      exprWeights.doubtful * 0.55 +
      exprWeights.sad * 0.4 +
      speechStress * 0.25 * (exprWeights.angry + exprWeights.doubtful + 0.22) +
      microExpr.noseScrunch * 0.28,
    0,
    1
  );
  const surpriseIntensity = clamp(exprWeights.surprised + speechStress * 0.24 * speechTone + Math.max(0, -(microExpr.leftBrowY + microExpr.rightBrowY) * 0.045), 0, 1);

  // Mouth articulation metrics so nasolabial, cheek & marionette lines flex organically during speech
  const mouthOpenNorm = clamp((o - 1.0) / 22, 0, 1);
  const mouthSpreadNorm = clamp((w - restLipBase.width * mouthWidthScale) / 10, -1, 1);
  const mouthDropShift = mouthOpenNorm * 6.4 + speechEnergy * 1.1;
  const mouthSpreadShift = mouthSpreadNorm * 4.2 + smileIntensity * 2.8 + speechStress * 1.8;

  // Periorbital squint & intonation metrics for crow's feet & under-eye smile creases
  const eyeSquintFactor = clamp(
    exprWeights.happy * 0.72 +
      exprWeights.angry * 0.52 +
      speechStress * 0.52 +
      speechEnergy * 0.20 +
      Math.max(0, 0.58 - eyeLidPos) * 0.65 +
      microExpr.eyeSquintBoost,
    0,
    1.3
  );
  const eyeSquintShiftY = -smileCheekLift * 0.58 - eyeSquintFactor * 1.85 + eyebrowVPos * 0.12;
  const eyeCrinkleFan = eyeSquintFactor * 2.7 + speechStress * 1.65 + speechTone * 0.95;

  // Individual area opacities gated cleanly by each slider (0% = none, 100% = strongly expressive)
  const nasolabialOpacity =
    mouthLinesSetting <= 0.005
      ? 0
      : clamp(
          mouthLinesSetting * 0.56 +
            (smileIntensity * 0.34 +
              mouthOpenNorm * 0.26 +
              Math.max(0, mouthSpreadNorm) * 0.22 +
              speechStress * 0.26 +
              exprWeights.angry * 0.16 +
              exprWeights.sad * 0.14) *
              (0.24 + mouthLinesSetting * 0.86),
          0,
          0.96
        );
  const cheekMarkOpacity =
    mouthLinesSetting <= 0.005
      ? 0
      : clamp(
          mouthLinesSetting * 0.46 +
            (smileIntensity * 0.32 +
              Math.max(0, mouthSpreadNorm) * 0.22 +
              speechEnergy * 0.20 +
              speechStress * 0.18) *
              (0.22 + mouthLinesSetting * 0.84),
          0,
          0.92
        );
  const marionetteOpacity =
    mouthLinesSetting <= 0.005
      ? 0
      : clamp(
          Math.max(0, mouthLinesSetting - 0.12) * 0.50 +
            (exprWeights.sad * 0.32 +
              exprWeights.angry * 0.22 +
              mouthOpenNorm * 0.24 +
              speechEnergy * 0.14) *
              (0.22 + mouthLinesSetting * 0.82),
          0,
          0.76
        );
  const crowsFeetOpacity =
    eyeLinesSetting <= 0.005
      ? 0
      : clamp(
          eyeLinesSetting * 0.42 +
            (eyeSquintFactor * 0.42 + smileIntensity * 0.24 + speechStress * 0.24) *
              (0.24 + eyeLinesSetting * 0.86),
          0,
          0.92
        );
  const underEyeCreaseOpacity =
    eyeLinesSetting <= 0.005
      ? 0
      : clamp(
          eyeLinesSetting * 0.26 +
            (smileIntensity * 0.34 + eyeSquintFactor * 0.28 + speechStress * 0.18) *
              (0.20 + eyeLinesSetting * 0.80),
          0,
          0.74
        );

  // Rich sculpted chin-contour projected neck shadow responsive to light orientation (strong on top, lifted on bottom, shifted away from side light)
  const neckShadowDirMult = clamp(lerp(0.28, 1.28, clamp(0.62 - worldLight.y * 0.52, 0, 1)), 0.22, 1.28);
  const softNeckShadow = clamp(config.neckShadowOpacity * 1.18 * neckShadowDirMult, 0, 0.90);
  const neckCastShiftX = -worldLight.x * 7.5;
  const neckCastShiftY = -worldLight.y * 5.2;
  const relHeadToNeckX = headTurnShiftX + torsoNeckShiftX - shoulderShiftX * 0.45;
  const relHeadToNeckY = headNodY + headTurnDropY - shoulderBreathY * 0.45;

  // Combined inter-eye glabella crease & forehead expression lines animated by brow motion + speech emphasis/intonation
  const glabellaStyleWeight =
    glabellaStyle === 'none' ? 0 :
    glabellaStyle === 'single' ? 0.62 :
    glabellaStyle === 'double' ? 0.85 :
    1.08;
  const foreheadSpeechLift = clamp(Math.max(0, -eyebrowVPos) * 0.032 + speechStress * 0.34 + speechTone * 0.18, 0, 0.95);
  const foreheadSpeechRipple = -speechStress * 1.45 - speechTone * 0.65;
  const glabellaCreaseStrength =
    foreheadLineSetting <= 0.005 && glabellaStyle === 'none'
      ? 0
      : clamp(
          glabellaStyleWeight * lerp(0.14, 1.15, foreheadLineSetting) +
            furrowIntensity * (0.28 + foreheadLineSetting * 0.72),
          0,
          1
        );
  const foreheadExprStrength =
    foreheadLineSetting <= 0.005
      ? 0
      : clamp(
          (glabellaStyle === 'none' ? 0.48 : glabellaStyleWeight * 0.76) * lerp(0.10, 1.06, foreheadLineSetting) +
            (surpriseIntensity * 0.72 + foreheadSpeechLift * 0.55) * (0.22 + foreheadLineSetting * 0.84),
          0,
          1
        );

  // Ears (Z < 0): locked precisely to the deformed 3D cheek edge; earAngle controls tuck vs outward flare
  const [deformedLeftEarEdgeX] = deformFacePoint(leftEarX, 178, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);
  const [deformedRightEarEdgeX] = deformFacePoint(rightEarX, 178, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);

  // Projected 3/4 cheekbone landmarks tracking the deformed zygomatic arch on far and near sides
  const faceHalfWidth = 150 - leftEarX;
  const [farCheekEdgeX, farCheekEdgeY] = deformFacePoint(150 + yawDir * faceHalfWidth, 176, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);
  const [nearCheekPlaneX, nearCheekPlaneY] = deformFacePoint(150 - yawDir * (faceHalfWidth - 19), 180, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);

  const leftEarFactor = sinY;
  const leftEarYawX =
    leftEarFactor >= 0
      ? deformedLeftEarEdgeX + 1.2 - activeEarAngle * 1.6
      : deformedLeftEarEdgeX + -leftEarFactor * 20 - activeEarAngle * 1.1;
  const leftEarYawScaleX =
    leftEarFactor >= 0
      ? earScale * earAngleScaleX * (1 + leftEarFactor * 0.16)
      : earScale * earAngleScaleX * Math.max(0.24, 1 - -leftEarFactor * 0.98);
  const leftEarOpacity =
    leftEarFactor >= 0
      ? 1
      : clamp(1 - Math.max(0, -leftEarFactor - 0.38) * 2.2, 0.2, 1);

  const rightEarFactor = -sinY;
  const rightEarYawX =
    rightEarFactor >= 0
      ? deformedRightEarEdgeX - 1.2 + activeEarAngle * 1.6
      : deformedRightEarEdgeX - -rightEarFactor * 20 + activeEarAngle * 1.1;
  const rightEarYawScaleX =
    rightEarFactor >= 0
      ? earScale * earAngleScaleX * (1 + rightEarFactor * 0.16)
      : earScale * earAngleScaleX * Math.max(0.24, 1 - -rightEarFactor * 0.98);
  const rightEarOpacity =
    rightEarFactor >= 0
      ? 1
      : clamp(1 - Math.max(0, -rightEarFactor - 0.38) * 2.2, 0.2, 1);

  const leftCheekLineOpacity = clamp(1 + sinY * 1.45, 0, 1);
  const rightCheekLineOpacity = clamp(1 - sinY * 1.45, 0, 1);

  const effectiveCamT =
    cameraHeight !== undefined
      ? clamp(cameraHeight, 0, 1)
      : framing === 'portrait'
        ? 0
        : framing === 'bust'
          ? 0.25
          : framing === 'waist'
            ? 0.5
            : framing === 'thighs'
              ? 0.75
              : 1;
  const isWaistFraming = effectiveCamT > 0.12;
  const activeAvatarHeight = clamp(
    config.avatarHeight ?? (isMale ? 1.05 : 0.95),
    0.84,
    1.15
  );
  const refMaxHeight =
    stageMaxHeightScale !== undefined
      ? Math.max(1.0, stageMaxHeightScale, activeAvatarHeight)
      : Math.max(1.0, activeAvatarHeight);

  const viewBoxSpec = (() => {
    const stops = [
      { t: 0, x: 14, y: 34, w: 272, h: 308 },
      { t: 0.25, x: -6, y: 24, w: 312, h: 416 },
      { t: 0.5, x: -18, y: 16, w: 336, h: 510 },
      { t: 0.75, x: -24, y: 12, w: 348, h: 660 },
      { t: 1, x: -58, y: 12, w: 416, h: 1068 },
    ];
    let a = stops[0];
    let b = stops[stops.length - 1];
    for (let i = 0; i < stops.length - 1; i++) {
      if (effectiveCamT >= stops[i].t && effectiveCamT <= stops[i + 1].t) {
        a = stops[i];
        b = stops[i + 1];
        break;
      }
    }
    const localT = b.t > a.t ? (effectiveCamT - a.t) / (b.t - a.t) : 0;
    const fullHeightWeight = clamp((effectiveCamT - 0.42) / 0.35, 0, 1);
    const extraTopSvg = Math.max(0, (refMaxHeight - 1) * 975) * fullHeightWeight;
    const extraSideSvg = Math.max(0, (refMaxHeight - 1) * 140) * fullHeightWeight;
    const x = lerp(a.x, b.x, localT) - extraSideSvg;
    const y = lerp(a.y, b.y, localT) - extraTopSvg;
    const w = lerp(a.w, b.w, localT) + extraSideSvg * 2;
    const h = lerp(a.h, b.h, localT) + extraTopSvg;
    return {
      x,
      y,
      w,
      h,
      str: `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`,
    };
  })();
  const viewBoxStr = viewBoxSpec.str;
  const height = Math.round((size / viewBoxSpec.w) * viewBoxSpec.h);
  const isSeatedScene = config.sceneMode === 'seated-chair' || config.sceneMode === 'talk-show';
  const fullBodyAnchorY = isSeatedScene ? 592 : 1030;
  const heightAnchorY =
    config.sceneMode === 'talk-show' || effectiveCamT >= 0.72
      ? fullBodyAnchorY
      : lerp(196, fullBodyAnchorY, clamp((effectiveCamT - 0.12) / 0.60, 0, 1));
  const heightScaleTransform =
    Math.abs(activeAvatarHeight - 1) > 0.002
      ? `translate(150 ${heightAnchorY.toFixed(1)}) scale(${activeAvatarHeight.toFixed(4)}) translate(-150 ${(-heightAnchorY).toFixed(1)})`
      : undefined;

  // Memoize ~200 static <defs> nodes (all 10 patterns, static gradients, hair clip & fade mask) so React never diffs them during speech!
  const staticSvgDefs = useMemo(
    () => (
      <>
        <pattern id={`${uid}-stubble`} patternUnits="userSpaceOnUse" width="3" height="3">
          <circle cx="1" cy="1" r="0.5" fill={config.hairColor} fillOpacity="0.5" />
        </pattern>
        <pattern id={`${uid}-facialStubble`} patternUnits="userSpaceOnUse" width="4.5" height="4.5">
          <circle cx="1.1" cy="1.8" r="0.55" fill={config.hairColor} fillOpacity="0.46" />
          <circle cx="3.3" cy="3.2" r="0.58" fill={config.hairColor} fillOpacity="0.44" />
          <line x1="2.2" y1="0.7" x2="2.4" y2="1.7" stroke={config.hairColor} strokeWidth="0.45" strokeOpacity="0.36" strokeLinecap="round" />
        </pattern>
        <pattern id={`${uid}-lightStubble`} patternUnits="userSpaceOnUse" width="7.5" height="7.5" patternTransform="rotate(7)">
          <circle cx="1.6" cy="2.0" r="0.42" fill={config.hairColor} fillOpacity="0.34" />
          <circle cx="5.2" cy="1.4" r="0.38" fill={config.hairColor} fillOpacity="0.28" />
          <line x1="3.4" y1="4.0" x2="3.7" y2="5.0" stroke={config.hairColor} strokeWidth="0.42" strokeOpacity="0.30" strokeLinecap="round" />
          <circle cx="6.2" cy="5.6" r="0.40" fill={config.hairColor} fillOpacity="0.30" />
          <line x1="1.1" y1="5.8" x2="0.9" y2="6.7" stroke={config.hairColor} strokeWidth="0.38" strokeOpacity="0.26" strokeLinecap="round" />
        </pattern>
        <pattern id={`${uid}-unshavenBristles`} patternUnits="userSpaceOnUse" width="8.5" height="8.5" patternTransform="rotate(-5)">
          <line x1="1.2" y1="1.0" x2="1.7" y2="2.7" stroke={config.hairColor} strokeWidth="0.62" strokeOpacity="0.62" strokeLinecap="round" />
          <line x1="4.3" y1="0.8" x2="3.9" y2="2.4" stroke={config.hairColor} strokeWidth="0.58" strokeOpacity="0.54" strokeLinecap="round" />
          <line x1="7.0" y1="1.6" x2="7.5" y2="3.3" stroke={config.hairColor} strokeWidth="0.60" strokeOpacity="0.58" strokeLinecap="round" />
          <circle cx="2.7" cy="3.8" r="0.52" fill={config.hairColor} fillOpacity="0.45" />
          <line x1="5.5" y1="3.8" x2="6.0" y2="5.6" stroke={config.hairColor} strokeWidth="0.65" strokeOpacity="0.60" strokeLinecap="round" />
          <line x1="1.6" y1="5.4" x2="2.2" y2="7.2" stroke={config.hairColor} strokeWidth="0.60" strokeOpacity="0.56" strokeLinecap="round" />
          <line x1="4.1" y1="6.0" x2="3.7" y2="7.7" stroke={config.hairColor} strokeWidth="0.56" strokeOpacity="0.52" strokeLinecap="round" />
          <circle cx="7.2" cy="6.6" r="0.50" fill={config.hairColor} fillOpacity="0.48" />
        </pattern>
        <pattern id={`${uid}-beardCombedGrain`} patternUnits="userSpaceOnUse" width="7" height="10">
          <line x1="1.2" y1="0.4" x2="1.6" y2="5.4" stroke="rgba(0,0,0,0.28)" strokeWidth="0.7" strokeLinecap="round" />
          <line x1="3.4" y1="2.2" x2="3.1" y2="8.0" stroke="rgba(255,255,255,0.12)" strokeWidth="0.55" strokeLinecap="round" />
          <line x1="5.4" y1="0.8" x2="5.8" y2="6.6" stroke="rgba(0,0,0,0.25)" strokeWidth="0.65" strokeLinecap="round" />
          <line x1="2.1" y1="5.8" x2="2.4" y2="9.8" stroke="rgba(0,0,0,0.22)" strokeWidth="0.6" strokeLinecap="round" />
        </pattern>
        <pattern id={`${uid}-beardCoarseLong`} patternUnits="userSpaceOnUse" width="10" height="14" patternTransform="rotate(3)">
          <path d="M 1.5,0.5 Q 2.4,5.5 1.2,11.5" stroke="rgba(0,0,0,0.34)" strokeWidth="0.85" fill="none" strokeLinecap="round" />
          <path d="M 4.4,1.2 Q 3.6,6.8 4.8,13.2" stroke="rgba(255,255,255,0.14)" strokeWidth="0.6" fill="none" strokeLinecap="round" />
          <path d="M 7.2,0.4 Q 8.1,5.2 6.8,11.0" stroke="rgba(0,0,0,0.30)" strokeWidth="0.8" fill="none" strokeLinecap="round" />
          <path d="M 9.1,2.6 Q 8.4,8.0 9.4,13.5" stroke="rgba(0,0,0,0.26)" strokeWidth="0.7" fill="none" strokeLinecap="round" />
        </pattern>
        <pattern id={`${uid}-mustacheStrands`} patternUnits="userSpaceOnUse" width="5.5" height="7">
          <line x1="1.0" y1="0.5" x2="1.5" y2="5.5" stroke="rgba(0,0,0,0.30)" strokeWidth="0.65" strokeLinecap="round" />
          <line x1="3.1" y1="0.8" x2="2.8" y2="6.0" stroke="rgba(255,255,255,0.15)" strokeWidth="0.5" strokeLinecap="round" />
          <line x1="4.7" y1="0.4" x2="5.1" y2="5.2" stroke="rgba(0,0,0,0.26)" strokeWidth="0.6" strokeLinecap="round" />
        </pattern>
        <linearGradient id={`${uid}-beardCheekFade`} x1="0" y1="185" x2="0" y2="265" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={config.hairColor} stopOpacity="0.03" />
          <stop offset="32%" stopColor={config.hairColor} stopOpacity="0.16" />
          <stop offset="72%" stopColor={config.hairColor} stopOpacity="0.26" />
          <stop offset="100%" stopColor={config.hairColor} stopOpacity="0.32" />
        </linearGradient>
        <linearGradient id={`${uid}-beardFadeGrad`} x1="0" y1="184" x2="0" y2="288" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={config.hairColor} stopOpacity="0.12" />
          <stop offset="28%" stopColor={config.hairColor} stopOpacity="0.56" />
          <stop offset="68%" stopColor={config.hairColor} stopOpacity="0.84" />
          <stop offset="100%" stopColor={config.hairColor} stopOpacity="0.92" />
        </linearGradient>
        <linearGradient id={`${uid}-lightBeardWash`} x1="0" y1="204" x2="0" y2="275" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={config.hairColor} stopOpacity="0.01" />
          <stop offset="45%" stopColor={config.hairColor} stopOpacity="0.08" />
          <stop offset="100%" stopColor={config.hairColor} stopOpacity="0.13" />
        </linearGradient>
        <pattern id={`${uid}-skinPoresPattern`} patternUnits="userSpaceOnUse" width="26" height="26" patternTransform="rotate(11)">
          <circle cx="3.2" cy="4.4" r="0.55" fill={poreDarkColor} fillOpacity={poreDarkOpacity} />
          <circle cx="3.9" cy="3.8" r="0.42" fill="#FFF9F2" fillOpacity={poreLightOpacity} />
          <circle cx="10.8" cy="2.6" r="0.62" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.92).toFixed(3)} />
          <circle cx="18.4" cy="5.8" r="0.52" fill={poreDarkColor} fillOpacity={poreDarkOpacity} />
          <circle cx="19.1" cy="5.2" r="0.40" fill="#FFF9F2" fillOpacity={poreLightOpacity} />
          <circle cx="23.6" cy="11.2" r="0.60" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.88).toFixed(3)} />
          <circle cx="6.4" cy="11.8" r="0.68" fill={poreDarkColor} fillOpacity={poreDarkOpacity} />
          <circle cx="7.2" cy="11.1" r="0.45" fill="#FFF9F2" fillOpacity={poreLightOpacity} />
          <circle cx="14.2" cy="13.4" r="0.54" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.95).toFixed(3)} />
          <circle cx="21.0" cy="18.2" r="0.64" fill={poreDarkColor} fillOpacity={poreDarkOpacity} />
          <circle cx="21.8" cy="17.5" r="0.42" fill="#FFF9F2" fillOpacity={poreLightOpacity} />
          <circle cx="4.8" cy="20.6" r="0.58" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.9).toFixed(3)} />
          <circle cx="12.6" cy="22.8" r="0.66" fill={poreDarkColor} fillOpacity={poreDarkOpacity} />
          <circle cx="13.3" cy="22.1" r="0.44" fill="#FFF9F2" fillOpacity={poreLightOpacity} />
        </pattern>
        <pattern id={`${uid}-skinVelvetPattern`} patternUnits="userSpaceOnUse" width="20" height="20" patternTransform="rotate(-17)">
          <circle cx="2.5" cy="3.0" r="0.48" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.65).toFixed(3)} />
          <circle cx="7.8" cy="6.4" r="0.50" fill="#FFF6EC" fillOpacity={(poreLightOpacity * 0.85).toFixed(3)} />
          <circle cx="14.2" cy="2.8" r="0.46" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.6).toFixed(3)} />
          <circle cx="17.5" cy="10.2" r="0.52" fill="#FFF6EC" fillOpacity={(poreLightOpacity * 0.8).toFixed(3)} />
          <circle cx="4.6" cy="12.8" r="0.50" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.68).toFixed(3)} />
          <circle cx="11.2" cy="14.6" r="0.48" fill="#FFF6EC" fillOpacity={(poreLightOpacity * 0.9).toFixed(3)} />
          <circle cx="16.4" cy="17.4" r="0.48" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.62).toFixed(3)} />
          <circle cx="8.4" cy="18.2" r="0.45" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 0.55).toFixed(3)} />
        </pattern>
        <pattern id={`${uid}-skinRichPattern`} patternUnits="userSpaceOnUse" width="34" height="34" patternTransform="rotate(7)">
          <ellipse cx="9" cy="10" rx="5.2" ry="3.8" fill={poreDarkColor} fillOpacity="0.032" />
          <ellipse cx="25" cy="24" rx="5.6" ry="4.1" fill="#FFF8EE" fillOpacity="0.035" />
          <ellipse cx="26" cy="8" rx="4.2" ry="3.2" fill={poreDarkColor} fillOpacity="0.026" />
          <circle cx="4.2" cy="5.6" r="0.82" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.25).toFixed(3)} />
          <circle cx="5.0" cy="4.9" r="0.52" fill="#FFF9F2" fillOpacity={(poreLightOpacity * 1.15).toFixed(3)} />
          <circle cx="13.4" cy="3.8" r="0.72" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.15).toFixed(3)} />
          <circle cx="22.6" cy="7.4" r="0.86" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.25).toFixed(3)} />
          <circle cx="23.5" cy="6.6" r="0.54" fill="#FFF9F2" fillOpacity={(poreLightOpacity * 1.1).toFixed(3)} />
          <circle cx="30.2" cy="14.8" r="0.76" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.1).toFixed(3)} />
          <circle cx="8.6" cy="16.4" r="0.88" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.28).toFixed(3)} />
          <circle cx="9.5" cy="15.6" r="0.55" fill="#FFF9F2" fillOpacity={(poreLightOpacity * 1.15).toFixed(3)} />
          <circle cx="18.2" cy="18.6" r="0.74" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.18).toFixed(3)} />
          <circle cx="27.4" cy="23.8" r="0.84" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.22).toFixed(3)} />
          <circle cx="28.3" cy="23.0" r="0.52" fill="#FFF9F2" fillOpacity={(poreLightOpacity * 1.12).toFixed(3)} />
          <circle cx="6.2" cy="27.4" r="0.78" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.15).toFixed(3)} />
          <circle cx="15.8" cy="29.6" r="0.82" fill={poreDarkColor} fillOpacity={(poreDarkOpacity * 1.22).toFixed(3)} />
          <circle cx="16.6" cy="28.8" r="0.50" fill="#FFF9F2" fillOpacity={(poreLightOpacity * 1.1).toFixed(3)} />
        </pattern>
        <radialGradient id={`${uid}-dewySkinGlow`} cx="50%" cy="46%" r="54%">
          <stop offset="0%" stopColor="#FFFDF9" stopOpacity="0.46" />
          <stop offset="52%" stopColor="#FFF8EE" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#FFF8EE" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-scleraSphere`} cx="50%" cy="46%" r="58%">
          <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="100%" stopColor="#6D5852" stopOpacity="0.16" />
        </radialGradient>
        <radialGradient id={`${uid}-eyeSocketShadow`} cx="50%" cy="52%" r="58%">
          <stop offset="0%" stopColor="#4A1F12" stopOpacity={clamp(((isMale ? 0.14 : 0.19) + deepSetEyesSetting * 0.28) * shadeMult, 0, 0.72)} />
          <stop offset="62%" stopColor="#5C2D1C" stopOpacity={clamp(((isMale ? 0.06 : 0.09) + deepSetEyesSetting * 0.16) * shadeMult, 0, 0.44)} />
          <stop offset="100%" stopColor="#5C2D1C" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-noseTipGlow`} cx="44%" cy="42%" r="56%">
          <stop offset="0%" stopColor="#FFFDF9" stopOpacity={clamp(0.46 + faceShade * 0.26, 0.35, 0.72)} />
          <stop offset="52%" stopColor="#FFFFFF" stopOpacity={clamp(0.18 + faceShade * 0.14, 0.12, 0.34)} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-lipGlossSoft`} cx="45%" cy="44%" r="56%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.56" />
          <stop offset="56%" stopColor="#FFFFFF" stopOpacity="0.20" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-mouthCavityGrad`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1B0908" />
          <stop offset="55%" stopColor="#3A1515" />
          <stop offset="100%" stopColor="#260D0D" />
        </linearGradient>
        <linearGradient id={`${uid}-upperLipShade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id={`${uid}-lowerLipShade`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.14" />
          <stop offset="42%" stopColor="#FFFFFF" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.16" />
        </linearGradient>
        <linearGradient id={`${uid}-teethGrad`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#E9E2D7" />
          <stop offset="28%" stopColor="#FAF8F4" />
          <stop offset="72%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#F2F1EE" />
        </linearGradient>
        <radialGradient id={`${uid}-underLipShadow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#38160B" stopOpacity={clamp(0.26 * shadeMult, 0.04, 0.62)} />
          <stop offset="65%" stopColor="#4A2012" stopOpacity={clamp(0.11 * shadeMult, 0, 0.28)} />
          <stop offset="100%" stopColor="#4A2316" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-boneSpecularGlow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFFEFA" stopOpacity={clamp(0.68 * lerp(0.68, 1.38, faceShade), 0.36, 0.90)} />
          <stop offset="38%" stopColor="#FFF9F0" stopOpacity={clamp(0.34 * lerp(0.68, 1.38, faceShade), 0.16, 0.52)} />
          <stop offset="72%" stopColor="#FFF5E8" stopOpacity={clamp(0.11 * lerp(0.68, 1.35, faceShade), 0.04, 0.20)} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-chinSoftShade`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#1E0A04" stopOpacity="0.92" />
          <stop offset="52%" stopColor="#1E0A04" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#1E0A04" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-chinSoftGlow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFF5E8" stopOpacity="0.92" />
          <stop offset="52%" stopColor="#FFF5E8" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FFF5E8" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-tongueGrad`} cx="48%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#E68282" />
          <stop offset="48%" stopColor="#CC5E63" />
          <stop offset="86%" stopColor="#9C3C44" />
          <stop offset="100%" stopColor="#72262E" />
        </radialGradient>
        <radialGradient id={`${uid}-browOrbitalShade`} cx="50%" cy="46%" r="54%">
          <stop offset="0%" stopColor="#3B180C" stopOpacity={clamp(0.18 * shadeMult, 0, 0.48)} />
          <stop offset="60%" stopColor="#4C2214" stopOpacity={clamp(0.08 * shadeMult, 0, 0.22)} />
          <stop offset="100%" stopColor="#4C2214" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-cheekContour`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#3C190D" stopOpacity={clamp(0.24 * shadeMult, 0, 0.58)} />
          <stop offset="56%" stopColor="#4F2415" stopOpacity={clamp(0.11 * shadeMult, 0, 0.30)} />
          <stop offset="100%" stopColor="#5C3222" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-templeShade`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#3D1A0E" stopOpacity={clamp(0.20 * shadeMult, 0, 0.50)} />
          <stop offset="65%" stopColor="#4F2415" stopOpacity={clamp(0.08 * shadeMult, 0, 0.22)} />
          <stop offset="100%" stopColor="#5C3222" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-jawShade`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#33140A" stopOpacity={clamp(0.26 * shadeMult, 0, 0.58)} />
          <stop offset="60%" stopColor="#471F12" stopOpacity={clamp(0.11 * shadeMult, 0, 0.28)} />
          <stop offset="100%" stopColor="#4A2416" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-chinCastNeck`} cx="50%" cy="22%" r="64%">
          <stop offset="0%" stopColor="#2B1108" stopOpacity={softNeckShadow} />
          <stop offset="56%" stopColor="#3E1B0F" stopOpacity={softNeckShadow * 0.56} />
          <stop offset="100%" stopColor="#3E1B0F" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-chinContourCast`} x1="0" y1="0.45" x2="0" y2="1">
          <stop offset="0%" stopColor="#260E07" stopOpacity={clamp(softNeckShadow * 0.96, 0, 0.82)} />
          <stop offset="72%" stopColor="#34150B" stopOpacity={clamp(softNeckShadow * 0.84, 0, 0.72)} />
          <stop offset="100%" stopColor="#421C0F" stopOpacity={clamp(softNeckShadow * 0.62, 0, 0.54)} />
        </linearGradient>
        <linearGradient
          id={`${uid}-neckCylShade`}
          x1={clamp(0.5 + worldLight.x * 0.5, 0, 1).toFixed(3)}
          y1={clamp(0.5 + worldLight.y * 0.45, 0, 1).toFixed(3)}
          x2={clamp(0.5 - worldLight.x * 0.5, 0, 1).toFixed(3)}
          y2={clamp(0.5 - worldLight.y * 0.45, 0, 1).toFixed(3)}
        >
          <stop offset="0%" stopColor="#FFF8EF" stopOpacity={clamp(0.18 * lerp(0.55, 1.45, faceShade), 0.06, 0.28)} />
          <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="68%" stopColor="#3A170B" stopOpacity={clamp(0.22 * lerp(0.55, 1.65, faceShade), 0.06, 0.44)} />
          <stop offset="100%" stopColor="#220B05" stopOpacity={clamp(0.38 * lerp(0.55, 1.75, faceShade), 0.12, 0.62)} />
        </linearGradient>
        <linearGradient
          id={`${uid}-shirtShade`}
          x1={clamp(0.5 + worldLight.x * 0.5, 0, 1).toFixed(3)}
          y1={clamp(0.5 + worldLight.y * 0.5, 0, 1).toFixed(3)}
          x2={clamp(0.5 - worldLight.x * 0.5, 0, 1).toFixed(3)}
          y2={clamp(0.5 - worldLight.y * 0.5, 0, 1).toFixed(3)}
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={clamp(0.18 * lerp(0.6, 1.35, faceShade), 0.08, 0.26)} />
          <stop offset="38%" stopColor="#000000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity={clamp(0.30 * lerp(0.6, 1.45, faceShade), 0.14, 0.46)} />
        </linearGradient>
        <linearGradient
          id={`${uid}-hairBackSheen`}
          x1={clamp(0.5 + worldLight.x * 0.5, 0, 1).toFixed(3)}
          y1={clamp(0.5 + worldLight.y * 0.5, 0, 1).toFixed(3)}
          x2={clamp(0.5 - worldLight.x * 0.5, 0, 1).toFixed(3)}
          y2={clamp(0.5 - worldLight.y * 0.5, 0, 1).toFixed(3)}
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="32%" stopColor="#FFFFFF" stopOpacity="0.02" />
          <stop offset="70%" stopColor="#000000" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.32" />
        </linearGradient>
        <clipPath id={`${uid}-hairBackClip`}>
          <path d={hairStyle.back} />
        </clipPath>
        <radialGradient id={`${uid}-hairNeckDepth`} cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.32" />
          <stop offset="65%" stopColor="#000000" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <mask
          id={`${uid}-noseCheekFadeMask`}
          maskUnits="objectBoundingBox"
          maskContentUnits="objectBoundingBox"
        >
          <rect x="0" y="0" width="1" height="1" fill={`url(#${uid}-noseCheekFadeGrad)`} />
        </mask>
      </>
    ),
    [
      uid,
      config.hairColor,
      poreDarkColor,
      poreDarkOpacity,
      poreLightOpacity,
      isMale,
      deepSetEyesSetting,
      shadeMult,
      faceShade,
      softNeckShadow,
      worldLight,
      hairStyle.back,
    ]
  );

  // Quantize dynamic directional-lighting gradients to 0.04 visual steps so Skia's SVG paint cache stays ~95% hot across 45fps speech frames!
  const qPenX1 = Math.round(penX1 * 20) / 20;
  const qPenY1 = Math.round(penY1 * 20) / 20;
  const qPenX2 = Math.round(penX2 * 20) / 20;
  const qPenY2 = Math.round(penY2 * 20) / 20;
  const qLx = Math.round(localLx * 16) / 16;
  const qLy = Math.round(localLy * 16) / 16;
  const qTermMid = Math.round(terminatorMidPct / 2) * 2;
  const qPenStr = Math.round(penumbraStrength * 20) / 20;
  const qSmile = Math.round(smileIntensity * 12) / 12;
  const qGlab = Math.round(glabellaCreaseStrength * 12) / 12;
  const qTopSh = Math.round(topShadowMult * 12) / 12;
  const qYawPos = yawDir > 0;

  const dynamicLightDefs = useMemo(
    () => (
      <>
        <radialGradient id={`${uid}-faceVignette`} cx={`${(50 + qLx * 12).toFixed(1)}%`} cy={`${(46 + qLy * 12).toFixed(1)}%`} r="62%">
          <stop offset="44%" stopColor="#4A2316" stopOpacity="0" />
          <stop offset="76%" stopColor="#451F12" stopOpacity={clamp(0.12 * shadeMult, 0, 0.30)} />
          <stop offset="93%" stopColor="#34140A" stopOpacity={clamp(0.22 * shadeMult, 0, 0.46)} />
          <stop offset="100%" stopColor="#240C05" stopOpacity={clamp(0.32 * shadeMult, 0, 0.58)} />
        </radialGradient>
        <linearGradient
          id={`${uid}-penumbraFaceGrad`}
          x1={qPenX1.toFixed(2)}
          y1={qPenY1.toFixed(2)}
          x2={qPenX2.toFixed(2)}
          y2={qPenY2.toFixed(2)}
        >
          <stop offset="0%" stopColor="#FFFBF4" stopOpacity={clamp(0.26 * lerp(0.50, 1.48, faceShade) * qPenStr, 0.08, 0.42)} />
          <stop offset={`${(qTermMid * 0.48).toFixed(1)}%`} stopColor="#FFF6EA" stopOpacity={clamp(0.12 * lerp(0.50, 1.45, faceShade), 0.04, 0.22)} />
          <stop offset={`${(qTermMid - 6).toFixed(1)}%`} stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset={`${(qTermMid + 7).toFixed(1)}%`} stopColor="#461C0E" stopOpacity={clamp(0.14 * shadeMult * qPenStr, 0.04, 0.34)} />
          <stop offset={`${clamp(qTermMid + 24, 62, 86).toFixed(1)}%`} stopColor="#2A0F06" stopOpacity={clamp(0.28 * shadeMult * qPenStr, 0.09, 0.56)} />
          <stop offset="93%" stopColor="#190702" stopOpacity={clamp(0.41 * shadeMult * qPenStr, 0.14, 0.72)} />
          <stop offset="100%" stopColor="#260D06" stopOpacity={clamp(0.32 * shadeMult * qPenStr, 0.11, 0.58)} />
        </linearGradient>
        <radialGradient
          id={`${uid}-studioKeyLight`}
          cx={`${clamp(50 + qLx * 28, 16, 84).toFixed(1)}%`}
          cy={`${clamp(46 + qLy * 28, 14, 86).toFixed(1)}%`}
          r="52%"
        >
          <stop offset="0%" stopColor="#FFF9F2" stopOpacity={clamp(0.20 * lerp(0.45, 1.55, faceShade), 0.04, 0.34)} />
          <stop offset="52%" stopColor="#FFF6EC" stopOpacity={clamp(0.07 * lerp(0.45, 1.45, faceShade), 0, 0.15)} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-cheekBlush`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#C96A5E" stopOpacity={clamp(((isMale ? 0.07 : 0.16) + qSmile * 0.08) * lerp(0.55, 1.35, faceShade), 0, 0.38)} />
          <stop offset="60%" stopColor="#B86256" stopOpacity={clamp(((isMale ? 0.03 : 0.07) + qSmile * 0.04) * lerp(0.55, 1.35, faceShade), 0, 0.22)} />
          <stop offset="100%" stopColor="#B86256" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-cheekLight`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFFDF9" stopOpacity={clamp((0.18 + qSmile * 0.06) * lerp(0.6, 1.68, faceShade), 0.04, 0.46)} />
          <stop offset="58%" stopColor="#FFFFFF" stopOpacity={clamp((0.07 + qSmile * 0.03) * lerp(0.6, 1.55, faceShade), 0, 0.20)} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-cheekSpecular3D`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity={clamp((0.28 + qSmile * 0.08) * lerp(0.7, 1.65, faceShade), 0.14, 0.58)} />
          <stop offset="55%" stopColor="#FFFFFF" stopOpacity={clamp((0.12 + qSmile * 0.04) * lerp(0.7, 1.55, faceShade), 0.05, 0.28)} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-glabellaShade`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#481D0F" stopOpacity={clamp(0.32 * qGlab * lerp(0.7, 1.55, faceShade), 0, 0.54)} />
          <stop offset="100%" stopColor="#582918" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-hairlineShadow`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2A1109" stopOpacity={clamp(0.24 * shadeMult * lerp(0.75, 1.35, qTopSh / 1.48), 0, 0.60)} />
          <stop offset="55%" stopColor="#3E2015" stopOpacity={clamp(0.10 * shadeMult * lerp(0.75, 1.35, qTopSh / 1.48), 0, 0.28)} />
          <stop offset="100%" stopColor="#3E2015" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${uid}-hairFrontSheen`} x1={qPenX1.toFixed(2)} y1={qPenY1.toFixed(2)} x2={qPenX2.toFixed(2)} y2={qPenY2.toFixed(2)}>
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
          <stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.02" />
          <stop offset="72%" stopColor="#000000" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.26" />
        </linearGradient>
        <linearGradient id={`${uid}-noseReliefDir`} x1={qPenX1.toFixed(2)} y1={qPenY1.toFixed(2)} x2={qPenX2.toFixed(2)} y2={qPenY2.toFixed(2)}>
          <stop offset="0%" stopColor="#FFFBF4" stopOpacity="0.13" />
          <stop offset="40%" stopColor="#FFFFFF" stopOpacity="0.02" />
          <stop offset="74%" stopColor="#441D10" stopOpacity="0.17" />
          <stop offset="100%" stopColor="#260D06" stopOpacity="0.26" />
        </linearGradient>
        <linearGradient id={`${uid}-alarFormShade`} x1={qPenX1.toFixed(2)} y1={qPenY1.toFixed(2)} x2={qPenX2.toFixed(2)} y2={qPenY2.toFixed(2)}>
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="46%" stopColor="#6B3420" stopOpacity="0.05" />
          <stop offset="76%" stopColor="#4E2112" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#321208" stopOpacity="0.30" />
        </linearGradient>
        <linearGradient
          id={`${uid}-noseCheekFadeGrad`}
          x1={qYawPos ? '1' : '0'}
          y1="0.45"
          x2={qYawPos ? '0' : '1'}
          y2="0.45"
        >
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="46%" stopColor="#FFFFFF" />
          <stop offset="70%" stopColor="#B8B8B8" />
          <stop offset="88%" stopColor="#2E2E2E" />
          <stop offset="100%" stopColor="#000000" />
        </linearGradient>
        <linearGradient id={`${uid}-lipDirLight`} x1={qPenX1.toFixed(2)} y1={qPenY1.toFixed(2)} x2={qPenX2.toFixed(2)} y2={qPenY2.toFixed(2)}>
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.18" />
          <stop offset="44%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="78%" stopColor="#000000" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.32" />
        </linearGradient>
      </>
    ),
    [
      uid,
      isMale,
      shadeMult,
      faceShade,
      qPenX1,
      qPenY1,
      qPenX2,
      qPenY2,
      qLx,
      qLy,
      qTermMid,
      qPenStr,
      qSmile,
      qGlab,
      qTopSh,
      qYawPos,
    ]
  );

  return (
    <svg
      width={size}
      height={height}
      viewBox={viewBoxStr}
      xmlns="http://www.w3.org/2000/svg"
      style={{ willChange: 'transform', contain: 'layout style paint' }}
      className={`select-none touch-none ${canDragHead ? 'cursor-grab active:cursor-grabbing' : ''} ${className}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onDoubleClick={() => {
        dragStateRef.current.targetYaw = 0;
        dragStateRef.current.targetPitch = 0;
      }}
    >
      <defs>
        {staticSvgDefs}
        {dynamicLightDefs}
        <clipPath id={`${uid}-faceClip`}>
          <path d={facePath} />
        </clipPath>
        <clipPath id={`${uid}-eyeClip`}>
          <path d={scleraPath} />
        </clipPath>
        <clipPath id={`${uid}-teethClip`}>
          <path d={mouthGapePath} />
        </clipPath>
        <clipPath id={`${uid}-lowerLipClip`}>
          <path d={lowerLipPath} />
        </clipPath>
        <clipPath id={`${uid}-upperLipClip`}>
          <path d={upperLipPath} />
        </clipPath>
      </defs>

      {/* Seated posture shifts character + chair downward (+132 SVG units) so seated feet (894+132=1026) and chair base align with the standing floor line while head/torso sit realistically lower */}
      <g
        transform={
          isSeatedScene
            ? 'translate(0 132)'
            : undefined
        }
      >
      {/* Studio Chair backrest, seat cushion & base rendered BEHIND seated avatar (never scaled by avatarHeight!) */}
      {isSeatedScene && (
        <StudioChair
          uid={uid}
          chairStyle={config.chairStyle ?? 'studio'}
          layer="back"
          torsoYaw={torsoYaw}
          isMale={isMale}
          isNewsDeskAccent={
            config.sceneMode === 'talk-show'
              ? 'talkshow'
              : config.modality === 'sports-commentator'
                ? 'sports'
                : 'news'
          }
          stationLabel={
            config.businessName ||
            (config.modality === 'sports-commentator'
              ? 'ARENA ESPORTE'
              : config.modality === 'reporter-america'
                ? 'AMÉRICA NEWS'
                : config.modality === 'reporter'
                  ? 'BRASIL NEWS'
                  : 'AO VIVO')
          }
        />
      )}

      {/* Physical Height Scaling for Avatar Body, Head & Hair (chair remains fixed 1:1 studio scale) */}
      <g transform={heightScaleTransform}>
      {/* Hair Back rendered BEHIND neck & shoulders with secondary sway physics and opposite 3D yaw + pitch parallax */}
      <g transform={`translate(${(shoulderShiftX * 0.55 + headTurnShiftX + torsoNeckShiftX).toFixed(2)} ${(headNodY + headTurnDropY + shoulderBreathY * 0.55).toFixed(2)}) rotate(${headTilt.toFixed(2)} 150 155)`}>
        <g transform={`translate(${(150 + backHairYawShiftX).toFixed(2)} ${(155 + backHairPitchShiftY).toFixed(2)}) scale(${backHairYawScaleX.toFixed(4)} ${backHairPitchScaleY.toFixed(4)}) translate(-150 -155)`}>
          <g transform={`rotate(${backHairAngle.toFixed(2)} 150 78) translate(${(backHairAngle * 0.55).toFixed(2)} 0)`}>
            <path d={hairStyle.back} fill={config.hairColor} />
            <path d={hairStyle.back} fill={`url(#${uid}-hairBackSheen)`} />
            <g clipPath={`url(#${uid}-hairBackClip)`}>
              <ellipse cx="150" cy="274" rx="38" ry="46" fill={`url(#${uid}-hairNeckDepth)`} />
            </g>
          </g>
        </g>
      </g>

      {/* Animated Full-Body Torso, Shoulders, Arms, Clothing, Grounded Legs & Feet (memo-skipped on pure 60fps lip-sync frames!) */}
      {(() => {
        const faceShapeKey = `${config.faceShape}|${config.cheekboneProminence ?? 0}|${config.chinLength ?? 0}|${config.jawWidth ?? 0}`;
        let torsoHead = cachedTorsoHeadPropsRef.current;
        if (!torsoHead || torsoHead.seq !== bodySeq || torsoHead.faceShapeKey !== faceShapeKey) {
          torsoHead = {
            seq: bodySeq,
            faceShapeKey,
            facePath,
            relHeadToNeckX,
            relHeadToNeckY,
            headTilt,
            headNodY,
            sinY,
            sinP,
            pitchDownT,
            pitchUpT,
            chinDeltaY,
            neckCastShiftX,
            neckCastShiftY,
          };
          cachedTorsoHeadPropsRef.current = torsoHead;
        }
        return (
      <TorsoClothing
        uid={uid}
        isMale={isMale}
        bodyType={activeBodyType}
        bustSize={activeBustSize}
        bustSeparation={activeBustSeparation}
        shoulderWidth={activeShoulderWidth}
        armMuscularity={activeArmMuscularity}
        trapeziusSize={activeTrapeziusSize}
        bodyPose={activeBodyPose}
        restPoseBlend={restPoseBlend}
        legPoseState={legPoseState}
        torsoYaw={torsoYaw}
        hipYaw={legPoseState.hipYawDeg}
        skinColor={config.skinColor}
        shirtColor={config.shirtColor}
        shirtSecondaryColor={activeShirtSecondaryColor}
        pantsColor={config.pantsColor}
        clothingStyle={activeClothingStyle}
        bottomStyle={config.bottomStyle}
        footwearStyle={config.footwearStyle}
        clothingPattern={activeClothingPattern}
        clothingAccessory={activeClothingAccessory}
        lightDir={lightDir}
        worldLight={worldLight}
        lightIntensity={activeLightIntensity}
        bodyShadowIntensity={activeBodyShadowIntensity}
        faceShade={faceShade}
        shadeMult={shadeMult}
        softNeckShadow={softNeckShadow}
        skinTexIntensity={skinTexIntensity}
        activeSkinTexture={activeSkinTexture}
        facePath={torsoHead.facePath}
        relHeadToNeckX={torsoHead.relHeadToNeckX}
        relHeadToNeckY={torsoHead.relHeadToNeckY}
        headTilt={torsoHead.headTilt}
        headNodY={torsoHead.headNodY}
        sinY={torsoHead.sinY}
        sinP={torsoHead.sinP}
        pitchDownT={torsoHead.pitchDownT}
        pitchUpT={torsoHead.pitchUpT}
        chinDeltaY={torsoHead.chinDeltaY}
        neckCastShiftX={torsoHead.neckCastShiftX}
        neckCastShiftY={torsoHead.neckCastShiftY}
        shoulderShiftX={shoulderShiftX}
        shoulderBreathY={shoulderBreathY}
        shoulderBreathScale={shoulderBreathScale}
        shoulderTilt={shoulderTilt}
        breathState={breathState}
        handsState={handsState}
        companyLogoDataUrl={config.companyLogoDataUrl}
        companyLogoText={config.companyLogoText}
        companyLogoPlacement={config.companyLogoPlacement}
        companyLogoSize={config.companyLogoSize}
        showLegs={viewBoxSpec.y + viewBoxSpec.h > 445}
      />
        );
      })()}

      <g transform={`translate(${(shoulderShiftX * 0.55 + headTurnShiftX + torsoNeckShiftX).toFixed(2)} ${(headNodY + headTurnDropY + shoulderBreathY * 0.55).toFixed(2)}) rotate(${headTilt.toFixed(2)} 150 155)`}>
        {/* Ears (anatomical helix, scapha, antihelix, concha, tragus, ear angle & earrings with 3D yaw occlusion) */}
        {showEars && (
          <g id="ears">
            {/* Left Ear */}
            <g
              opacity={leftEarOpacity.toFixed(3)}
              transform={`translate(${leftEarYawX.toFixed(2)}, ${(178 + earPitchShiftY).toFixed(2)}) scale(${leftEarYawScaleX.toFixed(4)}, ${earPitchScaleY.toFixed(4)}) rotate(${(-earAngleTiltDeg).toFixed(2)}, 0, 12) translate(0, -22)`}
            >
              <path d={earGeometry.outer} fill={config.skinColor} />
              <path
                d={earGeometry.outer}
                fill={
                  leftLitT > 0.56
                    ? `rgba(255, 248, 240, ${clamp((leftLitT - 0.5) * 0.30 * lerp(0.65, 1.35, faceShade), 0, 0.22).toFixed(3)})`
                    : `rgba(38, 16, 8, ${clamp(0.11 * shadeMult * leftSideShadowMult, 0.02, 0.40).toFixed(3)})`
                }
              />
              {/* Concave concha hollow shadow */}
              <path
                d={earGeometry.conchaFill}
                fill={`rgba(48, 22, 14, ${clamp((0.18 + (1 - leftLitT) * 0.14) * lerp(0.7, 1.25, faceShade), 0.10, 0.38).toFixed(3)})`}
              />
              {/* Scaphoid groove shadow tucked inside the rolled outer helix */}
              <path
                d={earGeometry.scaphaShadow}
                stroke={`rgba(56, 26, 16, ${clamp(0.24 * lerp(0.72, 1.28, faceShade), 0.12, 0.38).toFixed(3)})`}
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
              />
              {/* Sculpted rolled outer helix rim with soft rim highlight */}
              <path
                d={earGeometry.helixRim}
                stroke={`rgba(72, 36, 24, ${clamp(0.24 * lerp(0.7, 1.3, faceShade), 0.12, 0.36).toFixed(3)})`}
                strokeWidth="1.15"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={earGeometry.helixRim}
                stroke={`rgba(255, 246, 236, ${clamp((0.14 + leftLitT * 0.26) * lerp(0.65, 1.2, faceShade), 0.08, 0.40).toFixed(3)})`}
                strokeWidth="1.65"
                strokeLinecap="round"
                fill="none"
                transform="translate(-0.75, -0.35)"
              />
              {/* Antihelix Y-ridge & crus */}
              <path
                d={earGeometry.antihelix}
                stroke={`rgba(68, 34, 22, ${clamp(0.23 * lerp(0.7, 1.3, faceShade), 0.10, 0.36).toFixed(3)})`}
                strokeWidth="1.35"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={earGeometry.antihelixCrus}
                stroke={`rgba(68, 34, 22, ${clamp(0.17 * lerp(0.7, 1.3, faceShade), 0.08, 0.28).toFixed(3)})`}
                strokeWidth="1.05"
                strokeLinecap="round"
                fill="none"
              />
              {/* Tragus & antitragus cartilage notches */}
              <path
                d={earGeometry.tragus}
                stroke={`rgba(62, 30, 20, ${clamp(0.22 * lerp(0.7, 1.3, faceShade), 0.10, 0.34).toFixed(3)})`}
                strokeWidth="1.2"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={earGeometry.antitragus}
                stroke={`rgba(62, 30, 20, ${clamp(0.16 * lerp(0.7, 1.3, faceShade), 0.08, 0.26).toFixed(3)})`}
                strokeWidth="1.0"
                strokeLinecap="round"
                fill="none"
              />
              {renderEarEarring(leftLitT)}
            </g>

            {/* Right Ear */}
            <g
              opacity={rightEarOpacity.toFixed(3)}
              transform={`translate(${rightEarYawX.toFixed(2)}, ${(178 + earPitchShiftY).toFixed(2)}) scale(${(-rightEarYawScaleX).toFixed(4)}, ${earPitchScaleY.toFixed(4)}) rotate(${(-earAngleTiltDeg).toFixed(2)}, 0, 12) translate(0, -22)`}
            >
              <path d={earGeometry.outer} fill={config.skinColor} />
              <path
                d={earGeometry.outer}
                fill={
                  rightLitT > 0.56
                    ? `rgba(255, 248, 240, ${clamp((rightLitT - 0.5) * 0.30 * lerp(0.65, 1.35, faceShade), 0, 0.22).toFixed(3)})`
                    : `rgba(38, 16, 8, ${clamp(0.11 * shadeMult * rightSideShadowMult, 0.02, 0.40).toFixed(3)})`
                }
              />
              {/* Concave concha hollow shadow */}
              <path
                d={earGeometry.conchaFill}
                fill={`rgba(48, 22, 14, ${clamp((0.18 + (1 - rightLitT) * 0.14) * lerp(0.7, 1.25, faceShade), 0.10, 0.38).toFixed(3)})`}
              />
              {/* Scaphoid groove shadow tucked inside the rolled outer helix */}
              <path
                d={earGeometry.scaphaShadow}
                stroke={`rgba(56, 26, 16, ${clamp(0.24 * lerp(0.72, 1.28, faceShade), 0.12, 0.38).toFixed(3)})`}
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
              />
              {/* Sculpted rolled outer helix rim with soft rim highlight */}
              <path
                d={earGeometry.helixRim}
                stroke={`rgba(72, 36, 24, ${clamp(0.24 * lerp(0.7, 1.3, faceShade), 0.12, 0.36).toFixed(3)})`}
                strokeWidth="1.15"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={earGeometry.helixRim}
                stroke={`rgba(255, 246, 236, ${clamp((0.14 + rightLitT * 0.26) * lerp(0.65, 1.2, faceShade), 0.08, 0.40).toFixed(3)})`}
                strokeWidth="1.65"
                strokeLinecap="round"
                fill="none"
                transform="translate(-0.75, -0.35)"
              />
              {/* Antihelix Y-ridge & crus */}
              <path
                d={earGeometry.antihelix}
                stroke={`rgba(68, 34, 22, ${clamp(0.23 * lerp(0.7, 1.3, faceShade), 0.10, 0.36).toFixed(3)})`}
                strokeWidth="1.35"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={earGeometry.antihelixCrus}
                stroke={`rgba(68, 34, 22, ${clamp(0.17 * lerp(0.7, 1.3, faceShade), 0.08, 0.28).toFixed(3)})`}
                strokeWidth="1.05"
                strokeLinecap="round"
                fill="none"
              />
              {/* Tragus & antitragus cartilage notches */}
              <path
                d={earGeometry.tragus}
                stroke={`rgba(62, 30, 20, ${clamp(0.22 * lerp(0.7, 1.3, faceShade), 0.10, 0.34).toFixed(3)})`}
                strokeWidth="1.2"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={earGeometry.antitragus}
                stroke={`rgba(62, 30, 20, ${clamp(0.16 * lerp(0.7, 1.3, faceShade), 0.08, 0.26).toFixed(3)})`}
                strokeWidth="1.0"
                strokeLinecap="round"
                fill="none"
              />
              {renderEarEarring(rightLitT)}
            </g>
          </g>
        )}

        {/* Sculpted 3/4 Face Volume (facePath itself morphs cheekbone, temple, jaw & chin) */}
        <g>
        {/* Face Base */}
        <path d={facePath} fill={config.skinColor} />

        {/* Soft cheek-to-ear separation contour & ambient shadow for 3D depth */}
        {showEars && (
          <g id="cheek-ear-depth">
            <g opacity={leftCheekLineOpacity.toFixed(3)}>
              <path d={deformedLeftCheekLine} stroke={`rgba(55, 28, 18, ${clamp(0.09 * shadeMult, 0.02, 0.2).toFixed(3)})`} strokeWidth="4.2" strokeLinecap="round" fill="none" />
              <path d={deformedLeftCheekLine} stroke={`rgba(70, 38, 26, ${clamp(0.24 * lerp(0.7, 1.3, faceShade), 0.1, 0.38).toFixed(3)})`} strokeWidth="1.35" strokeLinecap="round" fill="none" />
            </g>
            <g opacity={rightCheekLineOpacity.toFixed(3)}>
              <path d={deformedRightCheekLine} stroke={`rgba(55, 28, 18, ${clamp(0.09 * shadeMult, 0.02, 0.2).toFixed(3)})`} strokeWidth="4.2" strokeLinecap="round" fill="none" />
              <path d={deformedRightCheekLine} stroke={`rgba(70, 38, 26, ${clamp(0.24 * lerp(0.7, 1.3, faceShade), 0.1, 0.38).toFixed(3)})`} strokeWidth="1.35" strokeLinecap="round" fill="none" />
            </g>
          </g>
        )}

        {/* Sculpted facial shading, real 3D directional penumbra, prominent bone catchlights & dynamic expression lines */}
        <g clipPath={`url(#${uid}-faceClip)`}>
          {/* Soft perimeter volumetric face vignette */}
          <path d={facePath} fill={`url(#${uid}-faceVignette)`} opacity="0.72" />

          {/* Unified 3D directional light-to-penumbra-to-umbra projection responding continuously to lightDirection + head yaw & pitch */}
          <path
            d={facePath}
            fill={`url(#${uid}-penumbraFaceGrad)`}
            opacity={clamp(lerp(0.62, 1.0, faceShade), 0.38, 1.0).toFixed(3)}
          />
          <path
            d={facePath}
            fill={`url(#${uid}-studioKeyLight)`}
            opacity={clamp(0.45 + dramaBoost * 0.55, 0.35, 1.0).toFixed(3)}
          />

          {/* 3/4 Sculpted Cheekbones & Turned Facial Planes obeying active lightDirection strictly (zero glow on unlit turned sides) */}
          {yawTurnT > 0.03 && (() => {
            const farCheekLitT = yawDir > 0 ? rightLitT : leftLitT;
            const nearCheekLitT = yawDir > 0 ? leftLitT : rightLitT;
            const farCheekRimOpacity = clamp(
              smoothstep(0.28, 0.82, farCheekLitT) * 0.30 * lerp(0.7, 1.25, faceShade),
              0,
              0.36
            );
            const turnedChinDot = clamp(0.18 * (yawDir * localLx) + 0.28 * localLy + 0.94 * localLz, -1, 1);
            const turnedChinLitT = smoothstep(0.16, 0.76, turnedChinDot);
            return (
            <g opacity={smoothstep(0.03, 0.36, yawTurnT).toFixed(3)}>
              {/* Grazing rim catchlight along the turned far cheekbone silhouette — ONLY when that turned side actually receives light */}
              {farCheekRimOpacity > 0.02 && (
                <path
                  d={`M ${(farCheekEdgeX - yawDir * 4.5).toFixed(2)},${(farCheekEdgeY - 19 - smileCheekLift * 0.6).toFixed(2)} C ${(farCheekEdgeX - yawDir * 0.8).toFixed(2)},${(farCheekEdgeY - 6 - smileCheekLift * 0.7).toFixed(2)}, ${(farCheekEdgeX - yawDir * 1.4).toFixed(2)},${(farCheekEdgeY + 8 - smileCheekLift * 0.6).toFixed(2)}, ${(farCheekEdgeX - yawDir * 7.5).toFixed(2)},${(farCheekEdgeY + 21 - smileCheekLift * 0.4).toFixed(2)}`}
                  stroke={`rgba(255, 248, 240, ${farCheekRimOpacity.toFixed(3)})`}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  fill="none"
                />
              )}
              {/* Warm malar blush modulated by directional illumination on the far cheek */}
              <ellipse
                cx={(farCheekEdgeX - yawDir * 15).toFixed(2)}
                cy={(farCheekEdgeY + 7 - smileCheekLift * 0.85).toFixed(2)}
                rx="16"
                ry="13"
                transform={`rotate(${(yawDir * 14).toFixed(1)} ${(farCheekEdgeX - yawDir * 15).toFixed(2)} ${(farCheekEdgeY + 7).toFixed(1)})`}
                fill={`url(#${uid}-cheekBlush)`}
                opacity={clamp(lerp(0.24, 0.90, farCheekLitT), 0.22, 0.90).toFixed(2)}
              />
              {/* Sculpted sub-malar contour on the turned far cheek (deepens when turned into penumbra) */}
              <ellipse
                cx={(farCheekEdgeX - yawDir * 16).toFixed(2)}
                cy={(farCheekEdgeY + 32 - smileCheekLift * 0.4).toFixed(2)}
                rx="22"
                ry="30"
                transform={`rotate(${(yawDir * 22).toFixed(1)} ${(farCheekEdgeX - yawDir * 16).toFixed(2)} ${(farCheekEdgeY + 32).toFixed(1)})`}
                fill={`url(#${uid}-cheekContour)`}
                opacity={clamp(yawDir > 0 ? rightSideShadowMult : leftSideShadowMult, 0.16, 1.35).toFixed(2)}
              />
              {/* Near-side cheek & zygomatic plane glow — vanishes cleanly when the near cheek is unlit */}
              {nearCheekLitT > 0.12 && (
                <ellipse
                  cx={(nearCheekPlaneX + yawDir * 3).toFixed(2)}
                  cy={(nearCheekPlaneY - 9 - smileCheekLift * 0.85).toFixed(2)}
                  rx="25"
                  ry="18"
                  transform={`rotate(${(-yawDir * 16).toFixed(1)} ${(nearCheekPlaneX + yawDir * 3).toFixed(2)} ${(nearCheekPlaneY - 9).toFixed(1)})`}
                  fill={`url(#${uid}-cheekSpecular3D)`}
                  opacity={clamp(smoothstep(0.12, 0.85, nearCheekLitT) * 1.12, 0, 1.12).toFixed(2)}
                />
              )}
              {/* Sub-malar contour under near cheekbone (deepens cleanly if near side is in penumbra!) */}
              <ellipse
                cx={(nearCheekPlaneX - yawDir * 2).toFixed(2)}
                cy={(nearCheekPlaneY + 24 - smileCheekLift * 0.45).toFixed(2)}
                rx="20"
                ry="13"
                transform={`rotate(${(-yawDir * 24).toFixed(1)} ${(nearCheekPlaneX - yawDir * 2).toFixed(2)} ${(nearCheekPlaneY + 24).toFixed(1)})`}
                fill={`url(#${uid}-cheekContour)`}
                opacity={clamp((yawDir > 0 ? leftSideShadowMult : rightSideShadowMult) * 0.72, 0.14, 1.15).toFixed(2)}
              />
              {/* Soft near mandibular edge separation */}
              <path
                d={`M ${(150 - yawDir * 52).toFixed(2)},${(208 + faceSurfaceShiftY * 0.72).toFixed(2)} C ${(150 - yawDir * 44).toFixed(2)},${(238 + chinPitchY * 0.82).toFixed(2)}, ${(150 - yawDir * 16).toFixed(2)},${(260 + chinPitchY * 0.92).toFixed(2)}, ${(chinApexX - yawDir * 2).toFixed(2)},${((isMale ? 277 : 268) + chinPitchY).toFixed(2)}`}
                stroke={`rgba(58, 28, 16, ${clamp(0.11 * shadeMult * (isBottomLight ? 0.35 : 1.0), 0.02, 0.22).toFixed(3)})`}
                strokeWidth="6.5"
                strokeLinecap="round"
                fill="none"
              />
              {/* Turned 3D chin volume light — strictly vanishes when turning into the unlit shadow side */}
              {turnedChinLitT > 0.04 && (
                <ellipse
                  cx={(chinApexX + localLx * 5.2).toFixed(2)}
                  cy={((isMale ? 263 : 254) + chinPitchY + localLy * 3.8).toFixed(2)}
                  rx={(15 + chinAdj * 2.4).toFixed(2)}
                  ry={(8.5 + chinAdj * 1.4).toFixed(2)}
                  fill={`url(#${uid}-cheekLight)`}
                  opacity={clamp(turnedChinLitT * lerp(0.75, 1.12, bottomLitT), 0, 1.12).toFixed(2)}
                />
              )}
              <ellipse
                cx={(chinApexX - localLx * 9.5).toFixed(2)}
                cy={((isMale ? 266 : 257) + chinPitchY - localLy * 3.6).toFixed(2)}
                rx={(15.5 + chinAdj * 2.0).toFixed(2)}
                ry={(13 + chinAdj * 1.8).toFixed(2)}
                fill={`url(#${uid}-jawShade)`}
                opacity={clamp(lerp(0.75, 1.2, 1 - bottomLitT * 0.45), 0.45, 1.2).toFixed(2)}
              />
            </g>
            );
          })()}

          {/* Subtle top forehead hairline ambient shadow (intensifies on bottom/top light contrast) */}
          <rect x="70" y={72 + faceSurfaceShiftY * 0.55} width="160" height="36" fill={`url(#${uid}-hairlineShadow)`} />

          <g transform={`translate(${(150 + faceSurfaceShiftX).toFixed(2)} ${(175 + faceSurfaceShiftY).toFixed(2)}) scale(${faceSurfaceScaleX.toFixed(4)} ${faceSurfaceScaleY.toFixed(4)}) translate(-150 -175)`}>

          {/* Dramatic temple & upper lateral forehead wrap shading obeying 3D light orientation */}
          <ellipse cx="92" cy="132" rx="23" ry="33" fill={`url(#${uid}-templeShade)`} opacity={clamp(leftSideShadowMult * lerp(0.72, 1.28, topShadowMult / 1.48), 0.1, 1.4).toFixed(2)} />
          <ellipse cx="208" cy="132" rx="23" ry="33" fill={`url(#${uid}-templeShade)`} opacity={clamp(rightSideShadowMult * lerp(0.72, 1.28, topShadowMult / 1.48), 0.1, 1.4).toFixed(2)} />

          {/* Dramatic orbital / supraorbital eye-socket depth (deepest on overhead light & shaded side; lifted on bottom light) */}
          <ellipse
            cx="118"
            cy="147"
            rx="24"
            ry="15"
            transform="rotate(-7 118 147)"
            fill={`url(#${uid}-browOrbitalShade)`}
            opacity={clamp((0.45 + dramaBoost * 0.55) * leftSideShadowMult * (isTopLight ? 1.32 : isBottomLight ? 0.48 : 1.0), 0.08, 1.35).toFixed(2)}
          />
          <ellipse
            cx="182"
            cy="147"
            rx="24"
            ry="15"
            transform="rotate(7 182 147)"
            fill={`url(#${uid}-browOrbitalShade)`}
            opacity={clamp((0.50 + dramaBoost * 0.55) * rightSideShadowMult * (isTopLight ? 1.32 : isBottomLight ? 0.48 : 1.0), 0.08, 1.35).toFixed(2)}
          />

          {/* Sculpted hollow contour beneath cheekbones obeying active light vector */}
          <ellipse
            cx={99 - cheekAdj * 3.5}
            cy={210 - smileCheekLift * 0.6}
            rx={26 + Math.max(0, cheekAdj) * 3.5}
            ry="32"
            transform="rotate(-19 99 210)"
            fill={`url(#${uid}-cheekContour)`}
            opacity={clamp((0.92 + dramaBoost * 0.24) * (1 + cheekAdj * 0.28) * leftSideShadowMult * (isBottomLight ? 0.58 : 1.0), 0.1, 1.45).toFixed(2)}
          />
          <ellipse
            cx={201 + cheekAdj * 3.5}
            cy={210 - smileCheekLift * 0.6}
            rx={26 + Math.max(0, cheekAdj) * 3.5}
            ry="32"
            transform="rotate(19 201 210)"
            fill={`url(#${uid}-cheekContour)`}
            opacity={clamp((0.96 + dramaBoost * 0.26) * (1 + cheekAdj * 0.28) * rightSideShadowMult * (isBottomLight ? 0.58 : 1.0), 0.1, 1.45).toFixed(2)}
          />

          {/* Crisp sculpted zygomatic sub-malar diagonal contour ribbons for cinematic drama */}
          {dramaBoost > 0.08 && (
            <g opacity={clamp(dramaBoost * 0.85, 0, 0.88).toFixed(3)}>
              <path
                d={`M ${88 - cheekAdj * 3},${186 - smileCheekLift * 0.4} Q ${104 - cheekAdj * 2},${206 - smileCheekLift * 0.3} ${118},${222}`}
                stroke={`rgba(52, 22, 12, ${clamp(0.18 * shadeMult * leftSideShadowMult * (isBottomLight ? 0.55 : 1.0), 0.01, 0.46).toFixed(3)})`}
                strokeWidth="7.5"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d={`M ${212 + cheekAdj * 3},${186 - smileCheekLift * 0.4} Q ${196 + cheekAdj * 2},${206 - smileCheekLift * 0.3} ${182},${222}`}
                stroke={`rgba(46, 19, 10, ${clamp(0.20 * shadeMult * rightSideShadowMult * (isBottomLight ? 0.55 : 1.0), 0.01, 0.48).toFixed(3)})`}
                strokeWidth="8.0"
                strokeLinecap="round"
                fill="none"
              />
            </g>
          )}

          {/* Lower jawline side depth shading & sculpted mandibular plane (accentuated by jawDefinition) */}
          <ellipse
            cx="109"
            cy={247 + chinDeltaY * 0.45}
            rx="27"
            ry="17"
            transform="rotate(28 109 247)"
            fill={`url(#${uid}-jawShade)`}
            opacity={clamp(leftSideShadowMult * bottomShadowMult * (0.88 + Math.max(0, jawAdj) * 0.35), 0.08, 1.45).toFixed(2)}
          />
          <ellipse
            cx="191"
            cy={247 + chinDeltaY * 0.45}
            rx="27"
            ry="17"
            transform="rotate(-28 191 247)"
            fill={`url(#${uid}-jawShade)`}
            opacity={clamp(rightSideShadowMult * bottomShadowMult * (0.88 + Math.max(0, jawAdj) * 0.35), 0.08, 1.45).toFixed(2)}
          />
          {/* Sculpted chiseled mandibular ridge & gonial corner contour (especially strong on male jawline) */}
          {jawDefRaw > 0.24 && (
            <g>
              <path
                d={`M ${(95 - jawAdj * 3.8).toFixed(1)},${(205).toFixed(1)} L ${(98 - jawAdj * 4.9).toFixed(1)},${(238 + jawAdj * 2.2).toFixed(1)} L ${(125 - jawAdj * 2.8).toFixed(1)},${(267 + chinDeltaY * 0.55).toFixed(1)}`}
                stroke={`rgba(40, 16, 9, ${clamp((jawDefRaw - 0.20) * (isMale ? 0.38 : 0.18) * shadeMult * lerp(0.55, 1.35, leftSideShadowMult), 0.02, 0.52).toFixed(3)})`}
                strokeWidth={(2.2 + jawDefRaw * 2.6).toFixed(2)}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              <path
                d={`M ${(205 + jawAdj * 3.8).toFixed(1)},${(205).toFixed(1)} L ${(202 + jawAdj * 4.9).toFixed(1)},${(238 + jawAdj * 2.2).toFixed(1)} L ${(175 + jawAdj * 2.8).toFixed(1)},${(267 + chinDeltaY * 0.55).toFixed(1)}`}
                stroke={`rgba(40, 16, 9, ${clamp((jawDefRaw - 0.20) * (isMale ? 0.38 : 0.18) * shadeMult * lerp(0.55, 1.35, rightSideShadowMult), 0.02, 0.52).toFixed(3)})`}
                strokeWidth={(2.2 + jawDefRaw * 2.6).toFixed(2)}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
              {/* Male hollow-cheek / masseter plane contour when jawline is strongly marked */}
              {isMale && jawDefRaw > 0.62 && (
                <>
                  <path
                    d={`M ${(104 - jawAdj * 2.0).toFixed(1)},${(192).toFixed(1)} Q ${(114 - jawAdj * 1.4).toFixed(1)},${(212).toFixed(1)} ${(108 - jawAdj * 2.8).toFixed(1)},${(234 + jawAdj * 1.4).toFixed(1)}`}
                    stroke={`rgba(44, 19, 10, ${clamp((jawDefRaw - 0.60) * 0.24 * shadeMult * leftSideShadowMult, 0, 0.26).toFixed(3)})`}
                    strokeWidth={(3.2 + (jawDefRaw - 0.6) * 3.4).toFixed(2)}
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d={`M ${(196 + jawAdj * 2.0).toFixed(1)},${(192).toFixed(1)} Q ${(186 + jawAdj * 1.4).toFixed(1)},${(212).toFixed(1)} ${(192 + jawAdj * 2.8).toFixed(1)},${(234 + jawAdj * 1.4).toFixed(1)}`}
                    stroke={`rgba(44, 19, 10, ${clamp((jawDefRaw - 0.60) * 0.24 * shadeMult * rightSideShadowMult, 0, 0.26).toFixed(3)})`}
                    strokeWidth={(3.2 + (jawDefRaw - 0.6) * 3.4).toFixed(2)}
                    strokeLinecap="round"
                    fill="none"
                  />
                </>
              )}
              {/* Lit-side crisp mandibular bone highlight */}
              {leftLitT > 0.22 && (
                <path
                  d={`M ${(101 - jawAdj * 3.6).toFixed(1)},${(234 + jawAdj * 1.8).toFixed(1)} L ${(126 - jawAdj * 2.3).toFixed(1)},${(260 + chinDeltaY * 0.5).toFixed(1)}`}
                  stroke={`rgba(255, 246, 236, ${clamp((jawDefRaw - 0.22) * (isMale ? 0.30 : 0.14) * leftLitT, 0, 0.36).toFixed(3)})`}
                  strokeWidth={(2.3 + Math.max(0, jawDefRaw - 0.6) * 1.1).toFixed(2)}
                  strokeLinecap="round"
                  fill="none"
                />
              )}
              {rightLitT > 0.22 && (
                <path
                  d={`M ${(199 + jawAdj * 3.6).toFixed(1)},${(234 + jawAdj * 1.8).toFixed(1)} L ${(174 + jawAdj * 2.3).toFixed(1)},${(260 + chinDeltaY * 0.5).toFixed(1)}`}
                  stroke={`rgba(255, 246, 236, ${clamp((jawDefRaw - 0.22) * (isMale ? 0.30 : 0.14) * rightLitT, 0, 0.36).toFixed(3)})`}
                  strokeWidth={(2.3 + Math.max(0, jawDefRaw - 0.6) * 1.1).toFixed(2)}
                  strokeLinecap="round"
                  fill="none"
                />
              )}
              {isMale && (
                <path
                  d={deformedMaleJawline}
                  stroke={`rgba(45, 20, 11, ${clamp((jawDefRaw - 0.28) * 0.32 * shadeMult, 0, 0.38).toFixed(3)})`}
                  strokeWidth={(1.6 + Math.max(0, jawDefRaw - 0.6) * 1.1).toFixed(2)}
                  strokeLinecap="round"
                  fill="none"
                />
              )}
            </g>
          )}

          {/* Soft natural cheek blush on apples of cheeks */}
          <ellipse
            cx={110 - cheekAdj * 4.2}
            cy={187 - smileCheekLift - cheekAdj * 1.4}
            rx={22 + cheekAdj * 5.0}
            ry={14.5 + cheekAdj * 3.4}
            fill={`url(#${uid}-cheekBlush)`}
            opacity={clamp((1 + cheekAdj * 0.22) * lerp(0.50, 1.15, leftLitT), 0.32, 1.25).toFixed(2)}
          />
          <ellipse
            cx={190 + cheekAdj * 4.2}
            cy={187 - smileCheekLift - cheekAdj * 1.4}
            rx={22 + cheekAdj * 5.0}
            ry={14.5 + cheekAdj * 3.4}
            fill={`url(#${uid}-cheekBlush)`}
            opacity={clamp((1 + cheekAdj * 0.22) * lerp(0.50, 1.15, rightLitT), 0.32, 1.25).toFixed(2)}
          />

          {/* Cheekbone base top light strictly obeying directional illumination (drops to zero on unlit side) */}
          {leftLitT > 0.14 && (
            <ellipse
              cx={113 - cheekAdj * 4.0}
              cy={174 - smileCheekLift - cheekAdj * 1.6 + localLy * 2.4}
              rx={15.5 + cheekAdj * 4.2}
              ry={7.6 + cheekAdj * 2.2}
              transform="rotate(-12 113 174)"
              fill={`url(#${uid}-cheekLight)`}
              opacity={clamp((1 + cheekAdj * 0.35 + dramaBoost * 0.15) * smoothstep(0.14, 0.85, leftLitT) * 1.32, 0, 1.35).toFixed(2)}
            />
          )}
          {rightLitT > 0.14 && (
            <ellipse
              cx={187 + cheekAdj * 4.0}
              cy={174 - smileCheekLift - cheekAdj * 1.6 + localLy * 2.4}
              rx={15.5 + cheekAdj * 4.2}
              ry={7.6 + cheekAdj * 2.2}
              transform="rotate(12 187 174)"
              fill={`url(#${uid}-cheekLight)`}
              opacity={clamp((1 + cheekAdj * 0.35 + dramaBoost * 0.15) * smoothstep(0.14, 0.85, rightLitT) * 1.32, 0, 1.35).toFixed(2)}
            />
          )}

          {/* Prominent Facial Bone Specular Catchlights when turning:
              1) Infraorbital / Malar bone prominence (right below eyes & above cheek fullness)
              2) Chin bone prominence (mental protuberance)
              Strictly Lambertian-gated in 3D head space so turning into the unlit shadow side produces ZERO light projection! */}
          {(() => {
            const malarTurnBoost = lerp(0.22, 1.0, turnBoneGlowT);
            const malarYOffset = isTopLight ? -3.2 : isBottomLight ? 4.2 : -0.8;
            const malarBaseY = 168.5 - smileCheekLift * 0.72 - cheekAdj * 1.5 + malarYOffset;
            const leftMalarX = 113 - cheekAdj * 3.8 + localLx * 3.0;
            const rightMalarX = 187 + cheekAdj * 3.8 + localLx * 3.0;

            // True 3D Lambertian illumination on left infraorbital malar bone, right infraorbital malar bone & chin bone
            const dotLeftMalar = clamp(-0.52 * localLx - 0.22 * localLy + 0.82 * localLz, -1, 1);
            const dotRightMalar = clamp(0.52 * localLx - 0.22 * localLy + 0.82 * localLz, -1, 1);
            const dotChinBone = clamp(0.26 * localLy + 0.96 * localLz, -1, 1);

            const leftMalarLit = smoothstep(0.22, 0.78, dotLeftMalar);
            const rightMalarLit = smoothstep(0.22, 0.78, dotRightMalar);
            const chinBoneLit = smoothstep(0.18, 0.78, dotChinBone);

            const leftMalarStrength = clamp(
              leftMalarLit * malarTurnBoost * lerp(0.72, 1.25, faceShade),
              0,
              1
            );
            const rightMalarStrength = clamp(
              rightMalarLit * malarTurnBoost * lerp(0.72, 1.25, faceShade),
              0,
              1
            );

            // Chin bone prominence specular highlight appears ONLY when the chin actually faces the light source
            const chinBoneX = 150 + localLx * 6.8 + sinY * 2.2;
            const chinBoneY =
              (isMale ? 261 : 252) +
              chinDeltaY * 0.85 +
              (isTopLight ? -3.4 : isBottomLight ? 5.0 : localLy * 2.4);
            const chinBoneStrength = clamp(
              chinBoneLit *
                lerp(0.65, 1.08, bottomLitT) *
                lerp(0.24, 1.0, turnBoneGlowT) *
                lerp(0.72, 1.25, faceShade),
              0,
              1
            );

            return (
              <g>
                {/* Left prominent infraorbital malar bone highlight (strictly lit side only) */}
                {leftMalarStrength > 0.05 && (
                  <g opacity={leftMalarStrength.toFixed(3)}>
                    <ellipse
                      cx={leftMalarX.toFixed(2)}
                      cy={malarBaseY.toFixed(2)}
                      rx={(10.5 + cheekAdj * 2.2 + turnBoneGlowT * 2.0).toFixed(2)}
                      ry={(4.2 + cheekAdj * 0.8).toFixed(2)}
                      transform={`rotate(${(isBottomLight ? 10 : -14).toFixed(1)} ${leftMalarX.toFixed(2)} ${malarBaseY.toFixed(2)})`}
                      fill={`url(#${uid}-boneSpecularGlow)`}
                    />
                    <ellipse
                      cx={(leftMalarX + localLx * 1.4).toFixed(2)}
                      cy={(malarBaseY + localLy * 0.9).toFixed(2)}
                      rx={(4.2 + turnBoneGlowT * 1.4).toFixed(2)}
                      ry="1.75"
                      transform={`rotate(${(isBottomLight ? 8 : -13).toFixed(1)} ${(leftMalarX + localLx * 1.4).toFixed(2)} ${(malarBaseY + localLy * 0.9).toFixed(2)})`}
                      fill="#FFFEFA"
                      opacity={(0.42 * turnBoneGlowT + 0.14).toFixed(3)}
                    />
                  </g>
                )}

                {/* Right prominent infraorbital malar bone highlight (strictly lit side only) */}
                {rightMalarStrength > 0.05 && (
                  <g opacity={rightMalarStrength.toFixed(3)}>
                    <ellipse
                      cx={rightMalarX.toFixed(2)}
                      cy={malarBaseY.toFixed(2)}
                      rx={(10.5 + cheekAdj * 2.2 + turnBoneGlowT * 2.0).toFixed(2)}
                      ry={(4.2 + cheekAdj * 0.8).toFixed(2)}
                      transform={`rotate(${(isBottomLight ? -10 : 14).toFixed(1)} ${rightMalarX.toFixed(2)} ${malarBaseY.toFixed(2)})`}
                      fill={`url(#${uid}-boneSpecularGlow)`}
                    />
                    <ellipse
                      cx={(rightMalarX + localLx * 1.4).toFixed(2)}
                      cy={(malarBaseY + localLy * 0.9).toFixed(2)}
                      rx={(4.2 + turnBoneGlowT * 1.4).toFixed(2)}
                      ry="1.75"
                      transform={`rotate(${(isBottomLight ? -8 : 13).toFixed(1)} ${(rightMalarX + localLx * 1.4).toFixed(2)} ${(malarBaseY + localLy * 0.9).toFixed(2)})`}
                      fill="#FFFEFA"
                      opacity={(0.42 * turnBoneGlowT + 0.14).toFixed(3)}
                    />
                  </g>
                )}

                {/* Prominent chin bone (mental protuberance) catchlight (strictly lit side only — zero glow when turned into shadow) */}
                {chinBoneStrength > 0.05 && (
                  <g opacity={chinBoneStrength.toFixed(3)}>
                    <ellipse
                      cx={chinBoneX.toFixed(2)}
                      cy={chinBoneY.toFixed(2)}
                      rx={(8.8 + chinAdj * 2.0 + turnBoneGlowT * 1.6).toFixed(2)}
                      ry={(3.9 + chinAdj * 0.9).toFixed(2)}
                      transform={`rotate(${(localLx * 12).toFixed(1)} ${chinBoneX.toFixed(2)} ${chinBoneY.toFixed(2)})`}
                      fill={`url(#${uid}-boneSpecularGlow)`}
                    />
                    <ellipse
                      cx={(chinBoneX + localLx * 1.2).toFixed(2)}
                      cy={(chinBoneY + localLy * 0.8).toFixed(2)}
                      rx={(3.8 + turnBoneGlowT * 1.1).toFixed(2)}
                      ry="1.65"
                      fill="#FFFEFA"
                      opacity={(0.40 * turnBoneGlowT + 0.14).toFixed(3)}
                    />
                  </g>
                )}
              </g>
            );
          })()}

          {/* Sculpted forehead & lower-face key highlights shifting physically with active light vector (zero bleed on unlit chin turns) */}
          {(() => {
            const frontChinLitT = smoothstep(0.14, 0.76, clamp(0.28 * localLy + 0.96 * localLz, -1, 1));
            return (
              <>
                <ellipse
                  cx={(150 + localLx * 24).toFixed(2)}
                  cy={(107 + localLy * 9).toFixed(2)}
                  rx="28"
                  ry="13"
                  fill={`url(#${uid}-cheekLight)`}
                  opacity={clamp((0.68 + dramaBoost * 0.25) * topLightMult * smoothstep(-0.08, 0.55, localLz), 0, 1.0).toFixed(2)}
                />
                {frontChinLitT > 0.04 && (
                  <ellipse
                    cx={(150 + localLx * 10).toFixed(2)}
                    cy={((isMale ? 265 : 255) + chinDeltaY * 0.85 + localLy * 4).toFixed(2)}
                    rx={13.5 + chinAdj * 3.2}
                    ry={6.2 + chinAdj * 1.6}
                    fill={`url(#${uid}-cheekLight)`}
                    opacity={clamp((0.76 + dramaBoost * 0.2) * frontChinLitT * lerp(0.55, 1.15, bottomLitT) * (1 - yawTurnT * 0.35), 0, 1.0).toFixed(2)}
                  />
                )}
              </>
            );
          })()}

          {/* Dynamic Bigode Chinês (Nasolabial fold) — moves & flexes in real time with speech articulation, intonation & emotions */}
          {nasolabialOpacity > 0.03 && (() => {
            const topOut = mouthSpreadShift * 0.24;
            const topLift = smileCheekLift * 0.42 + speechStress * 0.85;
            const midOut = mouthSpreadShift * 0.72;
            const midYShift = -smileCheekLift * 0.34 + mouthDropShift * 0.22;
            const botOut = mouthSpreadShift * 0.56;
            const botYShift = cornerY * 0.30 + mouthDropShift * 0.56 - smileCheekLift * 0.16;

            const lTopX = 136 - topOut;
            const lTopY = 196 - topLift;
            const lC1X = 124 - midOut * 0.72;
            const lC1Y = 206 + midYShift * 0.75;
            const lC2X = 119 - midOut;
            const lC2Y = 220 + midYShift;
            const lBotX = 122 - botOut;
            const lBotY = 234 + botYShift;

            const rTopX = 164 + topOut;
            const rC1X = 176 + midOut * 0.72;
            const rC2X = 181 + midOut;
            const rBotX = 178 + botOut;

            return (
              <g opacity={nasolabialOpacity.toFixed(2)}>
                {/* Soft outer highlight edge for natural 3D skin fold */}
                <path
                  d={`M${(lTopX - 2).toFixed(2)},${(lTopY - 1).toFixed(2)} C ${(lC1X - 2).toFixed(2)},${(lC1Y - 1).toFixed(2)}, ${(lC2X - 2.6).toFixed(2)},${(lC2Y - 1).toFixed(2)}, ${(lBotX - 2.5).toFixed(2)},${lBotY.toFixed(2)}`}
                  stroke="rgba(255, 255, 255, 0.16)"
                  strokeWidth="3.0"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d={`M${(rTopX + 2).toFixed(2)},${(lTopY - 1).toFixed(2)} C ${(rC1X + 2).toFixed(2)},${(lC1Y - 1).toFixed(2)}, ${(rC2X + 2.6).toFixed(2)},${(lC2Y - 1).toFixed(2)}, ${(rBotX + 2.5).toFixed(2)},${lBotY.toFixed(2)}`}
                  stroke="rgba(255, 255, 255, 0.16)"
                  strokeWidth="3.0"
                  strokeLinecap="round"
                  fill="none"
                />
                {/* Soft wide ambient shadow along nasolabial crease */}
                <path
                  d={`M${lTopX.toFixed(2)},${lTopY.toFixed(2)} C ${lC1X.toFixed(2)},${lC1Y.toFixed(2)}, ${lC2X.toFixed(2)},${lC2Y.toFixed(2)}, ${lBotX.toFixed(2)},${lBotY.toFixed(2)}`}
                  stroke="rgba(78, 38, 25, 0.14)"
                  strokeWidth="4.4"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d={`M${rTopX.toFixed(2)},${lTopY.toFixed(2)} C ${rC1X.toFixed(2)},${lC1Y.toFixed(2)}, ${rC2X.toFixed(2)},${lC2Y.toFixed(2)}, ${rBotX.toFixed(2)},${lBotY.toFixed(2)}`}
                  stroke="rgba(78, 38, 25, 0.14)"
                  strokeWidth="4.4"
                  strokeLinecap="round"
                  fill="none"
                />
                {/* Defined fine inner nasolabial expression crease */}
                <path
                  d={`M${lTopX.toFixed(2)},${(lTopY + 1).toFixed(2)} C ${(lC1X + 0.8).toFixed(2)},${(lC1Y + 0.8).toFixed(2)}, ${(lC2X + 0.8).toFixed(2)},${lC2Y.toFixed(2)}, ${(lBotX + 0.4).toFixed(2)},${(lBotY - 1).toFixed(2)}`}
                  stroke="rgba(72, 34, 22, 0.28)"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d={`M${rTopX.toFixed(2)},${(lTopY + 1).toFixed(2)} C ${(rC1X - 0.8).toFixed(2)},${(lC1Y + 0.8).toFixed(2)}, ${(rC2X - 0.8).toFixed(2)},${lC2Y.toFixed(2)}, ${(rBotX - 0.4).toFixed(2)},${(lBotY - 1).toFixed(2)}`}
                  stroke="rgba(72, 34, 22, 0.28)"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            );
          })()}

          {/* Dynamic cheek dimples & perioral speech brackets following mouth width, opening & intonation */}
          {cheekMarkOpacity > 0.04 && (() => {
            const dx = mouthSpreadShift * 0.65;
            const dy = -smileCheekLift * 0.44 + mouthDropShift * 0.26;
            const curveBow = 2.0 + Math.max(0, mouthSpreadNorm) * 2.2 + smileIntensity * 1.8;
            return (
              <g opacity={cheekMarkOpacity.toFixed(2)}>
                <path
                  d={`M${(113 - dx).toFixed(2)},${(208 + dy).toFixed(2)} C ${(109 - dx - curveBow * 0.45).toFixed(2)},${(216 + dy * 0.85).toFixed(2)}, ${(110 - dx - curveBow * 0.35).toFixed(2)},${(224 + dy * 0.72 + mouthDropShift * 0.25).toFixed(2)}, ${(114 - dx * 0.7).toFixed(2)},${(230 + dy * 0.6 + mouthDropShift * 0.42).toFixed(2)}`}
                  stroke="rgba(76, 38, 26, 0.22)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d={`M${(187 + dx).toFixed(2)},${(208 + dy).toFixed(2)} C ${(191 + dx + curveBow * 0.45).toFixed(2)},${(216 + dy * 0.85).toFixed(2)}, ${(190 + dx + curveBow * 0.35).toFixed(2)},${(224 + dy * 0.72 + mouthDropShift * 0.25).toFixed(2)}, ${(186 + dx * 0.7).toFixed(2)},${(230 + dy * 0.6 + mouthDropShift * 0.42).toFixed(2)}`}
                  stroke="rgba(76, 38, 26, 0.22)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  fill="none"
                />
                {/* Subtle dimple depth shadows on outer cheek */}
                <ellipse cx={(111 - dx).toFixed(2)} cy={(219 + dy * 0.85).toFixed(2)} rx="3.2" ry="6.5" fill="rgba(74, 36, 24, 0.09)" />
                <ellipse cx={(189 + dx).toFixed(2)} cy={(219 + dy * 0.85).toFixed(2)} rx="3.2" ry="6.5" fill="rgba(74, 36, 24, 0.09)" />
              </g>
            );
          })()}

          {/* Dynamic marionette & mouth-corner expression lines moving with jaw opening, speech & emotion */}
          {marionetteOpacity > 0.04 && (() => {
            const mOut = mouthSpreadShift * 0.48;
            const mTopY = 234 + cornerY * 0.35 + mouthDropShift * 0.48;
            const mBotY = 253 + mouthDropShift * 0.68 + exprWeights.sad * 2.2;
            return (
              <g opacity={marionetteOpacity.toFixed(2)}>
                <path
                  d={`M${(126 - mOut).toFixed(2)},${mTopY.toFixed(2)} C ${(123 - mOut * 0.85).toFixed(2)},${lerp(mTopY, mBotY, 0.42).toFixed(2)}, ${(123 - mOut * 0.55).toFixed(2)},${lerp(mTopY, mBotY, 0.74).toFixed(2)}, ${(125 - mOut * 0.35).toFixed(2)},${mBotY.toFixed(2)}`}
                  stroke="rgba(72, 34, 22, 0.20)"
                  strokeWidth="1.45"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d={`M${(174 + mOut).toFixed(2)},${mTopY.toFixed(2)} C ${(177 + mOut * 0.85).toFixed(2)},${lerp(mTopY, mBotY, 0.42).toFixed(2)}, ${(177 + mOut * 0.55).toFixed(2)},${lerp(mTopY, mBotY, 0.74).toFixed(2)}, ${(175 + mOut * 0.35).toFixed(2)},${mBotY.toFixed(2)}`}
                  stroke="rgba(72, 34, 22, 0.20)"
                  strokeWidth="1.45"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            );
          })()}

          {/* Dynamic outer-eye expression crinkles ("pés de galinha") + subtle lower-lid smile/speech creases */}
          {(crowsFeetOpacity > 0.04 || underEyeCreaseOpacity > 0.04) && (() => {
            const fan = eyeCrinkleFan;
            const ey = eyeSquintShiftY;
            const lBaseX = 96.5;
            const rBaseX = 203.5;
            return (
              <g>
                {crowsFeetOpacity > 0.04 && (
                  <g opacity={crowsFeetOpacity.toFixed(2)}>
                    {/* Left outer-eye dynamic crow's feet (3 fanning crinkles flexing with speech emphasis & emotion) */}
                    <path
                      d={`M${lBaseX},${(149.2 + ey).toFixed(2)} Q ${(91.2 - fan * 0.45).toFixed(2)},${(147.8 + ey - fan * 0.45).toFixed(2)} ${(86.8 - fan * 0.9).toFixed(2)},${(145.2 + ey - fan * 0.72).toFixed(2)}`}
                      stroke="rgba(78, 40, 28, 0.21)"
                      strokeWidth="1.1"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <path
                      d={`M${lBaseX},${(152.2 + ey).toFixed(2)} Q ${(90.8 - fan * 0.5).toFixed(2)},${(152.2 + ey - fan * 0.1).toFixed(2)} ${(85.8 - fan * 1.0).toFixed(2)},${(152.6 + ey + fan * 0.12).toFixed(2)}`}
                      stroke="rgba(78, 40, 28, 0.23)"
                      strokeWidth="1.15"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <path
                      d={`M${lBaseX},${(155.0 + ey).toFixed(2)} Q ${(91.4 - fan * 0.42).toFixed(2)},${(156.2 + ey + fan * 0.35).toFixed(2)} ${(87.4 - fan * 0.85).toFixed(2)},${(158.8 + ey + fan * 0.68).toFixed(2)}`}
                      stroke="rgba(78, 40, 28, 0.18)"
                      strokeWidth="1.0"
                      strokeLinecap="round"
                      fill="none"
                    />
                    {/* Right outer-eye dynamic crow's feet */}
                    <path
                      d={`M${rBaseX},${(149.2 + ey).toFixed(2)} Q ${(208.8 + fan * 0.45).toFixed(2)},${(147.8 + ey - fan * 0.45).toFixed(2)} ${(213.2 + fan * 0.9).toFixed(2)},${(145.2 + ey - fan * 0.72).toFixed(2)}`}
                      stroke="rgba(78, 40, 28, 0.21)"
                      strokeWidth="1.1"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <path
                      d={`M${rBaseX},${(152.2 + ey).toFixed(2)} Q ${(209.2 + fan * 0.5).toFixed(2)},${(152.2 + ey - fan * 0.1).toFixed(2)} ${(214.2 + fan * 1.0).toFixed(2)},${(152.6 + ey + fan * 0.12).toFixed(2)}`}
                      stroke="rgba(78, 40, 28, 0.23)"
                      strokeWidth="1.15"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <path
                      d={`M${rBaseX},${(155.0 + ey).toFixed(2)} Q ${(208.6 + fan * 0.42).toFixed(2)},${(156.2 + ey + fan * 0.35).toFixed(2)} ${(212.6 + fan * 0.85).toFixed(2)},${(158.8 + ey + fan * 0.68).toFixed(2)}`}
                      stroke="rgba(78, 40, 28, 0.18)"
                      strokeWidth="1.0"
                      strokeLinecap="round"
                      fill="none"
                    />
                  </g>
                )}
                {/* Delicate lower-eyelid orbicularis smile/speech expression crease right beneath each eye */}
                {underEyeCreaseOpacity > 0.04 && (
                  <g opacity={underEyeCreaseOpacity.toFixed(2)}>
                    <path
                      d={`M103,${(160.5 + ey * 0.75).toFixed(2)} Q 116,${(164.0 + ey * 0.95 - smileCheekLift * 0.35).toFixed(2)} 130,${(160.2 + ey * 0.6).toFixed(2)}`}
                      stroke="rgba(76, 38, 26, 0.18)"
                      strokeWidth="1.1"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <path
                      d={`M197,${(160.5 + ey * 0.75).toFixed(2)} Q 184,${(164.0 + ey * 0.95 - smileCheekLift * 0.35).toFixed(2)} 170,${(160.2 + ey * 0.6).toFixed(2)}`}
                      stroke="rgba(76, 38, 26, 0.18)"
                      strokeWidth="1.1"
                      strokeLinecap="round"
                      fill="none"
                    />
                  </g>
                )}
              </g>
            );
          })()}

          {/* Configurable Inter-Eye Glabella Crease ("vinco entre os olhos") & Dynamic Forehead Expression Lines */}
          {glabellaCreaseStrength > 0.04 && (
            <g opacity={glabellaCreaseStrength.toFixed(3)}>
              {/* Soft glabella anatomical pocket shadow between inner brows */}
              <ellipse
                cx="150"
                cy={(132.5 + eyebrowVPos * 0.45).toFixed(2)}
                rx={glabellaStyle === 'deep' ? 15 : 13}
                ry={glabellaStyle === 'deep' ? 10.5 : 9}
                fill={`url(#${uid}-glabellaShade)`}
              />

              {/* Single subtle inter-brow vertical crease */}
              {glabellaStyle === 'single' && (
                <g>
                  <path
                    d={`M151.6,${(124.5 + eyebrowVPos * 0.48).toFixed(2)} C 151.3,${(129.8 + eyebrowVPos * 0.48).toFixed(2)}, 151.4,${(134.5 + eyebrowVPos * 0.48).toFixed(2)}, 151.6,${(138.8 + eyebrowVPos * 0.48).toFixed(2)}`}
                    stroke="rgba(255, 255, 255, 0.16)"
                    strokeWidth="2.0"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d={`M150,${(124.2 + eyebrowVPos * 0.48).toFixed(2)} C 149.7,${(129.8 + eyebrowVPos * 0.48).toFixed(2)}, 149.8,${(134.6 + eyebrowVPos * 0.48).toFixed(2)}, 150.1,${(139.0 + eyebrowVPos * 0.48).toFixed(2)}`}
                    stroke="rgba(72, 34, 21, 0.14)"
                    strokeWidth="3.6"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d={`M150,${(124.8 + eyebrowVPos * 0.48).toFixed(2)} C 149.7,${(129.8 + eyebrowVPos * 0.48).toFixed(2)}, 149.8,${(134.6 + eyebrowVPos * 0.48).toFixed(2)}, 150.1,${(138.6 + eyebrowVPos * 0.48).toFixed(2)}`}
                    stroke="rgba(70, 32, 20, 0.30)"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    fill="none"
                  />
                </g>
              )}

              {/* Classic anatomical bilateral "11" glabella creases (also activates naturally on furrow expressions) */}
              {(glabellaStyle === 'double' || glabellaStyle === 'deep' || (glabellaStyle === 'none' && furrowIntensity > 0.05)) && (
                <g>
                  {/* Subtle raised skin highlight mound between the two creases */}
                  <ellipse
                    cx="150"
                    cy={(131.5 + eyebrowVPos * 0.48).toFixed(2)}
                    rx="2.3"
                    ry="6.2"
                    fill="rgba(255, 255, 255, 0.15)"
                  />
                  {/* Soft ambient fold shadows */}
                  <path
                    d={`M${(146.2 + furrowIntensity * 0.6).toFixed(2)},${(123.8 + eyebrowVPos * 0.48).toFixed(2)} C ${(145.6 + furrowIntensity * 0.5).toFixed(2)},${(129.5 + eyebrowVPos * 0.48).toFixed(2)}, ${(146.2 + furrowIntensity * 0.4).toFixed(2)},${(134.8 + eyebrowVPos * 0.48).toFixed(2)}, 147.3,${(139.2 + eyebrowVPos * 0.48).toFixed(2)}`}
                    stroke="rgba(70, 32, 20, 0.14)"
                    strokeWidth={glabellaStyle === 'deep' ? '4.0' : '3.2'}
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d={`M${(153.8 - furrowIntensity * 0.6).toFixed(2)},${(123.8 + eyebrowVPos * 0.48).toFixed(2)} C ${(154.4 - furrowIntensity * 0.5).toFixed(2)},${(129.5 + eyebrowVPos * 0.48).toFixed(2)}, ${(153.8 - furrowIntensity * 0.4).toFixed(2)},${(134.8 + eyebrowVPos * 0.48).toFixed(2)}, 152.7,${(139.2 + eyebrowVPos * 0.48).toFixed(2)}`}
                    stroke="rgba(70, 32, 20, 0.14)"
                    strokeWidth={glabellaStyle === 'deep' ? '4.0' : '3.2'}
                    strokeLinecap="round"
                    fill="none"
                  />
                  {/* Defined sculpted "11" inner crease lines */}
                  <path
                    d={`M${(146.4 + furrowIntensity * 0.6).toFixed(2)},${(124.4 + eyebrowVPos * 0.48).toFixed(2)} C ${(145.8 + furrowIntensity * 0.5).toFixed(2)},${(129.5 + eyebrowVPos * 0.48).toFixed(2)}, ${(146.3 + furrowIntensity * 0.4).toFixed(2)},${(134.6 + eyebrowVPos * 0.48).toFixed(2)}, 147.3,${(138.8 + eyebrowVPos * 0.48).toFixed(2)}`}
                    stroke={`rgba(68, 30, 18, ${glabellaStyle === 'deep' ? '0.36' : '0.28'})`}
                    strokeWidth={glabellaStyle === 'deep' ? '1.4' : '1.2'}
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d={`M${(153.6 - furrowIntensity * 0.6).toFixed(2)},${(124.4 + eyebrowVPos * 0.48).toFixed(2)} C ${(154.2 - furrowIntensity * 0.5).toFixed(2)},${(129.5 + eyebrowVPos * 0.48).toFixed(2)}, ${(153.7 - furrowIntensity * 0.4).toFixed(2)},${(134.6 + eyebrowVPos * 0.48).toFixed(2)}, 152.7,${(138.8 + eyebrowVPos * 0.48).toFixed(2)}`}
                    stroke={`rgba(68, 30, 18, ${glabellaStyle === 'deep' ? '0.36' : '0.28'})`}
                    strokeWidth={glabellaStyle === 'deep' ? '1.4' : '1.2'}
                    strokeLinecap="round"
                    fill="none"
                  />
                  {/* Horizontal procerus bridge crease at nasal root for deep expressive style */}
                  {glabellaStyle === 'deep' && (
                    <g>
                      <path
                        d={`M144.8,${(140.4 + eyebrowVPos * 0.35).toFixed(2)} Q 150,${(142.0 + eyebrowVPos * 0.35).toFixed(2)} 155.2,${(140.4 + eyebrowVPos * 0.35).toFixed(2)}`}
                        stroke="rgba(68, 30, 18, 0.24)"
                        strokeWidth="1.25"
                        strokeLinecap="round"
                        fill="none"
                      />
                      <path
                        d={`M145.5,${(139.2 + eyebrowVPos * 0.35).toFixed(2)} Q 150,${(140.6 + eyebrowVPos * 0.35).toFixed(2)} 154.5,${(139.2 + eyebrowVPos * 0.35).toFixed(2)}`}
                        stroke="rgba(255, 255, 255, 0.14)"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        fill="none"
                      />
                    </g>
                  )}
                </g>
              )}
            </g>
          )}

          {/* Dynamic Forehead Expression Lines (frontalis creases flexing smoothly with speech intonation, emphasis & brow lift) */}
          {foreheadExprStrength > 0.04 && (
            <g opacity={foreheadExprStrength.toFixed(3)}>
              {/* Lower frontalis expression crease arching softly above both brows */}
              <path
                d={`M118,${(111.5 + eyebrowVPos * 0.30 + foreheadSpeechRipple * 0.7).toFixed(2)} C 130,${(107.2 + eyebrowVPos * 0.28 + foreheadSpeechRipple).toFixed(2)}, 142,${(109.2 + eyebrowVPos * 0.28 + foreheadSpeechRipple * 0.85).toFixed(2)}, 150,${(109.5 + eyebrowVPos * 0.28 + foreheadSpeechRipple * 0.85).toFixed(2)} C 158,${(109.2 + eyebrowVPos * 0.28 + foreheadSpeechRipple * 0.85).toFixed(2)}, 170,${(107.2 + eyebrowVPos * 0.28 + foreheadSpeechRipple).toFixed(2)}, 182,${(111.5 + eyebrowVPos * 0.30 + foreheadSpeechRipple * 0.7).toFixed(2)}`}
                stroke="rgba(255, 255, 255, 0.13)"
                strokeWidth="2.0"
                strokeLinecap="round"
                fill="none"
                transform="translate(0, -1.2)"
              />
              <path
                d={`M118,${(111.5 + eyebrowVPos * 0.30 + foreheadSpeechRipple * 0.7).toFixed(2)} C 130,${(107.2 + eyebrowVPos * 0.28 + foreheadSpeechRipple).toFixed(2)}, 142,${(109.2 + eyebrowVPos * 0.28 + foreheadSpeechRipple * 0.85).toFixed(2)}, 150,${(109.5 + eyebrowVPos * 0.28 + foreheadSpeechRipple * 0.85).toFixed(2)} C 158,${(109.2 + eyebrowVPos * 0.28 + foreheadSpeechRipple * 0.85).toFixed(2)}, 170,${(107.2 + eyebrowVPos * 0.28 + foreheadSpeechRipple).toFixed(2)}, 182,${(111.5 + eyebrowVPos * 0.30 + foreheadSpeechRipple * 0.7).toFixed(2)}`}
                stroke="rgba(74, 36, 22, 0.23)"
                strokeWidth="1.25"
                strokeLinecap="round"
                fill="none"
              />
              {/* Mid frontalis expression line */}
              <path
                d={`M124,${(103.8 + eyebrowVPos * 0.24 + foreheadSpeechRipple * 0.6).toFixed(2)} C 134,${(100.2 + eyebrowVPos * 0.22 + foreheadSpeechRipple * 0.8).toFixed(2)}, 144,${(101.6 + eyebrowVPos * 0.22 + foreheadSpeechRipple * 0.7).toFixed(2)}, 150,${(101.8 + eyebrowVPos * 0.22 + foreheadSpeechRipple * 0.7).toFixed(2)} C 156,${(101.6 + eyebrowVPos * 0.22 + foreheadSpeechRipple * 0.7).toFixed(2)}, 166,${(100.2 + eyebrowVPos * 0.22 + foreheadSpeechRipple * 0.8).toFixed(2)}, 176,${(103.8 + eyebrowVPos * 0.24 + foreheadSpeechRipple * 0.6).toFixed(2)}`}
                stroke="rgba(74, 36, 22, 0.18)"
                strokeWidth="1.1"
                strokeLinecap="round"
                fill="none"
              />
              {/* Upper delicate forehead expression line for higher forehead setting, surprise, or strong vocal emphasis */}
              {(glabellaStyle === 'deep' || surpriseIntensity > 0.18 || foreheadLineSetting > 0.55 || speechStress > 0.35) && (
                <path
                  d={`M132,${(96.8 + eyebrowVPos * 0.18 + foreheadSpeechRipple * 0.5).toFixed(2)} Q 150,${(93.8 + eyebrowVPos * 0.18 + foreheadSpeechRipple * 0.7).toFixed(2)} 168,${(96.8 + eyebrowVPos * 0.18 + foreheadSpeechRipple * 0.5).toFixed(2)}`}
                  stroke="rgba(74, 36, 22, 0.15)"
                  strokeWidth="1.0"
                  strokeLinecap="round"
                  fill="none"
                />
              )}
            </g>
          )}

          {/* Soft chin & lower-jaw perimeter depth via zero-blur soft radial gradient */}
          <ellipse
            cx={150 + sinY * 2.5 - localLx * 4}
            cy={(isMale ? 286 : 270) + chinDeltaY * 0.8 + lowerInnerMidY * 0.22}
            rx={(isMale ? 44 : 34) + chinAdj * 5.0}
            ry="20"
            fill={isBottomLight ? `url(#${uid}-chinSoftGlow)` : `url(#${uid}-chinSoftShade)`}
            opacity={
              isBottomLight
                ? clamp(0.20 * lerp(0.6, 1.35, faceShade), 0.06, 0.30).toFixed(2)
                : clamp((0.18 * shadeMult + pitchUpT * 0.16) * bottomShadowMult, 0.03, 0.54).toFixed(2)
            }
          />

          {/* Procedural Skin Texture Layer (clipped to faceClip & locked to 3D facial surface) */}
          {skinTexIntensity > 0.01 && (
            <g pointerEvents="none">
              {/* Base skin grain / pore layer */}
              {activeSkinTexture === 'natural' && (
                <>
                  <rect
                    x="60"
                    y="62"
                    width="180"
                    height="236"
                    fill={`url(#${uid}-skinPoresPattern)`}
                    opacity={(skinTexIntensity * 0.56).toFixed(3)}
                  />
                  {/* Anatomically denser T-zone & medial cheek micro-pores */}
                  <ellipse cx="122" cy="190" rx="22" ry="18" fill={`url(#${uid}-skinPoresPattern)`} opacity={(skinTexIntensity * 0.52).toFixed(3)} />
                  <ellipse cx="178" cy="190" rx="22" ry="18" fill={`url(#${uid}-skinPoresPattern)`} opacity={(skinTexIntensity * 0.52).toFixed(3)} />
                  <ellipse cx="150" cy="108" rx="30" ry="16" fill={`url(#${uid}-skinPoresPattern)`} opacity={(skinTexIntensity * 0.42).toFixed(3)} />
                  <ellipse cx="150" cy="252" rx="18" ry="12" fill={`url(#${uid}-skinPoresPattern)`} opacity={(skinTexIntensity * 0.44).toFixed(3)} />
                </>
              )}

              {activeSkinTexture === 'freckles' && (
                <>
                  <rect
                    x="60"
                    y="62"
                    width="180"
                    height="236"
                    fill={`url(#${uid}-skinPoresPattern)`}
                    opacity={(skinTexIntensity * 0.34).toFixed(3)}
                  />
                  <g opacity={clamp(0.28 + skinTexIntensity * 0.72, 0.25, 1).toFixed(3)}>
                    {FRECKLE_POINTS.map((f, idx) => (
                      <ellipse
                        key={idx}
                        cx={f.x}
                        cy={f.y}
                        rx={(f.r * (0.85 + skinTexIntensity * 0.25)).toFixed(2)}
                        ry={(f.r * (0.76 + skinTexIntensity * 0.22)).toFixed(2)}
                        fill={freckleColor}
                        fillOpacity={(f.o * (0.45 + skinTexIntensity * 0.65)).toFixed(3)}
                      />
                    ))}
                  </g>
                </>
              )}

              {activeSkinTexture === 'dewy' && (
                <>
                  <rect
                    x="60"
                    y="62"
                    width="180"
                    height="236"
                    fill={`url(#${uid}-skinPoresPattern)`}
                    opacity={(skinTexIntensity * 0.30).toFixed(3)}
                  />
                  {/* Luminous hydrated skin catchlights responding to 3D light direction */}
                  <ellipse
                    cx={(114 + localLx * 5).toFixed(2)}
                    cy={(180 - smileCheekLift * 0.65 + localLy * 3).toFixed(2)}
                    rx="20"
                    ry="11"
                    transform={`rotate(-14 114 180)`}
                    fill={`url(#${uid}-dewySkinGlow)`}
                    opacity={clamp(skinTexIntensity * 0.85 * lerp(0.55, 1.15, leftLitT), 0.12, 0.92).toFixed(3)}
                  />
                  <ellipse
                    cx={(186 + localLx * 5).toFixed(2)}
                    cy={(180 - smileCheekLift * 0.65 + localLy * 3).toFixed(2)}
                    rx="20"
                    ry="11"
                    transform={`rotate(14 186 180)`}
                    fill={`url(#${uid}-dewySkinGlow)`}
                    opacity={clamp(skinTexIntensity * 0.85 * lerp(0.55, 1.15, rightLitT), 0.12, 0.92).toFixed(3)}
                  />
                  <ellipse
                    cx={(150 + localLx * 6).toFixed(2)}
                    cy={(106 + localLy * 4).toFixed(2)}
                    rx="28"
                    ry="13"
                    fill={`url(#${uid}-dewySkinGlow)`}
                    opacity={(skinTexIntensity * 0.66).toFixed(3)}
                  />
                  <ellipse
                    cx={(150 + localLx * 3).toFixed(2)}
                    cy={(252 + chinDeltaY * 0.5).toFixed(2)}
                    rx="14"
                    ry="8"
                    fill={`url(#${uid}-dewySkinGlow)`}
                    opacity={(skinTexIntensity * 0.62).toFixed(3)}
                  />
                </>
              )}

              {activeSkinTexture === 'matte' && (
                <>
                  {/* Soft powdered diffusing veil muting harsh shine */}
                  <rect
                    x="60"
                    y="62"
                    width="180"
                    height="236"
                    fill={config.skinColor}
                    opacity={(skinTexIntensity * 0.18).toFixed(3)}
                  />
                  <rect
                    x="60"
                    y="62"
                    width="180"
                    height="236"
                    fill={`url(#${uid}-skinVelvetPattern)`}
                    opacity={(skinTexIntensity * 0.78).toFixed(3)}
                  />
                </>
              )}

              {activeSkinTexture === 'textured' && (
                <>
                  <rect
                    x="60"
                    y="62"
                    width="180"
                    height="236"
                    fill={`url(#${uid}-skinRichPattern)`}
                    opacity={(skinTexIntensity * 0.82).toFixed(3)}
                  />
                  <ellipse cx="122" cy="192" rx="25" ry="20" fill={`url(#${uid}-skinPoresPattern)`} opacity={(skinTexIntensity * 0.68).toFixed(3)} />
                  <ellipse cx="178" cy="192" rx="25" ry="20" fill={`url(#${uid}-skinPoresPattern)`} opacity={(skinTexIntensity * 0.68).toFixed(3)} />
                  <ellipse cx="150" cy="108" rx="34" ry="18" fill={`url(#${uid}-skinPoresPattern)`} opacity={(skinTexIntensity * 0.54).toFixed(3)} />
                  <ellipse cx="150" cy="252" rx="21" ry="14" fill={`url(#${uid}-skinPoresPattern)`} opacity={(skinTexIntensity * 0.56).toFixed(3)} />
                  {/* Subtle natural portrait beauty marks / skin character specks */}
                  <circle cx="116.8" cy="194.2" r="1.15" fill={freckleColor} fillOpacity={(skinTexIntensity * 0.52).toFixed(3)} />
                  <circle cx="184.4" cy="216.6" r="0.95" fill={freckleColor} fillOpacity={(skinTexIntensity * 0.44).toFixed(3)} />
                  <circle cx="124.2" cy="116.5" r="0.80" fill={freckleColor} fillOpacity={(skinTexIntensity * 0.34).toFixed(3)} />
                </>
              )}
            </g>
          )}
          {/* Playful puffed cheeks inflation blush & 3D spherical sheen during 'puffed_cheeks_pout' */}
          {cheekPuffAmount > 0.05 && (
            <g opacity={clamp(cheekPuffAmount, 0, 1).toFixed(3)}>
              <ellipse
                cx="109"
                cy="206"
                rx={(19 + cheekPuffAmount * 6.5).toFixed(2)}
                ry={(16 + cheekPuffAmount * 5.2).toFixed(2)}
                fill={`url(#${uid}-cheekBlush)`}
                opacity="0.95"
              />
              <ellipse
                cx="191"
                cy="206"
                rx={(19 + cheekPuffAmount * 6.5).toFixed(2)}
                ry={(16 + cheekPuffAmount * 5.2).toFixed(2)}
                fill={`url(#${uid}-cheekBlush)`}
                opacity="0.95"
              />
              <ellipse
                cx="111"
                cy="201"
                rx={(11 + cheekPuffAmount * 3.5).toFixed(2)}
                ry={(8 + cheekPuffAmount * 2.5).toFixed(2)}
                fill={`url(#${uid}-cheekLight)`}
                opacity="0.72"
              />
              <ellipse
                cx="189"
                cy="201"
                rx={(11 + cheekPuffAmount * 3.5).toFixed(2)}
                ry={(8 + cheekPuffAmount * 2.5).toFixed(2)}
                fill={`url(#${uid}-cheekLight)`}
                opacity="0.72"
              />
              <path
                d="M 96,213 Q 106,225 120,223"
                stroke="rgba(76, 36, 24, 0.24)"
                strokeWidth="1.5"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M 204,213 Q 194,225 180,223"
                stroke="rgba(76, 36, 24, 0.24)"
                strokeWidth="1.5"
                strokeLinecap="round"
                fill="none"
              />
            </g>
          )}
          {/* Character beauty marks, dimples & skin marks on cheek, under-eye and chin surface */}
          {activeBeautyMarks !== 'none' && (
            <g>
              {(activeBeautyMarks === 'cheek-lip' || activeBeautyMarks === 'scattered') && (
                <>
                  {/* Classic high-cheekbone beauty mark */}
                  <circle cx="111.5" cy="182.5" r="2.15" fill={beautyMarkHalo} opacity="0.34" />
                  <ellipse cx="111.5" cy="182.5" rx="1.55" ry="1.45" fill={beautyMarkColor} opacity="0.88" />
                  <circle cx="111.0" cy="182.0" r="0.36" fill="rgba(255, 240, 230, 0.26)" />
                </>
              )}
              {activeBeautyMarks === 'under-eye' && (
                <>
                  {/* Delicate teardrop beauty mark just beneath the outer lower lash line */}
                  <circle cx="109.2" cy="166.4" r="2.05" fill={beautyMarkHalo} opacity="0.34" />
                  <ellipse cx="109.2" cy="166.4" rx="1.48" ry="1.38" fill={beautyMarkColor} opacity="0.90" />
                  <circle cx="108.8" cy="165.9" r="0.34" fill="rgba(255, 240, 230, 0.28)" />
                </>
              )}
              {activeBeautyMarks === 'chin-cheek' && (
                <>
                  {/* Expressive chin-side beauty mark + opposite high cheekbone mark */}
                  <circle cx="168.5" cy="249.5" r="2.10" fill={beautyMarkHalo} opacity="0.34" />
                  <ellipse cx="168.5" cy="249.5" rx="1.52" ry="1.42" fill={beautyMarkColor} opacity="0.88" />
                  <circle cx="168.1" cy="249.0" r="0.34" fill="rgba(255, 240, 230, 0.26)" />
                  <circle cx="113.5" cy="184.5" r="1.75" fill={beautyMarkHalo} opacity="0.30" />
                  <ellipse cx="113.5" cy="184.5" rx="1.26" ry="1.18" fill={beautyMarkColor} opacity="0.84" />
                </>
              )}
              {activeBeautyMarks === 'nose-bridge' && (
                <>
                  {/* Subtle complementary lower-cheek micro-speck balancing the nose-bridge beauty mark */}
                  <circle cx="184.5" cy="192.0" r="1.45" fill={beautyMarkHalo} opacity="0.24" />
                  <ellipse cx="184.5" cy="192.0" rx="1.02" ry="0.96" fill={beautyMarkColor} opacity="0.72" />
                </>
              )}
              {activeBeautyMarks === 'dimples' && (() => {
                const smilePull = Math.max(0, -(mouthState.cornerCurve + (microExpr.mouthCornerL + microExpr.mouthCornerR) * 0.5));
                const dimpleStrength = clamp(0.46 + exprWeights.happy * 0.48 + smilePull * 0.055, 0.42, 1.0);
                return (
                  <g opacity={dimpleStrength.toFixed(3)}>
                    {/* Left natural cheek dimple (deepens organically with smiles) */}
                    <ellipse cx="111.5" cy="222.5" rx="3.2" ry="5.6" transform="rotate(14 111.5 222.5)" fill="rgba(76, 36, 24, 0.14)" />
                    <path
                      d="M 112.4,218.2 Q 109.6,222.6 111.6,227.2"
                      stroke="rgba(72, 33, 21, 0.34)"
                      strokeWidth="1.35"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <path
                      d="M 110.2,219.2 Q 108.2,222.6 109.8,226.2"
                      stroke="rgba(255, 246, 238, 0.24)"
                      strokeWidth="0.95"
                      strokeLinecap="round"
                      fill="none"
                    />
                    {/* Right natural cheek dimple */}
                    <ellipse cx="188.5" cy="222.5" rx="3.2" ry="5.6" transform="rotate(-14 188.5 222.5)" fill="rgba(76, 36, 24, 0.14)" />
                    <path
                      d="M 187.6,218.2 Q 190.4,222.6 188.4,227.2"
                      stroke="rgba(72, 33, 21, 0.34)"
                      strokeWidth="1.35"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <path
                      d="M 189.8,219.2 Q 191.8,222.6 190.2,226.2"
                      stroke="rgba(255, 246, 238, 0.24)"
                      strokeWidth="0.95"
                      strokeLinecap="round"
                      fill="none"
                    />
                  </g>
                );
              })()}
              {activeBeautyMarks === 'scattered' && (
                <>
                  {/* Delicate opposite upper-cheek & chin-side beauty marks */}
                  <circle cx="187.5" cy="175.0" r="1.65" fill={beautyMarkHalo} opacity="0.30" />
                  <ellipse cx="187.5" cy="175.0" rx="1.20" ry="1.12" fill={beautyMarkColor} opacity="0.82" />
                  <circle cx="132.5" cy="249.0" r="1.45" fill={beautyMarkHalo} opacity="0.28" />
                  <ellipse cx="132.5" cy="249.0" rx="1.05" ry="0.98" fill={beautyMarkColor} opacity="0.78" />
                </>
              )}
            </g>
          )}
          </g>
        </g>

        {isMale && config.faceShape === 'square' && (
          <path d={deformedMaleJawline} stroke={config.skinColor} strokeWidth="2" fill="none" opacity="0.1" />
        )}

        {isMale && config.hairStyle === 'default' && (
          <path d={shavedSidesPath} fill={`url(#${uid}-stubble)`} />
        )}

        {isMale && config.facialHairStyle !== 'none' && (() => {
          const style = config.facialHairStyle;
          const rawBeard = facialHairPaths[style] || facialHairPaths.stubble;
          const deformedBeardPath = deformFacePath(rawBeard, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);
          const defPath = (p: string) => deformFacePath(p, sinY, cosY, sinP, cosP, cheekAdj, chinAdj, jawAdj);

          if (style === 'light-stubble') {
            const deformedMustache = defPath(facialHairMustachePaths['light-stubble']);
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={`url(#${uid}-lightBeardWash)`} />
                <path d={deformedBeardPath} fill={`url(#${uid}-lightStubble)`} opacity="0.88" />
                <path d={deformedMustache} fill={`url(#${uid}-lightStubble)`} opacity="0.72" />
              </g>
            );
          }
          if (style === 'unshaven') {
            const deformedMustache = defPath(facialHairMustachePaths.unshaven);
            const deformedSoulPatch = defPath(facialHairMustachePaths.soulPatch);
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCheekFade)`} />
                <path d={deformedBeardPath} fill={`url(#${uid}-unshavenBristles)`} opacity="0.95" />
                <path d={deformedMustache} fill={config.hairColor} opacity="0.22" />
                <path d={deformedMustache} fill={`url(#${uid}-unshavenBristles)`} opacity="0.92" />
                <path d={deformedSoulPatch} fill={`url(#${uid}-unshavenBristles)`} opacity="0.85" />
              </g>
            );
          }
          if (style === 'stubble') {
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCheekFade)`} opacity="0.85" />
                <path d={deformedBeardPath} fill={`url(#${uid}-facialStubble)`} opacity="1" />
                <path d={deformedBeardPath} fill={`url(#${uid}-unshavenBristles)`} opacity="0.35" />
              </g>
            );
          }
          if (style === 'short-boxed') {
            // Barber-faded short beard: soft faded temples into crisp combed jaw/chin density
            const deformedMustache = defPath(facialHairMustachePaths.boxed);
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={`url(#${uid}-beardFadeGrad)`} />
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCombedGrain)`} opacity="0.9" />
                <path d={deformedBeardPath} fill={`url(#${uid}-unshavenBristles)`} opacity="0.32" />
                <path d={deformedMustache} fill={config.hairColor} opacity="0.72" />
                <path d={deformedMustache} fill={`url(#${uid}-mustacheStrands)`} opacity="0.85" />
              </g>
            );
          }
          if (style === 'boxed-beard') {
            // Razor-lined boxed barber beard with combed vertical texture & crisp mustache
            const deformedMustache = defPath(facialHairMustachePaths.boxed);
            const deformedSoulPatch = defPath(facialHairMustachePaths.soulPatch);
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={config.hairColor} opacity="0.88" />
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCombedGrain)`} opacity="1" />
                <path d={deformedMustache} fill={config.hairColor} opacity="0.90" />
                <path d={deformedMustache} fill={`url(#${uid}-mustacheStrands)`} opacity="0.92" />
                <path d={deformedSoulPatch} fill={config.hairColor} opacity="0.78" />
              </g>
            );
          }
          if (style === 'van-dyke') {
            const deformedMustache = defPath(facialHairMustachePaths.vanDyke);
            const deformedSoulPatch = defPath(facialHairMustachePaths.soulPatch);
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={config.hairColor} opacity="0.88" />
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCoarseLong)`} opacity="0.92" />
                <path d={deformedMustache} fill={config.hairColor} opacity="0.92" />
                <path d={deformedMustache} fill={`url(#${uid}-mustacheStrands)`} opacity="0.95" />
                <path d={deformedSoulPatch} fill={config.hairColor} opacity="0.82" />
              </g>
            );
          }
          if (style === 'anchor') {
            const deformedMustache = defPath(facialHairMustachePaths.anchor);
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={config.hairColor} opacity="0.86" />
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCombedGrain)`} opacity="0.92" />
                <path d={deformedMustache} fill={config.hairColor} opacity="0.88" />
                <path d={deformedMustache} fill={`url(#${uid}-mustacheStrands)`} opacity="0.9" />
              </g>
            );
          }
          if (style === 'mustache') {
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={config.hairColor} opacity="0.92" />
                <path d={deformedBeardPath} fill={`url(#${uid}-mustacheStrands)`} opacity="0.98" />
              </g>
            );
          }
          if (style === 'chin-strap') {
            const deformedSoulPatch = defPath(facialHairMustachePaths.soulPatch);
            return (
              <g clipPath={`url(#${uid}-faceClip)`}>
                <path d={deformedBeardPath} fill={config.hairColor} opacity="0.86" />
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCombedGrain)`} opacity="0.92" />
                <path d={deformedSoulPatch} fill={config.hairColor} opacity="0.72" />
              </g>
            );
          }
          if (style === 'lumberjack') {
            // Bold ducktail / lumberjack beard extending slightly past the jawline with rich layered long-hair texture
            const deformedMustache = defPath(facialHairMustachePaths.boxed);
            return (
              <g>
                <path d={deformedBeardPath} fill={config.hairColor} opacity="0.95" />
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCoarseLong)`} opacity="1" />
                <path d={deformedBeardPath} fill={`url(#${uid}-beardCombedGrain)`} opacity="0.55" />
                <path d={deformedMustache} fill={config.hairColor} opacity="0.96" />
                <path d={deformedMustache} fill={`url(#${uid}-mustacheStrands)`} opacity="0.95" />
              </g>
            );
          }
          return (
            <g clipPath={`url(#${uid}-faceClip)`}>
              <path
                d={deformedBeardPath}
                fill={config.hairColor}
                opacity={style === 'beard' ? 0.88 : 0.85}
              />
              <path
                d={deformedBeardPath}
                fill={style === 'beard' ? `url(#${uid}-beardCoarseLong)` : `url(#${uid}-beardCombedGrain)`}
                opacity="0.92"
              />
            </g>
          );
        })()}

        <g clipPath={`url(#${uid}-faceClip)`}>
          {/* Eyebrows with subtle under-brow cast shadow, fuller masculine density & natural hair-grain strokes */}
          <g transform={`translate(${leftBrowCenterX.toFixed(2)}, ${(128 + browPitchShiftY + (isMale ? 1.5 : 0)).toFixed(2)}) scale(${leftEyeScaleX.toFixed(4)}, ${eyePitchScaleY.toFixed(4)}) translate(-22.5, 0) rotate(${(eyebrowTilt + eyeTilt + microExpr.leftBrowTilt).toFixed(2)} 20 0) translate(0 ${(eyebrowVPos + microExpr.leftBrowY).toFixed(2)})`}>
            <path d={eyebrowPath} fill="rgba(55, 28, 18, 0.12)" transform="translate(0, 2.2)" />
            <path d={eyebrowPath} fill={config.hairColor} />
            {isMale && (
              <>
                <path d={eyebrowPath} fill={`url(#${uid}-mustacheStrands)`} opacity="0.65" />
                <path
                  d="M 1,9 L 3,3 M 5,7.5 L 7.5,1.2 M 10,6.2 L 13,0.4 M 16,5 L 19.5,0.2 M 23,4.8 L 27,0.8 M 30,5.2 L 34.5,2.2 M 37,6.2 L 42,4.4"
                  stroke={config.hairColor}
                  strokeWidth="1.25"
                  strokeLinecap="round"
                  opacity="0.72"
                />
              </>
            )}
          </g>
          <g transform={`translate(${rightBrowCenterX.toFixed(2)}, ${(128 + browPitchShiftY + (isMale ? 1.5 : 0)).toFixed(2)}) scale(${(-rightEyeScaleX).toFixed(4)}, ${eyePitchScaleY.toFixed(4)}) translate(-22.5, 0) rotate(${(eyebrowTilt + eyeTilt + microExpr.rightBrowTilt).toFixed(2)} 20 0) translate(0 ${(eyebrowVPos + microExpr.rightBrowY).toFixed(2)})`}>
            <path d={eyebrowPath} fill="rgba(55, 28, 18, 0.12)" transform="translate(0, 2.2)" />
            <path d={eyebrowPath} fill={config.hairColor} />
            {isMale && (
              <>
                <path d={eyebrowPath} fill={`url(#${uid}-mustacheStrands)`} opacity="0.65" />
                <path
                  d="M 1,9 L 3,3 M 5,7.5 L 7.5,1.2 M 10,6.2 L 13,0.4 M 16,5 L 19.5,0.2 M 23,4.8 L 27,0.8 M 30,5.2 L 34.5,2.2 M 37,6.2 L 42,4.4"
                  stroke={config.hairColor}
                  strokeWidth="1.25"
                  strokeLinecap="round"
                  opacity="0.72"
                />
              </>
            )}
            {/* Stylish subtle eyebrow nick / scar moving organically with eyebrow expressions & 3D turns */}
            {activeBeautyMarks === 'eyebrow-scar' && (
              <g>
                <path
                  d="M 11.2,-5.2 L 15.0,9.8"
                  stroke={config.skinColor}
                  strokeWidth="2.45"
                  strokeLinecap="round"
                />
                <path
                  d="M 10.6,-4.4 L 14.3,9.2"
                  stroke="rgba(255, 245, 236, 0.34)"
                  strokeWidth="0.95"
                  strokeLinecap="round"
                />
                <path
                  d="M 12.1,-4.2 L 15.8,9.4"
                  stroke="rgba(82, 42, 28, 0.24)"
                  strokeWidth="0.75"
                  strokeLinecap="round"
                />
              </g>
            )}
          </g>

          {/* Ergonomic anatomical contour connecting nasal bridge walls smoothly into the medial eye socket & upper eyelid crease */}
          {renderNasoOrbitalContour()}

          {/* Eyes (strictly clipped inside sclera aperture with zero eyeball bleed, scaling naturally with vertical pitch) */}
          <g transform={`translate(150, ${(150 + eyePitchShiftY).toFixed(2)}) scale(1, ${eyePitchScaleY.toFixed(4)})`}>
            {renderEye(false)}
            {renderEye(true)}
          </g>

          {/* Frontal nose base, rich bilateral nasal shading, pitch-up under-nose nostrils, nasal scrunch bunny-lines & 3D cast shadow */}
          <g transform={`translate(${(noseYawShiftX + microExpr.noseShiftX).toFixed(2)}, ${(nosePitchShiftY - microExpr.noseTwitch * 0.25).toFixed(2)})`}>
            <g
              opacity={lerp(1, 0.14, yawTurnT).toFixed(3)}
              transform={`translate(150, 188) translate(${(-sinY * 1.8).toFixed(2)}, 0) scale(${(1 - absSinY * 0.28).toFixed(4)}, ${nosePitchScaleY.toFixed(4)}) translate(-150, -188)`}
            >
              {renderNoseFrontalShading()}
              {renderNose()}
              {renderNoseTipSpecular()}
              {/* Delicate beauty mark resting on the nasal bridge slope (tracks 3D nose movement & scrunch) */}
              {activeBeautyMarks === 'nose-bridge' && (
                <g>
                  <circle cx="153.4" cy="181.2" r="1.95" fill={beautyMarkHalo} opacity="0.34" />
                  <ellipse cx="153.4" cy="181.2" rx="1.40" ry="1.30" fill={beautyMarkColor} opacity="0.90" />
                  <circle cx="153.0" cy="180.7" r="0.32" fill="rgba(255, 240, 232, 0.28)" />
                </g>
              )}
              {/* Soft upper nasal-bridge scrunch crinkles ("bunny lines") appearing naturally during playful nose scrunches */}
              {microExpr.noseScrunch > 0.06 && (
                <g opacity={clamp(microExpr.noseScrunch * 0.62, 0, 0.58).toFixed(3)}>
                  <path
                    d={`M 142.2,${(171.5 - microExpr.noseTwitch * 0.3).toFixed(2)} Q 137.8,${(173.4 - microExpr.noseTwitch * 0.25).toFixed(2)} 134.5,${(176.2 - microExpr.noseTwitch * 0.2).toFixed(2)}`}
                    stroke="rgba(74, 36, 24, 0.42)"
                    strokeWidth="1.05"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d={`M 143.0,${(175.0 - microExpr.noseTwitch * 0.3).toFixed(2)} Q 138.6,${(176.8 - microExpr.noseTwitch * 0.25).toFixed(2)} 135.4,${(179.4 - microExpr.noseTwitch * 0.2).toFixed(2)}`}
                    stroke="rgba(74, 36, 24, 0.32)"
                    strokeWidth="0.95"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d={`M 157.8,${(171.5 - microExpr.noseTwitch * 0.3).toFixed(2)} Q 162.2,${(173.4 - microExpr.noseTwitch * 0.25).toFixed(2)} 165.5,${(176.2 - microExpr.noseTwitch * 0.2).toFixed(2)}`}
                    stroke="rgba(74, 36, 24, 0.42)"
                    strokeWidth="1.05"
                    strokeLinecap="round"
                    fill="none"
                  />
                  <path
                    d={`M 157.0,${(175.0 - microExpr.noseTwitch * 0.3).toFixed(2)} Q 161.4,${(176.8 - microExpr.noseTwitch * 0.25).toFixed(2)} 164.6,${(179.4 - microExpr.noseTwitch * 0.2).toFixed(2)}`}
                    stroke="rgba(74, 36, 24, 0.32)"
                    strokeWidth="0.95"
                    strokeLinecap="round"
                    fill="none"
                  />
                </g>
              )}
              {/* Exposed anatomical under-nose triangular plane & nostrils when pitching head upward */}
              {pitchUpT > 0.05 && (
                <g transform={`translate(150, ${activeNoseSpec.baseY})`} opacity={smoothstep(0.05, 0.45, pitchUpT).toFixed(3)}>
                  <path
                    d={`M ${(-activeNoseSpec.wingW * 0.92).toFixed(2)},${(activeNoseSpec.tipY + 4.2).toFixed(2)} Q 0,${(activeNoseSpec.underY + 3.8 + pitchUpT * 2.8).toFixed(2)} ${(activeNoseSpec.wingW * 0.92).toFixed(2)},${(activeNoseSpec.tipY + 4.2).toFixed(2)} Q 0,${(activeNoseSpec.tipY + 0.5).toFixed(2)} ${(-activeNoseSpec.wingW * 0.92).toFixed(2)},${(activeNoseSpec.tipY + 4.2).toFixed(2)} Z`}
                    fill={`rgba(56, 25, 15, ${(0.22 * pitchUpT).toFixed(3)})`}
                  />
                  <ellipse
                    cx={(-activeNoseSpec.wingW * 0.44).toFixed(2)}
                    cy={(activeNoseSpec.underY - 0.6 + pitchUpT * 1.2).toFixed(2)}
                    rx={(activeNoseSpec.wingW * 0.24).toFixed(2)}
                    ry={((1.4 + pitchUpT * 1.4) * nostrilOpenScaleY).toFixed(2)}
                    transform={`rotate(-18 ${(-activeNoseSpec.wingW * 0.44).toFixed(2)} ${(activeNoseSpec.underY - 0.6).toFixed(2)})`}
                    fill={`rgba(38, 16, 10, ${(0.54 * pitchUpT).toFixed(3)})`}
                  />
                  <ellipse
                    cx={(activeNoseSpec.wingW * 0.44).toFixed(2)}
                    cy={(activeNoseSpec.underY - 0.6 + pitchUpT * 1.2).toFixed(2)}
                    rx={(activeNoseSpec.wingW * 0.24).toFixed(2)}
                    ry={((1.4 + pitchUpT * 1.4) * nostrilOpenScaleY).toFixed(2)}
                    transform={`rotate(18 ${(activeNoseSpec.wingW * 0.44).toFixed(2)} ${(activeNoseSpec.underY - 0.6).toFixed(2)})`}
                    fill={`rgba(38, 16, 10, ${(0.54 * pitchUpT).toFixed(3)})`}
                  />
                </g>
              )}
            </g>
            {renderNoseCastShadow()}
          </g>

          {/* Mouth (true cylindrical 3D wrap around jaw arch projecting forward along the maxilla line + pitch foreshortening) */}
          <g transform={`translate(${(150 + mouthYawShiftX).toFixed(2)}, ${((isMale ? 228 : 224) + mouthPitchShiftY).toFixed(2)}) scale(1, ${mouthPitchScaleY.toFixed(4)}) translate(${mouthQuirk.x.toFixed(2)}, ${mouthQuirk.y.toFixed(2)})`}>
            {/* Subtle 3D maxillary muzzle highlight lifting the upper lip & oral cylinder forward along the jawline */}
            {yawTurnT > 0.05 && (
              <ellipse
                cx={(lipCenterBulge - yawDir * 4.2).toFixed(2)}
                cy={(cupidDipY - 2.6).toFixed(2)}
                rx={(mouthProjectedW * 0.34).toFixed(2)}
                ry="6.8"
                fill={`rgba(255, 248, 240, ${(0.12 * yawTurnT).toFixed(3)})`}
              />
            )}
            {/* Philtrum dimple & subtle near philtrum column highlight */}
            <ellipse
              cx={(lipCenterBulge - sinY * 0.6).toFixed(2)}
              cy={cupidDipY - 3.6}
              rx={mouthProjectedW * 0.085}
              ry="2.5"
              fill={`rgba(62, 28, 18, ${clamp(0.11 * shadeMult, 0.03, 0.26).toFixed(3)})`}
            />
            {yawTurnT > 0.06 && (
              <path
                d={`M ${(lipCenterBulge - yawDir * 2.8).toFixed(2)},${(cupidDipY - 9.5).toFixed(2)} Q ${(lipCenterBulge - yawDir * 2.0).toFixed(2)},${(cupidDipY - 5.0).toFixed(2)} ${(lipCenterBulge - yawDir * 2.6).toFixed(2)},${(cupidPeakY - 0.8).toFixed(2)}`}
                stroke={`rgba(255, 255, 255, ${(0.16 * yawTurnT).toFixed(3)})`}
                strokeWidth="1.7"
                strokeLinecap="round"
                fill="none"
              />
            )}
            {/* Madonna-style upper-lip (and lower-corner for 'scattered') beauty marks moving organically with the mouth */}
            {activeBeautyMarks !== 'none' && (
              <g>
                {(activeBeautyMarks === 'madonna-right' || activeBeautyMarks === 'cheek-lip' || activeBeautyMarks === 'scattered') && (
                  <>
                    <circle
                      cx={(hwR * 0.58 + lipCenterBulge * 0.55).toFixed(2)}
                      cy={(cupidPeakY - 4.4).toFixed(2)}
                      r="2.35"
                      fill={beautyMarkHalo}
                      opacity="0.34"
                    />
                    <ellipse
                      cx={(hwR * 0.58 + lipCenterBulge * 0.55).toFixed(2)}
                      cy={(cupidPeakY - 4.4).toFixed(2)}
                      rx="1.70"
                      ry="1.58"
                      fill={beautyMarkColor}
                      opacity="0.90"
                    />
                    <circle
                      cx={(hwR * 0.58 + lipCenterBulge * 0.55 - 0.45).toFixed(2)}
                      cy={(cupidPeakY - 4.85).toFixed(2)}
                      r="0.38"
                      fill="rgba(255, 240, 232, 0.28)"
                    />
                  </>
                )}
                {activeBeautyMarks === 'madonna-left' && (
                  <>
                    <circle
                      cx={(-hwL * 0.58 + lipCenterBulge * 0.55).toFixed(2)}
                      cy={(cupidPeakY - 4.4).toFixed(2)}
                      r="2.35"
                      fill={beautyMarkHalo}
                      opacity="0.34"
                    />
                    <ellipse
                      cx={(-hwL * 0.58 + lipCenterBulge * 0.55).toFixed(2)}
                      cy={(cupidPeakY - 4.4).toFixed(2)}
                      rx="1.70"
                      ry="1.58"
                      fill={beautyMarkColor}
                      opacity="0.90"
                    />
                    <circle
                      cx={(-hwL * 0.58 + lipCenterBulge * 0.55 - 0.45).toFixed(2)}
                      cy={(cupidPeakY - 4.85).toFixed(2)}
                      r="0.38"
                      fill="rgba(255, 240, 232, 0.28)"
                    />
                  </>
                )}
                {activeBeautyMarks === 'cindy-lip' && (
                  <>
                    {/* Iconic Cindy-style beauty mark nestled close to the upper-left corner of the lip */}
                    <circle
                      cx={(-hwL * 0.78 + lipCenterBulge * 0.45).toFixed(2)}
                      cy={(cupidPeakY - 1.5).toFixed(2)}
                      r="2.40"
                      fill={beautyMarkHalo}
                      opacity="0.36"
                    />
                    <ellipse
                      cx={(-hwL * 0.78 + lipCenterBulge * 0.45).toFixed(2)}
                      cy={(cupidPeakY - 1.5).toFixed(2)}
                      rx="1.78"
                      ry="1.65"
                      fill={beautyMarkColor}
                      opacity="0.92"
                    />
                    <circle
                      cx={(-hwL * 0.78 + lipCenterBulge * 0.45 - 0.42).toFixed(2)}
                      cy={(cupidPeakY - 1.95).toFixed(2)}
                      r="0.38"
                      fill="rgba(255, 240, 232, 0.28)"
                    />
                  </>
                )}
                {activeBeautyMarks === 'scattered' && (
                  <>
                    <circle
                      cx={(-hwL * 0.72 + lipCenterBulge * 0.45).toFixed(2)}
                      cy={(lowerOuterCtrlY + 1.6).toFixed(2)}
                      r="1.75"
                      fill={beautyMarkHalo}
                      opacity="0.30"
                    />
                    <ellipse
                      cx={(-hwL * 0.72 + lipCenterBulge * 0.45).toFixed(2)}
                      cy={(lowerOuterCtrlY + 1.6).toFixed(2)}
                      rx="1.25"
                      ry="1.18"
                      fill={beautyMarkColor}
                      opacity="0.85"
                    />
                  </>
                )}
              </g>
            )}
            {/* Mentolabial sulcus shadow curving naturally above the chin (deepens on top light, softens on bottom light) */}
            <ellipse
              cx={(lipCenterBulge - localLx * 1.4).toFixed(2)}
              cy={underLipShadowY}
              rx={mouthProjectedW * 0.34}
              ry={3.2 + yawTurnT * 1.1}
              fill={`url(#${uid}-underLipShadow)`}
              opacity={clamp(isTopLight ? 1.32 : isBottomLight ? 0.28 : 1.0, 0.2, 1.35).toFixed(2)}
            />

            {mouthGapePath && (
              <path
                d={mouthGapePath}
                fill={`url(#${uid}-mouthCavityGrad)`}
                opacity={mouthCavityOpacity.toFixed(3)}
              />
            )}
            {mouthGapePath && (
              <g clipPath={`url(#${uid}-teethClip)`} opacity={mouthCavityOpacity.toFixed(3)}>
                {tongueOpacity > 0.01 && (
                  <g opacity={tongueOpacity.toFixed(3)}>
                    <path d={tonguePath} fill={`url(#${uid}-tongueGrad)`} />
                    {/* Subtle anatomical central tongue crease & moist highlight */}
                    <path
                      d={tongueCreasePath}
                      stroke="rgba(96, 28, 35, 0.36)"
                      strokeWidth="1.25"
                      strokeLinecap="round"
                      fill="none"
                    />
                    <ellipse
                      cx={(lipCenterBulge - tongueLeft * 0.24).toFixed(2)}
                      cy={(tongueY - tongueHeight * 0.56).toFixed(2)}
                      rx={(tongueLeft * 0.24).toFixed(2)}
                      ry={(tongueHeight * 0.16).toFixed(2)}
                      fill="rgba(255, 232, 232, 0.24)"
                    />
                  </g>
                )}
                {upperTeethOpacity > 0.01 && lipBiteAmount < 0.35 &&
                  renderSculptedUpperTeeth(upperTeethTopY, upperTeethHeight, upperTeethOpacity * (1 - lipBiteAmount * 2.2), false)
                }
                {lowerTeethOpacity > 0.01 && playfulTonguePeek < 0.35 && lipBiteAmount < 0.25 &&
                  renderSculptedLowerTeeth(lowerTeethBottomY, lowerTeethHeight, lowerTeethOpacity * (1 - playfulTonguePeek * 2.5))
                }
              </g>
            )}

            <path d={lowerLipPath} fill={config.lipColor} />
            <path d={lowerLipPath} fill={`url(#${uid}-lowerLipShade)`} />
            <path
              d={lowerLipPath}
              fill={`url(#${uid}-lipDirLight)`}
              opacity={clamp(0.45 + penumbraStrength * 0.38, 0.35, 0.88).toFixed(3)}
            />

            {/* Playful lip-bite: delicate upper incisors nestled softly into the tucked lower lip */}
            {lipBiteAmount > 0.08 && (
              <g opacity={smoothstep(0.08, 0.36, lipBiteAmount).toFixed(3)}>
                {/* Soft inward cushion shadow where the lower lip tucks slightly under the upper incisors */}
                <ellipse
                  cx={(lipCenterBulge * 0.68).toFixed(2)}
                  cy={(upperInnerMidY + 2.9 + lipBiteAmount * 0.95).toFixed(2)}
                  rx={(mouthProjectedW * 0.25).toFixed(2)}
                  ry={(1.35 + lipBiteAmount * 0.65).toFixed(2)}
                  fill="rgba(56, 16, 20, 0.28)"
                />
                {/* Curved contact indentation & shadow where the lower lip softly cradles the upper teeth */}
                <path
                  d={`M ${(lipCenterBulge * 0.68 - mouthProjectedW * 0.25).toFixed(2)},${(upperInnerMidY + 2.25 + lipBiteAmount * 0.7).toFixed(2)} Q ${(lipCenterBulge * 0.68).toFixed(2)},${(upperInnerMidY + 3.65 + lipBiteAmount * 1.15).toFixed(2)} ${(lipCenterBulge * 0.68 + mouthProjectedW * 0.25).toFixed(2)},${(upperInnerMidY + 2.25 + lipBiteAmount * 0.7).toFixed(2)}`}
                  stroke="rgba(62, 18, 22, 0.40)"
                  strokeWidth="1.95"
                  strokeLinecap="round"
                  fill="none"
                />
                {renderSculptedUpperTeeth(
                  upperInnerMidY - 1.55,
                  3.15 + lipBiteAmount * 1.38,
                  clamp(lipBiteAmount * 1.18, 0, 1),
                  true
                )}
                {/* Subtle soft lower-lip specular rim directly below the nestled tooth edge */}
                <path
                  d={`M ${(lipCenterBulge * 0.68 - mouthProjectedW * 0.21).toFixed(2)},${(upperInnerMidY + 3.15 + lipBiteAmount * 0.88).toFixed(2)} Q ${(lipCenterBulge * 0.68).toFixed(2)},${(upperInnerMidY + 4.05 + lipBiteAmount * 1.18).toFixed(2)} ${(lipCenterBulge * 0.68 + mouthProjectedW * 0.21).toFixed(2)},${(upperInnerMidY + 3.15 + lipBiteAmount * 0.88).toFixed(2)}`}
                  stroke="rgba(255, 240, 236, 0.34)"
                  strokeWidth="1.0"
                  strokeLinecap="round"
                  fill="none"
                />
              </g>
            )}

            {/* Playful sculpted tongue peeking cheekily out over the lower lip */}
            {playfulTonguePath && (
              <g opacity={clamp(playfulTonguePeek * 1.15, 0, 1).toFixed(3)}>
                <path
                  d={playfulTonguePath}
                  fill="rgba(48, 14, 18, 0.32)"
                  transform="translate(0, 1.8)"
                />
                <path
                  d={playfulTonguePath}
                  fill={`url(#${uid}-tongueGrad)`}
                  stroke="rgba(110, 34, 42, 0.38)"
                  strokeWidth="0.65"
                />
                <path
                  d={`M ${peekShiftX.toFixed(2)},${(peekBaseY + 1.0).toFixed(2)} L ${peekShiftX.toFixed(2)},${(peekBaseY + peekDrop * 0.74).toFixed(2)}`}
                  stroke="rgba(102, 28, 36, 0.34)"
                  strokeWidth="1.15"
                  strokeLinecap="round"
                  fill="none"
                />
                <ellipse
                  cx={(peekShiftX - peekHalfW * 0.28).toFixed(2)}
                  cy={(peekBaseY + peekDrop * 0.56).toFixed(2)}
                  rx={(peekHalfW * 0.24).toFixed(2)}
                  ry={(peekDrop * 0.16).toFixed(2)}
                  fill="rgba(255, 236, 236, 0.34)"
                />
              </g>
            )}

            <path d={upperLipPath} fill={config.lipColor} />
            <path d={upperLipPath} fill={`url(#${uid}-upperLipShade)`} />
            <path
              d={upperLipPath}
              fill={`url(#${uid}-lipDirLight)`}
              opacity={clamp(0.42 + penumbraStrength * 0.35, 0.32, 0.84).toFixed(3)}
            />

            {/* Extra soft pillowy center pout contour when doing an exaggerated "bico" */}
            {(microExpr.poutAmount ?? 0) > 0.18 && (
              <ellipse
                cx={lipCenterBulge.toFixed(2)}
                cy={(lowerInnerMidY + llt * 0.36).toFixed(2)}
                rx={(hw * 0.42).toFixed(2)}
                ry={(llt * 0.34).toFixed(2)}
                fill="rgba(255, 240, 236, 0.22)"
                opacity={clamp((microExpr.poutAmount - 0.18) * 1.1, 0, 0.75).toFixed(2)}
              />
            )}

            {closedLipSeamOpacity > 0.02 && (
              <path
                d={`M ${(-hwL * 0.94).toFixed(2)},${leftCornerY.toFixed(2)} C ${(-innerCtrlXL + lipCenterBulge * 0.55).toFixed(2)},${((upperInnerCtrlY + lowerInnerCtrlY) / 2).toFixed(2)} ${(innerCtrlXR + lipCenterBulge * 0.55).toFixed(2)},${((upperInnerCtrlY + lowerInnerCtrlY) / 2).toFixed(2)} ${(hwR * 0.94).toFixed(2)},${rightCornerY.toFixed(2)}`}
                stroke={`rgba(55, 22, 18, ${closedLipSeamOpacity.toFixed(3)})`}
                strokeWidth={(1.15 + lipContact * 0.28).toFixed(2)}
                fill="none"
                strokeLinecap="round"
              />
            )}

            <circle cx={(-hwL + 0.5).toFixed(2)} cy={leftCornerY.toFixed(2)} r="1.2" fill="rgba(45, 18, 15, 0.22)" />
            <circle cx={(hwR - 0.5).toFixed(2)} cy={rightCornerY.toFixed(2)} r="1.2" fill="rgba(45, 18, 15, 0.22)" />

            {/* Lower lip glossy specular highlight spots clipped cleanly inside lowerLipPath */}
            {(() => {
              const lipGlossMult = (isMale ? 0.60 : 1.0) * lipHighlightOpacity * (1 - pitchDownT * 0.22);
              const llSpot1X = lipCenterBulge - hwL * 0.21 + sinY * 1.4;
              const llSpot1Y = lowerInnerMidY + llt * 0.44;
              const llSpot2X = lipCenterBulge + hwR * 0.22 + sinY * 1.1;
              const llSpot2Y = lowerInnerMidY + llt * 0.47;
              const ulPeakLX = -cupidPeakXL * 0.85 + lipCenterBulge * 0.92;
              const ulPeakRX = cupidPeakXR * 0.85 + lipCenterBulge * 0.86;
              const ulPeakY = cupidPeakY + ult * 0.26;
              return (
                <>
                  <g clipPath={`url(#${uid}-lowerLipClip)`}>
                    {/* Soft plush satin gloss across the lower lip cushion */}
                    <ellipse
                      cx={(lipCenterBulge + sinY * 1.2).toFixed(2)}
                      cy={lipHighlightY.toFixed(2)}
                      rx={(mouthProjectedW * 0.25).toFixed(2)}
                      ry={Math.max(1.7, llt * 0.34).toFixed(2)}
                      fill={`url(#${uid}-lipGlossSoft)`}
                      opacity={clamp(0.72 * lipGlossMult, 0.14, 0.80).toFixed(3)}
                    />
                    {/* Primary left-pillow glossy catchlight */}
                    <ellipse
                      cx={llSpot1X.toFixed(2)}
                      cy={llSpot1Y.toFixed(2)}
                      rx={Math.max(2.5, mouthProjectedW * 0.086).toFixed(2)}
                      ry={Math.max(1.05, llt * 0.175).toFixed(2)}
                      transform={`rotate(5 ${llSpot1X.toFixed(2)} ${llSpot1Y.toFixed(2)})`}
                      fill="#FFFFFF"
                      opacity={clamp(0.74 * lipGlossMult, 0.16, 0.82).toFixed(3)}
                    />
                    {/* Crisp pinpoint sparkle inside the primary lower-lip highlight */}
                    <ellipse
                      cx={(llSpot1X - 0.75).toFixed(2)}
                      cy={(llSpot1Y - 0.22).toFixed(2)}
                      rx={Math.max(1.1, mouthProjectedW * 0.036).toFixed(2)}
                      ry={Math.max(0.52, llt * 0.092).toFixed(2)}
                      fill="#FFFFFF"
                      opacity={clamp(0.94 * lipGlossMult, 0.22, 0.98).toFixed(3)}
                    />
                    {/* Secondary right-pillow glossy catchlight */}
                    <ellipse
                      cx={llSpot2X.toFixed(2)}
                      cy={llSpot2Y.toFixed(2)}
                      rx={Math.max(1.7, mouthProjectedW * 0.056).toFixed(2)}
                      ry={Math.max(0.82, llt * 0.14).toFixed(2)}
                      transform={`rotate(-6 ${llSpot2X.toFixed(2)} ${llSpot2Y.toFixed(2)})`}
                      fill="#FFFFFF"
                      opacity={clamp(0.62 * lipGlossMult, 0.12, 0.70).toFixed(3)}
                    />
                    {/* Delicate secondary micro-sparkle */}
                    <circle
                      cx={(llSpot2X + 0.35).toFixed(2)}
                      cy={(llSpot2Y - 0.18).toFixed(2)}
                      r={Math.max(0.52, llt * 0.075).toFixed(2)}
                      fill="#FFFFFF"
                      opacity={clamp(0.84 * lipGlossMult, 0.16, 0.90).toFixed(3)}
                    />
                  </g>
                  {/* Upper lip Cupid's bow & central tubercle specular points clipped cleanly inside upperLipPath */}
                  <g clipPath={`url(#${uid}-upperLipClip)`}>
                    <ellipse
                      cx={ulPeakLX.toFixed(2)}
                      cy={ulPeakY.toFixed(2)}
                      rx={Math.max(1.55, mouthProjectedW * 0.054).toFixed(2)}
                      ry={Math.max(0.60, ult * 0.125).toFixed(2)}
                      transform={`rotate(-8 ${ulPeakLX.toFixed(2)} ${ulPeakY.toFixed(2)})`}
                      fill="#FFFFFF"
                      opacity={clamp(0.60 * lipGlossMult, 0.12, 0.68).toFixed(3)}
                    />
                    <circle
                      cx={(ulPeakLX - 0.35).toFixed(2)}
                      cy={(ulPeakY - 0.1).toFixed(2)}
                      r={Math.max(0.45, ult * 0.08).toFixed(2)}
                      fill="#FFFFFF"
                      opacity={clamp(0.82 * lipGlossMult, 0.15, 0.88).toFixed(3)}
                    />
                    <ellipse
                      cx={ulPeakRX.toFixed(2)}
                      cy={ulPeakY.toFixed(2)}
                      rx={Math.max(1.30, mouthProjectedW * 0.044).toFixed(2)}
                      ry={Math.max(0.52, ult * 0.11).toFixed(2)}
                      transform={`rotate(8 ${ulPeakRX.toFixed(2)} ${ulPeakY.toFixed(2)})`}
                      fill="#FFFFFF"
                      opacity={clamp(0.48 * lipGlossMult, 0.10, 0.56).toFixed(3)}
                    />
                    {/* Soft central upper lip tubercle luster */}
                    <ellipse
                      cx={(lipCenterBulge + sinY * 0.9).toFixed(2)}
                      cy={lerp(cupidDipY, upperInnerMidY, 0.54).toFixed(2)}
                      rx={Math.max(1.35, mouthProjectedW * 0.046).toFixed(2)}
                      ry={Math.max(0.54, ult * 0.11).toFixed(2)}
                      fill="#FFFFFF"
                      opacity={clamp(0.44 * lipGlossMult, 0.08, 0.52).toFixed(3)}
                    />
                  </g>
                </>
              );
            })()}
          </g>
        </g>

        {/* Protruding 3D nose volume rendered above faceClip so steep turns project cleanly without clipping */}
        <g transform={`translate(${(noseYawShiftX + microExpr.noseShiftX).toFixed(2)}, ${(nosePitchShiftY - microExpr.noseTwitch * 0.25).toFixed(2)})`}>
          {renderNose3DRelief()}
        </g>

        {/* Subtle soft shadow cast on forehead by moving front strands */}
        {hairStyle.foreheadWisps && (
          <g clipPath={`url(#${uid}-faceClip)`}>
            <g transform={`translate(${(150 + wispYawShiftX).toFixed(2)} ${(110 + wispPitchShiftY).toFixed(2)}) scale(${wispYawScaleX.toFixed(4)} ${frontHairPitchScaleY.toFixed(4)}) translate(-150 -110) translate(0 3.2) rotate(${wispAngle.toFixed(2)} 150 74) translate(${(wispAngle * 0.42).toFixed(2)} 0)`}>
              <path d={hairStyle.foreheadWisps} fill="rgba(45, 22, 14, 0.14)" />
            </g>
          </g>
        )}
        </g>

        {/* Hair Front with softer harmonic sway, silky crown highlight, and 3D yaw + pitch parallax */}
        <g transform={`translate(${(150 + frontHairYawShiftX).toFixed(2)} ${(155 + frontHairPitchShiftY).toFixed(2)}) scale(${frontHairYawScaleX.toFixed(4)} ${frontHairPitchScaleY.toFixed(4)}) translate(-150 -155) rotate(${frontHairAngle.toFixed(2)} 150 78) translate(${(frontHairAngle * 0.35).toFixed(2)} 0)`}>
          <path d={hairStyle.front} fill={config.hairColor} />
          <path d={hairStyle.front} fill={`url(#${uid}-hairFrontSheen)`} />
          {hairStyle.shadows && (
            <path
              d={hairStyle.shadows}
              stroke="rgba(12, 8, 5, 0.34)"
              strokeWidth="1.4"
              strokeLinecap="round"
              fill="none"
            />
          )}
          {hairStyle.highlights && (
            <path
              d={hairStyle.highlights}
              stroke="rgba(255, 252, 245, 0.30)"
              strokeWidth="1.15"
              strokeLinecap="round"
              fill="none"
            />
          )}
        </g>

        {/* Independent lively forehead wisps & feathered strands with responsive spring motion */}
        {hairStyle.foreheadWisps && (
          <g
            transform={`translate(${(150 + wispYawShiftX).toFixed(2)} ${(110 + wispPitchShiftY).toFixed(2)}) scale(${wispYawScaleX.toFixed(4)} ${frontHairPitchScaleY.toFixed(4)}) translate(-150 -110) rotate(${wispAngle.toFixed(2)} 150 74) translate(${(wispAngle * 0.44).toFixed(2)} ${(Math.abs(wispAngle) * 0.08).toFixed(2)})`}
          >
            <path d={hairStyle.foreheadWisps} fill={config.hairColor} opacity="0.93" />
            <path d={hairStyle.foreheadWisps} fill={`url(#${uid}-hairFrontSheen)`} />
          </g>
        )}
      </g>
      </g>

      {/* Studio Chair foreground armrests or TV Broadcast Desk in front of lap/legs, behind gesturing hands (never scaled by avatarHeight!) */}
      {isSeatedScene && (
        <StudioChair
          uid={uid}
          chairStyle={config.chairStyle ?? 'studio'}
          layer="front"
          torsoYaw={torsoYaw}
          isMale={isMale}
          isNewsDeskAccent={
            config.sceneMode === 'talk-show'
              ? 'talkshow'
              : config.modality === 'sports-commentator'
                ? 'sports'
                : 'news'
          }
          stationLabel={
            config.businessName ||
            (config.modality === 'sports-commentator'
              ? 'ARENA ESPORTE'
              : config.modality === 'reporter-america'
                ? 'AMÉRICA NEWS'
                : config.modality === 'reporter'
                  ? 'BRASIL NEWS'
                  : 'AO VIVO')
          }
        />
      )}

      {/* Expressive speech-synced & emotion-aware hand gestures (scaled 1:1 with avatar height) */}
      <g transform={heightScaleTransform}>
      <HandGestures
        uid={uid}
        hands={handsState}
        skinColor={config.skinColor}
        shirtColor={config.shirtColor}
        shirtSecondaryColor={activeShirtSecondaryColor}
        clothingStyle={activeClothingStyle}
        clothingPattern={activeClothingPattern}
        bodyType={activeBodyType}
        bustSize={activeBustSize}
        bustSeparation={activeBustSeparation}
        shoulderWidth={activeShoulderWidth}
        armMuscularity={activeArmMuscularity}
        trapeziusSize={activeTrapeziusSize}
        bodyPose={activeBodyPose}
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

      {/* Modality Interactive Prop (pizza, burger, brigadeiro box, renovation kit, technical tablet) */}
      {config.modality && config.modality !== 'general' && (
        <AvatarInteractiveProp
          uid={uid}
          modality={config.modality}
          isSpeaking={status === AgentStatus.SPEAKING}
          breathY={Math.round(shoulderBreathY * 2) / 2}
          handX={handsState.right.opacity > 0.15 ? Math.round(handsState.right.x) : 0}
          handY={handsState.right.opacity > 0.15 ? Math.round(handsState.right.y) : 0}
          handActive={handsState.right.opacity > 0.15}
          rightHand={handsState.right}
          isMale={isMale}
          businessName={config.businessName}
          skinColor={config.skinColor}
        />
      )}

      {/* Layer-3 Foreground Thumb ("dedão à frente") locked 1:1 to the same right wrist for burger & chocolate box */}
      <HandForegroundOverlay
        uid={uid}
        hands={handsState}
        skinColor={config.skinColor}
        shirtColor={config.shirtColor}
        shirtSecondaryColor={activeShirtSecondaryColor}
        clothingStyle={activeClothingStyle}
        clothingPattern={activeClothingPattern}
        bodyType={activeBodyType}
        bustSize={activeBustSize}
        bustSeparation={activeBustSeparation}
        shoulderWidth={activeShoulderWidth}
        armMuscularity={activeArmMuscularity}
        trapeziusSize={activeTrapeziusSize}
        bodyPose={activeBodyPose}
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
      </g>
    </svg>
  );
};

const MemoizedFace = React.memo(Face);
export default MemoizedFace;