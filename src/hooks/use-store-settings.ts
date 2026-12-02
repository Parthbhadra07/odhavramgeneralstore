"use client";

import { useEffect, useState } from "react";
import { settingsService } from "@/services/erp/settings.service";
import type { StoreSettings } from "@/types/erp";

export function useStoreSettings() {
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const load = (force = false) => {
    setLoading(true);
    if (force) settingsService.clearCache();
    settingsService
      .get()
      .then(setSettings)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<StoreSettings>).detail;
      if (detail) {
        setSettings(detail);
      } else {
        load(true);
      }
    };
    window.addEventListener("ogs-store-settings-changed", onChanged);
    return () => {
      window.removeEventListener("ogs-store-settings-changed", onChanged);
    };
  }, []);

  return { settings, loading, reload: () => load(true) };
}
