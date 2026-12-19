export const encode = (bytes: Uint8Array): string => {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
};

export const decode = (base64: string): Uint8Array => {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
};

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Resamples Float32 mono audio to targetSampleRate (16kHz for Gemini Live API)
 * and converts to 16-bit signed little-endian PCM bytes.
 */
export const float32ToPcm16Bytes = (
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000
): Uint8Array => {
  let samples = input;

  if (inputSampleRate !== targetSampleRate) {
    const ratio = inputSampleRate / targetSampleRate;
    const newLength = Math.max(1, Math.round(input.length / ratio));
    const resampled = new Float32Array(newLength);
    const maxIdx = input.length - 1;
    for (let i = 0; i < newLength; i++) {
      const pos = i * ratio;
      const idx = pos | 0;
      const frac = pos - idx;
      const s0 = input[idx] ?? 0;
      const s1 = input[idx < maxIdx ? idx + 1 : maxIdx] ?? s0;
      resampled[i] = s0 + (s1 - s0) * frac;
    }
    samples = resampled;
  }

  const len = samples.length;
  if (IS_LITTLE_ENDIAN) {
    const pcm16 = new Int16Array(len);
    for (let i = 0; i < len; i++) {
      const s = samples[i];
      const clamped = s < -1 ? -1 : s > 1 ? 1 : s;
      pcm16[i] = clamped < 0 ? (clamped * 0x8000) | 0 : (clamped * 0x7fff) | 0;
    }
    return new Uint8Array(pcm16.buffer);
  }

  const buffer = new ArrayBuffer(len * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < len; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return new Uint8Array(buffer);
};

/**
 * Decodes raw 16-bit signed little-endian PCM bytes (24kHz from Gemini Live API)
 * into a Web Audio AudioBuffer.
 */
export const decodeAudioData = (
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate = 24000,
  numChannels = 1
): AudioBuffer => {
  const sampleCount = data.byteLength >> 1;
  const frameCount = Math.max(1, Math.floor(sampleCount / numChannels));
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  if (IS_LITTLE_ENDIAN && numChannels === 1 && (data.byteOffset & 1) === 0) {
    const pcm16 = new Int16Array(data.buffer, data.byteOffset, sampleCount);
    const channelData = buffer.getChannelData(0);
    const inv32768 = 1 / 32768.0;
    const count = Math.min(frameCount, pcm16.length);
    for (let i = 0; i < count; i++) {
      channelData[i] = pcm16[i] * inv32768;
    }
    return buffer;
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      const byteOffset = (i * numChannels + channel) * 2;
      if (byteOffset + 1 < data.byteLength) {
        channelData[i] = view.getInt16(byteOffset, true) / 32768.0;
      }
    }
  }
  return buffer;
};

export const lerp = (a: number, b: number, t: number) => a * (1 - t) + b * t;

export const blobToBase64 = (blob: Blob): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const base64Data = dataUrl.split(',')[1];
      if (base64Data !== undefined) {
        resolve(base64Data);
      } else {
        reject(new Error('Invalid data URL format.'));
      }
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};
