/**
 * Progressive Real-Time Gemini Voice Streamer & Speaker-Clock-Locked Acoustic Lip-Sync Engine.
 * Plays 24kHz Int16 PCM chunks from POST /api/tts/stream as soon as the very first
 * chunk arrives (~0.8s) directly through the avatar's AnalyserNode, and drives lip-sync
 * directly from the exact scheduled PCM waveform compensated for OS/Bluetooth DAC output latency.
 */

export interface StreamVoiceOptions {
  text: string;
  voice: string;
  style?: string;
  language?: 'pt-BR' | 'en-US';
  audioCtx: AudioContext;
  analyser: AnalyserNode;
  signal?: AbortSignal;
  onAudioStart?: () => void;
}

export interface StreamVoiceHandle {
  finished: Promise<boolean>;
  stop: () => void;
}

export interface SynchronizedLipSyncSample {
  active: boolean;
  /** Perceptual dB-compressed voiced vowel energy 0..1 with fricative rejection & syllable-valley contrast */
  voicedEnergy: number;
  /** Raw broadband amplitude 0..1 */
  rawRms: number;
  /** High-frequency fricative/sibilant strength 0..1 (s, z, ch, f, v) */
  sibilance: number;
  /** Low-formant rounding 0..1 (o, u) */
  roundness: number;
  /** Mid-formant horizontal spread 0..1 (e, i) */
  spread: number;
  /** Spectral brightness 0..1 */
  brightness: number;
  /** Positive syllable attack derivative 0..1 */
  onset: number;
  /** Instantaneous vocal emphasis intensity 0..1 for automatic broadcast camera cuts */
  intensity: number;
}

export type SyntheticSpeechSample = SynchronizedLipSyncSample;

interface PrecomputedLipChunk {
  startAt: number;
  endAt: number;
  hopSec: number;
  frameCount: number;
  voiced: Float32Array;
  rms: Float32Array;
  sibilance: Float32Array;
  roundness: Float32Array;
  spread: Float32Array;
  brightness: Float32Array;
  onset: Float32Array;
}

interface LipSyncTimeline {
  chunks: PrecomputedLipChunk[];
  runningPeak: number;
  lpLow: number;
  lpMid: number;
  prevS: number;
  prevLogTail: number[];
  lastAudibleEndAt: number;
  lastSampledTime: number;
}

interface SyntheticVoiceTracker {
  text: string;
  startedAt: number;
  rate: number;
  lastBoundaryAt: number;
  wordText: string;
  wordDurationMs: number;
}

const lipSyncTimelines = new WeakMap<AnalyserNode, LipSyncTimeline>();
const syntheticVoiceTrackers = new WeakMap<AnalyserNode, SyntheticVoiceTracker>();
const smoothedOutputLatencies = new WeakMap<AudioContext, number>();
const measuredOutputLatencies = new WeakSet<AudioContext>();
const activeContextStoppers = new WeakMap<AudioContext, Set<() => void>>();

/**
 * Registers a hard-stop callback for active playback on an AudioContext so starting any new
 * speaker turn instantaneously silences and disconnects any prior buffered/streamed audio.
 */
export function registerContextStopper(audioCtx: AudioContext, stopFn: () => void): () => void {
  let set = activeContextStoppers.get(audioCtx);
  if (!set) {
    set = new Set();
    activeContextStoppers.set(audioCtx, set);
  }
  set.add(stopFn);
  return () => {
    set?.delete(stopFn);
  };
}

/**
 * Hard-stops every active Web Audio source (and browser speechSynthesis fallback) on this AudioContext,
 * making overlapping voices in the audio buffer impossible.
 */
export function stopAllAudioOnContext(audioCtx: AudioContext | null): void {
  if (audioCtx) {
    const set = activeContextStoppers.get(audioCtx);
    if (set && set.size > 0) {
      const fns = Array.from(set);
      set.clear();
      for (const fn of fns) {
        try {
          fn();
        } catch {
          // ignore
        }
      }
    }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function decodeBase64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Returns the exact, monotonically smooth AudioContext time currently exiting the user's speakers (DAC),
 * compensating for browser baseLatency, OS audio output buffers, and Bluetooth latency without sudden jumps.
 */
export function getSpeakerOutputTime(audioCtx: AudioContext): number {
  const baseLat =
    typeof audioCtx.baseLatency === 'number' && Number.isFinite(audioCtx.baseLatency)
      ? audioCtx.baseLatency
      : 0;
  const outLatRaw = (audioCtx as AudioContext & { outputLatency?: number }).outputLatency;
  const outLat =
    typeof outLatRaw === 'number' && Number.isFinite(outLatRaw) && outLatRaw >= 0
      ? outLatRaw
      : 0;
  const fallbackDelay = Math.min(0.24, Math.max(0.012, baseLat + outLat));

  let smoothedLat = smoothedOutputLatencies.get(audioCtx);
  if (smoothedLat === undefined) {
    smoothedLat = fallbackDelay;
    smoothedOutputLatencies.set(audioCtx, smoothedLat);
  }

  if (typeof audioCtx.getOutputTimestamp === 'function') {
    try {
      const ts = audioCtx.getOutputTimestamp();
      if (
        ts &&
        typeof ts.contextTime === 'number' &&
        ts.contextTime > 0 &&
        typeof ts.performanceTime === 'number' &&
        ts.performanceTime > 0
      ) {
        const perfDeltaSec = (performance.now() - ts.performanceTime) / 1000;
        if (perfDeltaSec >= -0.02 && perfDeltaSec <= 0.14) {
          const extrapolated = ts.contextTime + perfDeltaSec;
          const measuredLag = audioCtx.currentTime - extrapolated;
          if (measuredLag >= 0 && measuredLag <= 0.34) {
            // Snap immediately on the very first hardware DAC measurement so the opening 400ms of speech has zero drift,
            // then smooth with EMA to prevent frame-to-frame clock jitter.
            if (!measuredOutputLatencies.has(audioCtx)) {
              smoothedLat = measuredLag;
              measuredOutputLatencies.add(audioCtx);
            } else {
              smoothedLat = smoothedLat * 0.80 + measuredLag * 0.20;
            }
            smoothedOutputLatencies.set(audioCtx, smoothedLat);
          }
        }
      }
    } catch {
      // Keep smoothed latency
    }
  }

  return Math.max(0, audioCtx.currentTime - smoothedLat);
}

/**
 * Trims Gemini Live / TTS leading and trailing digital silence from a decoded AudioBuffer in <0.25ms,
 * keeping a crisp 18ms pre-roll and 40ms natural decay tail so debate turns hand off with zero dead air.
 */
export function trimAudioBufferSilence(audioCtx: AudioContext, buffer: AudioBuffer): AudioBuffer {
  if (!buffer || buffer.length < 480) return buffer;
  const sr = buffer.sampleRate || 24000;
  const ch0 = buffer.getChannelData(0);
  const len = ch0.length;
  const thresh = 0.0065;

  let firstIdx = 0;
  while (firstIdx < len && Math.abs(ch0[firstIdx]) < thresh) {
    firstIdx++;
  }
  if (firstIdx >= len) return buffer;

  let lastIdx = len - 1;
  while (lastIdx > firstIdx && Math.abs(ch0[lastIdx]) < thresh) {
    lastIdx--;
  }

  const leadPad = Math.round(sr * 0.018);
  const tailPad = Math.round(sr * 0.042);
  const startSample = Math.max(0, firstIdx - leadPad);
  const endSample = Math.min(len, lastIdx + tailPad);
  const trimmedLen = endSample - startSample;

  // Skip reallocation if trimming saves less than 45ms or would leave an overly tiny clip
  if (trimmedLen < Math.round(sr * 0.08) || len - trimmedLen < Math.round(sr * 0.045)) {
    return buffer;
  }

  const trimmed = audioCtx.createBuffer(buffer.numberOfChannels, trimmedLen, sr);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c);
    const dst = trimmed.getChannelData(c);
    dst.set(src.subarray(startSample, endSample));
    // Gentle 4ms fade-in/out on trimmed edges prevents any micro-click
    const fadeN = Math.min(Math.round(sr * 0.004), Math.floor(trimmedLen / 4));
    for (let i = 0; i < fadeN; i++) {
      const g = i / Math.max(1, fadeN);
      dst[i] *= g;
      dst[trimmedLen - 1 - i] *= g;
    }
  }
  return trimmed;
}

export function getLipSyncLastAudibleEndTime(analyser: AnalyserNode | null): number | null {
  if (!analyser) return null;
  const timeline = lipSyncTimelines.get(analyser);
  if (!timeline || timeline.lastAudibleEndAt <= 0) return null;
  return timeline.lastAudibleEndAt;
}

/**
 * Precomputes a 10ms-resolution (100Hz) perceptual dB voiced/fricative acoustic feature table
 * from an AudioBuffer in <0.25ms so lip-sync is sample-accurate, calibrated to Gemini's 24kHz voice
 * spectrum, and locked to the exact DAC speaker playback timestamp.
 *
 * CRITICAL: Never prune chunks using `startAt` (future scheduled time) — streaming chunks arrive
 * 4-6x faster than real time, so pruning is performed strictly against actual playback time!
 */
export function registerAudioLipSyncBuffer(
  analyser: AnalyserNode | null,
  buffer: AudioBuffer,
  startAt: number,
  currentAudioTime?: number
): void {
  if (!analyser || !buffer || buffer.length === 0) return;

  let timeline = lipSyncTimelines.get(analyser);
  if (!timeline) {
    timeline = {
      chunks: [],
      runningPeak: 0.14,
      lpLow: 0,
      lpMid: 0,
      prevS: 0,
      prevLogTail: [],
      lastAudibleEndAt: 0,
      lastSampledTime: 0,
    };
    lipSyncTimelines.set(analyser, timeline);
  }

  // Only prune chunks that have ALREADY finished playing past currentAudioTime (never future startAt!)
  if (typeof currentAudioTime === 'number' && timeline.chunks.length > 0) {
    const pruneBefore = currentAudioTime - 1.5;
    if (timeline.chunks[0].endAt < pruneBefore) {
      timeline.chunks = timeline.chunks.filter((c) => c.endAt >= pruneBefore);
    }
  }

  const samples = buffer.getChannelData(0);
  const sr = buffer.sampleRate || 24000;
  const hopSec = 0.01; // 10ms frame resolution (100Hz)
  const hopSamples = Math.max(64, Math.round(sr * hopSec));
  const frameCount = Math.max(1, Math.ceil(samples.length / hopSamples));

  const rawVoiced = new Float32Array(frameCount);
  const rawRmsArr = new Float32Array(frameCount);
  const rawLowArr = new Float32Array(frameCount);
  const rawMidArr = new Float32Array(frameCount);
  const rawHighArr = new Float32Array(frameCount);
  const rawZcrArr = new Float32Array(frameCount);

  // Two lightweight 1-pole IIR splitters: ~850Hz (low/F1) and ~2550Hz (mid/F2 vs high/sibilant)
  // Carry filter state across contiguous streamed chunks so chunk boundaries never produce acoustic dips
  const aLow = 1 - Math.exp((-2 * Math.PI * 850) / sr);
  const aMid = 1 - Math.exp((-2 * Math.PI * 2550) / sr);
  const prevChunk = timeline.chunks.length > 0 ? timeline.chunks[timeline.chunks.length - 1] : null;
  const isContiguousChunk = Boolean(prevChunk && Math.abs(startAt - prevChunk.endAt) < 0.04);
  let lpLow = isContiguousChunk ? timeline.lpLow : 0;
  let lpMid = isContiguousChunk ? timeline.lpMid : 0;
  let prevS = isContiguousChunk ? timeline.prevS : (samples[0] ?? 0);

  let chunkPeakVoiced = 0;
  let chunkPeakRms = 0;

  for (let f = 0; f < frameCount; f++) {
    const i0 = f * hopSamples;
    const i1 = Math.min(samples.length, i0 + hopSamples);
    const n = Math.max(1, i1 - i0);

    let sumSq = 0;
    let sumLowSq = 0;
    let sumMidSq = 0;
    let sumHighSq = 0;
    let zc = 0;

    for (let i = i0; i < i1; i++) {
      const s = samples[i];
      lpLow += aLow * (s - lpLow);
      lpMid += aMid * (s - lpMid);
      const midBand = lpMid - lpLow;
      const highBand = s - lpMid;

      sumSq += s * s;
      sumLowSq += lpLow * lpLow;
      sumMidSq += midBand * midBand;
      sumHighSq += highBand * highBand;

      if ((s >= 0 && prevS < 0) || (s < 0 && prevS >= 0)) {
        zc++;
      }
      prevS = s;
    }

    const rms = Math.sqrt(sumSq / n);
    const eLow = Math.sqrt(sumLowSq / n);
    const eMid = Math.sqrt(sumMidSq / n);
    const eHigh = Math.sqrt(sumHighSq / n);
    const zcr = zc / n;

    // Voiced vowel nucleus energy: emphasizes F1/F2 vocal resonance while rejecting unvoiced hiss (s/sh/f/t)
    const fricativePenalty = eHigh * 0.65 + Math.max(0, zcr - 0.22) * rms * 1.45;
    const voicedVal = Math.max(0, eLow * 0.86 + eMid * 0.48 - fricativePenalty);

    rawRmsArr[f] = rms;
    rawLowArr[f] = eLow;
    rawMidArr[f] = eMid;
    rawHighArr[f] = eHigh;
    rawZcrArr[f] = zcr;
    rawVoiced[f] = voicedVal;

    if (voicedVal > chunkPeakVoiced) chunkPeakVoiced = voicedVal;
    if (rms > chunkPeakRms) chunkPeakRms = rms;
  }

  timeline.lpLow = lpLow;
  timeline.lpMid = lpMid;
  timeline.prevS = prevS;

  // Smooth adaptive peak so both loud stressed words and normal conversational words articulate naturally
  if (chunkPeakVoiced > timeline.runningPeak) {
    timeline.runningPeak = Math.min(0.42, timeline.runningPeak * 0.45 + chunkPeakVoiced * 0.55);
  } else if (chunkPeakVoiced > 0.025) {
    timeline.runningPeak = Math.max(0.08, timeline.runningPeak * 0.88 + chunkPeakVoiced * 0.12);
  }
  const refPeak = Math.max(0.11, timeline.runningPeak * 0.88);
  const rmsPeak = Math.max(0.10, chunkPeakRms, refPeak);
  const logDenom = Math.log1p(refPeak * 26);

  const voiced = new Float32Array(frameCount);
  const rms = new Float32Array(frameCount);
  const sibilance = new Float32Array(frameCount);
  const roundness = new Float32Array(frameCount);
  const spread = new Float32Array(frameCount);
  const brightness = new Float32Array(frameCount);
  const onset = new Float32Array(frameCount);

  // Precompute perceptual log loudness + continuous prefix sum across contiguous streamed chunks
  // so short streaming chunks (~100-200ms) never lose valley contrast at chunk boundaries!
  const carryTail = isContiguousChunk ? timeline.prevLogTail : [];
  const carryLen = carryTail.length;
  const logVArr = new Float32Array(frameCount);
  const logPrefix = new Float32Array(carryLen + frameCount + 1);
  for (let i = 0; i < carryLen; i++) {
    logPrefix[i + 1] = logPrefix[i] + carryTail[i];
  }
  for (let f = 0; f < frameCount; f++) {
    const lv = clamp01(Math.log1p(rawVoiced[f] * 26) / logDenom);
    logVArr[f] = lv;
    logPrefix[carryLen + f + 1] = logPrefix[carryLen + f] + lv;
  }
  const nextTailLen = Math.min(6, frameCount);
  const nextTail: number[] = [];
  for (let i = frameCount - nextTailLen; i < frameCount; i++) {
    nextTail.push(logVArr[i]);
  }
  timeline.prevLogTail = nextTail;

  let chunkLastAudibleFrame = -1;

  // Perceptual log/dB loudness compression + local ±60ms valley contrast for crisp vowel/consonant separation
  for (let f = 0; f < frameCount; f++) {
    const r = rawRmsArr[f];
    const vRaw = rawVoiced[f];
    const eL = rawLowArr[f];
    const eM = rawMidArr[f];
    const eH = rawHighArr[f];
    const bandSum = eL + eM + eH + 1e-5;
    const highShare = eH / bandSum;

    const sib =
      r > 0.0055
        ? clamp01((highShare - 0.20) * 2.4 + Math.max(0, rawZcrArr[f] - 0.19) * 2.5)
        : 0;

    if (r > 0.0085) {
      chunkLastAudibleFrame = f;
    }

    // Clean silence gate: snaps lips shut on true pauses while keeping soft unstressed syllables alive
    if (r < 0.007 || vRaw < 0.008) {
      voiced[f] = 0;
      rms[f] = r > 0.0055 ? clamp01(r / rmsPeak) : 0;
      sibilance[f] = sib;
      roundness[f] = 0;
      spread[f] = 0;
      brightness[f] = sib * 0.5;
      continue;
    }

    const logV = logVArr[f];
    const idx = carryLen + f;
    const wStart = idx > 6 ? idx - 6 : 0;
    const wEnd = idx + 6 < carryLen + frameCount ? idx + 6 : carryLen + frameCount - 1;
    const localLogAvg = (logPrefix[wEnd + 1] - logPrefix[wStart]) / (wEnd - wStart + 1);

    // Balanced syllable-valley contrast: closes cleanly on bilabials/pauses without erasing soft Portuguese syllables
    const dipDelta = logV - localLogAvg;
    const rawValley = clamp01(logV + dipDelta * 0.44 - 0.075) / 0.925;
    const valleyShaped = rawValley < 0.055 ? 0 : rawValley;

    // Spectral tilt M/L calibrated directly to 24kHz Gemini PT-BR voice:
    // O/U vowels sit around M/L ≈ 0.14..0.24, A ≈ 0.25..0.33, E/I ≈ 0.30..0.48
    const mlRatio = eM / (eL + 1e-4);
    const rnd = clamp01((0.255 - mlRatio) / 0.125) * (1 - sib * 0.80);
    const spr = clamp01((mlRatio - 0.255) / 0.155);
    const brt = clamp01((eM + eH * 0.85) / (eL + eM + 0.01));

    // Gentle single-stage sibilance shaping (Face.tsx no longer double-crushes sibilants!)
    voiced[f] = clamp01(valleyShaped) * (1 - sib * 0.48);
    rms[f] = clamp01(r / rmsPeak);
    sibilance[f] = sib;
    roundness[f] = rnd;
    spread[f] = spr;
    brightness[f] = brt;
  }

  if (chunkLastAudibleFrame >= 0) {
    const audibleEnd = startAt + (chunkLastAudibleFrame + 1) * hopSec;
    if (audibleEnd > timeline.lastAudibleEndAt) {
      timeline.lastAudibleEndAt = audibleEnd;
    }
  }

  // Positive syllable onset derivative (crisp jaw drop on fresh vowel attacks)
  for (let f = 1; f < frameCount; f++) {
    const diff = voiced[f] - voiced[f - 1];
    onset[f] = diff > 0.028 ? clamp01(diff * 2.5) : 0;
  }

  timeline.chunks.push({
    startAt,
    endAt: startAt + buffer.duration,
    hopSec,
    frameCount,
    voiced,
    rms,
    sibilance,
    roundness,
    spread,
    brightness,
    onset,
  });
}

export function clearAudioLipSyncTimeline(analyser: AnalyserNode | null): void {
  if (!analyser) return;
  lipSyncTimelines.delete(analyser);
  syntheticVoiceTrackers.delete(analyser);
}

function classifyPhonemeChar(ch: string): {
  open: number;
  round: number;
  spread: number;
  sibilant: number;
  closed: boolean;
} {
  const c = ch.toLowerCase();
  if ('aáàâã'.includes(c)) return { open: 0.96, round: 0.14, spread: 0.25, sibilant: 0.04, closed: false };
  if ('oóòôõuúùû'.includes(c)) return { open: 0.78, round: 0.92, spread: 0.05, sibilant: 0.04, closed: false };
  if ('eéèêiíìîy'.includes(c)) return { open: 0.66, round: 0.08, spread: 0.88, sibilant: 0.08, closed: false };
  if ('szxç'.includes(c)) return { open: 0.22, round: 0.10, spread: 0.55, sibilant: 0.92, closed: false };
  if ('pbmfv'.includes(c)) return { open: 0.0, round: 0.12, spread: 0.10, sibilant: 0.12, closed: true };
  if (/[a-zç]/.test(c)) return { open: 0.30, round: 0.20, spread: 0.30, sibilant: 0.22, closed: false };
  return { open: 0.0, round: 0, spread: 0, sibilant: 0, closed: true };
}

/**
 * Returns real-time phoneme-driven lip-sync parameters whenever an AnalyserNode's
 * speaker is using the emergency browser speechSynthesis fallback (which bypasses Web Audio).
 */
export function getSyntheticSpeechSample(analyser: AnalyserNode | null): SynchronizedLipSyncSample | null {
  if (!analyser) return null;
  const tr = syntheticVoiceTrackers.get(analyser);
  if (!tr) return null;

  const now = performance.now();
  const elapsedFromBoundary = Math.max(0, now - tr.lastBoundaryAt);

  const activeWord = tr.wordText;
  let localT = 0;

  if (activeWord.length > 0 && elapsedFromBoundary < Math.max(680, tr.wordDurationMs * 1.45)) {
    localT = Math.min(0.999, elapsedFromBoundary / Math.max(120, tr.wordDurationMs));
  } else {
    const charsPerSec = 15.2 * tr.rate;
    const totalElapsedSec = Math.max(0, (now - tr.startedAt) / 1000);
    const charPos = Math.floor(totalElapsedSec * charsPerSec);
    if (charPos >= tr.text.length) {
      return {
        active: true,
        voicedEnergy: 0,
        rawRms: 0,
        sibilance: 0,
        roundness: 0,
        spread: 0,
        brightness: 0,
        onset: 0,
        intensity: 0,
      };
    }
    const ch = tr.text[charPos] || ' ';
    const ph = classifyPhonemeChar(ch);
    const syllPhase = (totalElapsedSec * 6.8 * tr.rate) % 1;
    const syllEnv = ph.closed ? 0 : Math.pow(Math.sin(Math.PI * syllPhase), 1.15);
    const ve = ph.open * syllEnv;
    return {
      active: true,
      voicedEnergy: ve,
      rawRms: ve,
      sibilance: ph.sibilant,
      roundness: ph.round,
      spread: ph.spread,
      brightness: ph.spread * 0.65 + ph.sibilant * 0.35,
      onset: syllPhase < 0.25 && !ph.closed ? ve * 0.5 : 0,
      intensity: ve,
    };
  }

  const charIdx = Math.min(activeWord.length - 1, Math.floor(localT * activeWord.length));
  const ph = classifyPhonemeChar(activeWord[charIdx] || ' ');
  const syllCount = Math.max(1, Math.round(activeWord.length / 2.6));
  const syllPhase = (localT * syllCount) % 1;
  const syllPulse = ph.closed ? 0 : Math.pow(Math.sin(Math.PI * syllPhase), 1.05);
  const wordFade = localT > 0.86 ? (1 - localT) / 0.14 : 1;
  const energy = clamp01(ph.open * syllPulse * wordFade);

  return {
    active: true,
    voicedEnergy: energy,
    rawRms: energy,
    sibilance: ph.sibilant,
    roundness: ph.round,
    spread: ph.spread,
    brightness: ph.spread * 0.65 + ph.sibilant * 0.35,
    onset: syllPhase < 0.25 && !ph.closed ? energy * 0.5 : 0,
    intensity: energy,
  };
}

/**
 * Primary speaker-clock-locked lip-sync sampler used by Face.tsx at 60fps.
 * Reads directly from the precomputed 10ms PCM feature table at the EXACT DAC speaker time
 * (compensating Chrome/OS/Bluetooth output latency), and prunes ONLY already-played chunks.
 */
export function getSynchronizedLipSyncSample(
  analyser: AnalyserNode | null,
  audioCtx: AudioContext | null
): SynchronizedLipSyncSample | null {
  if (!analyser) return null;

  const timeline = lipSyncTimelines.get(analyser);
  if (timeline && timeline.chunks.length > 0 && audioCtx && audioCtx.state !== 'closed') {
    // +20ms (~1.2 frames at 60fps) visual-commit lead to absorb React state -> SVG paint latency cleanly
    const rawSpeakerTime = getSpeakerOutputTime(audioCtx) + 0.020;
    const speakerTime =
      rawSpeakerTime >= timeline.lastSampledTime - 0.04
        ? Math.max(timeline.lastSampledTime, rawSpeakerTime)
        : rawSpeakerTime;
    timeline.lastSampledTime = speakerTime;

    // Prune ONLY chunks that already finished playing out of the speakers > 1s ago
    while (timeline.chunks.length > 1 && timeline.chunks[0].endAt < speakerTime - 1.0) {
      timeline.chunks.shift();
    }

    // Find the active chunk containing speakerTime (±4ms tolerance prevents any 1-frame mouth snap-shut between chunks)
    let matched: PrecomputedLipChunk | null = null;
    for (let i = 0; i < timeline.chunks.length; i++) {
      const ch = timeline.chunks[i];
      if (speakerTime >= ch.startAt - 0.004 && speakerTime <= ch.endAt + 0.004) {
        matched = ch;
        break;
      }
      if (ch.startAt - 0.004 > speakerTime) break;
    }

    if (matched) {
      const fFloat = (speakerTime - matched.startAt) / matched.hopSec;
      const f0 = Math.max(0, Math.min(matched.frameCount - 1, Math.floor(fFloat)));
      const f1 = Math.min(matched.frameCount - 1, f0 + 1);
      const t = Math.max(0, Math.min(1, fFloat - f0));

      const ve = matched.voiced[f0] + (matched.voiced[f1] - matched.voiced[f0]) * t;
      const rm = matched.rms[f0] + (matched.rms[f1] - matched.rms[f0]) * t;
      const on = Math.max(matched.onset[f0], matched.onset[f1] * t);

      return {
        active: true,
        voicedEnergy: ve,
        rawRms: rm,
        sibilance: matched.sibilance[f0] + (matched.sibilance[f1] - matched.sibilance[f0]) * t,
        roundness: matched.roundness[f0] + (matched.roundness[f1] - matched.roundness[f0]) * t,
        spread: matched.spread[f0] + (matched.spread[f1] - matched.spread[f0]) * t,
        brightness: matched.brightness[f0] + (matched.brightness[f1] - matched.brightness[f0]) * t,
        onset: on,
        intensity: clamp01(rm * 0.55 + ve * 0.35 + on * 0.40),
      };
    }

    // If audio is scheduled slightly in the future (waiting for DAC output buffer to flush), keep lips cleanly closed
    const lastChunk = timeline.chunks[timeline.chunks.length - 1];
    if (speakerTime < lastChunk.endAt + 0.12) {
      return {
        active: true,
        voicedEnergy: 0,
        rawRms: 0,
        sibilance: 0,
        roundness: 0,
        spread: 0,
        brightness: 0,
        onset: 0,
        intensity: 0,
      };
    }

    // All scheduled chunks finished playing out of speakers
    lipSyncTimelines.delete(analyser);
  }

  return getSyntheticSpeechSample(analyser);
}

export function speakBrowserFallback(
  text: string,
  voiceHint: string,
  signal?: AbortSignal,
  onStart?: () => void,
  analyser?: AnalyserNode,
  language: 'pt-BR' | 'en-US' = 'pt-BR'
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    if (signal?.aborted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve(false);
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const isEnglish = language === 'en-US';
      utter.lang = isEnglish ? 'en-US' : 'pt-BR';
      utter.rate = isEnglish ? 1.02 : 1.04;
      const isMaleHint = ['Puck', 'Charon', 'Fenrir', 'Orus', 'Algenib', 'Schedar'].includes(voiceHint);
      utter.pitch = isMaleHint ? 0.92 : 1.06;

      const voices = window.speechSynthesis.getVoices();
      const langPrefix = isEnglish ? 'en' : 'pt';
      const matchingVoices = voices.filter((v) => v.lang.toLowerCase().startsWith(langPrefix));
      if (matchingVoices.length > 0) {
        utter.voice =
          matchingVoices.find((v) =>
            isEnglish
              ? isMaleHint
                ? /david|mark|alex|daniel|google us english|male/i.test(v.name)
                : /samantha|aria|zira|victoria|google us english|female/i.test(v.name)
              : isMaleHint
                ? /daniel|felipe|ricardo|antonio|male/i.test(v.name)
                : /luciana|maria|francisca|google português|female/i.test(v.name)
          ) || matchingVoices[0];
      }

      let done = false;
      const clearTracker = () => {
        if (analyser) syntheticVoiceTrackers.delete(analyser);
      };
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTracker();
        clearTimeout(safetyTimer);
        signal?.removeEventListener('abort', onAbort);
        resolve(ok);
      };
      const onAbort = () => {
        clearTracker();
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        finish(false);
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      const maxMs = Math.max(8000, Math.min(45000, text.length * 110));
      const safetyTimer = setTimeout(() => finish(true), maxMs);

      utter.onstart = () => {
        const now = performance.now();
        if (analyser) {
          lipSyncTimelines.delete(analyser);
          const firstWord = (text.trim().split(/\s+/)[0] || '').slice(0, 24);
          syntheticVoiceTrackers.set(analyser, {
            text,
            startedAt: now,
            rate: utter.rate,
            lastBoundaryAt: now,
            wordText: firstWord,
            wordDurationMs: Math.max(150, Math.min(520, firstWord.length * 62)),
          });
        }
        onStart?.();
      };
      utter.onboundary = (evt) => {
        if (!analyser) return;
        const tr = syntheticVoiceTrackers.get(analyser);
        if (!tr) return;
        const idx = typeof evt.charIndex === 'number' ? evt.charIndex : 0;
        const rest = text.slice(idx);
        const wordMatch = rest.match(/^[^\s.,!?;:]+/);
        const nextWord = wordMatch ? wordMatch[0] : '';
        tr.lastBoundaryAt = performance.now();
        tr.wordText = nextWord;
        tr.wordDurationMs = Math.max(130, Math.min(540, Math.max(2, nextWord.length) * 60));
      };
      utter.onend = () => finish(true);
      utter.onerror = () => finish(false);
      window.speechSynthesis.speak(utter);
    } catch {
      if (analyser) syntheticVoiceTrackers.delete(analyser);
      resolve(false);
    }
  });
}

export function playStreamingGeminiVoice(options: StreamVoiceOptions): StreamVoiceHandle {
  const { text, voice, style, language = 'pt-BR', audioCtx, analyser, signal, onAudioStart } = options;
  const activeSources = new Set<AudioBufferSourceNode>();
  const startTimers: ReturnType<typeof setTimeout>[] = [];
  const internalCtrl = new AbortController();
  let stopped = false;
  let prebufferFlushTimer: ReturnType<typeof setTimeout> | null = null;
  let unregisterContextStopper: (() => void) | null = null;

  const stopAllSources = () => {
    for (const src of activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    activeSources.clear();
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (prebufferFlushTimer) {
      clearTimeout(prebufferFlushTimer);
      prebufferFlushTimer = null;
    }
    if (unregisterContextStopper) {
      unregisterContextStopper();
      unregisterContextStopper = null;
    }
    internalCtrl.abort();
    clearAudioLipSyncTimeline(analyser);
    for (const t of startTimers) clearTimeout(t);
    startTimers.length = 0;
    stopAllSources();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  };

  // Enforce strict single-speaker exclusivity on this AudioContext before scheduling anything
  stopAllAudioOnContext(audioCtx);
  unregisterContextStopper = registerContextStopper(audioCtx, stop);

  if (signal) {
    if (signal.aborted) {
      stop();
    } else {
      signal.addEventListener('abort', stop, { once: true });
    }
  }

  const finished = (async (): Promise<boolean> => {
    if (stopped) return false;

    if (audioCtx.state === 'suspended') {
      await Promise.race([
        audioCtx.resume().catch(() => {}),
        new Promise((r) => setTimeout(r, 800)),
      ]);
    }
    if (stopped) return false;

    clearAudioLipSyncTimeline(analyser);

    let started = false;
    let hasAudibleStart = false;
    let scheduledEndTime = 0;
    let receivedAnyChunk = false;

    // Coalesce tiny incoming PCM frames into solid blocks (160ms initial prebuffer + per-tick batching)
    // to eliminate Cloud Run/TLS micro-stutters and prevent scheduling dozens of tiny AudioBufferSourceNodes
    let pendingPcmParts: Int16Array[] = [];
    let pendingPcmSamples = 0;
    let pendingSampleRate = 24000;

    const notifyAudioStartAt = (startAt: number) => {
      if (started || stopped) return;
      started = true;
      syntheticVoiceTrackers.delete(analyser);
      const speakerNow = getSpeakerOutputTime(audioCtx);
      // Wake React/Face into 60fps SPEAKING mode ~30ms before sample 0 hits the DAC so the first syllable never lags
      const delayMs = Math.max(0, Math.min(220, Math.round((startAt - speakerNow - 0.030) * 1000)));
      if (delayMs <= 10) {
        onAudioStart?.();
      } else {
        startTimers.push(
          setTimeout(() => {
            if (!stopped) onAudioStart?.();
          }, delayMs)
        );
      }
    };

    const flushPendingPcm = () => {
      if (prebufferFlushTimer) {
        clearTimeout(prebufferFlushTimer);
        prebufferFlushTimer = null;
      }
      if (stopped || audioCtx.state === 'closed' || pendingPcmSamples < 16) {
        pendingPcmParts = [];
        pendingPcmSamples = 0;
        return;
      }
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }

      const float32 = new Float32Array(pendingPcmSamples);
      let offset = 0;
      for (const part of pendingPcmParts) {
        for (let i = 0; i < part.length; i++) {
          float32[offset + i] = part[i] / 32768;
        }
        offset += part.length;
      }
      pendingPcmParts = [];
      pendingPcmSamples = 0;

      const buf = audioCtx.createBuffer(1, float32.length, pendingSampleRate);
      buf.copyToChannel(float32, 0);

      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(analyser);
      activeSources.add(src);
      src.onended = () => {
        activeSources.delete(src);
      };

      const now = audioCtx.currentTime;
      // Opening block already prebuffered ~160ms of audio, so 60ms DAC cushion gives instant start + zero mid-sentence underruns
      const startAt =
        scheduledEndTime === 0
          ? now + 0.060
          : scheduledEndTime >= now + 0.004
            ? scheduledEndTime
            : now + 0.032;
      registerAudioLipSyncBuffer(analyser, buf, startAt, now);
      src.start(startAt);
      scheduledEndTime = startAt + buf.duration;
      receivedAnyChunk = true;
      notifyAudioStartAt(startAt);
    };

    const enqueuePcmChunk = (pcmBase64: string, sampleRate = 24000) => {
      if (stopped || audioCtx.state === 'closed') return;
      const int16 = decodeBase64ToInt16(pcmBase64);
      if (int16.length < 16) return;

      let slice = int16;
      if (!hasAudibleStart) {
        // Trim pure leading digital silence so the reporter never opens mouth/caption and stares silently
        let firstAudible = -1;
        const intThresh = 180; // ~0.0055 normalized
        for (let i = 0; i < int16.length; i++) {
          if (int16[i] > intThresh || int16[i] < -intThresh) {
            firstAudible = i;
            break;
          }
        }
        if (firstAudible === -1) {
          return;
        }
        hasAudibleStart = true;
        const preRollSamples = Math.round(sampleRate * 0.016);
        const startOffset = Math.max(0, firstAudible - preRollSamples);
        slice = startOffset > 0 ? int16.subarray(startOffset) : int16;
      }

      if (slice.length < 16) return;
      pendingSampleRate = sampleRate;
      pendingPcmParts.push(slice);
      pendingPcmSamples += slice.length;

      // Before first playback starts, coalesce up to 160ms (or 180ms max wait) for stutter-free opening
      if (scheduledEndTime === 0) {
        const minOpeningSamples = Math.round(sampleRate * 0.16);
        if (pendingPcmSamples >= minOpeningSamples) {
          flushPendingPcm();
        } else if (!prebufferFlushTimer) {
          prebufferFlushTimer = setTimeout(() => {
            flushPendingPcm();
          }, 180);
        }
      }
    };

    const scheduleWavBase64 = async (wavBase64: string): Promise<boolean> => {
      if (stopped || audioCtx.state === 'closed') return false;
      if (audioCtx.state === 'suspended') {
        await Promise.race([
          audioCtx.resume().catch(() => {}),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (stopped) return false;
      const arr = base64ToArrayBuffer(wavBase64);
      const rawDecoded = await audioCtx.decodeAudioData(arr.slice(0));
      if (stopped || rawDecoded.duration < 0.08) return false;
      const decoded = trimAudioBufferSilence(audioCtx, rawDecoded);
      const src = audioCtx.createBufferSource();
      src.buffer = decoded;
      src.connect(analyser);
      activeSources.add(src);
      src.onended = () => {
        activeSources.delete(src);
      };
      const now = audioCtx.currentTime;
      const startAt =
        scheduledEndTime === 0 ? now + 0.045 : Math.max(now + 0.014, scheduledEndTime);
      registerAudioLipSyncBuffer(analyser, decoded, startAt, now);
      src.start(startAt);
      scheduledEndTime = startAt + decoded.duration;
      hasAudibleStart = true;
      receivedAnyChunk = true;
      notifyAudioStartAt(startAt);
      return true;
    };

    // 1. Primary path: Progressive real-time PCM streaming from POST /api/tts/stream (with 9s first-chunk watchdog)
    try {
      const streamCtrl = new AbortController();
      const onParentStop = () => streamCtrl.abort();
      internalCtrl.signal.addEventListener('abort', onParentStop, { once: true });
      let firstChunkWatchdog: ReturnType<typeof setTimeout> | null = setTimeout(() => {
        if (!receivedAnyChunk && !hasAudibleStart) streamCtrl.abort();
      }, 9000);

      try {
        const res = await fetch('/api/tts/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: streamCtrl.signal,
          body: JSON.stringify({ text, voice, style, language }),
        });

        if (res.ok && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (!stopped) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            let nlIdx = buffer.indexOf('\n');
            while (nlIdx >= 0) {
              const line = buffer.slice(0, nlIdx).trim();
              buffer = buffer.slice(nlIdx + 1);
              if (line) {
                try {
                  const evt = JSON.parse(line) as {
                    audio?: string;
                    wav?: string;
                    sampleRate?: number;
                    done?: boolean;
                    error?: string;
                  };
                  if (evt.audio) {
                    enqueuePcmChunk(evt.audio, evt.sampleRate || 24000);
                    if ((receivedAnyChunk || hasAudibleStart) && firstChunkWatchdog) {
                      clearTimeout(firstChunkWatchdog);
                      firstChunkWatchdog = null;
                    }
                  } else if (evt.wav) {
                    await scheduleWavBase64(evt.wav);
                    if (receivedAnyChunk && firstChunkWatchdog) {
                      clearTimeout(firstChunkWatchdog);
                      firstChunkWatchdog = null;
                    }
                  }
                } catch {
                  // ignore malformed chunk line
                }
              }
              nlIdx = buffer.indexOf('\n');
            }

            // Once playback has started, flush all PCM chunks parsed in this read tick as a single merged AudioBuffer
            if (scheduledEndTime > 0 && pendingPcmSamples >= 16) {
              flushPendingPcm();
            }
          }

          // Flush any remaining trailing PCM samples right as the stream closes
          if (!stopped && pendingPcmSamples >= 16) {
            flushPendingPcm();
          }
        }
      } finally {
        if (firstChunkWatchdog) clearTimeout(firstChunkWatchdog);
        if (prebufferFlushTimer) {
          clearTimeout(prebufferFlushTimer);
          prebufferFlushTimer = null;
        }
        internalCtrl.signal.removeEventListener('abort', onParentStop);
      }
    } catch {
      // Fall through to buffered /api/tts if stream aborted/failed before first chunk
    }

    // 2. Fallback path: Buffered /api/tts if stream produced zero audio chunks
    if (!receivedAnyChunk && !stopped) {
      stopAllSources();
      clearAudioLipSyncTimeline(analyser);
      try {
        const fallbackCtrl = new AbortController();
        const onStop = () => fallbackCtrl.abort();
        internalCtrl.signal.addEventListener('abort', onStop, { once: true });
        const timer = setTimeout(() => fallbackCtrl.abort(), 22000);
        try {
          const res = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: fallbackCtrl.signal,
            body: JSON.stringify({ text, voice, style, language }),
          });
          if (res.ok && !stopped) {
            const data = await res.json();
            if (data.audioBase64) {
              await scheduleWavBase64(data.audioBase64);
            }
          }
        } finally {
          clearTimeout(timer);
          internalCtrl.signal.removeEventListener('abort', onStop);
        }
      } catch {
        // Fall through to browser speechSynthesis emergency fallback
      }
    }

    // Wait cleanly until the last audible syllable finishes exiting the speakers, then HARD-STOP any remaining silent tail sources
    // so zero audio can EVER bleed or overlap into the next reporter's turn!
    if (receivedAnyChunk) {
      const audibleEnd = getLipSyncLastAudibleEndTime(analyser);
      const effectiveEndTime =
        audibleEnd !== null
          ? Math.min(scheduledEndTime, audibleEnd + 0.055)
          : scheduledEndTime;
      const initialRemainingMs = Math.max(120, (effectiveEndTime - getSpeakerOutputTime(audioCtx)) * 1000);
      const wallDeadline = Date.now() + Math.min(36000, initialRemainingMs + 2200);
      while (!stopped && audioCtx.state !== 'closed') {
        if (audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => {});
        }
        const speakerNow = getSpeakerOutputTime(audioCtx);
        const remainingMs = (effectiveEndTime - speakerNow) * 1000;
        if (
          remainingMs <= 16 ||
          (activeSources.size === 0 && remainingMs <= 40) ||
          Date.now() > wallDeadline
        ) {
          break;
        }
        await new Promise((r) => setTimeout(r, Math.min(75, Math.max(16, remainingMs))));
      }
      // CRITICAL: Hard-stop & disconnect any remaining trailing AudioBufferSourceNodes before handing off to the next speaker!
      stopAllSources();
      clearAudioLipSyncTimeline(analyser);
      if (unregisterContextStopper) {
        unregisterContextStopper();
        unregisterContextStopper = null;
      }
      if (signal) signal.removeEventListener('abort', stop);
      return !stopped;
    }

    // 3. Emergency zero-silence fallback: Web Speech API in active language with synced phoneme lip-sync
    if (!stopped) {
      stopAllSources();
      clearAudioLipSyncTimeline(analyser);
      const ok = await speakBrowserFallback(text, voice, internalCtrl.signal, onAudioStart, analyser, language);
      if (unregisterContextStopper) {
        unregisterContextStopper();
        unregisterContextStopper = null;
      }
      if (signal) signal.removeEventListener('abort', stop);
      return ok;
    }

    if (unregisterContextStopper) {
      unregisterContextStopper();
      unregisterContextStopper = null;
    }
    if (signal) signal.removeEventListener('abort', stop);
    return false;
  })();

  return { finished, stop };
}
