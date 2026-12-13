"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  MessageCircle,
  Palette,
  Pause,
  Play,
  Plus,
  Search,
  Share2,
  Sparkles,
  Upload,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { productService } from "@/services/product.service";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { APP_NAME, STORE_ADDRESS, STORE_PHONE } from "@/lib/constants";
import type { Product } from "@/types/database";
import { formatThermalNumber } from "@/utils/format";
import {
  AD_FORMATS,
  AD_THEME_COLORS,
  drawAdFrameToCanvas,
  exportAdPhotoBlob,
  loadAdAssets,
  recordAdVideoBlob,
  type AdAnimationStyle,
  type AdDesignState,
  type AdFormatId,
  type AdTemplateId,
  type LoadedAdAssets,
} from "@/utils/ad-designer-canvas";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type DesignerMode = "photo" | "video";

export default function AdminAdDesignerPage() {
  const { settings } = useStoreSettings();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [customImages, setCustomImages] = useState<Record<string, string>>({});

  const [mode, setMode] = useState<DesignerMode>("photo");
  const [format, setFormat] = useState<AdFormatId>("square");
  const [template, setTemplate] = useState<AdTemplateId>("mega-deal");
  const [theme, setTheme] = useState(AD_THEME_COLORS[0]);
  const [headline, setHeadline] = useState("MEGA SAVING OFFER!");
  const [subheadline, setSubheadline] = useState("Best Quality • Fresh Stock Arrived");
  const [badgeText, setBadgeText] = useState("LIMITED DEAL");
  const [ctaText, setCtaText] = useState("ORDER ONLINE OR VISIT STORE TODAY!");
  const [showLogo, setShowLogo] = useState(true);
  const [showMrp, setShowMrp] = useState(true);
  const [showDiscountBadge, setShowDiscountBadge] = useState(true);
  const [showStoreFooter, setShowStoreFooter] = useState(true);

  // Video options
  const [animationStyle, setAnimationStyle] = useState<AdAnimationStyle>("zoom-pulse");
  const [durationSec, setDurationSec] = useState<number>(6);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);

  // Export states
  const [exportingPhoto, setExportingPhoto] = useState(false);
  const [exportingVideo, setExportingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const assetsRef = useRef<LoadedAdAssets | null>(null);
  const uploadTargetIdRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    productService
      .getAll({ includeInactive: false })
      .then((list) => {
        setProducts(list);
        if (list.length > 0) {
          const withImg = list.find((p) => p.image_url) ?? list[0];
          setSelectedIds([withImg.id]);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const selectedProducts = useMemo(
    () =>
      selectedIds
        .map((id) => products.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p)),
    [selectedIds, products]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products.slice(0, 60);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.barcode || "").toLowerCase().includes(q) ||
          (p.brand || "").toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [products, search]);

  const designState: AdDesignState = useMemo(
    () => ({
      format,
      template,
      theme,
      headline,
      subheadline,
      badgeText,
      ctaText,
      storeName: settings?.store_name || APP_NAME,
      storePhone: settings?.store_mobile || STORE_PHONE,
      storeAddress: settings?.store_address || STORE_ADDRESS,
      logoUrl: settings?.store_logo_url?.trim() || "/logo.png",
      showLogo,
      showMrp,
      showDiscountBadge,
      showStoreFooter,
      animationStyle,
      durationSec,
    }),
    [
      format,
      template,
      theme,
      headline,
      subheadline,
      badgeText,
      ctaText,
      settings,
      showLogo,
      showMrp,
      showDiscountBadge,
      showStoreFooter,
      animationStyle,
      durationSec,
    ]
  );

  const formatSpec = useMemo(
    () => AD_FORMATS.find((f) => f.id === format) ?? AD_FORMATS[0],
    [format]
  );

  // Auto-toggle video preview playback when switching to video tab
  useEffect(() => {
    setIsPlayingPreview(mode === "video");
  }, [mode]);

  // Load CORS-safe images whenever selected products / logo / custom overrides change
  const [assetsVersion, setAssetsVersion] = useState(0);
  useEffect(() => {
    let active = true;
    loadAdAssets(designState.logoUrl, selectedProducts, customImages).then((loaded) => {
      if (!active) {
        loaded.cleanup();
        return;
      }
      assetsRef.current?.cleanup();
      assetsRef.current = loaded;
      setAssetsVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [designState.logoUrl, selectedProducts, customImages]);

  useEffect(() => {
    return () => {
      assetsRef.current?.cleanup();
      for (const val of Object.values(customImages)) {
        if (val.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(val);
          } catch {}
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Render static or animated preview loop on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const assets = assetsRef.current;
    if (!canvas || !assets) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!isPlayingPreview) {
      drawAdFrameToCanvas(
        ctx,
        formatSpec.width,
        formatSpec.height,
        designState,
        selectedProducts,
        assets,
        null
      );
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const durMs = durationSec * 1000;

    const loop = (now: number) => {
      const progress = ((now - start) % durMs) / durMs;
      drawAdFrameToCanvas(
        ctx,
        formatSpec.width,
        formatSpec.height,
        designState,
        selectedProducts,
        assets,
        progress
      );
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [designState, selectedProducts, formatSpec, isPlayingPreview, durationSec, assetsVersion]);

  const toggleProduct = (product: Product) => {
    setSelectedIds((prev) => {
      if (prev.includes(product.id)) {
        return prev.filter((id) => id !== product.id);
      }
      if (prev.length >= 4) {
        toast.info("Maximum 4 products per ad banner — uncheck one first");
        return prev;
      }
      return [...prev, product.id];
    });
  };

  const triggerCustomPhotoUpload = (productId: string) => {
    uploadTargetIdRef.current = productId;
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = uploadTargetIdRef.current;
    if (!file || !targetId) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file");
      return;
    }
    const objUrl = URL.createObjectURL(file);
    setCustomImages((prev) => ({ ...prev, [targetId]: objUrl }));
    toast.success("Custom product photo loaded into banner");
  };

  const buildShareCaption = useCallback(() => {
    const lines = [
      `*${designState.storeName}* — ${headline}`,
      subheadline ? subheadline : "",
      "",
      ...selectedProducts.map((p) => {
        const sell = Number(p.selling_price ?? p.price ?? 0);
        const mrp = Number(p.mrp ?? 0);
        const mrpPart = mrp > sell ? ` ~(MRP ₹${formatThermalNumber(mrp)})~` : "";
        return `• *${p.name}* — *₹${formatThermalNumber(sell)}/-*${mrpPart}`;
      }),
      "",
      designState.ctaText,
      designState.storePhone ? `Call / WhatsApp: ${designState.storePhone}` : "",
    ];
    return lines.filter((l, i, arr) => l !== "" || (i > 0 && arr[i - 1] !== "")).join("\n");
  }, [designState, headline, subheadline, selectedProducts]);

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleDownloadPhoto = async () => {
    if (selectedProducts.length === 0) {
      toast.error("Select at least one product first");
      return;
    }
    if (!assetsRef.current) return;
    setExportingPhoto(true);
    try {
      const blob = await exportAdPhotoBlob(designState, selectedProducts, assetsRef.current);
      const slug = (selectedProducts[0]?.name || "ad").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24);
      triggerBlobDownload(blob, `${slug}-${format}.png`);
      toast.success("High-resolution Ad Photo downloaded!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export ad photo");
    } finally {
      setExportingPhoto(false);
    }
  };

  const handleDownloadVideo = async () => {
    if (selectedProducts.length === 0) {
      toast.error("Select at least one product first");
      return;
    }
    if (!assetsRef.current) return;
    setExportingVideo(true);
    setVideoProgress(0);
    try {
      const { blob, extension } = await recordAdVideoBlob(
        designState,
        selectedProducts,
        assetsRef.current,
        setVideoProgress
      );
      const slug = (selectedProducts[0]?.name || "promo").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24);
      triggerBlobDownload(blob, `${slug}-ad-video.${extension}`);
      toast.success(`Video Ad (.${extension}) downloaded!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create video ad");
    } finally {
      setExportingVideo(false);
      setVideoProgress(0);
    }
  };

  const handleNativeShare = async () => {
    if (selectedProducts.length === 0 || !assetsRef.current) {
      toast.error("Select at least one product first");
      return;
    }
    const caption = buildShareCaption();
    try {
      if (mode === "video") {
        setExportingVideo(true);
        const { blob, extension, mimeType } = await recordAdVideoBlob(
          designState,
          selectedProducts,
          assetsRef.current,
          setVideoProgress
        );
        const file = new File([blob], `store-promo-video.${extension}`, { type: mimeType });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `${designState.storeName} Offer`,
            text: caption,
            files: [file],
          });
          toast.success("Video shared!");
        } else {
          triggerBlobDownload(blob, `store-promo-video.${extension}`);
          toast.info("Direct file sharing not supported on desktop browser — Video downloaded for upload!");
        }
      } else {
        setExportingPhoto(true);
        const blob = await exportAdPhotoBlob(designState, selectedProducts, assetsRef.current);
        const file = new File([blob], "store-offer-ad.png", { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `${designState.storeName} Offer`,
            text: caption,
            files: [file],
          });
          toast.success("Ad Photo shared!");
        } else {
          triggerBlobDownload(blob, "store-offer-ad.png");
          toast.info("Ad Photo downloaded! Attach it on WhatsApp / Instagram / Facebook.");
        }
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toast.error(err instanceof Error ? err.message : "Share cancelled or failed");
      }
    } finally {
      setExportingPhoto(false);
      setExportingVideo(false);
      setVideoProgress(0);
    }
  };

  const handleWhatsAppShare = async () => {
    const caption = buildShareCaption();
    try {
      if (assetsRef.current && selectedProducts.length > 0) {
        const blob = await exportAdPhotoBlob(designState, selectedProducts, assetsRef.current);
        triggerBlobDownload(blob, "whatsapp-offer-ad.png");
        toast.success("Ad Photo downloaded! Attach it in the WhatsApp chat.");
      }
    } catch {}
    window.open(`https://wa.me/?text=${encodeURIComponent(caption)}`, "_blank");
  };

  const handleCopyCaption = async () => {
    try {
      await navigator.clipboard.writeText(buildShareCaption());
      toast.success("Ad caption copied to clipboard");
    } catch {
      toast.error("Could not copy caption");
    }
  };

  return (
    <div className="space-y-5 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/products"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition shadow-xs"
            title="Back to Products"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="admin-page-title">Ad Photo &amp; Video Studio</h1>
            <p className="text-xs text-gray-500">
              Create shareable product promo photos &amp; animated video ads for WhatsApp, Instagram, Facebook &amp; Reels
            </p>
          </div>
        </div>

        <div className="inline-flex rounded-xl border border-gray-200 bg-white p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setMode("photo")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer",
              mode === "photo"
                ? "bg-purple-700 text-white shadow-xs"
                : "text-gray-600 hover:text-gray-900"
            )}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            Ad Photo Banner
          </button>
          <button
            type="button"
            onClick={() => setMode("video")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition cursor-pointer",
              mode === "video"
                ? "bg-rose-600 text-white shadow-xs"
                : "text-gray-600 hover:text-gray-900"
            )}
          >
            <Film className="h-3.5 w-3.5" />
            Video Ad (Reel / Status)
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left Controls Panel */}
        <div className="lg:col-span-5 space-y-4">
          {/* 1. Pick Products (1 to 4) */}
          <section className="admin-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-gray-900">
                1. Choose Products ({selectedProducts.length}/4)
              </h2>
              {selectedProducts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-xs font-semibold text-red-600 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>

            {selectedProducts.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedProducts.map((p) => (
                  <div
                    key={p.id}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50 px-2 py-1 text-xs font-semibold text-purple-900"
                  >
                    <span className="max-w-[130px] truncate">{p.name}</span>
                    <button
                      type="button"
                      onClick={() => triggerCustomPhotoUpload(p.id)}
                      title="Upload custom product photo for ad"
                      className="rounded p-0.5 text-purple-600 hover:bg-purple-200"
                    >
                      <Upload className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleProduct(p)}
                      className="rounded p-0.5 text-purple-600 hover:bg-purple-200"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name, barcode or brand..."
                className="pl-8 h-8 text-xs"
              />
            </div>

            <div className="max-h-44 overflow-y-auto divide-y rounded-lg border border-gray-200 bg-white">
              {loading ? (
                <p className="p-3 text-center text-xs text-gray-400">Loading products...</p>
              ) : filteredProducts.length === 0 ? (
                <p className="p-3 text-center text-xs text-gray-400">No matching products</p>
              ) : (
                filteredProducts.map((p) => {
                  const isSel = selectedIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleProduct(p)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-gray-50 transition cursor-pointer",
                        isSel && "bg-purple-50/70"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-gray-900">{p.name}</p>
                        <p className="text-[10.5px] text-gray-500">
                          ₹{formatThermalNumber(p.selling_price ?? p.price)}
                          {p.mrp && p.mrp > (p.selling_price ?? p.price)
                            ? ` (MRP ₹${formatThermalNumber(p.mrp)})`
                            : ""}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                          isSel
                            ? "border-purple-600 bg-purple-600 text-white"
                            : "border-gray-300 text-gray-400"
                        )}
                      >
                        {isSel ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* 2. Format & Visual Style */}
          <section className="admin-card p-4 space-y-3.5">
            <h2 className="text-sm font-bold text-gray-900">2. Size, Template &amp; Theme</h2>

            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">
                Share Format / Aspect Ratio
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {AD_FORMATS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFormat(f.id)}
                    className={cn(
                      "rounded-lg border px-2.5 py-2 text-left transition cursor-pointer",
                      format === f.id
                        ? "border-purple-600 bg-purple-50 text-purple-950 ring-1 ring-purple-600"
                        : "border-gray-200 bg-white hover:bg-gray-50"
                    )}
                  >
                    <p className="text-xs font-bold">{f.label}</p>
                    <p className="text-[10px] text-gray-500">{f.subtitle}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Design Template
                </label>
                <select
                  value={template}
                  onChange={(e) => setTemplate(e.target.value as AdTemplateId)}
                  className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-800"
                >
                  <option value="mega-deal">Mega Deal Glow</option>
                  <option value="fresh-market">Fresh Market Frame</option>
                  <option value="festive-bumper">Festive Bumper Sale</option>
                  <option value="combo-showcase">Combo Showcase</option>
                </select>
              </div>

              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-gray-700">
                  <Palette className="h-3.5 w-3.5" /> Color Theme
                </label>
                <div className="flex items-center gap-1.5 pt-1">
                  {AD_THEME_COLORS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      title={t.label}
                      onClick={() => setTheme(t)}
                      className={cn(
                        "h-7 w-7 rounded-full border-2 transition cursor-pointer",
                        theme.id === t.id
                          ? "border-gray-900 scale-110 shadow-sm"
                          : "border-white ring-1 ring-gray-300"
                      )}
                      style={{
                        background: `linear-gradient(135deg, ${t.bgStart}, ${t.bgEnd})`,
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Video-specific controls */}
            {mode === "video" && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 space-y-2.5">
                <p className="flex items-center gap-1.5 text-xs font-bold text-rose-900">
                  <Video className="h-3.5 w-3.5" /> Video Animation Settings
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-gray-700">
                      Motion Effect
                    </label>
                    <select
                      value={animationStyle}
                      onChange={(e) => setAnimationStyle(e.target.value as AdAnimationStyle)}
                      className="h-8 w-full rounded-lg border border-rose-200 bg-white px-2 text-xs font-medium"
                    >
                      <option value="zoom-pulse">Zoom, Pulse &amp; Shine</option>
                      <option value="slideshow">Product Slideshow</option>
                      <option value="ken-burns">Smooth Ken Burns Pan</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-gray-700">
                      Video Length
                    </label>
                    <select
                      value={durationSec}
                      onChange={(e) => setDurationSec(Number(e.target.value))}
                      className="h-8 w-full rounded-lg border border-rose-200 bg-white px-2 text-xs font-medium"
                    >
                      <option value={5}>5 Seconds (Quick Reel)</option>
                      <option value={6}>6 Seconds (WhatsApp Status)</option>
                      <option value={10}>10 Seconds (Promo)</option>
                      <option value={15}>15 Seconds (Full Showcase)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. Custom Ad Text & Toggles */}
          <section className="admin-card p-4 space-y-3">
            <h2 className="text-sm font-bold text-gray-900">3. Ad Text &amp; Badges</h2>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Main Headline
                </label>
                <Input
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="h-8 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Subheadline
                </label>
                <Input
                  value={subheadline}
                  onChange={(e) => setSubheadline(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Top Corner Badge
                </label>
                <Input
                  value={badgeText}
                  onChange={(e) => setBadgeText(e.target.value)}
                  placeholder="LIMITED DEAL"
                  className="h-8 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Bottom Call-To-Action
                </label>
                <Input
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showLogo}
                  onChange={(e) => setShowLogo(e.target.checked)}
                  className="rounded accent-purple-700"
                />
                <span>Show Store Logo</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showMrp}
                  onChange={(e) => setShowMrp(e.target.checked)}
                  className="rounded accent-purple-700"
                />
                <span>Show Strikethrough MRP</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showDiscountBadge}
                  onChange={(e) => setShowDiscountBadge(e.target.checked)}
                  className="rounded accent-purple-700"
                />
                <span>Show % OFF Badge</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showStoreFooter}
                  onChange={(e) => setShowStoreFooter(e.target.checked)}
                  className="rounded accent-purple-700"
                />
                <span>Show Store Contact Bar</span>
              </label>
            </div>
          </section>
        </div>

        {/* Right Live Preview & Share/Export Panel */}
        <div className="lg:col-span-7 space-y-4 lg:sticky lg:top-20">
          <div className="admin-card p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-gray-900">
                  Live {mode === "video" ? "Video Ad" : "Photo Banner"} Preview
                </h2>
                <p className="text-[11px] text-gray-500">
                  {formatSpec.width} × {formatSpec.height} px • Ready for high-clarity sharing
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsPlayingPreview((p) => !p)}
                  className="h-8 gap-1 text-xs"
                >
                  {isPlayingPreview ? (
                    <>
                      <Pause className="h-3.5 w-3.5 text-rose-600" /> Pause Animation
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 text-emerald-700" /> Preview Motion
                    </>
                  )}
                </Button>
              </div>
            </div>

            {/* Canvas Stage */}
            <div className="flex items-center justify-center rounded-2xl bg-slate-900 p-4 sm:p-6 overflow-hidden">
              <canvas
                ref={canvasRef}
                width={formatSpec.width}
                height={formatSpec.height}
                className="max-h-[540px] max-w-full w-auto h-auto rounded-xl shadow-2xl border border-white/10"
              />
            </div>

            {/* Export & Share Everywhere Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                type="button"
                loading={exportingPhoto}
                disabled={exportingVideo || selectedProducts.length === 0}
                onClick={handleDownloadPhoto}
                className="gap-1.5 text-xs font-bold bg-purple-700 hover:bg-purple-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Photo (PNG)
              </Button>

              <Button
                type="button"
                loading={exportingVideo}
                disabled={exportingPhoto || selectedProducts.length === 0}
                onClick={handleDownloadVideo}
                className="gap-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700"
              >
                <Film className="h-3.5 w-3.5" />
                {exportingVideo
                  ? `Rendering Video ${videoProgress}%...`
                  : `Download Video Ad (${durationSec}s)`}
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={exportingPhoto || exportingVideo || selectedProducts.length === 0}
                onClick={handleNativeShare}
                className="gap-1.5 text-xs font-semibold border-blue-200 text-blue-800 hover:bg-blue-50"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share {mode === "video" ? "Video" : "Photo"}
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={selectedProducts.length === 0}
                onClick={handleWhatsAppShare}
                className="gap-1.5 text-xs font-semibold border-emerald-300 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={selectedProducts.length === 0}
                onClick={handleCopyCaption}
                className="gap-1 text-xs text-gray-600 ml-auto"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy Caption
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Hidden custom photo uploader */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />
    </div>
  );
}
