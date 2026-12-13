import { requireClient } from "@/lib/supabase/client";
import type { Category } from "@/types/database";

const CATEGORY_CACHE_TTL_MS = 120_000;
let categoriesCache: { data: Category[]; ts: number } | null = null;
let inFlightCategories: Promise<Category[]> | null = null;

export const categoryService = {
  getCachedSync(): Category[] | null {
    return categoriesCache?.data ?? null;
  },

  invalidateCache() {
    categoriesCache = null;
    inFlightCategories = null;
  },

  async getAll(): Promise<Category[]> {
    if (categoriesCache && Date.now() - categoriesCache.ts < CATEGORY_CACHE_TTL_MS) {
      return categoriesCache.data;
    }
    if (inFlightCategories) {
      return inFlightCategories;
    }

    inFlightCategories = (async () => {
      try {
        const supabase = requireClient();
        const { data, error } = await supabase
          .from("categories")
          .select("*")
          .order("name");
        if (error) throw error;
        const rows = (data ?? []) as Category[];
        categoriesCache = { data: rows, ts: Date.now() };
        return rows;
      } finally {
        inFlightCategories = null;
      }
    })();

    return inFlightCategories;
  },

  async getBySlug(slug: string): Promise<Category | null> {
    if (categoriesCache) {
      const hit = categoriesCache.data.find((c) => c.slug === slug);
      if (hit) return hit;
    }
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("categories")
      .select("*")
      .eq("slug", slug)
      .single();
    if (error) return null;
    return data as Category;
  },

  async create(category: Omit<Category, "id">) {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("categories")
      .insert(category)
      .select()
      .single();
    if (error) throw error;
    categoryService.invalidateCache();
    return data as Category;
  },

  async update(id: string, category: Partial<Category>) {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("categories")
      .update(category)
      .eq("id", id)
      .select()
      .single();
    if (error) throw error;
    categoryService.invalidateCache();
    return data as Category;
  },

  async remove(id: string) {
    const supabase = requireClient();
    const { error } = await supabase.from("categories").delete().eq("id", id);
    if (error) throw error;
    categoryService.invalidateCache();
  },
};
