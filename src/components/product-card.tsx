"use client";

import { memo, useMemo, useState } from "react";
import Link from "next/link";
import { ProductImage } from "@/components/product-image";
import { ImageModal } from "@/components/ui/image-modal";
import { Plus, Minus, Check, Heart, Maximize2 } from "lucide-react";
import { toast } from "sonner";
import type { Product } from "@/types/database";
import { formatPrice } from "@/utils/format";
import {
  formatQuantityLabel,
  getDefaultLooseQty,
  getLooseWeightOptions,
  isLooseProduct,
  stepLooseQty,
} from "@/utils/loose-qty";
import { useCartStore } from "@/store/cart-store";
import { useAuth } from "@/hooks/use-auth";
import { wishlistService } from "@/services/wishlist.service";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

interface ProductCardProps {
  product: Product;
  className?: string;
}

export const ProductCard = memo(function ProductCard({ product, className }: ProductCardProps) {
  const isLoose = isLooseProduct(product);
  const looseOptions = useMemo(
    () => (isLoose ? getLooseWeightOptions(product) : []),
    [isLoose, product]
  );
  const [selectedLooseQty, setSelectedLooseQty] = useState<number>(() =>
    isLoose ? getDefaultLooseQty(product) : 1
  );
  const [showImageModal, setShowImageModal] = useState(false);
  const inCartQty = useCartStore(
    (s) => s.items.find((i) => i.productId === product.id)?.quantity ?? 0
  );
  const addItem = useCartStore((s) => s.addItem);
  const updateQuantity = useCartStore((s) => s.updateQuantity);
  const removeItem = useCartStore((s) => s.removeItem);
  const { user } = useAuth();

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    if (product.stock <= 0) {
      toast.error("Out of stock");
      return;
    }
    const qtyToAdd = isLoose ? selectedLooseQty : 1;
    if (inCartQty + qtyToAdd > product.stock + 0.0001) {
      toast.error(`Only ${formatQuantityLabel(product.stock, product)} available in stock!`);
      return;
    }
    addItem(product, qtyToAdd);
    toast.success(
      isLoose
        ? `Added ${formatQuantityLabel(qtyToAdd, product)} to cart`
        : "Added to cart"
    );
  };

  const handleWishlist = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!user) {
      toast.error("Please sign in to save items");
      return;
    }
    try {
      await wishlistService.add(user.id, product.id);
      toast.success("Added to wishlist");
    } catch {
      toast.error("Could not add to wishlist");
    }
  };

  return (
    <>
      <article
        className={cn(
          "group overflow-hidden rounded-xl border border-gray-100 bg-white shadow-xs transition-all hover:shadow-md hover:border-gray-200",
          className
        )}
      >
        <Link href={`/products/view?slug=${encodeURIComponent(product.slug)}`} className="block">
          <div className="relative aspect-square overflow-hidden bg-white p-2.5 flex items-center justify-center border-b border-gray-100/80">
            <ProductImage
              src={product.image_url}
              alt={product.name}
              fill
              fit="contain"
              className="object-contain p-1.5 transition-transform duration-300 group-hover:scale-105"
              sizes="(max-width: 768px) 50vw, 25vw"
            />
            {/* Quantity added badge over product card */}
            {inCartQty > 0 && (
              <div
                style={{ backgroundColor: "var(--site-primary)" }}
                className="absolute left-2 top-2 z-10 flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold text-white shadow-md ring-2 ring-white"
              >
                <Check className="h-3 w-3 stroke-[3]" />
                <span>{formatQuantityLabel(inCartQty, product)} in cart</span>
              </div>
            )}
            {product.featured && inCartQty === 0 && (
              <span className="absolute left-2 top-2 rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white shadow-2xs">
                Featured
              </span>
            )}
            {product.stock <= 0 && (
              <span className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 text-sm font-medium text-white backdrop-blur-2xs">
                Out of Stock
              </span>
            )}

            {/* Quick Fit-to-screen photo preview */}
            {product.image_url && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setShowImageModal(true);
                }}
                className="absolute left-2 bottom-2 rounded-full bg-white/90 p-1.5 text-gray-600 opacity-90 sm:opacity-0 shadow-xs transition-all sm:group-hover:opacity-100 hover:text-green-700 hover:scale-110"
                aria-label="View photo fit to screen"
                title="View photo fit to screen"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={handleWishlist}
              className="absolute right-2 top-2 rounded-full bg-white/90 p-1.5 text-gray-600 opacity-90 sm:opacity-0 shadow-xs transition-opacity sm:group-hover:opacity-100 hover:text-red-500"
              aria-label="Add to wishlist"
            >
              <Heart className="h-4 w-4" />
            </button>
          </div>
          <div className="p-4">
            <h3 className="line-clamp-2 text-sm font-medium text-gray-900 group-hover:text-green-800 transition-colors">
              {product.name}
            </h3>
            {product.categories && (
              <p className="mt-0.5 text-xs text-gray-500">
                {product.categories.name}
              </p>
            )}
            <p className="mt-2 text-lg font-bold" style={{ color: "var(--site-primary)" }}>
              {formatPrice(product.price)}
              {isLoose && (
                <span className="ml-1 text-xs font-medium text-gray-500">
                  / {product.unit || "kg"}
                </span>
              )}
            </p>
          </div>
        </Link>
        <div className="px-4 pb-4 space-y-2">
          {isLoose && product.stock > 0 && inCartQty === 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {looseOptions.slice(0, 4).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedLooseQty(opt.value);
                  }}
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-[11px] font-semibold transition cursor-pointer",
                    Math.abs(selectedLooseQty - opt.value) < 0.001
                      ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                      : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {product.stock <= 0 ? (
            <Button size="sm" className="w-full opacity-60" disabled>
              Out of Stock
            </Button>
          ) : inCartQty === 0 ? (
            <Button
              size="sm"
              className="w-full"
              onClick={handleAddToCart}
            >
              <Plus className="h-4 w-4" />
              {isLoose
                ? `Add ${formatQuantityLabel(selectedLooseQty, product)} · ${formatPrice(product.price * selectedLooseQty)}`
                : "Add to Cart"}
            </Button>
          ) : (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between rounded-lg bg-emerald-50 border border-emerald-300 p-1 shadow-2xs">
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (isLoose) {
                      const next = stepLooseQty(inCartQty, -1, product.stock);
                      if (next <= 0) {
                        removeItem(product.id);
                        toast.success("Removed from cart");
                      } else {
                        updateQuantity(product.id, next);
                      }
                    } else if (inCartQty <= 1) {
                      removeItem(product.id);
                      toast.success("Removed from cart");
                    } else {
                      updateQuantity(product.id, inCartQty - 1);
                    }
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-emerald-800 shadow-2xs hover:bg-emerald-100 transition active:scale-90"
                  aria-label="Decrease quantity"
                >
                  <Minus className="h-3.5 w-3.5 stroke-[2.5]" />
                </button>
                <span className="text-xs font-black text-emerald-950">
                  {formatQuantityLabel(inCartQty, product)} in cart
                </span>
                <button
                  type="button"
                  disabled={inCartQty >= product.stock}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (inCartQty >= product.stock) {
                      toast.error(`Only ${formatQuantityLabel(product.stock, product)} available in stock!`);
                      return;
                    }
                    const next = isLoose
                      ? stepLooseQty(inCartQty, 1, product.stock)
                      : inCartQty + 1;
                    updateQuantity(product.id, next);
                  }}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-md bg-emerald-600 text-white shadow-2xs hover:bg-emerald-700 transition active:scale-90",
                    inCartQty >= product.stock && "opacity-40 cursor-not-allowed"
                  )}
                  aria-label="Increase quantity"
                  title={inCartQty >= product.stock ? `Max stock (${product.stock})` : "Increase quantity"}
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                </button>
              </div>
              {isLoose && (
                <select
                  value={looseOptions.some((o) => Math.abs(o.value - inCartQty) < 0.001) ? String(inCartQty) : ""}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (val > 0) updateQuantity(product.id, val);
                  }}
                  className="w-full rounded-md border border-emerald-200 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900"
                >
                  {!looseOptions.some((o) => Math.abs(o.value - inCartQty) < 0.001) && (
                    <option value="">
                      Custom: {formatQuantityLabel(inCartQty, product)}
                    </option>
                  )}
                  {looseOptions.map((opt) => (
                    <option key={opt.value} value={String(opt.value)}>
                      Switch to {opt.label} ({formatPrice(product.price * opt.value)})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
        </div>
      </article>

      {/* Fullscreen Fit-To-Screen Image Lightbox */}
      {showImageModal && (
        <ImageModal
          isOpen={showImageModal}
          onClose={() => setShowImageModal(false)}
          src={product.image_url}
          alt={product.name}
          title={product.name}
          subtitle={`${formatPrice(product.price)} · ${product.categories?.name || "General Grocery"}`}
        />
      )}
    </>
  );
});
