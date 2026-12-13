import type { Product } from "@/types/database";
import { formatThermalNumber } from "@/utils/format";

export type AdFormatId = "square" | "story" | "banner" | "portrait";
export type AdTemplateCategory = "festival" | "canva";
export type AdAnimationStyle = "zoom-pulse" | "slideshow" | "ken-burns";
export type AiPosterMode = "pure-gemini-poster" | "editable-scene";

export type AiLayoutStyle =
  | "floating-podium"
  | "editorial-split"
  | "arch-showcase"
  | "diagonal-ribbon"
  | "magazine-glass";

export type AiMotifStyle =
  | "bokeh"
  | "confetti"
  | "sunburst"
  | "botanical"
  | "lanterns"
  | "neon-grid"
  | "waves"
  | "geometric"
  | "sparkles"
  | "rangoli";

export type AdTemplateId =
  | "ai-custom"
  | "canva-split-magazine"
  | "canva-supermarket"
  | "canva-minimal-luxe"
  | "canva-neon-flash"
  | "canva-weekend-fresh"
  | "canva-combo-flyer"
  | "diwali-dhamaka"
  | "holi-rang"
  | "navratri-garba"
  | "sankranti-kites"
  | "eid-mubarak"
  | "republic-independence"
  | "rakhi-special"
  | "xmas-newyear";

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
  bgMid?: string;
  bgEnd: string;
  accent: string;
  badgeBg: string;
  badgeText: string;
  cardBg: string;
  textPrimary: string;
  isLight?: boolean;
}

export const AD_THEME_COLORS: AdThemeColor[] = [
  {
    id: "crimson-gold",
    label: "Mega Red & Gold",
    bgStart: "#881337",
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
    bgStart: "#090d16",
    bgEnd: "#1e293b",
    accent: "#22d3ee",
    badgeBg: "#facc15",
    badgeText: "#111827",
    cardBg: "#111827",
    textPrimary: "#ffffff",
  },
  {
    id: "holi-pastel",
    label: "Bright Cream Canvas",
    bgStart: "#fff7ed",
    bgEnd: "#fdf2f8",
    accent: "#db2777",
    badgeBg: "#facc15",
    badgeText: "#831843",
    cardBg: "#ffffff",
    textPrimary: "#1f2937",
  },
];

export interface AdTemplatePreset {
  id: AdTemplateId;
  name: string;
  category: AdTemplateCategory;
  shortDesc: string;
  recommendedThemeId: string;
  defaultHeadline: string;
  defaultSubheadline: string;
  defaultBadge: string;
  defaultCta: string;
  previewGradient: string;
  previewBadge: string;
}

export const AD_TEMPLATES: AdTemplatePreset[] = [
  // Canva Retail Templates
  {
    id: "canva-split-magazine",
    name: "Canva Magazine Split",
    category: "canva",
    shortDesc: "50/50 bold editorial split panel + studio product showcase",
    recommendedThemeId: "royal-promo",
    defaultHeadline: "STORE BESTSELLER!",
    defaultSubheadline: "Premium Quality at Everyday Prices",
    defaultBadge: "TOP PICK",
    defaultCta: "SHOP IN-STORE OR ORDER NOW",
    previewGradient: "linear-gradient(120deg, #1e3a8a 48%, #ffffff 48%)",
    previewBadge: "SPLIT",
  },
  {
    id: "canva-supermarket",
    name: "Supermarket Starburst",
    category: "canva",
    shortDesc: "High-impact yellow starburst price seal & coupon border",
    recommendedThemeId: "crimson-gold",
    defaultHeadline: "SUPER SAVER OFFER!",
    defaultSubheadline: "Unbeatable Wholesale & Retail Savings",
    defaultBadge: "HOT DEAL",
    defaultCta: "HURRY • LIMITED PERIOD OFFER",
    previewGradient: "linear-gradient(135deg, #dc2626 0%, #991b1b 100%)",
    previewBadge: "BOOM",
  },
  {
    id: "canva-minimal-luxe",
    name: "Minimal Studio Clean",
    category: "canva",
    shortDesc: "Cream editorial paper, hairline border & clean pricing",
    recommendedThemeId: "holi-pastel",
    defaultHeadline: "DAILY ESSENTIALS",
    defaultSubheadline: "Handpicked Fresh Stock For Your Home",
    defaultBadge: "FRESH STOCK",
    defaultCta: "VISIT US FOR BEST QUALITY",
    previewGradient: "linear-gradient(135deg, #fefce8 0%, #f5f0e8 100%)",
    previewBadge: "CLEAN",
  },
  {
    id: "canva-neon-flash",
    name: "Neon Flash Sale",
    category: "canva",
    shortDesc: "Dark obsidian frame with glowing neon brackets & speed stripes",
    recommendedThemeId: "midnight-luxury",
    defaultHeadline: "24 HR FLASH DEAL!",
    defaultSubheadline: "Lowest Prices Live Right Now",
    defaultBadge: "FLASH SALE",
    defaultCta: "GRAB BEFORE STOCK RUNS OUT",
    previewGradient: "linear-gradient(135deg, #090d16 0%, #0e7490 100%)",
    previewBadge: "NEON",
  },
  {
    id: "canva-weekend-fresh",
    name: "Fresh Organic Wave",
    category: "canva",
    shortDesc: "Botanical curved wave backdrop for groceries, dairy & staples",
    recommendedThemeId: "fresh-green",
    defaultHeadline: "FRESH MORNING ARRIVALS",
    defaultSubheadline: "Pure, Hygienic & Farm-Fresh Groceries",
    defaultBadge: "100% FRESH",
    defaultCta: "FREE HOME DELIVERY ON ORDERS ₹499+",
    previewGradient: "linear-gradient(160deg, #15803d 55%, #ecfdf5 55%)",
    previewBadge: "WAVE",
  },
  {
    id: "canva-combo-flyer",
    name: "Combo Grid Poster",
    category: "canva",
    shortDesc: "Multi-product tilted card grid with savings tags",
    recommendedThemeId: "festive-saffron",
    defaultHeadline: "FAMILY VALUE COMBO!",
    defaultSubheadline: "Save More When You Buy Together",
    defaultBadge: "VALUE PACK",
    defaultCta: "ORDER COMBO ON WHATSAPP",
    previewGradient: "linear-gradient(135deg, #ea580c 0%, #9a3412 100%)",
    previewBadge: "GRID",
  },

  // Indian Festival Templates
  {
    id: "diwali-dhamaka",
    name: "Diwali Dhamaka",
    category: "festival",
    shortDesc: "Lit golden diyas, hanging lanterns & mandala halo",
    recommendedThemeId: "crimson-gold",
    defaultHeadline: "SHUBH DIWALI DHAMAKA!",
    defaultSubheadline: "Festive Dry Fruits, Sweets & Gift Offers",
    defaultBadge: "DIWALI SPECIAL",
    defaultCta: "WISH YOU A PROSPEROUS DIWALI",
    previewGradient: "linear-gradient(135deg, #4c0519 0%, #9a3412 100%)",
    previewBadge: "🪔 DIWALI",
  },
  {
    id: "holi-rang",
    name: "Holi Rang Utsav",
    category: "festival",
    shortDesc: "Vibrant multi-color gulal splashes & playful frame",
    recommendedThemeId: "holi-pastel",
    defaultHeadline: "HOLI MEGA COLOR SALE!",
    defaultSubheadline: "Colors, Thandai, Snacks & Festive Packs",
    defaultBadge: "HAPPY HOLI",
    defaultCta: "CELEBRATE WITH HUGE DISCOUNTS",
    previewGradient: "linear-gradient(135deg, #ec4899 0%, #06b6d4 50%, #facc15 100%)",
    previewBadge: "🎨 HOLI",
  },
  {
    id: "navratri-garba",
    name: "Navratri / Dussehra",
    category: "festival",
    shortDesc: "Festive toran bunting flags, purple-magenta glow & dandiya art",
    recommendedThemeId: "crimson-gold",
    defaultHeadline: "NAVRATRI UTSAV OFFER!",
    defaultSubheadline: "Upvas Special Farali, Pooja & Festive Deals",
    defaultBadge: "SHUBH NAVRATRI",
    defaultCta: "JAI AMBE • FESTIVE SAVINGS",
    previewGradient: "linear-gradient(135deg, #581c87 0%, #be185d 100%)",
    previewBadge: "✨ GARBA",
  },
  {
    id: "sankranti-kites",
    name: "Makar Sankranti",
    category: "festival",
    shortDesc: "Flying vector kites, sky-to-sunshine gradient & string swirls",
    recommendedThemeId: "royal-promo",
    defaultHeadline: "HAPPY UTTARAYAN SALE!",
    defaultSubheadline: "Chikki, Til-Gud, Undhiyu Essentials & Snacks",
    defaultBadge: "KITE FESTIVAL",
    defaultCta: "KAI PO CHE! • SPECIAL OFFER",
    previewGradient: "linear-gradient(180deg, #0284c7 0%, #facc15 100%)",
    previewBadge: "🪁 KITES",
  },
  {
    id: "eid-mubarak",
    name: "Eid Mubarak",
    category: "festival",
    shortDesc: "Golden crescent moon, twinkling stars & emerald arch",
    recommendedThemeId: "fresh-green",
    defaultHeadline: "EID MUBARAK SPECIAL!",
    defaultSubheadline: "Sheer Khurma Dry Fruits, Attar & Grocery Deals",
    defaultBadge: "EID SPECIAL",
    defaultCta: "EID MUBARAK • ORDER ONLINE",
    previewGradient: "linear-gradient(135deg, #064e3b 0%, #047857 100%)",
    previewBadge: "🌙 EID",
  },
  {
    id: "republic-independence",
    name: "26 Jan / 15 Aug Sale",
    category: "festival",
    shortDesc: "Saffron, White & Green tricolor waves & patriotic badge",
    recommendedThemeId: "festive-saffron",
    defaultHeadline: "FREEDOM MEGA SALE!",
    defaultSubheadline: "Celebrate With Proud Swadeshi Savings",
    defaultBadge: "TRICOLOR OFFER",
    defaultCta: "JAI HIND • SPECIAL STORE PRICES",
    previewGradient: "linear-gradient(180deg, #f97316 33%, #ffffff 33%, #ffffff 66%, #15803d 66%)",
    previewBadge: "🇮🇳 INDIA",
  },
  {
    id: "rakhi-special",
    name: "Raksha Bandhan",
    category: "festival",
    shortDesc: "Warm festive maroon-rose card with golden rakhi medallion",
    recommendedThemeId: "crimson-gold",
    defaultHeadline: "RAKSHA BANDHAN GIFTS!",
    defaultSubheadline: "Chocolates, Sweets & Gift Hampers Special",
    defaultBadge: "RAKHI OFFER",
    defaultCta: "SURPRISE YOUR SIBLING TODAY",
    previewGradient: "linear-gradient(135deg, #831843 0%, #db2777 100%)",
    previewBadge: "🎁 RAKHI",
  },
  {
    id: "xmas-newyear",
    name: "Christmas & New Year",
    category: "festival",
    shortDesc: "Snowflakes, golden ornaments & winter party banner",
    recommendedThemeId: "fresh-green",
    defaultHeadline: "NEW YEAR MEGA BASH!",
    defaultSubheadline: "Party Snacks, Cakes, Chocolates & Cold Drinks",
    defaultBadge: "NEW YEAR 2027",
    defaultCta: "RING IN SAVINGS AT OUR STORE",
    previewGradient: "linear-gradient(135deg, #14532d 0%, #b91c1c 100%)",
    previewBadge: "🎄 XMAS",
  },
];

export interface AiGeneratedAdSuggestion {
  templateId: AdTemplateId;
  themeId: string;
  customTheme?: AdThemeColor;
  aiLayout?: AiLayoutStyle;
  aiMotif?: AiMotifStyle;
  generatedBgUrl?: string;
  generatedImage?: boolean;
  artDirectionNote?: string;
  format: AdFormatId;
  headline: string;
  subheadline: string;
  badgeText: string;
  ctaText: string;
  animationStyle: AdAnimationStyle;
  caption: string;
  usedGemini: boolean;
  purePosterMode?: boolean;
  geminiError?: string;
}

function ruleBasedAiComposer(
  prompt: string,
  products: Product[],
  storeName: string
): AiGeneratedAdSuggestion {
  const q = prompt.toLowerCase();
  const mainProd = products[0];
  const selling = mainProd ? Number(mainProd.selling_price ?? mainProd.price ?? 0) : 0;
  const mrp = mainProd ? Number(mainProd.mrp ?? 0) : 0;
  const pct = mrp > selling && selling > 0 ? Math.round(((mrp - selling) / mrp) * 100) : 0;

  let format: AdFormatId = "square";
  if (/(reel|status|story|short|vertical|whatsapp status)/i.test(q)) format = "story";
  else if (/(banner|youtube|website|wide|tv|landscape)/i.test(q)) format = "banner";
  else if (/(portrait|poster|flyer|instagram)/i.test(q)) format = "portrait";

  let templateId: AdTemplateId =
    products.length > 1 ? "canva-combo-flyer" : "canva-supermarket";

  if (/(diwali|deepavali|diya|cracker|laxmi)/i.test(q)) templateId = "diwali-dhamaka";
  else if (/(holi|gulal|color|rang|dhulandi)/i.test(q)) templateId = "holi-rang";
  else if (/(navratri|garba|dussehra|dandiya|mata)/i.test(q)) templateId = "navratri-garba";
  else if (/(sankranti|uttarayan|kite|lohri|pongal)/i.test(q)) templateId = "sankranti-kites";
  else if (/(eid|ramzan|ramadan|bakrid)/i.test(q)) templateId = "eid-mubarak";
  else if (/(republic|independence|15 aug|26 jan|tricolor|freedom|swadeshi)/i.test(q))
    templateId = "republic-independence";
  else if (/(rakhi|raksha bandhan|bhai dooj|gift)/i.test(q)) templateId = "rakhi-special";
  else if (/(christmas|xmas|new year|santa|winter|party)/i.test(q)) templateId = "xmas-newyear";
  else if (/(flash|midnight|night|neon|cyber|24 hr|24hr|dark)/i.test(q))
    templateId = "canva-neon-flash";
  else if (/(minimal|clean|luxury|elegant|editorial|simple)/i.test(q))
    templateId = "canva-minimal-luxe";
  else if (/(fresh|organic|milk|dairy|bread|morning|vegetable|fruit|grocery)/i.test(q))
    templateId = "canva-weekend-fresh";
  else if (/(split|magazine|modern|canva)/i.test(q))
    templateId = "canva-split-magazine";
  else if (products.length > 1 || /(combo|pack|bundle|multi)/i.test(q))
    templateId = "canva-combo-flyer";

  const preset = AD_TEMPLATES.find((t) => t.id === templateId) ?? AD_TEMPLATES[0];

  // Tailor copy dynamically to prompt + selected product savings
  let headline = preset.defaultHeadline;
  if (pct >= 10) {
    headline =
      preset.category === "festival"
        ? `${preset.defaultHeadline}`
        : `FLAT ${pct}% OFF ON ${mainProd?.name?.split(" ").slice(0, 2).join(" ").toUpperCase() || "TOP DEALS"}!`;
  } else if (mainProd && preset.category === "canva") {
    headline = `${mainProd.name.toUpperCase()} SPECIAL!`;
  }

  let subheadline = preset.defaultSubheadline;
  if (prompt.trim().length >= 8 && prompt.trim().length <= 58) {
    subheadline = prompt.trim().replace(/\s+/g, " ");
  } else if (mainProd && selling > 0) {
    subheadline =
      pct > 0
        ? `Now Just ₹${formatThermalNumber(selling)}/- (Save ₹${formatThermalNumber(mrp - selling)}!)`
        : `${mainProd.name} at ₹${formatThermalNumber(selling)}/- Only`;
  }

  const badgeText = pct > 0 ? `SAVE ${pct}%` : preset.defaultBadge;
  const animationStyle: AdAnimationStyle =
    products.length > 1
      ? "slideshow"
      : templateId === "canva-minimal-luxe" || templateId === "eid-mubarak"
      ? "ken-burns"
      : "zoom-pulse";

  const productList = products
    .map(
      (p) =>
        `• *${p.name}* — ₹${formatThermalNumber(p.selling_price ?? p.price)}/-`
    )
    .join("\n");

  const caption = `*${storeName}* — ${headline}\n${subheadline}\n\n${productList}\n\n${preset.defaultCta}`;

  return {
    templateId,
    themeId: preset.recommendedThemeId,
    format,
    headline,
    subheadline,
    badgeText,
    ctaText: preset.defaultCta,
    animationStyle,
    caption,
    usedGemini: false,
  };
}

function isHexColor(v: unknown): v is string {
  return typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim());
}

function sanitizeSvgToDataUrl(rawSvg: unknown): string | undefined {
  if (typeof rawSvg !== "string") return undefined;
  const trimmed = rawSvg.trim();
  const start = trimmed.indexOf("<svg");
  const end = trimmed.lastIndexOf("</svg>");
  if (start === -1 || end === -1 || end <= start) return undefined;

  let svg = trimmed.slice(start, end + 6);
  // Strip executable/external elements to ensure safe canvas rendering without tainting
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<image[\s\S]*?(?:\/>|<\/image>)/gi, "")
    .replace(/on[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/https?:\/\/[^\s"'<>]+/gi, "");

  if (!/xmlns=/i.test(svg)) {
    svg = svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/width=/i.test(svg)) {
    svg = svg.replace("<svg", '<svg width="1080" height="1080"');
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface InlineImagePart {
  mimeType: string;
  data: string;
}

async function imageUrlToInlinePart(src?: string | null): Promise<InlineImagePart | null> {
  if (typeof window === "undefined") return null;
  const raw = (src || "").trim();
  if (!raw) return null;

  if (raw.startsWith("data:")) {
    const match = raw.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (match) {
      return { mimeType: match[1], data: match[2] };
    }
  }

  const loadImg = (url: string, cors?: string): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
      const img = new Image();
      if (cors) img.crossOrigin = cors;
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });

  let img: HTMLImageElement | null = null;
  if (raw.startsWith("data:") || raw.startsWith("blob:") || raw.startsWith("/")) {
    img = await loadImg(raw);
  } else {
    img = await loadImg(raw, "anonymous");
    if (!img) {
      try {
        const res = await fetch(raw, { mode: "cors" });
        if (res.ok) {
          const blob = await res.blob();
          const obj = URL.createObjectURL(blob);
          img = await loadImg(obj);
          URL.revokeObjectURL(obj);
        }
      } catch {
        img = null;
      }
    }
  }

  if (!img || !img.naturalWidth || !img.naturalHeight) return null;

  const maxDim = 768;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  return { mimeType: "image/jpeg", data: dataUrl.slice(commaIdx + 1) };
}

function mapFormatToGeminiAspect(format: AdFormatId): string {
  if (format === "story") return "9:16";
  if (format === "banner") return "16:9";
  if (format === "portrait") return "3:4";
  return "1:1";
}

interface DiscoveredModels {
  textModels: string[];
  imageModels: string[];
}

const discoveredModelsCache = new Map<string, DiscoveredModels>();

const DEFAULT_TEXT_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3-flash-preview",
  "gemini-3.6-flash",
];

const DEFAULT_IMAGE_MODELS = [
  "gemini-3.1-flash-image",
  "gemini-3.1-flash-image-preview",
  "gemini-3-pro-image",
  "gemini-3-pro-image-preview",
  "gemini-2.5-flash-image",
];

function uniqueList(items: string[]): string[] {
  return Array.from(new Set(items.filter(Boolean)));
}

async function discoverGeminiModels(key: string): Promise<DiscoveredModels> {
  const cached = discoveredModelsCache.get(key);
  if (cached) return cached;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=100`
    );
    if (!res.ok) {
      return { textModels: DEFAULT_TEXT_MODELS, imageModels: DEFAULT_IMAGE_MODELS };
    }
    const data = await res.json();
    const list: Array<{ name?: string; supportedGenerationMethods?: string[] }> =
      Array.isArray(data?.models) ? data.models : [];

    const genContentIds = list
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
      .map((m) => String(m.name || "").replace(/^models\//, ""))
      .filter(Boolean);

    const scoreImage = (id: string): number => {
      if (/2\.0-flash-exp/i.test(id)) return 0;
      if (/3\.5.*image/i.test(id)) return 100;
      if (/3\.1.*flash.*image/i.test(id)) return 95;
      if (/3.*pro.*image/i.test(id)) return 90;
      if (/nano-banana/i.test(id)) return 85;
      if (/2\.5.*flash.*image/i.test(id)) return 80;
      if (/image/i.test(id)) return 70;
      return 0;
    };

    const scoreText = (id: string): number => {
      if (
        /(image|tts|audio|embedding|robotics|computer-use|aqa|native-audio|veo|lyria|gemma)/i.test(id) ||
        /gemini-1\.|gemini-2\.0|gemini-2\.5-flash-lite/i.test(id)
      ) {
        return -1;
      }
      if (/^gemini-3\.5-flash-lite$/i.test(id)) return 100;
      if (/^gemini-3\.5-flash$/i.test(id)) return 98;
      if (/gemini-3\.6.*flash/i.test(id)) return 95;
      if (/gemini-3\.5/i.test(id)) return 92;
      if (/gemini-3.*flash/i.test(id)) return 88;
      if (/gemini-.*flash/i.test(id)) return 60;
      if (/gemini-/i.test(id)) return 40;
      return -1;
    };

    const imgFound = genContentIds
      .filter((id) => scoreImage(id) > 0)
      .sort((a, b) => scoreImage(b) - scoreImage(a));

    const txtFound = genContentIds
      .filter((id) => scoreText(id) > 0)
      .sort((a, b) => scoreText(b) - scoreText(a));

    const result: DiscoveredModels = {
      textModels: txtFound.length > 0 ? uniqueList([...txtFound, ...DEFAULT_TEXT_MODELS]) : DEFAULT_TEXT_MODELS,
      imageModels: imgFound.length > 0 ? uniqueList([...imgFound, ...DEFAULT_IMAGE_MODELS]) : DEFAULT_IMAGE_MODELS,
    };
    discoveredModelsCache.set(key, result);
    return result;
  } catch {
    return { textModels: DEFAULT_TEXT_MODELS, imageModels: DEFAULT_IMAGE_MODELS };
  }
}

interface InteractionContentBlock {
  type?: string;
  text?: string;
  mime_type?: string;
  mimeType?: string;
  data?: string;
  inline_data?: { mime_type?: string; data?: string };
  inlineData?: { mimeType?: string; data?: string };
}

function extractInteractionText(json: Record<string, unknown>): string {
  if (typeof json.output_text === "string" && json.output_text.trim()) {
    return json.output_text.trim();
  }
  const chunks: string[] = [];
  const steps = Array.isArray(json.steps) ? (json.steps as Array<{ type?: string; content?: unknown }>) : [];
  for (const s of steps) {
    if (s.type === "thought") continue;
    const content = Array.isArray(s.content) ? (s.content as InteractionContentBlock[]) : [];
    for (const c of content) {
      if ((c.type === "text" || !c.type) && typeof c.text === "string") {
        chunks.push(c.text);
      }
    }
  }
  const outputs = Array.isArray(json.outputs) ? (json.outputs as InteractionContentBlock[]) : [];
  for (const o of outputs) {
    if ((o.type === "text" || !o.type) && typeof o.text === "string") {
      chunks.push(o.text);
    }
  }
  return chunks.join("").trim();
}

function extractInteractionImage(json: Record<string, unknown>): string | undefined {
  const blocks: InteractionContentBlock[] = [];
  const steps = Array.isArray(json.steps) ? (json.steps as Array<{ type?: string; content?: unknown }>) : [];
  for (const s of steps) {
    if (Array.isArray(s.content)) {
      blocks.push(...(s.content as InteractionContentBlock[]));
    }
  }
  const outputs = Array.isArray(json.outputs) ? (json.outputs as InteractionContentBlock[]) : [];
  blocks.push(...outputs);

  for (const b of blocks) {
    if (b.type === "image" && typeof b.data === "string" && b.data) {
      const mime = b.mime_type || b.mimeType || "image/png";
      return `data:${mime};base64,${b.data}`;
    }
    if (b.inline_data?.data) {
      return `data:${b.inline_data.mime_type || "image/png"};base64,${b.inline_data.data}`;
    }
    if (b.inlineData?.data) {
      return `data:${b.inlineData.mimeType || "image/png"};base64,${b.inlineData.data}`;
    }
  }
  return undefined;
}

async function runGeminiImageRequest(params: {
  key: string;
  parts: Array<{ text: string } | { inlineData: InlineImagePart }>;
  format: AdFormatId;
}): Promise<{ dataUrl?: string; error?: string }> {
  const { key, parts, format } = params;
  const aspectRatio = mapFormatToGeminiAspect(format);
  const { imageModels } = await discoverGeminiModels(key);
  const errors: string[] = [];

  // 1. Try standard generateContent across current Gemini 3.1 / 3 Pro / 2.5 image models
  for (const modelId of imageModels) {
    for (const includeImageConfig of [true, false]) {
      try {
        const generationConfig: Record<string, unknown> = {
          responseModalities: ["TEXT", "IMAGE"],
        };
        if (includeImageConfig) {
          generationConfig.imageConfig = { aspectRatio };
        }

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig,
            }),
          }
        );

        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          const msg = errBody?.error?.message || `HTTP ${res.status}`;
          if (includeImageConfig && res.status === 400 && /imageConfig|aspectRatio|Unknown name/i.test(msg)) {
            continue;
          }
          errors.push(`${modelId}: ${msg}`);
          break;
        }

        const json = await res.json();
        const respParts: Array<{ inlineData?: { mimeType?: string; data?: string } }> =
          json?.candidates?.[0]?.content?.parts || [];
        const imgPart = respParts.find((p) => p?.inlineData?.data);
        if (imgPart?.inlineData?.data) {
          const mime = imgPart.inlineData.mimeType || "image/png";
          return { dataUrl: `data:${mime};base64,${imgPart.inlineData.data}` };
        }
        errors.push(`${modelId}: no image output returned`);
        break;
      } catch (e) {
        errors.push(`${modelId}: ${e instanceof Error ? e.message : "failed"}`);
        break;
      }
    }
  }

  // 2. Fallback: Try Google Interactions API (/v1beta/interactions) for image generation
  const interactionInput = parts.map((p) =>
    "text" in p
      ? { type: "text", text: p.text }
      : { type: "image", mime_type: p.inlineData.mimeType, data: p.inlineData.data }
  );
  for (const interModel of ["gemini-3.1-flash-image", "gemini-3-pro-image", "gemini-3.5-flash-lite"]) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: interModel,
            input: interactionInput,
            response_modalities: ["TEXT", "IMAGE"],
            generation_config: {
              image_config: { aspect_ratio: aspectRatio },
            },
          }),
        }
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        errors.push(`interactions/${interModel}: ${errBody?.error?.message || `HTTP ${res.status}`}`);
        continue;
      }
      const json = (await res.json()) as Record<string, unknown>;
      const imgUrl = extractInteractionImage(json);
      if (imgUrl) return { dataUrl: imgUrl };
    } catch (e) {
      errors.push(`interactions/${interModel}: ${e instanceof Error ? e.message : "failed"}`);
    }
  }

  return { error: errors[0] || "Image generation unavailable on this API key" };
}

async function generateGeminiArtImage(params: {
  key: string;
  prompt: string;
  artPrompt: string;
  format: AdFormatId;
  prodSummary: string;
  posterMode: AiPosterMode;
  storeName: string;
  headline: string;
  subheadline: string;
  badgeText: string;
  ctaText: string;
  productImageParts: InlineImagePart[];
}): Promise<{ dataUrl?: string; error?: string }> {
  const {
    key,
    prompt,
    artPrompt,
    format,
    prodSummary,
    posterMode,
    storeName,
    headline,
    subheadline,
    badgeText,
    ctaText,
    productImageParts,
  } = params;

  const ratioDesc =
    format === "story"
      ? "vertical 9:16 portrait composition"
      : format === "banner"
      ? "wide 16:9 horizontal composition"
      : format === "portrait"
      ? "vertical 4:5 portrait composition"
      : "1:1 square composition";

  const imageRequestPrompt =
    posterMode === "pure-gemini-poster"
      ? `Create a COMPLETE, agency-grade finished retail advertising poster image (${ratioDesc}) directly from this brief:
User Request: ${prompt}
Art Direction: ${artPrompt}
Store Branding: "${storeName}"
Main Headline: "${headline}"
Subheadline: "${subheadline}"
Offer Badge: "${badgeText}"
Call-to-Action Footer: "${ctaText}"
Featured Products & Pricing: ${prodSummary || "Special Store Deals"}

DESIGN INSTRUCTIONS:
1. Compose the entire poster creatively on your own — rich bespoke scenery, studio lighting, festive/editorial decorations, custom typography hierarchy, offer badges, and dynamic composition tailored to the prompt.
2. ${
          productImageParts.length > 0
            ? "Use the attached product reference photo(s) as the hero product(s) inside the design, keeping their packaging recognizable with natural studio lighting and realistic shadows."
            : "Illustrate appetizing/eye-catching hero product visuals matching the prompt."
        }
3. Spell the store name, headline, badge, and ₹ prices clearly and accurately in crisp typography.`
      : `Create a fresh, bespoke commercial retail poster background artwork (${ratioDesc}) for this campaign:
Theme / User Request: ${prompt}
Featured Products Context: ${prodSummary || "Indian grocery & retail special"}
Art Direction: ${artPrompt}

CRITICAL VISUAL RULES:
1. Render rich, vibrant advertising artwork, lighting, textures, festive/seasonal illustrations or studio backdrop tailored specifically to the theme.
2. Leave a clean, subtly lit focal stage/podium space in the middle-to-lower zone so real product photos can sit cleanly on top.
3. DO NOT include any text, words, typography, letters, numbers, price tags, watermarks, or logos anywhere in the generated image.`;

  const parts: Array<{ text: string } | { inlineData: InlineImagePart }> = [
    { text: imageRequestPrompt },
  ];
  if (posterMode === "pure-gemini-poster" && productImageParts.length > 0) {
    for (const part of productImageParts.slice(0, 2)) {
      parts.push({ inlineData: part });
    }
  }

  return await runGeminiImageRequest({ key, parts, format });
}

export async function editAdImageWithGemini(params: {
  currentImageUrl: string;
  editInstruction: string;
  format: AdFormatId;
  geminiApiKey?: string | null;
}): Promise<{ dataUrl?: string; error?: string }> {
  const { currentImageUrl, editInstruction, format, geminiApiKey } = params;
  const key = (
    geminiApiKey ||
    (typeof window !== "undefined" ? localStorage.getItem("gemini_api_key") : null) ||
    ""
  ).trim();
  if (!key) {
    return { error: "Connect a Google Gemini API key first to edit designs with AI." };
  }
  const sourcePart = await imageUrlToInlinePart(currentImageUrl);
  if (!sourcePart) {
    return { error: "Could not read the current canvas image for editing." };
  }

  const editPrompt = `Edit the attached advertising banner/poster design according to this exact instruction:
"${editInstruction.trim()}"

Keep the overall quality crisp, high-resolution, and commercially polished while accurately applying the requested changes.`;

  return await runGeminiImageRequest({
    key,
    parts: [{ text: editPrompt }, { inlineData: sourcePart }],
    format,
  });
}

export async function generateAiAdBanner(params: {
  prompt: string;
  products: Product[];
  storeName: string;
  geminiApiKey?: string | null;
  generateAiImage?: boolean;
  posterMode?: AiPosterMode;
  customProductImages?: Record<string, string>;
}): Promise<AiGeneratedAdSuggestion> {
  const {
    prompt,
    products,
    storeName,
    geminiApiKey,
    generateAiImage = true,
    posterMode = "pure-gemini-poster",
    customProductImages = {},
  } = params;
  const key = (
    geminiApiKey ||
    (typeof window !== "undefined" ? localStorage.getItem("gemini_api_key") : null) ||
    ""
  ).trim();

  const fallback = ruleBasedAiComposer(prompt, products, storeName);
  if (!key) {
    return fallback;
  }

  const prodSummary = products
    .map((p) => {
      const sell = Number(p.selling_price ?? p.price ?? 0);
      const mrp = Number(p.mrp ?? 0);
      return `${p.name} [MRP: ₹${mrp}, Price: ₹${sell}]`;
    })
    .join("; ");

  const validLayouts: AiLayoutStyle[] = [
    "floating-podium",
    "editorial-split",
    "arch-showcase",
    "diagonal-ribbon",
    "magazine-glass",
  ];
  const validMotifs: AiMotifStyle[] = [
    "bokeh",
    "confetti",
    "sunburst",
    "botanical",
    "lanterns",
    "neon-grid",
    "waves",
    "geometric",
    "sparkles",
    "rangoli",
  ];

  const sysPrompt = `You are a brand & poster creative director designing a fresh promotional banner for "${storeName}".
Shopkeeper's prompt: "${prompt}"
Selected products: ${prodSummary || "Store Special"}

Invent a fresh visual concept custom-made for this prompt. Respond ONLY with a valid JSON object (no markdown fences, no commentary):
{
  "format": "square|story|portrait|banner",
  "layoutStyle": "${validLayouts.join("|")}",
  "motif": "${validMotifs.join("|")}",
  "isLightBackground": false,
  "palette": {
    "label": "2-3 word theme name",
    "bgStart": "#RRGGBB",
    "bgMid": "#RRGGBB",
    "bgEnd": "#RRGGBB",
    "accent": "#RRGGBB",
    "badgeBg": "#RRGGBB",
    "badgeText": "#RRGGBB",
    "cardBg": "#RRGGBB",
    "textPrimary": "#RRGGBB"
  },
  "headline": "SHORT PUNCHY UPPERCASE HEADLINE MAX 30 CHARS",
  "subheadline": "Compelling subtitle max 48 chars",
  "badgeText": "2 WORD OFFER BADGE",
  "ctaText": "SHORT CALL TO ACTION",
  "animationStyle": "zoom-pulse|slideshow|ken-burns",
  "artPrompt": "Detailed artistic visual direction for an AI poster image describing textures, colors, lighting, props, and mood",
  "caption": "WhatsApp/Instagram ready post caption with emojis & prices"
}`;

  interface GeminiDesignJson {
    format?: string;
    layoutStyle?: string;
    motif?: string;
    isLightBackground?: boolean;
    palette?: {
      label?: string;
      bgStart?: string;
      bgMid?: string;
      bgEnd?: string;
      accent?: string;
      badgeBg?: string;
      badgeText?: string;
      cardBg?: string;
      textPrimary?: string;
    };
    headline?: string;
    subheadline?: string;
    badgeText?: string;
    ctaText?: string;
    animationStyle?: string;
    artPrompt?: string;
    svgBackdrop?: string;
    caption?: string;
  }

  const parseJsonLoose = (rawText: string): GeminiDesignJson | null => {
    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    const slice =
      firstBrace !== -1 && lastBrace > firstBrace
        ? cleaned.slice(firstBrace, lastBrace + 1)
        : cleaned;
    try {
      return JSON.parse(slice) as GeminiDesignJson;
    } catch {
      return null;
    }
  };

  const { textModels } = await discoverGeminiModels(key);
  let parsed: GeminiDesignJson | null = null;
  const textErrors: string[] = [];

  // 1. Try Google's recommended Interactions API (/v1beta/interactions) with gemini-3.5-flash-lite & 3.5-flash
  for (const interModel of ["gemini-3.5-flash-lite", "gemini-3.5-flash"]) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: interModel,
            input: sysPrompt,
          }),
        }
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        textErrors.push(`interactions/${interModel}: ${errBody?.error?.message || `HTTP ${res.status}`}`);
        continue;
      }
      const json = (await res.json()) as Record<string, unknown>;
      const txt = extractInteractionText(json);
      const obj = parseJsonLoose(txt);
      if (obj) {
        parsed = obj;
        break;
      }
      textErrors.push(`interactions/${interModel}: invalid JSON response`);
    } catch (e) {
      textErrors.push(`interactions/${interModel}: ${e instanceof Error ? e.message : "failed"}`);
    }
  }

  // 2. Fallback: Try generateContent across active discovered models
  if (!parsed) {
    for (const model of textModels) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ parts: [{ text: sysPrompt }] }],
              generationConfig: {
                temperature: 0.9,
                responseMimeType: "application/json",
              },
            }),
          }
        );

        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          textErrors.push(`${model}: ${errBody?.error?.message || `HTTP ${res.status}`}`);
          continue;
        }

        const json = await res.json();
        const respParts: Array<{ text?: string; thought?: boolean }> =
          json?.candidates?.[0]?.content?.parts || [];
        const rawText = respParts
          .filter((p) => !p.thought && typeof p.text === "string")
          .map((p) => p.text)
          .join("")
          .trim();
        const obj = parseJsonLoose(rawText);
        if (obj) {
          parsed = obj;
          break;
        }
        textErrors.push(`${model}: invalid JSON response`);
      } catch (e) {
        textErrors.push(`${model}: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
  }

  const firstTextErr = textErrors[0];
  const isInvalidKey = Boolean(firstTextErr && /API key not valid|API_KEY_INVALID|PERMISSION_DENIED/i.test(firstTextErr));
  if (!parsed && (!generateAiImage || isInvalidKey)) {
    return {
      ...fallback,
      usedGemini: false,
      geminiError: firstTextErr || "Gemini API request failed",
    };
  }

  const pSafe: GeminiDesignJson = parsed || {};
  const chosenFormat: AdFormatId = ["square", "story", "portrait", "banner"].includes(
    String(pSafe.format || "")
  )
    ? (pSafe.format as AdFormatId)
    : fallback.format;

  const chosenLayout: AiLayoutStyle = validLayouts.includes(
    pSafe.layoutStyle as AiLayoutStyle
  )
    ? (pSafe.layoutStyle as AiLayoutStyle)
    : "floating-podium";

  const chosenMotif: AiMotifStyle = validMotifs.includes(pSafe.motif as AiMotifStyle)
    ? (pSafe.motif as AiMotifStyle)
    : "sparkles";

  const chosenAnim: AdAnimationStyle = ["zoom-pulse", "slideshow", "ken-burns"].includes(
    String(pSafe.animationStyle || "")
  )
    ? (pSafe.animationStyle as AdAnimationStyle)
    : fallback.animationStyle;

  const baseTheme = AD_THEME_COLORS[0];
  const pPal = pSafe.palette;
  const customTheme: AdThemeColor = {
    id: `ai-${Date.now()}`,
    label: pPal?.label?.trim() || "AI Bespoke Palette",
    bgStart: isHexColor(pPal?.bgStart) ? pPal.bgStart.trim() : baseTheme.bgStart,
    bgMid: isHexColor(pPal?.bgMid) ? pPal.bgMid.trim() : undefined,
    bgEnd: isHexColor(pPal?.bgEnd) ? pPal.bgEnd.trim() : baseTheme.bgEnd,
    accent: isHexColor(pPal?.accent) ? pPal.accent.trim() : baseTheme.accent,
    badgeBg: isHexColor(pPal?.badgeBg) ? pPal.badgeBg.trim() : baseTheme.badgeBg,
    badgeText: isHexColor(pPal?.badgeText) ? pPal.badgeText.trim() : baseTheme.badgeText,
    cardBg: isHexColor(pPal?.cardBg) ? pPal.cardBg.trim() : "#ffffff",
    textPrimary: isHexColor(pPal?.textPrimary) ? pPal.textPrimary.trim() : "#ffffff",
    isLight: Boolean(pSafe.isLightBackground),
  };

  let generatedBgUrl = sanitizeSvgToDataUrl(pSafe.svgBackdrop);
  let generatedImage = false;
  let imageWarning: string | undefined;

  const finalHeadline = pSafe.headline?.trim() || fallback.headline;
  const finalSubheadline = pSafe.subheadline?.trim() || fallback.subheadline;
  const finalBadgeText = pSafe.badgeText?.trim() || fallback.badgeText;
  const finalCtaText = pSafe.ctaText?.trim() || fallback.ctaText;

  if (generateAiImage) {
    const prodImgParts: InlineImagePart[] = [];
    if (posterMode === "pure-gemini-poster" && products.length > 0) {
      const converted = await Promise.all(
        products.slice(0, 2).map((p) =>
          imageUrlToInlinePart(customProductImages[p.id] || p.image_url)
        )
      );
      for (const part of converted) {
        if (part) prodImgParts.push(part);
      }
    }

    const imgResult = await generateGeminiArtImage({
      key,
      prompt,
      artPrompt:
        pSafe.artPrompt?.trim() ||
        `Vibrant modern retail advertising illustration for ${prompt}`,
      format: chosenFormat,
      prodSummary,
      posterMode,
      storeName,
      headline: finalHeadline,
      subheadline: finalSubheadline,
      badgeText: finalBadgeText,
      ctaText: finalCtaText,
      productImageParts: prodImgParts,
    });
    if (imgResult.dataUrl) {
      generatedBgUrl = imgResult.dataUrl;
      generatedImage = true;
    } else if (imgResult.error) {
      imageWarning = imgResult.error;
    }
  }

  if (!parsed && !generatedImage) {
    return {
      ...fallback,
      usedGemini: false,
      geminiError: firstTextErr || imageWarning || "Gemini API request failed",
    };
  }

  return {
    templateId: "ai-custom",
    themeId: customTheme.id,
    customTheme,
    aiLayout: chosenLayout,
    aiMotif: chosenMotif,
    generatedBgUrl,
    generatedImage,
    purePosterMode: posterMode === "pure-gemini-poster" && generatedImage,
    artDirectionNote: pSafe.artPrompt?.trim() || imageWarning,
    format: chosenFormat,
    headline: finalHeadline,
    subheadline: finalSubheadline,
    badgeText: finalBadgeText,
    ctaText: finalCtaText,
    animationStyle: chosenAnim,
    caption: pSafe.caption?.trim() || fallback.caption,
    usedGemini: true,
    geminiError: imageWarning && !generatedImage ? imageWarning : undefined,
  };
}
