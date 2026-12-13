"use client";

import { useState } from "react";
import Link from "next/link";
import type { Category } from "@/types/database";
import { cn } from "@/utils/cn";

const PLACEHOLDER = "/images/category-placeholder.svg";

interface CategoryCardProps {
  category: Category;
  className?: string;
}

export function CategoryCard({ category, className }: CategoryCardProps) {
  const [imgSrc, setImgSrc] = useState(category.image?.trim() || PLACEHOLDER);

  return (
    <Link
      href={`/products?category=${category.id}`}
      className={cn(
        "group flex flex-col items-center rounded-xl border border-green-100 bg-white p-4 shadow-sm transition-all hover:border-green-300 hover:shadow-md",
        className
      )}
    >
      <div className="relative mb-3 h-20 w-20 overflow-hidden rounded-full bg-green-50">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imgSrc}
          alt={category.name}
          loading="lazy"
          decoding="async"
          onError={() => {
            if (imgSrc !== PLACEHOLDER) setImgSrc(PLACEHOLDER);
          }}
          className="h-full w-full object-cover transition-transform group-hover:scale-110"
        />
      </div>
      <span className="text-center text-sm font-medium text-gray-800 group-hover:text-green-700">
        {category.name}
      </span>
    </Link>
  );
}
