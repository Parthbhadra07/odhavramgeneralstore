import type { Product } from "@/types/database";
import { formatThermalNumber } from "@/utils/format";
import {
  AD_FORMATS,
  AD_TEMPLATES,
  AD_THEME_COLORS,
  type AdAnimationStyle,
  type AdFormatId,
  type AdTemplateId,
  type AdThemeColor,
  type AiLayoutStyle,
  type AiMotifStyle,
} from "@/utils/ad-templates";

export {
  AD_FORMATS,
  AD_TEMPLATES,
  AD_THEME_COLORS,
  type AdAnimationStyle,
  type AdFormatId,
  type AdTemplateId,
  type AdThemeColor,
  type AiLayoutStyle,
  type AiMotifStyle,
};

export interface AdDesignState {
  format: AdFormatId;
  template: AdTemplateId;
  theme: AdThemeColor;
  aiLayout?: AiLayoutStyle;
  aiMotif?: AiMotifStyle;
  headline: string;
  subheadline: string;
  badgeText: string;
  ctaText: string;
  storeName: string;
  storePhone: string;
  storeAddress: string;
  logoUrl: string;
  customBgUrl?: string;
  showLogo: boolean;
  showMrp: boolean;
  showDiscountBadge: boolean;
  showStoreFooter: boolean;
  showHeadlineOverlay?: boolean;
  showProductOverlay?: boolean;
  showBadgeOverlay?: boolean;
  overlayScrimOpacity?: number;
  headlineSizeScale?: number;
  headlineYOffsetPct?: number;
  headlineColorOverride?: string;
  animationStyle: AdAnimationStyle;
  durationSec: number;
}

export interface LoadedAdAssets {
  logoImg: HTMLImageElement | null;
  bgImg: HTMLImageElement | null;
  productImgs: Map<string, HTMLImageElement | null>;
  cleanup: () => void;
}

function loadRawImage(src: string, crossOrigin?: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export async function loadAdAssets(
  logoUrl: string,
  products: Product[],
  customOverrides: Record<string, string>,
  customBgUrl?: string
): Promise<LoadedAdAssets> {
  const objectUrls: string[] = [];

  const loadSafe = async (rawSrc?: string | null): Promise<HTMLImageElement | null> => {
    const src = (rawSrc || "").trim();
    if (!src) return null;

    if (src.startsWith("data:") || src.startsWith("blob:") || src.startsWith("/")) {
      return await loadRawImage(src);
    }

    const direct = await loadRawImage(src, "anonymous");
    if (direct) return direct;

    try {
      const res = await fetch(src, { mode: "cors" });
      if (!res.ok) return null;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      objectUrls.push(objUrl);
      return await loadRawImage(objUrl);
    } catch {
      return null;
    }
  };

  const [logoImg, bgImg, ...loadedList] = await Promise.all([
    loadSafe(logoUrl || "/logo.png"),
    loadSafe(customBgUrl),
    ...products.map(async (p) => {
      const customSrc = customOverrides[p.id];
      const img = await loadSafe(customSrc || p.image_url);
      return [p.id, img] as const;
    }),
  ]);

  const productImgs = new Map<string, HTMLImageElement | null>(loadedList);

  return {
    logoImg,
    bgImg,
    productImgs,
    cleanup: () => {
      for (const u of objectUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {}
      }
    },
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawStarburst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outerR: number,
  innerR: number
) {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.lineTo(cx, cy - outerR);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines) break;
    }
  }
  if (lines.length < maxLines) lines.push(current);
  else if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth - 16) {
      lines[maxLines - 1] = last.slice(0, Math.max(4, last.length - 3)) + "...";
    }
  }
  return lines;
}

function drawContainedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null | undefined,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  scaleMult = 1
) {
  if (!img || !img.naturalWidth || !img.naturalHeight) {
    ctx.save();
    ctx.fillStyle = "rgba(148,163,184,0.16)";
    drawRoundedRect(ctx, boxX + boxW * 0.15, boxY + boxH * 0.15, boxW * 0.7, boxH * 0.7, 20);
    ctx.fill();
    ctx.fillStyle = "#64748b";
    ctx.font = `700 ${Math.round(boxW * 0.08)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PRODUCT PHOTO", boxX + boxW / 2, boxY + boxH / 2);
    ctx.restore();
    return;
  }

  const ratio = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight) * scaleMult;
  const dw = img.naturalWidth * ratio;
  const dh = img.naturalHeight * ratio;
  const dx = boxX + (boxW - dw) / 2;
  const dy = boxY + (boxH - dh) / 2;

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.22)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number
) {
  const ratio = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * ratio;
  const dh = img.naturalHeight * ratio;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}

function isLightCanvasTemplate(state: AdDesignState): boolean {
  if (state.theme.isLight) return true;
  if (state.template === "holi-rang" || state.template === "canva-minimal-luxe" || state.template === "republic-independence") {
    return true;
  }
  return state.theme.id === "holi-pastel";
}

function drawAiMotif(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: AdDesignState,
  p: number,
  isAnim: boolean
) {
  const motif = state.aiMotif || "sparkles";
  const minDim = Math.min(w, h);
  const accent = state.theme.accent || "#facc15";

  ctx.save();
  if (motif === "sunburst" || motif === "rangoli") {
    ctx.translate(w / 2, h * 0.54);
    if (isAnim) ctx.rotate(p * Math.PI * 0.25);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    const rays = motif === "rangoli" ? 16 : 14;
    for (let i = 0; i < rays; i++) {
      const a1 = (i / rays) * Math.PI * 2;
      const a2 = ((i + 0.45) / rays) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a1) * Math.max(w, h), Math.sin(a1) * Math.max(w, h));
      ctx.lineTo(Math.cos(a2) * Math.max(w, h), Math.sin(a2) * Math.max(w, h));
      ctx.closePath();
      ctx.fill();
    }
    if (motif === "rangoli") {
      ctx.strokeStyle = "rgba(255,255,255,0.2)";
      ctx.lineWidth = 3;
      for (const rad of [0.22, 0.34, 0.45]) {
        ctx.beginPath();
        ctx.arc(0, 0, minDim * rad, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else if (motif === "waves") {
    ctx.fillStyle = "rgba(255,255,255,0.09)";
    for (let layer = 0; layer < 3; layer++) {
      const baseH = h * (0.42 + layer * 0.14);
      const shift = isAnim ? Math.sin(p * Math.PI * 2 + layer) * 18 : 0;
      ctx.beginPath();
      ctx.moveTo(0, baseH + shift);
      ctx.bezierCurveTo(w * 0.3, baseH - 70 - shift, w * 0.7, baseH + 70 + shift, w, baseH - 20);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
    }
  } else if (motif === "neon-grid") {
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 1.5;
    for (let gx = 0; gx < w; gx += 68) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += 68) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 5;
    drawRoundedRect(ctx, minDim * 0.025, minDim * 0.025, w - minDim * 0.05, h - minDim * 0.05, 24);
    ctx.stroke();
  } else if (motif === "botanical") {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    const leaves = [
      [0.08, 0.25, -0.5],
      [0.92, 0.28, 0.6],
      [0.06, 0.78, -0.35],
      [0.94, 0.75, 0.45],
    ];
    for (const [lx, ly, rot] of leaves) {
      ctx.save();
      ctx.translate(w * lx, h * ly);
      ctx.rotate(rot + (isAnim ? Math.sin(p * Math.PI * 2) * 0.08 : 0));
      ctx.beginPath();
      ctx.ellipse(0, 0, minDim * 0.055, minDim * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (motif === "confetti" || motif === "geometric") {
    const palette = [accent, "#ffffff", "#38bdf8", "#f472b6", "#4ade80"];
    for (let i = 0; i < 22; i++) {
      ctx.fillStyle = palette[i % palette.length];
      ctx.globalAlpha = 0.22;
      const cx = ((i * 197 + (isAnim ? p * 90 : 0)) % (w - 40)) + 20;
      const cy = ((i * 277) % (h - 40)) + 20;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(i * 0.7 + (isAnim ? p * Math.PI : 0));
      if (motif === "geometric" && i % 2 === 0) {
        ctx.fillRect(-14, -14, 28, 28);
      } else {
        ctx.fillRect(-16, -6, 32, 12);
      }
      ctx.restore();
    }
  } else if (motif === "lanterns") {
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 2;
    for (const [lx, drop] of [
      [0.14, 0.20],
      [0.86, 0.22],
    ]) {
      const sway = isAnim ? Math.sin(p * Math.PI * 2 + lx * 5) * 6 : 0;
      const x = w * lx + sway;
      const y = h * drop;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.8;
      drawRoundedRect(ctx, x - 20, y, 40, 52, 14);
      ctx.fill();
    }
  } else {
    // bokeh & sparkles
    ctx.fillStyle = accent;
    for (let i = 0; i < 18; i++) {
      ctx.globalAlpha = motif === "bokeh" ? 0.12 : 0.26;
      const bx = ((i * 223 + (isAnim ? p * 60 : 0)) % (w - 30)) + 15;
      const by = ((i * 311) % (h - 30)) + 15;
      const rad = motif === "bokeh" ? 18 + (i % 5) * 14 : 9 + (i % 4) * 5;
      if (motif === "bokeh") {
        ctx.beginPath();
        ctx.arc(bx, by, rad, 0, Math.PI * 2);
        ctx.fill();
      } else {
        drawStarburst(ctx, bx, by, 4, rad, rad * 0.35);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/** Paints distinct Canva/Festival vector backgrounds & decorative scenes. */
function drawTemplateBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  state: AdDesignState,
  assets: LoadedAdAssets,
  p: number,
  isAnim: boolean
) {
  const { theme, template } = state;
  const minDim = Math.min(w, h);

  if (assets.bgImg) {
    drawCoverImage(ctx, assets.bgImg, w, h);
    const scrimOpacity = state.overlayScrimOpacity ?? 0.52;
    if (scrimOpacity > 0.01) {
      // Top and bottom contrast scrims keep text sharp while showcasing center AI artwork
      const topScrim = ctx.createLinearGradient(0, 0, 0, h * 0.42);
      topScrim.addColorStop(0, `rgba(0,0,0,${Math.min(0.85, scrimOpacity).toFixed(2)})`);
      topScrim.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, w, h * 0.42);

      const botScrim = ctx.createLinearGradient(0, h * 0.65, 0, h);
      botScrim.addColorStop(0, "rgba(0,0,0,0)");
      botScrim.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, scrimOpacity * 0.9).toFixed(2)})`);
      ctx.fillStyle = botScrim;
      ctx.fillRect(0, h * 0.65, w, h * 0.35);
    }
    return;
  }

  if (template === "ai-custom") {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, theme.bgStart);
    if (theme.bgMid) grad.addColorStop(0.5, theme.bgMid);
    grad.addColorStop(1, theme.bgEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    drawAiMotif(ctx, w, h, state, p, isAnim);
    return;
  }

  // Base gradient per template style
  if (template === "canva-minimal-luxe") {
    ctx.fillStyle = "#f7f3eb";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#1f2937";
    ctx.lineWidth = Math.max(3, Math.round(minDim * 0.004));
    drawRoundedRect(ctx, minDim * 0.025, minDim * 0.025, w - minDim * 0.05, h - minDim * 0.05, 8);
    ctx.stroke();
    return;
  }

  if (template === "holi-rang") {
    ctx.fillStyle = "#fffdf7";
    ctx.fillRect(0, 0, w, h);
    const splashes = [
      { x: 0.12, y: 0.15, r: 0.16, c: "rgba(236,72,153,0.26)" },
      { x: 0.88, y: 0.14, r: 0.18, c: "rgba(6,182,212,0.25)" },
      { x: 0.10, y: 0.84, r: 0.17, c: "rgba(250,204,21,0.34)" },
      { x: 0.90, y: 0.82, r: 0.16, c: "rgba(34,197,94,0.25)" },
      { x: 0.50, y: 0.25, r: 0.22, c: "rgba(249,115,22,0.16)" },
      { x: 0.26, y: 0.55, r: 0.11, c: "rgba(168,85,247,0.20)" },
      { x: 0.76, y: 0.58, r: 0.12, c: "rgba(236,72,153,0.18)" },
    ];
    for (let i = 0; i < splashes.length; i++) {
      const s = splashes[i];
      const wobble = isAnim ? Math.sin(p * Math.PI * 2 + i) * 10 : 0;
      ctx.fillStyle = s.c;
      ctx.beginPath();
      ctx.arc(w * s.x + wobble, h * s.y, minDim * s.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(w * s.x - minDim * s.r * 0.65, h * s.y + minDim * s.r * 0.45, minDim * s.r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (template === "republic-independence") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    // Saffron top swoosh
    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, 0);
    ctx.lineTo(w, h * 0.22);
    ctx.quadraticCurveTo(w * 0.5, h * 0.30, 0, h * 0.18);
    ctx.closePath();
    ctx.fill();

    // India Green bottom swoosh
    ctx.fillStyle = "#15803d";
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(w, h);
    ctx.lineTo(w, h * 0.78);
    ctx.quadraticCurveTo(w * 0.5, h * 0.70, 0, h * 0.82);
    ctx.closePath();
    ctx.fill();

    // Subtle Ashoka Chakra watermark
    ctx.save();
    ctx.strokeStyle = "rgba(30,58,138,0.09)";
    ctx.lineWidth = 4;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const cr = minDim * 0.26;
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + (isAnim ? p * Math.PI * 0.5 : 0);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * cr, cy + Math.sin(a) * cr);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (template === "canva-split-magazine") {
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = theme.bgStart;
    if (w >= h) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w * 0.48, 0);
      ctx.lineTo(w * 0.42, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w, 0);
      ctx.lineTo(w, h * 0.43);
      ctx.lineTo(0, h * 0.49);
      ctx.closePath();
      ctx.fill();
    }
    return;
  }

  if (template === "sankranti-kites") {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, "#0284c7");
    skyGrad.addColorStop(0.55, "#38bdf8");
    skyGrad.addColorStop(1, "#facc15");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Draw flying kites
    const kites = [
      { x: 0.14, y: 0.24, s: 0.085, color: "#ef4444", rot: -0.35 },
      { x: 0.87, y: 0.20, s: 0.095, color: "#ec4899", rot: 0.28 },
      { x: 0.10, y: 0.72, s: 0.065, color: "#22c55e", rot: -0.2 },
      { x: 0.88, y: 0.68, s: 0.075, color: "#f97316", rot: 0.35 },
    ];
    for (let i = 0; i < kites.length; i++) {
      const k = kites[i];
      const bob = isAnim ? Math.sin(p * Math.PI * 2 + i * 1.5) * 14 : 0;
      const ks = minDim * k.s;
      ctx.save();
      ctx.translate(w * k.x, h * k.y + bob);
      ctx.rotate(k.rot);
      ctx.fillStyle = k.color;
      ctx.beginPath();
      ctx.moveTo(0, -ks);
      ctx.lineTo(ks * 0.75, 0);
      ctx.lineTo(0, ks);
      ctx.lineTo(-ks * 0.75, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.65)";
      ctx.lineWidth = 2;
      ctx.stroke();
      // Tail triangle
      ctx.beginPath();
      ctx.moveTo(0, ks);
      ctx.lineTo(-ks * 0.25, ks * 1.35);
      ctx.lineTo(ks * 0.25, ks * 1.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    return;
  }

  // Rich theme gradient base for all other templates
  const grad = ctx.createLinearGradient(0, 0, w, h);
  if (template === "diwali-dhamaka") {
    grad.addColorStop(0, "#2e0830");
    grad.addColorStop(0.55, "#5b0b2d");
    grad.addColorStop(1, "#9a3412");
  } else if (template === "navratri-garba") {
    grad.addColorStop(0, "#4c1d95");
    grad.addColorStop(1, "#be185d");
  } else if (template === "eid-mubarak") {
    grad.addColorStop(0, "#022c22");
    grad.addColorStop(1, "#047857");
  } else if (template === "canva-neon-flash") {
    grad.addColorStop(0, "#090d16");
    grad.addColorStop(1, "#0f172a");
  } else {
    grad.addColorStop(0, theme.bgStart);
    grad.addColorStop(1, theme.bgEnd);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Template-specific vector decorations
  if (template === "diwali-dhamaka") {
    // Golden mandala halo behind center
    ctx.save();
    ctx.translate(w / 2, h * 0.52);
    if (isAnim) ctx.rotate(p * Math.PI * 0.25);
    ctx.strokeStyle = "rgba(250,204,21,0.18)";
    ctx.lineWidth = 3;
    for (let r = 0.18; r <= 0.42; r += 0.08) {
      ctx.beginPath();
      ctx.arc(0, 0, minDim * r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * minDim * 0.14, Math.sin(ang) * minDim * 0.14);
      ctx.lineTo(Math.cos(ang) * minDim * 0.44, Math.sin(ang) * minDim * 0.44);
      ctx.stroke();
    }
    ctx.restore();

    // Lit Diyas at bottom left & bottom right
    const flicker = isAnim ? 1 + Math.sin(p * Math.PI * 10) * 0.15 : 1;
    for (const dx of [w * 0.12, w * 0.88]) {
      const dy = h * 0.83;
      const ds = minDim * 0.055;
      ctx.save();
      ctx.translate(dx, dy);
      // Warm glow
      const fg = ctx.createRadialGradient(0, -ds * 0.5, 2, 0, -ds * 0.5, ds * 1.4 * flicker);
      fg.addColorStop(0, "rgba(253,224,71,0.55)");
      fg.addColorStop(1, "rgba(253,224,71,0)");
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(0, -ds * 0.5, ds * 1.4 * flicker, 0, Math.PI * 2);
      ctx.fill();
      // Flame
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.ellipse(0, -ds * 0.55, ds * 0.22, ds * 0.45 * flicker, 0, 0, Math.PI * 2);
      ctx.fill();
      // Earthen bowl
      ctx.fillStyle = "#d97706";
      ctx.beginPath();
      ctx.ellipse(0, 0, ds, ds * 0.42, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  } else if (template === "navratri-garba") {
    // Festive colorful Toran bunting triangles near top
    const colors = ["#facc15", "#22c55e", "#38bdf8", "#f97316", "#fde047"];
    const flagCount = 12;
    const fw = w / flagCount;
    for (let i = 0; i < flagCount; i++) {
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.moveTo(i * fw, 0);
      ctx.lineTo((i + 1) * fw, 0);
      ctx.lineTo((i + 0.5) * fw, minDim * 0.048);
      ctx.closePath();
      ctx.fill();
    }
  } else if (template === "eid-mubarak") {
    // Golden Crescent Moon & Stars
    ctx.save();
    ctx.fillStyle = "#fde047";
    const mx = w * 0.86;
    const my = h * 0.24;
    const mr = minDim * 0.07;
    ctx.beginPath();
    ctx.arc(mx, my, mr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#033b2e";
    ctx.beginPath();
    ctx.arc(mx + mr * 0.35, my - mr * 0.15, mr * 0.88, 0, Math.PI * 2);
    ctx.fill();

    // Decorative stars
    ctx.fillStyle = "rgba(253,224,71,0.55)";
    for (const [sx, sy, sr] of [
      [0.14, 0.26, 12],
      [0.22, 0.19, 8],
      [0.75, 0.20, 10],
      [0.12, 0.76, 11],
      [0.88, 0.75, 11],
    ]) {
      drawStarburst(ctx, w * sx, h * sy, 5, sr, sr * 0.4);
      ctx.fill();
    }
    ctx.restore();
  } else if (template === "canva-neon-flash") {
    // Cyber dark grid + neon angled speed lines
    ctx.save();
    ctx.strokeStyle = "rgba(34,211,238,0.10)";
    ctx.lineWidth = 1.5;
    for (let gx = 0; gx < w; gx += 64) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += 64) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 6;
    drawRoundedRect(ctx, minDim * 0.025, minDim * 0.025, w - minDim * 0.05, h - minDim * 0.05, 22);
    ctx.stroke();
    ctx.restore();
  } else if (template === "canva-weekend-fresh") {
    // Crisp organic cream lower wave
    ctx.save();
    ctx.fillStyle = "#ecfdf5";
    ctx.beginPath();
    ctx.moveTo(0, h * 0.42);
    ctx.bezierCurveTo(w * 0.35, h * 0.33, w * 0.65, h * 0.52, w, h * 0.40);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  } else if (template === "canva-supermarket") {
    // Sunburst rays + yellow dashed coupon border
    ctx.save();
    ctx.translate(w / 2, h * 0.5);
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    for (let i = 0; i < 12; i++) {
      const a1 = (i / 12) * Math.PI * 2;
      const a2 = ((i + 0.5) / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a1) * Math.max(w, h), Math.sin(a1) * Math.max(w, h));
      ctx.lineTo(Math.cos(a2) * Math.max(w, h), Math.sin(a2) * Math.max(w, h));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.setLineDash([16, 12]);
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 5;
    drawRoundedRect(ctx, minDim * 0.025, minDim * 0.025, w - minDim * 0.05, h - minDim * 0.05, 24);
    ctx.stroke();
    ctx.restore();
  } else if (template === "xmas-newyear") {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.28)";
    for (let i = 0; i < 24; i++) {
      const sx = ((i * 173) % (w - 40)) + 20;
      const sy = ((i * 251 + (isAnim ? p * 180 : 0)) % (h - 40)) + 20;
      ctx.beginPath();
      ctx.arc(sx, sy, 4 + (i % 3) * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (template === "rakhi-special") {
    // Warm golden ornamental ring corner flourishes
    ctx.save();
    ctx.strokeStyle = "rgba(250,204,21,0.35)";
    ctx.lineWidth = 4;
    for (const [cx, cy] of [
      [0.08, 0.18],
      [0.92, 0.18],
      [0.08, 0.84],
      [0.92, 0.84],
    ]) {
      ctx.beginPath();
      ctx.arc(w * cx, h * cy, minDim * 0.09, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  } else {
    // Festive subtle circles
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    for (let i = 0; i < 12; i++) {
      const cx = ((i * 211 + (isAnim ? p * 80 : 0)) % (w + 60)) - 30;
      const cy = ((i * 317) % (h + 60)) - 30;
      ctx.beginPath();
      ctx.arc(cx, cy, 12 + (i % 4) * 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * Draws either a static high-res photo frame (progress = null)
 * or an animated video frame (progress = 0..1) onto the target canvas.
 */
export function drawAdFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: AdDesignState,
  products: Product[],
  assets: LoadedAdAssets,
  progress: number | null = null
) {
  const { theme } = state;
  const isAnim = progress !== null;
  const p = progress ?? 1;
  const minDim = Math.min(width, height);
  const pad = Math.round(minDim * 0.055);
  const lightCanvas = isLightCanvasTemplate(state);

  ctx.clearRect(0, 0, width, height);

  // 1. Background artwork
  drawTemplateBackground(ctx, width, height, state, assets, p, isAnim);

  // 2. Top Store Brand Pill + Promo Badge
  const headerTop = pad;
  const headerH = Math.round(minDim * 0.082);
  const introSlide = isAnim ? (1 - easeOutCubic(Math.min(1, p * 4))) * -26 : 0;

  ctx.save();
  ctx.translate(0, introSlide);

  if (state.showLogo) {
    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(0,0,0,0.14)";
    ctx.shadowBlur = 12;
    const pillW = Math.min(width * 0.56, Math.round(minDim * 0.52));
    drawRoundedRect(ctx, pad, headerTop, pillW, headerH, headerH / 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    const logoBoxSize = Math.round(headerH * 0.72);
    const logoX = pad + Math.round(headerH * 0.16);
    const logoY = headerTop + (headerH - logoBoxSize) / 2;
    if (assets.logoImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(logoX + logoBoxSize / 2, logoY + logoBoxSize / 2, logoBoxSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(assets.logoImg, logoX, logoY, logoBoxSize, logoBoxSize);
      ctx.restore();
    }

    ctx.fillStyle = "#111827";
    ctx.font = `900 ${Math.round(headerH * 0.34)}px sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const textX = logoX + logoBoxSize + 14;
    const maxNameW = pillW - (textX - pad) - 18;
    let displayTitle = state.storeName.toUpperCase();
    while (ctx.measureText(displayTitle).width > maxNameW && displayTitle.length > 6) {
      displayTitle = displayTitle.slice(0, -4) + "...";
    }
    ctx.fillText(displayTitle, textX, headerTop + headerH / 2 + 1);
  }

  if (state.showBadgeOverlay !== false && state.badgeText.trim()) {
    const tagTxt = state.badgeText.trim().toUpperCase();
    ctx.font = `900 ${Math.round(headerH * 0.32)}px sans-serif`;
    const tagW = Math.min(width * 0.38, ctx.measureText(tagTxt).width + 44);
    const tagX = width - pad - tagW;
    ctx.fillStyle = theme.badgeBg;
    drawRoundedRect(ctx, tagX, headerTop, tagW, headerH, headerH / 2);
    ctx.fill();

    ctx.fillStyle = theme.badgeText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tagTxt, tagX + tagW / 2, headerTop + headerH / 2 + 1);
  }
  ctx.restore();

  // 3. Headline & Subheadline
  const isBanner = state.format === "banner";
  const hasHeaderPill = state.showLogo || (state.showBadgeOverlay !== false && Boolean(state.badgeText.trim()));
  const baseHeadY = hasHeaderPill
    ? headerTop + headerH + Math.round(height * (isBanner ? 0.03 : 0.024))
    : pad;
  const extraY = Math.round(((state.headlineYOffsetPct ?? 0) / 100) * (height * 0.72));
  const headY = baseHeadY + extraY;
  const sizeMult = Math.max(0.6, Math.min(1.8, state.headlineSizeScale ?? 1));
  const headSize = Math.round(minDim * (isBanner ? 0.064 : 0.060) * sizeMult);
  const subSize = Math.round(minDim * 0.029 * Math.min(1.3, sizeMult));

  const hasBgImg = Boolean(assets.bgImg);
  const useLightHeaderText = !hasBgImg && lightCanvas;

  let curY = baseHeadY;
  if (state.showHeadlineOverlay !== false && (state.headline.trim() || state.subheadline.trim())) {
    ctx.save();
    if (isAnim) {
      ctx.globalAlpha = easeOutCubic(Math.min(1, p * 3.5));
    }
    ctx.fillStyle = state.headlineColorOverride
      ? state.headlineColorOverride
      : hasBgImg
      ? theme.accent
      : state.template === "canva-minimal-luxe"
      ? "#111827"
      : state.template === "republic-independence"
      ? "#1e3a8a"
      : state.template === "holi-rang"
      ? "#be185d"
      : state.template === "canva-split-magazine" && width < height
      ? "#facc15"
      : theme.accent;
    ctx.font = `900 ${headSize}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    if (!useLightHeaderText) {
      ctx.shadowColor = "rgba(0,0,0,0.48)";
      ctx.shadowBlur = 16;
    }

    const headlineLines = state.headline.trim()
      ? wrapTextLines(ctx, state.headline.trim(), width - pad * 2, 2)
      : [];
    curY = headY;
    for (const line of headlineLines) {
      ctx.fillText(line.toUpperCase(), width / 2, curY);
      curY += Math.round(headSize * 1.12);
    }

    if (state.subheadline.trim()) {
      ctx.shadowBlur = useLightHeaderText ? 0 : 10;
      ctx.fillStyle = useLightHeaderText
        ? "#374151"
        : !hasBgImg && state.template === "canva-split-magazine" && width >= height
        ? "#1e293b"
        : "rgba(255,255,255,0.95)";
      ctx.font = `700 ${subSize}px sans-serif`;
      ctx.fillText(state.subheadline.trim(), width / 2, curY + 6);
      curY += Math.round(subSize * 1.35);
    }
    ctx.restore();
  }

  // 4. Footer CTA bar geometry
  const footerH = state.showStoreFooter ? Math.round(minDim * 0.112) : 0;
  const footerY = height - footerH - (state.showStoreFooter ? pad * 0.55 : 0);

  const stageTop = curY + Math.round(minDim * 0.022);
  const stageBottom = (state.showStoreFooter ? footerY : height - pad) - Math.round(minDim * 0.022);
  const stageH = Math.max(180, stageBottom - stageTop);
  const stageW = width - pad * 2;

  const activeProducts = products.slice(0, 4);
  if (state.showProductOverlay !== false && activeProducts.length > 0) {
    const useSlideshowSingle =
      isAnim && state.animationStyle === "slideshow" && activeProducts.length > 1;

    if (useSlideshowSingle) {
      const slideIdx = Math.min(
        activeProducts.length - 1,
        Math.floor(p * activeProducts.length)
      );
      const localProgress = p * activeProducts.length - slideIdx;
      const slideProduct = activeProducts[slideIdx];
      drawSingleSpotlightCard(
        ctx,
        pad,
        stageTop,
        stageW,
        stageH,
        slideProduct,
        assets.productImgs.get(slideProduct.id),
        state,
        localProgress,
        isBanner,
        hasBgImg
      );
    } else if (activeProducts.length === 1) {
      drawSingleSpotlightCard(
        ctx,
        pad,
        stageTop,
        stageW,
        stageH,
        activeProducts[0],
        assets.productImgs.get(activeProducts[0].id),
        state,
        progress,
        isBanner,
        hasBgImg
      );
    } else {
      drawMultiProductGrid(
        ctx,
        pad,
        stageTop,
        stageW,
        stageH,
        activeProducts,
        assets,
        state,
        progress,
        hasBgImg
      );
    }
  }

  // 5. Bottom Store Contact / CTA Bar
  if (state.showStoreFooter) {
    ctx.save();
    ctx.fillStyle =
      state.template === "canva-minimal-luxe"
        ? "#111827"
        : state.template === "republic-independence"
        ? "rgba(21,128,61,0.92)"
        : "rgba(0,0,0,0.45)";
    drawRoundedRect(ctx, pad, footerY, width - pad * 2, footerH, 20);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const ctaSize = Math.round(footerH * 0.30);
    const contactSize = Math.round(footerH * 0.22);

    ctx.fillStyle =
      state.template === "canva-minimal-luxe" ? "#fde047" : theme.accent;
    ctx.font = `900 ${ctaSize}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      (state.ctaText || "VISIT STORE OR ORDER ONLINE TODAY!").toUpperCase(),
      width / 2,
      footerY + footerH * 0.36
    );

    const infoLine = [
      state.storePhone ? `Ph: ${state.storePhone}` : "",
      state.storeAddress || "",
    ]
      .filter(Boolean)
      .join("  •  ");
    if (infoLine) {
      ctx.fillStyle = "#ffffff";
      ctx.font = `600 ${contactSize}px sans-serif`;
      let trimmedInfo = infoLine;
      const maxW = width - pad * 2 - 36;
      while (ctx.measureText(trimmedInfo).width > maxW && trimmedInfo.length > 12) {
        trimmedInfo = trimmedInfo.slice(0, -4) + "...";
      }
      ctx.fillText(trimmedInfo, width / 2, footerY + footerH * 0.72);
    }
    ctx.restore();
  }

  if (isAnim && state.animationStyle === "zoom-pulse") {
    ctx.save();
    const sweepX = -width * 0.4 + p * (width * 1.8);
    const sweepGrad = ctx.createLinearGradient(sweepX, 0, sweepX + width * 0.22, height);
    sweepGrad.addColorStop(0, "rgba(255,255,255,0)");
    sweepGrad.addColorStop(0.5, "rgba(255,255,255,0.09)");
    sweepGrad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = sweepGrad;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

function drawSingleSpotlightCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  product: Product,
  img: HTMLImageElement | null | undefined,
  state: AdDesignState,
  progress: number | null,
  isBanner: boolean,
  hasBgImg = false
) {
  const { theme, template, aiLayout } = state;
  const isAnim = progress !== null;
  const p = progress ?? 1;
  const isDarkCard = template === "canva-neon-flash" || theme.id === "midnight-luxury";
  const innerPad = Math.round(Math.min(w, h) * 0.055);
  const selling = Number(product.selling_price ?? product.price ?? 0);
  const mrpRaw = Number(product.mrp ?? 0);
  const mrp = mrpRaw > 0 ? mrpRaw : selling;
  const hasDiscount = mrp > selling && selling > 0;
  const discountPct = hasDiscount ? Math.round(((mrp - selling) / mrp) * 100) : 0;

  const imgScale = isAnim
    ? state.animationStyle === "ken-burns"
      ? 0.94 + p * 0.10
      : 0.96 + Math.sin(p * Math.PI * 2) * 0.035
    : 1;

  const activeAiLayout: AiLayoutStyle | null =
    template === "ai-custom"
      ? aiLayout || "floating-podium"
      : hasBgImg
      ? "floating-podium"
      : null;

  // Fresh AI & Custom-Artwork Showcase Layouts (let background artwork shine instead of flat white box)
  if (activeAiLayout === "floating-podium") {
    // Radial spotlight glow behind product cutout
    const glowCx = isBanner ? x + w * 0.28 : x + w * 0.5;
    const glowCy = isBanner ? y + h * 0.5 : y + h * 0.36;
    const glowR = Math.min(w, h) * 0.42;
    const glow = ctx.createRadialGradient(glowCx, glowCy, 10, glowCx, glowCy, glowR);
    glow.addColorStop(0, "rgba(255,255,255,0.85)");
    glow.addColorStop(0.55, "rgba(255,255,255,0.28)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.save();
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(glowCx, glowCy, glowR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (isBanner) {
      const imgW = Math.round(w * 0.46);
      drawContainedImage(ctx, img, x + innerPad, y + innerPad * 0.5, imgW, h - innerPad, imgScale);

      const panelX = x + innerPad + imgW + innerPad * 0.5;
      const panelW = w - imgW - innerPad * 1.5;
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.80)";
      drawRoundedRect(ctx, panelX, y + innerPad * 0.5, panelW, h - innerPad, 26);
      ctx.fill();
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();

      drawSpotlightInfo(
        ctx,
        panelX + innerPad,
        y + innerPad,
        panelW - innerPad * 2,
        h - innerPad * 2,
        product,
        mrp,
        selling,
        hasDiscount,
        discountPct,
        state,
        progress,
        "left",
        true
      );
    } else {
      const imgAreaH = Math.round(h * 0.58);
      drawContainedImage(ctx, img, x + innerPad, y + innerPad * 0.4, w - innerPad * 2, imgAreaH - innerPad * 0.6, imgScale);

      const barH = Math.max(150, h - imgAreaH - innerPad * 0.6);
      const barY = y + h - barH;
      ctx.save();
      ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
      ctx.shadowColor = "rgba(0,0,0,0.34)";
      ctx.shadowBlur = 24;
      drawRoundedRect(ctx, x + innerPad * 0.3, barY, w - innerPad * 0.6, barH, 28);
      ctx.fill();
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();

      drawSpotlightInfo(
        ctx,
        x + innerPad,
        barY + innerPad * 0.45,
        w - innerPad * 2,
        barH - innerPad * 0.9,
        product,
        mrp,
        selling,
        hasDiscount,
        discountPct,
        state,
        progress,
        "center",
        true
      );
    }
  } else if (activeAiLayout === "editorial-split") {
    const leftW = Math.round(w * 0.46);
    const rightX = x + leftW + innerPad * 0.6;
    const rightW = w - leftW - innerPad * 0.6;

    ctx.save();
    ctx.fillStyle = isDarkCard ? "rgba(15,23,42,0.88)" : "rgba(255,255,255,0.92)";
    ctx.shadowColor = "rgba(0,0,0,0.25)";
    ctx.shadowBlur = 26;
    drawRoundedRect(ctx, x, y, leftW, h, 26);
    ctx.fill();
    drawRoundedRect(ctx, rightX, y, rightW, h, 26);
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    drawSpotlightInfo(
      ctx,
      x + innerPad * 0.8,
      y + innerPad,
      leftW - innerPad * 1.6,
      h - innerPad * 2,
      product,
      mrp,
      selling,
      hasDiscount,
      discountPct,
      state,
      progress,
      "left",
      isDarkCard
    );
    drawContainedImage(ctx, img, rightX + innerPad * 0.5, y + innerPad * 0.5, rightW - innerPad, h - innerPad, imgScale);
  } else if (activeAiLayout === "arch-showcase") {
    // Ornate boutique arch framing the product
    const archW = Math.min(w * 0.88, h * 0.96);
    const archX = x + (w - archW) / 2;
    ctx.save();
    ctx.fillStyle = isDarkCard ? "rgba(17,24,39,0.90)" : "rgba(255,255,255,0.90)";
    ctx.shadowColor = "rgba(0,0,0,0.28)";
    ctx.shadowBlur = 28;
    ctx.beginPath();
    ctx.moveTo(archX, y + h);
    ctx.lineTo(archX, y + archW * 0.45);
    ctx.arc(archX + archW / 2, y + archW * 0.45, archW / 2, Math.PI, 0, false);
    ctx.lineTo(archX + archW, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    const imgAreaH = Math.round(h * 0.54);
    drawContainedImage(ctx, img, archX + innerPad, y + innerPad * 0.9, archW - innerPad * 2, imgAreaH - innerPad, imgScale);
    drawSpotlightInfo(
      ctx,
      archX + innerPad,
      y + imgAreaH + Math.round(innerPad * 0.3),
      archW - innerPad * 2,
      h - imgAreaH - innerPad * 1.3,
      product,
      mrp,
      selling,
      hasDiscount,
      discountPct,
      state,
      progress,
      "center",
      isDarkCard
    );
  } else if (activeAiLayout === "diagonal-ribbon") {
    // Dynamic tilted poster card
    ctx.save();
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(-0.025);
    ctx.fillStyle = isDarkCard ? "rgba(17,24,39,0.92)" : "rgba(255,255,255,0.92)";
    ctx.shadowColor = "rgba(0,0,0,0.32)";
    ctx.shadowBlur = 28;
    drawRoundedRect(ctx, -w * 0.47, -h * 0.47, w * 0.94, h * 0.94, 28);
    ctx.fill();
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    const imgAreaH = Math.round(h * (isBanner ? 0.86 : 0.55));
    if (isBanner) {
      const imgW = Math.round(w * 0.42);
      drawContainedImage(ctx, img, x + innerPad * 1.2, y + innerPad, imgW, h - innerPad * 2, imgScale);
      drawSpotlightInfo(ctx, x + imgW + innerPad * 2, y + innerPad, w - imgW - innerPad * 3, h - innerPad * 2, product, mrp, selling, hasDiscount, discountPct, state, progress, "left", isDarkCard);
    } else {
      drawContainedImage(ctx, img, x + innerPad * 1.2, y + innerPad, w - innerPad * 2.4, imgAreaH - innerPad, imgScale);
      drawSpotlightInfo(ctx, x + innerPad * 1.2, y + imgAreaH + innerPad * 0.3, w - innerPad * 2.4, h - imgAreaH - innerPad * 1.4, product, mrp, selling, hasDiscount, discountPct, state, progress, "center", isDarkCard);
    }
  } else {
    // Default & magazine-glass cards (with frosted glass for AI custom/minimal)
    ctx.save();
    if (activeAiLayout === "magazine-glass") {
      ctx.fillStyle = isDarkCard ? "rgba(17,24,39,0.82)" : "rgba(255,255,255,0.84)";
    } else {
      ctx.fillStyle = isDarkCard ? "#111827" : theme.cardBg;
    }
    ctx.shadowColor = "rgba(0,0,0,0.26)";
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 10;
    drawRoundedRect(ctx, x, y, w, h, template === "canva-minimal-luxe" ? 12 : 30);
    ctx.fill();
    if (isDarkCard || activeAiLayout === "magazine-glass") {
      ctx.strokeStyle = isDarkCard ? "#22d3ee" : theme.accent;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (template === "canva-minimal-luxe") {
      ctx.strokeStyle = "#e5e7eb";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();

    if (isBanner) {
      const imgW = Math.round(w * 0.44);
      const imgH = h - innerPad * 2;
      drawContainedImage(ctx, img, x + innerPad, y + innerPad, imgW, imgH, imgScale);

      const textColX = x + innerPad + imgW + innerPad;
      const textColW = w - imgW - innerPad * 3;
      drawSpotlightInfo(
        ctx,
        textColX,
        y + innerPad,
        textColW,
        h - innerPad * 2,
        product,
        mrp,
        selling,
        hasDiscount,
        discountPct,
        state,
        progress,
        "left",
        isDarkCard
      );
    } else {
      const imgAreaH = Math.round(h * 0.56);
      drawContainedImage(
        ctx,
        img,
        x + innerPad,
        y + innerPad,
        w - innerPad * 2,
        imgAreaH - innerPad,
        imgScale
      );

      drawSpotlightInfo(
        ctx,
        x + innerPad,
        y + imgAreaH + Math.round(innerPad * 0.3),
        w - innerPad * 2,
        h - imgAreaH - innerPad * 1.3,
        product,
        mrp,
        selling,
        hasDiscount,
        discountPct,
        state,
        progress,
        "center",
        isDarkCard
      );
    }
  }

  if (state.showDiscountBadge && discountPct > 0) {
    const pulse = isAnim ? 1 + Math.sin(p * Math.PI * 4) * 0.06 : 1;
    if (template === "canva-supermarket") {
      // Jagged yellow starburst discount badge
      const r = Math.round(Math.min(w, h) * 0.115);
      ctx.save();
      ctx.translate(x + innerPad + r * 0.9, y + innerPad + r * 0.9);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = "#facc15";
      drawStarburst(ctx, 0, 0, 14, r, r * 0.78);
      ctx.fill();
      ctx.strokeStyle = "#b91c1c";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = "#7f1d1d";
      ctx.font = `900 ${Math.round(r * 0.36)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${discountPct}%`, 0, -r * 0.12);
      ctx.font = `900 ${Math.round(r * 0.25)}px sans-serif`;
      ctx.fillText("OFF", 0, r * 0.22);
      ctx.restore();
    } else {
      const bw = Math.round(Math.min(w, h) * 0.22);
      const bh = Math.round(bw * 0.38);
      ctx.save();
      ctx.translate(x + innerPad + bw / 2, y + innerPad + bh / 2);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = "#e11d48";
      drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 ${Math.round(bh * 0.48)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${discountPct}% OFF`, 0, 1);
      ctx.restore();
    }
  }
}

function drawSpotlightInfo(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  product: Product,
  mrp: number,
  selling: number,
  hasDiscount: boolean,
  discountPct: number,
  state: AdDesignState,
  progress: number | null,
  align: "left" | "center",
  isDarkCard: boolean
) {
  const { theme, template } = state;
  const isAnim = progress !== null;
  const p = progress ?? 1;
  const titleSize = Math.round(Math.min(w * 0.082, h * 0.21, 56));
  const cx = align === "center" ? x + w / 2 : x;

  ctx.save();
  ctx.fillStyle = isDarkCard ? "#ffffff" : "#111827";
  ctx.font = `900 ${titleSize}px sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  const lines = wrapTextLines(ctx, product.name, w - 8, 2);
  let curY = y;
  for (const line of lines) {
    ctx.fillText(line, cx, curY);
    curY += Math.round(titleSize * 1.15);
  }

  const subParts = [
    product.unit ? `Pack: 1 ${product.unit}` : "",
    product.barcode ? `Code: ${product.barcode}` : "",
  ].filter(Boolean);
  if (subParts.length > 0) {
    const metaSize = Math.round(titleSize * 0.44);
    ctx.fillStyle = isDarkCard ? "#94a3b8" : "#6b7280";
    ctx.font = `600 ${metaSize}px sans-serif`;
    ctx.fillText(subParts.join("  •  "), cx, curY + 4);
    curY += Math.round(metaSize * 1.45);
  }

  const sealH = Math.min(h - (curY - y) - 6, Math.round(titleSize * 2.15));
  const sealW = Math.min(w, Math.round(sealH * 2.45));
  const sealX = align === "center" ? cx - sealW / 2 : x;
  const sealY = Math.max(curY + 8, y + h - sealH);
  const sealPulse = isAnim ? 1 + Math.sin(p * Math.PI * 3) * 0.03 : 1;

  ctx.save();
  ctx.translate(sealX + sealW / 2, sealY + sealH / 2);
  ctx.scale(sealPulse, sealPulse);

  if (template === "canva-minimal-luxe") {
    ctx.fillStyle = "#111827";
  } else {
    const sealGrad = ctx.createLinearGradient(-sealW / 2, -sealH / 2, sealW / 2, sealH / 2);
    sealGrad.addColorStop(0, theme.bgStart);
    sealGrad.addColorStop(1, theme.bgEnd);
    ctx.fillStyle = sealGrad;
  }
  drawRoundedRect(ctx, -sealW / 2, -sealH / 2, sealW, sealH, sealH / 2);
  ctx.fill();

  ctx.strokeStyle = template === "canva-minimal-luxe" ? "#fde047" : theme.accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (state.showMrp && hasDiscount) {
    const mrpSize = Math.round(sealH * 0.23);
    ctx.font = `700 ${mrpSize}px sans-serif`;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    const mrpText = `MRP ₹${formatThermalNumber(mrp)}`;
    ctx.fillText(mrpText, 0, -sealH * 0.20);
    const mw = ctx.measureText(mrpText).width;
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-mw / 2, -sealH * 0.20);
    ctx.lineTo(mw / 2, -sealH * 0.20);
    ctx.stroke();
  }

  const priceSize = Math.round(sealH * 0.44);
  ctx.font = `900 ${priceSize}px sans-serif`;
  ctx.fillStyle = template === "canva-minimal-luxe" ? "#fde047" : theme.accent;
  ctx.fillText(
    `₹${formatThermalNumber(selling)}/-`,
    0,
    state.showMrp && hasDiscount ? sealH * 0.14 : 2
  );

  if (discountPct > 0 && !state.showDiscountBadge) {
    ctx.font = `800 ${Math.round(sealH * 0.18)}px sans-serif`;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`SAVE ${discountPct}%`, 0, sealH * 0.36);
  }

  ctx.restore();
  ctx.restore();
}

function drawMultiProductGrid(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  products: Product[],
  assets: LoadedAdAssets,
  state: AdDesignState,
  progress: number | null,
  hasBgImg = false
) {
  const count = products.length;
  const isWide = state.format === "banner";
  const cols = isWide ? count : 2;
  const rows = Math.ceil(count / cols);
  const gap = Math.round(Math.min(w, h) * 0.032);
  const cardW = (w - gap * (cols - 1)) / cols;
  const cardH = (h - gap * (rows - 1)) / rows;
  const { theme, template } = state;
  const isDarkCard = template === "canva-neon-flash" || theme.id === "midnight-luxury";
  const isGlass = hasBgImg || template === "ai-custom";
  const isAnim = progress !== null;
  const p = progress ?? 1;

  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = x + col * (cardW + gap);
    const cy = y + row * (cardH + gap);
    const prod = products[i];
    const img = assets.productImgs.get(prod.id);
    const selling = Number(prod.selling_price ?? prod.price ?? 0);
    const mrpRaw = Number(prod.mrp ?? 0);
    const mrp = mrpRaw > 0 ? mrpRaw : selling;
    const hasDiscount = mrp > selling && selling > 0;
    const discountPct = hasDiscount ? Math.round(((mrp - selling) / mrp) * 100) : 0;

    ctx.save();
    if (isAnim) {
      const stagger = Math.min(1, Math.max(0, (p - i * 0.08) * 3));
      ctx.globalAlpha = easeOutCubic(stagger);
    }
    ctx.fillStyle = isDarkCard
      ? isGlass
        ? "rgba(17,24,39,0.86)"
        : "#111827"
      : isGlass
      ? "rgba(255,255,255,0.88)"
      : theme.cardBg;
    ctx.shadowColor = "rgba(0,0,0,0.24)";
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 8;
    drawRoundedRect(ctx, cx, cy, cardW, cardH, 22);
    ctx.fill();
    if (isDarkCard || isGlass) {
      ctx.strokeStyle = isDarkCard ? "#22d3ee" : theme.accent;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();

    const cPad = Math.round(Math.min(cardW, cardH) * 0.07);
    const imgH = Math.round(cardH * 0.54);
    const imgScale = isAnim ? 0.96 + Math.sin((p + i * 0.25) * Math.PI * 2) * 0.03 : 1;
    drawContainedImage(ctx, img, cx + cPad, cy + cPad, cardW - cPad * 2, imgH, imgScale);

    if (state.showDiscountBadge && discountPct > 0) {
      ctx.save();
      ctx.fillStyle = "#e11d48";
      const bw = Math.round(cardW * 0.36);
      const bh = Math.round(cardH * 0.11);
      drawRoundedRect(ctx, cx + cPad, cy + cPad, bw, bh, bh / 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = `900 ${Math.round(bh * 0.50)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`${discountPct}% OFF`, cx + cPad + bw / 2, cy + cPad + bh / 2 + 1);
      ctx.restore();
    }

    const textY = cy + cPad + imgH + Math.round(cPad * 0.45);
    const titleSz = Math.round(Math.min(cardW * 0.078, cardH * 0.088, 28));
    ctx.save();
    ctx.fillStyle = isDarkCard ? "#ffffff" : "#111827";
    ctx.font = `800 ${titleSz}px sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const tLines = wrapTextLines(ctx, prod.name, cardW - cPad * 2, 2);
    let ty = textY;
    for (const l of tLines) {
      ctx.fillText(l, cx + cardW / 2, ty);
      ty += Math.round(titleSz * 1.15);
    }

    const pillH = Math.min(cy + cardH - cPad - ty, Math.round(cardH * 0.18));
    const pillW = cardW - cPad * 2;
    const pillY = cy + cardH - cPad - pillH;
    ctx.fillStyle = template === "canva-minimal-luxe" ? "#111827" : theme.bgStart;
    drawRoundedRect(ctx, cx + cPad, pillY, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.textBaseline = "middle";
    const priceStr = `₹${formatThermalNumber(selling)}/-`;
    const priceSz = Math.round(pillH * 0.52);
    ctx.font = `900 ${priceSz}px sans-serif`;
    ctx.fillStyle = template === "canva-minimal-luxe" ? "#fde047" : theme.accent;
    if (state.showMrp && hasDiscount) {
      const mrpStr = `₹${formatThermalNumber(mrp)}`;
      ctx.fillText(`${mrpStr}  ${priceStr}`, cx + cardW / 2, pillY + pillH / 2 + 1);
    } else {
      ctx.fillText(priceStr, cx + cardW / 2, pillY + pillH / 2 + 1);
    }
    ctx.restore();
  }
}

export async function exportAdPhotoBlob(
  state: AdDesignState,
  products: Product[],
  assets: LoadedAdAssets
): Promise<Blob> {
  const formatSpec = AD_FORMATS.find((f) => f.id === state.format) ?? AD_FORMATS[0];
  const canvas = document.createElement("canvas");
  canvas.width = formatSpec.width;
  canvas.height = formatSpec.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  drawAdFrameToCanvas(ctx, formatSpec.width, formatSpec.height, state, products, assets, null);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not export PNG image"));
      },
      "image/png",
      1.0
    );
  });
}

function pickSupportedVideoMime(): { mimeType: string; extension: "mp4" | "webm" } {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("Video recording is not supported in this browser");
  }
  const candidates: { mime: string; ext: "mp4" | "webm" }[] = [
    { mime: "video/mp4;codecs=avc1", ext: "mp4" },
    { mime: "video/mp4", ext: "mp4" },
    { mime: "video/webm;codecs=vp9", ext: "webm" },
    { mime: "video/webm;codecs=vp8", ext: "webm" },
    { mime: "video/webm", ext: "webm" },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mime)) {
      return { mimeType: c.mime, extension: c.ext };
    }
  }
  return { mimeType: "", extension: "webm" };
}

export async function recordAdVideoBlob(
  state: AdDesignState,
  products: Product[],
  assets: LoadedAdAssets,
  onProgress?: (pct: number) => void
): Promise<{ blob: Blob; extension: "mp4" | "webm"; mimeType: string }> {
  const formatSpec = AD_FORMATS.find((f) => f.id === state.format) ?? AD_FORMATS[0];
  const canvas = document.createElement("canvas");
  const maxVideoDim = 1280;
  const scale = Math.min(1, maxVideoDim / Math.max(formatSpec.width, formatSpec.height));
  canvas.width = Math.round(formatSpec.width * scale);
  canvas.height = Math.round(formatSpec.height * scale);

  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");
  if (typeof canvas.captureStream !== "function") {
    throw new Error("Canvas video capture is not supported in this browser");
  }

  const { mimeType, extension } = pickSupportedVideoMime();
  const stream = canvas.captureStream(30);
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 })
    : new MediaRecorder(stream, { videoBitsPerSecond: 4_000_000 });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const durationMs = Math.max(3, Math.min(20, state.durationSec)) * 1000;

  return await new Promise((resolve, reject) => {
    recorder.onerror = () => reject(new Error("Video recording failed"));
    recorder.onstop = () => {
      const finalMime = recorder.mimeType || mimeType || "video/webm";
      const blob = new Blob(chunks, { type: finalMime });
      resolve({ blob, extension, mimeType: finalMime });
    };

    recorder.start(100);
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      drawAdFrameToCanvas(ctx, canvas.width, canvas.height, state, products, assets, progress);
      onProgress?.(Math.round(progress * 100));

      if (elapsed < durationMs) {
        requestAnimationFrame(tick);
      } else {
        setTimeout(() => {
          if (recorder.state !== "inactive") recorder.stop();
        }, 120);
      }
    };

    requestAnimationFrame(tick);
  });
}
