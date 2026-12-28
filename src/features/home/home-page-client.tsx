"use client";

import { memo, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Heart,
  LayoutGrid,
  Minus,
  Percent,
  Phone,
  Plus,
  ShoppingBag,
  Sparkles,
  Tag,
  User,
} from "lucide-react";
import { toast } from "sonner";
import { productService } from "@/services/product.service";
import { categoryService } from "@/services/category.service";
import { DealsAdvertisementBanner } from "@/components/home/deals-advertisement-banner";
import {
  FestivalCardCorner,
  FestivalEffects,
  getFestivalGreeting,
} from "@/components/home/festival-effects";
import { SearchBar } from "@/components/search-bar";
import { getCatalogCachedAt } from "@/lib/offline/product-cache";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { useMounted } from "@/hooks/use-mounted";
import { useCartStore } from "@/store/cart-store";
import { useAuth } from "@/hooks/use-auth";
import { wishlistService } from "@/services/wishlist.service";
import {
  APP_NAME,
  FREE_DELIVERY_MIN,
  STANDARD_DELIVERY_CHARGE,
  STORE_PHONE,
  STORE_PHONE_TEL,
} from "@/lib/constants";
import { formatPrice } from "@/utils/format";
import {
  formatQuantityLabel,
  getDefaultLooseQty,
  getLooseWeightOptions,
  isLooseProduct,
  stepLooseQty,
} from "@/utils/loose-qty";
import {
  DEFAULT_HOME_THEME,
  normalizeHomeThemePrefs,
  readLocalHomeTheme,
} from "@/utils/home-theme-prefs";
import type { Category, Product } from "@/types/database";
import { cn } from "@/utils/cn";

const CATEGORY_PLACEHOLDER = "/images/category-placeholder.svg";

interface HomeProductCardProps {
  product: Product;
  buttonAccentColor: string;
  isWishlisted: boolean;
  onToggleWishlist: (productId: string, e: React.MouseEvent) => void;
}

const HomeProductCard = memo(function HomeProductCard({
  product,
  buttonAccentColor,
  isWishlisted,
  onToggleWishlist,
}: HomeProductCardProps) {
  const inCartQty = useCartStore(
    (s) => s.items.find((i) => i.productId === product.id)?.quantity ?? 0
  );
  const addItem = useCartStore((s) => s.addItem);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);

  const isLoose = isLooseProduct(product);
  const looseOptions = useMemo(
    () => (isLoose ? getLooseWeightOptions(product) : []),
    [isLoose, product]
  );
  const [selectedLooseQty, setSelectedLooseQty] = useState<number>(() =>
    isLoose ? getDefaultLooseQty(product) : 1
  );

  const discountPct =
    product.mrp && product.mrp > product.price
      ? Math.round(((product.mrp - product.price) / product.mrp) * 100)
      : 0;

  return (
    <article className="group flex flex-col justify-between rounded-2xl border border-gray-200/80 bg-white p-3 sm:p-4 shadow-2xs transition-all hover:shadow-md hover:border-gray-300">
      <div>
        <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-white border border-gray-100 flex items-center justify-center p-2">
          {inCartQty > 0 && (
            <div
              className="absolute top-2 left-2 z-10 flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-black text-white shadow-xs"
              style={{ backgroundColor: buttonAccentColor }}
            >
              <Check className="h-3 w-3 stroke-[3]" />
              <span>{formatQuantityLabel(inCartQty, product)}</span>
            </div>
          )}

          {discountPct > 0 && inCartQty === 0 && (
            <span className="absolute top-2 left-2 z-10 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white shadow-2xs">
              {discountPct}% OFF
            </span>
          )}

          <button
            type="button"
            onClick={(e) => onToggleWishlist(product.id, e)}
            className="absolute top-2 right-2 z-10 rounded-full bg-white/95 p-1.5 text-gray-400 shadow-2xs hover:text-red-500 transition"
            aria-label="Add to wishlist"
          >
            <Heart
              className={cn(
                "h-4 w-4",
                isWishlisted ? "fill-red-500 text-red-500" : "text-gray-400"
              )}
            />
          </button>

          <Link
            href={`/products/view?slug=${encodeURIComponent(product.slug)}`}
            className="flex h-full w-full items-center justify-center"
          >
            {product.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={product.image_url}
                alt={product.name}
                loading="lazy"
                decoding="async"
                className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                onError={(e) => {
                  (e.currentTarget as HTMLElement).style.display = "none";
                }}
              />
            ) : (
              <ShoppingBag className="h-9 w-9 text-gray-300" />
            )}
          </Link>
        </div>

        <Link
          href={`/products/view?slug=${encodeURIComponent(product.slug)}`}
          className="mt-3 block"
        >
          {product.categories?.name && (
            <p className="text-[11px] font-medium text-gray-400 truncate">
              {product.categories.name}
            </p>
          )}
          <h3 className="mt-0.5 text-sm font-bold text-gray-900 line-clamp-2 leading-snug group-hover:underline">
            {product.name}
          </h3>
        </Link>
      </div>

      <div className="mt-3 space-y-2.5">
        {isLoose && product.stock > 0 && inCartQty === 0 && (
          <div className="flex flex-wrap gap-1">
            {looseOptions.slice(0, 3).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSelectedLooseQty(opt.value)}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer",
                  Math.abs(selectedLooseQty - opt.value) < 0.001
                    ? "bg-gray-900 text-white border-gray-900"
                    : "bg-gray-50 text-gray-600 border-gray-200 hover:border-gray-300"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-base font-black text-gray-900">
                {formatPrice(
                  isLoose
                    ? product.price * (inCartQty > 0 ? inCartQty : selectedLooseQty)
                    : product.price
                )}
              </span>
              {product.mrp && product.mrp > product.price && (
                <span className="text-xs text-gray-400 line-through">
                  {formatPrice(
                    isLoose
                      ? product.mrp * (inCartQty > 0 ? inCartQty : selectedLooseQty)
                      : product.mrp
                  )}
                </span>
              )}
            </div>
            <span className="text-[11px] text-gray-500">
              {isLoose
                ? `${formatPrice(product.price)} / ${product.unit || "kg"}`
                : product.unit
                ? `1 ${product.unit}`
                : "1 Pack"}
            </span>
          </div>

          {product.stock <= 0 ? (
            <span className="rounded-lg bg-gray-100 px-2.5 py-1.5 text-xs font-bold text-gray-400">
              Out of Stock
            </span>
          ) : inCartQty === 0 ? (
            <button
              type="button"
              onClick={() => {
                const qtyToAdd = isLoose ? selectedLooseQty : 1;
                if (qtyToAdd > product.stock + 0.0001) {
                  toast.error(
                    `Only ${formatQuantityLabel(product.stock, product)} available`
                  );
                  return;
                }
                addItem(product, qtyToAdd);
                toast.success(
                  `Added ${isLoose ? formatQuantityLabel(qtyToAdd, product) + " " : ""}${product.name}`
                );
              }}
              style={{
                borderColor: buttonAccentColor,
                color: buttonAccentColor,
              }}
              className="rounded-xl border-2 bg-white px-3.5 py-1.5 text-xs font-black shadow-2xs transition hover:opacity-90 active:scale-95 cursor-pointer"
            >
              ADD +
            </button>
          ) : (
            <div
              className="flex items-center rounded-xl px-1.5 py-1 text-white gap-1.5 shadow-xs"
              style={{ backgroundColor: buttonAccentColor }}
            >
              <button
                type="button"
                onClick={() => {
                  if (isLoose) {
                    const next = stepLooseQty(inCartQty, -1, product.stock);
                    if (next <= 0) removeItem(product.id);
                    else updateQuantity(product.id, next);
                  } else if (inCartQty <= 1) {
                    removeItem(product.id);
                  } else {
                    updateQuantity(product.id, inCartQty - 1);
                  }
                }}
                className="p-0.5 hover:bg-black/15 rounded"
                aria-label="Decrease quantity"
              >
                <Minus className="h-3.5 w-3.5 stroke-[3]" />
              </button>
              <span className="text-xs font-black min-w-4 text-center">
                {isLoose ? formatQuantityLabel(inCartQty, product) : inCartQty}
              </span>
              <button
                type="button"
                disabled={inCartQty >= product.stock}
                onClick={() => {
                  const next = isLoose
                    ? stepLooseQty(inCartQty, 1, product.stock)
                    : inCartQty + 1;
                  updateQuantity(product.id, next);
                }}
                className="p-0.5 hover:bg-black/15 rounded disabled:opacity-40"
                aria-label="Increase quantity"
              >
                <Plus className="h-3.5 w-3.5 stroke-[3]" />
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
});

export function HomePageClient() {
  const { settings } = useStoreSettings();
  const { user, profile } = useAuth();
  const mounted = useMounted();
  const getTotal = useCartStore((s) => s.getTotal);
  const getItemCount = useCartStore((s) => s.getItemCount);
  const setCartOpen = useCartStore((s) => s.setOpen);
  const cartTotal = mounted ? getTotal() : 0;
  const cartCount = mounted ? getItemCount() : 0;
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [offline, setOffline] = useState(false);
  const [activeDealCategory, setActiveDealCategory] = useState<string>("all");
  const [wishlistSet, setWishlistSet] = useState<Set<string>>(new Set());

  const homeTheme = useMemo(() => {
    if (!mounted) return DEFAULT_HOME_THEME;
    if (settings?.home_theme) return normalizeHomeThemePrefs(settings.home_theme);
    const local = readLocalHomeTheme();
    return local ?? DEFAULT_HOME_THEME;
  }, [mounted, settings?.home_theme]);

  useEffect(() => {
    const cachedProds = productService.getCachedCatalogSync();
    if (cachedProds?.length) setAllProducts(cachedProds);
    const cachedCats = categoryService.getCachedSync();
    if (cachedCats?.length) setCategories(cachedCats);

    let active = true;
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
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    wishlistService
      .getItems(user.id)
      .then((items) => setWishlistSet(new Set(items.map((i) => i.product_id))))
      .catch(() => {});
  }, [user?.id]);

  const handleToggleWishlist = useCallback(
    (productId: string, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!user) {
        toast.info("Please sign in to save items");
        return;
      }
      setWishlistSet((prev) => {
        const next = new Set(prev);
        if (next.has(productId)) {
          next.delete(productId);
          wishlistService.remove(user.id, productId).catch(() => {});
        } else {
          next.add(productId);
          wishlistService
            .add(user.id, productId)
            .then(() => toast.success("Saved to wishlist"))
            .catch(() => {});
        }
        return next;
      });
    },
    [user]
  );

  // Popular / Featured Products (clean 8 items)
  const featuredProducts = useMemo(() => {
    const featured = allProducts.filter((p) => p.featured && p.stock > 0);
    const source = featured.length >= 4 ? featured : allProducts.filter((p) => p.stock > 0);
    return (source.length > 0 ? source : allProducts).slice(0, 8);
  }, [allProducts]);

  // Deals Products (filtered cleanly by selected deal category tab)
  const dealProducts = useMemo(() => {
    let source = allProducts.filter((p) => p.stock > 0);
    if (activeDealCategory !== "all") {
      source = source.filter((p) => p.category_id === activeDealCategory);
    }
    return [...source]
      .sort((a, b) => {
        const discA = a.mrp && a.mrp > a.price ? (a.mrp - a.price) / a.mrp : 0;
        const discB = b.mrp && b.mrp > b.price ? (b.mrp - b.price) / b.mrp : 0;
        return discB - discA;
      })
      .slice(0, 8);
  }, [allProducts, activeDealCategory]);

  // Category grid cards with lowest starting price & reliable image
  const categoryCardsData = useMemo(() => {
    return categories.slice(0, 12).map((cat) => {
      const catProds = allProducts.filter((p) => p.category_id === cat.id && p.stock > 0);
      const minPrice =
        catProds.length > 0
          ? Math.min(...catProds.map((p) => Number(p.price || 0)).filter((v) => v > 0))
          : 0;
      const imgUrl =
        cat.image?.trim() ||
        catProds.find((p) => p.image_url)?.image_url ||
        CATEGORY_PLACEHOLDER;
      return {
        category: cat,
        minPrice: Number.isFinite(minPrice) && minPrice > 0 ? minPrice : 0,
        imgUrl,
      };
    });
  }, [categories, allProducts]);

  // Top 6 showcase cards for JioMart-style Hero Stage (6 across desktop, snap strip mobile)
  const heroSpotlightCards = useMemo(() => {
    const cards = categoryCardsData.slice(0, 6).map((item) => ({
      id: item.category.id,
      title: item.category.name,
      href: `/products?category=${item.category.id}`,
      priceLabel: item.minPrice > 0 ? `From ₹${Math.round(item.minPrice)}` : "Shop Now",
      imgUrl: item.imgUrl,
    }));
    if (cards.length > 0) return cards;
    return [
      { id: "sample-dairy", title: "Dairy & Fresh", href: "/products", priceLabel: "From ₹25", imgUrl: "" },
      { id: "sample-snacks", title: "Snacks & Tea", href: "/products", priceLabel: "From ₹10", imgUrl: "" },
      { id: "sample-grains", title: "Atta & Rice", href: "/products", priceLabel: "From ₹45", imgUrl: "" },
      { id: "sample-oil", title: "Cooking Oil", href: "/products", priceLabel: "From ₹110", imgUrl: "" },
      { id: "sample-care", title: "Personal Care", href: "/products", priceLabel: "From ₹35", imgUrl: "" },
      { id: "sample-home", title: "Home Cleaning", href: "/products", priceLabel: "From ₹49", imgUrl: "" },
    ];
  }, [categoryCardsData]);

  const festivalGreeting = getFestivalGreeting(homeTheme.seasonalMotif);

  return (
    <div style={{ backgroundColor: homeTheme.pageBgTint }} className="min-h-screen pb-8">
      {/* 1A. MOBILE SEAMLESS HEADER (BLENDS DIRECTLY INTO HERO FESTIVAL STAGE WITH ZERO SEAM) */}
      <div
        className="md:hidden text-white pt-2.5 pb-1"
        style={{ backgroundColor: homeTheme.headerBgStart }}
      >
        <div className="px-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <Link href="/track-order" className="min-w-0 flex-1">
              <p className="text-[10px] font-medium text-white/80 leading-none">Delivery to</p>
              <p className="mt-0.5 flex items-center gap-1 text-sm font-black tracking-tight text-white truncate">
                <span>{settings?.store_name || APP_NAME} · Vapi</span>
              </p>
              <p className="text-[10px] text-white/75 truncate">
                Free Delivery ₹{FREE_DELIVERY_MIN}+ · Standard ₹{STANDARD_DELIVERY_CHARGE}
              </p>
            </Link>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-black shadow-sm"
                style={{ color: homeTheme.headerBgStart }}
                aria-label="Open cart"
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                <span>{cartCount > 0 ? `₹${Math.round(cartTotal)}` : "₹0"}</span>
              </button>
              <Link
                href={profile ? "/dashboard" : "/auth/login"}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white border border-white/25"
                aria-label="Account"
              >
                <User className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="[&_input]:rounded-full [&_input]:bg-white/95 [&_input]:border-0 [&_input]:shadow-sm">
            <SearchBar />
          </div>

          <div className="flex items-center gap-5 overflow-x-auto scrollbar-none pt-1 text-[11px] font-semibold text-white/85">
            <Link
              href="/products?deals=true"
              className="flex flex-col items-center gap-1 shrink-0 pb-1.5 border-b-2 border-white text-white font-bold"
            >
              <Tag className="h-4 w-4" />
              <span>Smart Buys</span>
            </Link>
            <Link
              href="/products"
              className="flex flex-col items-center gap-1 shrink-0 pb-1.5 border-b-2 border-transparent hover:text-white"
            >
              <LayoutGrid className="h-4 w-4" />
              <span>Explore All</span>
            </Link>
            {categories.slice(0, 6).map((cat) => (
              <Link
                key={cat.id}
                href={`/products?category=${cat.id}`}
                className="flex flex-col items-center gap-1 shrink-0 pb-1.5 border-b-2 border-transparent hover:text-white"
              >
                <Percent className="h-4 w-4 opacity-85" />
                <span className="whitespace-nowrap">{cat.name}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* 1B. DESKTOP JIOMART FOLDER-TAB BAR (CONNECTS SEAMLESSLY TO FULL-BLEED HERO STAGE) */}
      <div
        className="hidden md:block border-b border-gray-200"
        style={{ backgroundColor: homeTheme.navbarBgColor || "#ffffff" }}
      >
        <div className="container mx-auto px-4 flex items-end gap-1.5 pt-1.5 overflow-x-auto scrollbar-none text-xs font-semibold">
          <Link
            href="/products?deals=true"
            className="inline-flex items-center gap-1.5 rounded-t-xl px-4 py-2 text-white font-bold shrink-0 shadow-xs"
            style={{ backgroundColor: homeTheme.headerBgStart }}
          >
            <Tag className="h-3.5 w-3.5 text-amber-300" />
            <span>Smart Buys</span>
          </Link>
          <Link
            href="/products"
            className="inline-flex items-center gap-1.5 rounded-t-lg px-3.5 py-2 text-gray-700 hover:bg-gray-100 shrink-0 transition"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-gray-500" />
            <span>Explore All</span>
          </Link>
          {categories.slice(0, 6).map((cat) => (
            <Link
              key={cat.id}
              href={`/products?category=${cat.id}`}
              className="inline-flex items-center gap-1.5 rounded-t-lg px-3 py-2 text-gray-700 hover:bg-gray-100 shrink-0 transition whitespace-nowrap"
            >
              <span>{cat.name}</span>
            </Link>
          ))}
          <Link
            href="/products?view=categories"
            className="ml-auto inline-flex items-center gap-1 px-3 py-2 font-bold text-gray-800 hover:underline shrink-0"
          >
            <span>All Categories</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {offline && (
        <p className="bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
          Offline mode — showing saved store catalog.
        </p>
      )}

      {/* 2. FULL-BLEED FESTIVE HERO STAGE + 6-UP SHOWCASE CARDS (ZERO SEAM, BLENDS INTO NAVBAR) */}
      <section
        className="relative w-full overflow-hidden text-white shadow-md"
        style={{
          background: `linear-gradient(180deg, ${homeTheme.headerBgStart} 0%, ${homeTheme.headerBgEnd} 100%)`,
        }}
      >
        <div className="relative min-h-[155px] sm:min-h-[205px] lg:min-h-[235px] flex flex-col items-center justify-center px-4 py-5 text-center">
          <FestivalEffects motif={homeTheme.seasonalMotif} />

          <div className="relative z-10 max-w-2xl mx-auto">
            {festivalGreeting ? (
              <>
                <p className="text-sm sm:text-xl font-black tracking-[0.22em] text-amber-100 drop-shadow-sm">
                  {festivalGreeting.topLine}
                </p>
                <h1 className="font-serif text-3xl sm:text-5xl lg:text-6xl font-black tracking-wide text-amber-300 drop-shadow-md leading-none mt-0.5">
                  {festivalGreeting.mainLine}
                </h1>
                <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-black/25 px-3.5 py-1 text-[11px] font-bold text-white/95 backdrop-blur-2xs">
                  <Sparkles className="h-3 w-3 text-amber-300" />
                  <span>{homeTheme.heroTitle}</span>
                  <span className="hidden sm:inline text-white/80">
                    · Free Delivery ₹{FREE_DELIVERY_MIN}+
                  </span>
                </p>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider backdrop-blur-xs">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  {homeTheme.heroBadgeText}
                </span>
                <h1 className="mt-2.5 text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-tight drop-shadow-xs">
                  {homeTheme.heroTitle}
                </h1>
                {homeTheme.heroSubtitle && (
                  <p className="mt-1.5 text-xs sm:text-sm md:text-base text-white/90">
                    {homeTheme.heroSubtitle}
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        <div className="relative z-10 container mx-auto px-3 sm:px-4 pb-6 sm:pb-8">
          <div className="flex gap-2.5 overflow-x-auto pb-1 snap-x scrollbar-none md:grid md:grid-cols-6 md:gap-3.5 md:overflow-visible">
            {heroSpotlightCards.map((card) => (
              <Link
                key={card.id}
                href={card.href}
                className="group relative snap-start shrink-0 w-[34%] min-w-[118px] sm:w-[28%] md:w-auto flex flex-col justify-between overflow-hidden rounded-2xl bg-white text-gray-900 shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl"
              >
                <FestivalCardCorner motif={homeTheme.seasonalMotif} position="top-left" />
                <div className="px-2.5 pt-3 pb-1 text-center">
                  <p
                    className="text-xs sm:text-sm font-black line-clamp-2 leading-tight min-h-[2rem] flex items-center justify-center"
                    style={{ color: homeTheme.headerBgStart }}
                  >
                    {card.title}
                  </p>
                </div>
                <div className="flex h-24 sm:h-32 items-center justify-center px-3 pb-2 bg-white">
                  {card.imgUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={card.imgUrl}
                      alt={card.title}
                      className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <ShoppingBag className="h-9 w-9 text-gray-300" />
                  )}
                </div>
                <div
                  className="relative py-1.5 text-center text-[11px] sm:text-xs font-black text-white"
                  style={{ backgroundColor: homeTheme.accentColor }}
                >
                  <span>{card.priceLabel}</span>
                  <FestivalCardCorner motif={homeTheme.seasonalMotif} position="bottom-right" />
                </div>
              </Link>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/20 px-3.5 py-2 text-[11px] sm:text-xs text-white/95 backdrop-blur-2xs">
            <span className="font-semibold">
              FREE Local Delivery above ₹{FREE_DELIVERY_MIN} · Standard ₹{STANDARD_DELIVERY_CHARGE} · Same-Day Vapi
            </span>
            <a
              href={STORE_PHONE_TEL}
              className="inline-flex items-center gap-1 font-bold text-amber-300 hover:underline"
            >
              <Phone className="h-3 w-3" />
              <span>Order on Call: {STORE_PHONE}</span>
            </a>
          </div>
        </div>
      </section>

      {/* 3. ADMIN DEAL & AD BANNER CAROUSEL (ONLY SHOWN WHEN AN ACTIVE DEAL/BANNER EXISTS IN ADMIN PANEL) */}
      <DealsAdvertisementBanner
        mandatory={false}
        festivalMotif={homeTheme.seasonalMotif}
      />

      {/* 3. PRODUCTS SECTION (SPACIOUS GRID, ZERO CONGESTION) */}
      <section className="py-5 sm:py-7">
        <div className="container mx-auto px-4">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-gray-900">
                Fresh Arrivals &amp; Popular Products
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Everyday store favorites at best local prices
              </p>
            </div>
            <Link
              href="/products"
              className="inline-flex items-center gap-1 text-sm font-bold hover:underline shrink-0"
              style={{ color: homeTheme.buttonAccentColor }}
            >
              View All <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {featuredProducts.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5">
              {featuredProducts.map((product) => (
                <HomeProductCard
                  key={product.id}
                  product={product}
                  buttonAccentColor={homeTheme.buttonAccentColor}
                  isWishlisted={wishlistSet.has(product.id)}
                  onToggleWishlist={handleToggleWishlist}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-10 text-center text-sm text-gray-500">
              Loading store products...
            </div>
          )}
        </div>
      </section>

      {/* 4. JIOMART-STYLE FULL-BLEED BESTSELLERS BAND + CIRCULAR CATEGORY TABS */}
      {allProducts.length > 0 && (
        <section className="py-4 sm:py-6">
          <div
            className="relative overflow-hidden py-5 text-white shadow-sm"
            style={{
              background: `linear-gradient(180deg, ${homeTheme.bestsellerBgStart} 0%, ${homeTheme.bestsellerBgEnd} 100%)`,
            }}
          >
            <div className="container mx-auto px-4">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 mx-auto sm:mx-0">
                  <Sparkles className="h-4 w-4 text-amber-300" />
                  <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                    {homeTheme.bestsellerTitle}
                  </h2>
                  <Sparkles className="h-4 w-4 text-amber-300" />
                </div>
                <Link
                  href="/products?deals=true"
                  className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/15 px-3.5 py-1 text-xs font-bold text-white hover:bg-white/25 transition"
                >
                  All Deals <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {/* Circular Category Strip matching JioMart Bestsellers */}
              <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 scrollbar-none">
                <button
                  type="button"
                  onClick={() => setActiveDealCategory("all")}
                  className={cn(
                    "flex shrink-0 flex-col items-center justify-start gap-1.5 rounded-xl px-3 py-2 text-[11px] font-bold transition cursor-pointer min-w-[78px]",
                    activeDealCategory === "all"
                      ? "bg-white text-gray-900 shadow-md"
                      : "bg-white/10 text-white hover:bg-white/20"
                  )}
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-300 text-gray-900 shadow-xs">
                    <Tag className="h-4 w-4" />
                  </div>
                  <span className="line-clamp-1">Top Deals</span>
                </button>
                {categoryCardsData.slice(0, 7).map(({ category, imgUrl }) => {
                  const active = activeDealCategory === category.id;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => setActiveDealCategory(category.id)}
                      className={cn(
                        "flex shrink-0 flex-col items-center justify-start gap-1.5 rounded-xl px-3 py-2 text-[11px] font-bold transition cursor-pointer min-w-[82px]",
                        active
                          ? "bg-white text-gray-900 shadow-md"
                          : "bg-white/10 text-white hover:bg-white/20"
                      )}
                    >
                      <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-full bg-white p-1 shadow-xs">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imgUrl}
                          alt={category.name}
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <span className="max-w-[76px] line-clamp-1">{category.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="container mx-auto px-4 mt-4">
            {dealProducts.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-5">
                {dealProducts.map((product) => (
                  <HomeProductCard
                    key={product.id}
                    product={product}
                    buttonAccentColor={homeTheme.buttonAccentColor}
                    isWishlisted={wishlistSet.has(product.id)}
                    onToggleWishlist={handleToggleWishlist}
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-2xl bg-white py-8 text-center text-sm text-gray-500 border border-gray-200/80">
                No deals in this category right now.
              </p>
            )}
          </div>
        </section>
      )}

      {/* 5. SHOP BY CATEGORY GRID (AT BOTTOM, CLEAN & AIRY) */}
      {categoryCardsData.length > 0 && (
        <section className="py-6 sm:py-8">
          <div className="container mx-auto px-4">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-xl sm:text-2xl font-black text-gray-900">
                  Shop by Category
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                  Browse groceries by department
                </p>
              </div>
              <Link
                href="/products?view=categories"
                className="inline-flex items-center gap-1 text-sm font-bold hover:underline shrink-0"
                style={{ color: homeTheme.buttonAccentColor }}
              >
                All Categories <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 sm:gap-4">
              {categoryCardsData.map(({ category, minPrice, imgUrl }) => (
                <Link
                  key={category.id}
                  href={`/products?category=${category.id}`}
                  className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-2xs transition-all hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div className="flex h-28 items-center justify-center p-3 bg-white">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imgUrl}
                      alt={category.name}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                      onError={(e) => {
                        if (!e.currentTarget.src.endsWith(CATEGORY_PLACEHOLDER)) {
                          e.currentTarget.src = CATEGORY_PLACEHOLDER;
                        }
                      }}
                    />
                  </div>
                  <div className="px-3 pb-2 text-center">
                    <p className="text-xs sm:text-sm font-bold text-gray-900 line-clamp-1">
                      {category.name}
                    </p>
                  </div>
                  <div
                    className="relative py-1 text-center text-[11px] font-black text-white"
                    style={{ backgroundColor: homeTheme.accentColor }}
                  >
                    <span>{minPrice > 0 ? `From ₹${Math.round(minPrice)}` : "Explore"}</span>
                    <FestivalCardCorner motif={homeTheme.seasonalMotif} position="bottom-right" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
