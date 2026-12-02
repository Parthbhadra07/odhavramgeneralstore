import { APP_NAME, STORE_PHONE } from "@/lib/constants";
import { getStampPrefs, type ShopStampPrefs } from "@/utils/stamp-prefs";

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function resolveWatermarkLogoUrl(customLogoUrl?: string | null): string {
  if (customLogoUrl && customLogoUrl.trim()) {
    if (
      customLogoUrl.startsWith("http") ||
      customLogoUrl.startsWith("data:") ||
      typeof window === "undefined"
    ) {
      return customLogoUrl;
    }
    return `${window.location.origin}${customLogoUrl.startsWith("/") ? "" : "/"}${customLogoUrl}`;
  }
  if (typeof window !== "undefined") {
    return `${window.location.origin}/logo-transparent.png`;
  }
  return "/logo-transparent.png";
}

export interface ShopStampOptions {
  storeName?: string | null;
  subText?: string | null;
  centerLabel?: string;
  size?: number;
  color?: string;
  idPrefix?: string;
  rotateDeg?: number;
  monochrome?: boolean;
  prefsOverride?: Partial<ShopStampPrefs>;
}

/**
 * Generates an official Shop Rubber Stamp SVG HTML string
 * respecting the user's configured Stamp Designer settings (shape, color, text, rotation, size).
 */
export function buildShopStampSvgHtml(options?: ShopStampOptions): string {
  const savedPrefs = getStampPrefs();
  const prefs: ShopStampPrefs = {
    ...savedPrefs,
    ...(options?.prefsOverride || {}),
  };

  const rawTop = prefs.topText.trim() || options?.storeName || APP_NAME;
  const topClean = rawTop.toUpperCase().replace(/\s+/g, " ").trim().slice(0, 30);

  const rawBottom =
    prefs.bottomText.trim() ||
    options?.subText ||
    `PH: ${STORE_PHONE} • AUTHORISED`;
  const bottomClean = rawBottom.toUpperCase().replace(/\s+/g, " ").trim().slice(0, 30);

  const centerPrimary = (prefs.centerText.trim() || "OFFICIAL STAMP")
    .toUpperCase()
    .slice(0, 18);
  const centerSecondary = (
    prefs.centerSubText.trim() ||
    options?.centerLabel ||
    "PROPRIETOR"
  )
    .toUpperCase()
    .slice(0, 20);

  const baseSize = options?.size ?? 74;
  const scaleFactor =
    prefs.sizeScale === "sm" ? 0.85 : prefs.sizeScale === "lg" ? 1.18 : 1;
  const size = Math.round(baseSize * scaleFactor);

  const color = options?.monochrome
    ? "#000000"
    : options?.color || prefs.color || "#1e3a8a";
  const rotateDeg = options?.rotateDeg ?? prefs.rotateDeg ?? -7;

  const uid = (
    options?.idPrefix || `stamp-${Math.random().toString(36).slice(2, 8)}`
  ).replace(/[^a-zA-Z0-9_-]/g, "");

  const topTitle = prefs.showStars ? `★ ${topClean} ★` : topClean;
  const bottomTitle = prefs.showStars ? `• ${bottomClean} •` : bottomClean;

  if (prefs.shape === "rectangular") {
    const w = Math.round(size * 1.85);
    const h = Math.round(size * 0.96);
    const topFs = topClean.length > 22 ? 9.5 : 11;
    const botFs = bottomClean.length > 24 ? 7.8 : 8.8;
    return `
      <div style="display:inline-flex;align-items:center;justify-content:center;width:${w}px;height:${h}px;transform:rotate(${rotateDeg}deg);user-select:none;pointer-events:none;opacity:0.92;">
        <svg viewBox="0 0 220 112" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Official Shop Stamp">
          <rect x="4" y="4" width="212" height="104" rx="8" fill="#ffffff" fill-opacity="0.88" stroke="${color}" stroke-width="3.2" />
          ${
            prefs.showInnerRing
              ? `<rect x="10" y="10" width="200" height="92" rx="5" fill="none" stroke="${color}" stroke-width="1.2" />`
              : ""
          }
          <text x="110" y="30" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="${topFs}" font-weight="900" letter-spacing="0.6">
            ${escapeXml(topTitle)}
          </text>
          <line x1="20" y1="39" x2="200" y2="39" stroke="${color}" stroke-width="1.4" />
          <text x="110" y="57" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="11.5" font-weight="900" letter-spacing="1">
            ${escapeXml(centerPrimary)}
          </text>
          <text x="110" y="72" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="9.5" font-weight="800" letter-spacing="0.8">
            ${escapeXml(centerSecondary)}
          </text>
          <line x1="20" y1="81" x2="200" y2="81" stroke="${color}" stroke-width="1.4" />
          <text x="110" y="95" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="${botFs}" font-weight="800" letter-spacing="0.5">
            ${escapeXml(bottomTitle)}
          </text>
        </svg>
      </div>
    `.trim();
  }

  if (prefs.shape === "oval") {
    const w = Math.round(size * 1.48);
    const h = Math.round(size * 1.02);
    const topFontSize = topTitle.length > 24 ? 9.5 : topTitle.length > 18 ? 10.5 : 11.5;
    const bottomFontSize = bottomTitle.length > 24 ? 7.8 : 8.8;
    return `
      <div style="display:inline-flex;align-items:center;justify-content:center;width:${w}px;height:${h}px;transform:rotate(${rotateDeg}deg);user-select:none;pointer-events:none;opacity:0.92;">
        <svg viewBox="0 0 210 144" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Official Shop Stamp">
          <defs>
            <path id="${uid}-top" d="M 22,72 A 83,49 0 1,1 188,72" />
            <path id="${uid}-bot" d="M 20,74 A 85,51 0 0,0 190,74" />
          </defs>
          <ellipse cx="105" cy="72" rx="99" ry="66" fill="#ffffff" fill-opacity="0.85" stroke="${color}" stroke-width="3.2" />
          <ellipse cx="105" cy="72" rx="92" ry="60" fill="none" stroke="${color}" stroke-width="1.1" />
          ${
            prefs.showInnerRing
              ? `<ellipse cx="105" cy="72" rx="64" ry="36" fill="none" stroke="${color}" stroke-width="1.2" stroke-dasharray="3 2" />`
              : ""
          }
          <text fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="${topFontSize}" font-weight="900" letter-spacing="0.6">
            <textPath href="#${uid}-top" startOffset="50%" text-anchor="middle">${escapeXml(topTitle)}</textPath>
          </text>
          <text fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="${bottomFontSize}" font-weight="800" letter-spacing="0.5">
            <textPath href="#${uid}-bot" startOffset="50%" text-anchor="middle">${escapeXml(bottomTitle)}</textPath>
          </text>
          <rect x="47" y="56" width="116" height="32" rx="4" fill="#ffffff" fill-opacity="0.9" stroke="${color}" stroke-width="2" />
          <text x="105" y="70" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="9.5" font-weight="900" letter-spacing="0.9">
            ${escapeXml(centerPrimary)}
          </text>
          <text x="105" y="82" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="8.2" font-weight="800" letter-spacing="0.6">
            ${escapeXml(centerSecondary)}
          </text>
        </svg>
      </div>
    `.trim();
  }

  // Default: Round circular rubber stamp
  const topFontSize = topTitle.length > 24 ? 10.2 : topTitle.length > 18 ? 11.5 : 12.8;
  const bottomFontSize = bottomTitle.length > 22 ? 8.2 : 9.2;

  return `
    <div style="display:inline-flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;transform:rotate(${rotateDeg}deg);user-select:none;pointer-events:none;opacity:0.92;">
      <svg viewBox="0 0 160 160" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Official Shop Stamp">
        <defs>
          <path id="${uid}-top" d="M 24,80 A 56,56 0 1,1 136,80" />
          <path id="${uid}-bot" d="M 21,82 A 59,59 0 0,0 139,82" />
        </defs>
        <circle cx="80" cy="80" r="74" fill="#ffffff" fill-opacity="0.82" stroke="${color}" stroke-width="3.2" />
        <circle cx="80" cy="80" r="68" fill="none" stroke="${color}" stroke-width="1.1" />
        ${
          prefs.showInnerRing
            ? `<circle cx="80" cy="80" r="44" fill="none" stroke="${color}" stroke-width="1.2" stroke-dasharray="3 2" />`
            : ""
        }

        <text fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="${topFontSize}" font-weight="900" letter-spacing="0.8">
          <textPath href="#${uid}-top" startOffset="50%" text-anchor="middle">${escapeXml(topTitle)}</textPath>
        </text>

        <text fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="${bottomFontSize}" font-weight="800" letter-spacing="0.6">
          <textPath href="#${uid}-bot" startOffset="50%" text-anchor="middle">${escapeXml(bottomTitle)}</textPath>
        </text>

        <rect x="26" y="65" width="108" height="30" rx="4" fill="#ffffff" fill-opacity="0.9" stroke="${color}" stroke-width="2" />
        <text x="80" y="79" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="9.2" font-weight="900" letter-spacing="0.9">
          ${escapeXml(centerPrimary)}
        </text>
        <text x="80" y="90" text-anchor="middle" fill="${color}" font-family="Arial, Helvetica, sans-serif" font-size="8.2" font-weight="800" letter-spacing="0.6">
          ${escapeXml(centerSecondary)}
        </text>
      </svg>
    </div>
  `.trim();
}

export interface DocumentWatermarkOptions {
  storeName?: string | null;
  logoUrl?: string | null;
  subText?: string | null;
  position?: "absolute" | "fixed";
  compact?: boolean;
}

/**
 * Generates a subtle diagonal watermark + faded shop logo layer
 * for thermal bills & statements.
 */
export function buildDocumentWatermarkHtml(options?: DocumentWatermarkOptions): string {
  const storeName = (options?.storeName || APP_NAME).toUpperCase();
  const logoUrl = resolveWatermarkLogoUrl(options?.logoUrl);
  const pos = options?.position || "absolute";
  const compact = Boolean(options?.compact);

  return `
    <div class="receipt-watermark" aria-hidden="true" style="position:${pos};inset:0;pointer-events:none;z-index:0;display:flex;align-items:center;justify-content:center;overflow:hidden;opacity:0.075;">
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;transform:rotate(-26deg);text-align:center;user-select:none;">
        <img src="${escapeXml(logoUrl)}" alt="" style="width:${compact ? "84px" : "120px"};height:auto;margin-bottom:4px;" onerror="this.style.display='none'" />
        <div style="font-family:Arial,Helvetica,sans-serif;font-size:${compact ? "14px" : "20px"};font-weight:900;letter-spacing:0.08em;color:#000;text-transform:uppercase;white-space:nowrap;">
          ${escapeXml(storeName)}
        </div>
        ${
          options?.subText
            ? `<div style="font-family:Arial,Helvetica,sans-serif;font-size:${compact ? "8.5px" : "10px"};font-weight:800;letter-spacing:0.2em;color:#000;text-transform:uppercase;margin-top:2px;">${escapeXml(options.subText)}</div>`
            : ""
        }
      </div>
    </div>
  `.trim();
}
