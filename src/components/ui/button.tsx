import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const base =
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] font-medium transition-[background-color,border-color,box-shadow,color] duration-150 select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0";
const variants: Record<Variant, string> = {
  primary: "bg-ink text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_1px_2px_rgba(14,17,19,0.2)] hover:bg-brand-700 active:bg-ink",
  secondary: "bg-surface text-ink border border-line-strong shadow-[0_1px_1px_rgba(14,17,19,0.04)] hover:bg-surface-2 hover:border-[#b9c1c8]",
  ghost: "text-ink-2 hover:bg-[#eef0f2] hover:text-ink",
  danger: "bg-alarm text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-critical",
};
const sizes: Record<Size, string> = {
  sm: "h-7 px-2.5 text-[12.5px] [&_svg]:size-3.5",
  md: "h-8 px-3 text-[13px] [&_svg]:size-4",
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
  ...rest
}: { href: string; variant?: Variant; size?: Size; className?: string; children: ReactNode } & Omit<ComponentProps<typeof Link>, "href" | "className">) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}
