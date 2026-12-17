import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const base =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] border font-medium select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0 [&_svg]:text-current";
const variants: Record<Variant, string> = {
  primary: "border-black/15 bg-action text-white shadow-[0_1px_0_rgba(31,35,40,0.1)] hover:bg-action-hover",
  secondary: "border-line-strong bg-surface-2 text-ink shadow-[0_1px_0_rgba(31,35,40,0.04)] hover:border-line-strong hover:bg-hover",
  ghost: "border-transparent text-ink-2 hover:bg-hover hover:text-ink",
  danger: "border-line-strong bg-surface-2 text-critical hover:border-black/15 hover:bg-[#a40e26] hover:text-white",
};
const sizes: Record<Size, string> = {
  sm: "h-7 px-2 text-[12px] [&_svg]:size-3.5",
  md: "h-[var(--control-h)] px-3 text-[14px] [&_svg]:size-4",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClass(variant, size, className)} {...props} />;
}

export function LinkButton({
  href,
  variant = "secondary",
  size = "md",
  className,
  children,
  document,
  ...rest
}: { href: string; variant?: Variant; size?: Size; className?: string; children: ReactNode; document?: boolean } & Omit<ComponentProps<typeof Link>, "href" | "className">) {
  // document: tam sayfa yüklemesi. Saha formu gibi farklı izin başlığı (konum, kamera) isteyen sayfalarda gerekir;
  // istemci tarafı geçişte önceki sayfanın Permissions-Policy başlığı geçerli kalır.
  if (document)
    return (
      <a href={href} className={buttonClass(variant, size, className)}>
        {children}
      </a>
    );
  return (
    <Link href={href} className={buttonClass(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}
