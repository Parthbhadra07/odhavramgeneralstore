import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { LocalCartItem, Product } from "@/types/database";
import { isLooseProduct, roundLooseQty } from "@/utils/loose-qty";
import { createClient } from "@/lib/supabase/client";
import { cartService } from "@/services/cart.service";

const CART_STORAGE_KEY = "freshmart-cart";
const CART_CLEARED_AFTER_ORDER_KEY = "freshmart-cart-order-cleared";

export function wasCartClearedAfterOrder(): boolean {
  try {
    return localStorage.getItem(CART_CLEARED_AFTER_ORDER_KEY) === "1";
  } catch {
    return false;
  }
}

export function markCartClearedAfterOrder() {
  try {
    localStorage.setItem(CART_CLEARED_AFTER_ORDER_KEY, "1");
  } catch {
    // ignore
  }
}

export function clearCartClearedAfterOrderFlag() {
  try {
    localStorage.removeItem(CART_CLEARED_AFTER_ORDER_KEY);
  } catch {
    // ignore
  }
}

function persistEmptyCartToStorage() {
  try {
    localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify({ state: { items: [], isOpen: false }, version: 0 })
    );
  } catch {
    // ignore
  }
}

async function withSignedInUser(fn: (userId: string) => Promise<void>) {
  try {
    const supabase = createClient();
    if (!supabase) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user?.id) return;
    await fn(user.id);
  } catch {
    // Offline or transient network error; local cart remains source of truth
  }
}

/** Empty the cart in memory, localStorage, and mark it so refresh/login sync cannot restore it. */
export function emptyCartAfterOrder() {
  useCartStore.setState({ items: [], isOpen: false });
  persistEmptyCartToStorage();
  markCartClearedAfterOrder();
}

interface CartState {
  items: LocalCartItem[];
  isOpen: boolean;
  setOpen: (open: boolean) => void;
  addItem: (product: Product, quantity?: number) => void;
  removeItem: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  setItems: (items: LocalCartItem[]) => void;
  getTotal: () => number;
  getItemCount: () => number;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      isOpen: false,
      setOpen: (open) => set({ isOpen: open }),

      addItem: (product, quantity = 1) => {
        clearCartClearedAfterOrderFlag();
        const items = get().items;
        const existing = items.find((i) => i.productId === product.id);
        const maxStock =
          typeof product.stock === "number" && !isNaN(product.stock)
            ? product.stock
            : Infinity;

        if (maxStock <= 0) {
          return;
        }

        const currentQty = existing ? existing.quantity : 0;
        if (currentQty >= maxStock) {
          return;
        }

        const allowedQty = roundLooseQty(
          Math.min(quantity, Math.max(0, maxStock - currentQty))
        );
        if (allowedQty <= 0) {
          return;
        }

        const nextQty = existing ? roundLooseQty(existing.quantity + allowedQty) : allowedQty;
        if (existing) {
          set({
            items: items.map((i) =>
              i.productId === product.id ? { ...i, quantity: nextQty } : i
            ),
          });
        } else {
          set({
            items: [...items, { productId: product.id, quantity: nextQty, product }],
          });
        }

        void withSignedInUser(async (userId) => {
          await cartService.setProductQuantity(userId, product.id, nextQty);
        });
      },

      removeItem: (productId) => {
        const nextItems = get().items.filter((i) => i.productId !== productId);
        set({ items: nextItems });

        if (nextItems.length === 0) {
          persistEmptyCartToStorage();
          markCartClearedAfterOrder();
        }

        void withSignedInUser(async (userId) => {
          await cartService.removeByProduct(userId, productId);
          if (nextItems.length === 0) {
            await cartService.clearCart(userId);
            clearCartClearedAfterOrderFlag();
          }
        });
      },

      updateQuantity: (productId, quantity) => {
        const cleanQty = roundLooseQty(quantity);
        if (cleanQty <= 0) {
          get().removeItem(productId);
          return;
        }
        clearCartClearedAfterOrderFlag();
        const existing = get().items.find((i) => i.productId === productId);
        let finalQty = cleanQty;
        if (
          existing?.product &&
          typeof existing.product.stock === "number" &&
          !isNaN(existing.product.stock)
        ) {
          finalQty = roundLooseQty(
            Math.min(cleanQty, Math.max(0, existing.product.stock))
          );
          if (finalQty <= 0) {
            get().removeItem(productId);
            return;
          }
        }
        set({
          items: get().items.map((i) =>
            i.productId === productId ? { ...i, quantity: finalQty } : i
          ),
        });

        void withSignedInUser(async (userId) => {
          await cartService.setProductQuantity(userId, productId, finalQty);
        });
      },

      clearCart: () => {
        set({ items: [] });
        persistEmptyCartToStorage();
        markCartClearedAfterOrder();

        void withSignedInUser(async (userId) => {
          await cartService.clearCart(userId);
          clearCartClearedAfterOrderFlag();
        });
      },

      setItems: (items) => set({ items }),

      getTotal: () =>
        get().items.reduce(
          (sum, i) => sum + (i.product?.price ?? 0) * i.quantity,
          0
        ),

      getItemCount: () =>
        get().items.reduce(
          (sum, i) =>
            sum + (isLooseProduct(i.product) ? 1 : Math.max(1, Math.round(i.quantity))),
          0
        ),
    }),
    {
      name: CART_STORAGE_KEY,
      merge: (persisted, current) => {
        const persistedState = persisted as Partial<CartState> | undefined;
        if (wasCartClearedAfterOrder()) {
          return { ...current, ...persistedState, items: [], isOpen: false };
        }
        return { ...current, ...persistedState };
      },
    }
  )
);
