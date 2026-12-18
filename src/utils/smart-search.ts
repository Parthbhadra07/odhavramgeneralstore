import type { Product } from "@/types/database";

/**
 * Bidirectional Indian grocery, Hinglish, Gujarati, and common misspelling synonym groups.
 * Any query matching one term automatically expands to related terms in the group.
 */
const SYNONYM_GROUPS: string[][] = [
  ["atta", "aata", "wheat", "flour", "chakki", "gehu", "maida", "besan", "sooji", "suji", "rava"],
  ["rice", "chawal", "chaval", "basmati", "kolam", "sona masoori", "poha", "mamra", "murmura"],
  ["dal", "daal", "pulses", "toor", "tuvar", "tuver", "moong", "mung", "masoor", "chana", "urad", "rajma", "kabuli"],
  ["oil", "tel", "sunflower", "groundnut", "mustard", "soybean", "palmolein", "cottonseed", "cooking oil"],
  ["ghee", "butter", "makhan", "bilona"],
  ["milk", "dudh", "doodh", "dairy", "curd", "dahi", "paneer", "chaas", "lassi", "buttermilk", "amul"],
  ["sugar", "chini", "shakkar", "khand", "jaggery", "gud", "gol", "mishri"],
  ["salt", "namak", "sendha", "tata salt"],
  ["tea", "chai", "cha", "patti", "coffee", "nescafe", "bru"],
  ["biscuit", "biskut", "biskit", "cookies", "cookie", "rusk", "toast", "khari", "parle", "britannia"],
  ["chips", "wafer", "wafers", "namkeen", "farsan", "bhujia", "sev", "chevdo", "chivda", "kurkure", "snacks", "snack"],
  ["noodles", "noodle", "maggi", "yippee", "pasta", "macaroni", "vermicelli", "seviyan"],
  ["masala", "spice", "spices", "mirch", "mirchi", "chilli", "chili", "haldi", "turmeric", "dhaniya", "coriander", "jeera", "cumin", "hing", "garam masala", "goldiee"],
  ["sauce", "ketchup", "tomato sauce", "chutney", "jam", "pickle", "achar", "achaar"],
  ["soap", "sabun", "handwash", "bodywash", "shampoo", "conditioner", "hair oil", "dettol", "lifebuoy", "dove", "lux"],
  ["toothpaste", "paste", "colgate", "pepsodent", "closeup", "toothbrush", "brush", "mouthwash"],
  ["detergent", "surf", "washing powder", "vim", "dishwash", "utensil", "cleaner", "phenyl", "harpic", "lizol", "liquid"],
  ["dry fruit", "dryfruit", "dryfruits", "kaju", "cashew", "badam", "almond", "kishmish", "raisin", "pista", "dates", "khajoor", "akhrot", "walnut"],
  ["chocolate", "choco", "candy", "toffee", "dairy milk", "kitkat", "sweet", "mithai"],
  ["cold drink", "colddrink", "soda", "juice", "drink", "beverage", "coke", "pepsi", "sprite", "maaza", "frooti", "thums up"],
  ["pooja", "puja", "agarbatti", "dhoop", "camphor", "kapoor", "diya", "batti", "kumkum", "ghee"],
  ["potato", "aloo", "batata", "onion", "pyaz", "kanda", "tomato", "tamatar", "lemon", "nimbu", "garlic", "lahsun", "ginger", "adrak"],
  ["bread", "pav", "bun", "cake", "bakery"],
  ["diaper", "pampers", "mamypoko", "baby", "wipes", "sanitary", "pad", "whisper", "stayfree"],
];

const SYNONYM_LOOKUP: Map<string, string[]> = (() => {
  const map = new Map<string, string[]>();
  for (const group of SYNONYM_GROUPS) {
    for (const term of group) {
      const key = term.toLowerCase();
      const existing = map.get(key) ?? [];
      for (const peer of group) {
        if (peer !== key && !existing.includes(peer)) {
          existing.push(peer);
        }
      }
      map.set(key, existing);
    }
  }
  return map;
})();

function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[-_/.,+*()&]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(input: string): string[] {
  const norm = normalizeSearchText(input);
  return norm ? norm.split(" ").filter(Boolean) : [];
}

/** Fast bounded Damerau-Levenshtein distance for short grocery words & typos. */
function editDistanceBounded(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;

  const prev = new Array<number>(lenB + 1);
  const curr = new Array<number>(lenB + 1);
  for (let j = 0; j <= lenB; j++) prev[j] = j;

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let minRow = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lenB; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = val;
      if (val < minRow) minRow = val;
    }
    if (minRow > maxDist) return maxDist + 1;
    for (let j = 0; j <= lenB; j++) prev[j] = curr[j];
  }
  return prev[lenB];
}

function getSynonymsForToken(token: string): string[] {
  const direct = SYNONYM_LOOKUP.get(token);
  if (direct) return direct;

  // Check multi-word synonym phrases or plural-trimmed root ("biscuits" -> "biscuit")
  const singular = token.endsWith("s") && token.length > 3 ? token.slice(0, -1) : "";
  if (singular) {
    const singHits = SYNONYM_LOOKUP.get(singular);
    if (singHits) return [singular, ...singHits];
  }

  const extras: string[] = [];
  if (token.length >= 3) {
    for (const [k, peers] of SYNONYM_LOOKUP.entries()) {
      if (k.startsWith(token) || (token.length >= 4 && editDistanceBounded(token, k, 1) <= 1)) {
        if (!extras.includes(k)) extras.push(k);
        for (const p of peers) {
          if (!extras.includes(p)) extras.push(p);
        }
        if (extras.length >= 12) break;
      }
    }
  }
  return extras;
}

export interface SmartSearchMatch {
  product: Product;
  score: number;
  matchType: "exact" | "token" | "fuzzy" | "synonym" | "related";
}

function scoreProduct(
  product: Product,
  normQuery: string,
  queryTokens: string[],
  compactQuery: string,
  tokenSynonyms: string[][]
): SmartSearchMatch | null {
  const rawName = product.name || "";
  const nameNorm = normalizeSearchText(rawName);
  const brandNorm = normalizeSearchText(product.brand || "");
  const catNorm = normalizeSearchText(product.categories?.name || "");
  const barcodeNorm = (product.barcode || "").toLowerCase().trim();
  const skuNorm = (product.sku || "").toLowerCase().trim();
  const descNorm = normalizeSearchText(product.description || "");

  // Exact barcode / SKU match jumps straight to top
  if (barcodeNorm && (barcodeNorm === normQuery || barcodeNorm.includes(normQuery))) {
    return { product, score: 1500, matchType: "exact" };
  }
  if (skuNorm && (skuNorm === normQuery || skuNorm.includes(normQuery))) {
    return { product, score: 1400, matchType: "exact" };
  }

  let score = 0;
  let matchType: SmartSearchMatch["matchType"] = "token";

  // 1. Phrase / prefix / substring matches on name
  if (nameNorm === normQuery) {
    score = 1300;
    matchType = "exact";
  } else if (nameNorm.startsWith(normQuery)) {
    score = 1100;
    matchType = "exact";
  } else if (nameNorm.includes(normQuery)) {
    score = 920;
    matchType = "exact";
  } else if (
    compactQuery.length >= 3 &&
    nameNorm.replace(/\s+/g, "").includes(compactQuery)
  ) {
    // Handles "goldwin" -> "Gold Winner", "dairymilk" -> "Dairy Milk"
    score = 860;
    matchType = "exact";
  } else if (brandNorm.includes(normQuery) || catNorm.includes(normQuery)) {
    score = 780;
    matchType = "exact";
  }

  if (score > 0) {
    if (product.stock > 0) score += 20;
    return { product, score, matchType };
  }

  // 2. Multi-token + fuzzy + synonym matching across name, brand, category, description
  const haystackAll = `${nameNorm} ${brandNorm} ${catNorm} ${descNorm}`.trim();
  const nameWords = nameNorm.split(" ").filter(Boolean);
  const metaWords = `${brandNorm} ${catNorm}`.split(" ").filter(Boolean);
  const allWords = [...nameWords, ...metaWords];

  let matchedCount = 0;
  let tokenPoints = 0;
  let usedFuzzy = false;
  let usedSynonym = false;

  for (let i = 0; i < queryTokens.length; i++) {
    const qt = queryTokens[i];
    const maxEdit = qt.length >= 6 ? 2 : qt.length >= 4 ? 1 : 0;

    if (nameNorm.includes(qt)) {
      matchedCount++;
      tokenPoints += nameWords.some((w) => w.startsWith(qt)) ? 220 : 180;
      continue;
    }
    if (brandNorm.includes(qt) || catNorm.includes(qt)) {
      matchedCount++;
      tokenPoints += 145;
      continue;
    }
    if (descNorm.includes(qt)) {
      matchedCount++;
      tokenPoints += 105;
      continue;
    }

    // Fuzzy typo match on individual words
    let bestDist = maxEdit + 1;
    if (maxEdit > 0) {
      for (const word of allWords) {
        if (word.length < 3) continue;
        const d = editDistanceBounded(qt, word, maxEdit);
        if (d < bestDist) {
          bestDist = d;
          if (d === 1) break;
        }
      }
    }
    if (bestDist <= maxEdit) {
      matchedCount++;
      usedFuzzy = true;
      tokenPoints += bestDist === 1 ? 130 : 95;
      continue;
    }

    // Synonym / Hinglish match (e.g., "tel" -> "oil", "chini" -> "sugar")
    const syns = tokenSynonyms[i];
    if (syns.length > 0 && syns.some((s) => haystackAll.includes(s))) {
      matchedCount++;
      usedSynonym = true;
      tokenPoints += 110;
    }
  }

  if (matchedCount === queryTokens.length && matchedCount > 0) {
    score = 420 + tokenPoints;
    matchType = usedSynonym ? "synonym" : usedFuzzy ? "fuzzy" : "token";
  } else if (queryTokens.length > 1 && matchedCount > 0) {
    // Partial multi-word match ("gold winner 5l" when product is "Gold Winner 1L")
    score = 180 + matchedCount * 90;
    matchType = usedSynonym ? "synonym" : usedFuzzy ? "fuzzy" : "token";
  }

  if (score > 0) {
    if (product.stock > 0) score += 20;
    return { product, score, matchType };
  }

  return null;
}

/**
 * Ranks products with smart fuzzy, multi-token, Hinglish/grocery synonyms,
 * and adds related category items when direct matches exist or are sparse.
 */
export function smartSearchProducts(
  products: Product[],
  rawQuery: string,
  options?: { includeRelated?: boolean }
): Product[] {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) return products;

  const queryTokens = tokenize(rawQuery);
  if (queryTokens.length === 0) return products;

  const compactQuery = normQuery.replace(/\s+/g, "");
  const tokenSynonyms = queryTokens.map(getSynonymsForToken);

  const directMatches: SmartSearchMatch[] = [];
  const matchedIds = new Set<string>();
  const topCategoryIds = new Set<string>();

  for (const product of products) {
    const match = scoreProduct(product, normQuery, queryTokens, compactQuery, tokenSynonyms);
    if (match) {
      directMatches.push(match);
      matchedIds.add(product.id);
      if (match.score >= 500 && product.category_id) {
        topCategoryIds.add(product.category_id);
      }
    }
  }

  directMatches.sort((a, b) => b.score - a.score);

  // If includeRelated is enabled and top matches belong to categories, gently append related items from those categories
  const shouldAppendRelated =
    options?.includeRelated !== false &&
    topCategoryIds.size > 0 &&
    directMatches.length > 0 &&
    directMatches.length < 18;

  if (shouldAppendRelated) {
    const related: SmartSearchMatch[] = [];
    for (const product of products) {
      if (matchedIds.has(product.id)) continue;
      if (product.category_id && topCategoryIds.has(product.category_id)) {
        related.push({
          product,
          score: product.stock > 0 ? 50 : 10,
          matchType: "related",
        });
        if (related.length >= 12) break;
      }
    }
    related.sort((a, b) => b.score - a.score);
    return [...directMatches, ...related].map((m) => m.product);
  }

  return directMatches.map((m) => m.product);
}

export interface SearchSuggestionItem {
  id: string;
  label: string;
  imageUrl?: string | null;
  product: Product;
}

/**
 * Generates clean instant-commerce autocomplete suggestions with thumbnails
 * sorted by relevance (like Blinkit / Instamart search suggestions).
 */
export function getSmartSearchSuggestions(
  products: Product[],
  rawQuery: string,
  limit = 6
): SearchSuggestionItem[] {
  const norm = normalizeSearchText(rawQuery);
  if (!norm) return [];

  const ranked = smartSearchProducts(products, rawQuery, { includeRelated: false });
  const seenLabels = new Set<string>();
  const suggestions: SearchSuggestionItem[] = [];

  for (const p of ranked) {
    const cleanLabel = p.name.trim();
    const key = cleanLabel.toLowerCase();
    if (seenLabels.has(key)) continue;
    seenLabels.add(key);
    suggestions.push({
      id: p.id,
      label: cleanLabel,
      imageUrl: p.image_url,
      product: p,
    });
    if (suggestions.length >= limit) break;
  }

  return suggestions;
}

/** Splits a suggestion label into matching prefix vs completion for bold autocomplete formatting. */
export function splitSuggestionHighlight(
  label: string,
  query: string
): { before: string; matched: string; after: string } {
  const q = query.trim();
  if (!q) return { before: "", matched: "", after: label };
  const idx = label.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return { before: "", matched: "", after: label };
  return {
    before: label.slice(0, idx),
    matched: label.slice(idx, idx + q.length),
    after: label.slice(idx + q.length),
  };
}
