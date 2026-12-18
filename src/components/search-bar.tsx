"use client";

import { useRouter } from "next/navigation";
import { useState, FormEvent, useEffect, useMemo, useRef } from "react";
import { Search, ShoppingBag } from "lucide-react";
import { productService } from "@/services/product.service";
import { formatPrice } from "@/utils/format";
import {
  getSmartSearchSuggestions,
  splitSuggestionHighlight,
} from "@/utils/smart-search";
import type { Product } from "@/types/database";

export function SearchBar({ className }: { className?: string }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<Product[]>(
    () => productService.getCachedCatalogSync() ?? []
  );
  const containerRef = useRef<HTMLDivElement>(null);

  const ensureCatalog = () => {
    if (catalog.length > 0) return;
    const sync = productService.getCachedCatalogSync();
    if (sync && sync.length > 0) {
      setCatalog(sync);
      return;
    }
    productService
      .getAll()
      .then((list) => setCatalog(list))
      .catch(() => {});
  };

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const suggestions = useMemo(() => {
    if (!query.trim() || catalog.length === 0) return [];
    return getSmartSearchSuggestions(catalog, query, 6);
  }, [catalog, query]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      setOpen(false);
      router.push(`/products?search=${encodeURIComponent(query.trim())}`);
    }
  };

  const trimmed = query.trim();

  return (
    <div ref={containerRef} className={`relative ${className || ""}`}>
      <form onSubmit={handleSubmit}>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onFocus={() => {
              ensureCatalog();
              setOpen(true);
            }}
            onChange={(e) => {
              ensureCatalog();
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
            }}
            placeholder="Search for groceries, oil, dal, biscuits..."
            className="w-full rounded-full border border-gray-200 bg-gray-50 py-2 pl-10 pr-4 text-sm focus:border-green-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-green-500/20"
          />
        </div>
      </form>

      {open && trimmed.length > 0 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl">
          {suggestions.length > 0 ? (
            <ul className="divide-y divide-gray-100 max-h-80 overflow-y-auto">
              {suggestions.map((item) => {
                const { before, matched, after } = splitSuggestionHighlight(
                  item.label,
                  trimmed
                );
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        setQuery(item.label);
                        router.push(
                          `/products/view?slug=${encodeURIComponent(item.product.slug)}`
                        );
                      }}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-green-50/70 transition cursor-pointer"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-100 bg-white p-0.5">
                        {item.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.imageUrl}
                            alt={item.label}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <ShoppingBag className="h-4 w-4 text-gray-300" />
                        )}
                      </div>
                      <span className="flex-1 truncate text-sm text-gray-800">
                        {matched ? (
                          <>
                            <span className="font-bold">{before}</span>
                            <span className="font-normal text-gray-500">{matched}</span>
                            <span className="font-bold">{after}</span>
                          </>
                        ) : (
                          <span className="font-semibold">{item.label}</span>
                        )}
                      </span>
                      <span className="shrink-0 text-xs font-bold text-green-700">
                        {formatPrice(item.product.price)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="px-4 py-3 text-xs text-gray-500">
              No close matches yet — press Enter to search catalog.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              router.push(`/products?search=${encodeURIComponent(trimmed)}`);
            }}
            className="flex w-full items-center gap-2.5 border-t border-gray-100 bg-gray-50/80 px-3.5 py-2.5 text-left text-xs font-bold text-blue-700 hover:bg-blue-50 transition cursor-pointer"
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Show all results for &apos;{trimmed}&apos;</span>
          </button>
        </div>
      )}
    </div>
  );
}
