import React from 'react';
import { BottomStyle, ClothingStyle, FootwearStyle, LegPose } from '../types';
import { mixHex, adjustColor } from '../utils/colorUtils';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface LegPoseState {
  pelvisShiftX: number;
  pelvisTilt: number;
  hipYawDeg: number;      // -45..+45 independent 3D hip rotation angle
  leftHipOffsetY: number;
  rightHipOffsetY: number;
  leftKneeX: number;
  leftKneeY: number;
  rightKneeX: number;
  rightKneeY: number;
  leftKneeBend: number;   // 0..1 articulated knee flexion
  rightKneeBend: number;  // 0..1 articulated knee flexion
  leftAnkleX: number;
  leftAnkleY: number;
  rightAnkleX: number;
  rightAnkleY: number;
  leftFootTurn: number;   // -1 (inward) to +1 (outward)
  rightFootTurn: number;
  leftHeelLift: number;   // 0..1 (heel lifted, ball of foot planted on floor)
  rightHeelLift: number;
  leftToeLift: number;    // 0..1 (toes/forefoot lifted, heel planted on floor)
  rightToeLift: number;
  leftFootScaleY: number; // perspective foreshortening when stepping forward
  rightFootScaleY: number;
  crossFrontLeg: number;  // 0 = normal, >0.35 = right leg in front, <-0.35 = left leg in front
  floorY?: number;        // Effective floor contact Y (1028 standing, 894 seated)
}

export const DEFAULT_LEG_POSE_STATE: LegPoseState = {
  pelvisShiftX: 0,
  pelvisTilt: 0,
  hipYawDeg: 0,
  leftHipOffsetY: 0,
  rightHipOffsetY: 0,
  leftKneeX: 118,
  leftKneeY: 774,
  rightKneeX: 182,
  rightKneeY: 774,
  leftKneeBend: 0,
  rightKneeBend: 0,
  leftAnkleX: 116,
  leftAnkleY: 980,
  rightAnkleX: 184,
  rightAnkleY: 980,
  leftFootTurn: -0.35,
  rightFootTurn: 0.35,
  leftHeelLift: 0,
  rightHeelLift: 0,
  leftToeLift: 0,
  rightToeLift: 0,
  leftFootScaleY: 1,
  rightFootScaleY: 1,
  crossFrontLeg: 0,
  floorY: 1028,
};

export const FLOOR_Y = 1028;
export const SEATED_FLOOR_Y = 894;

export function getTargetLegPoseState(
  legPose: LegPose | undefined,
  bodyPose: string | undefined,
  hipHalfW: number,
  isMale = false,
  isSeated = false
): LegPoseState {
  const pose = legPose || 'natural';
  const baseHalf = Math.max(28, Math.min(44, hipHalfW * (isMale ? 0.62 : 0.56)));

  if (isSeated) {
    if (pose === 'crossed-ankle') {
      return {
        pelvisShiftX: -2,
        pelvisTilt: -1.0,
        hipYawDeg: 8,
        leftHipOffsetY: -2,
        rightHipOffsetY: 2,
        leftKneeX: 150 - baseHalf * 0.54,
        leftKneeY: 626,
        rightKneeX: 150 + baseHalf * 0.44,
        rightKneeY: 618,
        leftKneeBend: 0.90,
        rightKneeBend: 0.94,
        leftAnkleX: 150 + 8,
        leftAnkleY: 842,
        rightAnkleX: 150 - 20,
        rightAnkleY: 826,
        leftFootTurn: 0.16,
        rightFootTurn: -0.46,
        leftHeelLift: 0,
        rightHeelLift: 0.24,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 1.08,
        rightFootScaleY: 1.12,
        crossFrontLeg: 1,
        floorY: SEATED_FLOOR_Y,
      };
    }

    const spreadMult = isMale ? 1.24 : 0.96;
    const ankleMult = isMale ? 1.14 : 0.88;
    return {
      pelvisShiftX: 0,
      pelvisTilt: 0,
      hipYawDeg: 0,
      leftHipOffsetY: 0,
      rightHipOffsetY: 0,
      leftKneeX: 150 - baseHalf * spreadMult,
      leftKneeY: 624,
      rightKneeX: 150 + baseHalf * spreadMult,
      rightKneeY: 624,
      leftKneeBend: 0.92,
      rightKneeBend: 0.92,
      leftAnkleX: 150 - baseHalf * ankleMult,
      leftAnkleY: 842,
      rightAnkleX: 150 + baseHalf * ankleMult,
      rightAnkleY: 842,
      leftFootTurn: -0.26,
      rightFootTurn: 0.26,
      leftHeelLift: 0,
      rightHeelLift: 0,
      leftToeLift: 0,
      rightToeLift: 0,
      leftFootScaleY: 1.10,
      rightFootScaleY: 1.10,
      crossFrontLeg: 0,
      floorY: SEATED_FLOOR_Y,
    };
  }

  const swayMult = isMale ? 0.36 : 1.0;

  // Subtle automatic hip alignment when upper body is in contrapposto/hip rest pose and legPose is 'natural'
  // (Male avatars keep a stiffer, firmer grounded pelvis with minimal hip-cocking)
  const autoHipSway =
    (pose === 'natural'
      ? bodyPose === 'hand-on-hip' || bodyPose === 'hip-and-thigh'
        ? -5.5
        : bodyPose === 'hand-on-hip-left'
        ? 5.5
        : bodyPose === 'contrapposto'
        ? 6.2
        : bodyPose === 'hand-on-thigh-right'
        ? -3.6
        : bodyPose === 'hand-on-thigh-left'
        ? 3.6
        : bodyPose === 'hand-in-pocket-right'
        ? -4.0
        : bodyPose === 'hand-in-pocket-left'
        ? 4.0
        : bodyPose === 'both-hands-hips' || bodyPose === 'hands-on-thighs' || bodyPose === 'hands-in-pockets'
        ? 0
        : 0
      : 0) * swayMult;

  switch (pose) {
    case 'contrapposto':
      return {
        pelvisShiftX: -7.5,
        pelvisTilt: -3.2,
        hipYawDeg: -14,
        leftHipOffsetY: -4,
        rightHipOffsetY: 5,
        leftKneeX: 150 - baseHalf * 0.88 - 5,
        leftKneeY: 772,
        rightKneeX: 150 + baseHalf * 0.96 + 7,
        rightKneeY: 781,
        leftKneeBend: 0.05,
        rightKneeBend: 0.38,
        leftAnkleX: 150 - baseHalf * 0.82 - 4,
        leftAnkleY: 980,
        rightAnkleX: 150 + baseHalf * 1.12 + 12,
        rightAnkleY: 974,
        leftFootTurn: -0.22,
        rightFootTurn: 0.62,
        leftHeelLift: 0,
        rightHeelLift: 0.28,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 1,
        rightFootScaleY: 1.03,
        crossFrontLeg: 0,
      };
    case 'crossed-ankle':
      return {
        pelvisShiftX: -3.5,
        pelvisTilt: -2.0,
        hipYawDeg: 20,
        leftHipOffsetY: -2,
        rightHipOffsetY: 3,
        leftKneeX: 150 - baseHalf * 0.54,
        leftKneeY: 774,
        rightKneeX: 150 + baseHalf * 0.42,
        rightKneeY: 779,
        leftKneeBend: 0.08,
        rightKneeBend: 0.34,
        leftAnkleX: 150 + 4,
        leftAnkleY: 980,
        rightAnkleX: 150 - 20,
        rightAnkleY: 974,
        leftFootTurn: 0.18,
        rightFootTurn: -0.58,
        leftHeelLift: 0,
        rightHeelLift: 0.48,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 0.98,
        rightFootScaleY: 1.05,
        crossFrontLeg: 1,
      };
    case 'relaxed-open':
      return {
        pelvisShiftX: 0,
        pelvisTilt: 0,
        hipYawDeg: 0,
        leftHipOffsetY: 0,
        rightHipOffsetY: 0,
        leftKneeX: 150 - baseHalf * 1.18 - 4,
        leftKneeY: 776,
        rightKneeX: 150 + baseHalf * 1.18 + 4,
        rightKneeY: 776,
        leftKneeBend: 0.08,
        rightKneeBend: 0.08,
        leftAnkleX: 150 - baseHalf * 1.34 - 8,
        leftAnkleY: 980,
        rightAnkleX: 150 + baseHalf * 1.34 + 8,
        rightAnkleY: 980,
        leftFootTurn: -0.46,
        rightFootTurn: 0.46,
        leftHeelLift: 0,
        rightHeelLift: 0,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 1,
        rightFootScaleY: 1,
        crossFrontLeg: 0,
      };
    case 'wide-stance':
      return {
        pelvisShiftX: 0,
        pelvisTilt: 0,
        hipYawDeg: 0,
        leftHipOffsetY: 0,
        rightHipOffsetY: 0,
        leftKneeX: 150 - baseHalf * 1.38 - 10,
        leftKneeY: 778,
        rightKneeX: 150 + baseHalf * 1.38 + 10,
        rightKneeY: 778,
        leftKneeBend: 0.12,
        rightKneeBend: 0.12,
        leftAnkleX: 150 - baseHalf * 1.72 - 16,
        leftAnkleY: 980,
        rightAnkleX: 150 + baseHalf * 1.72 + 16,
        rightAnkleY: 980,
        leftFootTurn: -0.62,
        rightFootTurn: 0.62,
        leftHeelLift: 0,
        rightHeelLift: 0,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 1,
        rightFootScaleY: 1,
        crossFrontLeg: 0,
      };
    case 'step-forward':
      return {
        pelvisShiftX: 3.5,
        pelvisTilt: 1.8,
        hipYawDeg: 18,
        leftHipOffsetY: 3,
        rightHipOffsetY: -3,
        leftKneeX: 150 - baseHalf * 0.88 - 2,
        leftKneeY: 770,
        rightKneeX: 150 + baseHalf * 0.86 + 6,
        rightKneeY: 787,
        leftKneeBend: 0.14,
        rightKneeBend: 0.36,
        leftAnkleX: 150 - baseHalf * 0.92 - 4,
        leftAnkleY: 972,
        rightAnkleX: 150 + baseHalf * 0.94 + 8,
        rightAnkleY: 985,
        leftFootTurn: -0.42,
        rightFootTurn: 0.14,
        leftHeelLift: 0.24,
        rightHeelLift: 0,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 0.92,
        rightFootScaleY: 1.12,
        crossFrontLeg: 0,
      };
    case 'heel-pop':
      return {
        pelvisShiftX: 5.5,
        pelvisTilt: 2.6,
        hipYawDeg: -22,
        leftHipOffsetY: 4,
        rightHipOffsetY: -3,
        leftKneeX: 150 - baseHalf * 0.86 - 6,
        leftKneeY: 784,
        rightKneeX: 150 + baseHalf * 0.82 + 4,
        rightKneeY: 772,
        leftKneeBend: 0.48,
        rightKneeBend: 0.06,
        leftAnkleX: 150 - baseHalf * 0.98 - 10,
        leftAnkleY: 965,
        rightAnkleX: 150 + baseHalf * 0.84 + 4,
        rightAnkleY: 980,
        leftFootTurn: -0.32,
        rightFootTurn: 0.26,
        leftHeelLift: 0.78,
        rightHeelLift: 0,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 1.06,
        rightFootScaleY: 1,
        crossFrontLeg: 0,
      };
    case 'weight-left':
      return {
        pelvisShiftX: isMale ? -5.8 : -8.5,
        pelvisTilt: isMale ? -2.2 : -3.4,
        hipYawDeg: isMale ? -6 : -10,
        leftHipOffsetY: isMale ? -2.5 : -3.8,
        rightHipOffsetY: isMale ? 3.2 : 4.6,
        leftKneeX: 150 - baseHalf * 0.96 - 2,
        leftKneeY: 774,
        rightKneeX: 150 + baseHalf * 1.12 + 7,
        rightKneeY: 782,
        leftKneeBend: 0.04,
        rightKneeBend: isMale ? 0.28 : 0.40,
        leftAnkleX: 150 - baseHalf * 0.96 - 2,
        leftAnkleY: 980,
        rightAnkleX: 150 + baseHalf * 1.24 + 11,
        rightAnkleY: 976,
        leftFootTurn: -0.24,
        rightFootTurn: 0.54,
        leftHeelLift: 0,
        rightHeelLift: isMale ? 0.14 : 0.34,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 1,
        rightFootScaleY: 1.03,
        crossFrontLeg: 0,
      };
    case 'weight-right':
      return {
        pelvisShiftX: isMale ? 5.8 : 8.5,
        pelvisTilt: isMale ? 2.2 : 3.4,
        hipYawDeg: isMale ? 6 : 10,
        leftHipOffsetY: isMale ? 3.2 : 4.6,
        rightHipOffsetY: isMale ? -2.5 : -3.8,
        leftKneeX: 150 - baseHalf * 1.12 - 7,
        leftKneeY: 782,
        rightKneeX: 150 + baseHalf * 0.96 + 2,
        rightKneeY: 774,
        leftKneeBend: isMale ? 0.28 : 0.40,
        rightKneeBend: 0.04,
        leftAnkleX: 150 - baseHalf * 1.24 - 11,
        leftAnkleY: 976,
        rightAnkleX: 150 + baseHalf * 0.96 + 2,
        rightAnkleY: 980,
        leftFootTurn: -0.54,
        rightFootTurn: 0.24,
        leftHeelLift: isMale ? 0.14 : 0.34,
        rightHeelLift: 0,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 1.03,
        rightFootScaleY: 1,
        crossFrontLeg: 0,
      };
    case 'weight-shift-auto':
    case 'natural':
    default:
      return {
        pelvisShiftX: autoHipSway,
        pelvisTilt: autoHipSway * 0.35,
        hipYawDeg: 0,
        leftHipOffsetY: autoHipSway < -1 ? -2 : autoHipSway > 1 ? 2 : 0,
        rightHipOffsetY: autoHipSway < -1 ? 2 : autoHipSway > 1 ? -2 : 0,
        leftKneeX: 150 - baseHalf * 0.96 + autoHipSway * 0.45,
        leftKneeY: 774,
        rightKneeX: 150 + baseHalf * 0.96 + autoHipSway * 0.45,
        rightKneeY: 774,
        leftKneeBend: 0,
        rightKneeBend: 0,
        leftAnkleX: 150 - baseHalf * 1.02 + autoHipSway * 0.25,
        leftAnkleY: 980,
        rightAnkleX: 150 + baseHalf * 1.02 + autoHipSway * 0.25,
        rightAnkleY: 980,
        leftFootTurn: -0.34,
        rightFootTurn: 0.34,
        leftHeelLift: 0,
        rightHeelLift: 0,
        leftToeLift: 0,
        rightToeLift: 0,
        leftFootScaleY: 1,
        rightFootScaleY: 1,
        crossFrontLeg: 0,
      };
  }
}

export function lerpLegPoseState(
  curr: LegPoseState,
  target: LegPoseState,
  alpha: number
): LegPoseState {
  const mix = (a: number, b: number) => a + (b - a) * alpha;
  return {
    pelvisShiftX: mix(curr.pelvisShiftX, target.pelvisShiftX),
    pelvisTilt: mix(curr.pelvisTilt, target.pelvisTilt),
    hipYawDeg: mix(curr.hipYawDeg, target.hipYawDeg),
    leftHipOffsetY: mix(curr.leftHipOffsetY, target.leftHipOffsetY),
    rightHipOffsetY: mix(curr.rightHipOffsetY, target.rightHipOffsetY),
    leftKneeX: mix(curr.leftKneeX, target.leftKneeX),
    leftKneeY: mix(curr.leftKneeY, target.leftKneeY),
    rightKneeX: mix(curr.rightKneeX, target.rightKneeX),
    rightKneeY: mix(curr.rightKneeY, target.rightKneeY),
    leftKneeBend: mix(curr.leftKneeBend, target.leftKneeBend),
    rightKneeBend: mix(curr.rightKneeBend, target.rightKneeBend),
    leftAnkleX: mix(curr.leftAnkleX, target.leftAnkleX),
    leftAnkleY: mix(curr.leftAnkleY, target.leftAnkleY),
    rightAnkleX: mix(curr.rightAnkleX, target.rightAnkleX),
    rightAnkleY: mix(curr.rightAnkleY, target.rightAnkleY),
    leftFootTurn: mix(curr.leftFootTurn, target.leftFootTurn),
    rightFootTurn: mix(curr.rightFootTurn, target.rightFootTurn),
    leftHeelLift: mix(curr.leftHeelLift, target.leftHeelLift),
    rightHeelLift: mix(curr.rightHeelLift, target.rightHeelLift),
    leftToeLift: mix(curr.leftToeLift, target.leftToeLift),
    rightToeLift: mix(curr.rightToeLift, target.rightToeLift),
    leftFootScaleY: mix(curr.leftFootScaleY, target.leftFootScaleY),
    rightFootScaleY: mix(curr.rightFootScaleY, target.rightFootScaleY),
    crossFrontLeg: mix(curr.crossFrontLeg, target.crossFrontLeg),
    floorY: mix(curr.floorY ?? FLOOR_Y, target.floorY ?? FLOOR_Y),
  };
}

export function resolveBottomStyle(
  bottomStyle: BottomStyle | undefined,
  clothingStyle: ClothingStyle,
  isFeminine: boolean
): Exclude<BottomStyle, 'auto'> {
  if (bottomStyle && bottomStyle !== 'auto') return bottomStyle;
  if (
    clothingStyle === 'sport-top' ||
    clothingStyle === 'sport-tee' ||
    clothingStyle === 'track-jacket'
  ) {
    return 'legging';
  }
  if (
    clothingStyle === 'suit-tie' ||
    clothingStyle === 'blazer' ||
    clothingStyle === 'dress-shirt' ||
    clothingStyle === 'turtleneck'
  ) {
    return 'tailored';
  }
  if (clothingStyle === 'hoodie' && isFeminine) {
    return 'legging';
  }
  return 'jeans';
}

export function resolveFootwearStyle(
  footwearStyle: FootwearStyle | undefined,
  clothingStyle: ClothingStyle,
  resolvedBottom: Exclude<BottomStyle, 'auto'>
): Exclude<FootwearStyle, 'auto'> {
  if (footwearStyle && footwearStyle !== 'auto') return footwearStyle;
  if (clothingStyle === 'dark-goth-dress' || clothingStyle === 'punk-newwave-dress') {
    return 'boots';
  }
  if (
    clothingStyle === 'sport-top' ||
    clothingStyle === 'sport-tee' ||
    clothingStyle === 'track-jacket' ||
    resolvedBottom === 'legging' ||
    resolvedBottom === 'sport-shorts' ||
    clothingStyle === 'hoodie'
  ) {
    return 'sneakers';
  }
  if (
    clothingStyle === 'suit-tie' ||
    clothingStyle === 'blazer' ||
    clothingStyle === 'floral-dress' ||
    clothingStyle === 'dress-shirt' ||
    resolvedBottom === 'tailored'
  ) {
    return 'classic';
  }
  return 'sneakers';
}

interface LowerBodyLegsProps {
  uid: string;
  isDress: boolean;
  clothingStyle: ClothingStyle;
  bottomStyle?: BottomStyle;
  footwearStyle?: FootwearStyle;
  pantsColor?: string;
  clothingColor: string;
  isFeminine: boolean;
  bodyBuild: number;
  skinColor: string;
  skinLight: string;
  skinDark: string;
  skinDeep: string;
  skinWarm: string;
  waistHalfW: number;
  hipHalfW: number;
  rawHipHalfW?: number;
  waL?: number;
  waR?: number;
  hiL?: number;
  hiR?: number;
  hipY: number;
  waistY: number;
  cxWaist: number;
  cxPelvis: number;
  waistCenterX?: number;
  hipCenterX?: number;
  legPoseState: LegPoseState;
  worldLight: { x: number; y: number; z: number };
  lightIntensity: number;
  bodyShadowIntensity: number;
  // Torso breathing inverse transform so feet stay 100% glued to FLOOR_Y
  inverseTransformPoint: (wx: number, wy: number) => { x: number; y: number };
  // For dress mode, clip above dress hem so hip skin never pokes out
  clipAboveDressHem?: boolean;
  // Hands-in-pockets blend weights (0..1) and local wrist entry coordinates for realistic fabric hand-volume bulge
  leftPocketDepth?: number;
  rightPocketDepth?: number;
  leftPocketWrist?: { x: number; y: number };
  rightPocketWrist?: { x: number; y: number };
  // Render floor shadows only (drawn behind everything) vs legs & shoes
  layer: 'floor-shadow' | 'legs';
}

interface LegPoints {
  sideSign: -1 | 1;
  gluteCrestX: number;
  gluteCrestY: number;
  gluteFoldX: number;
  gluteFoldY: number;
  isGluteProfile: boolean;
  midCurveOut: number;
  hipOutX: number;
  hipOutY: number;
  hipInX: number;
  hipInY: number;
  thighOutX: number;
  thighOutY: number;
  thighInX: number;
  thighInY: number;
  kneeOutX: number;
  kneeOutY: number;
  kneeInX: number;
  kneeInY: number;
  calfOutX: number;
  calfOutY: number;
  calfInX: number;
  calfInY: number;
  ankleOutX: number;
  ankleOutY: number;
  ankleInX: number;
  ankleInY: number;
  kneeCenterX: number;
  kneeCenterY: number;
  ankleCenterX: number;
  ankleCenterY: number;
  soleY: number;
}

function buildLegGeometry(
  side: 'left' | 'right',
  hipBaseX: number,
  hipTopY: number,
  outerHipPinX: number,
  crotchX: number,
  crotchY: number,
  kneeW: { x: number; y: number },
  ankleW: { x: number; y: number },
  soleY: number,
  thighHalfW: number,
  kneeHalfW: number,
  calfHalfW: number,
  ankleHalfW: number,
  isFeminine: boolean,
  isTightBottom: boolean,
  kneeBend = 0,
  isGluteProfile = false,
  gluteProminence = 0,
  midCurveOut = 0
): LegPoints {
  const s: -1 | 1 = side === 'left' ? -1 : 1; // -1 = outer is left (-X), +1 = outer is right (+X)
  const bend = Math.max(0, Math.min(1, kneeBend));

  // Flexing a knee pushes the knee joint forward & slightly downward/inward in 3/4 perspective
  const kneeProjY = kneeW.y + bend * 9.5;
  const kneeProjX = kneeW.x - s * bend * 3.8;
  const kneeVolBoost = 1 + bend * 0.085;

  // Outer hip anchor pinned cleanly to torso's sculpted hip edge
  const hipOutX = outerHipPinX;
  const hipOutY = hipTopY;
  const hipInX = crotchX + s * 3.0;
  const hipInY = crotchY;

  const midThighY = hipTopY + (kneeProjY - hipTopY) * 0.48;
  const midThighCx = (hipBaseX + kneeProjX) * 0.5;
  const outerThighCurve = isFeminine ? 1.07 : 1.02;
  const looseFactor = isTightBottom ? 1.0 : 1.12;

  // BOTH thighs stay balanced and proportional in thickness — NEVER one thigh way wider than the other!
  // The prominent rounded glute lives above the gluteal fold (hipTopY..gluteFoldY), then tucks gracefully into the balanced thigh.
  const thighOutX = midThighCx + s * (thighHalfW * outerThighCurve * looseFactor + midCurveOut * 0.32);
  const thighOutY = midThighY;
  const thighInX = midThighCx - s * thighHalfW * (isFeminine ? 0.80 : 0.85) * looseFactor;
  const thighInY = midThighY + 12;

  // Sculpted 3/4 glute crest & sub-gluteal fold where the rounded buttock transitions smoothly into the thigh
  const gluteCrestY = hipTopY + (isFeminine ? 20 : 17);
  const gluteCrestX = isGluteProfile
    ? hipOutX + s * (gluteProminence * 0.42 + (isFeminine ? 2.8 : 1.2))
    : hipOutX + s * (isFeminine ? 1.6 : 0.6);
  const gluteFoldY = crotchY + (isFeminine ? 14 : 11);
  const gluteFoldX =
    thighOutX + (hipOutX - thighOutX) * (isGluteProfile ? 0.34 : 0.44) + s * (isGluteProfile ? 2.2 : 1.0);

  const kneeOutX = kneeProjX + s * kneeHalfW * kneeVolBoost * (isTightBottom ? 1.0 : 1.14);
  const kneeOutY = kneeProjY;
  const kneeInX = kneeProjX - s * kneeHalfW * kneeVolBoost * (isTightBottom ? 0.94 : 1.08);
  const kneeInY = kneeProjY + 2;

  // Sculpted gastrocnemius calf peak sits ~34% down from knee to ankle (shifts softly back when knee bends)
  const calfY = kneeProjY + (ankleW.y - kneeProjY) * 0.34;
  const calfCx = kneeProjX + (ankleW.x - kneeProjX) * 0.34 + s * bend * 2.2;
  const calfOutX = calfCx + s * calfHalfW * (isTightBottom ? 1.06 : 1.16);
  const calfOutY = calfY - 4;
  const calfInX = calfCx - s * calfHalfW * (isTightBottom ? 0.94 : 1.1);
  const calfInY = calfY + 8;

  const ankleOutX = ankleW.x + s * ankleHalfW * (isTightBottom ? 1.0 : 1.28);
  const ankleOutY = ankleW.y;
  const ankleInX = ankleW.x - s * ankleHalfW * (isTightBottom ? 0.98 : 1.24);
  const ankleInY = ankleW.y + 1;

  return {
    sideSign: s,
    gluteCrestX,
    gluteCrestY,
    gluteFoldX,
    gluteFoldY,
    isGluteProfile,
    midCurveOut,
    hipOutX,
    hipOutY,
    hipInX,
    hipInY,
    thighOutX,
    thighOutY,
    thighInX,
    thighInY,
    kneeOutX,
    kneeOutY,
    kneeInX,
    kneeInY,
    calfOutX,
    calfOutY,
    calfInX,
    calfInY,
    ankleOutX,
    ankleOutY,
    ankleInX,
    ankleInY,
    kneeCenterX: kneeProjX,
    kneeCenterY: kneeProjY,
    ankleCenterX: ankleW.x,
    ankleCenterY: ankleW.y,
    soleY,
  };
}

function makeFullLegPath(p: LegPoints, extendToFootY: number): string {
  // Prominent rounded glute profile -> graceful sub-gluteal tuck -> balanced, proportional cylindrical thigh & calf
  const s = p.sideSign;
  const thighToKneeCtrlX =
    p.thighOutX + (p.kneeOutX - p.thighOutX) * 0.38 + s * p.midCurveOut * 0.34;
  return `
    M ${p.hipOutX.toFixed(1)},${p.hipOutY.toFixed(1)}
    C ${(p.gluteCrestX + s * (p.isGluteProfile ? 2.4 : 0.8)).toFixed(1)},${(p.gluteCrestY - 6).toFixed(1)}
      ${(p.gluteCrestX + s * (p.isGluteProfile ? 1.8 : 0.5)).toFixed(1)},${(p.gluteCrestY + 12).toFixed(1)}
      ${p.gluteFoldX.toFixed(1)},${p.gluteFoldY.toFixed(1)}
    C ${(p.gluteFoldX + (p.thighOutX - p.gluteFoldX) * 0.45 + s * 1.2).toFixed(1)},${(p.gluteFoldY + (p.thighOutY - p.gluteFoldY) * 0.45).toFixed(1)}
      ${(p.thighOutX + s * (p.midCurveOut * 0.35 + 1.0)).toFixed(1)},${(p.thighOutY - 14).toFixed(1)}
      ${p.thighOutX.toFixed(1)},${p.thighOutY.toFixed(1)}
    C ${thighToKneeCtrlX.toFixed(1)},${(p.thighOutY + (p.kneeOutY - p.thighOutY) * 0.46).toFixed(1)}
      ${(p.kneeOutX + (p.thighOutX - p.kneeOutX) * 0.14).toFixed(1)},${(p.kneeOutY - 22).toFixed(1)}
      ${p.kneeOutX.toFixed(1)},${p.kneeOutY.toFixed(1)}
    C ${(p.kneeOutX + (p.calfOutX - p.kneeOutX) * 0.55).toFixed(1)},${(p.kneeOutY + 22).toFixed(1)}
      ${(p.calfOutX + (p.calfOutX - p.kneeOutX) * 0.22).toFixed(1)},${(p.calfOutY - 16).toFixed(1)}
      ${p.calfOutX.toFixed(1)},${p.calfOutY.toFixed(1)}
    C ${(p.calfOutX + (p.ankleOutX - p.calfOutX) * 0.34).toFixed(1)},${(p.calfOutY + 54).toFixed(1)}
      ${(p.ankleOutX + (p.calfOutX - p.ankleOutX) * 0.2).toFixed(1)},${(p.ankleOutY - 36).toFixed(1)}
      ${p.ankleOutX.toFixed(1)},${p.ankleOutY.toFixed(1)}
    L ${p.ankleOutX.toFixed(1)},${extendToFootY.toFixed(1)}
    L ${p.ankleInX.toFixed(1)},${extendToFootY.toFixed(1)}
    L ${p.ankleInX.toFixed(1)},${p.ankleInY.toFixed(1)}
    C ${(p.ankleInX + (p.calfInX - p.ankleInX) * 0.2).toFixed(1)},${(p.ankleInY - 36).toFixed(1)}
      ${(p.calfInX + (p.ankleInX - p.calfInX) * 0.36).toFixed(1)},${(p.calfInY + 52).toFixed(1)}
      ${p.calfInX.toFixed(1)},${p.calfInY.toFixed(1)}
    C ${(p.calfInX + (p.calfInX - p.kneeInX) * 0.16).toFixed(1)},${(p.calfInY - 18).toFixed(1)}
      ${(p.kneeInX + (p.calfInX - p.kneeInX) * 0.45).toFixed(1)},${(p.kneeInY + 20).toFixed(1)}
      ${p.kneeInX.toFixed(1)},${p.kneeInY.toFixed(1)}
    C ${(p.kneeInX + (p.thighInX - p.kneeInX) * 0.16).toFixed(1)},${(p.kneeInY - 22).toFixed(1)}
      ${(p.thighInX + (p.kneeInX - p.thighInX) * 0.44).toFixed(1)},${(p.thighInY + (p.kneeInY - p.thighInY) * 0.55).toFixed(1)}
      ${p.thighInX.toFixed(1)},${p.thighInY.toFixed(1)}
    C ${(p.thighInX + (p.hipInX - p.thighInX) * 0.36).toFixed(1)},${(p.thighInY - 30).toFixed(1)}
      ${(p.hipInX + (p.thighInX - p.hipInX) * 0.42).toFixed(1)},${(p.hipInY + 18).toFixed(1)}
      ${p.hipInX.toFixed(1)},${p.hipInY.toFixed(1)}
    Z
  `;
}

// Clean outer+inner leg silhouette stroke ONLY (excludes the diagonal hipIn->hipOut closing line so ZERO seam crease crosses the thigh!)
function makeLegContourStrokes(p: LegPoints, extendToFootY: number): string {
  const s = p.sideSign;
  const thighToKneeCtrlX =
    p.thighOutX + (p.kneeOutX - p.thighOutX) * 0.38 + s * p.midCurveOut * 0.34;
  return `
    M ${p.hipOutX.toFixed(1)},${p.hipOutY.toFixed(1)}
    C ${(p.gluteCrestX + s * (p.isGluteProfile ? 2.4 : 0.8)).toFixed(1)},${(p.gluteCrestY - 6).toFixed(1)}
      ${(p.gluteCrestX + s * (p.isGluteProfile ? 1.8 : 0.5)).toFixed(1)},${(p.gluteCrestY + 12).toFixed(1)}
      ${p.gluteFoldX.toFixed(1)},${p.gluteFoldY.toFixed(1)}
    C ${(p.gluteFoldX + (p.thighOutX - p.gluteFoldX) * 0.45 + s * 1.2).toFixed(1)},${(p.gluteFoldY + (p.thighOutY - p.gluteFoldY) * 0.45).toFixed(1)}
      ${(p.thighOutX + s * (p.midCurveOut * 0.35 + 1.0)).toFixed(1)},${(p.thighOutY - 14).toFixed(1)}
      ${p.thighOutX.toFixed(1)},${p.thighOutY.toFixed(1)}
    C ${thighToKneeCtrlX.toFixed(1)},${(p.thighOutY + (p.kneeOutY - p.thighOutY) * 0.46).toFixed(1)}
      ${(p.kneeOutX + (p.thighOutX - p.kneeOutX) * 0.14).toFixed(1)},${(p.kneeOutY - 22).toFixed(1)}
      ${p.kneeOutX.toFixed(1)},${p.kneeOutY.toFixed(1)}
    C ${(p.kneeOutX + (p.calfOutX - p.kneeOutX) * 0.55).toFixed(1)},${(p.kneeOutY + 22).toFixed(1)}
      ${(p.calfOutX + (p.calfOutX - p.kneeOutX) * 0.22).toFixed(1)},${(p.calfOutY - 16).toFixed(1)}
      ${p.calfOutX.toFixed(1)},${p.calfOutY.toFixed(1)}
    C ${(p.calfOutX + (p.ankleOutX - p.calfOutX) * 0.34).toFixed(1)},${(p.calfOutY + 54).toFixed(1)}
      ${(p.ankleOutX + (p.calfOutX - p.ankleOutX) * 0.2).toFixed(1)},${(p.ankleOutY - 36).toFixed(1)}
      ${p.ankleOutX.toFixed(1)},${p.ankleOutY.toFixed(1)}
    M ${p.ankleInX.toFixed(1)},${extendToFootY.toFixed(1)}
    L ${p.ankleInX.toFixed(1)},${p.ankleInY.toFixed(1)}
    C ${(p.ankleInX + (p.calfInX - p.ankleInX) * 0.2).toFixed(1)},${(p.ankleInY - 36).toFixed(1)}
      ${(p.calfInX + (p.ankleInX - p.calfInX) * 0.36).toFixed(1)},${(p.calfInY + 52).toFixed(1)}
      ${p.calfInX.toFixed(1)},${p.calfInY.toFixed(1)}
    C ${(p.calfInX + (p.calfInX - p.kneeInX) * 0.16).toFixed(1)},${(p.calfInY - 18).toFixed(1)}
      ${(p.kneeInX + (p.calfInX - p.kneeInX) * 0.45).toFixed(1)},${(p.kneeInY + 20).toFixed(1)}
      ${p.kneeInX.toFixed(1)},${p.kneeInY.toFixed(1)}
    C ${(p.kneeInX + (p.thighInX - p.kneeInX) * 0.16).toFixed(1)},${(p.kneeInY - 22).toFixed(1)}
      ${(p.thighInX + (p.kneeInX - p.thighInX) * 0.44).toFixed(1)},${(p.thighInY + (p.kneeInY - p.thighInY) * 0.55).toFixed(1)}
      ${p.thighInX.toFixed(1)},${p.thighInY.toFixed(1)}
    C ${(p.thighInX + (p.hipInX - p.thighInX) * 0.36).toFixed(1)},${(p.thighInY - 30).toFixed(1)}
      ${(p.hipInX + (p.thighInX - p.hipInX) * 0.42).toFixed(1)},${(p.hipInY + 18).toFixed(1)}
      ${p.hipInX.toFixed(1)},${p.hipInY.toFixed(1)}
  `;
}

const LowerBodyLegsInner: React.FC<LowerBodyLegsProps> = ({
  uid,
  isDress,
  clothingStyle,
  bottomStyle,
  footwearStyle,
  pantsColor,
  clothingColor,
  isFeminine,
  bodyBuild,
  skinColor,
  skinLight,
  skinDark,
  skinDeep,
  skinWarm,
  waistHalfW,
  hipHalfW,
  rawHipHalfW,
  waL,
  waR,
  hiL,
  hiR,
  hipY,
  waistY,
  cxWaist,
  cxPelvis,
  waistCenterX,
  hipCenterX,
  legPoseState,
  worldLight,
  lightIntensity,
  bodyShadowIntensity,
  inverseTransformPoint,
  clipAboveDressHem = false,
  leftPocketDepth = 0,
  rightPocketDepth = 0,
  leftPocketWrist,
  rightPocketWrist,
  layer,
}) => {
  const resolvedBottom = resolveBottomStyle(bottomStyle, clothingStyle, isFeminine);
  const resolvedFootwear = resolveFootwearStyle(footwearStyle, clothingStyle, resolvedBottom);

  // Convert grounded world-space floor, ankle, and knee coordinates into torso-local SVG space
  // so breathing/shoulder tilt NEVER lifts or slides the feet off the floor!
  const effectiveFloorY = legPoseState.floorY ?? FLOOR_Y;
  const leftFloorLocal = inverseTransformPoint(legPoseState.leftAnkleX, effectiveFloorY);
  const rightFloorLocal = inverseTransformPoint(legPoseState.rightAnkleX, effectiveFloorY);
  const floorCenterLocal = inverseTransformPoint(150 + legPoseState.pelvisShiftX * 0.35, effectiveFloorY);

  const leftAnkleLocal = inverseTransformPoint(legPoseState.leftAnkleX, legPoseState.leftAnkleY);
  const rightAnkleLocal = inverseTransformPoint(legPoseState.rightAnkleX, legPoseState.rightAnkleY);

  // Blend knees 65% grounded + 35% breathing-linked for smooth organic continuity
  const leftKneeGrounded = inverseTransformPoint(legPoseState.leftKneeX, legPoseState.leftKneeY);
  const rightKneeGrounded = inverseTransformPoint(legPoseState.rightKneeX, legPoseState.rightKneeY);
  const leftKneeLocal = {
    x: leftKneeGrounded.x * 0.72 + legPoseState.leftKneeX * 0.28,
    y: leftKneeGrounded.y * 0.72 + legPoseState.leftKneeY * 0.28,
  };
  const rightKneeLocal = {
    x: rightKneeGrounded.x * 0.72 + legPoseState.rightKneeX * 0.28,
    y: rightKneeGrounded.y * 0.72 + legPoseState.rightKneeY * 0.28,
  };

  // Directional shadow & light parameters derived continuously from the Light Bulb
  const shadowStrength = Math.max(0, Math.min(1, bodyShadowIntensity));
  const lightBoost = Math.max(0.15, Math.min(1.25, lightIntensity));
  const lx = worldLight.x; // -1 (left) to +1 (right)
  const ly = worldLight.y; // -1 (above) to +1 (below)
  // Cast floor shadow stretches OPPOSITE the light bulb horizontally and lengthens slightly with lower light
  const floorShadowOffsetX = -lx * (42 + (1 - Math.max(-0.5, -ly)) * 22);
  const floorShadowSkewX = -lx * 36;
  const floorShadowScaleY = 0.85 + Math.max(0, -ly * -0.22);

  // --- LAYER: FLOOR SHADOW (rendered behind legs/dress/clothing) ---
  if (layer === 'floor-shadow') {
    const contactOpacity = 0.22 + shadowStrength * 0.34;
    const castOpacity = 0.1 + shadowStrength * 0.28 * (0.55 + lightBoost * 0.45);
    const feetMinX = Math.min(leftFloorLocal.x, rightFloorLocal.x);
    const feetMaxX = Math.max(leftFloorLocal.x, rightFloorLocal.x);
    const stanceSpan = Math.max(58, feetMaxX - feetMinX + 46);
    const stanceCenterX = (leftFloorLocal.x + rightFloorLocal.x) * 0.5;
    const castCenterX = stanceCenterX + floorShadowOffsetX * 0.92;
    const floorY = floorCenterLocal.y;

    return (
      <g className="lower-body-floor-shadow">
        <defs>
          <radialGradient id={`${uid}-floorCastGrad`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#000000" stopOpacity={castOpacity * 1.1} />
            <stop offset="60%" stopColor="#020307" stopOpacity={castOpacity * 0.5} />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Directional full-body cast floor shadow stretching away from the Light Bulb */}
        {shadowStrength > 0.04 && (
          <g>
            {/* Main elongated body cast shadow */}
            <ellipse
              cx={castCenterX}
              cy={floorY + 5}
              rx={stanceSpan * 0.84 + Math.abs(floorShadowOffsetX) * 0.72}
              ry={12.5 * floorShadowScaleY}
              fill={`url(#${uid}-floorCastGrad)`}
              transform={`rotate(${(floorShadowSkewX * 0.08).toFixed(2)} ${castCenterX.toFixed(1)} ${(floorY + 5).toFixed(1)})`}
            />
            {/* Secondary directional leg shadow streaks from each foot toward light opposite */}
            <ellipse
              cx={leftFloorLocal.x + floorShadowOffsetX * 0.56}
              cy={leftFloorLocal.y + 3.5}
              rx={22 + Math.abs(floorShadowOffsetX) * 0.45}
              ry={6.5}
              fill={`url(#${uid}-floorCastGrad)`}
              opacity={castOpacity * 0.72}
            />
            <ellipse
              cx={rightFloorLocal.x + floorShadowOffsetX * 0.56}
              cy={rightFloorLocal.y + 3.5}
              rx={22 + Math.abs(floorShadowOffsetX) * 0.45}
              ry={6.5}
              fill={`url(#${uid}-floorCastGrad)`}
              opacity={castOpacity * 0.72}
            />
          </g>
        )}

        {/* Crisp Contact Ambient Occlusion directly under each planted foot sole */}
        <g>
          <ellipse
            cx={leftFloorLocal.x + legPoseState.leftFootTurn * 8}
            cy={leftFloorLocal.y + 1.2}
            rx={21 + Math.abs(legPoseState.leftFootTurn) * 7 - legPoseState.leftHeelLift * 4}
            ry={4.8}
            fill="#060911"
            opacity={contactOpacity}
          />
          <ellipse
            cx={rightFloorLocal.x + legPoseState.rightFootTurn * 8}
            cy={rightFloorLocal.y + 1.2}
            rx={21 + Math.abs(legPoseState.rightFootTurn) * 7 - legPoseState.rightHeelLift * 4}
            ry={4.8}
            fill="#060911"
            opacity={contactOpacity}
          />
        </g>
      </g>
    );
  }

  // --- LAYER: FULL ANATOMICAL LEGS, BOTTOMS & PLANTED FEET ---
  const hipYawClamped = Math.max(-45, Math.min(45, legPoseState.hipYawDeg || 0));
  const hipYawRad = (hipYawClamped * Math.PI) / 180;
  const sinH = Math.sin(hipYawRad); // -0.707 .. +0.707 at ±45°
  const cosH = Math.cos(hipYawRad); // 1.0 .. 0.707 at ±45°
  const turnFrac = Math.min(1, Math.abs(sinH) / 0.7071); // 0 at 0°, 1 at ±45°

  // Zero horizontal drift at waistband (waist stays locked to TorsoClothing waL..waR); gentle shift only in hip/legs
  const pelvisShift = legPoseState.pelvisShiftX;
  const effWaistCenter = waistCenterX ?? cxWaist;
  const effHipCenter = (hipCenterX ?? cxPelvis) + pelvisShift * 0.22;
  const pelvisFrontX = cxPelvis + pelvisShift * 0.22; // 3D front surface centerline (fly/pocket/hem wave)
  const waistFrontX = cxWaist;                        // 3D front waistband centerline (buckle)

  const rawHipHalf = rawHipHalfW ?? hipHalfW;
  const hipHalf = hipHalfW;
  const effWaL = waL ?? (effWaistCenter - waistHalfW);
  const effWaR = waR ?? (effWaistCenter + waistHalfW);
  const effHiL = (hiL ?? (effHipCenter - hipHalf)) + pelvisShift * 0.22;
  const effHiR = (hiR ?? (effHipCenter + hipHalf)) + pelvisShift * 0.22;
  const pelvisCrotchY = hipY + 34;

  // Subtle realistic perspective scale (keeps left & right thighs balanced & equal-looking instead of one huge, one tiny!)
  const depthScaleL = 1 + sinH * 0.032;
  const depthScaleR = 1 - sinH * 0.032;
  const farLiftL = Math.max(0, -sinH) * 4.5;
  const farLiftR = Math.max(0, sinH) * 4.5;

  // Cylindrical thigh widths derived from un-shrunk rawHipHalf so BOTH thighs stay equal & proportional
  const baseThighHalfW = Math.max(22, rawHipHalf * (isFeminine ? 0.455 : 0.46) + (bodyBuild - 1) * 8);
  const thighHalfWL = baseThighHalfW * depthScaleL;
  const thighHalfWR = baseThighHalfW * depthScaleR;
  const kneeHalfWL = thighHalfWL * (isFeminine ? 0.64 : 0.68);
  const kneeHalfWR = thighHalfWR * (isFeminine ? 0.64 : 0.68);
  const calfHalfWL = thighHalfWL * (isFeminine ? 0.69 : 0.72);
  const calfHalfWR = thighHalfWR * (isFeminine ? 0.69 : 0.72);
  const ankleHalfWL = thighHalfWL * (isFeminine ? 0.41 : 0.44);
  const ankleHalfWR = thighHalfWR * (isFeminine ? 0.41 : 0.44);

  const isTightBottom =
    isDress || resolvedBottom === 'legging' || resolvedBottom === 'sport-shorts';
  const bottomEase = isDress ? 0 : isTightBottom ? 1.6 : 3.2;

  // Balanced 3D leg sockets & centered inner-thigh split so neither thigh ever looks bloated or pinched when turning!
  const socketSpread = rawHipHalf * (0.45 * (0.50 + 0.50 * cosH));
  const leftHipCenter = effHipCenter - socketSpread;
  const rightHipCenter = effHipCenter + socketSpread;
  const legCrotchX = effHipCenter + sinH * 4.2;

  // Prominent rounded glute profile on trailing/posterior side; sleek balanced contour on anterior/leading side
  const leftIsGlute = sinH > 0;
  const rightIsGlute = sinH < 0;
  const gluteProminence = turnFrac * (isFeminine ? 17.5 : 8.5);
  const leftMidCurveOut = (isFeminine ? 2.0 : 0.9) + turnFrac * (isFeminine ? 3.2 : 1.8);
  const rightMidCurveOut = (isFeminine ? 2.0 : 0.9) + turnFrac * (isFeminine ? 3.2 : 1.8);

  const leftLeg = buildLegGeometry(
    'left',
    leftHipCenter,
    hipY - 6 + legPoseState.leftHipOffsetY * 0.35,
    effHiL - bottomEase,
    legCrotchX,
    pelvisCrotchY,
    { x: leftKneeLocal.x, y: leftKneeLocal.y - farLiftL * 0.45 },
    { x: leftAnkleLocal.x, y: leftAnkleLocal.y - farLiftL },
    leftFloorLocal.y - farLiftL,
    thighHalfWL,
    kneeHalfWL,
    calfHalfWL,
    ankleHalfWL,
    isFeminine,
    isTightBottom,
    legPoseState.leftKneeBend,
    leftIsGlute,
    leftIsGlute ? gluteProminence : 0,
    leftMidCurveOut
  );

  const rightLeg = buildLegGeometry(
    'right',
    rightHipCenter,
    hipY - 6 + legPoseState.rightHipOffsetY * 0.35,
    effHiR + bottomEase,
    legCrotchX,
    pelvisCrotchY,
    { x: rightKneeLocal.x, y: rightKneeLocal.y - farLiftR * 0.45 },
    { x: rightAnkleLocal.x, y: rightAnkleLocal.y - farLiftR },
    rightFloorLocal.y - farLiftR,
    thighHalfWR,
    kneeHalfWR,
    calfHalfWR,
    ankleHalfWR,
    isFeminine,
    isTightBottom,
    legPoseState.rightKneeBend,
    rightIsGlute,
    rightIsGlute ? gluteProminence : 0,
    rightMidCurveOut
  );

  // Resolve bottom fabric color palette
  const defaultBottomHex =
    resolvedBottom === 'legging'
      ? '#1D2430'
      : resolvedBottom === 'sport-shorts'
      ? '#1E293B'
      : resolvedBottom === 'tailored'
      ? '#262E3D'
      : '#2A3F5F';

  const baseBottomColor = pantsColor || defaultBottomHex;
  const bottomLight = adjustColor(baseBottomColor, 26 + Math.round(lightBoost * 10));
  const bottomDark = adjustColor(baseBottomColor, -28 - Math.round(shadowStrength * 14));
  const bottomDeep = adjustColor(baseBottomColor, -48 - Math.round(shadowStrength * 12));
  const sportAccentStripe =
    clothingStyle === 'sport-top' ||
    clothingStyle === 'sport-tee' ||
    clothingStyle === 'track-jacket'
      ? mixHex(clothingColor, '#FFFFFF', 0.32)
      : mixHex(baseBottomColor, '#E2E8F0', 0.48);

  // Directional shading gradient coordinates reacting smoothly to Light Bulb X/Y
  const gradX1 = `${Math.round(50 + lx * 48)}%`;
  const gradX2 = `${Math.round(50 - lx * 48)}%`;
  const gradY1 = `${Math.round(18 + ly * 18)}%`;
  const gradY2 = `${Math.round(82 - ly * 18)}%`;

  // World-space bounding coordinates for userSpaceOnUse bottom gradients so pelvis + legs fuse with ZERO tonal seam!
  const bMinX = Math.min(leftLeg.hipOutX, leftLeg.gluteCrestX, leftLeg.ankleOutX) - 8;
  const bMaxX = Math.max(rightLeg.hipOutX, rightLeg.gluteCrestX, rightLeg.ankleOutX) + 8;
  const bSpanX = Math.max(80, bMaxX - bMinX);
  const bGradX1 = (bMinX + bSpanX * (0.5 + lx * 0.48)).toFixed(1);
  const bGradX2 = (bMinX + bSpanX * (0.5 - lx * 0.48)).toFixed(1);

  // Pelvis / waistband top evaluated at exact flared torso width at bandTopY (eliminates waistband pinch & skin gaps!)
  const isHighWaisted =
    resolvedBottom === 'legging' ||
    resolvedBottom === 'sport-shorts' ||
    clothingStyle === 'sport-top';
  const bandTopY = isHighWaisted ? waistY + 2 : waistY + 11;
  const bandPad = isHighWaisted ? 2.2 : 3.2;
  const hipSpanY = Math.max(1, hipY - waistY);
  const evalEdgeAtY = (yPos: number, side: 'left' | 'right', pad: number) => {
    const t = Math.max(0, Math.min(1, (yPos - waistY) / hipSpanY));
    const curveT = Math.pow(t, 0.78);
    return side === 'left'
      ? effWaL + (leftLeg.hipOutX - effWaL) * curveT - pad
      : effWaR + (rightLeg.hipOutX - effWaR) * curveT + pad;
  };
  const bandLeftX = evalEdgeAtY(bandTopY, 'left', bandPad);
  const bandRightX = evalEdgeAtY(bandTopY, 'right', bandPad);
  const bandBotY = bandTopY + 21;
  const bandBotLeftX = evalEdgeAtY(bandBotY, 'left', bandPad * 0.65);
  const bandBotRightX = evalEdgeAtY(bandBotY, 'right', bandPad * 0.65);

  // Smooth pocket hand-volume presence (0 when hands out of pockets, 1 when resting in pockets)
  const rawPktL = Math.max(0, Math.min(1, leftPocketDepth));
  const rawPktR = Math.max(0, Math.min(1, rightPocketDepth));
  const pktVisL = rawPktL * rawPktL * (3 - 2 * rawPktL);
  const pktVisR = rawPktR * rawPktR * (3 - 2 * rawPktR);
  const maleBulgeMult = isFeminine ? 1.0 : 1.24;
  const pocketSideBowL = pktVisL * (isTightBottom ? 3.8 : 5.4) * maleBulgeMult;
  const pocketSideBowR = pktVisR * (isTightBottom ? 3.8 : 5.4) * maleBulgeMult;

  // Prominent rounded glute curve bow on the trailing side matching TorsoClothing seamlessly (+ subtle pocket volume expansion)
  const pelvisBowL = (leftIsGlute ? turnFrac * (isFeminine ? 9.5 : 4.2) : turnFrac * (isFeminine ? 1.8 : 0.9)) + pocketSideBowL;
  const pelvisBowR = (rightIsGlute ? turnFrac * (isFeminine ? 9.5 : 4.2) : turnFrac * (isFeminine ? 1.8 : 0.9)) + pocketSideBowR;

  const rPelvisEndY = rightLeg.hipOutY + 2;
  const lPelvisEndY = leftLeg.hipOutY + 2;
  const pelvisBlockPath = `
    M ${bandLeftX.toFixed(1)},${bandTopY.toFixed(1)}
    Q ${waistFrontX.toFixed(1)},${(bandTopY + (isHighWaisted ? 4.5 : 7)).toFixed(1)}
      ${bandRightX.toFixed(1)},${bandTopY.toFixed(1)}
    C ${(bandRightX + (rightLeg.hipOutX - bandRightX) * 0.48).toFixed(1)},${(bandTopY + (rPelvisEndY - bandTopY) * 0.36).toFixed(1)}
      ${(rightLeg.hipOutX + pelvisBowR).toFixed(1)},${(rPelvisEndY - 12).toFixed(1)}
      ${rightLeg.hipOutX.toFixed(1)},${rPelvisEndY.toFixed(1)}
    L ${rightLeg.hipInX.toFixed(1)},${(pelvisCrotchY + 4).toFixed(1)}
    L ${leftLeg.hipInX.toFixed(1)},${(pelvisCrotchY + 4).toFixed(1)}
    L ${leftLeg.hipOutX.toFixed(1)},${lPelvisEndY.toFixed(1)}
    C ${(leftLeg.hipOutX - pelvisBowL).toFixed(1)},${(lPelvisEndY - 12).toFixed(1)}
      ${(bandLeftX - (bandLeftX - leftLeg.hipOutX) * 0.48).toFixed(1)},${(bandTopY + (lPelvisEndY - bandTopY) * 0.36).toFixed(1)}
      ${bandLeftX.toFixed(1)},${bandTopY.toFixed(1)}
    Z
  `;
  const pelvisSideOutlineR = `M ${bandRightX.toFixed(1)},${bandTopY.toFixed(1)} C ${(bandRightX + (rightLeg.hipOutX - bandRightX) * 0.48).toFixed(1)},${(bandTopY + (rPelvisEndY - bandTopY) * 0.36).toFixed(1)} ${(rightLeg.hipOutX + pelvisBowR).toFixed(1)},${(rPelvisEndY - 12).toFixed(1)} ${rightLeg.hipOutX.toFixed(1)},${rPelvisEndY.toFixed(1)}`;
  const pelvisSideOutlineL = `M ${bandLeftX.toFixed(1)},${bandTopY.toFixed(1)} C ${(bandLeftX - (bandLeftX - leftLeg.hipOutX) * 0.48).toFixed(1)},${(bandTopY + (lPelvisEndY - bandTopY) * 0.36).toFixed(1)} ${(leftLeg.hipOutX - pelvisBowL).toFixed(1)},${(lPelvisEndY - 12).toFixed(1)} ${leftLeg.hipOutX.toFixed(1)},${lPelvisEndY.toFixed(1)}`;

  // Unified ONE-PIECE athletic shorts path (pelvis + prominent glute profile + both thigh hems — ZERO seams, ZERO skin gaps!)
  const shortsCutT = 0.48;
  const lShortHemY = leftLeg.hipOutY + (leftLeg.kneeOutY - leftLeg.hipOutY) * shortsCutT;
  const rShortHemY = rightLeg.hipOutY + (rightLeg.kneeOutY - rightLeg.hipOutY) * shortsCutT;
  const shortsBareClipY = Math.min(lShortHemY, rShortHemY) - 10;
  const lShortOutX = leftLeg.thighOutX - 2.2;
  const rShortOutX = rightLeg.thighOutX + 2.2;
  const lShortInX = leftLeg.thighInX + 1.8;
  const rShortInX = rightLeg.thighInX - 1.8;
  const unifiedShortsPath = `
    M ${bandLeftX.toFixed(1)},${bandTopY.toFixed(1)}
    Q ${waistFrontX.toFixed(1)},${(bandTopY + 4.5).toFixed(1)}
      ${bandRightX.toFixed(1)},${bandTopY.toFixed(1)}
    C ${(bandRightX + (rightLeg.hipOutX - bandRightX) * 0.48).toFixed(1)},${(bandTopY + (rPelvisEndY - bandTopY) * 0.36).toFixed(1)}
      ${(rightLeg.hipOutX + pelvisBowR).toFixed(1)},${(rPelvisEndY - 12).toFixed(1)}
      ${rightLeg.hipOutX.toFixed(1)},${rPelvisEndY.toFixed(1)}
    C ${(rightLeg.gluteCrestX + (rightLeg.isGluteProfile ? 3.8 : 1.8)).toFixed(1)},${(rightLeg.gluteCrestY - 5).toFixed(1)}
      ${(rightLeg.gluteCrestX + (rightLeg.isGluteProfile ? 3.2 : 1.4)).toFixed(1)},${(rightLeg.gluteCrestY + 12).toFixed(1)}
      ${(rightLeg.gluteFoldX + 2.2).toFixed(1)},${rightLeg.gluteFoldY.toFixed(1)}
    C ${(rightLeg.gluteFoldX + (rShortOutX - rightLeg.gluteFoldX) * 0.5 + 1.4).toFixed(1)},${((rightLeg.gluteFoldY + rShortHemY) * 0.5).toFixed(1)}
      ${(rShortOutX + 1.2).toFixed(1)},${(rShortHemY - 10).toFixed(1)}
      ${rShortOutX.toFixed(1)},${rShortHemY.toFixed(1)}
    Q ${((rShortOutX + rShortInX) * 0.5).toFixed(1)},${(rShortHemY + 6).toFixed(1)}
      ${rShortInX.toFixed(1)},${(rShortHemY + 2).toFixed(1)}
    Q ${((rShortInX + rightLeg.hipInX) * 0.5).toFixed(1)},${((rShortHemY + pelvisCrotchY) * 0.5).toFixed(1)}
      ${legCrotchX.toFixed(1)},${(pelvisCrotchY + 5).toFixed(1)}
    Q ${((lShortInX + leftLeg.hipInX) * 0.5).toFixed(1)},${((lShortHemY + pelvisCrotchY) * 0.5).toFixed(1)}
      ${lShortInX.toFixed(1)},${(lShortHemY + 2).toFixed(1)}
    Q ${((lShortOutX + lShortInX) * 0.5).toFixed(1)},${(lShortHemY + 6).toFixed(1)}
      ${lShortOutX.toFixed(1)},${lShortHemY.toFixed(1)}
    C ${(lShortOutX - 1.2).toFixed(1)},${(lShortHemY - 10).toFixed(1)}
      ${(leftLeg.gluteFoldX + (lShortOutX - leftLeg.gluteFoldX) * 0.5 - 1.4).toFixed(1)},${((leftLeg.gluteFoldY + lShortHemY) * 0.5).toFixed(1)}
      ${(leftLeg.gluteFoldX - 2.2).toFixed(1)},${leftLeg.gluteFoldY.toFixed(1)}
    C ${(leftLeg.gluteCrestX - (leftLeg.isGluteProfile ? 3.2 : 1.4)).toFixed(1)},${(leftLeg.gluteCrestY + 12).toFixed(1)}
      ${(leftLeg.gluteCrestX - (leftLeg.isGluteProfile ? 3.8 : 1.8)).toFixed(1)},${(leftLeg.gluteCrestY - 5).toFixed(1)}
      ${leftLeg.hipOutX.toFixed(1)},${lPelvisEndY.toFixed(1)}
    C ${(leftLeg.hipOutX - pelvisBowL).toFixed(1)},${(lPelvisEndY - 12).toFixed(1)}
      ${(bandLeftX - (bandLeftX - leftLeg.hipOutX) * 0.48).toFixed(1)},${(bandTopY + (lPelvisEndY - bandTopY) * 0.36).toFixed(1)}
      ${bandLeftX.toFixed(1)},${bandTopY.toFixed(1)}
    Z
  `;

  // Render a grounded foot / shoe locked flush to soleY (= FLOOR_Y in world space) with articulated toe-lift & heel-lift pivots
  const renderFootwear = (
    side: 'left' | 'right',
    leg: LegPoints,
    turn: number,
    heelLift: number,
    toeLift: number,
    scaleY: number,
    sideAnkleHalfW: number
  ) => {
    const s = side === 'left' ? -1 : 1;
    const ax = leg.ankleCenterX;
    const ay = leg.ankleCenterY;
    const sy = leg.soleY;
    const footH = Math.max(30, sy - ay);
    const toeShiftX = turn * 17 + s * 6;
    const heelShiftX = -turn * 6 - s * 4;
    const heelY = sy - heelLift * 14;
    const ballY = sy;
    const halfAnk = sideAnkleHalfW * 1.05;

    // Physically anchored foot pitch rotation:
    // - toeLift lifts the forefoot/toes smoothly while keeping the HEEL planted on FLOOR_Y
    // - heelLift lifts the heel smoothly while keeping the BALL/TOES planted on FLOOR_Y
    const toeAngleDeg = toeLift > 0.005 ? (side === 'left' ? toeLift * 14.5 : -toeLift * 14.5) : 0;
    const heelAngleDeg = heelLift > 0.005 ? (side === 'left' ? -heelLift * 9.5 : heelLift * 9.5) : 0;
    const heelPivotX = ax - s * 7.5;
    const ballPivotX = ax + toeShiftX * 0.78 + s * 9.5;
    const footPivotTransform =
      Math.abs(toeAngleDeg) >= Math.abs(heelAngleDeg) && Math.abs(toeAngleDeg) > 0.08
        ? `rotate(${toeAngleDeg.toFixed(2)} ${heelPivotX.toFixed(1)} ${sy.toFixed(1)})`
        : Math.abs(heelAngleDeg) > 0.08
          ? `rotate(${heelAngleDeg.toFixed(2)} ${ballPivotX.toFixed(1)} ${sy.toFixed(1)})`
          : undefined;

    // Shoe colors matched to wardrobe
    const isDarkGoth = clothingStyle === 'dark-goth-dress';
    const isPunk = clothingStyle === 'punk-newwave-dress';
    const sneakerPrimary =
      clothingStyle === 'sport-top' ||
      clothingStyle === 'sport-tee' ||
      clothingStyle === 'track-jacket'
        ? mixHex(clothingColor, '#F8FAFC', 0.72)
        : '#F1F5F9';
    const sneakerAccent =
      clothingStyle === 'sport-top' ||
      clothingStyle === 'sport-tee' ||
      clothingStyle === 'track-jacket'
        ? clothingColor
        : mixHex(baseBottomColor, '#38BDF8', 0.4);
    const sneakerSole = '#FFFFFF';
    const sneakerOutsole = '#1E293B';

    const bootMain = isPunk ? '#18141C' : '#161418';
    const bootHighlight = '#36323E';
    const classicMain = isFeminine
      ? mixHex(clothingColor, '#1C1917', 0.65)
      : '#1E1B18';

    // Heel-lifted shadow under arch
    const archGap = heelLift * 9;

    if (resolvedFootwear === 'barefoot') {
      const toeBaseY = ballY - 2;
      const toeDir = s; // big toe on the inner side (-s), pinky on outer (+s)
      const innerX = ax - toeDir * (halfAnk * 0.78) + toeShiftX * 0.72;
      const outerX = ax + toeDir * (halfAnk * 1.25) + toeShiftX * 1.08;
      const heelCenterX = ax + heelShiftX;
      return (
        <g key={`foot-${side}`} transform={footPivotTransform}>
          {/* Barefoot silhouette planted flat on floor */}
          <path
            d={`
              M ${(ax - halfAnk * 0.88).toFixed(1)},${(ay - 3).toFixed(1)}
              C ${(ax - halfAnk * 0.95 + heelShiftX * 0.5).toFixed(1)},${(ay + footH * 0.42).toFixed(1)}
                ${(Math.min(innerX, outerX) - 2).toFixed(1)},${(ballY - 12).toFixed(1)}
                ${Math.min(innerX, outerX).toFixed(1)},${(ballY - 3).toFixed(1)}
              Q ${((innerX + outerX) * 0.5).toFixed(1)},${(ballY + 2.5 * scaleY).toFixed(1)}
                ${Math.max(innerX, outerX).toFixed(1)},${(ballY - 3).toFixed(1)}
              C ${(Math.max(innerX, outerX) + 2).toFixed(1)},${(ballY - 12).toFixed(1)}
                ${(ax + halfAnk * 0.95 + heelShiftX * 0.4).toFixed(1)},${(ay + footH * 0.4).toFixed(1)}
                ${(ax + halfAnk * 0.88).toFixed(1)},${(ay - 3).toFixed(1)}
              Z
            `}
            fill={`url(#${uid}-legSkinGrad)`}
            stroke={skinDeep}
            strokeWidth="0.65"
            strokeOpacity="0.45"
          />
          {/* Heel pad / arch shading when heel-popping */}
          {heelLift > 0.1 && (
            <ellipse
              cx={heelCenterX}
              cy={heelY - 4}
              rx={halfAnk * 0.72}
              ry={5.5}
              fill={skinDark}
              opacity={0.38}
            />
          )}
          {/* Ankle malleolus bone highlights */}
          <ellipse
            cx={ax + s * halfAnk * 0.78}
            cy={ay + 5}
            rx={2.6}
            ry={3.8}
            fill={skinLight}
            opacity={0.42 * lightBoost}
          />
          <ellipse
            cx={ax - s * halfAnk * 0.72}
            cy={ay + 3}
            rx={2.2}
            ry={3.2}
            fill={skinLight}
            opacity={0.34 * lightBoost}
          />
          {/* Five delicately sculpted toes resting along floor line */}
          {[0, 1, 2, 3, 4].map((tIdx) => {
            const frac = tIdx / 4;
            // Big toe is innerX, pinky is outerX
            const tx = innerX + (outerX - innerX) * frac;
            const toeR = tIdx === 0 ? 4.3 : 3.2 - tIdx * 0.35;
            const ty = toeBaseY - (tIdx === 0 ? 0.5 : tIdx * 0.7);
            return (
              <g key={tIdx}>
                <ellipse
                  cx={tx}
                  cy={ty}
                  rx={toeR * 0.92}
                  ry={toeR * 0.72 * scaleY}
                  fill={`url(#${uid}-legSkinGrad)`}
                  stroke={skinDeep}
                  strokeWidth="0.55"
                  strokeOpacity="0.5"
                />
                <ellipse
                  cx={tx}
                  cy={ty - toeR * 0.2}
                  rx={toeR * 0.45}
                  ry={toeR * 0.25}
                  fill={mixHex(skinLight, '#FFF5F5', 0.45)}
                  opacity="0.55"
                />
              </g>
            );
          })}
          {/* Instep tendon light */}
          <path
            d={`M ${(ax + toeShiftX * 0.15).toFixed(1)},${(ay + 12).toFixed(1)} Q ${(ax + toeShiftX * 0.45).toFixed(1)},${(ay + footH * 0.55).toFixed(1)} ${(innerX + (outerX - innerX) * 0.28).toFixed(1)},${(toeBaseY - 7).toFixed(1)}`}
            fill="none"
            stroke={skinLight}
            strokeWidth="2.1"
            strokeLinecap="round"
            opacity={0.28 * lightBoost}
          />
        </g>
      );
    }

    if (resolvedFootwear === 'sneakers') {
      const leftEdge = ax - halfAnk * 1.15 + Math.min(0, toeShiftX) - (s === -1 ? 8 : 2);
      const rightEdge = ax + halfAnk * 1.15 + Math.max(0, toeShiftX) + (s === 1 ? 8 : 2);
      const midX = (leftEdge + rightEdge) * 0.5;
      const shoeW = rightEdge - leftEdge;
      const soleTopY = ballY - 8.5;

      return (
        <g key={`sneaker-${side}`} transform={footPivotTransform}>
          {/* Athletic ankle sock peeking cleanly above sneaker collar */}
          <path
            d={`
              M ${(ax - halfAnk * 0.96).toFixed(1)},${(ay - 7).toFixed(1)}
              L ${(ax + halfAnk * 0.96).toFixed(1)},${(ay - 7).toFixed(1)}
              L ${(ax + halfAnk * 1.04).toFixed(1)},${(ay + 9).toFixed(1)}
              L ${(ax - halfAnk * 1.04).toFixed(1)},${(ay + 9).toFixed(1)}
              Z
            `}
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth="0.6"
          />
          <line
            x1={ax - halfAnk * 0.96}
            y1={ay - 2}
            x2={ax + halfAnk * 0.96}
            y2={ay - 2}
            stroke={sneakerAccent}
            strokeWidth="1.6"
            opacity="0.72"
          />

          {/* Sneaker main upper body */}
          <path
            d={`
              M ${(ax - halfAnk * 1.08).toFixed(1)},${(ay + 5).toFixed(1)}
              C ${(ax - halfAnk * 1.18).toFixed(1)},${(ay + footH * 0.35).toFixed(1)}
                ${(leftEdge - 1).toFixed(1)},${(soleTopY - 6).toFixed(1)}
                ${leftEdge.toFixed(1)},${(soleTopY + 1).toFixed(1)}
              L ${rightEdge.toFixed(1)},${(soleTopY + 1).toFixed(1)}
              C ${(rightEdge + 1).toFixed(1)},${(soleTopY - 6).toFixed(1)}
                ${(ax + halfAnk * 1.18).toFixed(1)},${(ay + footH * 0.35).toFixed(1)}
                ${(ax + halfAnk * 1.08).toFixed(1)},${(ay + 5).toFixed(1)}
              Q ${ax.toFixed(1)},${(ay + 12).toFixed(1)}
                ${(ax - halfAnk * 1.08).toFixed(1)},${(ay + 5).toFixed(1)}
              Z
            `}
            fill={sneakerPrimary}
            stroke={adjustColor(sneakerPrimary, -42)}
            strokeWidth="0.8"
          />

          {/* Dynamic sport accent side overlay */}
          <path
            d={`
              M ${(ax + s * halfAnk * 0.55).toFixed(1)},${(ay + 13).toFixed(1)}
              Q ${(midX + s * shoeW * 0.25).toFixed(1)},${(soleTopY - 9).toFixed(1)}
                ${(s === 1 ? rightEdge - 4 : leftEdge + 4).toFixed(1)},${(soleTopY - 1).toFixed(1)}
              L ${(s === 1 ? rightEdge - 12 : leftEdge + 12).toFixed(1)},${(soleTopY - 1).toFixed(1)}
              Q ${(midX + s * shoeW * 0.08).toFixed(1)},${(soleTopY - 6).toFixed(1)}
                ${(ax + s * halfAnk * 0.2).toFixed(1)},${(ay + 17).toFixed(1)}
              Z
            `}
            fill={sneakerAccent}
            opacity="0.9"
          />

          {/* Sculpted cushioned foam midsole + dark rubber outsole flush with FLOOR_Y */}
          <path
            d={`
              M ${(leftEdge - 1.5).toFixed(1)},${(soleTopY + 0.5).toFixed(1)}
              Q ${midX.toFixed(1)},${(soleTopY + 2.5 - archGap * 0.25).toFixed(1)}
                ${(rightEdge + 1.5).toFixed(1)},${(soleTopY + 0.5).toFixed(1)}
              L ${(rightEdge + 1.8).toFixed(1)},${(ballY - 2.2 - (s === -1 ? archGap * 0.5 : 0)).toFixed(1)}
              Q ${midX.toFixed(1)},${(ballY + 1.4).toFixed(1)}
                ${(leftEdge - 1.8).toFixed(1)},${(ballY - 2.2 - (s === 1 ? archGap * 0.5 : 0)).toFixed(1)}
              Z
            `}
            fill={sneakerSole}
            stroke="#CBD5E1"
            strokeWidth="0.65"
          />
          {/* Grounded rubber tread outsole */}
          <path
            d={`
              M ${(leftEdge - 1.5).toFixed(1)},${(ballY - 2.4).toFixed(1)}
              Q ${midX.toFixed(1)},${(ballY + 1.6).toFixed(1)}
                ${(rightEdge + 1.5).toFixed(1)},${(ballY - 2.4).toFixed(1)}
              L ${(rightEdge + 1.2).toFixed(1)},${(ballY + 0.4).toFixed(1)}
              Q ${midX.toFixed(1)},${(ballY + 3.4).toFixed(1)}
                ${(leftEdge - 1.2).toFixed(1)},${(ballY + 0.4).toFixed(1)}
              Z
            `}
            fill={sneakerOutsole}
          />

          {/* Tongue & criss-cross athletic laces */}
          <ellipse
            cx={ax + toeShiftX * 0.25}
            cy={ay + 14}
            rx={halfAnk * 0.58}
            ry={6.5}
            fill={adjustColor(sneakerPrimary, -12)}
          />
          {[0, 1, 2].map((lIdx) => {
            const lyPos = ay + 13 + lIdx * 4.6;
            const lxMid = ax + toeShiftX * (0.28 + lIdx * 0.14);
            return (
              <line
                key={lIdx}
                x1={lxMid - 5.2}
                y1={lyPos}
                x2={lxMid + 5.2}
                y2={lyPos + 0.6}
                stroke="#FFFFFF"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            );
          })}

          {/* Directional shadow over sneaker side opposite Light Bulb */}
          <path
            d={`
              M ${(leftEdge - 1).toFixed(1)},${(soleTopY + 1).toFixed(1)}
              L ${(rightEdge + 1).toFixed(1)},${(soleTopY + 1).toFixed(1)}
              L ${(ax + halfAnk * 1.08).toFixed(1)},${(ay + 5).toFixed(1)}
              L ${(ax - halfAnk * 1.08).toFixed(1)},${(ay + 5).toFixed(1)}
              Z
            `}
            fill={`url(#${uid}-legShadowOverlay)`}
            opacity={0.48 * shadowStrength}
          />
        </g>
      );
    }

    if (resolvedFootwear === 'boots') {
      const bootTopY = ay - 46; // Mid-shin combat boot shaft
      const leftEdge = ax - halfAnk * 1.22 + Math.min(0, toeShiftX) - (s === -1 ? 7 : 2);
      const rightEdge = ax + halfAnk * 1.22 + Math.max(0, toeShiftX) + (s === 1 ? 7 : 2);
      const midX = (leftEdge + rightEdge) * 0.5;
      const soleTopY = ballY - 10;

      return (
        <g key={`boot-${side}`} transform={footPivotTransform}>
          {/* Boot shaft & vamp */}
          <path
            d={`
              M ${(ax - halfAnk * 1.22).toFixed(1)},${bootTopY.toFixed(1)}
              Q ${ax.toFixed(1)},${(bootTopY + 3.5).toFixed(1)}
                ${(ax + halfAnk * 1.22).toFixed(1)},${bootTopY.toFixed(1)}
              L ${(ax + halfAnk * 1.15).toFixed(1)},${(ay + 4).toFixed(1)}
              C ${(rightEdge + 1).toFixed(1)},${(soleTopY - 8).toFixed(1)}
                ${(rightEdge + 1).toFixed(1)},${soleTopY.toFixed(1)}
                ${rightEdge.toFixed(1)},${soleTopY.toFixed(1)}
              L ${leftEdge.toFixed(1)},${soleTopY.toFixed(1)}
              C ${(leftEdge - 1).toFixed(1)},${soleTopY.toFixed(1)}
                ${(leftEdge - 1).toFixed(1)},${(soleTopY - 8).toFixed(1)}
                ${(ax - halfAnk * 1.15).toFixed(1)},${(ay + 4).toFixed(1)}
              Z
            `}
            fill={bootMain}
            stroke="#09090B"
            strokeWidth="0.9"
          />
          {/* Leather sheen along lit side */}
          <path
            d={`M ${(ax + lx * 4).toFixed(1)},${(bootTopY + 6).toFixed(1)} L ${(midX + lx * 5).toFixed(1)},${(soleTopY - 4).toFixed(1)}`}
            stroke={bootHighlight}
            strokeWidth="4.2"
            strokeLinecap="round"
            opacity={0.42 * lightBoost}
          />
          {/* Chunky lugged platform sole flush with FLOOR_Y */}
          <path
            d={`
              M ${(leftEdge - 2).toFixed(1)},${soleTopY.toFixed(1)}
              L ${(rightEdge + 2).toFixed(1)},${soleTopY.toFixed(1)}
              L ${(rightEdge + 2.2).toFixed(1)},${(ballY + 1).toFixed(1)}
              Q ${midX.toFixed(1)},${(ballY + 3.5).toFixed(1)}
                ${(leftEdge - 2.2).toFixed(1)},${(ballY + 1).toFixed(1)}
              Z
            `}
            fill="#0D0D10"
            stroke="#27272A"
            strokeWidth="0.7"
          />
          {/* Subtle welt stitch line */}
          <line
            x1={leftEdge - 1}
            y1={soleTopY + 2}
            x2={rightEdge + 1}
            y2={soleTopY + 2}
            stroke={isPunk ? '#DC2626' : isDarkGoth ? '#94A3B8' : '#71717A'}
            strokeWidth="1"
            strokeDasharray="2.5 2"
            opacity="0.7"
          />
          {/* Combat boot eyelets & laces */}
          {[0, 1, 2, 3, 4].map((idx) => {
            const lyPos = bootTopY + 10 + idx * 9.5;
            return (
              <g key={idx}>
                <circle cx={ax - 4.5} cy={lyPos} r="1.2" fill="#94A3B8" opacity="0.7" />
                <circle cx={ax + 4.5} cy={lyPos} r="1.2" fill="#94A3B8" opacity="0.7" />
                <line
                  x1={ax - 4.2}
                  y1={lyPos}
                  x2={ax + 4.2}
                  y2={lyPos + 2.4}
                  stroke="#3F3F46"
                  strokeWidth="1.2"
                />
              </g>
            );
          })}
          {/* Directional shadow over boot opposite Light Bulb */}
          <path
            d={`
              M ${(ax - halfAnk * 1.22).toFixed(1)},${bootTopY.toFixed(1)}
              L ${(ax + halfAnk * 1.22).toFixed(1)},${bootTopY.toFixed(1)}
              L ${rightEdge.toFixed(1)},${soleTopY.toFixed(1)}
              L ${leftEdge.toFixed(1)},${soleTopY.toFixed(1)}
              Z
            `}
            fill={`url(#${uid}-legShadowOverlay)`}
            opacity={0.45 * shadowStrength}
          />
        </g>
      );
    }

    // 'classic' — sleek tailored loafer / dress shoe / ballet flat
    const leftEdge = ax - halfAnk * 1.05 + Math.min(0, toeShiftX) - (s === -1 ? 6 : 1);
    const rightEdge = ax + halfAnk * 1.05 + Math.max(0, toeShiftX) + (s === 1 ? 6 : 1);
    const midX = (leftEdge + rightEdge) * 0.5;
    const soleTopY = ballY - 5.5;

    return (
      <g key={`classic-${side}`} transform={footPivotTransform}>
        {/* Skin instep visible for feminine classic flats/pumps */}
        {isFeminine && (
          <path
            d={`
              M ${(ax - halfAnk * 0.88).toFixed(1)},${(ay - 2).toFixed(1)}
              L ${(ax + halfAnk * 0.88).toFixed(1)},${(ay - 2).toFixed(1)}
              L ${(midX + halfAnk * 0.85).toFixed(1)},${(soleTopY - 4).toFixed(1)}
              L ${(midX - halfAnk * 0.85).toFixed(1)},${(soleTopY - 4).toFixed(1)}
              Z
            `}
            fill={`url(#${uid}-legSkinGrad)`}
          />
        )}
        {/* Shoe upper */}
        <path
          d={`
            M ${(ax - halfAnk * 1.02).toFixed(1)},${(ay + (isFeminine ? 13 : 5)).toFixed(1)}
            Q ${ax.toFixed(1)},${(ay + (isFeminine ? 24 : 11)).toFixed(1)}
              ${(ax + halfAnk * 1.02).toFixed(1)},${(ay + (isFeminine ? 13 : 5)).toFixed(1)}
            C ${(rightEdge + 1).toFixed(1)},${(soleTopY - 5).toFixed(1)}
              ${(rightEdge + 0.5).toFixed(1)},${soleTopY.toFixed(1)}
              ${rightEdge.toFixed(1)},${soleTopY.toFixed(1)}
            L ${leftEdge.toFixed(1)},${soleTopY.toFixed(1)}
            C ${(leftEdge - 0.5).toFixed(1)},${soleTopY.toFixed(1)}
              ${(leftEdge - 1).toFixed(1)},${(soleTopY - 5).toFixed(1)}
              ${(ax - halfAnk * 1.02).toFixed(1)},${(ay + (isFeminine ? 13 : 5)).toFixed(1)}
            Z
          `}
          fill={classicMain}
          stroke="#0C0A09"
          strokeWidth="0.75"
        />
        {/* Sleek toe sheen */}
        <ellipse
          cx={midX + lx * 3}
          cy={soleTopY - 4}
          rx={Math.max(5, (rightEdge - leftEdge) * 0.24)}
          ry={2.8}
          fill="#FFFFFF"
          opacity={0.2 * lightBoost}
        />
        {/* Grounded thin sole */}
        <path
          d={`
            M ${(leftEdge - 0.8).toFixed(1)},${soleTopY.toFixed(1)}
            L ${(rightEdge + 0.8).toFixed(1)},${soleTopY.toFixed(1)}
            L ${(rightEdge + 0.6).toFixed(1)},${(ballY + 1.2).toFixed(1)}
            Q ${midX.toFixed(1)},${(ballY + 2.8).toFixed(1)}
              ${(leftEdge - 0.6).toFixed(1)},${(ballY + 1.2).toFixed(1)}
            Z
          `}
          fill="#111114"
        />
        {/* Directional shadow across classic footwear */}
        <path
          d={`
            M ${leftEdge.toFixed(1)},${soleTopY.toFixed(1)}
            L ${rightEdge.toFixed(1)},${soleTopY.toFixed(1)}
            L ${(ax + halfAnk * 1.02).toFixed(1)},${(ay + (isFeminine ? 13 : 5)).toFixed(1)}
            L ${(ax - halfAnk * 1.02).toFixed(1)},${(ay + (isFeminine ? 13 : 5)).toFixed(1)}
            Z
          `}
          fill={`url(#${uid}-legShadowOverlay)`}
          opacity={0.48 * shadowStrength}
        />
      </g>
    );
  };

  // Render one complete leg (skin or bottom fabric + articulated knee shading & folds + seams + grounded footwear)
  const renderSingleLeg = (side: 'left' | 'right', leg: LegPoints, isFrontCrossed = false) => {
    const turn = side === 'left' ? legPoseState.leftFootTurn : legPoseState.rightFootTurn;
    const heelLift = side === 'left' ? legPoseState.leftHeelLift : legPoseState.rightHeelLift;
    const toeLift = side === 'left' ? legPoseState.leftToeLift : legPoseState.rightToeLift;
    const kneeBend = side === 'left' ? legPoseState.leftKneeBend : legPoseState.rightKneeBend;
    const scaleY = side === 'left' ? legPoseState.leftFootScaleY : legPoseState.rightFootScaleY;
    const thighHalfW = side === 'left' ? thighHalfWL : thighHalfWR;
    const kneeHalfW = side === 'left' ? kneeHalfWL : kneeHalfWR;
    const sideAnkleHalfW = side === 'left' ? ankleHalfWL : ankleHalfWR;

    const legFootEndY =
      resolvedFootwear === 'barefoot' ? leg.ankleCenterY + 6 : leg.ankleCenterY + 12;
    const fullPath = makeFullLegPath(leg, legFootEndY);
    const contourStrokes = makeLegContourStrokes(leg, legFootEndY);

    // Determine whether this leg shows bare skin, tights, leggings, shorts, jeans, or tailored trousers
    const showFullPants =
      !isDress &&
      (resolvedBottom === 'legging' ||
        resolvedBottom === 'jeans' ||
        resolvedBottom === 'tailored');
    const showSportShorts = !isDress && resolvedBottom === 'sport-shorts';

    const isDarkGoth = isDress && clothingStyle === 'dark-goth-dress';
    const isPunk = isDress && clothingStyle === 'punk-newwave-dress';

    const s = side === 'left' ? -1 : 1;

    return (
      <g key={`leg-${side}`}>
        {/* Clip bare skin leg & its shading cleanly beneath sport-shorts hem so ZERO upper-thigh skin ever peeks out */}
        <g clipPath={showSportShorts ? `url(#${uid}-shortsBareLegClip)` : undefined}>
          {/* Inter-leg soft cast shadow when right leg crosses in front of left */}
          {isFrontCrossed && shadowStrength > 0.08 && (
            <path
              d={fullPath}
              fill="#090D16"
              opacity={0.22 * shadowStrength}
              transform={`translate(${(-lx * 5 - 3).toFixed(1)} 3)`}
            />
          )}

          {/* 1. Base leg fill (skin for dresses/shorts, fabric for leggings/jeans/tailored) */}
          {showFullPants ? (
            <g>
              <path
                d={fullPath}
                fill={`url(#${uid}-bottomFabricGrad)`}
                stroke="none"
              />
              {/* Authentic woven diagonal denim twill weave across jeans legs */}
              {resolvedBottom === 'jeans' && (
                <path
                  d={fullPath}
                  fill={`url(#${uid}-denimTwill)`}
                  opacity="0.82"
                  pointerEvents="none"
                />
              )}
              {/* Outer & inner silhouette contour ONLY — excludes diagonal hip-to-crotch closing crease! */}
              <path
                d={contourStrokes}
                fill="none"
                stroke={bottomDeep}
                strokeWidth="0.95"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          ) : (
            <g>
              {/* Sculpted bare skin leg (silhouette-only stroke so no top seam ever cuts across thigh) */}
              <path
                d={fullPath}
                fill={`url(#${uid}-legSkinGrad)`}
                stroke="none"
              />
              <path
                d={contourStrokes}
                fill="none"
                stroke={skinDeep}
                strokeWidth="0.65"
                strokeOpacity="0.42"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Dark goth translucent matte-black tights */}
              {isDarkGoth && (
                <path
                  d={fullPath}
                  fill="#111018"
                  opacity="0.56"
                />
              )}
              {/* Punk new-wave sheer fishnet tights */}
              {isPunk && (
                <path
                  d={fullPath}
                  fill={`url(#${uid}-punkFishnet)`}
                  opacity="0.64"
                />
              )}
              {/* Anatomical patella (kneecap), flexion articulation & shin highlight */}
              <ellipse
                cx={leg.kneeCenterX + lx * 2.5}
                cy={leg.kneeCenterY - 2 + kneeBend * 2.5}
                rx={kneeHalfW * (0.44 + kneeBend * 0.14)}
                ry={9.5 + kneeBend * 2.5}
                fill={skinLight}
                opacity={(0.22 + kneeBend * 0.18) * lightBoost}
              />
              <path
                d={`M ${(leg.kneeCenterX - kneeHalfW * (0.34 + kneeBend * 0.14)).toFixed(1)},${(leg.kneeCenterY + 7 + kneeBend * 2).toFixed(1)} Q ${leg.kneeCenterX.toFixed(1)},${(leg.kneeCenterY + 12 + kneeBend * 4.5).toFixed(1)} ${(leg.kneeCenterX + kneeHalfW * (0.34 + kneeBend * 0.14)).toFixed(1)},${(leg.kneeCenterY + 7 + kneeBend * 2).toFixed(1)}`}
                fill="none"
                stroke={skinDark}
                strokeWidth={(1.3 + kneeBend * 1.1).toFixed(2)}
                strokeLinecap="round"
                opacity={0.28 + shadowStrength * 0.16 + kneeBend * 0.24}
              />
              {kneeBend > 0.12 && (
                <path
                  d={`M ${(leg.kneeCenterX - kneeHalfW * 0.42).toFixed(1)},${(leg.kneeCenterY - 11).toFixed(1)} Q ${leg.kneeCenterX.toFixed(1)},${(leg.kneeCenterY - 14 - kneeBend * 2).toFixed(1)} ${(leg.kneeCenterX + kneeHalfW * 0.42).toFixed(1)},${(leg.kneeCenterY - 11).toFixed(1)}`}
                  fill="none"
                  stroke={skinDark}
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  opacity={kneeBend * 0.28}
                />
              )}
              {/* Subtle tibial / calf highlight */}
              <path
                d={`M ${(leg.kneeCenterX + lx * 4).toFixed(1)},${(leg.kneeCenterY + 20).toFixed(1)} Q ${(leg.calfOutX * 0.3 + leg.calfInX * 0.7 + lx * 5).toFixed(1)},${leg.calfOutY.toFixed(1)} ${(leg.ankleCenterX + lx * 2.5).toFixed(1)},${(leg.ankleCenterY - 12).toFixed(1)}`}
                fill="none"
                stroke={skinLight}
                strokeWidth="4.5"
                strokeLinecap="round"
                opacity={0.18 * lightBoost}
              />
            </g>
          )}

          {/* 3. Legging / Jeans / Tailored fabric construction details */}
          {showFullPants && resolvedBottom === 'legging' && (
          <g>
            {/* Sculpted athletic contrast side stripe running hip → ankle */}
            <path
              d={`
                M ${(leg.hipOutX - s * 2.2).toFixed(1)},${(leg.hipOutY + 2).toFixed(1)}
                Q ${(leg.thighOutX - s * 2.2).toFixed(1)},${leg.thighOutY.toFixed(1)}
                  ${(leg.kneeOutX - s * 2.0).toFixed(1)},${leg.kneeOutY.toFixed(1)}
                Q ${(leg.calfOutX - s * 2.0).toFixed(1)},${leg.calfOutY.toFixed(1)}
                  ${(leg.ankleOutX - s * 1.6).toFixed(1)},${(leg.ankleOutY - 4).toFixed(1)}
              `}
              fill="none"
              stroke={sportAccentStripe}
              strokeWidth="3.2"
              strokeLinecap="round"
              opacity="0.72"
            />
            {/* Matte-satin compression sheen along lit front of thigh & calf */}
            <path
              d={`
                M ${((leg.hipOutX + leg.hipInX) * 0.5 + lx * 5).toFixed(1)},${(leg.hipOutY + 24).toFixed(1)}
                Q ${(leg.kneeCenterX + lx * 5).toFixed(1)},${leg.kneeCenterY.toFixed(1)}
                  ${(leg.ankleCenterX + lx * 3).toFixed(1)},${(leg.ankleCenterY - 18).toFixed(1)}
              `}
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="6.5"
              strokeLinecap="round"
              opacity={0.11 * lightBoost}
            />
            {/* Subtle contoured athletic knee compression seam */}
            <path
              d={`M ${(leg.kneeOutX - s * 2).toFixed(1)},${(leg.kneeOutY - 12).toFixed(1)} Q ${leg.kneeCenterX.toFixed(1)},${(leg.kneeCenterY - 4).toFixed(1)} ${(leg.kneeInX + s * 2).toFixed(1)},${(leg.kneeInY - 12).toFixed(1)}`}
              fill="none"
              stroke={bottomDeep}
              strokeWidth="0.9"
              opacity="0.42"
            />
          </g>
        )}

        {showFullPants && resolvedBottom === 'jeans' && (() => {
          const jeansStitch = mixHex(baseBottomColor, '#E0AE6E', 0.58);
          return (
            <g pointerEvents="none">
              {/* Denim stonewash thigh & knee fade highlights */}
              <ellipse
                cx={(leg.thighOutX + leg.thighInX) * 0.5 + lx * 3}
                cy={leg.thighOutY + 14}
                rx={thighHalfW * 0.46}
                ry={52}
                fill={mixHex(bottomLight, '#E2ECFF', 0.25)}
                opacity={0.25 * lightBoost}
              />
              <ellipse
                cx={leg.kneeCenterX + lx * 2}
                cy={leg.kneeCenterY}
                rx={kneeHalfW * 0.50}
                ry={24}
                fill={mixHex(bottomLight, '#E2ECFF', 0.22)}
                opacity={0.20 * lightBoost}
              />
              {/* Subtle horizontal denim knee wear creases (honeycomb/whiskers) */}
              <path
                d={`M ${(leg.kneeOutX - s * 4).toFixed(1)},${(leg.kneeCenterY - 8).toFixed(1)} Q ${leg.kneeCenterX.toFixed(1)},${(leg.kneeCenterY - 4).toFixed(1)} ${(leg.kneeInX + s * 4).toFixed(1)},${(leg.kneeCenterY - 7).toFixed(1)}`}
                fill="none"
                stroke={bottomDeep}
                strokeWidth="1.0"
                strokeLinecap="round"
                opacity="0.22"
              />
              <path
                d={`M ${(leg.kneeOutX - s * 5).toFixed(1)},${(leg.kneeCenterY + 6).toFixed(1)} Q ${leg.kneeCenterX.toFixed(1)},${(leg.kneeCenterY + 10).toFixed(1)} ${(leg.kneeInX + s * 5).toFixed(1)},${(leg.kneeCenterY + 7).toFixed(1)}`}
                fill="none"
                stroke={bottomLight}
                strokeWidth="1.0"
                strokeLinecap="round"
                opacity="0.22"
              />
              {/* Double-needle contrast ochre denim outer-seam topstitching running hip -> knee -> ankle */}
              <path
                d={`M ${(leg.hipOutX - s * 3.0).toFixed(1)},${(leg.hipOutY + 26).toFixed(1)} Q ${(leg.thighOutX - s * 3.2).toFixed(1)},${leg.thighOutY.toFixed(1)} ${(leg.kneeOutX - s * 2.8).toFixed(1)},${leg.kneeOutY.toFixed(1)} T ${(leg.ankleOutX - s * 2.4).toFixed(1)},${(leg.ankleOutY - 8).toFixed(1)}`}
                fill="none"
                stroke={jeansStitch}
                strokeWidth="1.05"
                strokeDasharray="2.6 1.8"
                opacity="0.62"
              />
              {/* Subtle inner felled seam shading */}
              <path
                d={`M ${(leg.thighInX + s * 2.6).toFixed(1)},${(leg.thighInY - 8).toFixed(1)} Q ${(leg.kneeInX + s * 2.4).toFixed(1)},${leg.kneeInY.toFixed(1)} ${(leg.ankleInX + s * 2.2).toFixed(1)},${(leg.ankleInY - 8).toFixed(1)}`}
                fill="none"
                stroke={bottomDeep}
                strokeWidth="1.15"
                opacity="0.34"
              />
              {/* Crisp denim hem cuff + chain-stitch roping at ankle */}
              <line
                x1={leg.ankleOutX}
                y1={leg.ankleOutY - 7}
                x2={leg.ankleInX}
                y2={leg.ankleInY - 7}
                stroke={bottomDeep}
                strokeWidth="1.6"
                opacity="0.45"
              />
              <line
                x1={leg.ankleOutX}
                y1={leg.ankleOutY - 5.5}
                x2={leg.ankleInX}
                y2={leg.ankleInY - 5.5}
                stroke={jeansStitch}
                strokeWidth="1.25"
                strokeDasharray="2.8 1.6"
                opacity="0.78"
              />
            </g>
          );
        })()}

        {showFullPants && resolvedBottom === 'tailored' && (
          <g>
            {/* Sharp tailored center trouser press crease */}
            <path
              d={`M ${((leg.hipOutX + leg.hipInX) * 0.5).toFixed(1)},${(leg.hipOutY + 18).toFixed(1)} L ${leg.kneeCenterX.toFixed(1)},${leg.kneeCenterY.toFixed(1)} L ${leg.ankleCenterX.toFixed(1)},${(leg.ankleCenterY - 4).toFixed(1)}`}
              fill="none"
              stroke={bottomLight}
              strokeWidth="1.4"
              opacity={0.34 * lightBoost}
            />
          </g>
        )}

        {/* Articulated knee fabric tension creases when knee bends in pants/leggings */}
        {showFullPants && kneeBend > 0.08 && (
          <g pointerEvents="none" opacity={Math.min(0.85, kneeBend * 0.85)}>
            <ellipse
              cx={leg.kneeCenterX + lx * 2}
              cy={leg.kneeCenterY - 2}
              rx={kneeHalfW * 0.46}
              ry={12}
              fill={bottomLight}
              opacity={0.18 * lightBoost}
            />
            <path
              d={`M ${(leg.kneeInX + s * 2).toFixed(1)},${(leg.kneeCenterY + 6).toFixed(1)} Q ${leg.kneeCenterX.toFixed(1)},${(leg.kneeCenterY + 11 + kneeBend * 4).toFixed(1)} ${(leg.kneeOutX - s * 2).toFixed(1)},${(leg.kneeCenterY + 4).toFixed(1)}`}
              fill="none"
              stroke={bottomDeep}
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.58"
            />
            <path
              d={`M ${(leg.kneeInX + s * 3).toFixed(1)},${(leg.kneeCenterY - 7).toFixed(1)} Q ${leg.kneeCenterX.toFixed(1)},${(leg.kneeCenterY - 3 + kneeBend * 2).toFixed(1)} ${(leg.kneeOutX - s * 4).toFixed(1)},${(leg.kneeCenterY - 8).toFixed(1)}`}
              fill="none"
              stroke={bottomDeep}
              strokeWidth="1.2"
              strokeLinecap="round"
              opacity="0.44"
            />
          </g>
        )}

          {/* 4. Full-body directional cylindrical shadow & rim light driven by Light Bulb (unified userSpaceOnUse: ZERO tonal step!) */}
          <path
            d={fullPath}
            fill={`url(#${uid}-legShadowOverlay)`}
            opacity={Math.min(0.95, 0.36 + shadowStrength * 0.56)}
          />
          {/* Extra cohesive body-cast shadow on bare legs opposite the light direction (full pants use unified world-space gradient) */}
          {!showFullPants && (side === 'left' ? lx > 0.08 : lx < -0.08) && shadowStrength > 0.05 && (
            <path
              d={fullPath}
              fill="#040710"
              opacity={(Math.abs(lx) * 0.22 * shadowStrength).toFixed(3)}
            />
          )}
          {/* Subtle lit-side rim highlight (identical userSpaceOnUse across pelvis & legs) */}
          <path
            d={fullPath}
            fill={`url(#${uid}-legRimHighlight)`}
            opacity={0.18 * lightBoost}
          />
        </g>

        {/* 5. Grounded Footwear */}
        {renderFootwear(side, leg, turn, heelLift, toeLift, scaleY, sideAnkleHalfW)}
      </g>
    );
  };

  // True 3D leg depth layering: bidirectional crossed-ankle (+ right in front, - left in front) OR hip rotation past 16°
  const rightInFront =
    legPoseState.crossFrontLeg > 0.35
      ? true
      : legPoseState.crossFrontLeg < -0.35
        ? false
        : hipYawClamped < -16;

  return (
    <g
      className="lower-body-legs"
      clipPath={clipAboveDressHem ? `url(#${uid}-dressLegsWindowClip)` : undefined}
    >
      <defs>
        {/* Continuous directional leg skin gradient driven by Light Bulb */}
        <linearGradient
          id={`${uid}-legSkinGrad`}
          x1={gradX1}
          y1={gradY1}
          x2={gradX2}
          y2={gradY2}
        >
          <stop offset="0%" stopColor={mixHex(skinLight, '#FFF8F0', 0.14 * lightBoost)} />
          <stop offset="46%" stopColor={skinColor} />
          <stop offset="82%" stopColor={skinDark} />
          <stop offset="100%" stopColor={skinDeep} />
        </linearGradient>

        {/* Unified world-space directional bottom fabric gradient (guarantees ZERO tonal seam between pelvis & legs!) */}
        <linearGradient
          id={`${uid}-bottomFabricGrad`}
          gradientUnits="userSpaceOnUse"
          x1={bGradX1}
          y1={bandTopY.toFixed(1)}
          x2={bGradX2}
          y2={(bandTopY + 420).toFixed(1)}
        >
          <stop offset="0%" stopColor={bottomLight} />
          <stop offset="44%" stopColor={baseBottomColor} />
          <stop offset="84%" stopColor={bottomDark} />
          <stop offset="100%" stopColor={bottomDeep} />
        </linearGradient>

        {/* Unified world-space directional shadow wash across pelvis & legs (zero tonal seam!) */}
        <linearGradient
          id={`${uid}-legShadowOverlay`}
          gradientUnits="userSpaceOnUse"
          x1={bGradX1}
          y1={bandTopY.toFixed(1)}
          x2={bGradX2}
          y2={(bandTopY + 420).toFixed(1)}
        >
          <stop offset="0%" stopColor="#080C16" stopOpacity="0" />
          <stop offset="44%" stopColor="#080C16" stopOpacity="0.10" />
          <stop offset="76%" stopColor="#060A14" stopOpacity="0.44" />
          <stop offset="100%" stopColor="#03050B" stopOpacity="0.68" />
        </linearGradient>

        {/* Clip bare skin legs cleanly beneath sport-shorts hem so ZERO upper-thigh skin ever peeks through */}
        <clipPath id={`${uid}-shortsBareLegClip`}>
          <rect x="-80" y={shortsBareClipY.toFixed(1)} width="460" height="620" />
        </clipPath>

        {/* Directional lit-side rim glow in unified world space (zero tonal step across pelvis -> legs) */}
        <linearGradient
          id={`${uid}-legRimHighlight`}
          gradientUnits="userSpaceOnUse"
          x1={bGradX1}
          y1={bandTopY.toFixed(1)}
          x2={bGradX2}
          y2={bandTopY.toFixed(1)}
        >
          <stop offset="0%" stopColor="#FFF7ED" stopOpacity="0.72" />
          <stop offset="22%" stopColor="#FFFFFF" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>

        {/* Punk new-wave delicate fishnet pattern */}
        <pattern id={`${uid}-punkFishnet`} width="8" height="8" patternUnits="userSpaceOnUse">
          <path d="M 0,4 L 4,0 L 8,4 L 4,8 Z" fill="none" stroke="#18121E" strokeWidth="0.9" />
        </pattern>

        {/* Authentic woven diagonal indigo/slate denim twill pattern (0 blur filters for 60fps smoothness) */}
        <pattern id={`${uid}-denimTwill`} width="10" height="10" patternUnits="userSpaceOnUse">
          {/* Primary 45° diagonal warp twill ribs */}
          <path
            d="M -2,2 L 2,-2 M -2,7 L 7,-2 M 0,10 L 10,0 M 5,10 L 10,5"
            stroke={mixHex(bottomLight, '#E2ECFF', 0.36)}
            strokeWidth="0.85"
            opacity="0.26"
          />
          {/* Deep indigo shadow valleys between diagonal twill ribs */}
          <path
            d="M -2,4.5 L 4.5,-2 M -2,9.5 L 9.5,-2 M 2.5,10 L 10,2.5 M 7.5,10 L 10,7.5"
            stroke={bottomDeep}
            strokeWidth="0.9"
            opacity="0.28"
          />
          {/* Subtle horizontal cotton weft slubs for genuine woven jeans texture */}
          <line x1="0" y1="2.5" x2="4.5" y2="2.5" stroke="#E6EEF8" strokeWidth="0.45" opacity="0.16" />
          <line x1="5" y1="7.5" x2="10" y2="7.5" stroke="#E6EEF8" strokeWidth="0.45" opacity="0.15" />
          <line x1="2" y1="5.2" x2="7.5" y2="5.2" stroke={bottomDeep} strokeWidth="0.4" opacity="0.14" />
        </pattern>

        {/* Soft radial dome gradients for sculptural 3D rounded glute modeling (zero SVG blur passes) */}
        <radialGradient id={`${uid}-gluteDomeHighlight`} cx="46%" cy="40%" r="56%">
          <stop offset="0%" stopColor={mixHex(bottomLight, '#FFF8F0', 0.34)} stopOpacity="0.88" />
          <stop offset="48%" stopColor={bottomLight} stopOpacity="0.40" />
          <stop offset="100%" stopColor={baseBottomColor} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${uid}-gluteDeepVolume`} cx="50%" cy="50%" r="55%">
          <stop offset="0%" stopColor="#050812" stopOpacity="0.82" />
          <stop offset="55%" stopColor={bottomDeep} stopOpacity="0.45" />
          <stop offset="100%" stopColor={bottomDeep} stopOpacity="0" />
        </radialGradient>

        {/* Exact garment clip so soft blurred 3D glute shading NEVER spills onto the pure black background */}
        <clipPath id={`${uid}-gluteSculptClip`}>
          {resolvedBottom === 'sport-shorts' ? (
            <path d={unifiedShortsPath} />
          ) : (
            <>
              <path d={pelvisBlockPath} />
              <path d={makeFullLegPath(leftLeg, leftLeg.ankleCenterY + 12)} />
              <path d={makeFullLegPath(rightLeg, rightLeg.ankleCenterY + 12)} />
            </>
          )}
        </clipPath>
      </defs>

      {/* Draw back leg first, front leg second (supports crossed-ankle & 45° 3D depth naturally) */}
      {rightInFront ? (
        <>
          {renderSingleLeg('left', leftLeg, false)}
          {renderSingleLeg('right', rightLeg, true)}
        </>
      ) : (
        <>
          {renderSingleLeg('right', rightLeg, false)}
          {renderSingleLeg('left', leftLeg, false)}
        </>
      )}

      {/* Seamless sculpted Pelvis / Hip / Waistband / One-Piece Sport Shorts fused cleanly over the top hip-to-thigh junction */}
      {!isDress && (
        <g className="pelvis-bottom-block">
          {resolvedBottom === 'sport-shorts' ? (
            <g>
              {/* Soft cast shadow beneath shorts hem onto bare thighs */}
              <path
                d={`M ${(lShortOutX + 2).toFixed(1)},${(lShortHemY + 3).toFixed(1)} Q ${((lShortOutX + lShortInX) * 0.5).toFixed(1)},${(lShortHemY + 9).toFixed(1)} ${(lShortInX - 2).toFixed(1)},${(lShortHemY + 5).toFixed(1)} M ${(rShortInX + 2).toFixed(1)},${(rShortHemY + 5).toFixed(1)} Q ${((rShortOutX + rShortInX) * 0.5).toFixed(1)},${(rShortHemY + 9).toFixed(1)} ${(rShortOutX - 2).toFixed(1)},${(rShortHemY + 3).toFixed(1)}`}
                fill="none"
                stroke="#120806"
                strokeWidth="5.5"
                strokeLinecap="round"
                opacity={(0.20 + shadowStrength * 0.22).toFixed(3)}
              />
              {/* Single seamless one-piece athletic shorts silhouette (ZERO internal seams, ZERO skin gaps!) */}
              <path
                d={unifiedShortsPath}
                fill={`url(#${uid}-bottomFabricGrad)`}
                stroke={bottomDeep}
                strokeWidth="0.95"
                strokeLinejoin="round"
              />
              {/* Athletic curved contrast side trim running seamlessly hip -> glute curve -> short hem */}
              <path
                d={`M ${(bandBotLeftX + 2.5).toFixed(1)},${(bandBotY - 2).toFixed(1)} Q ${(leftLeg.gluteCrestX + 2.4).toFixed(1)},${leftLeg.gluteCrestY.toFixed(1)} ${(lShortOutX + 2.4).toFixed(1)},${(lShortHemY - 2).toFixed(1)}`}
                fill="none"
                stroke={sportAccentStripe}
                strokeWidth="2.8"
                strokeLinecap="round"
                opacity="0.82"
              />
              <path
                d={`M ${(bandBotRightX - 2.5).toFixed(1)},${(bandBotY - 2).toFixed(1)} Q ${(rightLeg.gluteCrestX - 2.4).toFixed(1)},${rightLeg.gluteCrestY.toFixed(1)} ${(rShortOutX - 2.4).toFixed(1)},${(rShortHemY - 2).toFixed(1)}`}
                fill="none"
                stroke={sportAccentStripe}
                strokeWidth="2.8"
                strokeLinecap="round"
                opacity="0.82"
              />
              {/* Directional full-body shadow wash & rim across unified shorts */}
              <path
                d={unifiedShortsPath}
                fill={`url(#${uid}-legShadowOverlay)`}
                opacity={Math.min(0.95, 0.36 + shadowStrength * 0.56)}
              />
              <path
                d={unifiedShortsPath}
                fill={`url(#${uid}-legRimHighlight)`}
                opacity={0.18 * lightBoost}
              />
            </g>
          ) : (
            <g>
              <path
                d={pelvisBlockPath}
                fill={`url(#${uid}-bottomFabricGrad)`}
                stroke="none"
              />
              {resolvedBottom === 'jeans' && (
                <path
                  d={pelvisBlockPath}
                  fill={`url(#${uid}-denimTwill)`}
                  opacity="0.82"
                  pointerEvents="none"
                />
              )}
              <path d={pelvisSideOutlineL} fill="none" stroke={bottomDeep} strokeWidth="0.95" strokeLinecap="round" />
              <path d={pelvisSideOutlineR} fill="none" stroke={bottomDeep} strokeWidth="0.95" strokeLinecap="round" />
              {/* Athletic contrast side stripe continuing seamlessly up the curved hip for leggings */}
              {resolvedBottom === 'legging' && (
                <g pointerEvents="none" opacity="0.72">
                  <path
                    d={`M ${(bandBotLeftX + 2.6).toFixed(1)},${(bandBotY - 2).toFixed(1)} Q ${(leftLeg.hipOutX + 2.2 - pelvisBowL * 0.45).toFixed(1)},${(lPelvisEndY - 8).toFixed(1)} ${(leftLeg.hipOutX + 2.2).toFixed(1)},${(lPelvisEndY + 2).toFixed(1)}`}
                    fill="none"
                    stroke={sportAccentStripe}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                  <path
                    d={`M ${(bandBotRightX - 2.6).toFixed(1)},${(bandBotY - 2).toFixed(1)} Q ${(rightLeg.hipOutX - 2.2 + pelvisBowR * 0.45).toFixed(1)},${(rPelvisEndY - 8).toFixed(1)} ${(rightLeg.hipOutX - 2.2).toFixed(1)},${(rPelvisEndY + 2).toFixed(1)}`}
                    fill="none"
                    stroke={sportAccentStripe}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                </g>
              )}
              {/* Directional full-body shadow wash & rim using identical userSpaceOnUse gradients (zero tonal seam!) */}
              <path
                d={pelvisBlockPath}
                fill={`url(#${uid}-legShadowOverlay)`}
                opacity={Math.min(0.95, 0.36 + shadowStrength * 0.56)}
              />
              <path
                d={pelvisBlockPath}
                fill={`url(#${uid}-legRimHighlight)`}
                opacity={0.18 * lightBoost}
              />
            </g>
          )}

          {/* Natural turn-only glute silhouette contour light & soft sub-gluteal shadow (ZERO frontal blobs!) */}
          {turnFrac > 0.20 && (
            <g pointerEvents="none" clipPath={`url(#${uid}-gluteSculptClip)`}>
              {(() => {
                // Smooth cubic fade-in ONLY once hips visibly rotate into 3/4 profile (> ~10°)
                const rawT = clamp((turnFrac - 0.20) / 0.65, 0, 1);
                const turnVis = rawT * rawT * (3 - 2 * rawT);
                const femBoost = isFeminine ? 1.0 : 0.52;
                const gluteLeg = leftIsGlute ? leftLeg : rightLeg;
                const gDir = leftIsGlute ? 1 : -1;
                const gCrestX = gluteLeg.gluteCrestX;
                const gCrestY = gluteLeg.gluteCrestY;
                const gFoldX = gluteLeg.gluteFoldX;
                const gFoldY = gluteLeg.gluteFoldY;

                // Natural light response along the turned posterior silhouette (stronger when key light hits that side, subtle grazing rim otherwise)
                const sideFacingLight = leftIsGlute ? -lx : lx;
                const keyLitAmt = clamp(0.45 + sideFacingLight * 0.55, 0.14, 1.0);
                const shadowAmp = clamp(0.38 + shadowStrength * 0.62, 0.22, 0.92);

                return (
                  <g opacity={turnVis.toFixed(3)}>
                    {/* Delicate silhouette-hugging light band curving strictly along the outer rounded glute edge */}
                    <path
                      d={`M ${(gCrestX + gDir * 5.2).toFixed(1)},${(gCrestY - 19).toFixed(1)} Q ${(gCrestX + gDir * 3.6).toFixed(1)},${(gCrestY + 1).toFixed(1)} ${(gFoldX + gDir * 6.5).toFixed(1)},${(gFoldY - 7).toFixed(1)}`}
                      fill="none"
                      stroke={mixHex(bottomLight, '#FFF8F0', 0.28)}
                      strokeWidth={(isFeminine ? 6.5 : 4.6).toFixed(1)}
                      strokeLinecap="round"
                      opacity={clamp(0.24 * femBoost * lightBoost * keyLitAmt, 0.04, 0.30).toFixed(3)}
                    />
                    {/* Fine natural studio rim highlight grazing the very outer curved glute silhouette */}
                    <path
                      d={`M ${(gCrestX + gDir * 1.8).toFixed(1)},${(gCrestY - 17).toFixed(1)} Q ${(gCrestX + gDir * 1.2).toFixed(1)},${(gCrestY + 1).toFixed(1)} ${(gFoldX + gDir * 2.2).toFixed(1)},${(gFoldY - 4).toFixed(1)}`}
                      fill="none"
                      stroke="#FFF7ED"
                      strokeWidth={(isFeminine ? 2.1 : 1.5).toFixed(1)}
                      strokeLinecap="round"
                      opacity={clamp(0.22 * femBoost * lightBoost * (0.55 + keyLitAmt * 0.45), 0.05, 0.28).toFixed(3)}
                    />
                    {/* Subtle soft under-glute contour shadow defining the natural buttock-to-thigh curve */}
                    <path
                      d={`M ${(gFoldX + gDir * 0.5).toFixed(1)},${(gFoldY + 1.0).toFixed(1)} Q ${(gFoldX + gDir * 11).toFixed(1)},${(gFoldY + 0.5).toFixed(1)} ${(gFoldX + gDir * 21).toFixed(1)},${(gFoldY - 9.5).toFixed(1)}`}
                      fill="none"
                      stroke="#050812"
                      strokeWidth={(isFeminine ? 5.2 : 3.6).toFixed(1)}
                      strokeLinecap="round"
                      opacity={clamp(0.26 * femBoost * shadowAmp, 0.08, 0.34).toFixed(3)}
                    />
                    {/* Whisper-soft anatomical sub-gluteal fold accent */}
                    <path
                      d={`M ${(gFoldX + gDir * 1.2).toFixed(1)},${gFoldY.toFixed(1)} Q ${(gFoldX + gDir * 10).toFixed(1)},${(gFoldY - 1.8).toFixed(1)} ${(gFoldX + gDir * 18).toFixed(1)},${(gFoldY - 9.0).toFixed(1)}`}
                      fill="none"
                      stroke={bottomDeep}
                      strokeWidth={(isFeminine ? 1.5 : 1.1).toFixed(1)}
                      strokeLinecap="round"
                      opacity={clamp(0.32 * femBoost * shadowAmp, 0.08, 0.38).toFixed(3)}
                    />
                  </g>
                );
              })()}
            </g>
          )}

          {/* Subtle sculpted 3D fabric volume bulge in the pocket hand area when hands are tucked in pockets */}
          {(pktVisL > 0.03 || pktVisR > 0.03) && (
            <g pointerEvents="none" clipPath={`url(#${uid}-gluteSculptClip)`}>
              {(
                [
                  {
                    side: 'left' as const,
                    vis: pktVisL,
                    wrist: leftPocketWrist,
                    leg: leftLeg,
                    bandX: bandLeftX,
                  },
                  {
                    side: 'right' as const,
                    vis: pktVisR,
                    wrist: rightPocketWrist,
                    leg: rightLeg,
                    bandX: bandRightX,
                  },
                ]
              ).map(({ side, vis, wrist, leg, bandX }) => {
                if (vis <= 0.03) return null;
                const isLeftSide = side === 'left';
                const inDir = isLeftSide ? 1 : -1; // +1 points inward toward front midline from left pocket
                // Anchor near the outer-hip pocket mouth so hand volume stays along the outer periphery (away from groin)
                const entryX = wrist ? wrist.x : leg.hipOutX + inDir * 8.0;
                const entryY = wrist ? wrist.y : bandTopY + 18;
                const handScale = isFeminine ? 0.94 : 1.14;
                const bulgeCx = entryX + inDir * (2.2 * handScale);
                const bulgeCy = entryY + (21.5 * handScale);
                const bulgeRot = isLeftSide ? -8 : 8;

                // Crisp directional light & shadow response so the hand volume inside the pocket reads as real 3D cloth relief
                const sideLitFactor = clamp(0.68 + (isLeftSide ? -lx : lx) * 0.34, 0.30, 1.0);
                const hlAlpha = clamp(0.36 * lightBoost * sideLitFactor * vis, 0.10, 0.44);
                const shAlpha = clamp((0.28 + shadowStrength * 0.28) * vis, 0.10, 0.52);
                const foldAlpha = clamp((0.26 + shadowStrength * 0.20) * vis, 0.08, 0.44);

                const litShiftX = clamp(lx * 3.6, -3.8, 3.8);
                const litShiftY = clamp(ly * 2.4 - 2.0, -4.2, 2.2);
                const shShiftX = clamp(-lx * 3.4 - inDir * 1.8, -4.8, 4.8);
                const shShiftY = clamp(-ly * 2.0 + 4.8, 2.2, 6.8);

                const rxHand = (isTightBottom ? 13.0 : 14.8) * handScale;
                const ryHand = (isTightBottom ? 18.8 : 21.0) * handScale;
                const pocketHighlightColor = mixHex(bottomLight, '#FFF8F0', 0.34);

                return (
                  <g key={`pkt-vol-${side}`} opacity={vis.toFixed(3)}>
                    {/* 1. Soft recessed pocket cavity shadow right below the wrist entry mouth */}
                    <path
                      d={`M ${(entryX - inDir * 9.5).toFixed(1)},${(entryY - 1.2).toFixed(1)} Q ${(entryX + inDir * 2.2).toFixed(1)},${(entryY + 6.4).toFixed(1)} ${(entryX + inDir * 12.6).toFixed(1)},${(entryY + 1.0).toFixed(1)}`}
                      fill="none"
                      stroke="#050812"
                      strokeWidth="5.0"
                      strokeLinecap="round"
                      opacity={clamp(shAlpha * 0.98, 0.12, 0.48).toFixed(3)}
                    />

                    {/* 2. Soft underside & side-contour shadow carving the 3D hand volume beneath the pocket fabric */}
                    <g transform={`translate(${bulgeCx.toFixed(1)} ${bulgeCy.toFixed(1)}) rotate(${bulgeRot})`}>
                      {/* Lower/outer crescent relief shadow giving sculptural cloth depth under the hand */}
                      <ellipse
                        cx={shShiftX.toFixed(1)}
                        cy={(shShiftY + 1.8).toFixed(1)}
                        rx={(rxHand * 1.06).toFixed(1)}
                        ry={(ryHand * 0.96).toFixed(1)}
                        fill="#050812"
                        opacity={clamp(shAlpha * 0.84, 0.06, 0.34).toFixed(3)}
                      />
                      {/* Subtle lower pocket-bag contour crease where knuckles/fingertips push gently against the cloth */}
                      <path
                        d={`M ${(-rxHand * 0.82).toFixed(1)},${(ryHand * 0.28).toFixed(1)} Q ${(-inDir * 1.2).toFixed(1)},${(ryHand * 1.12).toFixed(1)} ${(rxHand * 0.84).toFixed(1)},${(ryHand * 0.34).toFixed(1)}`}
                        fill="none"
                        stroke={bottomDeep}
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        opacity={clamp(shAlpha * 0.85, 0.06, 0.34).toFixed(3)}
                      />

                      {/* 3. Raised hand-shaped fabric mound highlight (palm + subtle knuckle fullness pressing outward) */}
                      <ellipse
                        cx={litShiftX.toFixed(1)}
                        cy={(litShiftY - 1.5).toFixed(1)}
                        rx={(rxHand * 0.86).toFixed(1)}
                        ry={(ryHand * 0.84).toFixed(1)}
                        fill={pocketHighlightColor}
                        opacity={hlAlpha.toFixed(3)}
                      />
                      {/* Secondary soft peak catchlight right over the outer knuckle/metacarpal ridge */}
                      <ellipse
                        cx={(litShiftX - inDir * 1.8).toFixed(1)}
                        cy={(litShiftY - 4.2).toFixed(1)}
                        rx={(rxHand * 0.46).toFixed(1)}
                        ry={(ryHand * 0.42).toFixed(1)}
                        fill="#FFF8F2"
                        opacity={clamp(hlAlpha * 0.56, 0.03, 0.16).toFixed(3)}
                      />
                    </g>

                    {/* 4. Delicate fabric tension pull-creases fanning from the pocket corner around the hand volume */}
                    <path
                      d={`M ${(entryX + inDir * 8.5).toFixed(1)},${(entryY + 3.0).toFixed(1)} Q ${(bulgeCx + inDir * 9.5).toFixed(1)},${(bulgeCy - 3.5).toFixed(1)} ${(bulgeCx + inDir * 5.2).toFixed(1)},${(bulgeCy + 12.5).toFixed(1)}`}
                      fill="none"
                      stroke={bottomDeep}
                      strokeWidth="1.25"
                      strokeLinecap="round"
                      opacity={foldAlpha.toFixed(3)}
                    />
                    <path
                      d={`M ${(bandX + inDir * 5.0).toFixed(1)},${(entryY + 5.5).toFixed(1)} Q ${(bulgeCx - inDir * 7.2).toFixed(1)},${(bulgeCy + 1.5).toFixed(1)} ${(bulgeCx - inDir * 2.5).toFixed(1)},${(bulgeCy + 15.5).toFixed(1)}`}
                      fill="none"
                      stroke={bottomDeep}
                      strokeWidth="1.15"
                      strokeLinecap="round"
                      opacity={(foldAlpha * 0.82).toFixed(3)}
                    />
                    {/* Fine lit fold crest hugging the inner tension ridge */}
                    <path
                      d={`M ${(entryX + inDir * 6.8).toFixed(1)},${(entryY + 4.8).toFixed(1)} Q ${(bulgeCx + inDir * 7.2).toFixed(1)},${(bulgeCy - 2.0).toFixed(1)} ${(bulgeCx + inDir * 3.8).toFixed(1)},${(bulgeCy + 10.5).toFixed(1)}`}
                      fill="none"
                      stroke={pocketHighlightColor}
                      strokeWidth="1.0"
                      strokeLinecap="round"
                      opacity={clamp(hlAlpha * 0.65, 0.04, 0.20).toFixed(3)}
                    />
                  </g>
                );
              })}
            </g>
          )}

          {/* High-waisted contoured athletic waistband flaring smoothly along the exact hip curve */}
          {(resolvedBottom === 'legging' || resolvedBottom === 'sport-shorts') && (
            <g>
              <path
                d={`
                  M ${bandLeftX.toFixed(1)},${bandTopY.toFixed(1)}
                  Q ${waistFrontX.toFixed(1)},${(bandTopY + 5).toFixed(1)}
                    ${bandRightX.toFixed(1)},${bandTopY.toFixed(1)}
                  L ${bandBotRightX.toFixed(1)},${bandBotY.toFixed(1)}
                  Q ${waistFrontX.toFixed(1)},${(bandBotY + 6).toFixed(1)}
                    ${bandBotLeftX.toFixed(1)},${bandBotY.toFixed(1)}
                  Z
                `}
                fill={adjustColor(baseBottomColor, -12)}
                stroke={bottomDeep}
                strokeWidth="0.75"
              />
              {/* Subtle elastic waist highlight band */}
              <path
                d={`M ${(bandLeftX + 3).toFixed(1)},${(bandTopY + 3.5).toFixed(1)} Q ${waistFrontX.toFixed(1)},${(bandTopY + 8).toFixed(1)} ${(bandRightX - 3).toFixed(1)},${(bandTopY + 3.5).toFixed(1)}`}
                fill="none"
                stroke={sportAccentStripe}
                strokeWidth="1.8"
                strokeLinecap="round"
                opacity="0.72"
              />
            </g>
          )}

          {/* Belt, denim contrast stitching, belt loops, coin pocket & copper rivets for jeans / tailored */}
          {(resolvedBottom === 'jeans' || resolvedBottom === 'tailored') && (() => {
            const jeansThread = mixHex(baseBottomColor, '#E0AE6E', 0.58);
            const beltLoopOffsets = [-0.66, -0.26, 0.26, 0.66];
            return (
              <g>
                <path
                  d={`M ${bandLeftX.toFixed(1)},${(bandTopY + 2).toFixed(1)} Q ${waistFrontX.toFixed(1)},${(bandTopY + 8).toFixed(1)} ${bandRightX.toFixed(1)},${(bandTopY + 2).toFixed(1)}`}
                  fill="none"
                  stroke={resolvedBottom === 'tailored' ? '#1E1B18' : adjustColor(baseBottomColor, -26)}
                  strokeWidth={resolvedBottom === 'jeans' ? '6.4' : '5.2'}
                  strokeLinecap="round"
                />
                {/* Jeans denim waistband topstitch & belt loops */}
                {resolvedBottom === 'jeans' && (
                  <>
                    <path
                      d={`M ${(bandLeftX + 2).toFixed(1)},${(bandTopY + 5.4).toFixed(1)} Q ${waistFrontX.toFixed(1)},${(bandTopY + 11.4).toFixed(1)} ${(bandRightX - 2).toFixed(1)},${(bandTopY + 5.4).toFixed(1)}`}
                      fill="none"
                      stroke={jeansThread}
                      strokeWidth="1.0"
                      strokeDasharray="2.4 1.6"
                      opacity="0.78"
                    />
                    {beltLoopOffsets.map((frac, lIdx) => {
                      const halfBand = (bandRightX - bandLeftX) * 0.5;
                      const lxLoop = waistFrontX + frac * halfBand;
                      const lyLoop = bandTopY + 1.4 + (1 - Math.abs(frac)) * 3.8;
                      return (
                        <rect
                          key={`bloop-${lIdx}`}
                          x={(lxLoop - 2.1).toFixed(1)}
                          y={lyLoop.toFixed(1)}
                          width="4.2"
                          height="9.6"
                          rx="1.1"
                          fill={adjustColor(baseBottomColor, -8)}
                          stroke={jeansThread}
                          strokeWidth="0.6"
                        />
                      );
                    })}
                  </>
                )}
                {/* Center buckle (tailored) or brass denim button (jeans) */}
                {resolvedBottom === 'jeans' ? (
                  <g>
                    <circle
                      cx={waistFrontX.toFixed(1)}
                      cy={(bandTopY + 5.6).toFixed(1)}
                      r="3.8"
                      fill="#C89352"
                      stroke="#5C3A16"
                      strokeWidth="0.9"
                    />
                    <circle
                      cx={(waistFrontX - 0.8).toFixed(1)}
                      cy={(bandTopY + 4.7).toFixed(1)}
                      r="1.1"
                      fill="#FDE6C4"
                      opacity="0.7"
                    />
                  </g>
                ) : (
                  <rect
                    x={waistFrontX - 6.5}
                    y={bandTopY + 1.5}
                    width="13"
                    height="8.5"
                    rx="2"
                    fill="#CBD5E1"
                    stroke="#475569"
                    strokeWidth="0.9"
                  />
                )}
                {/* Fly J-stitch */}
                <path
                  d={`M ${waistFrontX.toFixed(1)},${(bandTopY + 11).toFixed(1)} Q ${(pelvisFrontX + 1.5).toFixed(1)},${((bandTopY + pelvisCrotchY) * 0.5).toFixed(1)} ${(pelvisFrontX - 1.5).toFixed(1)},${(pelvisCrotchY - 6).toFixed(1)}`}
                  fill="none"
                  stroke={resolvedBottom === 'jeans' ? jeansThread : bottomDeep}
                  strokeWidth={resolvedBottom === 'jeans' ? '1.25' : '1.2'}
                  strokeDasharray={resolvedBottom === 'jeans' ? '2.4 1.6' : undefined}
                  opacity={resolvedBottom === 'jeans' ? '0.78' : '0.6'}
                />
                {/* Authentic Jeans front pockets, coin pocket & copper rivets */}
                {resolvedBottom === 'jeans' && (
                  <>
                    {/* Left front pocket scoop + double stitch + copper rivet */}
                    <path
                      d={`M ${(bandLeftX + 5).toFixed(1)},${(bandTopY + 10).toFixed(1)} Q ${(leftLeg.hipOutX + (pelvisFrontX - leftLeg.hipOutX) * 0.36).toFixed(1)},${(bandTopY + 26).toFixed(1)} ${(leftLeg.hipOutX + 4).toFixed(1)},${(bandTopY + 30).toFixed(1)}`}
                      fill="none"
                      stroke={bottomDeep}
                      strokeWidth="1.6"
                      opacity="0.65"
                    />
                    <path
                      d={`M ${(bandLeftX + 6.5).toFixed(1)},${(bandTopY + 11).toFixed(1)} Q ${(leftLeg.hipOutX + (pelvisFrontX - leftLeg.hipOutX) * 0.36 + 1.5).toFixed(1)},${(bandTopY + 27.5).toFixed(1)} ${(leftLeg.hipOutX + 4.5).toFixed(1)},${(bandTopY + 32).toFixed(1)}`}
                      fill="none"
                      stroke={jeansThread}
                      strokeWidth="1.15"
                      strokeDasharray="2.3 1.5"
                      opacity="0.82"
                    />
                    <circle cx={(bandLeftX + 6.5).toFixed(1)} cy={(bandTopY + 11.5).toFixed(1)} r="1.65" fill="#C88A4B" stroke="#5A3414" strokeWidth="0.5" />

                    {/* Right front pocket scoop + coin pocket + copper rivets */}
                    <path
                      d={`M ${(bandRightX - 5).toFixed(1)},${(bandTopY + 10).toFixed(1)} Q ${(rightLeg.hipOutX - (rightLeg.hipOutX - pelvisFrontX) * 0.36).toFixed(1)},${(bandTopY + 26).toFixed(1)} ${(rightLeg.hipOutX - 4).toFixed(1)},${(bandTopY + 30).toFixed(1)}`}
                      fill="none"
                      stroke={bottomDeep}
                      strokeWidth="1.6"
                      opacity="0.65"
                    />
                    <path
                      d={`M ${(bandRightX - 6.5).toFixed(1)},${(bandTopY + 11).toFixed(1)} Q ${(rightLeg.hipOutX - (rightLeg.hipOutX - pelvisFrontX) * 0.36 - 1.5).toFixed(1)},${(bandTopY + 27.5).toFixed(1)} ${(rightLeg.hipOutX - 4.5).toFixed(1)},${(bandTopY + 32).toFixed(1)}`}
                      fill="none"
                      stroke={jeansThread}
                      strokeWidth="1.15"
                      strokeDasharray="2.3 1.5"
                      opacity="0.82"
                    />
                    {/* Small denim coin pocket on right hip */}
                    <path
                      d={`M ${(bandRightX - 18).toFixed(1)},${(bandTopY + 14).toFixed(1)} L ${(bandRightX - 8).toFixed(1)},${(bandTopY + 16).toFixed(1)} L ${(bandRightX - 10).toFixed(1)},${(bandTopY + 24).toFixed(1)} L ${(bandRightX - 19).toFixed(1)},${(bandTopY + 22).toFixed(1)} Z`}
                      fill={adjustColor(baseBottomColor, -6)}
                      stroke={jeansThread}
                      strokeWidth="0.85"
                      strokeDasharray="1.8 1.3"
                      opacity="0.82"
                    />
                    <circle cx={(bandRightX - 6.5).toFixed(1)} cy={(bandTopY + 11.5).toFixed(1)} r="1.65" fill="#C88A4B" stroke="#5A3414" strokeWidth="0.5" />
                    <circle cx={(bandRightX - 18).toFixed(1)} cy={(bandTopY + 14.5).toFixed(1)} r="1.3" fill="#C88A4B" stroke="#5A3414" strokeWidth="0.45" />

                    {/* Subtle denim whisker creases near upper thighs */}
                    <path
                      d={`M ${(pelvisFrontX - 18).toFixed(1)},${(pelvisCrotchY - 12).toFixed(1)} Q ${(leftLeg.hipOutX + 14).toFixed(1)},${(pelvisCrotchY - 8).toFixed(1)} ${(leftLeg.hipOutX + 4).toFixed(1)},${(pelvisCrotchY - 4).toFixed(1)}`}
                      fill="none"
                      stroke={bottomLight}
                      strokeWidth="1.2"
                      strokeLinecap="round"
                      opacity="0.24"
                    />
                    <path
                      d={`M ${(pelvisFrontX + 18).toFixed(1)},${(pelvisCrotchY - 12).toFixed(1)} Q ${(rightLeg.hipOutX - 14).toFixed(1)},${(pelvisCrotchY - 8).toFixed(1)} ${(rightLeg.hipOutX - 4).toFixed(1)},${(pelvisCrotchY - 4).toFixed(1)}`}
                      fill="none"
                      stroke={bottomLight}
                      strokeWidth="1.2"
                      strokeLinecap="round"
                      opacity="0.24"
                    />
                  </>
                )}
              </g>
            );
          })()}
        </g>
      )}

      {/* Subtle inner thigh / crotch occlusion shadow for depth */}
      {!isDress && (
        <path
          d={`M ${(legCrotchX - 6).toFixed(1)},${(pelvisCrotchY - 2).toFixed(1)} Q ${legCrotchX.toFixed(1)},${(pelvisCrotchY + 8).toFixed(1)} ${(legCrotchX + 6).toFixed(1)},${(pelvisCrotchY - 2).toFixed(1)}`}
          fill="none"
          stroke="#050811"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity={0.22 + shadowStrength * 0.22}
        />
      )}

      {/* Soft cast shadow directly beneath boutique dress hem onto upper thighs */}
      {isDress && (
        <path
          d={`M ${(leftLeg.thighOutX - 4).toFixed(1)},${(clothingStyle === 'punk-newwave-dress' ? 635 : 641).toFixed(1)} Q ${pelvisFrontX.toFixed(1)},${(clothingStyle === 'punk-newwave-dress' ? 647 : 653).toFixed(1)} ${(rightLeg.thighOutX + 4).toFixed(1)},${(clothingStyle === 'punk-newwave-dress' ? 635 : 641).toFixed(1)}`}
          fill="none"
          stroke="#120806"
          strokeWidth="11"
          strokeLinecap="round"
          opacity={0.18 + shadowStrength * 0.18}
        />
      )}
    </g>
  );
};

export const LowerBodyLegs = React.memo(LowerBodyLegsInner);
