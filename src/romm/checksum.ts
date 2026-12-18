import type { PlatformId } from './types';

export interface RomFileAnalysis {
  readonly fileName: string;
  readonly fileKind: 'rom' | 'save' | 'archive' | 'other';
  readonly sizeBytes: number;
  readonly sizeFormatted: string;
  readonly crc32: string;
  readonly sha256: string;
  readonly matchesExpectedCrc32: boolean | null;
  readonly matchesExpectedSha256: boolean | null;
  readonly inferredPlatform: PlatformId | null;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32Hex(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).toUpperCase().padStart(8, '0');
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

// Pure-TS FIPS 180-4 SHA-256 fallback used only when Web Crypto SubtleCrypto is unavailable.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function fallbackSha256Hex(bytes: Uint8Array): string {
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, '0'))
    .join('');
}

export async function computeSha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const bufferCopy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(bufferCopy).set(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bufferCopy);
    return bytesToHex(new Uint8Array(digest));
  }
  return fallbackSha256Hex(bytes);
}

export function classifyRomFile(fileName: string): {
  readonly fileKind: RomFileAnalysis['fileKind'];
  readonly inferredPlatform: PlatformId | null;
} {
  const lower = fileName.trim().toLowerCase();
  const extMatch = lower.match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  if (['sav', 'srm', 'mcr', 'eep', 'fla', 'state', 'st0', 'st1'].includes(ext)) {
    return { fileKind: 'save', inferredPlatform: null };
  }
  if (['sfc', 'smc'].includes(ext)) return { fileKind: 'rom', inferredPlatform: 'snes' };
  if (ext === 'gba') return { fileKind: 'rom', inferredPlatform: 'gba' };
  if (['z64', 'n64', 'v64'].includes(ext)) return { fileKind: 'rom', inferredPlatform: 'n64' };
  if (['gdi', 'cdi'].includes(ext)) return { fileKind: 'rom', inferredPlatform: 'dreamcast' };
  if (['bin', 'cue', 'iso', 'chd', 'pbp', 'rom'].includes(ext)) {
    return { fileKind: 'rom', inferredPlatform: null };
  }
  if (['zip', '7z'].includes(ext)) {
    return { fileKind: 'archive', inferredPlatform: 'arcade' };
  }
  return { fileKind: 'other', inferredPlatform: null };
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export async function analyzeRomBuffer(
  fileName: string,
  data: ArrayBuffer | Uint8Array,
  expected?: { readonly crc32?: string; readonly sha256?: string },
): Promise<RomFileAnalysis> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const crc32 = computeCrc32Hex(bytes);
  const sha256 = await computeSha256Hex(bytes);
  const { fileKind, inferredPlatform } = classifyRomFile(fileName);

  const normalizedExpectedCrc = expected?.crc32?.trim().toUpperCase() ?? '';
  const normalizedExpectedSha256 = expected?.sha256?.trim().toLowerCase() ?? '';

  return {
    fileName,
    fileKind,
    sizeBytes: bytes.byteLength,
    sizeFormatted: formatByteSize(bytes.byteLength),
    crc32,
    sha256,
    matchesExpectedCrc32: normalizedExpectedCrc ? crc32 === normalizedExpectedCrc : null,
    matchesExpectedSha256: normalizedExpectedSha256 ? sha256 === normalizedExpectedSha256 : null,
    inferredPlatform,
  };
}

export async function analyzeRomFile(
  file: File,
  expected?: { readonly crc32?: string; readonly sha256?: string },
): Promise<RomFileAnalysis> {
  let buffer: ArrayBuffer;
  if (typeof file.arrayBuffer === 'function') {
    buffer = await file.arrayBuffer();
  } else {
    buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
      reader.readAsArrayBuffer(file);
    });
  }
  return analyzeRomBuffer(file.name, buffer, expected);
}
