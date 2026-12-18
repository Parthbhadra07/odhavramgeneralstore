export type HomeSeasonalMotif =
  | "clean"
  | "sparkle"
  | "christmas"
  | "winter"
  | "holi"
  | "uttarayan"
  | "diwali"
  | "navratri"
  | "ganpati"
  | "rakhi"
  | "eid"
  | "patriot"
  | "newyear";

export interface FestivalEffectOption {
  id: HomeSeasonalMotif;
  label: string;
  emoji: string;
  shortDesc: string;
}

export const FESTIVAL_EFFECT_OPTIONS: FestivalEffectOption[] = [
  { id: "christmas", label: "Christmas (Santa, Snowman & Snow)", emoji: "🎅", shortDesc: "Santa, snow drift, snowman & falling snow" },
  { id: "holi", label: "Holi (Popping Balloons & Pichkari)", emoji: "🎨", shortDesc: "Popping color balloons, pichkari & gulal splash" },
  { id: "uttarayan", label: "Uttarayan (Flying Kites & Firki)", emoji: "🪁", shortDesc: "Soaring Patang kites with waving tails & firki" },
  { id: "diwali", label: "Diwali (Diyas, Lanterns & Crackers)", emoji: "🪔", shortDesc: "Flickering diyas, marigold toran & sky lanterns" },
  { id: "navratri", label: "Navratri (Garba, Dandiya & Lights)", emoji: "💃", shortDesc: "Dandiya sticks, garba umbrellas & fairy lights" },
  { id: "ganpati", label: "Ganesh Chaturthi (Toran & Petals)", emoji: "🌺", shortDesc: "Marigold toran, glowing diyas & falling petals" },
  { id: "rakhi", label: "Raksha Bandhan (Rakhis & Confetti)", emoji: "🧵", shortDesc: "Decorative rakhi medallions & golden confetti" },
  { id: "eid", label: "Eid Mubarak (Crescent & Fanoos)", emoji: "🌙", shortDesc: "Golden crescent moon, lanterns & stars" },
  { id: "patriot", label: "Independence / Republic Day", emoji: "🇮🇳", shortDesc: "Tricolor ribbons & falling saffron/green petals" },
  { id: "newyear", label: "New Year Party (Balloons & Stars)", emoji: "🎉", shortDesc: "Rising celebration balloons & party confetti" },
  { id: "sparkle", label: "Festive Sparkle & Glow", emoji: "✨", shortDesc: "Subtle twinkling stars & warm ambient glow" },
  { id: "clean", label: "Clean Everyday Storefront", emoji: "🛒", shortDesc: "No animated festival overlay" },
];

export const VALID_FESTIVAL_MOTIFS: HomeSeasonalMotif[] = [
  "clean",
  "sparkle",
  "christmas",
  "winter",
  "holi",
  "uttarayan",
  "diwali",
  "navratri",
  "ganpati",
  "rakhi",
  "eid",
  "patriot",
  "newyear",
];

export interface HomeThemePrefs {
  presetId: string;
  headerBgStart: string;
  headerBgEnd: string;
  accentColor: string;
  bestsellerBgStart: string;
  bestsellerBgEnd: string;
  buttonAccentColor: string;
  pageBgTint: string;
  navbarBgColor?: string;
  footerBgColor?: string;
  heroBadgeText: string;
  heroTitle: string;
  heroSubtitle: string;
  bestsellerTitle: string;
  seasonalMotif: HomeSeasonalMotif;
}

export const DEFAULT_HOME_THEME: HomeThemePrefs = {
  presetId: "festive-crimson",
  headerBgStart: "#7f1d1d",
  headerBgEnd: "#b91c1c",
  accentColor: "#b4864b",
  bestsellerBgStart: "#dc2626",
  bestsellerBgEnd: "#b91c1c",
  buttonAccentColor: "#1d4ed8",
  pageBgTint: "#f8fafc",
  navbarBgColor: "#ffffff",
  footerBgColor: "#7f1d1d",
  heroBadgeText: "SUPER SAVER DEALS",
  heroTitle: "FRESH GROCERIES & DAILY NEEDS",
  heroSubtitle: "Best store prices · Fast local delivery in Vapi",
  bestsellerTitle: "Bestsellers",
  seasonalMotif: "sparkle",
};

export interface HomeThemePreset {
  id: string;
  label: string;
  prefs: Omit<HomeThemePrefs, "presetId" | "heroBadgeText" | "heroTitle" | "heroSubtitle" | "bestsellerTitle">;
}

export const HOME_THEME_PRESETS: HomeThemePreset[] = [
  {
    id: "festive-crimson",
    label: "Festive Crimson & Gold",
    prefs: {
      headerBgStart: "#7f1d1d",
      headerBgEnd: "#b91c1c",
      accentColor: "#b4864b",
      bestsellerBgStart: "#dc2626",
      bestsellerBgEnd: "#991b1b",
      buttonAccentColor: "#1d4ed8",
      pageBgTint: "#fff8f6",
      seasonalMotif: "sparkle",
    },
  },
  {
    id: "fresh-emerald",
    label: "Fresh Grocery Green",
    prefs: {
      headerBgStart: "#064e3b",
      headerBgEnd: "#15803d",
      accentColor: "#047857",
      bestsellerBgStart: "#16a34a",
      bestsellerBgEnd: "#15803d",
      buttonAccentColor: "#15803d",
      pageBgTint: "#f3faf6",
      seasonalMotif: "clean",
    },
  },
  {
    id: "royal-blue",
    label: "Royal Supermart Blue",
    prefs: {
      headerBgStart: "#1e3a8a",
      headerBgEnd: "#1d4ed8",
      accentColor: "#2563eb",
      bestsellerBgStart: "#1d4ed8",
      bestsellerBgEnd: "#1e40af",
      buttonAccentColor: "#1d4ed8",
      pageBgTint: "#f4f8ff",
      seasonalMotif: "sparkle",
    },
  },
  {
    id: "diwali-saffron",
    label: "Diwali Saffron & Gold",
    prefs: {
      headerBgStart: "#7c2d12",
      headerBgEnd: "#c2410c",
      accentColor: "#d97706",
      bestsellerBgStart: "#ea580c",
      bestsellerBgEnd: "#9a3412",
      buttonAccentColor: "#b45309",
      pageBgTint: "#fffaf2",
      seasonalMotif: "diwali",
    },
  },
  {
    id: "winter-berry",
    label: "Christmas Santa & Snow",
    prefs: {
      headerBgStart: "#7f1d1d",
      headerBgEnd: "#b91c1c",
      accentColor: "#a16207",
      bestsellerBgStart: "#dc2626",
      bestsellerBgEnd: "#991b1b",
      buttonAccentColor: "#15803d",
      pageBgTint: "#fff5f7",
      seasonalMotif: "christmas",
    },
  },
  {
    id: "holi-splash",
    label: "Holi Popping Balloons",
    prefs: {
      headerBgStart: "#831843",
      headerBgEnd: "#db2777",
      accentColor: "#0d9488",
      bestsellerBgStart: "#7e22ce",
      bestsellerBgEnd: "#be185d",
      buttonAccentColor: "#db2777",
      pageBgTint: "#fdf2f8",
      seasonalMotif: "holi",
    },
  },
  {
    id: "uttarayan-sky",
    label: "Uttarayan Flying Kites",
    prefs: {
      headerBgStart: "#0c4a6e",
      headerBgEnd: "#0284c7",
      accentColor: "#ea580c",
      bestsellerBgStart: "#f97316",
      bestsellerBgEnd: "#c2410c",
      buttonAccentColor: "#0284c7",
      pageBgTint: "#f0f9ff",
      seasonalMotif: "uttarayan",
    },
  },
  {
    id: "navratri-garba",
    label: "Navratri Garba Nights",
    prefs: {
      headerBgStart: "#4c1d95",
      headerBgEnd: "#be185d",
      accentColor: "#d97706",
      bestsellerBgStart: "#c026d3",
      bestsellerBgEnd: "#7e22ce",
      buttonAccentColor: "#9333ea",
      pageBgTint: "#faf5ff",
      seasonalMotif: "navratri",
    },
  },
  {
    id: "ganpati-marigold",
    label: "Ganpati Marigold & Gold",
    prefs: {
      headerBgStart: "#9a3412",
      headerBgEnd: "#ea580c",
      accentColor: "#ca8a04",
      bestsellerBgStart: "#dc2626",
      bestsellerBgEnd: "#9a3412",
      buttonAccentColor: "#c2410c",
      pageBgTint: "#fff7ed",
      seasonalMotif: "ganpati",
    },
  },
  {
    id: "eid-emerald",
    label: "Eid Crescent Emerald",
    prefs: {
      headerBgStart: "#064e3b",
      headerBgEnd: "#0f766e",
      accentColor: "#ca8a04",
      bestsellerBgStart: "#047857",
      bestsellerBgEnd: "#065f46",
      buttonAccentColor: "#0f766e",
      pageBgTint: "#f0fdf9",
      seasonalMotif: "eid",
    },
  },
  {
    id: "royal-plum",
    label: "Modern Plum & Violet",
    prefs: {
      headerBgStart: "#4c1d95",
      headerBgEnd: "#7e22ce",
      accentColor: "#9333ea",
      bestsellerBgStart: "#6d28d9",
      bestsellerBgEnd: "#4c1d95",
      buttonAccentColor: "#6d28d9",
      pageBgTint: "#faf5ff",
      seasonalMotif: "sparkle",
    },
  },
];

const LOCAL_HOME_THEME_KEY = "ogs_home_theme_prefs";

function isValidHex(val: unknown): val is string {
  return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function normalizeHomeThemePrefs(raw?: Partial<HomeThemePrefs> | null): HomeThemePrefs {
  if (!raw) return { ...DEFAULT_HOME_THEME };
  const headerBgStart = isValidHex(raw.headerBgStart) ? raw.headerBgStart.trim() : DEFAULT_HOME_THEME.headerBgStart;
  return {
    presetId: raw.presetId?.trim() || DEFAULT_HOME_THEME.presetId,
    headerBgStart,
    headerBgEnd: isValidHex(raw.headerBgEnd) ? raw.headerBgEnd.trim() : DEFAULT_HOME_THEME.headerBgEnd,
    accentColor: isValidHex(raw.accentColor) ? raw.accentColor.trim() : DEFAULT_HOME_THEME.accentColor,
    bestsellerBgStart: isValidHex(raw.bestsellerBgStart) ? raw.bestsellerBgStart.trim() : DEFAULT_HOME_THEME.bestsellerBgStart,
    bestsellerBgEnd: isValidHex(raw.bestsellerBgEnd) ? raw.bestsellerBgEnd.trim() : DEFAULT_HOME_THEME.bestsellerBgEnd,
    buttonAccentColor: isValidHex(raw.buttonAccentColor) ? raw.buttonAccentColor.trim() : DEFAULT_HOME_THEME.buttonAccentColor,
    pageBgTint: isValidHex(raw.pageBgTint) ? raw.pageBgTint.trim() : DEFAULT_HOME_THEME.pageBgTint,
    navbarBgColor: isValidHex(raw.navbarBgColor) ? raw.navbarBgColor.trim() : DEFAULT_HOME_THEME.navbarBgColor,
    footerBgColor: isValidHex(raw.footerBgColor) ? raw.footerBgColor.trim() : headerBgStart,
    heroBadgeText: raw.heroBadgeText?.trim() || DEFAULT_HOME_THEME.heroBadgeText,
    heroTitle: raw.heroTitle?.trim() || DEFAULT_HOME_THEME.heroTitle,
    heroSubtitle: raw.heroSubtitle?.trim() || DEFAULT_HOME_THEME.heroSubtitle,
    bestsellerTitle: raw.bestsellerTitle?.trim() || DEFAULT_HOME_THEME.bestsellerTitle,
    seasonalMotif: (VALID_FESTIVAL_MOTIFS.includes(String(raw.seasonalMotif || "") as HomeSeasonalMotif)
      ? raw.seasonalMotif === "winter"
        ? "christmas"
        : raw.seasonalMotif
      : DEFAULT_HOME_THEME.seasonalMotif) as HomeSeasonalMotif,
  };
}

export function applyHomeThemeToDocument(theme: HomeThemePrefs, isAdminRoute = false) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const normalized = normalizeHomeThemePrefs(theme);
  root.style.setProperty("--site-primary", isAdminRoute ? "#16a34a" : normalized.buttonAccentColor);
  root.style.setProperty("--site-header-start", normalized.headerBgStart);
  root.style.setProperty("--site-header-end", normalized.headerBgEnd);
  root.style.setProperty("--site-accent", normalized.accentColor);
  root.style.setProperty("--site-bestseller-start", normalized.bestsellerBgStart);
  root.style.setProperty("--site-bestseller-end", normalized.bestsellerBgEnd);
  root.style.setProperty("--site-page-bg", normalized.pageBgTint);
  root.style.setProperty("--site-navbar-bg", normalized.navbarBgColor || "#ffffff");
  root.style.setProperty("--site-footer-bg", normalized.footerBgColor || normalized.headerBgStart);
  if (isAdminRoute) {
    root.style.removeProperty("--background");
    document.body.style.backgroundColor = "";
  } else {
    root.style.setProperty("--background", normalized.pageBgTint);
    document.body.style.backgroundColor = normalized.pageBgTint;
  }
}

export function readLocalHomeTheme(): HomeThemePrefs | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LOCAL_HOME_THEME_KEY);
    return raw ? normalizeHomeThemePrefs(JSON.parse(raw) as Partial<HomeThemePrefs>) : null;
  } catch {
    return null;
  }
}

export function writeLocalHomeTheme(prefs: HomeThemePrefs) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(LOCAL_HOME_THEME_KEY, JSON.stringify(prefs));
  } catch {}
}
