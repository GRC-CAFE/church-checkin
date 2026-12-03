import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const qrcode = require('../vendor/qrcode.cjs');

export function qrSvg(text, options = {}) {
  const { cellSize = 5, margin = 4 } = options;
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize, margin });
}
