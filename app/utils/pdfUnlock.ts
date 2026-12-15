/**
 * Removes the password from a PDF the user is allowed to open (or the restrictions from an
 * "owner-only" PDF that opens without a password). Implements the PDF standard security
 * handler (ISO 32000-1 §7.6 and ISO 32000-2) for reading:
 *
 *   - RC4 40-bit (V1, R2) and RC4 128-bit (V2/V4, R3/R4)
 *   - AES-128 (V4, /AESV2)
 *   - AES-256 (V5, R5 from Acrobat 9 and R6 from PDF 2.0, /AESV3)
 *
 * with either the user (open) password or the owner (permissions) password.
 *
 * pdf-lib cannot read encrypted files, so the raw file is walked object by object here:
 * every string and stream is decrypted, /Encrypt is dropped, and the result is written as
 * a plain PDF which pdf-lib then loads (expanding object streams) and saves cleanly.
 *
 * Pure TypeScript (RC4, AES, SHA-2 here; MD5 from pdfEncrypt.ts), so no native module.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { PDFDocument } from 'pdf-lib';

import { md5 } from './pdfEncrypt';

// ============================================================================ crypto

function rc4(key: Uint8Array, data: Uint8Array): Uint8Array {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 255;
    const t = s[i];
    s[i] = s[j];
    s[j] = t;
  }
  const out = new Uint8Array(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) {
    i = (i + 1) & 255;
    j = (j + s[i]) & 255;
    const t = s[i];
    s[i] = s[j];
    s[j] = t;
    out[n] = data[n] ^ s[(s[i] + s[j]) & 255];
  }
  return out;
}

// ---------------------------------------------------------------- AES (FIPS-197), 32-bit tables

const xt = (b: number) => ((b << 1) ^ (b & 0x80 ? 0x11b : 0)) & 0xff;

const SBOX = new Uint8Array(256);
const INV_SBOX = new Uint8Array(256);
const TE = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
const TD = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
(() => {
  const exp = new Uint8Array(256);
  const log = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x ^= xt(x); // multiply by 3, a generator of GF(2^8)*
  }
  const mul = (a: number, b: number) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);
  for (let a = 0; a < 256; a++) {
    const inv = a ? exp[(255 - log[a]) % 255] : 0;
    let s = inv;
    for (let r = 1; r <= 4; r++) s ^= ((inv << r) | (inv >> (8 - r))) & 0xff;
    s ^= 0x63;
    SBOX[a] = s;
    INV_SBOX[s] = a;
  }
  for (let a = 0; a < 256; a++) {
    const s = SBOX[a];
    const e = ((mul(s, 2) << 24) | (s << 16) | (s << 8) | mul(s, 3)) >>> 0;
    const i = INV_SBOX[a];
    const d = ((mul(i, 14) << 24) | (mul(i, 9) << 16) | (mul(i, 13) << 8) | mul(i, 11)) >>> 0;
    for (let k = 0; k < 4; k++) {
      TE[k][a] = ((e >>> (8 * k)) | (e << (32 - 8 * k))) >>> 0;
      TD[k][a] = ((d >>> (8 * k)) | (d << (32 - 8 * k))) >>> 0;
    }
  }
})();

type AesKey = { enc: Uint32Array; dec: Uint32Array; rounds: number };

function aesKey(key: Uint8Array): AesKey {
  const nk = key.length / 4;
  if (nk !== 4 && nk !== 6 && nk !== 8) throw new Error('Bad AES key length');
  const rounds = nk + 6;
  const total = 4 * (rounds + 1);
  const w = new Uint32Array(total);
  for (let i = 0; i < nk; i++) w[i] = ((key[4 * i] << 24) | (key[4 * i + 1] << 16) | (key[4 * i + 2] << 8) | key[4 * i + 3]) >>> 0;
  const sub = (t: number) =>
    ((SBOX[t >>> 24] << 24) | (SBOX[(t >>> 16) & 255] << 16) | (SBOX[(t >>> 8) & 255] << 8) | SBOX[t & 255]) >>> 0;
  let rcon = 1;
  for (let i = nk; i < total; i++) {
    let t = w[i - 1];
    if (i % nk === 0) {
      t = (sub(((t << 8) | (t >>> 24)) >>> 0) ^ (rcon << 24)) >>> 0;
      rcon = xt(rcon);
    } else if (nk > 6 && i % nk === 4) {
      t = sub(t);
    }
    w[i] = (w[i - nk] ^ t) >>> 0;
  }
  // Decryption keys for the equivalent inverse cipher: reversed, InvMixColumns on the middle rounds.
  const dec = new Uint32Array(total);
  for (let r = 0; r <= rounds; r++) {
    for (let c = 0; c < 4; c++) {
      const v = w[4 * (rounds - r) + c];
      dec[4 * r + c] =
        r === 0 || r === rounds
          ? v
          : (TD[0][SBOX[v >>> 24]] ^ TD[1][SBOX[(v >>> 16) & 255]] ^ TD[2][SBOX[(v >>> 8) & 255]] ^ TD[3][SBOX[v & 255]]) >>> 0;
    }
  }
  return { enc: w, dec, rounds };
}

const [TE0, TE1, TE2, TE3] = TE;
const [TD0, TD1, TD2, TD3] = TD;

/** Encrypts the four big-endian words in `s` in place. */
function encryptWords(s: Uint32Array, k: AesKey) {
  const rk = k.enc;
  let s0 = s[0] ^ rk[0];
  let s1 = s[1] ^ rk[1];
  let s2 = s[2] ^ rk[2];
  let s3 = s[3] ^ rk[3];
  let o = 4;
  for (let r = 1; r < k.rounds; r++, o += 4) {
    const t0 = TE0[s0 >>> 24] ^ TE1[(s1 >>> 16) & 255] ^ TE2[(s2 >>> 8) & 255] ^ TE3[s3 & 255] ^ rk[o];
    const t1 = TE0[s1 >>> 24] ^ TE1[(s2 >>> 16) & 255] ^ TE2[(s3 >>> 8) & 255] ^ TE3[s0 & 255] ^ rk[o + 1];
    const t2 = TE0[s2 >>> 24] ^ TE1[(s3 >>> 16) & 255] ^ TE2[(s0 >>> 8) & 255] ^ TE3[s1 & 255] ^ rk[o + 2];
    const t3 = TE0[s3 >>> 24] ^ TE1[(s0 >>> 16) & 255] ^ TE2[(s1 >>> 8) & 255] ^ TE3[s2 & 255] ^ rk[o + 3];
    s0 = t0;
    s1 = t1;
    s2 = t2;
    s3 = t3;
  }
  const f = (a: number, b: number, c: number, d: number, key: number) =>
    (((SBOX[a >>> 24] << 24) | (SBOX[(b >>> 16) & 255] << 16) | (SBOX[(c >>> 8) & 255] << 8) | SBOX[d & 255]) ^ key) >>> 0;
  s[0] = f(s0, s1, s2, s3, rk[o]);
  s[1] = f(s1, s2, s3, s0, rk[o + 1]);
  s[2] = f(s2, s3, s0, s1, rk[o + 2]);
  s[3] = f(s3, s0, s1, s2, rk[o + 3]);
}

function decryptWords(s: Uint32Array, k: AesKey) {
  const rk = k.dec;
  let s0 = s[0] ^ rk[0];
  let s1 = s[1] ^ rk[1];
  let s2 = s[2] ^ rk[2];
  let s3 = s[3] ^ rk[3];
  let o = 4;
  for (let r = 1; r < k.rounds; r++, o += 4) {
    const t0 = TD0[s0 >>> 24] ^ TD1[(s3 >>> 16) & 255] ^ TD2[(s2 >>> 8) & 255] ^ TD3[s1 & 255] ^ rk[o];
    const t1 = TD0[s1 >>> 24] ^ TD1[(s0 >>> 16) & 255] ^ TD2[(s3 >>> 8) & 255] ^ TD3[s2 & 255] ^ rk[o + 1];
    const t2 = TD0[s2 >>> 24] ^ TD1[(s1 >>> 16) & 255] ^ TD2[(s0 >>> 8) & 255] ^ TD3[s3 & 255] ^ rk[o + 2];
    const t3 = TD0[s3 >>> 24] ^ TD1[(s2 >>> 16) & 255] ^ TD2[(s1 >>> 8) & 255] ^ TD3[s0 & 255] ^ rk[o + 3];
    s0 = t0;
    s1 = t1;
    s2 = t2;
    s3 = t3;
  }
  const f = (a: number, b: number, c: number, d: number, key: number) =>
    (((INV_SBOX[a >>> 24] << 24) | (INV_SBOX[(b >>> 16) & 255] << 16) | (INV_SBOX[(c >>> 8) & 255] << 8) | INV_SBOX[d & 255]) ^
      key) >>>
    0;
  s[0] = f(s0, s3, s2, s1, rk[o]);
  s[1] = f(s1, s0, s3, s2, rk[o + 1]);
  s[2] = f(s2, s1, s0, s3, rk[o + 2]);
  s[3] = f(s3, s2, s1, s0, rk[o + 3]);
}

const readWords = (src: Uint8Array, off: number, w: Uint32Array) => {
  for (let i = 0; i < 4; i++) {
    const p = off + 4 * i;
    w[i] = ((src[p] << 24) | (src[p + 1] << 16) | (src[p + 2] << 8) | src[p + 3]) >>> 0;
  }
};
const writeWords = (w: Uint32Array, dst: Uint8Array, off: number) => {
  for (let i = 0; i < 4; i++) {
    const p = off + 4 * i;
    dst[p] = w[i] >>> 24;
    dst[p + 1] = (w[i] >>> 16) & 255;
    dst[p + 2] = (w[i] >>> 8) & 255;
    dst[p + 3] = w[i] & 255;
  }
};

/** AES-CBC encryption without padding (`data` is a whole number of blocks). */
export function aesCbcEncryptNoPad(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const k = aesKey(key);
  const out = new Uint8Array(data.length);
  const w = new Uint32Array(4);
  const prev = new Uint32Array(4);
  readWords(iv, 0, prev);
  for (let off = 0; off + 16 <= data.length; off += 16) {
    readWords(data, off, w);
    for (let i = 0; i < 4; i++) w[i] ^= prev[i];
    encryptWords(w, k);
    writeWords(w, out, off);
    prev.set(w);
  }
  return out;
}

/** AES-CBC decryption without removing padding. */
export function aesCbcDecryptNoPad(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  const k = aesKey(key);
  const n = data.length - (data.length % 16);
  const out = new Uint8Array(n);
  const w = new Uint32Array(4);
  const prev = new Uint32Array(4);
  const cur = new Uint32Array(4);
  readWords(iv, 0, prev);
  for (let off = 0; off < n; off += 16) {
    readWords(data, off, cur);
    w.set(cur);
    decryptWords(w, k);
    for (let i = 0; i < 4; i++) w[i] ^= prev[i];
    writeWords(w, out, off);
    prev.set(cur);
  }
  return out;
}

/** PDF AES: a 16-byte IV, then CBC data with PKCS#7 padding. */
function aesPdfDecrypt(key: Uint8Array, data: Uint8Array): Uint8Array {
  if (data.length < 32) return new Uint8Array(0); // IV + at least one block; shorter is empty
  const plain = aesCbcDecryptNoPad(key, data.subarray(0, 16), data.subarray(16));
  const pad = plain[plain.length - 1];
  if (pad >= 1 && pad <= 16 && pad <= plain.length) {
    let ok = true;
    for (let i = plain.length - pad; i < plain.length; i++) if (plain[i] !== pad) ok = false;
    if (ok) return plain.subarray(0, plain.length - pad);
  }
  return plain;
}

// ---------------------------------------------------------------- SHA-256 / SHA-384 / SHA-512

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function mdPad(data: Uint8Array, block: number, lenBytes: number): Uint8Array {
  const total = Math.ceil((data.length + 1 + lenBytes) / block) * block;
  const p = new Uint8Array(total);
  p.set(data);
  p[data.length] = 0x80;
  const bits = data.length * 8;
  const v = new DataView(p.buffer);
  v.setUint32(total - 4, bits >>> 0);
  v.setUint32(total - 8, Math.floor(bits / 2 ** 32));
  return p;
}

export function sha256(data: Uint8Array): Uint8Array {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const p = mdPad(data, 64, 8);
  const v = new DataView(p.buffer);
  const w = new Uint32Array(64);
  for (let off = 0; off < p.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getUint32(off + 4 * i);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15];
      const b = w[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += hh;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(4 * i, h[i]);
  return out;
}

// SHA-512 round constants as [hi, lo] pairs.
const SHA512_K = new Uint32Array(
  [
    '428a2f98d728ae22', '7137449123ef65cd', 'b5c0fbcfec4d3b2f', 'e9b5dba58189dbbc', '3956c25bf348b538', '59f111f1b605d019',
    '923f82a4af194f9b', 'ab1c5ed5da6d8118', 'd807aa98a3030242', '12835b0145706fbe', '243185be4ee4b28c', '550c7dc3d5ffb4e2',
    '72be5d74f27b896f', '80deb1fe3b1696b1', '9bdc06a725c71235', 'c19bf174cf692694', 'e49b69c19ef14ad2', 'efbe4786384f25e3',
    '0fc19dc68b8cd5b5', '240ca1cc77ac9c65', '2de92c6f592b0275', '4a7484aa6ea6e483', '5cb0a9dcbd41fbd4', '76f988da831153b5',
    '983e5152ee66dfab', 'a831c66d2db43210', 'b00327c898fb213f', 'bf597fc7beef0ee4', 'c6e00bf33da88fc2', 'd5a79147930aa725',
    '06ca6351e003826f', '142929670a0e6e70', '27b70a8546d22ffc', '2e1b21385c26c926', '4d2c6dfc5ac42aed', '53380d139d95b3df',
    '650a73548baf63de', '766a0abb3c77b2a8', '81c2c92e47edaee6', '92722c851482353b', 'a2bfe8a14cf10364', 'a81a664bbc423001',
    'c24b8b70d0f89791', 'c76c51a30654be30', 'd192e819d6ef5218', 'd69906245565a910', 'f40e35855771202a', '106aa07032bbd1b8',
    '19a4c116b8d2d0c8', '1e376c085141ab53', '2748774cdf8eeb99', '34b0bcb5e19b48a8', '391c0cb3c5c95a63', '4ed8aa4ae3418acb',
    '5b9cca4f7763e373', '682e6ff3d6b2b8a3', '748f82ee5defb2fc', '78a5636f43172f60', '84c87814a1f0ab72', '8cc702081a6439ec',
    '90befffa23631e28', 'a4506cebde82bde9', 'bef9a3f7b2c67915', 'c67178f2e372532b', 'ca273eceea26619c', 'd186b8c721c0c207',
    'eada7dd6cde0eb1e', 'f57d4f7fee6ed178', '06f067aa72176fba', '0a637dc5a2c898a6', '113f9804bef90dae', '1b710b35131c471b',
    '28db77f523047d84', '32caab7b40c72493', '3c9ebe0a15c9bebc', '431d67c49c100d4c', '4cc5d4becb3e42b6', '597f299cfc657e2a',
    '5fcb6fab3ad6faec', '6c44198c4a475817',
  ].flatMap((x) => [parseInt(x.slice(0, 8), 16), parseInt(x.slice(8), 16)]),
);

function sha512Core(data: Uint8Array, init: number[], outLen: number): Uint8Array {
  const h = new Uint32Array(init); // 8 pairs: hi, lo
  const p = mdPad(data, 128, 16);
  const v = new DataView(p.buffer);
  const w = new Uint32Array(160);
  for (let off = 0; off < p.length; off += 128) {
    for (let i = 0; i < 32; i++) w[i] = v.getUint32(off + 4 * i);
    for (let i = 16; i < 80; i++) {
      // σ0(w[i-15])
      let xh = w[2 * (i - 15)];
      let xl = w[2 * (i - 15) + 1];
      const s0h = ((xh >>> 1) | (xl << 31)) ^ ((xh >>> 8) | (xl << 24)) ^ (xh >>> 7);
      const s0l = ((xl >>> 1) | (xh << 31)) ^ ((xl >>> 8) | (xh << 24)) ^ ((xl >>> 7) | (xh << 25));
      // σ1(w[i-2])
      xh = w[2 * (i - 2)];
      xl = w[2 * (i - 2) + 1];
      const s1h = ((xh >>> 19) | (xl << 13)) ^ ((xl >>> 29) | (xh << 3)) ^ (xh >>> 6);
      const s1l = ((xl >>> 19) | (xh << 13)) ^ ((xh >>> 29) | (xl << 3)) ^ ((xl >>> 6) | (xh << 26));
      let lo = (s0l >>> 0) + (s1l >>> 0) + w[2 * (i - 16) + 1] + w[2 * (i - 7) + 1];
      const hi = (s0h >>> 0) + (s1h >>> 0) + w[2 * (i - 16)] + w[2 * (i - 7)] + Math.floor(lo / 2 ** 32);
      lo >>>= 0;
      w[2 * i] = hi >>> 0;
      w[2 * i + 1] = lo;
    }
    let ah = h[0], al = h[1], bh = h[2], bl = h[3], ch = h[4], cl = h[5], dh = h[6], dl = h[7];
    let eh = h[8], el = h[9], fh = h[10], fl = h[11], gh = h[12], gl = h[13], hh = h[14], hl = h[15];
    for (let i = 0; i < 80; i++) {
      // Σ1(e)
      const S1h = ((eh >>> 14) | (el << 18)) ^ ((eh >>> 18) | (el << 14)) ^ ((el >>> 9) | (eh << 23));
      const S1l = ((el >>> 14) | (eh << 18)) ^ ((el >>> 18) | (eh << 14)) ^ ((eh >>> 9) | (el << 23));
      const chh = (eh & fh) ^ (~eh & gh);
      const chl = (el & fl) ^ (~el & gl);
      let t1l = hl + (S1l >>> 0) + (chl >>> 0) + SHA512_K[2 * i + 1] + w[2 * i + 1];
      const t1h = (hh + (S1h >>> 0) + (chh >>> 0) + SHA512_K[2 * i] + w[2 * i] + Math.floor(t1l / 2 ** 32)) >>> 0;
      t1l >>>= 0;
      // Σ0(a)
      const S0h = ((ah >>> 28) | (al << 4)) ^ ((al >>> 2) | (ah << 30)) ^ ((al >>> 7) | (ah << 25));
      const S0l = ((al >>> 28) | (ah << 4)) ^ ((ah >>> 2) | (al << 30)) ^ ((ah >>> 7) | (al << 25));
      const majh = (ah & bh) ^ (ah & ch) ^ (bh & ch);
      const majl = (al & bl) ^ (al & cl) ^ (bl & cl);
      let t2l = (S0l >>> 0) + (majl >>> 0);
      const t2h = ((S0h >>> 0) + (majh >>> 0) + Math.floor(t2l / 2 ** 32)) >>> 0;
      t2l >>>= 0;
      hh = gh;
      hl = gl;
      gh = fh;
      gl = fl;
      fh = eh;
      fl = el;
      let nl = dl + t1l;
      eh = (dh + t1h + Math.floor(nl / 2 ** 32)) >>> 0;
      el = nl >>> 0;
      dh = ch;
      dl = cl;
      ch = bh;
      cl = bl;
      bh = ah;
      bl = al;
      nl = t1l + t2l;
      ah = (t1h + t2h + Math.floor(nl / 2 ** 32)) >>> 0;
      al = nl >>> 0;
    }
    const add = (i: number, xh: number, xl: number) => {
      const lo = h[2 * i + 1] + xl;
      h[2 * i] = (h[2 * i] + xh + Math.floor(lo / 2 ** 32)) >>> 0;
      h[2 * i + 1] = lo >>> 0;
    };
    add(0, ah, al);
    add(1, bh, bl);
    add(2, ch, cl);
    add(3, dh, dl);
    add(4, eh, el);
    add(5, fh, fl);
    add(6, gh, gl);
    add(7, hh, hl);
  }
  const out = new Uint8Array(64);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 16; i++) ov.setUint32(4 * i, h[i]);
  return out.slice(0, outLen);
}

const hexWords = (s: string) => s.match(/.{8}/g)!.map((x) => parseInt(x, 16));
const SHA512_IV = hexWords(
  '6a09e667f3bcc908bb67ae8584caa73b3c6ef372fe94f82ba54ff53a5f1d36f1510e527fade682d19b05688c2b3e6c1f1f83d9abfb41bd6b5be0cd19137e2179',
);
const SHA384_IV = hexWords(
  'cbbb9d5dc1059ed8629a292a367cd5079159015a3070dd17152fecd8f70e593967332667ffc00b318eb44a8768581511db0c2e0d64f98fa747b5481dbefa4fa4',
);
export const sha512 = (data: Uint8Array) => sha512Core(data, SHA512_IV, 64);
export const sha384 = (data: Uint8Array) => sha512Core(data, SHA384_IV, 48);

// ============================================================================ raw PDF objects

export type PdfObj =
  | { k: 'null' }
  | { k: 'bool'; v: boolean }
  | { k: 'num'; v: string }
  | { k: 'name'; v: string }
  | { k: 'str'; b: Uint8Array }
  | { k: 'arr'; v: PdfObj[] }
  | { k: 'dict'; v: Map<string, PdfObj> }
  | { k: 'ref'; n: number; g: number }
  | { k: 'kw'; v: string };

export type RawObject = { n: number; g: number; value: PdfObj; stream?: Uint8Array; lengthRef?: { n: number; dataStart: number } };

export type RawPdf = { version: string; objects: RawObject[]; trailers: Map<string, PdfObj>[]; bytes: Uint8Array };

const isWs = (c: number) => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = (c: number) =>
  c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25;
const isDigit = (c: number) => c >= 0x30 && c <= 0x39;
const latin1 = (b: Uint8Array, s: number, e: number) => {
  let out = '';
  for (let i = s; i < e; i++) out += String.fromCharCode(b[i]);
  return out;
};

function startsWith(b: Uint8Array, pos: number, word: string) {
  if (pos + word.length > b.length) return false;
  for (let i = 0; i < word.length; i++) if (b[pos + i] !== word.charCodeAt(i)) return false;
  return true;
}

function indexOfWord(b: Uint8Array, word: string, from: number) {
  const first = word.charCodeAt(0);
  for (let i = from; i <= b.length - word.length; i++) {
    if (b[i] === first && startsWith(b, i, word)) return i;
  }
  return -1;
}

function lastIndexOfWord(b: Uint8Array, word: string, from = b.length - word.length) {
  for (let i = Math.min(from, b.length - word.length); i >= 0; i--) if (startsWith(b, i, word)) return i;
  return -1;
}

class Lexer {
  readonly b: Uint8Array;
  pos: number;
  constructor(b: Uint8Array, pos = 0) {
    this.b = b;
    this.pos = pos;
  }

  skipWs() {
    const b = this.b;
    while (this.pos < b.length) {
      const c = b[this.pos];
      if (isWs(c)) this.pos++;
      else if (c === 0x25) {
        while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
      } else break;
    }
  }

  /** An unsigned integer at the current position (after whitespace), or null. */
  peekInt(at: number): { v: number; end: number } | null {
    let p = at;
    const b = this.b;
    if (p >= b.length || !isDigit(b[p])) return null;
    let v = 0;
    while (p < b.length && isDigit(b[p])) v = v * 10 + (b[p++] - 48);
    if (p < b.length && !isWs(b[p]) && !isDelim(b[p])) return null;
    return { v, end: p };
  }

  skipWsFrom(p: number) {
    const save = this.pos;
    this.pos = p;
    this.skipWs();
    const r = this.pos;
    this.pos = save;
    return r;
  }

  /** "n g obj" at the current position. */
  objHeader(): { n: number; g: number; end: number } | null {
    const a = this.peekInt(this.pos);
    if (!a) return null;
    const p1 = this.skipWsFrom(a.end);
    const g = this.peekInt(p1);
    if (!g) return null;
    const p2 = this.skipWsFrom(g.end);
    if (!startsWith(this.b, p2, 'obj')) return null;
    const after = p2 + 3;
    if (after < this.b.length && !isWs(this.b[after]) && !isDelim(this.b[after])) return null;
    return { n: a.v, g: g.v, end: after };
  }

  value(depth = 0): PdfObj {
    if (depth > 200) throw new Error('PDF nesting too deep');
    this.skipWs();
    const b = this.b;
    const c = b[this.pos];
    if (c === 0x2f) {
      // name
      let p = this.pos + 1;
      while (p < b.length && !isWs(b[p]) && !isDelim(b[p])) p++;
      const v = latin1(b, this.pos + 1, p);
      this.pos = p;
      return { k: 'name', v };
    }
    if (c === 0x3c && b[this.pos + 1] === 0x3c) {
      this.pos += 2;
      const map = new Map<string, PdfObj>();
      for (;;) {
        this.skipWs();
        if (this.pos >= b.length) break;
        if (b[this.pos] === 0x3e && b[this.pos + 1] === 0x3e) {
          this.pos += 2;
          break;
        }
        const key = this.value(depth + 1);
        if (key.k !== 'name') {
          // Malformed: skip the token so the parse can't loop forever.
          if (key.k === 'kw' && key.v === '') this.pos++;
          continue;
        }
        const val = this.value(depth + 1);
        map.set(key.v, val);
      }
      return { k: 'dict', v: map };
    }
    if (c === 0x3c) {
      // hex string
      const end = b.indexOf(0x3e, this.pos + 1);
      const stop = end < 0 ? b.length : end;
      const digits: number[] = [];
      for (let p = this.pos + 1; p < stop; p++) {
        const ch = b[p];
        const d = ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - 55 : ch >= 97 && ch <= 102 ? ch - 87 : -1;
        if (d >= 0) digits.push(d);
      }
      if (digits.length % 2) digits.push(0);
      const out = new Uint8Array(digits.length / 2);
      for (let i = 0; i < out.length; i++) out[i] = (digits[2 * i] << 4) | digits[2 * i + 1];
      this.pos = stop + 1;
      return { k: 'str', b: out };
    }
    if (c === 0x28) return this.literal();
    if (c === 0x5b) {
      this.pos++;
      const items: PdfObj[] = [];
      for (;;) {
        this.skipWs();
        if (this.pos >= b.length) break;
        if (b[this.pos] === 0x5d) {
          this.pos++;
          break;
        }
        const before = this.pos;
        items.push(this.value(depth + 1));
        if (this.pos === before) this.pos++;
      }
      return { k: 'arr', v: items };
    }
    // Number, reference or keyword.
    let p = this.pos;
    while (p < b.length && !isWs(b[p]) && !isDelim(b[p])) p++;
    const tok = latin1(b, this.pos, p);
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) {
      if (/^\d+$/.test(tok)) {
        // "n g R"?
        const p1 = this.skipWsFrom(p);
        const g = this.peekInt(p1);
        if (g) {
          const p2 = this.skipWsFrom(g.end);
          if (b[p2] === 0x52 && (p2 + 1 >= b.length || isWs(b[p2 + 1]) || isDelim(b[p2 + 1]))) {
            this.pos = p2 + 1;
            return { k: 'ref', n: parseInt(tok, 10), g: g.v };
          }
        }
      }
      this.pos = p;
      return { k: 'num', v: tok };
    }
    this.pos = p === this.pos ? p + 1 : p;
    if (tok === 'true' || tok === 'false') return { k: 'bool', v: tok === 'true' };
    if (tok === 'null') return { k: 'null' };
    return { k: 'kw', v: tok };
  }

  literal(): PdfObj {
    const b = this.b;
    let p = this.pos + 1;
    let depth = 1;
    const out: number[] = [];
    while (p < b.length) {
      const c = b[p++];
      if (c === 0x5c) {
        const n = b[p++];
        if (n === 0x6e) out.push(10);
        else if (n === 0x72) out.push(13);
        else if (n === 0x74) out.push(9);
        else if (n === 0x62) out.push(8);
        else if (n === 0x66) out.push(12);
        else if (n === 13) {
          if (b[p] === 10) p++;
        } else if (n === 10) {
          // line continuation
        } else if (n >= 0x30 && n <= 0x37) {
          let v = n - 48;
          for (let i = 0; i < 2 && b[p] >= 0x30 && b[p] <= 0x37; i++) v = v * 8 + (b[p++] - 48);
          out.push(v & 255);
        } else out.push(n);
      } else if (c === 0x28) {
        depth++;
        out.push(c);
      } else if (c === 0x29) {
        if (--depth === 0) break;
        out.push(c);
      } else if (c === 13) {
        // An unescaped end of line in a literal string is a line feed.
        if (b[p] === 10) p++;
        out.push(10);
      } else out.push(c);
    }
    this.pos = p;
    return { k: 'str', b: Uint8Array.from(out) };
  }
}

export const dictGet = (o: PdfObj | undefined, key: string): PdfObj | undefined => (o && o.k === 'dict' ? o.v.get(key) : undefined);
const numOf = (o: PdfObj | undefined) => (o && o.k === 'num' ? Number(o.v) : undefined);
const nameOf = (o: PdfObj | undefined) => (o && o.k === 'name' ? o.v : undefined);

/** Walks every indirect object of the file, in file order (later definitions override earlier ones). */
export function parseRawPdf(bytes: Uint8Array): RawPdf {
  const header = latin1(bytes, 0, Math.min(1024, bytes.length));
  const m = /%PDF-(\d\.\d)/.exec(header);
  if (!m) throw new Error("This file isn't a PDF.");
  const lx = new Lexer(bytes, header.indexOf('%PDF-'));
  const objects: RawObject[] = [];
  const trailers: Map<string, PdfObj>[] = [];
  const b = bytes;

  while (lx.pos < b.length) {
    lx.skipWs();
    if (lx.pos >= b.length) break;
    const c = b[lx.pos];
    if (isDigit(c)) {
      const h = lx.objHeader();
      if (h) {
        lx.pos = h.end;
        let value: PdfObj;
        try {
          value = lx.value();
        } catch {
          lx.pos = h.end;
          continue;
        }
        const obj: RawObject = { n: h.n, g: h.g, value };
        lx.skipWs();
        if (value.k === 'dict' && startsWith(b, lx.pos, 'stream')) {
          let start = lx.pos + 6;
          if (b[start] === 13) start++;
          if (b[start] === 10) start++;
          const len = dictGet(value, 'Length');
          let end = -1;
          if (len?.k === 'num') {
            const L = Math.floor(Number(len.v));
            if (L >= 0 && start + L <= b.length && startsWith(b, lx.skipWsFrom(start + L), 'endstream')) end = start + L;
          } else if (len?.k === 'ref') {
            obj.lengthRef = { n: len.n, dataStart: start };
          }
          if (end < 0) {
            const es = indexOfWord(b, 'endstream', start);
            end = es < 0 ? b.length : es;
            // Drop the end-of-line marker that precedes "endstream".
            if (end > start && b[end - 1] === 10) end--;
            if (end > start && b[end - 1] === 13) end--;
          }
          obj.stream = b.subarray(start, end);
          const es = indexOfWord(b, 'endstream', end);
          lx.pos = es < 0 ? b.length : es + 9;
          lx.skipWs();
        }
        if (startsWith(b, lx.pos, 'endobj')) lx.pos += 6;
        objects.push(obj);
        continue;
      }
    }
    if (startsWith(b, lx.pos, 'trailer')) {
      lx.pos += 7;
      try {
        const t = lx.value();
        if (t.k === 'dict') trailers.push(t.v);
      } catch {
        // ignore a damaged trailer
      }
      continue;
    }
    if (startsWith(b, lx.pos, 'xref')) {
      const t = indexOfWord(b, 'trailer', lx.pos);
      lx.pos = t < 0 ? lx.pos + 4 : t;
      continue;
    }
    // Anything else (startxref, %%EOF, junk): skip one token.
    let p = lx.pos;
    while (p < b.length && !isWs(b[p]) && !isDelim(b[p])) p++;
    lx.pos = p === lx.pos ? p + 1 : p;
  }

  // Streams whose /Length is an indirect object: use it when it matches "endstream".
  const latest = new Map<number, RawObject>();
  for (const o of objects) latest.set(o.n, o);
  for (const o of objects) {
    if (!o.lengthRef || !o.stream) continue;
    const L = numOf(latest.get(o.lengthRef.n)?.value);
    const start = o.lengthRef.dataStart;
    if (L !== undefined && L >= 0 && start + L <= b.length && startsWith(b, lx.skipWsFrom(start + L), 'endstream')) {
      o.stream = b.subarray(start, start + L);
    }
  }
  return { version: m[1], objects, trailers, bytes };
}

/** The trailer that describes the current document (the last one with /Root), with fields merged from earlier ones. */
export function currentTrailer(raw: RawPdf): Map<string, PdfObj> {
  const all: Map<string, PdfObj>[] = [...raw.trailers];
  for (const o of raw.objects) {
    if (o.stream && nameOf(dictGet(o.value, 'Type')) === 'XRef' && o.value.k === 'dict') all.push(o.value.v);
  }
  // Order by position is lost for xref streams vs. classic trailers; the last with /Root wins,
  // and missing keys are filled from the others.
  const out = new Map<string, PdfObj>();
  for (const t of all) for (const [k, v] of t) if (!out.has(k) || t.has('Root')) out.set(k, v);
  return out;
}

export function resolve(raw: RawPdf, o: PdfObj | undefined, index?: Map<number, RawObject>): PdfObj | undefined {
  if (!o || o.k !== 'ref') return o;
  if (index) return index.get(o.n)?.value;
  let found: RawObject | undefined;
  for (const x of raw.objects) if (x.n === o.n) found = x;
  return found?.value;
}

export function objectIndex(raw: RawPdf) {
  const m = new Map<number, RawObject>();
  for (const o of raw.objects) m.set(o.n, o);
  return m;
}

// ============================================================================ security handler

const PASSWORD_PAD = Uint8Array.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08, 0x2e, 0x2e, 0x00,
  0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

const equalBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    let c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      c = Math.min(c, 0x10ffff);
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return Uint8Array.from(out);
}

/** Revision 2–4 passwords: PDFDocEncoding (Latin-1 for the characters people type), padded to 32 bytes. */
function padPassword(password: string) {
  const bytes = Uint8Array.from(Array.from(password).slice(0, 32), (ch) => {
    const c = ch.codePointAt(0)!;
    return c < 256 ? c : 0x3f;
  });
  return concat(bytes, PASSWORD_PAD.subarray(0, 32 - bytes.length));
}

type Method = 'none' | 'rc4' | 'aesv2' | 'aesv3';

export type SecurityInfo = {
  /** e.g. "AES-256", "AES-128", "RC4 128-bit", "RC4 40-bit". */
  method: string;
  revision: number;
  version: number;
  keyBits: number;
  /** The /P flags. */
  permissions: number;
  encryptMetadata: boolean;
};

type Handler = {
  info: SecurityInfo;
  stm: Method;
  str: Method;
  eff: Method;
  cf: Map<string, Method>;
  o: Uint8Array;
  u: Uint8Array;
  oe?: Uint8Array;
  ue?: Uint8Array;
  id: Uint8Array;
  keyLen: number;
  encryptRef?: number;
};

const bytesOf = (o: PdfObj | undefined) => (o && o.k === 'str' ? o.b : new Uint8Array(0));

function methodOf(cfm: string | undefined): Method {
  if (cfm === 'AESV2') return 'aesv2';
  if (cfm === 'AESV3') return 'aesv3';
  if (cfm === 'V2') return 'rc4';
  return 'none';
}

function readHandler(raw: RawPdf, trailer: Map<string, PdfObj>): Handler | null {
  const encRef = trailer.get('Encrypt');
  if (!encRef) return null;
  const index = objectIndex(raw);
  const enc = resolve(raw, encRef, index);
  if (!enc || enc.k !== 'dict') throw new Error('This PDF is damaged: its security information is missing.');
  const filter = nameOf(dictGet(enc, 'Filter'));
  if (filter !== 'Standard') {
    throw new Error(
      'This PDF is protected with a certificate or a company rights-management system, not a password. It can only be opened with that system.',
    );
  }
  const V = numOf(dictGet(enc, 'V')) ?? 0;
  const R = numOf(dictGet(enc, 'R')) ?? 2;
  const P = (numOf(dictGet(enc, 'P')) ?? -4) | 0;
  const em = dictGet(enc, 'EncryptMetadata');
  const encryptMetadata = !(em && em.k === 'bool' && !em.v);
  const idArr = trailer.get('ID');
  const id = idArr && idArr.k === 'arr' ? bytesOf(resolve(raw, idArr.v[0], index)) : new Uint8Array(0);

  const cf = new Map<string, Method>();
  let keyLen = Math.floor((numOf(dictGet(enc, 'Length')) ?? 40) / 8);
  const cfDict = resolve(raw, dictGet(enc, 'CF'), index);
  if (cfDict?.k === 'dict') {
    for (const [name, v] of cfDict.v) {
      const d = resolve(raw, v, index);
      cf.set(name, methodOf(nameOf(dictGet(d, 'CFM'))));
      const l = numOf(dictGet(d, 'Length'));
      // Crypt filter /Length is in bytes per the spec, but some writers put bits.
      if (V === 4 && l) keyLen = l > 32 ? l / 8 : l;
    }
  }
  const pick = (key: string): Method => {
    const n = nameOf(dictGet(enc, key));
    if (!n || n === 'Identity') return 'none';
    return cf.get(n) ?? 'none';
  };

  let stm: Method;
  let str: Method;
  let eff: Method;
  if (V === 1 || V === 2 || V === 3) {
    if (V === 1) keyLen = 5;
    stm = str = eff = 'rc4';
  } else if (V === 4 || V === 5) {
    stm = pick('StmF');
    str = pick('StrF');
    eff = dictGet(enc, 'EFF') ? pick('EFF') : stm;
    if (V === 5) keyLen = 32;
  } else {
    throw new Error('This PDF uses an encryption method DoItAll does not support.');
  }
  if (V < 5) keyLen = Math.max(5, Math.min(16, keyLen || 5));

  const usesAes256 = stm === 'aesv3' || str === 'aesv3';
  const usesAes128 = stm === 'aesv2' || str === 'aesv2';
  const method = V === 5 || usesAes256 ? 'AES-256' : usesAes128 ? 'AES-128' : `RC4 ${keyLen * 8}-bit`;
  return {
    info: { method, revision: R, version: V, keyBits: keyLen * 8, permissions: P, encryptMetadata },
    stm,
    str,
    eff,
    cf,
    o: bytesOf(resolve(raw, dictGet(enc, 'O'), index)),
    u: bytesOf(resolve(raw, dictGet(enc, 'U'), index)),
    oe: dictGet(enc, 'OE') ? bytesOf(resolve(raw, dictGet(enc, 'OE'), index)) : undefined,
    ue: dictGet(enc, 'UE') ? bytesOf(resolve(raw, dictGet(enc, 'UE'), index)) : undefined,
    id,
    keyLen,
    encryptRef: encRef.k === 'ref' ? encRef.n : undefined,
  };
}

const int32le = (n: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, n, true);
  return b;
};

/** Algorithm 2: the file key from a padded user password (revisions 2–4). */
function legacyKey(h: Handler, paddedUser: Uint8Array): Uint8Array {
  const R = h.info.revision;
  const parts = [paddedUser, h.o.subarray(0, 32), int32le(h.info.permissions), h.id];
  if (R >= 4 && !h.info.encryptMetadata) parts.push(Uint8Array.from([255, 255, 255, 255]));
  let hash = md5(concat(...parts));
  if (R >= 3) for (let i = 0; i < 50; i++) hash = md5(hash.subarray(0, h.keyLen));
  return hash.slice(0, h.keyLen);
}

/** Algorithms 4 and 5: does `key` produce the document's /U entry? */
function legacyUserMatches(h: Handler, key: Uint8Array): boolean {
  if (h.info.revision === 2) return equalBytes(rc4(key, PASSWORD_PAD), h.u.subarray(0, 32));
  let x = rc4(key, md5(concat(PASSWORD_PAD, h.id)));
  for (let i = 1; i <= 19; i++) x = rc4(key.map((b) => b ^ i), x);
  return equalBytes(x, h.u.subarray(0, 16));
}

/** Algorithm 7: recovers the padded user password from the owner password. */
function legacyOwnerToUser(h: Handler, ownerPassword: string): Uint8Array {
  let hash = md5(padPassword(ownerPassword));
  if (h.info.revision >= 3) for (let i = 0; i < 50; i++) hash = md5(hash);
  const key = hash.slice(0, h.info.revision === 2 ? 5 : h.keyLen);
  if (h.info.revision === 2) return rc4(key, h.o.subarray(0, 32));
  let x = h.o.subarray(0, 32);
  for (let i = 19; i >= 0; i--) x = rc4(key.map((b) => b ^ i), x);
  return x;
}

/** Algorithm 2.B (ISO 32000-2): the revision 6 password hash. */
export function hashR6(password: Uint8Array, salt: Uint8Array, udata: Uint8Array): Uint8Array {
  let k = sha256(concat(password, salt, udata));
  for (let round = 0; ; round++) {
    const one = concat(password, k, udata);
    const k1 = new Uint8Array(one.length * 64);
    for (let i = 0; i < 64; i++) k1.set(one, i * one.length);
    const e = aesCbcEncryptNoPad(k.subarray(0, 16), k.subarray(16, 32), k1);
    let mod = 0;
    for (let i = 0; i < 16; i++) mod += e[i];
    mod %= 3;
    k = mod === 0 ? sha256(e) : mod === 1 ? sha384(e) : sha512(e);
    if (round >= 63 && e[e.length - 1] <= round - 31) break;
  }
  return k.subarray(0, 32);
}

function modernKey(h: Handler, password: string): { key: Uint8Array; owner: boolean } | null {
  const pw = utf8(password.normalize('NFKC')).subarray(0, 127);
  const R = h.info.revision;
  const hash = (salt: Uint8Array, udata: Uint8Array) =>
    R >= 6 ? hashR6(pw, salt, udata) : sha256(concat(pw, salt, udata));
  const u = h.u;
  const o = h.o;
  if (u.length < 48 || o.length < 48) throw new Error('This PDF is damaged: its password data is incomplete.');
  const iv = new Uint8Array(16);
  const none = new Uint8Array(0);
  // Owner first: it unlocks everything; then user.
  const u48 = u.subarray(0, 48);
  if (equalBytes(hash(o.subarray(32, 40), u48), o.subarray(0, 32)) && h.oe) {
    return { key: aesCbcDecryptNoPad(hash(o.subarray(40, 48), u48), iv, h.oe.subarray(0, 32)), owner: true };
  }
  if (equalBytes(hash(u.subarray(32, 40), none), u.subarray(0, 32)) && h.ue) {
    return { key: aesCbcDecryptNoPad(hash(u.subarray(40, 48), none), iv, h.ue.subarray(0, 32)), owner: false };
  }
  return null;
}

/** The file key for `password` (user or owner), or null when the password is wrong. */
function fileKeyFor(h: Handler, password: string): { key: Uint8Array; owner: boolean } | null {
  if (h.info.version === 5 || h.info.revision >= 5) return modernKey(h, password);
  // As the user password.
  const userKey = legacyKey(h, padPassword(password));
  if (legacyUserMatches(h, userKey)) return { key: userKey, owner: false };
  // As the owner password.
  const recovered = legacyOwnerToUser(h, password);
  const ownerKey = legacyKey(h, recovered);
  if (legacyUserMatches(h, ownerKey)) return { key: ownerKey, owner: true };
  return null;
}

function objectKey(fileKey: Uint8Array, n: number, g: number, aes: boolean) {
  const parts = [fileKey, Uint8Array.from([n & 255, (n >> 8) & 255, (n >> 16) & 255, g & 255, (g >> 8) & 255])];
  if (aes) parts.push(Uint8Array.from([0x73, 0x41, 0x6c, 0x54])); // "sAlT"
  return md5(concat(...parts)).subarray(0, Math.min(fileKey.length + 5, 16));
}

function decryptData(method: Method, fileKey: Uint8Array, n: number, g: number, data: Uint8Array): Uint8Array {
  if (method === 'none' || data.length === 0) return data;
  if (method === 'rc4') return rc4(objectKey(fileKey, n, g, false), data);
  if (method === 'aesv2') return aesPdfDecrypt(objectKey(fileKey, n, g, true), data);
  return aesPdfDecrypt(fileKey, data);
}

function decryptStrings(o: PdfObj, decrypt: (b: Uint8Array) => Uint8Array, skipContents = false): PdfObj {
  switch (o.k) {
    case 'str':
      return { k: 'str', b: decrypt(o.b) };
    case 'arr':
      return { k: 'arr', v: o.v.map((x) => decryptStrings(x, decrypt)) };
    case 'dict': {
      // Signature dictionaries keep /Contents unencrypted.
      const isSig = skipContents || o.v.has('ByteRange');
      const m = new Map<string, PdfObj>();
      for (const [k, v] of o.v) m.set(k, isSig && k === 'Contents' ? v : decryptStrings(v, decrypt));
      return { k: 'dict', v: m };
    }
    default:
      return o;
  }
}

// ============================================================================ writing

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

function serialize(o: PdfObj): string {
  switch (o.k) {
    case 'null':
      return 'null';
    case 'bool':
      return o.v ? 'true' : 'false';
    case 'num':
      return o.v;
    case 'name':
      return `/${o.v}`;
    case 'str': {
      let s = '<';
      for (let i = 0; i < o.b.length; i++) s += HEX[o.b[i]];
      return `${s}>`;
    }
    case 'arr':
      return `[${o.v.map(serialize).join(' ')}]`;
    case 'dict': {
      let s = '<<';
      for (const [k, v] of o.v) s += `/${k} ${serialize(v)}\n`;
      return `${s}>>`;
    }
    case 'ref':
      return `${o.n} ${o.g} R`;
    case 'kw':
      return o.v || 'null';
  }
}

const ascii = (s: string) => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
  return out;
};

/** Writes objects as a classic PDF with a cross-reference table. */
export function writeRawPdf(version: string, objects: RawObject[], trailer: Map<string, PdfObj>): Uint8Array {
  const chunks: Uint8Array[] = [ascii(`%PDF-${version}\n%\xe2\xe3\xcf\xd3\n`)];
  let offset = chunks[0].length;
  const offsets = new Map<number, { off: number; g: number }>();
  const push = (c: Uint8Array) => {
    chunks.push(c);
    offset += c.length;
  };
  for (const o of objects) {
    offsets.set(o.n, { off: offset, g: o.g });
    let value = o.value;
    if (o.stream && value.k === 'dict') {
      const m = new Map(value.v);
      m.set('Length', { k: 'num', v: String(o.stream.length) });
      value = { k: 'dict', v: m };
      push(ascii(`${o.n} ${o.g} obj\n${serialize(value)}\nstream\n`));
      push(o.stream);
      push(ascii('\nendstream\nendobj\n'));
    } else {
      push(ascii(`${o.n} ${o.g} obj\n${serialize(value)}\nendobj\n`));
    }
  }
  const size = Math.max(0, ...offsets.keys()) + 1;
  let xref = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let n = 1; n < size; n++) {
    const e = offsets.get(n);
    xref += e ? `${String(e.off).padStart(10, '0')} ${String(e.g).padStart(5, '0')} n \n` : '0000000000 65535 f \n';
  }
  const t = new Map<string, PdfObj>();
  t.set('Size', { k: 'num', v: String(size) });
  for (const key of ['Root', 'Info', 'ID']) {
    const v = trailer.get(key);
    if (v) t.set(key, v);
  }
  const xrefAt = offset;
  push(ascii(`${xref}trailer\n${serialize({ k: 'dict', v: t })}\nstartxref\n${xrefAt}\n%%EOF\n`));
  return concat(...chunks);
}

// ============================================================================ public API

export type UnlockResult = { bytes: Uint8Array; security: SecurityInfo; ownerPassword: boolean; pages: number };

/** Reads the security settings without a password. Null when the PDF has no encryption. */
export function readSecurity(bytes: Uint8Array): { security: SecurityInfo; needsPassword: boolean } | null {
  const raw = parseRawPdf(bytes);
  const h = readHandler(raw, currentTrailer(raw));
  if (!h) return null;
  return { security: h.info, needsPassword: !fileKeyFor(h, '') };
}

/**
 * Decrypts raw PDF bytes with `password` (user or owner; '' for owner-only restriction PDFs)
 * and returns a clean, unencrypted PDF.
 */
export async function decryptPdfBytes(bytes: Uint8Array, password: string): Promise<UnlockResult> {
  const raw = parseRawPdf(bytes);
  const trailer = currentTrailer(raw);
  const h = readHandler(raw, trailer);
  if (!h) throw new Error('This PDF has no password or restrictions to remove.');

  let found = fileKeyFor(h, password);
  // Owner-only PDFs open with an empty user password, whatever the user typed.
  if (!found && password) found = fileKeyFor(h, '');
  if (!found) {
    throw new Error(password ? 'That password is not right for this PDF.' : 'This PDF needs its password to open. Type it in and try again.');
  }
  const key = found.key;

  const latest = new Map<number, RawObject>();
  for (const o of raw.objects) latest.set(o.n, o);
  const out: RawObject[] = [];
  let hasObjectStreams = false;
  for (const o of latest.values()) {
    if (o.n === h.encryptRef) continue; // the /Encrypt dictionary
    const type = nameOf(dictGet(o.value, 'Type'));
    if (o.stream && type === 'XRef') continue; // rebuilt on save, never encrypted
    if (o.value.k === 'dict' && o.value.v.has('Filter') && o.value.v.has('O') && o.value.v.has('U') && o.value.v.has('P')) {
      if (nameOf(dictGet(o.value, 'Filter')) === 'Standard') continue; // a stray encryption dictionary
    }
    const value = decryptStrings(o.value, (b) => decryptData(h.str, key, o.n, o.g, b));
    let stream = o.stream;
    if (stream && value.k === 'dict') {
      let method = type === 'EmbeddedFile' ? h.eff : h.stm;
      if (type === 'Metadata' && !h.info.encryptMetadata) method = 'none';
      // A /Crypt filter names its own crypt filter (usually /Identity: not encrypted).
      const filters = value.v.get('Filter');
      const list = filters?.k === 'arr' ? filters.v : filters ? [filters] : [];
      const cryptAt = list.findIndex((f) => nameOf(f) === 'Crypt');
      if (cryptAt >= 0) {
        const parms = value.v.get('DecodeParms');
        const parm = parms?.k === 'arr' ? parms.v[cryptAt] : parms;
        const cfName = nameOf(dictGet(resolve(raw, parm, latest), 'Name')) ?? 'Identity';
        method = cfName === 'Identity' ? 'none' : (h.cf.get(cfName) ?? 'none');
        // Drop the Crypt filter: the data is plain now.
        const rest = list.filter((_, i) => i !== cryptAt);
        if (rest.length) value.v.set('Filter', { k: 'arr', v: rest });
        else value.v.delete('Filter');
        if (parms?.k === 'arr') {
          const keep = parms.v.filter((_, i) => i !== cryptAt);
          if (keep.length) value.v.set('DecodeParms', { k: 'arr', v: keep });
          else value.v.delete('DecodeParms');
        } else if (parms) value.v.delete('DecodeParms');
      }
      stream = decryptData(method, key, o.n, o.g, stream);
      if (type === 'ObjStm') hasObjectStreams = true;
    }
    out.push({ n: o.n, g: o.g, value, stream });
  }

  const plain = writeRawPdf(raw.version, out, trailer);

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(plain, { updateMetadata: false });
  } catch (e) {
    if (hasObjectStreams) throw new Error('This PDF could not be rebuilt after removing the password.');
    return { bytes: plain, security: h.info, ownerPassword: found.owner, pages: 0 };
  }
  const saved = await doc.save({ addDefaultPage: false, updateFieldAppearances: false });
  return { bytes: saved, security: h.info, ownerPassword: found.owner, pages: doc.getPageCount() };
}

export type UnlockedFile = { uri: string; name: string; size: number; pages: number; security: SecurityInfo; ownerPassword: boolean };

/** Unlocks the PDF at `uri` and writes "<name> (unlocked).pdf" to the cache. */
export async function unlockPdf(uri: string, password: string, name = 'Document.pdf'): Promise<UnlockedFile> {
  const bytes = await new File(uri).bytes();
  const result = await decryptPdfBytes(bytes, password);
  const stem = name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Document';
  const outName = `${stem} (unlocked).pdf`;
  const file = new File(cacheDir(), outName);
  if (file.exists) file.delete();
  file.create();
  file.write(result.bytes);
  return {
    uri: file.uri,
    name: outName,
    size: result.bytes.length,
    pages: result.pages,
    security: result.security,
    ownerPassword: result.ownerPassword,
  };
}

function cacheDir() {
  const dir = new Directory(Paths.cache, 'unlocked');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/** Human-readable list of what the /P flags allow. */
export function describePermissions(p: number, revision: number): { label: string; allowed: boolean }[] {
  const bit = (n: number) => (p & (1 << (n - 1))) !== 0;
  const list = [
    { label: 'Print', allowed: bit(3) },
    { label: 'Change the document', allowed: bit(4) },
    { label: 'Copy text and images', allowed: bit(5) },
    { label: 'Add comments, fill forms', allowed: bit(6) },
  ];
  if (revision >= 3) {
    list.push(
      { label: 'Fill form fields', allowed: bit(9) },
      { label: 'Accessibility (screen readers)', allowed: bit(10) },
      { label: 'Insert, rotate, delete pages', allowed: bit(11) },
      { label: 'High-quality printing', allowed: bit(3) && bit(12) },
    );
  }
  return list;
}
