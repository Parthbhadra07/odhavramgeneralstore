import { requireClient } from "@/lib/supabase/client";
import type { CartItem } from "@/types/database";

export const cartService = {
  async getItems(userId: string): Promise<CartItem[]> {
    const supabase = requireClient();
    const { data, error } = await supabase
      .from("cart_items")
      .select("*, products(*)")
      .eq("user_id", userId);
    if (error) throw error;
    return (data ?? []) as CartItem[];
  },

  async addItem(userId: string, productId: string, quantity: number) {
    const supabase = requireClient();
    const { data: existing } = await supabase
      .from("cart_items")
      .select("id, quantity")
      .eq("user_id", userId)
      .eq("product_id", productId)
      .maybeSingle();

    const cleanQty = Math.round(quantity * 1000) / 1000;
    if (existing) {
      const nextQty = Math.round((Number(existing.quantity) + cleanQty) * 1000) / 1000;
      const { data, error } = await supabase
        .from("cart_items")
        .update({ quantity: nextQty })
        .eq("id", existing.id)
        .select("*, products(*)")
        .single();
      if (error) throw error;
      return data as CartItem;
    }

    const { data, error } = await supabase
      .from("cart_items")
      .insert({ user_id: userId, product_id: productId, quantity: cleanQty })
      .select("*, products(*)")
      .single();
    if (error) throw error;
    return data as CartItem;
  },

  async setProductQuantity(userId: string, productId: string, quantity: number) {
    const cleanQty = Math.round(quantity * 1000) / 1000;
    if (cleanQty <= 0) {
      return this.removeByProduct(userId, productId);
    }
    const supabase = requireClient();
    const { data: existing } = await supabase
      .from("cart_items")
      .select("id")
      .eq("user_id", userId)
      .eq("product_id", productId)
      .maybeSingle();

    if (existing) {
      const { data, error } = await supabase
        .from("cart_items")
        .update({ quantity: cleanQty })
        .eq("id", existing.id)
        .select("*, products(*)")
        .single();
      if (error) throw error;
      return data as CartItem;
    }

    const { data, error } = await supabase
      .from("cart_items")
      .insert({ user_id: userId, product_id: productId, quantity: cleanQty })
      .select("*, products(*)")
      .single();
    if (error) throw error;
    return data as CartItem;
  },

  async updateQuantity(itemId: string, quantity: number) {
    const supabase = requireClient();
    const cleanQty = Math.round(quantity * 1000) / 1000;
    if (cleanQty <= 0) {
      return this.removeItem(itemId);
    }
    const { data, error } = await supabase
      .from("cart_items")
      .update({ quantity: cleanQty })
      .eq("id", itemId)
      .select("*, products(*)")
      .single();
    if (error) throw error;
    return data as CartItem;
  },

  async removeItem(itemId: string) {
    const supabase = requireClient();
    const { error } = await supabase.from("cart_items").delete().eq("id", itemId);
    if (error) throw error;
  },

  async removeByProduct(userId: string, productId: string) {
    const supabase = requireClient();
    const { error } = await supabase
      .from("cart_items")
      .delete()
      .eq("user_id", userId)
      .eq("product_id", productId);
    if (error) throw error;
  },

  async clearCart(userId: string) {
    const supabase = requireClient();
    const { error } = await supabase
      .from("cart_items")
      .delete()
      .eq("user_id", userId);
    if (error) throw error;
  },
};
