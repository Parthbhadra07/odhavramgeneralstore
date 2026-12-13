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
  KeyRound,
  LayoutTemplate,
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
  Wand2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { productService } from "@/services/product.service";
import { settingsService } from "@/services/erp";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { APP_NAME, STORE_ADDRESS, STORE_PHONE } from "@/lib/constants";
import type { Product } from "@/types/database";
import { formatThermalNumber } from "@/utils/format";
import {
  AD_FORMATS,
  AD_TEMPLATES,
  AD_THEME_COLORS,
  drawAdFrameToCanvas,
  exportAdPhotoBlob,
  loadAdAssets,
  recordAdVideoBlob,
  type AdAnimationStyle,
  type AdDesignState,
  type AdFormatId,
  type AdTemplateId,
  type AiLayoutStyle,
  type AiMotifStyle,
  type LoadedAdAssets,
} from "@/utils/ad-designer-canvas";
import {
  editAdImageWithGemini,
  generateAiAdBanner,
  type AdTemplatePreset,
  type AiPosterMode,
} from "@/utils/ad-templates";
import { cn } from "@/utils/cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type DesignerMode = "photo" | "video";
type TemplateFilterTab = "all" | "festival" | "canva";

const AI_QUICK_PROMPTS = [
  "Diwali special offer golden lights & diyas",
  "Holi festival mega discount colorful splash",
  "Navratri & Garba special offer banner",
  "Makar Sankranti Uttarayan kite sale",
  "Weekend flash sale dark neon reel",
  "Fresh morning dairy & grocery arrivals",
];

export default function AdminAdDesignerPage() {
  const { settings } = useStoreSettings();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [customImages, setCustomImages] = useState<Record<string, string>>({});
  const [customBgUrl, setCustomBgUrl] = useState<string>("");

  const [mode, setMode] = useState<DesignerMode>("photo");
  const [format, setFormat] = useState<AdFormatId>("square");
  const [templateTab, setTemplateTab] = useState<TemplateFilterTab>("all");
  const [template, setTemplate] = useState<AdTemplateId>("canva-split-magazine");
  const [theme, setTheme] = useState(AD_THEME_COLORS[2]);
  const [headline, setHeadline] = useState("STORE BESTSELLER!");
  const [subheadline, setSubheadline] = useState("Premium Quality at Everyday Prices");
  const [badgeText, setBadgeText] = useState("TOP PICK");
  const [ctaText, setCtaText] = useState("ORDER ONLINE OR VISIT STORE TODAY!");
  const [showLogo, setShowLogo] = useState(true);
  const [showMrp, setShowMrp] = useState(true);
  const [showDiscountBadge, setShowDiscountBadge] = useState(true);
  const [showStoreFooter, setShowStoreFooter] = useState(true);
  const [showHeadlineOverlay, setShowHeadlineOverlay] = useState(true);
  const [showProductOverlay, setShowProductOverlay] = useState(true);
  const [showBadgeOverlay, setShowBadgeOverlay] = useState(true);
  const [overlayScrimOpacity, setOverlayScrimOpacity] = useState(0.52);
  const [headlineSizeScale, setHeadlineSizeScale] = useState(1);
  const [headlineYOffsetPct, setHeadlineYOffsetPct] = useState(0);
  const [headlineColorOverride, setHeadlineColorOverride] = useState("");

  // AI Banner Generator State
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiPosterMode, setAiPosterMode] = useState<AiPosterMode>("pure-gemini-poster");
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiEditPrompt, setAiEditPrompt] = useState("");
  const [editingAiImage, setEditingAiImage] = useState(false);
  const [showGeminiKeyBox, setShowGeminiKeyBox] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [generateAiArtwork, setGenerateAiArtwork] = useState(true);
  const [aiLayout, setAiLayout] = useState<AiLayoutStyle>("floating-podium");
  const [aiMotif, setAiMotif] = useState<AiMotifStyle>("sparkles");
  const [isAiGeneratedBg, setIsAiGeneratedBg] = useState(false);
  const [aiStatusNote, setAiStatusNote] = useState<string | null>(null);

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
  const bgInputRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    if (settings?.gemini_api_key) {
      setGeminiKeyInput(settings.gemini_api_key);
    }
  }, [settings?.gemini_api_key]);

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

  const visibleTemplates = useMemo(() => {
    if (templateTab === "all") return AD_TEMPLATES;
    return AD_TEMPLATES.filter((t) => t.category === templateTab);
  }, [templateTab]);

  const designState: AdDesignState = useMemo(
    () => ({
      format,
      template,
      theme,
      aiLayout,
      aiMotif,
      headline,
      subheadline,
      badgeText,
      ctaText,
      storeName: settings?.store_name || APP_NAME,
      storePhone: settings?.store_mobile || STORE_PHONE,
      storeAddress: settings?.store_address || STORE_ADDRESS,
      logoUrl: settings?.store_logo_url?.trim() || "/logo.png",
      customBgUrl: customBgUrl || undefined,
      showLogo,
      showMrp,
      showDiscountBadge,
      showStoreFooter,
      showHeadlineOverlay,
      showProductOverlay,
      showBadgeOverlay,
      overlayScrimOpacity,
      headlineSizeScale,
      headlineYOffsetPct,
      headlineColorOverride: headlineColorOverride || undefined,
      animationStyle,
      durationSec,
    }),
    [
      format,
      template,
      theme,
      aiLayout,
      aiMotif,
      headline,
      subheadline,
      badgeText,
      ctaText,
      settings,
      customBgUrl,
      showLogo,
      showMrp,
      showDiscountBadge,
      showStoreFooter,
      showHeadlineOverlay,
      showProductOverlay,
      showBadgeOverlay,
      overlayScrimOpacity,
      headlineSizeScale,
      headlineYOffsetPct,
      headlineColorOverride,
      animationStyle,
      durationSec,
    ]
  );

  const formatSpec = useMemo(
    () => AD_FORMATS.find((f) => f.id === format) ?? AD_FORMATS[0],
    [format]
  );

  useEffect(() => {
    setIsPlayingPreview(mode === "video");
  }, [mode]);

  const [assetsVersion, setAssetsVersion] = useState(0);
  useEffect(() => {
    let active = true;
    loadAdAssets(
      designState.logoUrl,
      selectedProducts,
      customImages,
      customBgUrl || undefined
    ).then((loaded) => {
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
  }, [designState.logoUrl, selectedProducts, customImages, customBgUrl]);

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
      if (customBgUrl.startsWith("blob:")) {
        try {
          URL.revokeObjectURL(customBgUrl);
        } catch {}
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const applyTemplatePreset = (preset: AdTemplatePreset) => {
    setTemplate(preset.id);
    if (isAiGeneratedBg) {
      setCustomBgUrl("");
      setIsAiGeneratedBg(false);
    }
    setAiStatusNote(null);
    setShowHeadlineOverlay(true);
    setShowProductOverlay(true);
    setShowBadgeOverlay(true);
    setShowLogo(true);
    setShowStoreFooter(true);
    setOverlayScrimOpacity(0.52);
    setHeadlineSizeScale(1);
    setHeadlineYOffsetPct(0);
    setHeadlineColorOverride("");
    const matchingTheme = AD_THEME_COLORS.find((t) => t.id === preset.recommendedThemeId);
    if (matchingTheme) setTheme(matchingTheme);
    setHeadline(preset.defaultHeadline);
    setSubheadline(preset.defaultSubheadline);
    setBadgeText(preset.defaultBadge);
    setCtaText(preset.defaultCta);
    toast.success(`Applied "${preset.name}" template`);
  };

  const handleRunAiComposer = async (promptOverride?: string) => {
    const query = (promptOverride ?? aiPrompt).trim();
    if (!query) {
      toast.error("Describe the banner or festival you want (e.g. Diwali 20% off)");
      return;
    }
    setAiPrompt(query);
    setGeneratingAi(true);
    setAiStatusNote(null);
    try {
      const activeProds = selectedProducts.length > 0 ? selectedProducts : products.slice(0, 1);
      const suggestion = await generateAiAdBanner({
        prompt: query,
        products: activeProds,
        storeName: designState.storeName,
        geminiApiKey: settings?.gemini_api_key || geminiKeyInput,
        generateAiImage: generateAiArtwork,
        posterMode: aiPosterMode,
        customProductImages: customImages,
      });

      setTemplate(suggestion.templateId);
      if (suggestion.customTheme) {
        setTheme(suggestion.customTheme);
      } else {
        const foundTheme = AD_THEME_COLORS.find((t) => t.id === suggestion.themeId);
        if (foundTheme) setTheme(foundTheme);
      }
      if (suggestion.aiLayout) setAiLayout(suggestion.aiLayout);
      if (suggestion.aiMotif) setAiMotif(suggestion.aiMotif);

      if (suggestion.generatedBgUrl) {
        if (customBgUrl.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(customBgUrl);
          } catch {}
        }
        setCustomBgUrl(suggestion.generatedBgUrl);
        setIsAiGeneratedBg(true);
      } else if (isAiGeneratedBg) {
        setCustomBgUrl("");
        setIsAiGeneratedBg(false);
      }

      if (suggestion.purePosterMode) {
        // Show Gemini's own complete poster edge-to-edge; user can toggle any layer back on anytime
        setShowHeadlineOverlay(false);
        setShowProductOverlay(false);
        setShowBadgeOverlay(false);
        setShowLogo(false);
        setShowStoreFooter(false);
        setOverlayScrimOpacity(0);
      } else {
        setShowHeadlineOverlay(true);
        setShowProductOverlay(true);
        setShowBadgeOverlay(true);
        setShowLogo(true);
        setShowStoreFooter(true);
        setOverlayScrimOpacity(0.45);
      }
      setHeadlineSizeScale(1);
      setHeadlineYOffsetPct(0);
      setHeadlineColorOverride("");

      setFormat(suggestion.format);
      setHeadline(suggestion.headline);
      setSubheadline(suggestion.subheadline);
      setBadgeText(suggestion.badgeText);
      setCtaText(suggestion.ctaText);
      setAnimationStyle(suggestion.animationStyle);

      if (suggestion.usedGemini) {
        const msg = suggestion.purePosterMode
          ? "Gemini designed a complete poster directly from your prompt! You can edit it with AI below or toggle editable text/price layers anytime."
          : suggestion.generatedImage
          ? `Fresh AI artwork + editable "${suggestion.customTheme?.label || "Custom"}" layers created by Gemini!`
          : suggestion.geminiError
          ? `Fresh custom Gemini layout & vector art created (Image gen skipped: ${suggestion.geminiError})`
          : `Fresh custom Gemini layout & vector art created!`;
        setAiStatusNote(msg);
        toast.success(
          suggestion.purePosterMode
            ? "Fresh Gemini AI Poster created! Use Edit controls anytime."
            : suggestion.generatedImage
            ? "Fresh AI Artwork & Editable Layers created!"
            : "Fresh Gemini Custom Design created!"
        );
      } else if (suggestion.geminiError) {
        setAiStatusNote(`Gemini API error (${suggestion.geminiError}) — used local fallback preset.`);
        toast.error(`Gemini API error: ${suggestion.geminiError}`);
      } else {
        setAiStatusNote("Used built-in AI composer (connect a Gemini key above for fresh custom artwork).");
        toast.success("Banner designed with built-in AI composer!");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI generation failed");
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleEditCurrentDesignWithAi = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const instr = aiEditPrompt.trim();
    if (!instr) {
      toast.error("Describe what you want Gemini to edit on this banner");
      return;
    }
    const sourceImageUrl =
      customBgUrl ||
      (canvasRef.current ? canvasRef.current.toDataURL("image/png") : "");
    if (!sourceImageUrl) {
      toast.error("Generate or open a banner first before editing");
      return;
    }

    setEditingAiImage(true);
    try {
      const res = await editAdImageWithGemini({
        currentImageUrl: sourceImageUrl,
        editInstruction: instr,
        format,
        geminiApiKey: settings?.gemini_api_key || geminiKeyInput,
      });
      if (res.dataUrl) {
        if (customBgUrl.startsWith("blob:")) {
          try {
            URL.revokeObjectURL(customBgUrl);
          } catch {}
        }
        setCustomBgUrl(res.dataUrl);
        setIsAiGeneratedBg(true);
        setTemplate("ai-custom");
        setAiEditPrompt("");
        setAiStatusNote(`Edited image with Gemini AI: "${instr}"`);
        toast.success("Gemini updated your banner design!");
      } else {
        toast.error(res.error || "Gemini image edit unavailable");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "AI edit failed");
    } finally {
      setEditingAiImage(false);
    }
  };

  const handleSaveGeminiKey = async () => {
    try {
      await settingsService.update({ gemini_api_key: geminiKeyInput.trim() || null });
      setShowGeminiKeyBox(false);
      toast.success(geminiKeyInput.trim() ? "Gemini API key saved" : "Gemini API key cleared");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save key");
    }
  };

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

  const handleBgFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file");
      return;
    }
    if (customBgUrl.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(customBgUrl);
      } catch {}
    }
    setCustomBgUrl(URL.createObjectURL(file));
    setIsAiGeneratedBg(false);
    toast.success("Custom background loaded");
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

  const canExport = selectedProducts.length > 0 || Boolean(customBgUrl) || template === "ai-custom";

  const handleDownloadPhoto = async () => {
    if (!canExport) {
      toast.error("Select at least one product or generate an AI design first");
      return;
    }
    if (!assetsRef.current) return;
    setExportingPhoto(true);
    try {
      const blob = await exportAdPhotoBlob(designState, selectedProducts, assetsRef.current);
      const slug = (selectedProducts[0]?.name || "ad").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24);
      triggerBlobDownload(blob, `${slug}-${template}-${format}.png`);
      toast.success("High-resolution Ad Photo downloaded!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export ad photo");
    } finally {
      setExportingPhoto(false);
    }
  };

  const handleDownloadVideo = async () => {
    if (!canExport) {
      toast.error("Select at least one product or generate an AI design first");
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
      triggerBlobDownload(blob, `${slug}-${template}.${extension}`);
      toast.success(`Video Ad (.${extension}) downloaded!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create video ad");
    } finally {
      setExportingVideo(false);
      setVideoProgress(0);
    }
  };

  const handleNativeShare = async () => {
    if (!canExport || !assetsRef.current) {
      toast.error("Select at least one product or generate an AI design first");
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
          toast.info("Video downloaded! Ready to share on WhatsApp / Reels.");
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
            <h1 className="admin-page-title">Ad Photo, Festival &amp; Video Studio</h1>
            <p className="text-xs text-gray-500">
              Choose from <strong>14 Canva &amp; Festival templates</strong> or generate banners with <strong>AI</strong> for WhatsApp, Instagram &amp; Reels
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

      {/* AI Banner Generator Bar */}
      <section className="rounded-2xl border border-purple-200 bg-gradient-to-r from-purple-50 via-fuchsia-50/70 to-amber-50/60 p-4 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-700 text-white shadow-xs">
              <Wand2 className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-black text-purple-950">
                AI Banner &amp; Festival Creator
              </h2>
              <p className="text-[11px] text-purple-800/80">
                Type any offer or festival (e.g. &ldquo;Diwali sweets offer&rdquo;, &ldquo;Holi mega discount&rdquo;, &ldquo;Instagram flash reel&rdquo;) — works instantly!
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowGeminiKeyBox((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-purple-800 hover:bg-purple-100 transition cursor-pointer"
          >
            <KeyRound className="h-3 w-3" />
            {settings?.gemini_api_key ? "Gemini AI Connected" : "Connect Gemini Key (Optional)"}
          </button>
        </div>

        {showGeminiKeyBox && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-purple-200 bg-white p-2.5">
            <Input
              type="password"
              value={geminiKeyInput}
              onChange={(e) => setGeminiKeyInput(e.target.value)}
              placeholder="Paste Google Gemini API key (AIza...) for LLM copywriting"
              className="h-8 flex-1 min-w-[200px] text-xs"
            />
            <Button type="button" size="sm" onClick={handleSaveGeminiKey} className="h-8 text-xs">
              Save Key
            </Button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleRunAiComposer();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <Input
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="Describe any brand-new design (e.g. Fresh mango drink tropical summer splash or Diwali golden lamps)..."
            className="h-10 flex-1 bg-white text-sm border-purple-200 focus:border-purple-600"
          />
          <Button
            type="submit"
            loading={generatingAi}
            className="h-10 gap-1.5 bg-purple-700 hover:bg-purple-800 text-xs font-bold shrink-0 px-5"
          >
            <Wand2 className="h-4 w-4" />
            {generatingAi ? "Designing Fresh Art..." : "Create Fresh AI Design"}
          </Button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-purple-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setAiPosterMode("pure-gemini-poster")}
                className={cn(
                  "rounded-md px-2.5 py-1 font-bold transition cursor-pointer",
                  aiPosterMode === "pure-gemini-poster"
                    ? "bg-purple-700 text-white"
                    : "text-purple-900 hover:bg-purple-50"
                )}
              >
                Full Gemini Poster (Own Design)
              </button>
              <button
                type="button"
                onClick={() => setAiPosterMode("editable-scene")}
                className={cn(
                  "rounded-md px-2.5 py-1 font-bold transition cursor-pointer",
                  aiPosterMode === "editable-scene"
                    ? "bg-purple-700 text-white"
                    : "text-purple-900 hover:bg-purple-50"
                )}
              >
                Editable AI Scene + Cards
              </button>
            </div>
            <label className="inline-flex items-center gap-1.5 font-semibold text-purple-900 cursor-pointer">
              <input
                type="checkbox"
                checked={generateAiArtwork}
                onChange={(e) => setGenerateAiArtwork(e.target.checked)}
                className="rounded border-purple-300 text-purple-700"
              />
              Generate AI Image
            </label>
          </div>
          {template === "ai-custom" && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-bold text-purple-800/80 mr-1">AI Layout:</span>
              {(
                [
                  ["floating-podium", "Spotlight"],
                  ["editorial-split", "Split"],
                  ["arch-showcase", "Arch"],
                  ["diagonal-ribbon", "Tilted"],
                  ["magazine-glass", "Glass"],
                ] as [AiLayoutStyle, string][]
              ).map(([lid, label]) => (
                <button
                  key={lid}
                  type="button"
                  onClick={() => setAiLayout(lid)}
                  className={cn(
                    "rounded-md border px-2 py-0.5 text-[10.5px] font-bold transition cursor-pointer",
                    aiLayout === lid
                      ? "border-purple-700 bg-purple-700 text-white"
                      : "border-purple-200 bg-white text-purple-900 hover:bg-purple-100"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {aiStatusNote && (
          <p className="rounded-lg border border-purple-200/80 bg-white/80 px-2.5 py-1.5 text-[11px] font-medium text-purple-950">
            {aiStatusNote}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-purple-800/70">
            Try Quick AI:
          </span>
          {AI_QUICK_PROMPTS.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => handleRunAiComposer(qp)}
              className="rounded-full border border-purple-200 bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-purple-900 hover:bg-purple-100 transition cursor-pointer"
            >
              {qp}
            </button>
          ))}
        </div>
      </section>

      {/* Main Split Workspace */}
      <div className="grid gap-6 lg:grid-cols-12 items-start">
        {/* Left Controls Panel */}
        <div className="lg:col-span-5 space-y-4">
          {/* 1. Canva & Festival Template Gallery */}
          <section className="admin-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
                <LayoutTemplate className="h-4 w-4 text-purple-700" />
                1. Canva &amp; Festival Templates
              </h2>
              <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-[11px]">
                {(
                  [
                    ["all", "All (14)"],
                    ["festival", "Festivals (8)"],
                    ["canva", "Canva (6)"],
                  ] as [TemplateFilterTab, string][]
                ).map(([tab, label]) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setTemplateTab(tab)}
                    className={cn(
                      "rounded-md px-2 py-0.5 font-semibold transition cursor-pointer",
                      templateTab === tab
                        ? "bg-white text-purple-900 shadow-2xs"
                        : "text-gray-500 hover:text-gray-800"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-0.5">
              {visibleTemplates.map((preset) => {
                const isSelected = template === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyTemplatePreset(preset)}
                    className={cn(
                      "group rounded-xl border p-2 text-left transition cursor-pointer flex flex-col gap-1.5",
                      isSelected
                        ? "border-purple-600 bg-purple-50/70 ring-1 ring-purple-600"
                        : "border-gray-200 bg-white hover:border-purple-300 hover:bg-gray-50"
                    )}
                  >
                    <div
                      className="h-12 w-full rounded-lg border border-black/10 flex items-center justify-between px-2.5 shadow-2xs"
                      style={{ background: preset.previewGradient }}
                    >
                      <span className="rounded bg-white/95 px-1.5 py-0.5 text-[10px] font-black text-gray-900 shadow-xs">
                        {preset.previewBadge}
                      </span>
                      {isSelected && (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-purple-700 text-white shadow-xs">
                          <Check className="h-3 w-3 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-gray-900 leading-tight truncate">
                        {preset.name}
                      </p>
                      <p className="text-[10px] text-gray-500 line-clamp-1">
                        {preset.shortDesc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Pick Products (1 to 4) */}
          <section className="admin-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-gray-900">
                2. Choose Products ({selectedProducts.length}/4)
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

            <div className="max-h-40 overflow-y-auto divide-y rounded-lg border border-gray-200 bg-white">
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

          {/* 3. Size, Colors, Background & Video Options */}
          <section className="admin-card p-4 space-y-3.5">
            <h2 className="text-sm font-bold text-gray-900">3. Format, Colors &amp; Text</h2>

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

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-semibold text-gray-700">
                  <Palette className="h-3.5 w-3.5" /> Accent Palette
                </label>
                <div className="flex items-center gap-1.5">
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

              <div className="flex items-center gap-1.5">
                <input
                  ref={bgInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleBgFileChange}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => bgInputRef.current?.click()}
                  className="h-8 gap-1 text-xs"
                >
                  <Upload className="h-3 w-3" />
                  Custom BG
                </Button>
                {customBgUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCustomBgUrl("");
                      setIsAiGeneratedBg(false);
                    }}
                    className="h-8 px-2 text-xs text-red-600"
                  >
                    Clear BG
                  </Button>
                )}
              </div>
            </div>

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

            <div className="grid gap-2.5 sm:grid-cols-2 pt-1 border-t">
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
                  checked={showHeadlineOverlay}
                  onChange={(e) => setShowHeadlineOverlay(e.target.checked)}
                  className="rounded accent-purple-700"
                />
                <span>Show Headline Text</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showProductOverlay}
                  onChange={(e) => setShowProductOverlay(e.target.checked)}
                  className="rounded accent-purple-700"
                />
                <span>Show Product Cards</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showBadgeOverlay}
                  onChange={(e) => setShowBadgeOverlay(e.target.checked)}
                  className="rounded accent-purple-700"
                />
                <span>Show Top Corner Badge</span>
              </label>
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
              <label className="flex items-center gap-2 cursor-pointer col-span-2">
                <input
                  type="checkbox"
                  checked={showStoreFooter}
                  onChange={(e) => setShowStoreFooter(e.target.checked)}
                  className="rounded accent-purple-700"
                />
                <span>Show Store Contact Bar</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t text-[11px]">
              <div>
                <label className="mb-1 flex justify-between font-semibold text-gray-700">
                  <span>Headline Size</span>
                  <span>{Math.round(headlineSizeScale * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0.65}
                  max={1.6}
                  step={0.05}
                  value={headlineSizeScale}
                  onChange={(e) => setHeadlineSizeScale(Number(e.target.value))}
                  className="w-full accent-purple-700"
                />
              </div>
              <div>
                <label className="mb-1 flex justify-between font-semibold text-gray-700">
                  <span>Headline Vertical Pos</span>
                  <span>{headlineYOffsetPct}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={65}
                  step={5}
                  value={headlineYOffsetPct}
                  onChange={(e) => setHeadlineYOffsetPct(Number(e.target.value))}
                  className="w-full accent-purple-700"
                />
              </div>
              <div>
                <label className="mb-1 flex justify-between font-semibold text-gray-700">
                  <span>Backdrop Shade</span>
                  <span>{Math.round(overlayScrimOpacity * 100)}%</span>
                </label>
                <input
                  type="range"
                  min={0}
                  max={0.75}
                  step={0.05}
                  value={overlayScrimOpacity}
                  onChange={(e) => setOverlayScrimOpacity(Number(e.target.value))}
                  className="w-full accent-purple-700"
                />
              </div>
              <div>
                <label className="mb-1 flex items-center justify-between font-semibold text-gray-700">
                  <span>Headline Color</span>
                  {headlineColorOverride && (
                    <button
                      type="button"
                      onClick={() => setHeadlineColorOverride("")}
                      className="text-[10px] text-purple-700 hover:underline cursor-pointer"
                    >
                      Auto
                    </button>
                  )}
                </label>
                <input
                  type="color"
                  value={headlineColorOverride || theme.accent}
                  onChange={(e) => setHeadlineColorOverride(e.target.value)}
                  className="h-7 w-full rounded border border-gray-200 cursor-pointer bg-white"
                />
              </div>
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
                  {template === "ai-custom"
                    ? "Gemini Custom AI Design"
                    : AD_TEMPLATES.find((t) => t.id === template)?.name}{" "}
                  • {formatSpec.width} × {formatSpec.height} px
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

            <div className="flex items-center justify-center rounded-2xl bg-slate-900 p-4 sm:p-6 overflow-hidden">
              <canvas
                ref={canvasRef}
                width={formatSpec.width}
                height={formatSpec.height}
                className="max-h-[540px] max-w-full w-auto h-auto rounded-xl shadow-2xl border border-white/10"
              />
            </div>

            {/* AI Image-to-Image Edit Bar */}
            <form
              onSubmit={handleEditCurrentDesignWithAi}
              className="flex flex-col sm:flex-row gap-2 rounded-xl border border-purple-200 bg-purple-50/70 p-2.5"
            >
              <Input
                value={aiEditPrompt}
                onChange={(e) => setAiEditPrompt(e.target.value)}
                placeholder="Edit this design with Gemini AI (e.g. 'Make background royal gold, add sparkles, change discount to 30% OFF')..."
                className="h-9 flex-1 bg-white text-xs border-purple-200"
              />
              <Button
                type="submit"
                size="sm"
                loading={editingAiImage}
                className="h-9 gap-1.5 bg-purple-800 hover:bg-purple-900 text-xs font-bold shrink-0 px-4"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {editingAiImage ? "Editing..." : "Edit Image with AI"}
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                type="button"
                loading={exportingPhoto}
                disabled={exportingVideo || !canExport}
                onClick={handleDownloadPhoto}
                className="gap-1.5 text-xs font-bold bg-purple-700 hover:bg-purple-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download Photo (PNG)
              </Button>

              <Button
                type="button"
                loading={exportingVideo}
                disabled={exportingPhoto || !canExport}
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
                disabled={exportingPhoto || exportingVideo || !canExport}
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

      {/* Hidden custom product photo uploader */}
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
