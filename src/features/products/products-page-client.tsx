"use client";

import { useEffect, useState, useMemo, useRef, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ProductCard } from "@/components/product-card";
import { ProductCardSkeleton } from "@/components/ui/skeleton";
import { ProductsFilters } from "@/features/products/products-filters";
import { MobileCatalogView } from "@/features/products/mobile-catalog-view";
import { productService } from "@/services/product.service";
import { categoryService } from "@/services/category.service";
import { getCatalogCachedAt } from "@/lib/offline/product-cache";
import type { Product, Category, ProductSort } from "@/types/database";

const PAGE_BATCH_SIZE = 36;

export function ProductsPageClient() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [allProducts, setAllProducts] = useState<Product[]>(
    () => productService.getCachedCatalogSync() ?? []
  );
  const [categories, setCategories] = useState<Category[]>(
    () => categoryService.getCachedSync() ?? []
  );
  const [loading, setLoading] = useState(
    () => (productService.getCachedCatalogSync()?.length ?? 0) === 0
  );
  const [offline, setOffline] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_BATCH_SIZE);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const isFeatured =
    searchParams.get("featured") === "true" || searchParams.get("deals") === "true";
  const selectedCategory = searchParams.get("category");
  const searchQuery = searchParams.get("search");
  const minPrice = searchParams.get("minPrice");
  const maxPrice = searchParams.get("maxPrice");
  const sortParam = (searchParams.get("sort") as ProductSort) || undefined;

  const activeFilterCount = [
    isFeatured,
    selectedCategory,
    searchQuery,
    minPrice,
    maxPrice,
  ].filter(Boolean).length;

  // Fetch active catalog & categories ONCE (deduplicated + cached in memory/IDB)
  useEffect(() => {
    let active = true;
    const cachedAlready = (productService.getCachedCatalogSync()?.length ?? 0) > 0;
    if (!cachedAlready) {
      setLoading(true);
    }

    Promise.all([productService.getAll(), categoryService.getAll()])
      .then(([prods, cats]) => {
        if (!active) return;
        setAllProducts(prods);
        setCategories(cats);
        setOffline(!navigator.onLine && getCatalogCachedAt() != null);
      })
      .catch(() => {
        if (!active) return;
        setOffline(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Instantaneous client-side filtering — zero network requests on category/tab switch
  const products = useMemo(() => {
    let list = allProducts;

    if (selectedCategory) {
      const catNeedle = selectedCategory.trim().toLowerCase();
      list = list.filter((p) => {
        if (p.category_id === selectedCategory) return true;
        if (p.categories?.id === selectedCategory) return true;
        if (p.categories?.slug?.toLowerCase() === catNeedle) return true;
        if (p.categories?.name?.toLowerCase() === catNeedle) return true;
        return false;
      });
    }

    if (isFeatured) {
      const featuredOnly = list.filter(
        (p) => p.featured === true || (p.mrp != null && p.mrp > p.price)
      );
      if (featuredOnly.length > 0) {
        list = featuredOnly;
      } else if (!selectedCategory && !searchQuery) {
        // Deals fallback indicator will render allProducts cleanly below
        list = [];
      }
    }

    if (searchQuery && searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.brand?.toLowerCase().includes(q) ||
          p.barcode?.toLowerCase().includes(q) ||
          p.categories?.name?.toLowerCase().includes(q)
      );
    }

    if (minPrice) {
      const min = Number(minPrice);
      if (!Number.isNaN(min)) list = list.filter((p) => p.price >= min);
    }
    if (maxPrice) {
      const max = Number(maxPrice);
      if (!Number.isNaN(max)) list = list.filter((p) => p.price <= max);
    }

    if (sortParam === "price-asc") {
      list = [...list].sort((a, b) => a.price - b.price);
    } else if (sortParam === "price-desc") {
      list = [...list].sort((a, b) => b.price - a.price);
    } else if (sortParam === "name-asc") {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    }

    return list;
  }, [
    allProducts,
    selectedCategory,
    isFeatured,
    searchQuery,
    minPrice,
    maxPrice,
    sortParam,
  ]);

  // Reset desktop batch window when filter changes
  useEffect(() => {
    setVisibleCount(PAGE_BATCH_SIZE);
  }, [selectedCategory, isFeatured, searchQuery, minPrice, maxPrice, sortParam]);

  const activeDesktopSource =
    products.length === 0 && isFeatured && allProducts.length > 0
      ? allProducts
      : products;

  const visibleDesktopProducts = useMemo(
    () => activeDesktopSource.slice(0, visibleCount),
    [activeDesktopSource, visibleCount]
  );

  // Auto-append next batch cleanly when scrolling near bottom on desktop
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || visibleCount >= activeDesktopSource.length) return;
    if (typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => prev + PAGE_BATCH_SIZE);
        }
      },
      { rootMargin: "300px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, activeDesktopSource.length]);

  const replaceProductsUrl = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams.toString());
      mutate(params);
      const qs = params.toString();
      router.replace(qs ? `/products?${qs}` : "/products", { scroll: false });
    },
    [router, searchParams]
  );

  const removeFilter = (key: string) => {
    replaceProductsUrl((params) => {
      params.delete(key);
    });
  };

  const clearAllFilters = () => {
    router.replace("/products", { scroll: false });
  };

  return (
    <>
      {/* MOBILE QUICK-COMMERCE VIEW (< md, Blinkit / Instamart style) */}
      <div className="md:hidden">
        <MobileCatalogView
          products={allProducts}
          categories={categories}
          loading={loading && allProducts.length === 0}
          selectedCategory={selectedCategory}
          onSelectCategory={(catId) => {
            replaceProductsUrl((params) => {
              if (catId) params.set("category", catId);
              else params.delete("category");
              params.delete("view");
            });
          }}
          isFeatured={isFeatured}
          onToggleFeatured={(featured) => {
            replaceProductsUrl((params) => {
              if (featured) params.set("featured", "true");
              else {
                params.delete("featured");
                params.delete("deals");
              }
              params.delete("view");
            });
          }}
          searchQuery={searchQuery || ""}
          onSearchChange={(query) => {
            replaceProductsUrl((params) => {
              if (query.trim()) params.set("search", query.trim());
              else params.delete("search");
            });
          }}
          selectedSort={sortParam}
          onSortChange={(sort) => {
            replaceProductsUrl((params) => {
              if (sort) params.set("sort", sort);
              else params.delete("sort");
            });
          }}
        />
      </div>

      {/* DESKTOP CATALOG VIEW (>= md) */}
      <div className="hidden md:block container mx-auto px-4 py-8">
        {offline && (
          <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">
            Offline — showing cached catalog from your last visit.
          </p>
        )}

        {/* Header Banner */}
        <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end border-b pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-bold text-gray-900">
                {isFeatured ? "🔥 Deals & Special Offers" : "All Products"}
              </h1>
              {isFeatured && (
                <span className="rounded-full bg-amber-100 px-3 py-0.5 text-xs font-bold text-amber-800">
                  Deals Filter Active
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-gray-600">
              {isFeatured
                ? "Handpicked grocery deals and featured essentials from Odhavram General Store."
                : "Browse daily essentials, snacks, grains, spices, dairy and household staples."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isFeatured ? (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-green-800 transition"
              >
                ← View All Products (Full Catalogue)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  replaceProductsUrl((params) => {
                    params.set("featured", "true");
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-sm font-semibold text-amber-900 hover:bg-amber-100 transition"
              >
                🔥 View Deals Only
              </button>
            )}
          </div>
        </div>

        {/* Active Filter Chips */}
        {(isFeatured || selectedCategory || searchQuery || minPrice || maxPrice) && (
          <div className="mb-6 flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 p-3 border border-gray-200">
            <span className="text-xs font-semibold uppercase tracking-wider text-gray-500 mr-1">
              Active Filters:
            </span>
            {isFeatured && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-200/80 px-3 py-1 text-xs font-bold text-amber-950">
                🔥 Deals &amp; Featured
                <button
                  type="button"
                  onClick={() => {
                    replaceProductsUrl((params) => {
                      params.delete("featured");
                      params.delete("deals");
                    });
                  }}
                  className="hover:text-red-700 font-bold ml-0.5"
                  title="Remove deals filter"
                >
                  ✕
                </button>
              </span>
            )}
            {selectedCategory && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-green-100 px-3 py-1 text-xs font-medium text-green-900">
                Category: {categories.find((c) => c.id === selectedCategory)?.name ?? selectedCategory}
                <button
                  type="button"
                  onClick={() => removeFilter("category")}
                  className="hover:text-red-700 font-bold ml-0.5"
                  title="Remove category filter"
                >
                  ✕
                </button>
              </span>
            )}
            {searchQuery && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-100 px-3 py-1 text-xs font-medium text-blue-900">
                Search: &quot;{searchQuery}&quot;
                <button
                  type="button"
                  onClick={() => removeFilter("search")}
                  className="hover:text-red-700 font-bold ml-0.5"
                >
                  ✕
                </button>
              </span>
            )}
            {(minPrice || maxPrice) && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-200 px-3 py-1 text-xs font-medium text-gray-800">
                Price: ₹{minPrice || "0"} - ₹{maxPrice || "Any"}
                <button
                  type="button"
                  onClick={() => {
                    replaceProductsUrl((params) => {
                      params.delete("minPrice");
                      params.delete("maxPrice");
                    });
                  }}
                  className="hover:text-red-700 font-bold ml-0.5"
                >
                  ✕
                </button>
              </span>
            )}
            <button
              type="button"
              onClick={clearAllFilters}
              className="ml-auto text-xs font-semibold text-green-700 hover:text-green-900 hover:underline"
            >
              Clear All
            </button>
          </div>
        )}

        {/* Mobile Filter Toggle (tablet portrait fallback) */}
        <div className="flex items-center justify-between gap-2.5 lg:hidden mb-4">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((o) => !o)}
            className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 shadow-2xs hover:bg-slate-50 transition"
          >
            <span>🎛️ {mobileFiltersOpen ? "Hide Filters & Sort" : "Filter & Sort Products"}</span>
            {activeFilterCount > 0 && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-green-700 text-[10px] font-extrabold text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 transition"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex flex-col gap-6 lg:gap-8 lg:flex-row">
          <aside className={`shrink-0 lg:w-64 ${mobileFiltersOpen ? "block mb-4" : "hidden lg:block"}`}>
            <ProductsFilters categories={categories} />
          </aside>
          <div className="min-w-0 flex-1">
            {loading ? (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <ProductCardSkeleton key={i} />
                ))}
              </div>
            ) : products.length === 0 ? (
              isFeatured && allProducts.length > 0 ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 shadow-xs">
                    <div className="flex items-center gap-2 font-bold text-amber-950">
                      <span>⚡ There are no deals at the moment</span>
                    </div>
                    <p className="mt-0.5 text-xs text-amber-800">
                      Showing all other fresh products &amp; groceries from the catalog below!
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                    {visibleDesktopProducts.map((product) => (
                      <ProductCard key={product.id} product={product} />
                    ))}
                  </div>
                  {visibleCount < activeDesktopSource.length && (
                    <div ref={loadMoreRef} className="pt-4 text-center">
                      <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + PAGE_BATCH_SIZE)}
                        className="rounded-lg border border-gray-300 bg-white px-5 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50"
                      >
                        Load More ({activeDesktopSource.length - visibleCount} remaining)
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50/70 p-12 text-center">
                  <p className="text-base font-semibold text-gray-800">
                    {isFeatured
                      ? "No special deals or featured products match this filter."
                      : "No products found matching your criteria."}
                  </p>
                  <p className="mt-1 text-sm text-gray-500">
                    Try clearing active filters or explore the full store catalog.
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-green-800"
                    >
                      View All Products
                    </button>
                  </div>
                </div>
              )
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                  {visibleDesktopProducts.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>
                {visibleCount < products.length && (
                  <div ref={loadMoreRef} className="pt-6 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((prev) => prev + PAGE_BATCH_SIZE)}
                      className="rounded-lg border border-gray-300 bg-white px-5 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 shadow-2xs"
                    >
                      Load More Products ({products.length - visibleCount} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
