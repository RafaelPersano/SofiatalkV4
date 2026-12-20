import React, { useEffect, useRef } from 'react';
import liveCityBackdropUrl from '../src/assets/images/live_city_skyline_backdrop_1797712529966.jpg';

interface LiveCityVideoBackdropProps {
  variant?: 'talkshow' | 'reporter' | 'sports';
  studioTheme?: 'late-night' | 'podcast-warm' | 'arena-blue';
  activeSpeaker?: 'host' | 'guest' | null;
}

interface RoadSplineDef {
  points: Array<[number, number]>;
  dir: 'toward' | 'away' | 'cross';
  /** Lateral spread in normalized image units (tightly locked inside exact asphalt ribbon width) */
  halfWidth: number;
  /** Number of vehicles forming realistic traffic queues along this corridor/ramp */
  queueCount: number;
  /** Base progress speed (normalized path length per second) */
  speed: number;
  /** True for curved access ramps (alças de acesso) so cars form tight single-file curving convoys */
  isRamp?: boolean;
}

interface SampledSpline {
  def: RoadSplineDef;
  pts: Array<[number, number]>;
  cumLen: number[];
  totalLen: number;
}

interface QueueVehicle {
  splineIdx: number;
  s: number; // 0..1 arc-length progress along spline
  speed: number;
  laneSlot: number; // -1..1 fixed lane slot inside asphalt ribbon
  sizeScale: number;
  bodyTint: string;
  isHeadlightPrimary: boolean;
}

interface BuildingFacadeDef {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  floors: number;
  cols: number;
}

interface BuildingFloorState {
  facadeIdx: number;
  floorIdx: number;
  /** 0 = photo baseline, +1 = floor lights switched ON brightly, -1 = floor lights switched OFF (darkened) */
  state: -1 | 0 | 1;
  currentVal: number;
  nextSwitchAt: number;
  warm: boolean;
  colStart: number;
  colEnd: number;
}

interface BuildingRoomCell {
  facadeIdx: number;
  floorIdx: number;
  colIdx: number;
  state: -1 | 0 | 1;
  currentVal: number;
  nextSwitchAt: number;
  warm: boolean;
}

interface DriftCloud {
  u: number;
  v: number;
  ru: number;
  rv: number;
  speed: number;
  alpha: number;
  layer: 'high' | 'mid';
  warmth: number;
  puffs: Array<{ du: number; dv: number; sx: number; sy: number; a: number }>;
}

interface SkyCraft {
  u: number;
  v: number;
  vu: number;
  blinkPhase: number;
}

// Exact native dimensions of live_city_skyline_backdrop_1797712529966.jpg (1376 x 768)
const DEFAULT_IMG_ASPECT = 1376 / 768;

// Pixel-verified road & curved access-ramp splines calibrated directly against the 1376x768 coordinate grid
const ROAD_SPLINE_DEFS: RoadSplineDef[] = [
  // 0. Left Marginal Pinheiros outer white-headlight convoy (follows top curve down to window sill)
  {
    points: [
      [0.262, 0.472],
      [0.228, 0.484],
      [0.206, 0.502],
      [0.214, 0.530],
      [0.232, 0.568],
      [0.250, 0.610],
      [0.268, 0.665],
      [0.288, 0.728],
      [0.312, 0.788],
      [0.324, 0.812],
    ],
    dir: 'toward',
    halfWidth: 0.0028,
    queueCount: 18,
    speed: 0.048,
  },
  // 1. Left Marginal Pinheiros inner express lane (parallel bright carriageway to the right of L0)
  {
    points: [
      [0.214, 0.506],
      [0.230, 0.544],
      [0.254, 0.588],
      [0.288, 0.642],
      [0.328, 0.706],
      [0.366, 0.768],
      [0.394, 0.818],
    ],
    dir: 'toward',
    halfWidth: 0.0022,
    queueCount: 14,
    speed: 0.058,
  },
  // 2. Right Marginal Pinheiros main RUBY-RED taillight convoy (exact center of red-lit traffic band)
  {
    points: [
      [0.440, 0.582],
      [0.500, 0.616],
      [0.550, 0.646],
      [0.600, 0.678],
      [0.650, 0.708],
      [0.700, 0.740],
      [0.750, 0.770],
      [0.800, 0.802],
      [0.850, 0.834],
      [0.900, 0.868],
      [0.950, 0.898],
      [0.996, 0.924],
    ],
    dir: 'away',
    halfWidth: 0.0030,
    queueCount: 28,
    speed: 0.042,
  },
  // 3. ALÇA DE ACESSO PRINCIPAL (DESCIDA): fila de carros saindo do viaduto, contornando a curva fechada da alça e entrando na pista expressa dourada da Marginal direita!
  {
    points: [
      [0.654, 0.555],
      [0.612, 0.562],
      [0.576, 0.574],
      [0.555, 0.592],
      [0.552, 0.610],
      [0.565, 0.628],
      [0.592, 0.652],
      [0.640, 0.684],
      [0.700, 0.722],
      [0.775, 0.768],
      [0.850, 0.816],
      [0.925, 0.862],
      [0.996, 0.904],
    ],
    dir: 'toward',
    halfWidth: 0.0009,
    queueCount: 22,
    speed: 0.044,
    isRamp: true,
  },
  // 4. ALÇA DE ACESSO PRINCIPAL (SUBIDA): fila de carros saindo da Marginal expressa, fazendo a curva interna da alça e subindo ao viaduto (para antes do prédio de vidro em u=0.656)!
  {
    points: [
      [0.996, 0.898],
      [0.920, 0.854],
      [0.845, 0.808],
      [0.770, 0.762],
      [0.700, 0.716],
      [0.642, 0.680],
      [0.594, 0.646],
      [0.570, 0.624],
      [0.562, 0.606],
      [0.568, 0.588],
      [0.596, 0.573],
      [0.630, 0.564],
      [0.656, 0.558],
    ],
    dir: 'away',
    halfWidth: 0.0008,
    queueCount: 20,
    speed: 0.041,
    isRamp: true,
  },
  // 5. ALÇA DE ACESSO ATRÁS DA PONTE ESTAIADA: fila de carros fazendo a curva luminosa alaranjada atrás dos cabos da ponte
  {
    points: [
      [0.336, 0.498],
      [0.364, 0.518],
      [0.394, 0.538],
      [0.420, 0.554],
      [0.432, 0.564],
      [0.426, 0.572],
      [0.414, 0.577],
    ],
    dir: 'away',
    halfWidth: 0.0008,
    queueCount: 11,
    speed: 0.046,
    isRamp: true,
  },
  // 6. ALÇA / AVENIDA CURVA À DIREITA (entre os arranha-céus do meio-fundo, parando antes da fachada do prédio em u=0.728)
  {
    points: [
      [0.742, 0.472],
      [0.748, 0.490],
      [0.758, 0.510],
      [0.764, 0.526],
      [0.752, 0.540],
      [0.730, 0.546],
    ],
    dir: 'away',
    halfWidth: 0.0008,
    queueCount: 9,
    speed: 0.048,
    isRamp: true,
  },
  // 7. Ponte Estaiada Upper Deck (exact lit roadway left -> right across bridge)
  {
    points: [
      [0.005, 0.624],
      [0.100, 0.610],
      [0.200, 0.598],
      [0.300, 0.588],
      [0.400, 0.580],
      [0.500, 0.572],
      [0.600, 0.562],
      [0.656, 0.556],
    ],
    dir: 'cross',
    halfWidth: 0.0009,
    queueCount: 14,
    speed: 0.045,
  },
  // 8. Ponte Estaiada Lower Deck (exact visible lower lit viaduct deck right -> left, stopping cleanly at left window mullion)
  {
    points: [
      [0.436, 0.583],
      [0.360, 0.605],
      [0.280, 0.623],
      [0.220, 0.634],
      [0.178, 0.639],
    ],
    dir: 'cross',
    halfWidth: 0.0008,
    queueCount: 8,
    speed: 0.043,
  },
  // 9. Receding Perspective Avenue (Faria Lima / Berrini corridor heading deep into the distant skyline)
  {
    points: [
      [0.624, 0.568],
      [0.602, 0.546],
      [0.584, 0.524],
      [0.568, 0.503],
      [0.556, 0.484],
      [0.546, 0.468],
    ],
    dir: 'away',
    halfWidth: 0.0014,
    queueCount: 14,
    speed: 0.052,
    isRamp: true,
  },
  // 10. Receding Perspective Avenue Incoming Lane (headlights emerging from the deep skyline toward mid-ground)
  {
    points: [
      [0.540, 0.468],
      [0.550, 0.485],
      [0.562, 0.504],
      [0.577, 0.525],
      [0.594, 0.547],
      [0.614, 0.570],
    ],
    dir: 'toward',
    halfWidth: 0.0014,
    queueCount: 13,
    speed: 0.054,
    isRamp: true,
  },
  // 11. Deep Horizon Expressway Behind Ponte Estaiada (cars traveling straight back toward vanishing point)
  {
    points: [
      [0.326, 0.566],
      [0.314, 0.534],
      [0.304, 0.506],
      [0.295, 0.482],
      [0.287, 0.462],
    ],
    dir: 'away',
    halfWidth: 0.0016,
    queueCount: 12,
    speed: 0.048,
    isRamp: true,
  },
  // 12. Right Financial-District Perspective Avenue receding deep between right skyscrapers
  {
    points: [
      [0.804, 0.618],
      [0.788, 0.580],
      [0.774, 0.546],
      [0.762, 0.514],
      [0.752, 0.486],
      [0.745, 0.466],
    ],
    dir: 'away',
    halfWidth: 0.0016,
    queueCount: 13,
    speed: 0.050,
    isRamp: true,
  },
];

// Exact aviation warning beacons atop the cable-stayed bridge mast & tall broadcast towers
const TOWER_BEACONS: Array<{ u: number; v: number; phase: number; speed: number; radius: number }> = [
  { u: 0.341, v: 0.346, phase: 0.0, speed: 2.2, radius: 3.4 },
  { u: 0.669, v: 0.320, phase: 1.4, speed: 1.9, radius: 3.0 },
  { u: 0.793, v: 0.305, phase: 2.7, speed: 2.5, radius: 3.2 },
  { u: 0.777, v: 0.354, phase: 0.8, speed: 2.1, radius: 2.4 },
];

// Exact skyscraper facade grids traced directly from the photo so whole floors & individual room windows
// visibly switch ON and OFF strictly inside real building faces (never floating in sky or water!)
const BUILDING_FACADES: BuildingFacadeDef[] = [
  { u0: 0.178, v0: 0.396, u1: 0.208, v1: 0.466, floors: 8, cols: 5 },
  { u0: 0.405, v0: 0.384, u1: 0.436, v1: 0.546, floors: 17, cols: 6 },
  { u0: 0.450, v0: 0.352, u1: 0.484, v1: 0.548, floors: 21, cols: 7 },
  { u0: 0.487, v0: 0.386, u1: 0.534, v1: 0.554, floors: 17, cols: 9 },
  { u0: 0.552, v0: 0.434, u1: 0.585, v1: 0.546, floors: 12, cols: 6 },
  { u0: 0.616, v0: 0.422, u1: 0.646, v1: 0.538, floors: 12, cols: 5 },
  { u0: 0.665, v0: 0.496, u1: 0.727, v1: 0.652, floors: 12, cols: 9 },
  { u0: 0.703, v0: 0.398, u1: 0.730, v1: 0.494, floors: 10, cols: 5 },
  { u0: 0.850, v0: 0.392, u1: 0.881, v1: 0.516, floors: 13, cols: 5 },
  { u0: 0.822, v0: 0.548, u1: 0.887, v1: 0.766, floors: 15, cols: 8 },
  { u0: 0.892, v0: 0.506, u1: 0.958, v1: 0.790, floors: 18, cols: 7 },
  { u0: 0.964, v0: 0.525, u1: 0.996, v1: 0.742, floors: 13, cols: 4 },
];

// Exact Pinheiros river water reflection columns synced to real skyscrapers & Ponte Estaiada above the water!
const RIVER_BUILDING_REFLECTION_COLS: Array<{
  u: number;
  widthU: number;
  vTop: number;
  vBot: number;
  facadeIdx: number;
  warm: boolean;
  strength: number;
}> = [
  // Ponte Estaiada golden tower & stay cables reflecting warmly in the upper river
  { u: 0.378, widthU: 0.022, vTop: 0.618, vBot: 0.728, facadeIdx: -1, warm: true, strength: 0.92 },
  { u: 0.408, widthU: 0.028, vTop: 0.624, vBot: 0.758, facadeIdx: 1, warm: true, strength: 0.85 },
  { u: 0.442, widthU: 0.032, vTop: 0.638, vBot: 0.794, facadeIdx: 2, warm: false, strength: 0.88 },
  { u: 0.478, widthU: 0.038, vTop: 0.654, vBot: 0.818, facadeIdx: 3, warm: true, strength: 0.94 },
  { u: 0.518, widthU: 0.034, vTop: 0.676, vBot: 0.836, facadeIdx: 4, warm: false, strength: 0.82 },
  { u: 0.556, widthU: 0.036, vTop: 0.706, vBot: 0.852, facadeIdx: 5, warm: true, strength: 0.88 },
  { u: 0.598, widthU: 0.034, vTop: 0.742, vBot: 0.864, facadeIdx: 6, warm: false, strength: 0.80 },
  { u: 0.638, widthU: 0.030, vTop: 0.778, vBot: 0.874, facadeIdx: 6, warm: true, strength: 0.74 },
];

// Fine surface shimmer highlights strictly inside the dark river channel
const RIVER_REFLECTIONS: Array<{ u: number; v: number; len: number; warm: boolean }> = [
  { u: 0.402, v: 0.636, len: 0.018, warm: true },
  { u: 0.432, v: 0.656, len: 0.022, warm: true },
  { u: 0.456, v: 0.680, len: 0.025, warm: false },
  { u: 0.484, v: 0.708, len: 0.028, warm: true },
  { u: 0.510, v: 0.736, len: 0.030, warm: false },
  { u: 0.538, v: 0.764, len: 0.032, warm: true },
  { u: 0.568, v: 0.792, len: 0.034, warm: false },
  { u: 0.600, v: 0.820, len: 0.032, warm: true },
  { u: 0.634, v: 0.846, len: 0.028, warm: false },
];

function evalCatmullRomSegment(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  t: number
): [number, number] {
  const t2 = t * t;
  const t3 = t2 * t;
  const u =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const v =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [u, v];
}

function buildSampledSpline(def: RoadSplineDef, samplesPerSeg = 18): SampledSpline {
  const src = def.points;
  const pts: Array<[number, number]> = [];
  const segCount = src.length - 1;
  for (let i = 0; i < segCount; i++) {
    const p0 = src[Math.max(0, i - 1)];
    const p1 = src[i];
    const p2 = src[i + 1];
    const p3 = src[Math.min(src.length - 1, i + 2)];
    const steps = i === segCount - 1 ? samplesPerSeg : samplesPerSeg - 1;
    for (let j = 0; j <= steps; j++) {
      const t = j / samplesPerSeg;
      pts.push(evalCatmullRomSegment(p0, p1, p2, p3, t));
    }
  }
  const cumLen: number[] = [0];
  let totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    const du = (pts[i][0] - pts[i - 1][0]) * DEFAULT_IMG_ASPECT;
    const dv = pts[i][1] - pts[i - 1][1];
    totalLen += Math.hypot(du, dv);
    cumLen.push(totalLen);
  }
  return { def, pts, cumLen, totalLen: totalLen || 1 };
}

function sampleSplineAtArc(
  spline: SampledSpline,
  sNorm: number
): { u: number; v: number; du: number; dv: number; curvature: number } {
  const target = Math.max(0, Math.min(1, sNorm)) * spline.totalLen;
  const { pts, cumLen } = spline;
  let lo = 0;
  let hi = cumLen.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumLen[mid] <= target) lo = mid;
    else hi = mid;
  }
  const segStart = cumLen[lo];
  const segEnd = cumLen[hi];
  const frac = segEnd > segStart ? (target - segStart) / (segEnd - segStart) : 0;
  const pA = pts[lo];
  const pB = pts[hi];
  const u = pA[0] + (pB[0] - pA[0]) * frac;
  const v = pA[1] + (pB[1] - pA[1]) * frac;

  const idxPrev = Math.max(0, lo - 2);
  const idxNext = Math.min(pts.length - 1, hi + 2);
  const du = pts[idxNext][0] - pts[idxPrev][0];
  const dv = pts[idxNext][1] - pts[idxPrev][1];

  const idxP2 = Math.max(0, lo - 4);
  const idxN2 = Math.min(pts.length - 1, hi + 4);
  const du1 = pts[lo][0] - pts[idxP2][0];
  const dv1 = pts[lo][1] - pts[idxP2][1];
  const du2 = pts[idxN2][0] - pts[hi][0];
  const dv2 = pts[idxN2][1] - pts[hi][1];
  const len1 = Math.hypot(du1, dv1) || 1;
  const len2 = Math.hypot(du2, dv2) || 1;
  const dot = Math.max(-1, Math.min(1, (du1 * du2 + dv1 * dv2) / (len1 * len2)));
  const curvature = 1 - dot;

  return { u, v, du, dv, curvature };
}

const SAMPLED_SPLINES: SampledSpline[] = ROAD_SPLINE_DEFS.map((d) => buildSampledSpline(d, 18));

const CAR_BODY_TINTS = [
  'rgba(10, 14, 24, 0.92)',
  'rgba(22, 28, 42, 0.90)',
  'rgba(30, 36, 48, 0.88)',
  'rgba(16, 20, 32, 0.92)',
];

const LiveCityVideoBackdrop: React.FC<LiveCityVideoBackdropProps> = ({
  variant = 'reporter',
  studioTheme = 'late-night',
  activeSpeaker = null,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Seed cohesive traffic queues (filas de carros) along every road & curved access ramp!
    const vehicles: QueueVehicle[] = [];
    SAMPLED_SPLINES.forEach((spline, splineIdx) => {
      const { queueCount, speed, dir, isRamp } = spline.def;
      const platoons = isRamp ? 2 : queueCount >= 20 ? 3 : 2;
      const perPlatoon = Math.ceil(queueCount / platoons);
      const platoonGap = isRamp ? 0.029 : 0.033;
      const laneSlots = isRamp ? [0] : [-0.42, 0.42];

      for (let i = 0; i < queueCount; i++) {
        const pIdx = Math.floor(i / perPlatoon);
        const posInPlatoon = i % perPlatoon;
        const platoonAnchor = pIdx / platoons;
        const jitter = (Math.random() - 0.5) * 0.005;
        const s = (platoonAnchor + posInPlatoon * platoonGap + jitter + 1) % 1;
        const slot = laneSlots[i % laneSlots.length] + (Math.random() - 0.5) * (isRamp ? 0.12 : 0.18);
        const isHeadlightPrimary = dir === 'toward' || (dir === 'cross' && i % 2 === 0);

        vehicles.push({
          splineIdx,
          s,
          speed: isRamp ? speed : speed * (0.94 + (i % 2) * 0.12),
          laneSlot: Math.max(-0.8, Math.min(0.8, slot)),
          sizeScale: isRamp ? 0.94 + Math.random() * 0.22 : 0.90 + Math.random() * 0.28,
          bodyTint: CAR_BODY_TINTS[i % CAR_BODY_TINTS.length],
          isHeadlightPrimary,
        });
      }
    });

    // Seed whole-floor lighting states across all 12 real skyscrapers (floors actively turn ON and OFF!)
    const nowInit = performance.now() * 0.001;
    const buildingFloors: BuildingFloorState[] = [];
    const roomCells: BuildingRoomCell[] = [];

    BUILDING_FACADES.forEach((facade, facadeIdx) => {
      for (let f = 0; f < facade.floors; f++) {
        if ((f + facadeIdx) % 2 === 0 || Math.random() < 0.35) {
          const fullFloor = Math.random() > 0.38;
          const colStart = fullFloor ? 0 : Math.floor(Math.random() * Math.max(1, facade.cols - 2));
          const colEnd = fullFloor
            ? facade.cols
            : Math.min(facade.cols, colStart + 2 + Math.floor(Math.random() * Math.max(2, facade.cols - colStart)));
          const initRoll = Math.random();
          const initState: -1 | 0 | 1 = initRoll < 0.32 ? 1 : initRoll < 0.58 ? -1 : 0;
          buildingFloors.push({
            facadeIdx,
            floorIdx: f,
            state: initState,
            currentVal: initState,
            nextSwitchAt: nowInit + 0.8 + Math.random() * 4.5,
            warm: Math.random() > 0.36,
            colStart,
            colEnd,
          });
        }

        const roomsThisFloor = Math.max(1, Math.min(3, Math.floor(facade.cols * 0.42)));
        for (let r = 0; r < roomsThisFloor; r++) {
          const colIdx = Math.floor(Math.random() * facade.cols);
          const initRoll = Math.random();
          const initState: -1 | 0 | 1 = initRoll < 0.36 ? 1 : initRoll < 0.64 ? -1 : 0;
          roomCells.push({
            facadeIdx,
            floorIdx: f,
            colIdx,
            state: initState,
            currentVal: initState,
            nextSwitchAt: nowInit + 0.5 + Math.random() * 5.2,
            warm: Math.random() > 0.32,
          });
        }
      }
    });

    // Volumetric layered twilight clouds drifting naturally across the upper city sky (strictly above horizon v < 0.36)
    const clouds: DriftCloud[] = [
      {
        u: 0.14,
        v: 0.19,
        ru: 0.14,
        rv: 0.026,
        speed: 0.0046,
        alpha: 0.24,
        layer: 'high',
        warmth: 0.30,
        puffs: [
          { du: -0.52, dv: 0.10, sx: 0.62, sy: 0.72, a: 0.72 },
          { du: -0.14, dv: -0.14, sx: 0.80, sy: 0.92, a: 1.0 },
          { du: 0.26, dv: -0.06, sx: 0.74, sy: 0.85, a: 0.88 },
          { du: 0.60, dv: 0.14, sx: 0.54, sy: 0.65, a: 0.66 },
        ],
      },
      {
        u: 0.42,
        v: 0.15,
        ru: 0.17,
        rv: 0.030,
        speed: 0.0038,
        alpha: 0.28,
        layer: 'high',
        warmth: 0.42,
        puffs: [
          { du: -0.58, dv: 0.12, sx: 0.56, sy: 0.68, a: 0.70 },
          { du: -0.20, dv: -0.12, sx: 0.82, sy: 0.95, a: 0.96 },
          { du: 0.18, dv: -0.18, sx: 0.78, sy: 0.90, a: 1.0 },
          { du: 0.54, dv: 0.06, sx: 0.64, sy: 0.74, a: 0.78 },
        ],
      },
      {
        u: 0.76,
        v: 0.13,
        ru: 0.16,
        rv: 0.027,
        speed: 0.0042,
        alpha: 0.26,
        layer: 'high',
        warmth: 0.62,
        puffs: [
          { du: -0.50, dv: 0.08, sx: 0.62, sy: 0.74, a: 0.76 },
          { du: -0.08, dv: -0.15, sx: 0.84, sy: 0.94, a: 1.0 },
          { du: 0.34, dv: -0.05, sx: 0.70, sy: 0.82, a: 0.84 },
          { du: 0.65, dv: 0.14, sx: 0.52, sy: 0.62, a: 0.62 },
        ],
      },
      {
        u: 0.28,
        v: 0.27,
        ru: 0.15,
        rv: 0.026,
        speed: 0.0062,
        alpha: 0.34,
        layer: 'mid',
        warmth: 0.68,
        puffs: [
          { du: -0.55, dv: 0.12, sx: 0.60, sy: 0.70, a: 0.78 },
          { du: -0.16, dv: -0.10, sx: 0.84, sy: 0.96, a: 1.0 },
          { du: 0.22, dv: -0.12, sx: 0.78, sy: 0.88, a: 0.94 },
          { du: 0.58, dv: 0.10, sx: 0.58, sy: 0.68, a: 0.74 },
        ],
      },
      {
        u: 0.58,
        v: 0.29,
        ru: 0.19,
        rv: 0.031,
        speed: 0.0056,
        alpha: 0.38,
        layer: 'mid',
        warmth: 0.85,
        puffs: [
          { du: -0.62, dv: 0.14, sx: 0.58, sy: 0.68, a: 0.72 },
          { du: -0.24, dv: -0.08, sx: 0.82, sy: 0.94, a: 0.95 },
          { du: 0.14, dv: -0.14, sx: 0.86, sy: 0.98, a: 1.0 },
          { du: 0.48, dv: 0.02, sx: 0.72, sy: 0.80, a: 0.86 },
          { du: 0.78, dv: 0.16, sx: 0.50, sy: 0.60, a: 0.64 },
        ],
      },
      {
        u: 0.88,
        v: 0.25,
        ru: 0.16,
        rv: 0.028,
        speed: 0.0068,
        alpha: 0.36,
        layer: 'mid',
        warmth: 0.96,
        puffs: [
          { du: -0.52, dv: 0.10, sx: 0.64, sy: 0.74, a: 0.80 },
          { du: -0.10, dv: -0.12, sx: 0.85, sy: 0.96, a: 1.0 },
          { du: 0.30, dv: -0.04, sx: 0.74, sy: 0.84, a: 0.88 },
          { du: 0.62, dv: 0.14, sx: 0.54, sy: 0.64, a: 0.68 },
        ],
      },
      {
        u: 0.02,
        v: 0.24,
        ru: 0.13,
        rv: 0.023,
        speed: 0.0052,
        alpha: 0.26,
        layer: 'mid',
        warmth: 0.48,
        puffs: [
          { du: -0.44, dv: 0.10, sx: 0.64, sy: 0.72, a: 0.76 },
          { du: 0.0, dv: -0.10, sx: 0.82, sy: 0.92, a: 1.0 },
          { du: 0.44, dv: 0.08, sx: 0.66, sy: 0.74, a: 0.78 },
        ],
      },
    ];

    // Distant patrolling city helicopters / airliners in upper sky only
    const skyCrafts: SkyCraft[] = [
      { u: 0.32, v: 0.22, vu: 0.011, blinkPhase: 0 },
      { u: 0.82, v: 0.17, vu: -0.0085, blinkPhase: 2.1 },
    ];

    // Pre-render soft twilight & golden sunset cloud sprites ONCE to offscreen canvases (zero per-frame gradient allocations!)
    const makeCloudSprite = (rgbInner: string, rgbMid: string): HTMLCanvasElement | null => {
      if (typeof document === 'undefined') return null;
      const off = document.createElement('canvas');
      off.width = 64;
      off.height = 64;
      const octx = off.getContext('2d');
      if (!octx) return null;
      const g = octx.createRadialGradient(32, 30, 4, 32, 32, 31);
      g.addColorStop(0, `rgba(${rgbInner}, 0.82)`);
      g.addColorStop(0.55, `rgba(${rgbMid}, 0.42)`);
      g.addColorStop(1, `rgba(${rgbMid}, 0)`);
      octx.fillStyle = g;
      octx.fillRect(0, 0, 64, 64);
      return off;
    };
    const cloudCoolSprite = makeCloudSprite('110, 134, 178', '76, 98, 142');
    const cloudWarmRimSprite = makeCloudSprite('252, 198, 132', '245, 162, 92');

    let rafId = 0;
    let lastTime = performance.now();

    // Pre-scaled offscreen photo cache so each frame does a fast 1:1 blit instead of rescaling a 1376x768 JPEG
    const bgCacheCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const bgCacheCtx = bgCacheCanvas ? bgCacheCanvas.getContext('2d', { alpha: false }) : null;
    let bgCacheW = 0;
    let bgCacheH = 0;
    let bgCacheReady = false;
    let cachedDrawW = 0;
    let cachedDrawH = 0;
    let cachedOffsetX = 0;
    let cachedOffsetY = 0;

    const rebuildBgCache = (w: number, h: number) => {
      const imgEl = imgRef.current;
      const imgReady = Boolean(imgEl && imgEl.complete && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0);
      const imgAspect = imgReady && imgEl ? imgEl.naturalWidth / imgEl.naturalHeight : DEFAULT_IMG_ASPECT;
      const canvasAspect = w / h;
      if (canvasAspect > imgAspect) {
        cachedDrawW = w;
        cachedDrawH = w / imgAspect;
        cachedOffsetX = 0;
        cachedOffsetY = (h - cachedDrawH) * 0.5;
      } else {
        cachedDrawH = h;
        cachedDrawW = h * imgAspect;
        cachedOffsetX = (w - cachedDrawW) * 0.5;
        cachedOffsetY = 0;
      }
      if (bgCacheCanvas && bgCacheCtx && imgReady && imgEl) {
        if (bgCacheCanvas.width !== w || bgCacheCanvas.height !== h) {
          bgCacheCanvas.width = w;
          bgCacheCanvas.height = h;
        }
        bgCacheCtx.drawImage(imgEl, cachedOffsetX, cachedOffsetY, cachedDrawW, cachedDrawH);
        bgCacheW = w;
        bgCacheH = h;
        bgCacheReady = true;
      }
    };

    // Cap canvas DPR (0.72 for dual-reporter talkshow, 1.1 otherwise) to slash GPU pixel fillrate while keeping skyline crisp
    const resize = () => {
      if (!canvas) return;
      const maxDpr = variant === 'talkshow' ? 0.72 : 1.1;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const cssW = canvas.clientWidth || window.innerWidth;
      const cssH = canvas.clientHeight || window.innerHeight;
      const targetW = Math.max(320, Math.round(cssW * dpr));
      const targetH = Math.max(180, Math.round(cssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        bgCacheReady = false;
      }
    };

    resize();
    window.addEventListener('resize', resize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => resize());
      ro.observe(canvas);
    }

    let lastDrawTime = 0;
    const renderFrame = (now: number) => {
      if (document.hidden) {
        lastTime = now;
        if (!prefersReducedMotion) {
          rafId = requestAnimationFrame(renderFrame);
        }
        return;
      }
      // Pace distant skyline animation (~12.5fps in dual-reporter talkshow, ~22fps solo) so speaking avatars get maximum smoothness
      const minFrameMs = variant === 'talkshow' ? 80 : 45;
      if (!prefersReducedMotion && lastDrawTime > 0 && now - lastDrawTime < minFrameMs) {
        rafId = requestAnimationFrame(renderFrame);
        return;
      }
      lastDrawTime = now;

      const dt = Math.min(0.085, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const tSec = now * 0.001;

      if (canvas.width === 0 || canvas.height === 0) {
        resize();
      }
      const w = canvas.width;
      const h = canvas.height;

      if (!bgCacheReady || bgCacheW !== w || bgCacheH !== h) {
        rebuildBgCache(w, h);
      }
      if (bgCacheReady && bgCacheCanvas) {
        ctx.drawImage(bgCacheCanvas, 0, 0);
      } else {
        ctx.clearRect(0, 0, w, h);
      }

      const drawW = cachedDrawW || w;
      const drawH = cachedDrawH || h;
      const offsetX = cachedOffsetX;
      const offsetY = cachedOffsetY;

      const px = (u: number) => offsetX + u * drawW;
      const py = (v: number) => offsetY + v * drawH;
      const scaleK = drawW / 1280;

      // Clip ALL exterior city motion strictly inside the 3 studio window glass panes (never on wooden frame/mullions)
      ctx.save();
      ctx.beginPath();
      // Main right panoramic pane
      ctx.moveTo(px(0.283), py(0.123));
      ctx.lineTo(px(1.000), py(0.024));
      ctx.lineTo(px(1.000), py(0.932));
      ctx.lineTo(px(0.283), py(0.812));
      ctx.closePath();
      // Middle-left narrow pane
      ctx.moveTo(px(0.175), py(0.138));
      ctx.lineTo(px(0.279), py(0.123));
      ctx.lineTo(px(0.279), py(0.812));
      ctx.lineTo(px(0.175), py(0.788));
      ctx.closePath();
      // Far-left angled pane
      ctx.moveTo(px(0.000), py(0.062));
      ctx.lineTo(px(0.168), py(0.138));
      ctx.lineTo(px(0.168), py(0.788));
      ctx.lineTo(px(0.000), py(0.858));
      ctx.closePath();
      ctx.clip();

      // 1. Volumetric multi-layer twilight clouds drawn via cached GPU sprites (zero per-frame gradient GC!)
      if (cloudCoolSprite && cloudWarmRimSprite) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(px(0), py(0), drawW, drawH * 0.395);
        ctx.clip();
        for (const c of clouds) {
          if (!prefersReducedMotion) {
            c.u += c.speed * dt;
            if (c.u - c.ru * 1.4 > 1.12) c.u = -c.ru * 1.4;
          }
          const breath = 1 + Math.sin(tSec * 0.35 + c.v * 20) * 0.04;
          const sunMix = Math.max(0, Math.min(1, c.warmth * 0.65 + c.u * 0.55));

          for (const p of c.puffs) {
            const cx = px(c.u + p.du * c.ru);
            const cy = py(c.v + p.dv * c.rv);
            const rx = c.ru * p.sx * drawW * breath;
            const ry = c.rv * p.sy * drawH * breath;
            ctx.globalAlpha = Math.min(0.85, c.alpha * p.a * 0.9);
            ctx.drawImage(cloudCoolSprite, cx - rx, cy - ry, rx * 2, ry * 2);
          }

          ctx.globalCompositeOperation = 'screen';
          for (const p of c.puffs) {
            const cx = px(c.u + p.du * c.ru + c.ru * 0.06);
            const cy = py(c.v + p.dv * c.rv + c.rv * 0.28);
            const rx = c.ru * p.sx * 0.88 * drawW * breath;
            const ry = c.rv * p.sy * 0.54 * drawH * breath;
            ctx.globalAlpha = Math.min(0.85, c.alpha * p.a * (0.42 + sunMix * 0.52));
            ctx.drawImage(cloudWarmRimSprite, cx - rx, cy - ry, rx * 2, ry * 2);
          }
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.restore();
      }

      // 2. Sweeping city/stadium atmospheric light beams
      const beamStrength = variant === 'sports' ? 0.13 : variant === 'talkshow' ? 0.06 : 0.045;
      const beamCenters = [
        { bu: 0.44, angle: -0.32 + Math.sin(tSec * 0.40) * 0.22, color: variant === 'sports' ? '16, 185, 129' : '56, 189, 248' },
        { bu: 0.72, angle: -0.16 + Math.cos(tSec * 0.34 + 1.2) * 0.24, color: variant === 'talkshow' ? '245, 158, 11' : '125, 211, 252' },
      ];
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const b of beamCenters) {
        const ox = px(b.bu);
        const oy = py(0.52);
        const len = drawH * 0.46;
        const spread = 0.085;
        const x1 = ox + Math.sin(b.angle - spread) * len;
        const y1 = oy - Math.cos(b.angle - spread) * len;
        const x2 = ox + Math.sin(b.angle + spread) * len;
        const y2 = oy - Math.cos(b.angle + spread) * len;
        const grad = ctx.createLinearGradient(ox, oy, (x1 + x2) * 0.5, (y1 + y2) * 0.5);
        grad.addColorStop(0, `rgba(${b.color}, ${beamStrength})`);
        grad.addColorStop(1, `rgba(${b.color}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 3. SKYSCRAPER FLOORS & INDIVIDUAL ROOM LIGHTS ACTIVELY SWITCHING ON AND OFF!
      // Pass A: Darkened OFF overlays (source-over) so already-lit photo floors genuinely extinguish!
      for (const fl of buildingFloors) {
        if (!prefersReducedMotion && tSec >= fl.nextSwitchAt) {
          const r = Math.random();
          if (fl.state === 1) {
            fl.state = r < 0.72 ? -1 : 0;
          } else if (fl.state === -1) {
            fl.state = r < 0.74 ? 1 : 0;
          } else {
            fl.state = r < 0.5 ? 1 : -1;
          }
          fl.nextSwitchAt = tSec + 1.6 + Math.random() * 4.4;
        }
        const lerpRate = Math.min(1, dt * 8.5);
        fl.currentVal += (fl.state - fl.currentVal) * lerpRate;

        if (fl.currentVal < -0.06) {
          const f = BUILDING_FACADES[fl.facadeIdx];
          const floorH = (f.v1 - f.v0) / f.floors;
          const colW = (f.u1 - f.u0) / f.cols;
          const x = px(f.u0 + fl.colStart * colW);
          const y = py(f.v0 + fl.floorIdx * floorH + floorH * 0.14);
          const rw = Math.max(2, (fl.colEnd - fl.colStart) * colW * drawW);
          const rh = Math.max(1.5, floorH * 0.68 * drawH);
          ctx.fillStyle = `rgba(6, 10, 20, ${(Math.abs(fl.currentVal) * 0.78).toFixed(3)})`;
          ctx.fillRect(x, y, rw, rh);
        }
      }

      for (const cell of roomCells) {
        if (!prefersReducedMotion && tSec >= cell.nextSwitchAt) {
          const r = Math.random();
          cell.state = cell.state === 1 ? -1 : cell.state === -1 ? (r < 0.78 ? 1 : 0) : r < 0.52 ? 1 : -1;
          cell.nextSwitchAt = tSec + 1.1 + Math.random() * 4.8;
        }
        cell.currentVal += (cell.state - cell.currentVal) * Math.min(1, dt * 11);

        if (cell.currentVal < -0.08) {
          const f = BUILDING_FACADES[cell.facadeIdx];
          const floorH = (f.v1 - f.v0) / f.floors;
          const colW = (f.u1 - f.u0) / f.cols;
          const x = px(f.u0 + (cell.colIdx + 0.12) * colW);
          const y = py(f.v0 + (cell.floorIdx + 0.18) * floorH);
          const rw = Math.max(1.5, colW * 0.74 * drawW);
          const rh = Math.max(1.5, floorH * 0.62 * drawH);
          ctx.fillStyle = `rgba(5, 9, 18, ${(Math.abs(cell.currentVal) * 0.84).toFixed(3)})`;
          ctx.fillRect(x, y, rw, rh);
        }
      }

      // Pass B: Brightly illuminated ON floors & individual room windows (screen + crisp core)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const fl of buildingFloors) {
        if (fl.currentVal <= 0.08) continue;
        const f = BUILDING_FACADES[fl.facadeIdx];
        const floorH = (f.v1 - f.v0) / f.floors;
        const colW = (f.u1 - f.u0) / f.cols;
        const x = px(f.u0 + fl.colStart * colW);
        const y = py(f.v0 + fl.floorIdx * floorH + floorH * 0.18);
        const rw = Math.max(2.5, (fl.colEnd - fl.colStart) * colW * drawW);
        const rh = Math.max(1.4, floorH * 0.56 * drawH);
        const a = fl.currentVal;

        ctx.fillStyle = fl.warm
          ? `rgba(255, 214, 122, ${(a * 0.34).toFixed(3)})`
          : `rgba(186, 230, 253, ${(a * 0.30).toFixed(3)})`;
        ctx.fillRect(x - 1.2 * scaleK, y - 1.0 * scaleK, rw + 2.4 * scaleK, rh + 2.0 * scaleK);

        const panes = Math.max(2, fl.colEnd - fl.colStart);
        const paneW = rw / panes;
        ctx.fillStyle = fl.warm
          ? `rgba(255, 241, 186, ${(a * 0.78).toFixed(3)})`
          : `rgba(224, 244, 255, ${(a * 0.72).toFixed(3)})`;
        for (let p = 0; p < panes; p++) {
          ctx.fillRect(x + p * paneW + paneW * 0.12, y, Math.max(1.2, paneW * 0.74), rh);
        }
      }

      for (const cell of roomCells) {
        if (cell.currentVal <= 0.08) continue;
        const f = BUILDING_FACADES[cell.facadeIdx];
        const floorH = (f.v1 - f.v0) / f.floors;
        const colW = (f.u1 - f.u0) / f.cols;
        const x = px(f.u0 + (cell.colIdx + 0.14) * colW);
        const y = py(f.v0 + (cell.floorIdx + 0.2) * floorH);
        const rw = Math.max(1.6, colW * 0.72 * drawW);
        const rh = Math.max(1.5, floorH * 0.58 * drawH);
        const a = cell.currentVal;
        ctx.fillStyle = cell.warm
          ? `rgba(255, 236, 168, ${(a * 0.85).toFixed(3)})`
          : `rgba(206, 240, 255, ${(a * 0.80).toFixed(3)})`;
        ctx.fillRect(x, y, rw, rh);
      }
      ctx.restore();

      // 4. Blinking red aviation beacons atop the cable-stayed bridge mast & broadcast antennas (zero-allocation layered glows)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const beacon of TOWER_BEACONS) {
        const blink = Math.pow(Math.max(0, Math.sin(tSec * beacon.speed + beacon.phase)), 3);
        const bx = px(beacon.u);
        const by = py(beacon.v);
        const r = beacon.radius * scaleK * (0.72 + blink * 0.88);
        ctx.fillStyle = `rgba(239, 68, 68, ${(0.14 + blink * 0.24).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bx, by, r * 2.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 110, 110, ${(0.45 + blink * 0.52).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(bx, by, r * 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 5. Distant moving city helicopter / aircraft strobes in upper twilight sky (zero-allocation)
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (const craft of skyCrafts) {
        if (!prefersReducedMotion) {
          craft.u += craft.vu * dt;
          if (craft.u > 1.04) craft.u = -0.04;
          if (craft.u < -0.04) craft.u = 1.04;
        }
        const strobe = Math.sin(tSec * 5.2 + craft.blinkPhase) > 0.65 ? 1 : 0.25;
        const cx = px(craft.u);
        const cy = py(craft.v + Math.sin(tSec * 0.7 + craft.blinkPhase) * 0.005);
        const r = 6.2 * scaleK;
        ctx.fillStyle = `rgba(248, 113, 113, ${(strobe * 0.36).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 255, 255, ${strobe.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.38, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // 6. Ordered car queues (filas de carros) split into TRUE 3D DEPTH PASSES around the Ponte Estaiada!
      // Pass 6A: Under-bridge & behind-bridge corridors (L0 Left Marginal outer, L1 Left Marginal inner, L5 Ramp behind bridge, L6 Far-right avenue)
      // Pass 6B: Ponte Estaiada concrete decks, X-mast tower & golden stay-cables occlusion layer (re-composited from exact photo pixels!)
      // Pass 6C: On-bridge decks (L7 Upper Deck, L8 Lower Deck) & foreground Marginal / Access Ramps (L2, L3, L4)
      const drawVehicle = (car: QueueVehicle) => {
        const spline = SAMPLED_SPLINES[car.splineIdx];
        const sample = sampleSplineAtArc(spline, car.s);

        if (!prefersReducedMotion) {
          const curveSlowdown = 1 / (1 + sample.curvature * 1.4);
          car.s += car.speed * curveSlowdown * dt;
          if (car.s >= 1) car.s -= 1;
        }

        const dx = sample.du * drawW;
        const dy = sample.dv * drawH;
        const segPxLen = Math.hypot(dx, dy) || 1;
        const nxPx = -dy / segPxLen;
        const nyPx = dx / segPxLen;
        const lateralPx = car.laneSlot * spline.def.halfWidth * drawW;

        const cx = px(sample.u) + nxPx * lateralPx;
        const cy = py(sample.v) + nyPx * lateralPx;
        const angle = Math.atan2(dy, dx);

        const edgeFade = Math.min(1, car.s * 16, (1 - car.s) * 16);
        // True perspective depth scaling: shrinks realistically into tiny light pinpoints on deep background avenues (v ~ 0.46)
        const depthScale = (0.34 + Math.max(0, sample.v - 0.44) * 2.55) * scaleK;
        const carLen = Math.max(2.8, 7.6 * car.sizeScale * depthScale);
        const carWid = Math.max(1.5, 3.5 * car.sizeScale * depthScale);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.globalAlpha = Math.max(0.08, edgeFade * 0.96);

        // Zero-allocation 2-layer headlight cone (10x faster than per-car createLinearGradient!)
        if (car.isHeadlightPrimary || spline.def.isRamp) {
          ctx.globalCompositeOperation = 'screen';
          const beamLen = carLen * (car.isHeadlightPrimary ? 2.15 : 1.5);
          ctx.fillStyle = car.isHeadlightPrimary ? 'rgba(253, 224, 130, 0.22)' : 'rgba(253, 224, 130, 0.14)';
          ctx.beginPath();
          ctx.moveTo(carLen * 0.44, -carWid * 0.38);
          ctx.lineTo(carLen * 0.44 + beamLen, -carWid * 1.02);
          ctx.lineTo(carLen * 0.44 + beamLen, carWid * 1.02);
          ctx.lineTo(carLen * 0.44, carWid * 0.38);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = car.isHeadlightPrimary ? 'rgba(255, 248, 210, 0.56)' : 'rgba(255, 240, 190, 0.36)';
          ctx.beginPath();
          ctx.moveTo(carLen * 0.44, -carWid * 0.34);
          ctx.lineTo(carLen * 0.44 + beamLen * 0.44, -carWid * 0.62);
          ctx.lineTo(carLen * 0.44 + beamLen * 0.44, carWid * 0.62);
          ctx.lineTo(carLen * 0.44, carWid * 0.34);
          ctx.closePath();
          ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
        }

        // Zero-allocation 2-layer ruby taillight trail
        if (!car.isHeadlightPrimary || sample.curvature > 0.08) {
          ctx.globalCompositeOperation = 'screen';
          const tailLen = carLen * (!car.isHeadlightPrimary ? 1.85 : 1.15);
          ctx.fillStyle = !car.isHeadlightPrimary ? 'rgba(244, 63, 94, 0.26)' : 'rgba(244, 63, 94, 0.16)';
          ctx.beginPath();
          ctx.moveTo(-carLen * 0.44, -carWid * 0.42);
          ctx.lineTo(-carLen * 0.44 - tailLen, -carWid * 0.80);
          ctx.lineTo(-carLen * 0.44 - tailLen, carWid * 0.80);
          ctx.lineTo(-carLen * 0.44, carWid * 0.42);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = !car.isHeadlightPrimary ? 'rgba(255, 58, 72, 0.64)' : 'rgba(255, 64, 78, 0.38)';
          ctx.beginPath();
          ctx.moveTo(-carLen * 0.44, -carWid * 0.38);
          ctx.lineTo(-carLen * 0.44 - tailLen * 0.42, -carWid * 0.56);
          ctx.lineTo(-carLen * 0.44 - tailLen * 0.42, carWid * 0.56);
          ctx.lineTo(-carLen * 0.44, carWid * 0.38);
          ctx.closePath();
          ctx.fill();
          ctx.globalCompositeOperation = 'source-over';
        }

        ctx.fillStyle = car.bodyTint;
        ctx.fillRect(-carLen * 0.5, -carWid * 0.5, carLen, carWid);

        ctx.fillStyle = 'rgba(196, 214, 240, 0.38)';
        ctx.fillRect(-carLen * 0.22, -carWid * 0.30, carLen * 0.42, carWid * 0.60);

        ctx.globalCompositeOperation = 'screen';
        const lampR = Math.max(0.85, carWid * 0.28);
        ctx.fillStyle = '#FFFDF0';
        ctx.fillRect(carLen * 0.38, -carWid * 0.40, lampR * 1.35, lampR * 1.1);
        ctx.fillRect(carLen * 0.38, carWid * 0.14, lampR * 1.35, lampR * 1.1);

        ctx.fillStyle = '#FF3344';
        ctx.fillRect(-carLen * 0.50, -carWid * 0.40, lampR * 1.3, lampR * 1.05);
        ctx.fillRect(-carLen * 0.50, carWid * 0.14, lampR * 1.3, lampR * 1.05);

        ctx.restore();
      };

      // Pass 6A: Draw all roads & receding perspective avenues that pass UNDER/BEHIND the Ponte Estaiada!
      for (const car of vehicles) {
        if (
          car.splineIdx === 0 ||
          car.splineIdx === 1 ||
          car.splineIdx === 5 ||
          car.splineIdx === 6 ||
          car.splineIdx === 9 ||
          car.splineIdx === 10 ||
          car.splineIdx === 11 ||
          car.splineIdx === 12
        ) {
          drawVehicle(car);
        }
      }

      // Pass 6B: Ponte Estaiada Photo-Locked Occlusion Pass!
      // Re-draw the real photo's concrete upper/lower bridge decks + X-mast tower + golden stay cables OVER Pass 6A
      // so Marginal Pinheiros cars visibly pass UNDER the bridge and L5 ramp cars pass BEHIND the iconic mast & cables!
      if (bgCacheReady && bgCacheCanvas) {
        ctx.save();
        ctx.beginPath();
        // 1) Upper bridge concrete deck slab & guardrails crossing over Left Marginal (u=0.17..0.46)
        ctx.moveTo(px(0.175), py(0.594));
        ctx.lineTo(px(0.460), py(0.570));
        ctx.lineTo(px(0.460), py(0.588));
        ctx.lineTo(px(0.175), py(0.614));
        ctx.closePath();

        // 2) Lower bridge concrete viaduct slab crossing over Left Marginal (u=0.175..0.445)
        ctx.moveTo(px(0.175), py(0.631));
        ctx.lineTo(px(0.445), py(0.578));
        ctx.lineTo(px(0.445), py(0.595));
        ctx.lineTo(px(0.175), py(0.651));
        ctx.closePath();

        // 3) Ponte Estaiada iconic illuminated X-shaped concrete mast tower & piers (occludes L5 ramp behind it!)
        ctx.moveTo(px(0.336), py(0.332));
        ctx.lineTo(px(0.354), py(0.332));
        ctx.lineTo(px(0.351), py(0.505));
        ctx.lineTo(px(0.356), py(0.662));
        ctx.lineTo(px(0.331), py(0.662));
        ctx.lineTo(px(0.335), py(0.505));
        ctx.closePath();

        ctx.clip();
        ctx.drawImage(bgCacheCanvas, 0, 0);
        ctx.restore();

        // 4) Translucent golden stay-cable fan veil + crisp warm cables in front of L5 ramp & L0/L1
        ctx.save();
        ctx.beginPath();
        // Left cable fan (from mast down to deck over L0/L1)
        ctx.moveTo(px(0.340), py(0.365));
        ctx.lineTo(px(0.245), py(0.595));
        ctx.lineTo(px(0.336), py(0.586));
        ctx.closePath();
        // Right cable fan (from mast down to deck directly in front of L5!)
        ctx.moveTo(px(0.348), py(0.365));
        ctx.lineTo(px(0.442), py(0.574));
        ctx.lineTo(px(0.350), py(0.584));
        ctx.closePath();
        ctx.clip();
        ctx.globalAlpha = 0.56;
        ctx.drawImage(bgCacheCanvas, 0, 0);
        ctx.restore();

        // Crisp illuminated golden stay-cables layered cleanly in front of the behind-bridge traffic
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 226, 166, 0.52)';
        ctx.lineWidth = Math.max(0.8, 1.05 * scaleK);
        const cablePairs: Array<[number, number, number, number]> = [
          // Right fan cables crossing in front of L5 orange ramp
          [0.346, 0.376, 0.432, 0.573],
          [0.346, 0.394, 0.418, 0.575],
          [0.346, 0.412, 0.404, 0.577],
          [0.346, 0.430, 0.390, 0.578],
          [0.346, 0.448, 0.376, 0.580],
          [0.346, 0.466, 0.364, 0.581],
          // Left fan cables crossing in front of L0/L1 Marginal
          [0.340, 0.376, 0.258, 0.592],
          [0.340, 0.396, 0.274, 0.590],
          [0.340, 0.416, 0.290, 0.589],
          [0.340, 0.436, 0.306, 0.587],
          [0.340, 0.456, 0.320, 0.585],
        ];
        ctx.beginPath();
        for (const [u0, v0, u1, v1] of cablePairs) {
          ctx.moveTo(px(u0), py(v0));
          ctx.lineTo(px(u1), py(v1));
        }
        ctx.stroke();
        ctx.restore();
      }

      // Pass 6C: Draw vehicles traveling ON TOP of the bridge decks (L7, L8) & foreground highways/ramps (L2, L3, L4)
      for (const car of vehicles) {
        if (car.splineIdx === 2 || car.splineIdx === 3 || car.splineIdx === 4 || car.splineIdx === 7 || car.splineIdx === 8) {
          drawVehicle(car);
        }
      }

      // 7. Rich shimmering skyscraper & bridge light reflections dancing across the Pinheiros river water!
      ctx.save();
      // Clip strictly inside the dark Pinheiros River corridor (between Left & Right Marginals)
      ctx.beginPath();
      ctx.moveTo(px(0.365), py(0.604));
      ctx.lineTo(px(0.450), py(0.604));
      ctx.lineTo(px(0.710), py(0.878));
      ctx.lineTo(px(0.425), py(0.840));
      ctx.lineTo(px(0.372), py(0.720));
      ctx.closePath();
      ctx.clip();

      ctx.globalCompositeOperation = 'screen';

      // 7A. Vertical rippled columns of BLINKING skyscraper windows & golden bridge lights projected onto the river!
      for (let cIdx = 0; cIdx < RIVER_BUILDING_REFLECTION_COLS.length; cIdx++) {
        const col = RIVER_BUILDING_REFLECTION_COLS[cIdx];
        // Live brightness boost synced with building floors switching ON/OFF in that skyscraper!
        let liveBoost = 0.76;
        if (col.facadeIdx >= 0) {
          let litSum = 0;
          let count = 0;
          for (let f = 0; f < buildingFloors.length; f++) {
            const fl = buildingFloors[f];
            if (fl.facadeIdx === col.facadeIdx) {
              litSum += fl.currentVal;
              count++;
            }
          }
          if (count > 0) {
            liveBoost = Math.max(0.42, Math.min(1.38, 0.84 + (litSum / count) * 0.56));
          }
        }

        const slices = 13;
        for (let r = 0; r < slices; r++) {
          const frac = r / (slices - 1);
          const vPos = col.vTop + (col.vBot - col.vTop) * frac;
          const rippleShift = Math.sin(tSec * 2.7 + r * 0.92 + cIdx * 1.4) * (0.0028 + frac * 0.0038);
          const sliceW =
            col.widthU *
            drawW *
            (0.60 + frac * 0.62) *
            (0.78 + 0.28 * Math.cos(tSec * 3.1 + r * 1.15 + cIdx));
          const rx = px(col.u + rippleShift) - sliceW * 0.5;
          const ry = py(vPos);
          const sliceH = Math.max(1.5, (1.9 + frac * 1.9) * scaleK);

          // Distinct blinking/twinkling water-projected building window pulse (sharp on/off flashes + wave shimmer)
          const slowBlink = 0.5 + 0.5 * Math.sin(tSec * (2.6 + (cIdx % 4) * 0.75) + r * 1.85 + cIdx * 2.1);
          const fastTwinkle = Math.pow(
            Math.max(0, Math.sin(tSec * (5.8 + ((r + cIdx) % 5) * 1.15) + r * 2.7 + cIdx * 1.3)),
            4
          );
          const blinkGate = slowBlink > 0.22 ? 0.35 + slowBlink * 0.65 + fastTwinkle * 0.95 : 0.08 + fastTwinkle * 0.85;
          const depthFade = 1 - frac * 0.52;
          const alpha = Math.min(0.62, 0.22 * col.strength * liveBoost * depthFade * blinkGate);

          ctx.fillStyle = col.warm
            ? `rgba(255, 206, 108, ${alpha.toFixed(3)})`
            : `rgba(128, 214, 255, ${(alpha * 0.94).toFixed(3)})`;
          ctx.fillRect(rx, ry, Math.max(4, sliceW), sliceH);

          // Bright blinking specular window-flash core dancing on the water ripples
          if (fastTwinkle > 0.28 || (r + cIdx) % 2 === 0) {
            const coreAlpha = Math.min(0.82, alpha * (0.72 + fastTwinkle * 1.15));
            ctx.fillStyle = col.warm
              ? `rgba(255, 250, 212, ${coreAlpha.toFixed(3)})`
              : `rgba(230, 248, 255, ${coreAlpha.toFixed(3)})`;
            const glintW = Math.max(2.2, sliceW * (0.34 + fastTwinkle * 0.34));
            const glintX = rx + (sliceW - glintW) * (0.32 + 0.36 * Math.sin(tSec * 4.2 + r + cIdx));
            ctx.fillRect(glintX, ry, glintW, Math.max(1.1, sliceH * 0.64));
          }
        }
      }

      // 7B. Blinking rooftop aviation beacons & neon tower crowns reflected vertically in the river
      const riverBeaconCols = [
        { u: 0.398, vTop: 0.625, vBot: 0.785, speed: 2.35, phase: 0.2, rgb: '255, 78, 92' },
        { u: 0.448, vTop: 0.635, vBot: 0.805, speed: 2.85, phase: 1.7, rgb: '56, 214, 255' },
        { u: 0.506, vTop: 0.655, vBot: 0.835, speed: 2.15, phase: 3.1, rgb: '255, 216, 118' },
        { u: 0.562, vTop: 0.680, vBot: 0.855, speed: 3.10, phase: 0.9, rgb: '255, 86, 98' },
      ];
      for (let bIdx = 0; bIdx < riverBeaconCols.length; bIdx++) {
        const rb = riverBeaconCols[bIdx];
        const pulse = Math.pow(Math.max(0, Math.sin(tSec * rb.speed + rb.phase)), 3);
        if (pulse < 0.08) continue;
        for (let s = 0; s < 6; s++) {
          const f = s / 5;
          const sy = py(rb.vTop + (rb.vBot - rb.vTop) * f);
          const sx = px(rb.u + Math.sin(tSec * 3.8 + s * 1.4 + bIdx) * 0.0032);
          const sw = Math.max(5, (10 + f * 14) * scaleK * (0.65 + pulse * 0.6));
          const sa = Math.min(0.68, pulse * (1 - f * 0.52) * 0.62);
          ctx.fillStyle = `rgba(${rb.rgb}, ${sa.toFixed(3)})`;
          ctx.fillRect(sx - sw * 0.5, sy, sw, Math.max(1.3, 2.0 * scaleK));
        }
      }

      // 7C. Fine twinkling horizontal water ripple sparkles along the river current
      for (let i = 0; i < RIVER_REFLECTIONS.length; i++) {
        const ref = RIVER_REFLECTIONS[i];
        const rx = px(ref.u + Math.sin(tSec * 2.0 + i * 1.3) * 0.0042);
        const ry = py(ref.v);
        const twinkle = Math.pow(Math.max(0, Math.sin(tSec * (3.4 + (i % 4) * 0.8) + i * 1.9)), 2);
        const rw = ref.len * drawW * (0.78 + 0.42 * twinkle);
        const alpha = 0.12 + 0.36 * twinkle;
        ctx.fillStyle = ref.warm
          ? `rgba(255, 212, 92, ${alpha.toFixed(3)})`
          : `rgba(140, 222, 255, ${(alpha * 0.90).toFixed(3)})`;
        ctx.fillRect(rx, ry, Math.max(6, rw), Math.max(1.3, 1.9 * scaleK));
      }
      ctx.restore();

      // End window-glass clip
      ctx.restore();

      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    const imgEl = imgRef.current;
    const handleImgLoad = () => {
      if (prefersReducedMotion) {
        renderFrame(performance.now());
      }
    };
    if (imgEl) {
      imgEl.addEventListener('load', handleImgLoad);
    }

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      if (ro) ro.disconnect();
      if (imgEl) imgEl.removeEventListener('load', handleImgLoad);
    };
  }, [variant]);

  const gradeOverlay =
    variant === 'sports'
      ? 'linear-gradient(180deg, rgba(4,24,28,0.32) 0%, rgba(6,20,30,0.10) 55%, rgba(2,8,16,0.56) 100%)'
      : variant === 'reporter'
        ? 'linear-gradient(180deg, rgba(6,16,38,0.32) 0%, rgba(8,14,30,0.10) 56%, rgba(2,6,18,0.54) 100%)'
        : studioTheme === 'podcast-warm'
          ? 'linear-gradient(180deg, rgba(36,16,6,0.34) 0%, rgba(16,10,8,0.10) 55%, rgba(4,4,8,0.56) 100%)'
          : studioTheme === 'arena-blue'
            ? 'linear-gradient(180deg, rgba(5,20,48,0.36) 0%, rgba(8,16,36,0.10) 55%, rgba(2,6,18,0.58) 100%)'
            : 'linear-gradient(180deg, rgba(8,12,26,0.32) 0%, rgba(10,14,26,0.09) 55%, rgba(3,6,16,0.54) 100%)';

  const speakerSpotOverlay =
    variant === 'talkshow'
      ? activeSpeaker === 'host'
        ? 'radial-gradient(circle at 30% 40%, rgba(56,189,248,0.18), transparent 52%), radial-gradient(circle at 70% 42%, rgba(245,158,11,0.05), transparent 48%)'
        : activeSpeaker === 'guest'
          ? 'radial-gradient(circle at 70% 40%, rgba(245,158,11,0.18), transparent 52%), radial-gradient(circle at 30% 42%, rgba(56,189,248,0.05), transparent 48%)'
          : 'radial-gradient(circle at 50% 42%, rgba(251,191,36,0.08), transparent 58%)'
      : variant === 'sports'
        ? 'radial-gradient(circle at 50% 38%, rgba(16,185,129,0.14), transparent 56%)'
        : 'radial-gradient(circle at 50% 38%, rgba(56,189,248,0.13), transparent 56%)';

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none">
      {/* Gently drifting panoramic city skyline layer (static-framed in talkshow mode to avoid continuous 60fps full-screen GPU layer recomposition!) */}
      <div
        className={variant === 'talkshow' ? 'absolute inset-0 w-full h-full' : 'absolute inset-[-3%] w-[106%] h-[106%]'}
        style={
          variant === 'talkshow'
            ? undefined
            : {
                animation: 'liveCityPan 34s ease-in-out infinite alternate',
              }
        }
      >
        {/* Instant first-paint backdrop image also used as source for exact pixel-locked canvas drawImage */}
        <img
          ref={imgRef}
          src={liveCityBackdropUrl}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 w-full h-full"
        />
      </div>

      {/* Broadcast Color Grading & Vignette */}
      <div className="absolute inset-0" style={{ background: gradeOverlay }} />

      {/* Dynamic Studio Spotlight (instant swap avoids expensive 500ms full-viewport radial-gradient repaints) */}
      <div
        className="absolute inset-0"
        style={{ background: speakerSpotOverlay }}
      />

      {/* Subtle Glossy Studio Stage Floor Horizon */}
      <div
        className="absolute inset-x-0 bottom-0 h-[12%]"
        style={{
          background:
            'linear-gradient(180deg, rgba(2,6,23,0) 0%, rgba(2,6,23,0.42) 55%, rgba(2,6,23,0.82) 100%)',
        }}
      />

      <style>{`
        @keyframes liveCityPan {
          0% { transform: scale(1.02) translate3d(-0.9%, -0.4%, 0); }
          50% { transform: scale(1.045) translate3d(0.6%, 0.3%, 0); }
          100% { transform: scale(1.02) translate3d(1.0%, -0.3%, 0); }
        }
        @media (prefers-reduced-motion: reduce) {
          @keyframes liveCityPan {
            0%, 100% { transform: scale(1.01) translate3d(0, 0, 0); }
          }
        }
      `}</style>
    </div>
  );
};

export default React.memo(LiveCityVideoBackdrop);
