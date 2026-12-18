"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Mail, Phone, MapPin } from "lucide-react";
import {
  APP_NAME,
  STORE_PHONE,
  STORE_PHONE_TEL,
  STORE_EMAIL,
  STORE_ADDRESS,
} from "@/lib/constants";
import { CallStoreButton } from "@/components/call-store-button";
import { useStoreSettings } from "@/hooks/use-store-settings";
import { cn } from "@/utils/cn";

export function Footer() {
  const pathname = usePathname();
  const { settings } = useStoreSettings();
  const customLogo = settings?.store_logo_url?.trim() || "";
  if (pathname?.startsWith("/admin")) {
    return null;
  }

  const isProductsPage = pathname === "/products";

  return (
    <footer
      style={{ backgroundColor: "var(--site-footer-bg)" }}
      className={cn(
        "mt-auto border-t border-white/15 text-white/90 pb-20 md:pb-0 transition-colors",
        isProductsPage && "hidden md:block"
      )}
    >
      <div className="container mx-auto px-4 py-12">
        <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-4">
          <div>
            <div className="mb-4 flex items-center gap-3">
              <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white p-0.5 shadow-md">
                {customLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={customLogo}
                    alt={settings?.store_name || APP_NAME}
                    onError={(e) => {
                      if (!e.currentTarget.src.endsWith("/logo.png")) {
                        e.currentTarget.src = "/logo.png";
                      }
                    }}
                    className="h-full w-full rounded-full object-contain"
                  />
                ) : (
                  <Image
                    src="/logo.png"
                    alt={APP_NAME}
                    width={44}
                    height={44}
                    className="h-full w-full rounded-full object-contain"
                  />
                )}
              </div>
              <div>
                <span className="text-lg font-bold leading-tight text-white">{APP_NAME}</span>
                <p className="text-[11px] font-medium text-white/75">Est. 2022 · Fresh &amp; Daily</p>
              </div>
            </div>
            <p className="text-sm text-white/80">
              Your trusted local grocery store. Daily essentials delivered with care.
            </p>
            <div className="mt-4">
              <CallStoreButton variant="outline" className="border-white/40 text-white hover:bg-white/15" />
            </div>
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-white">Quick Links</h3>
            <ul className="space-y-2 text-sm text-white/80">
              <li><Link href="/products" className="hover:text-white">Shop All</Link></li>
              <li><Link href="/track-order" className="hover:text-white">Track Order</Link></li>
              <li><Link href="/dashboard/orders" className="hover:text-white">My Orders</Link></li>
              <li><Link href="/dashboard" className="hover:text-white">My Account</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-white">Customer</h3>
            <ul className="space-y-2 text-sm text-white/80">
              <li><Link href="/cart" className="hover:text-white">Cart</Link></li>
              <li><Link href="/contact" className="hover:text-white">Contact Us</Link></li>
              <li><Link href="/auth/login" className="hover:text-white">Sign In</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-white">Contact</h3>
            <ul className="space-y-2 text-sm text-white/80">
              <li className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0" />
                <a href={STORE_PHONE_TEL} className="hover:text-white">
                  {STORE_PHONE}
                </a>
              </li>
              <li className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0" /> {STORE_EMAIL}
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {STORE_ADDRESS}
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 border-t border-green-800 pt-8 text-center text-sm text-green-300">
          © {new Date().getFullYear()} {APP_NAME}. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
