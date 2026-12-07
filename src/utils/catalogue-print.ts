import JsBarcode from "jsbarcode";
import type { Product } from "@/types/database";
import { APP_NAME, STORE_ADDRESS, STORE_PHONE } from "@/lib/constants";
import { isMobileDevice, executeMobilePrint } from "@/utils/mobile-print";
import { formatThermalNumber } from "@/utils/format";

export type CataloguePerPage = 2 | 4 | 6 | 8;

export interface CatalogueThemePreset {
  id: string;
  label: string;
  primary: string;
  accent: string;
  badgeBg: string;
  badgeText: string;
}

export const CATALOGUE_THEMES: CatalogueThemePreset[] = [
  {
    id: "crimson",
    label: "Classic Red",
    primary: "#d62828",
    accent: "#7f1d1d",
    badgeBg: "#facc15",
    badgeText: "#1f2937",
  },
  {
    id: "emerald",
    label: "Store Green",
    primary: "#15803d",
    accent: "#064e3b",
    badgeBg: "#fde047",
    badgeText: "#14532d",
  },
  {
    id: "royal",
    label: "Royal Blue",
    primary: "#1d4ed8",
    accent: "#1e3a8a",
    badgeBg: "#fde047",
    badgeText: "#1e3a8a",
  },
  {
    id: "saffron",
    label: "Festive Orange",
    primary: "#ea580c",
    accent: "#9a3412",
    badgeBg: "#fef08a",
    badgeText: "#7c2d12",
  },
  {
    id: "dark",
    label: "Executive Slate",
    primary: "#1f2937",
    accent: "#0f172a",
    badgeBg: "#facc15",
    badgeText: "#111827",
  },
];

export interface CataloguePrintOptions {
  products: Product[];
  perPage: CataloguePerPage;
  theme: CatalogueThemePreset;
  storeName: string;
  tagline: string;
  footerText: string;
  logoUrl: string;
  showBarcodeBars: boolean;
  showSellingPrice: boolean;
  showCategoryUnit: boolean;
}

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Generates a crisp inline SVG barcode using JsBarcode (safe on browser). */
export function renderCatalogueBarcodeSvgHtml(
  rawValue: string,
  options?: { height?: number; fontSize?: number; barWidth?: number }
): string {
  if (typeof document === "undefined") return "";
  const value = rawValue.trim();
  if (!value) return "";

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const isEan13 = /^\d{13}$/.test(value);
  const isEan8 = /^\d{8}$/.test(value);
  const format = isEan13 ? "EAN13" : isEan8 ? "EAN8" : "CODE128";

  const baseOpts = {
    format,
    width: options?.barWidth ?? 1.45,
    height: options?.height ?? 32,
    displayValue: true,
    fontSize: options?.fontSize ?? 11,
    font: "monospace",
    fontOptions: "bold",
    margin: 2,
    background: "transparent",
    lineColor: "#111827",
  };

  try {
    JsBarcode(svg, value, baseOpts);
  } catch {
    try {
      JsBarcode(svg, value, { ...baseOpts, format: "CODE128" });
    } catch {
      return "";
    }
  }

  svg.setAttribute(
    "style",
    "max-width:100%;height:auto;display:block;"
  );
  return svg.outerHTML;
}

export function resolveCatalogueMrpAndSelling(p: Product): {
  mrp: number;
  selling: number;
  hasDiscount: boolean;
} {
  const selling = Number(p.selling_price ?? p.price ?? 0);
  const mrpRaw = Number(p.mrp ?? 0);
  const mrp = mrpRaw > 0 ? mrpRaw : selling;
  const hasDiscount = mrp > selling && selling > 0;
  return { mrp, selling, hasDiscount };
}

export function buildCataloguePrintHtml(opts: CataloguePrintOptions): string {
  const {
    products,
    perPage,
    theme,
    storeName,
    tagline,
    footerText,
    logoUrl,
    showBarcodeBars,
    showSellingPrice,
    showCategoryUnit,
  } = opts;

  const pages: Product[][] = [];
  for (let i = 0; i < products.length; i += perPage) {
    pages.push(products.slice(i, i + perPage));
  }
  if (pages.length === 0) pages.push([]);

  const resolvedLogo = logoUrl.trim() || "/logo.png";

  const renderCard = (p: Product, idxInPage: number, totalOnPage: number) => {
    const { mrp, selling, hasDiscount } = resolveCatalogueMrpAndSelling(p);
    const barcodeText = (p.barcode || p.sku || "").trim();
    const imgSrc = (p.image_url || "").trim() || "/images/product-placeholder.svg";
    const catName = p.categories?.name || "";
    const unitLabel = p.unit || "pcs";
    const metaLine = [catName, p.brand, unitLabel].filter(Boolean).join(" • ");

    const barcodeMarkup =
      barcodeText && showBarcodeBars
        ? renderCatalogueBarcodeSvgHtml(barcodeText, {
            height: perPage === 2 ? 36 : perPage === 4 ? 28 : 22,
            fontSize: perPage === 2 ? 12 : 10,
            barWidth: perPage === 2 ? 1.6 : 1.25,
          })
        : "";

    if (perPage === 2) {
      const stickerBg = `radial-gradient(circle at 30% 30%, ${theme.primary}, ${theme.accent})`;
      return `
        <div class="poster-item">
          <div class="poster-img-col">
            <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(p.name)}" class="poster-img" onerror="this.src='/images/product-placeholder.svg'" />
          </div>
          <div class="poster-info-col">
            ${
              showCategoryUnit && metaLine
                ? `<div class="poster-meta">${escapeHtml(metaLine)}</div>`
                : ""
            }
            <h2 class="poster-title">${escapeHtml(p.name)}</h2>
            <div class="poster-price-seal" style="background:${stickerBg};">
              <div class="seal-mrp ${hasDiscount && showSellingPrice ? "seal-strike" : ""}">
                M.R.P.: ₹${formatThermalNumber(mrp)}/-
              </div>
              ${
                showSellingPrice
                  ? `<div class="seal-sell">₹${formatThermalNumber(selling)}/-</div>
                     <div class="seal-sub">${hasDiscount ? "Offer Price" : "Best Price"}</div>`
                  : `<div class="seal-sub">Per ${escapeHtml(unitLabel)}</div>`
              }
            </div>
            <div class="poster-barcode-box">
              ${
                barcodeMarkup
                  ? `<div class="barcode-svg-wrap">${barcodeMarkup}</div>`
                  : `<div class="barcode-pill">BARCODE: <strong>${escapeHtml(barcodeText || "N/A")}</strong></div>`
              }
            </div>
          </div>
        </div>
        ${
          idxInPage < totalOnPage - 1
            ? `<div class="poster-divider"><span class="div-line"></span><span class="div-ornament">❦</span><span class="div-line"></span></div>`
            : ""
        }
      `;
    }

    // Grid layout for 4 / 6 / 8 cards per page
    const compactClass = perPage === 8 ? "grid-card-xs" : perPage === 6 ? "grid-card-sm" : "grid-card-md";
    const stickerBg = `linear-gradient(135deg, ${theme.primary}, ${theme.accent})`;

    return `
      <div class="grid-card ${compactClass}">
        <div class="grid-card-top">
          <div class="grid-img-box">
            <img src="${escapeHtml(imgSrc)}" alt="${escapeHtml(p.name)}" onerror="this.src='/images/product-placeholder.svg'" />
          </div>
          <div class="grid-sticker" style="background:${stickerBg};">
            <div class="gs-mrp ${hasDiscount && showSellingPrice ? "seal-strike" : ""}">
              MRP ₹${formatThermalNumber(mrp)}
            </div>
            ${
              showSellingPrice
                ? `<div class="gs-sell">₹${formatThermalNumber(selling)}</div>`
                : ""
            }
          </div>
        </div>
        ${
          showCategoryUnit && metaLine
            ? `<div class="grid-meta">${escapeHtml(metaLine)}</div>`
            : ""
        }
        <div class="grid-title">${escapeHtml(p.name)}</div>
        <div class="grid-barcode">
          ${
            barcodeMarkup
              ? `<div class="barcode-svg-wrap">${barcodeMarkup}</div>`
              : `<div class="barcode-text-only">BC: ${escapeHtml(barcodeText || "N/A")}</div>`
          }
        </div>
      </div>
    `;
  };

  const pagesHtml = pages
    .map((pageItems, pIdx) => {
      const pageNum = pIdx + 1;
      const bodyMarkup =
        perPage === 2
          ? `<div class="poster-list">${pageItems
              .map((p, idx) => renderCard(p, idx, pageItems.length))
              .join("")}</div>`
          : `<div class="cards-grid cards-grid-${perPage}">${pageItems
              .map((p, idx) => renderCard(p, idx, pageItems.length))
              .join("")}</div>`;

      return `
        <section class="cat-page">
          <header class="cat-header" style="background:${theme.primary};">
            <div class="cat-header-left">
              <div class="cat-tagline">${escapeHtml(tagline)}</div>
            </div>
            <div class="cat-header-right">
              <div class="cat-brand-box">
                <img src="${escapeHtml(resolvedLogo)}" alt="" class="cat-brand-logo" onerror="this.style.display='none'" />
                <span class="cat-brand-name">${escapeHtml(storeName)}</span>
              </div>
            </div>
          </header>

          <main class="cat-body">
            ${bodyMarkup}
          </main>

          <footer class="cat-footer" style="background:${theme.primary};">
            <div class="cat-footer-text">${escapeHtml(footerText)}</div>
            <div class="cat-page-badge" style="background:${theme.badgeBg};color:${theme.badgeText};">
              ${pageNum}
            </div>
          </footer>
        </section>
      `;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(storeName)} — Product Catalogue</title>
    <style>
      @page {
        size: A4 portrait;
        margin: 0;
      }
      * {
        box-sizing: border-box;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        color: #1f2937;
      }
      .cat-page {
        width: 210mm;
        height: 297mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        position: relative;
        overflow: hidden;
        page-break-after: always;
        break-after: page;
        background-color: #faf7f5;
        background-image:
          radial-gradient(circle at 25% 25%, rgba(0,0,0,0.025) 2px, transparent 0),
          radial-gradient(circle at 75% 75%, rgba(0,0,0,0.025) 2px, transparent 0);
        background-size: 26px 26px;
      }
      .cat-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      .cat-header {
        height: 17mm;
        padding: 0 12mm;
        display: flex;
        align-items: center;
        justify-content: space-between;
        color: #ffffff;
        flex-shrink: 0;
      }
      .cat-tagline {
        font-size: 13pt;
        font-weight: 800;
        font-style: italic;
        letter-spacing: 0.01em;
        text-shadow: 0 1px 2px rgba(0,0,0,0.18);
      }
      .cat-brand-box {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        background: #ffffff;
        color: #111827;
        padding: 4px 11px;
        border-radius: 6px;
        box-shadow: 0 2px 6px rgba(0,0,0,0.18);
      }
      .cat-brand-logo {
        width: 24px;
        height: 24px;
        object-fit: contain;
        border-radius: 50%;
      }
      .cat-brand-name {
        font-size: 10.5pt;
        font-weight: 900;
        text-transform: uppercase;
        letter-spacing: 0.02em;
      }
      .cat-body {
        flex: 1;
        padding: 7mm 11mm;
        display: flex;
        flex-direction: column;
        justify-content: center;
        overflow: hidden;
      }
      /* 2-per-page Brochure Poster Layout */
      .poster-list {
        display: flex;
        flex-direction: column;
        justify-content: space-evenly;
        height: 100%;
      }
      .poster-item {
        display: flex;
        align-items: center;
        gap: 10mm;
        height: 106mm;
        padding: 2mm 0;
      }
      .poster-img-col {
        flex: 0 0 88mm;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(255,255,255,0.72);
        border: 1px solid rgba(0,0,0,0.06);
        border-radius: 10px;
        padding: 6px;
      }
      .poster-img {
        max-width: 100%;
        max-height: 98mm;
        object-fit: contain;
        filter: drop-shadow(0 6px 10px rgba(0,0,0,0.16));
      }
      .poster-info-col {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 8px;
      }
      .poster-meta {
        font-size: 9pt;
        font-weight: 700;
        color: #6b7280;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .poster-title {
        font-size: 19pt;
        font-weight: 900;
        color: #3f1d14;
        line-height: 1.15;
        margin: 0;
      }
      .poster-price-seal {
        width: 34mm;
        height: 34mm;
        border-radius: 50%;
        color: #ffffff;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 4px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.22);
        border: 2px solid rgba(255,255,255,0.45);
      }
      .seal-mrp {
        font-size: 9pt;
        font-weight: 800;
        line-height: 1.1;
      }
      .seal-strike {
        text-decoration: line-through;
        opacity: 0.88;
      }
      .seal-sell {
        font-size: 16pt;
        font-weight: 900;
        color: #fef08a;
        line-height: 1.1;
        margin-top: 2px;
      }
      .seal-sub {
        font-size: 7.5pt;
        font-weight: 700;
        opacity: 0.95;
        margin-top: 2px;
      }
      .poster-barcode-box {
        margin-top: 2px;
        background: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 6px;
        padding: 4px 10px;
        display: inline-block;
      }
      .barcode-pill {
        font-family: monospace;
        font-size: 10.5pt;
        color: #111827;
        padding: 4px 2px;
      }
      .poster-divider {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 2mm 0;
      }
      .div-line {
        flex: 1;
        height: 1.5px;
        background: #9ca3af;
      }
      .div-ornament {
        font-size: 14pt;
        color: #4b5563;
      }
      /* Multi-card Grid Layouts (4 / 6 / 8 per page) */
      .cards-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 5mm;
        width: 100%;
        height: 100%;
        align-content: start;
      }
      .grid-card {
        background: rgba(255,255,255,0.92);
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        padding: 4mm;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        box-shadow: 0 2px 5px rgba(0,0,0,0.06);
      }
      .grid-card-md { height: 122mm; }
      .grid-card-sm { height: 80mm; padding: 3mm; }
      .grid-card-xs { height: 59mm; padding: 2.5mm; }
      .grid-card-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4mm;
        flex: 1;
        min-height: 0;
      }
      .grid-img-box {
        flex: 1;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }
      .grid-img-box img {
        max-width: 100%;
        max-height: 100%;
        object-fit: contain;
      }
      .grid-sticker {
        flex-shrink: 0;
        width: 22mm;
        height: 22mm;
        border-radius: 50%;
        color: #ffffff;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: 3px;
        box-shadow: 0 2px 6px rgba(0,0,0,0.18);
      }
      .grid-card-xs .grid-sticker {
        width: 18mm;
        height: 18mm;
      }
      .gs-mrp {
        font-size: 7.5pt;
        font-weight: 800;
        line-height: 1.1;
      }
      .gs-sell {
        font-size: 11.5pt;
        font-weight: 900;
        color: #fef08a;
        line-height: 1.1;
      }
      .grid-card-xs .gs-sell {
        font-size: 9.5pt;
      }
      .grid-meta {
        font-size: 7.5pt;
        color: #6b7280;
        font-weight: 700;
        text-transform: uppercase;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-top: 2px;
      }
      .grid-title {
        font-size: 11.5pt;
        font-weight: 800;
        color: #3f1d14;
        line-height: 1.15;
        margin: 2px 0;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .grid-card-xs .grid-title {
        font-size: 9.5pt;
        -webkit-line-clamp: 1;
      }
      .grid-barcode {
        display: flex;
        justify-content: flex-start;
        align-items: center;
        background: #ffffff;
        border-top: 1px dashed #e5e7eb;
        padding-top: 2px;
      }
      .barcode-svg-wrap svg {
        max-height: 36px;
        width: auto;
      }
      .barcode-text-only {
        font-family: monospace;
        font-size: 8.5pt;
        font-weight: 700;
        color: #111827;
      }
      .cat-footer {
        height: 12mm;
        padding: 0 12mm;
        display: flex;
        align-items: center;
        justify-content: space-between;
        color: #ffffff;
        flex-shrink: 0;
      }
      .cat-footer-text {
        font-size: 9pt;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      .cat-page-badge {
        min-width: 24px;
        height: 20px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 9.5pt;
        font-weight: 900;
        padding: 0 7px;
      }
    </style>
  </head>
  <body>
    ${pagesHtml}
  </body>
</html>`;
}

export function printCatalogueDocument(opts: CataloguePrintOptions): boolean {
  if (typeof window === "undefined") return false;
  const html = buildCataloguePrintHtml(opts);
  const title = `${opts.storeName || APP_NAME} Product Catalogue`;

  if (isMobileDevice()) {
    return executeMobilePrint(html, "", title);
  }

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;left:0;top:0;width:100%;height:100vh;border:0;opacity:0;pointer-events:none;z-index:-1;";
  document.body.appendChild(iframe);

  const frameWindow = iframe.contentWindow;
  const frameDoc = iframe.contentDocument ?? frameWindow?.document;
  if (!frameDoc || !frameWindow) {
    document.body.removeChild(iframe);
    const win = window.open("", "_blank");
    if (!win) return false;
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
    return true;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  const cleanup = () => {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  };

  let printed = false;
  const doPrint = () => {
    if (printed) return;
    printed = true;
    frameWindow.focus();
    frameWindow.print();
    setTimeout(cleanup, 1500);
  };

  // Wait for decoded product photos inside iframe (capped at 2s)
  const imgs = Array.from(frameDoc.images || []);
  const pendingImgs = imgs.filter((img) => !img.complete);
  if (pendingImgs.length === 0) {
    setTimeout(doPrint, 120);
  } else {
    let loaded = 0;
    const onDone = () => {
      loaded++;
      if (loaded >= pendingImgs.length) doPrint();
    };
    pendingImgs.forEach((img) => {
      img.addEventListener("load", onDone, { once: true });
      img.addEventListener("error", onDone, { once: true });
    });
    setTimeout(doPrint, 2000);
  }
  return true;
}

export function getDefaultCatalogueHeaderFooter(settings?: {
  store_name?: string | null;
  store_mobile?: string | null;
  store_address?: string | null;
} | null) {
  return {
    storeName: settings?.store_name || APP_NAME,
    tagline: "Fresh Quality • Best Wholesale & Retail Prices",
    footerText: `Ph: ${settings?.store_mobile || STORE_PHONE}  •  ${settings?.store_address || STORE_ADDRESS}`,
  };
}
