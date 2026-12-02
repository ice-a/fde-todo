import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
function crc32(buf) { let c = 0xffffffff; for (const byte of buf) { c ^= byte; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0) } return (c ^ 0xffffffff) >>> 0 }
function chunk(name, data) { const type = Buffer.from(name); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([type, data]))); return Buffer.concat([len, type, data, crc]) }
const n = 64; const pixels = Buffer.alloc((n * 4 + 1) * n)
function segment(x, y, ax, ay, bx, by) { const d = (bx - ax) ** 2 + (by - ay) ** 2; const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / d)); return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) }
for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const p = y * (n * 4 + 1) + x * 4 + 1; const inside = Math.hypot(Math.max(0, Math.abs(x - 31.5) - 17), Math.max(0, Math.abs(y - 31.5) - 17)) < 13; const check = Math.min(segment(x, y, 18, 32, 27, 41), segment(x, y, 27, 41, 46, 23)) < 3; pixels.set(check ? [255, 255, 255, 255] : [23, 105, 87, inside ? 255 : 0], p) }
const header = Buffer.alloc(13); header.writeUInt32BE(n, 0); header.writeUInt32BE(n, 4); header[8] = 8; header[9] = 6
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))])
mkdirSync('src-tauri/icons', { recursive: true }); writeFileSync('src-tauri/icons/icon.png', png)
const ico = Buffer.alloc(22); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico[6] = n; ico[7] = n; ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12); ico.writeUInt32LE(png.length, 14); ico.writeUInt32LE(22, 18); writeFileSync('src-tauri/icons/icon.ico', Buffer.concat([ico, png]))
