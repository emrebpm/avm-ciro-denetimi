import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

/*
 * Düğmeler sayfa zemininden (gri) ayrışır: beyaz ya da lacivert yüzey, belirgin kenarlık, hafif gölge ve el imleci.
 * İkincil düğme metni ve kenarlığı BPM laciverti tonunda; böylece başlık veya etiketle karışmaz (Carbon/Fluent kalıbı).
 * "btn" sınıfı globals.css'teki metin bağlantısı alt çizgisinden düğmeleri ayırır.
 */
const base =
  "btn inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] border font-semibold select-none transition-[background-color,border-color,color,box-shadow] duration-100 active:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0 [&_svg]:text-current";
const variants: Record<Variant, string> = {
  primary: "border-action bg-action text-white shadow-[0_1px_2px_rgba(13,13,71,0.25)] hover:border-action-hover hover:bg-action-hover hover:shadow-[0_2px_4px_rgba(13,13,71,0.25)]",
  secondary:
    "border-brand-200 bg-surface text-brand-600 shadow-[0_1px_2px_rgba(24,24,120,0.08)] hover:border-brand-500 hover:bg-brand-50 hover:text-brand-700 hover:shadow-[0_2px_4px_rgba(24,24,120,0.12)]",
  ghost: "border-transparent text-brand-600 hover:bg-brand-50 hover:text-brand-700",
  danger: "border-critical/45 bg-surface text-critical shadow-[0_1px_2px_rgba(164,14,38,0.08)] hover:border-[#a40e26] hover:bg-[#a40e26] hover:text-white",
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
  arrow,
  ...rest
}: { href: string; variant?: Variant; size?: Size; className?: string; children: ReactNode; document?: boolean; arrow?: boolean } & Omit<ComponentProps<typeof Link>, "href" | "className">) {
  // arrow: başka ekrana götüren eylem (ör. "Sihirbazla adım adım"); sağda ok simgesi.
  const body = arrow ? (
    <>
      {children}
      <ArrowRight aria-hidden className="transition-transform duration-100 group-hover/btn:translate-x-0.5" />
    </>
  ) : (
    children
  );
  // document: tam sayfa yüklemesi. Saha formu gibi farklı izin başlığı (konum, kamera) isteyen sayfalarda gerekir;
  // istemci tarafı geçişte önceki sayfanın Permissions-Policy başlığı geçerli kalır.
  if (document)
    return (
      <a href={href} className={buttonClass(variant, size, cn(arrow && "group/btn", className))}>
        {body}
      </a>
    );
  return (
    <Link href={href} className={buttonClass(variant, size, cn(arrow && "group/btn", className))} {...rest}>
      {body}
    </Link>
  );
}
