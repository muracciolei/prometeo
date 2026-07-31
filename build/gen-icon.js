// Genera build/icon.ico di PROMETHEUS: piramide piena a 17 triangoli (stessa
// geometria di LOGO_SVG in ui/app.js), rasterizzata in puro Node (zlib) e
// impacchettata come ICO con PNG incorporati (16/24/32/48/64/128/256).
// Uso: node build/gen-icon.js   (nessuna dipendenza npm)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const TRIS = [
  [[50, 0], [37.5, 21.65], [62.5, 21.65], 'e8420e'],
  [[66, 3], [78, 3], [72, 13], 'ff8a3d'],
  [[37.5, 21.65], [25, 43.3], [50, 43.3], 'f04f12'],
  [[37.5, 21.65], [62.5, 21.65], [50, 43.3], 'ff6d1f'],
  [[62.5, 21.65], [50, 43.3], [75, 43.3], 'd1330f'],
  [[25, 43.3], [12.5, 64.95], [37.5, 64.95], 'c62d12'],
  [[25, 43.3], [50, 43.3], [37.5, 64.95], 'ff8a3d'],
  [[50, 43.3], [37.5, 64.95], [62.5, 64.95], 'ffb648'],
  [[50, 43.3], [75, 43.3], [62.5, 64.95], 'ff6d1f'],
  [[75, 43.3], [62.5, 64.95], [87.5, 64.95], 'e8420e'],
  [[37.5, 64.95], [25, 86.6], [50, 86.6], 'ff9333'],
  [[37.5, 64.95], [62.5, 64.95], [50, 86.6], 'ffd166'],
  [[62.5, 64.95], [50, 86.6], [75, 86.6], 'ff7a26'],
  [[12.5, 64.95], [0, 86.6], [25, 86.6], 'c62d12'],
  [[12.5, 64.95], [37.5, 64.95], [25, 86.6], 'e8420e'],
  [[62.5, 64.95], [87.5, 64.95], [75, 86.6], 'f04f12'],
  [[87.5, 64.95], [75, 86.6], [100, 86.6], 'd1330f']
].map(([a, b, c, hex]) => ({
  a, b, c,
  r: parseInt(hex.slice(0, 2), 16),
  g: parseInt(hex.slice(2, 4), 16),
  b2: parseInt(hex.slice(4, 6), 16)
}));

function inTri(px, py, { a, b, c }) {
  const s = (p, q) => (px - q[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (py - q[1]);
  const d1 = s(a, b), d2 = s(b, c), d3 = s(c, a);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

// Rasterizza a dimensione S con supersampling 4x4.
function raster(S) {
  const px = Buffer.alloc(S * S * 4);
  const scale = (S * 0.94) / 100;           // la larghezza logica (100) è il lato lungo
  const offX = (S - 100 * scale) / 2;
  const offY = (S - 86.6 * scale) / 2;
  const SS = 4;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let r = 0, g = 0, b = 0, hits = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const lx = (x + (sx + 0.5) / SS - offX) / scale;
          const ly = (y + (sy + 0.5) / SS - offY) / scale;
          for (const t of TRIS) {
            if (inTri(lx, ly, t)) { r += t.r; g += t.g; b += t.b2; hits++; break; }
          }
        }
      }
      const i = (y * S + x) * 4;
      if (hits) {
        px[i] = Math.round(r / hits);
        px[i + 1] = Math.round(g / hits);
        px[i + 2] = Math.round(b / hits);
        px[i + 3] = Math.round(255 * hits / (SS * SS));
      }
    }
  }
  return px;
}

// --- PNG ---
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function png(S, pixels) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8 bit, RGBA
  const raw = Buffer.alloc(S * (S * 4 + 1));
  for (let y = 0; y < S; y++) {
    pixels.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// --- ICO (PNG incorporati, valido da Vista in poi) ---
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const pngs = SIZES.map(s => png(s, raster(s)));
const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2);            // tipo icona
header.writeUInt16LE(SIZES.length, 4); // numero immagini
const entries = [];
let offset = 6 + SIZES.length * 16;
SIZES.forEach((s, i) => {
  const e = Buffer.alloc(16);
  e[0] = s === 256 ? 0 : s;
  e[1] = s === 256 ? 0 : s;
  e.writeUInt16LE(1, 4);               // piani colore
  e.writeUInt16LE(32, 6);              // bit per pixel
  e.writeUInt32LE(pngs[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += pngs[i].length;
  entries.push(e);
});
const out = path.join(__dirname, 'icon.ico');
fs.writeFileSync(out, Buffer.concat([header, ...entries, ...pngs]));
console.log('icon.ico scritto:', out, fs.statSync(out).size, 'byte');
