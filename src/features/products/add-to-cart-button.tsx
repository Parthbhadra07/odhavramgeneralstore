"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Minus, Plus, Scale, ShoppingCart } from "lucide-react";
import type { Product } from "@/types/database";
import { useCartStore } from "@/store/cart-store";
import { formatPrice } from "@/utils/format";
import {
  formatQuantityLabel,
  getDefaultLooseQty,
  getLooseWeightOptions,
  isLooseProduct,
  roundLooseQty,
  stepLooseQty,
} from "@/utils/loose-qty";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui/button";

export function AddToCartButton({ product }: { product: Product }) {
  const isLoose = isLooseProduct(product);
  const looseOptions = isLoose ? getLooseWeightOptions(product) : [];
  const [quantity, setQuantity] = useState<number>(() =>
    isLoose ? getDefaultLooseQty(product) : 1
  );
  const [customGrams, setCustomGrams] = useState("");
  const addItem = useCartStore((s) => s.addItem);

  const unitNorm = (product.unit || "kg").trim().toLowerCase();
  const isSmallSubunitCompatible =
    isLoose &&
    (unitNorm === "kg" ||
      unitNorm === "ltr" ||
      unitNorm === "l" ||
      unitNorm === "litre" ||
      unitNorm === "liter");

  const handleAdd = () => {
    if (product.stock <= 0) {
      toast.error("Out of stock");
      return;
    }
    if (quantity <= 0) {
      toast.error("Please select a valid quantity");
      return;
    }
    if (quantity > product.stock + 0.0001) {
      toast.error(`Only ${formatQuantityLabel(product.stock, product)} available`);
      return;
    }
    addItem(product, quantity);
    toast.success(`Added ${formatQuantityLabel(quantity, product)} to cart`);
  };

  if (isLoose) {
    return (
      <div className="space-y-4">
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-600">
            <Scale className="h-3.5 w-3.5 text-green-700" />
            Select Weight / Quantity ({product.unit || "kg"})
          </p>
          <div className="flex flex-wrap gap-2">
            {looseOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={product.stock <= 0}
                onClick={() => {
                  setQuantity(opt.value);
                  setCustomGrams("");
                }}
                className={cn(
                  "rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer",
                  Math.abs(quantity - opt.value) < 0.001
                    ? "border-green-700 bg-green-700 text-white shadow-xs"
                    : "border-gray-200 bg-white text-gray-700 hover:border-green-400 hover:bg-green-50"
                )}
              >
                <div>{opt.label}</div>
                <div
                  className={cn(
                    "text-[10px] font-semibold",
                    Math.abs(quantity - opt.value) < 0.001
                      ? "text-green-100"
                      : "text-gray-500"
                  )}
                >
                  {formatPrice(product.price * opt.value)}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isSmallSubunitCompatible && (
            <div className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5">
              <span className="text-xs font-medium text-gray-600">Custom:</span>
              <input
                type="number"
                min={10}
                max={Math.round(product.stock * 1000)}
                step={50}
                placeholder={unitNorm === "kg" ? "grams (e.g. 150)" : "ml (e.g. 150)"}
                value={customGrams}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomGrams(val);
                  const n = Number(val);
                  if (Number.isFinite(n) && n > 0) {
                    setQuantity(
                      roundLooseQty(Math.min(product.stock, n / 1000))
                    );
                  }
                }}
                className="w-28 rounded border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-900 focus:border-green-600 focus:outline-none"
              />
              <span className="text-xs font-semibold text-gray-500">
                {unitNorm === "kg" ? "g" : "ml"}
              </span>
            </div>
          )}

          <div className="flex items-center rounded-lg border bg-white">
            <button
              type="button"
              onClick={() => {
                const next = stepLooseQty(quantity, -1, product.stock);
                setQuantity(next > 0 ? next : getDefaultLooseQty(product));
                setCustomGrams("");
              }}
              className="p-2.5 hover:bg-gray-50"
              disabled={product.stock <= 0}
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-20 px-2 text-center text-xs font-bold">
              {formatQuantityLabel(quantity, product)}
            </span>
            <button
              type="button"
              onClick={() => {
                setQuantity(stepLooseQty(quantity, 1, product.stock));
                setCustomGrams("");
              }}
              className="p-2.5 hover:bg-gray-50"
              disabled={product.stock <= 0 || quantity >= product.stock}
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        <Button
          size="lg"
          onClick={handleAdd}
          disabled={product.stock <= 0}
          className="w-full sm:w-auto"
        >
          <ShoppingCart className="h-5 w-5" />
          Add {formatQuantityLabel(quantity, product)} ({formatPrice(product.price * quantity)})
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex items-center rounded-lg border">
        <button
          type="button"
          onClick={() => setQuantity(Math.max(1, quantity - 1))}
          className="p-3 hover:bg-gray-50"
          disabled={product.stock <= 0}
        >
          <Minus className="h-4 w-4" />
        </button>
        <span className="w-12 text-center font-medium">{quantity}</span>
        <button
          type="button"
          onClick={() => setQuantity(Math.min(product.stock, quantity + 1))}
          className="p-3 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
          disabled={product.stock <= 0 || quantity >= product.stock}
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <Button
        size="lg"
        onClick={handleAdd}
        disabled={product.stock <= 0}
        className="flex-1 sm:flex-none"
      >
        <ShoppingCart className="h-5 w-5" />
        Add to Cart
      </Button>
    </div>
  );
}
