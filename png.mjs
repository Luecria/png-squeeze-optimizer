import { inflateSync, deflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c >>> 1) ^ ((c & 1) ? 0xEDB88320 : 0);
  CRC_TABLE[n] = c >>> 0;
}

export function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buf[i]) & 255];
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

export function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function checkedSize(width, height, channels) {
  const size = width * height * channels;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      width > 0x7FFFFFFF || height > 0x7FFFFFFF || !Number.isSafeInteger(size) || size > 0x7FFFFFFF) {
    throw new Error('Invalid or oversized PNG dimensions');
  }
  return size;
}

export function decodePng(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('Bad PNG signature');
  let width, height, colorType, palette, transparency, ended = false;
  const idats = [];
  for (let pos = 8; pos < buf.length;) {
    if (pos + 12 > buf.length) throw new Error('Truncated PNG chunk');
    const length = buf.readUInt32BE(pos);
    const end = pos + 12 + length;
    if (end > buf.length) throw new Error('Truncated PNG chunk data');
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      if (length !== 13 || width !== undefined || pos !== 8) throw new Error('Invalid IHDR');
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
      if (data[8] !== 8) throw new Error('Unsupported PNG bit depth');
      if (data[12] !== 0) throw new Error('Unsupported PNG interlace');
      if (data[10] !== 0 || data[11] !== 0 || !CHANNELS[colorType]) throw new Error('Unsupported PNG format');
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') transparency = data;
    else if (type === 'IDAT') idats.push(data);
    else if (type === 'IEND') { ended = true; break; }
    pos = end;
  }
  if (width === undefined || !ended || !idats.length) throw new Error('Incomplete PNG');
  const rgbaSize = checkedSize(width, height, 4);
  const bpp = CHANNELS[colorType], stride = width * bpp;
  const inflated = inflateSync(Buffer.concat(idats), { maxOutputLength: (stride + 1) * height });
  if (inflated.length !== (stride + 1) * height) throw new Error('Invalid inflated PNG size');
  const raw = new Uint8Array(stride * height);
  let source = 0;
  for (let y = 0; y < height; y++) {
    const filter = inflated[source++], start = y * stride;
    if (filter > 4) throw new Error('Invalid PNG filter');
    for (let x = 0; x < stride; x++) {
      const i = start + x;
      const left = x >= bpp ? raw[i - bpp] : 0;
      const up = y ? raw[i - stride] : 0;
      const upperLeft = y && x >= bpp ? raw[i - stride - bpp] : 0;
      let prediction = 0;
      if (filter === 1) prediction = left;
      else if (filter === 2) prediction = up;
      else if (filter === 3) prediction = (left + up) >>> 1;
      else if (filter === 4) prediction = paethPredictor(left, up, upperLeft);
      raw[i] = inflated[source++] + prediction;
    }
  }
  if (colorType === 3 && (!palette || palette.length === 0 || palette.length % 3 || palette.length > 768)) {
    throw new Error('Invalid PNG palette');
  }
  const rgba = new Uint8Array(rgbaSize);
  const greyTransparent = colorType === 0 && transparency?.length === 2 ? transparency.readUInt16BE(0) : -1;
  const rgbTransparent = colorType === 2 && transparency?.length === 6
    ? [transparency.readUInt16BE(0), transparency.readUInt16BE(2), transparency.readUInt16BE(4)] : null;
  for (let i = 0, p = 0; i < raw.length; i += bpp, p += 4) {
    if (colorType === 6) {
      rgba[p] = raw[i]; rgba[p + 1] = raw[i + 1]; rgba[p + 2] = raw[i + 2]; rgba[p + 3] = raw[i + 3];
    } else if (colorType === 2) {
      rgba[p] = raw[i]; rgba[p + 1] = raw[i + 1]; rgba[p + 2] = raw[i + 2];
      rgba[p + 3] = rgbTransparent && raw[i] === rgbTransparent[0] && raw[i + 1] === rgbTransparent[1] && raw[i + 2] === rgbTransparent[2] ? 0 : 255;
    } else if (colorType === 3) {
      const index = raw[i], offset = index * 3;
      if (offset + 2 >= palette.length) throw new Error('PNG palette index out of range');
      rgba[p] = palette[offset]; rgba[p + 1] = palette[offset + 1]; rgba[p + 2] = palette[offset + 2];
      rgba[p + 3] = transparency && index < transparency.length ? transparency[index] : 255;
    } else {
      rgba[p] = rgba[p + 1] = rgba[p + 2] = raw[i];
      rgba[p + 3] = colorType === 4 ? raw[i + 1] : raw[i] === greyTransparent ? 0 : 255;
    }
  }
  return { width, height, rgba };
}

function chunk(type, data) {
  const result = Buffer.allocUnsafe(data.length + 12);
  result.writeUInt32BE(data.length, 0);
  result.write(type, 4, 4, 'ascii');
  result.set(data, 8);
  result.writeUInt32BE(crc32(result.subarray(4, 8 + data.length)), 8 + data.length);
  return result;
}

function signedScore(byte) { return byte < 128 ? byte : 256 - byte; }

export function encodePng(width, height, rgba) {
  if (rgba.length !== checkedSize(width, height, 4)) throw new Error('RGBA size does not match dimensions');
  let allOpaque = true, allGrey = true, paletteOk = true;
  let colours = new Set();
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2], a = rgba[i + 3];
    if (a !== 255) allOpaque = false;
    if (r !== g || g !== b) allGrey = false;
    if (paletteOk) {
      colours.add((r << 24) | (g << 16) | (b << 8) | a);
      if (colours.size > 256) { paletteOk = false; colours = null; }
    }
  }
  const colorType = paletteOk ? 3 : allGrey ? (allOpaque ? 0 : 4) : allOpaque ? 2 : 6;
  const bpp = CHANNELS[colorType], stride = width * bpp;
  const raw = Buffer.allocUnsafe(stride * height);
  let palette, transparency, indices;
  if (paletteOk) {
    palette = Buffer.allocUnsafe(colours.size * 3);
    const alpha = Buffer.allocUnsafe(colours.size);
    indices = new Map();
    let index = 0, lastTransparent = -1;
    for (const key of colours) {
      indices.set(key, index);
      palette[index * 3] = key >>> 24;
      palette[index * 3 + 1] = (key >>> 16) & 255;
      palette[index * 3 + 2] = (key >>> 8) & 255;
      alpha[index] = key & 255;
      if (alpha[index] !== 255) lastTransparent = index;
      index++;
    }
    if (lastTransparent >= 0) transparency = alpha.subarray(0, lastTransparent + 1);
  }
  if (colorType === 6) raw.set(rgba);
  else for (let i = 0, p = 0; i < rgba.length; i += 4) {
    if (colorType === 3) raw[p++] = indices.get((rgba[i] << 24) | (rgba[i + 1] << 16) | (rgba[i + 2] << 8) | rgba[i + 3]);
    else {
      raw[p++] = rgba[i];
      if (colorType === 2) { raw[p++] = rgba[i + 1]; raw[p++] = rgba[i + 2]; }
      else if (colorType === 4) raw[p++] = rgba[i + 3];
    }
  }
  const filtered = Buffer.allocUnsafe((stride + 1) * height);
  const candidates = Array.from({ length: 4 }, () => Buffer.allocUnsafe(stride));
  // Per-row best-filter selection is what beats fixed-Paeth.
  for (let y = 0; y < height; y++) {
    const start = y * stride;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0;
    const sub = candidates[0], upRow = candidates[1], average = candidates[2], paeth = candidates[3];
    for (let x = 0; x < stride; x++) {
      const i = start + x, value = raw[i];
      const left = x >= bpp ? raw[i - bpp] : 0;
      const up = y ? raw[i - stride] : 0;
      const upperLeft = y && x >= bpp ? raw[i - stride - bpp] : 0;
      const v1 = (value - left) & 255, v2 = (value - up) & 255;
      const v3 = (value - ((left + up) >>> 1)) & 255;
      const v4 = (value - paethPredictor(left, up, upperLeft)) & 255;
      sub[x] = v1; upRow[x] = v2; average[x] = v3; paeth[x] = v4;
      s0 += signedScore(value); s1 += signedScore(v1); s2 += signedScore(v2);
      s3 += signedScore(v3); s4 += signedScore(v4);
    }
    let best = 0, score = s0;
    if (s1 < score) { best = 1; score = s1; }
    if (s2 < score) { best = 2; score = s2; }
    if (s3 < score) { best = 3; score = s3; }
    if (s4 < score) best = 4;
    const output = y * (stride + 1);
    filtered[output] = best;
    if (best === 0) raw.copy(filtered, output + 1, start, start + stride);
    else candidates[best - 1].copy(filtered, output + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = colorType;
  const parts = [SIGNATURE, chunk('IHDR', ihdr)];
  if (palette) parts.push(chunk('PLTE', palette));
  if (transparency) parts.push(chunk('tRNS', transparency));
  parts.push(chunk('IDAT', deflateSync(filtered, { level: 9 })), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}
