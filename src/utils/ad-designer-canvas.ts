import type { Product } from "@/types/database";
import { formatThermalNumber } from "@/utils/format";

export type AdFormatId = "square" | "story" | "banner" | "portrait";
export type AdTemplateId = "mega-deal" | "fresh-market" | "festive-bumper" | "combo-showcase";
export type AdAnimationStyle = "zoom-pulse" | "slideshow" | "ken-burns";

export interface AdFormatSpec {
  id: AdFormatId;
  label: string;
  subtitle: string;
  width: number;
  height: number;
}

export const AD_FORMATS: AdFormatSpec[] = [
  { id: "square", label: "Square Post (1:1)", subtitle: "WhatsApp / Instagram / FB", width: 1080, height: 1080 },
  { id: "story", label: "Status / Reel (9:16)", subtitle: "WhatsApp Status / Reels / Shorts", width: 1080, height: 1920 },
  { id: "portrait", label: "Portrait Flyer (4:5)", subtitle: "Instagram Feed / Poster", width: 1080, height: 1350 },
  { id: "banner", label: "Wide Banner (16:9)", subtitle: "Website / YouTube / TV", width: 1280, height: 720 },
];

export interface AdThemeColor {
  id: string;
  label: string;
  bgStart: string;
  bgEnd: string;
  accent: string;
  badgeBg: string;
  badgeText: string;
  cardBg: string;
  textPrimary: string;
}

export const AD_THEME_COLORS: AdThemeColor[] = [
  {
    id: "crimson-gold",
    label: "Mega Red & Gold",
    bgStart: "#991b1b",
    bgEnd: "#dc2626",
    accent: "#facc15",
    badgeBg: "#fef08a",
    badgeText: "#7f1d1d",
    cardBg: "#ffffff",
    textPrimary: "#ffffff",
  },
  {
    id: "fresh-green",
    label: "Fresh Grocery Green",
    bgStart: "#064e3b",
    bgEnd: "#15803d",
    accent: "#fde047",
    badgeBg: "#fef08a",
    badgeText: "#14532d",
    cardBg: "#ffffff",
    textPrimary: "#ffffff",
  },
  {
    id: "royal-promo",
    label: "Royal Blue Deal",
    bgStart: "#1e3a8a",
    bgEnd: "#2563eb",
    accent: "#facc15",
    badgeBg: "#fef08a",
    badgeText: "#1e3a8a",
    cardBg: "#ffffff",
    textPrimary: "#ffffff",
  },
  {
    id: "festive-saffron",
    label: "Festive Saffron",
    bgStart: "#9a3412",
    bgEnd: "#ea580c",
    accent: "#fef08a",
    badgeBg: "#ffffff",
    badgeText: "#9a3412",
    cardBg: "#fffbeb",
    textPrimary: "#ffffff",
  },
  {
    id: "midnight-luxury",
    label: "Midnight Gold",
    bgStart: "#0f172a",
    bgEnd: "#1e293b",
    accent: "#f59e0b",
    badgeBg: "#facc15",
    badgeText: "#111827",
    cardBg: "#ffffff",
    textPrimary: "#ffffff",
  },
];

export interface AdDesignState {
  format: AdFormatId;
  template: AdTemplateId;
  theme: AdThemeColor;
  headline: string;
  subheadline: string;
  badgeText: string;
  ctaText: string;
  storeName: string;
  storePhone: string;
  storeAddress: string;
  logoUrl: string;
  showLogo: boolean;
  showMrp: boolean;
  showDiscountBadge: boolean;
  showStoreFooter: boolean;
  animationStyle: AdAnimationStyle;
  durationSec: number;
}

export interface LoadedAdAssets {
  logoImg: HTMLImageElement | null;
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
  customOverrides: Record<string, string>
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

    // CORS-safe fetch fallback so canvas export / MediaRecorder won't taint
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

  const [logoImg, ...loadedList] = await Promise.all([
    loadSafe(logoUrl || "/logo.png"),
    ...products.map(async (p) => {
      const customSrc = customOverrides[p.id];
      const img = await loadSafe(customSrc || p.image_url);
      return [p.id, img] as const;
    }),
  ]);

  const productImgs = new Map<string, HTMLImageElement | null>(loadedList);

  return {
    logoImg,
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
    // Draw clean fallback placeholder icon
    ctx.save();
    ctx.fillStyle = "#f1f5f9";
    drawRoundedRect(ctx, boxX + boxW * 0.15, boxY + boxH * 0.15, boxW * 0.7, boxH * 0.7, 20);
    ctx.fill();
    ctx.fillStyle = "#94a3b8";
    ctx.font = `700 ${Math.round(boxW * 0.09)}px sans-serif`;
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
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 12;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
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

  ctx.clearRect(0, 0, width, height);

  // 1. Background gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, theme.bgStart);
  grad.addColorStop(1, theme.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Template decorative geometry & ambient glow
  ctx.save();
  const glowShift = isAnim ? Math.sin(p * Math.PI * 2) * 35 : 0;
  const radGrad = ctx.createRadialGradient(
    width * 0.5 + glowShift,
    height * 0.42,
    minDim * 0.05,
    width * 0.5 + glowShift,
    height * 0.42,
    minDim * 0.65
  );
  radGrad.addColorStop(0, "rgba(255,255,255,0.20)");
  radGrad.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = radGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative dots / confetti for Festive & Mega Deal
  if (state.template === "festive-bumper" || state.template === "mega-deal") {
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    for (let i = 0; i < 16; i++) {
      const cx = ((i * 197 + (isAnim ? p * 90 : 0)) % (width + 80)) - 40;
      const cy = ((i * 313 + i * 37) % (height + 80)) - 40;
      const r = 10 + (i % 4) * 8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Optional outer frame for fresh-market / festive
  if (state.template === "fresh-market" || state.template === "festive-bumper") {
    ctx.save();
    ctx.strokeStyle =
      state.template === "festive-bumper"
        ? "rgba(250,204,21,0.45)"
        : "rgba(255,255,255,0.28)";
    ctx.lineWidth = Math.max(4, Math.round(minDim * 0.008));
    drawRoundedRect(ctx, pad * 0.45, pad * 0.45, width - pad * 0.9, height - pad * 0.9, 28);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Top Brand & Tag Pill Bar
  const headerTop = pad;
  const headerH = Math.round(minDim * 0.085);
  const introSlide = isAnim ? (1 - easeOutCubic(Math.min(1, p * 4))) * -30 : 0;

  ctx.save();
  ctx.translate(0, introSlide);

  if (state.showLogo) {
    ctx.fillStyle = "#ffffff";
    const pillW = Math.min(width * 0.56, Math.round(minDim * 0.52));
    drawRoundedRect(ctx, pad, headerTop, pillW, headerH, headerH / 2);
    ctx.fill();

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
    const storeTitle = state.storeName.toUpperCase();
    let displayTitle = storeTitle;
    while (ctx.measureText(displayTitle).width > maxNameW && displayTitle.length > 6) {
      displayTitle = displayTitle.slice(0, -4) + "...";
    }
    ctx.fillText(displayTitle, textX, headerTop + headerH / 2 + 1);
  }

  // Top-right Promo Tag Pill
  if (state.badgeText.trim()) {
    const tagTxt = state.badgeText.trim().toUpperCase();
    ctx.font = `900 ${Math.round(headerH * 0.32)}px sans-serif`;
    const tagW = Math.min(width * 0.36, ctx.measureText(tagTxt).width + 44);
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
  const headY = headerTop + headerH + Math.round(height * (isBanner ? 0.035 : 0.025));
  const headSize = Math.round(minDim * (isBanner ? 0.068 : 0.064));
  const subSize = Math.round(minDim * 0.03);

  ctx.save();
  if (isAnim) {
    const fade = easeOutCubic(Math.min(1, p * 3.5));
    ctx.globalAlpha = fade;
  }
  ctx.fillStyle = theme.accent;
  ctx.font = `900 ${headSize}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.shadowColor = "rgba(0,0,0,0.32)";
  ctx.shadowBlur = 12;
  const headlineLines = wrapTextLines(ctx, state.headline || "SPECIAL STORE OFFER", width - pad * 2, 2);
  let curY = headY;
  for (const line of headlineLines) {
    ctx.fillText(line.toUpperCase(), width / 2, curY);
    curY += Math.round(headSize * 1.12);
  }

  if (state.subheadline.trim()) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.font = `700 ${subSize}px sans-serif`;
    ctx.fillText(state.subheadline.trim(), width / 2, curY + 6);
    curY += Math.round(subSize * 1.35);
  }
  ctx.restore();

  // 4. Footer CTA band geometry
  const footerH = state.showStoreFooter ? Math.round(minDim * 0.115) : 0;
  const footerY = height - footerH - (state.showStoreFooter ? pad * 0.55 : 0);

  // Content stage region
  const stageTop = curY + Math.round(minDim * 0.025);
  const stageBottom = (state.showStoreFooter ? footerY : height - pad) - Math.round(minDim * 0.025);
  const stageH = Math.max(180, stageBottom - stageTop);
  const stageW = width - pad * 2;

  // Choose active products for rendering
  const activeProducts = products.slice(0, 4);
  if (activeProducts.length > 0) {
    // Video slideshow mode cycles 1 card per slide when >1 product OR animated spotlight
    const useSlideshowSingle =
      isAnim && state.animationStyle === "slideshow" && activeProducts.length > 1;

    if (useSlideshowSingle) {
      const slideIdx = Math.min(
        activeProducts.length - 1,
        Math.floor(p * activeProducts.length)
      );
      const localProgress = (p * activeProducts.length) - slideIdx;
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
        isBanner
      );
    } else if (activeProducts.length === 1 || state.template !== "combo-showcase") {
      // Single spotlight or up to 4 cards in grid when >1 product
      if (activeProducts.length === 1) {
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
          isBanner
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
          progress
        );
      }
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
        progress
      );
    }
  }

  // 5. Bottom Store Contact / CTA Bar
  if (state.showStoreFooter) {
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    drawRoundedRect(ctx, pad, footerY, width - pad * 2, footerH, 20);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const ctaSize = Math.round(footerH * 0.30);
    const contactSize = Math.round(footerH * 0.22);

    ctx.fillStyle = theme.accent;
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

  // Subtle animated shimmer sweep in video mode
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
  isBanner: boolean
) {
  const { theme } = state;
  const isAnim = progress !== null;
  const p = progress ?? 1;

  // Card backing
  ctx.save();
  ctx.fillStyle = theme.cardBg;
  ctx.shadowColor = "rgba(0,0,0,0.28)";
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  drawRoundedRect(ctx, x, y, w, h, 30);
  ctx.fill();
  ctx.restore();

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

  if (isBanner) {
    // Side-by-side landscape spotlight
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
      "left"
    );
  } else {
    // Stacked vertical / square spotlight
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
      "center"
    );
  }

  // Top-left discount starburst pill on card
  if (state.showDiscountBadge && discountPct > 0) {
    const pulse = isAnim ? 1 + Math.sin(p * Math.PI * 4) * 0.06 : 1;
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
  align: "left" | "center"
) {
  const { theme } = state;
  const isAnim = progress !== null;
  const p = progress ?? 1;
  const titleSize = Math.round(Math.min(w * 0.082, h * 0.21, 56));
  const cx = align === "center" ? x + w / 2 : x;

  ctx.save();
  ctx.fillStyle = "#111827";
  ctx.font = `900 ${titleSize}px sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  const lines = wrapTextLines(ctx, product.name, w - 8, 2);
  let curY = y;
  for (const line of lines) {
    ctx.fillText(line, cx, curY);
    curY += Math.round(titleSize * 1.15);
  }

  // Unit / Barcode subtext
  const subParts = [
    product.unit ? `Pack: 1 ${product.unit}` : "",
    product.barcode ? `Code: ${product.barcode}` : "",
  ].filter(Boolean);
  if (subParts.length > 0) {
    const metaSize = Math.round(titleSize * 0.44);
    ctx.fillStyle = "#6b7280";
    ctx.font = `600 ${metaSize}px sans-serif`;
    ctx.fillText(subParts.join("  •  "), cx, curY + 4);
    curY += Math.round(metaSize * 1.45);
  }

  // Glossy Price Seal / Pill
  const sealH = Math.min(h - (curY - y) - 6, Math.round(titleSize * 2.15));
  const sealW = Math.min(w, Math.round(sealH * 2.45));
  const sealX = align === "center" ? cx - sealW / 2 : x;
  const sealY = Math.max(curY + 8, y + h - sealH);
  const sealPulse = isAnim ? 1 + Math.sin(p * Math.PI * 3) * 0.03 : 1;

  ctx.save();
  ctx.translate(sealX + sealW / 2, sealY + sealH / 2);
  ctx.scale(sealPulse, sealPulse);

  const sealGrad = ctx.createLinearGradient(-sealW / 2, -sealH / 2, sealW / 2, sealH / 2);
  sealGrad.addColorStop(0, theme.bgStart);
  sealGrad.addColorStop(1, theme.bgEnd);
  ctx.fillStyle = sealGrad;
  drawRoundedRect(ctx, -sealW / 2, -sealH / 2, sealW, sealH, sealH / 2);
  ctx.fill();

  ctx.strokeStyle = theme.accent;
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
  ctx.fillStyle = theme.accent;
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
  progress: number | null
) {
  const count = products.length;
  const isWide = state.format === "banner";
  const cols = isWide ? count : 2;
  const rows = Math.ceil(count / cols);
  const gap = Math.round(Math.min(w, h) * 0.032);
  const cardW = (w - gap * (cols - 1)) / cols;
  const cardH = (h - gap * (rows - 1)) / rows;
  const { theme } = state;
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
    ctx.fillStyle = theme.cardBg;
    ctx.shadowColor = "rgba(0,0,0,0.22)";
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 8;
    drawRoundedRect(ctx, cx, cy, cardW, cardH, 22);
    ctx.fill();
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

    // Name & price
    const textY = cy + cPad + imgH + Math.round(cPad * 0.45);
    const titleSz = Math.round(Math.min(cardW * 0.078, cardH * 0.088, 28));
    ctx.save();
    ctx.fillStyle = "#111827";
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
    ctx.fillStyle = theme.bgStart;
    drawRoundedRect(ctx, cx + cPad, pillY, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.textBaseline = "middle";
    const priceStr = `₹${formatThermalNumber(selling)}/-`;
    const priceSz = Math.round(pillH * 0.52);
    ctx.font = `900 ${priceSz}px sans-serif`;
    ctx.fillStyle = theme.accent;
    if (state.showMrp && hasDiscount) {
      const mrpStr = `₹${formatThermalNumber(mrp)}`;
      const fullTxt = `${mrpStr}  ${priceStr}`;
      ctx.fillText(fullTxt, cx + cardW / 2, pillY + pillH / 2 + 1);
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
  // Keep video resolution crisp & fast to encode (720p base scale)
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
