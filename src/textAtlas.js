import * as THREE from 'three';
import { LANGUAGES } from './languages.js';

/**
 * Generates a high-resolution WebGL texture atlas containing all 120 "I love you"
 * phrases along with tightly measured UV rectangles and aspect ratios per phrase.
 */
export function createTextAtlas(maxTextureSize = 4096) {
  const cols = 8;
  const rows = 15; // 8 * 15 = 120 cells
  const width = maxTextureSize >= 4096 ? 4096 : 2048;
  const height = maxTextureSize >= 4096 ? 2048 : 1024;

  const cellW = Math.floor(width / cols);
  const cellH = Math.floor(height / rows);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, width, height);

  const baseFontPx = Math.round(cellH * 0.44);
  const maxTextW = cellW - 24;
  const fontStack =
    '"Inter", "Segoe UI", "Noto Sans", "Noto Sans Arabic", "Noto Sans Devanagari", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif';

  const entries = [];

  for (let i = 0; i < LANGUAGES.length; i++) {
    const [lang, phrase] = LANGUAGES[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x0 = col * cellW;
    const y0 = row * cellH;
    const cx = x0 + cellW * 0.5;
    const cy = y0 + cellH * 0.5;

    let fontSize = baseFontPx;
    ctx.font = `600 ${fontSize}px ${fontStack}`;
    let metrics = ctx.measureText(phrase);

    while (metrics.width > maxTextW && fontSize > 14) {
      fontSize -= 2;
      ctx.font = `600 ${fontSize}px ${fontStack}`;
      metrics = ctx.measureText(phrase);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(phrase, cx, cy);

    const padX = 10;
    const padY = 8;
    const tightW = Math.min(cellW - 4, Math.max(24, metrics.width + padX * 2));
    const tightH = Math.min(cellH - 4, fontSize * 1.35 + padY * 2);

    const boxX = cx - tightW * 0.5;
    const boxY = cy - tightH * 0.5;

    // Convert canvas top-left Y to WebGL bottom-left V
    const u0 = boxX / width;
    const uW = tightW / width;
    const vTop = 1.0 - boxY / height;
    const vH = tightH / height;
    const v0 = vTop - vH;

    entries.push({
      index: i,
      lang,
      phrase,
      uvRect: [u0, v0, uW, vH],
      aspect: tightW / tightH,
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;

  return { texture, entries };
}
