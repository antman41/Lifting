// Generates the app icons from an inline SVG (a plate-loaded barbell).
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#000000"/>
  <rect x="56" y="244" width="400" height="24" rx="6" fill="#7f1d1d"/>
  <rect x="120" y="156" width="40" height="200" rx="10" fill="#dc2626"/>
  <rect x="352" y="156" width="40" height="200" rx="10" fill="#dc2626"/>
  <rect x="166" y="186" width="26" height="140" rx="8" fill="#ef4444"/>
  <rect x="320" y="186" width="26" height="140" rx="8" fill="#ef4444"/>
</svg>`;

mkdirSync('public/icons', { recursive: true });
const buf = Buffer.from(svg);
await sharp(buf).resize(512).png().toFile('public/icons/icon-512-v2.png');
await sharp(buf).resize(192).png().toFile('public/icons/icon-192-v2.png');
await sharp(buf).resize(180).png().toFile('public/icons/apple-touch-icon-v2.png');
