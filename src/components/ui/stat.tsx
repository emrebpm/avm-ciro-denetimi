import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatPercent } from "@/lib/format";
import { tx } from "./tx-node";

/**
 * Özet göstergeler: her gösterge ayrı beyaz kart (16 px köşe, 20 px ara). Sütun sayısı ekranın değil, ızgaranın
 * durduğu alanın genişliğine göre azalır (kapsayıcı sorgusu): sihirbaz gibi dar sütunlarda da kart rakamı sığar.
 * Değerin puntosu da kartın genişliğine göre ayarlanır: dar kartta taşmaz, genişte 32 px olur.
 */
export function StatGrid({ children, cols = 4, className }: { children: ReactNode; cols?: 2 | 3 | 4 | 5; className?: string }) {
  const grid = {
    2: "grid-cols-1 @[480px]:grid-cols-2",
    3: "grid-cols-1 @[480px]:grid-cols-2 @[760px]:grid-cols-3",
    4: "grid-cols-2 @[700px]:grid-cols-4",
    5: "grid-cols-2 @[640px]:grid-cols-3 @[900px]:grid-cols-5",
  }[cols];
  return (
    <div className={cn("@container", className)}>
      <div className={cn("grid gap-3 sm:gap-4 xl:gap-5", grid)}>{children}</div>
    </div>
  );
}

/** Manrope kalın yazıda metnin yaklaşık genişliği (em): rakam ve harf geniş, boşluk ve noktalama dar. */
function emWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    if (/\d/.test(ch)) w += 0.62;
    else if (/[.,:;'’]/.test(ch)) w += 0.3;
    else if (/\s/.test(ch)) w += 0.27;
    else if (/[·\-/]/.test(ch)) w += 0.4;
    else if (/[A-ZÇĞİÖŞÜ]/.test(ch)) w += 0.7;
    else if (/[a-zçğıöşü]/.test(ch)) w += 0.6;
    else w += 0.66;
  }
  // %6 pay: tahmin ile gerçek yazı genişliği arasındaki fark satır kırdırmasın.
  return Math.max(w * 1.06, 1);
}

/**
 * Gösterge kartı: kısa başlık, büyük değer (Manrope, kalın), karşılaştırma ya da hedef satırı.
 * İsteğe bağlı çizgi simge açık petrol zemininde sağ üstte durur. Değişim yönü ▲/▼ ile de yazılır (yalnız renk değil).
 */
export function Stat({
  label,
  value,
  delta,
  deltaLabel,
  upIsGood = true,
  hint,
  tone,
  explain,
  icon,
  className,
}: {
  label: string;
  value: ReactNode;
  delta?: number | null;
  deltaLabel?: string;
  upIsGood?: boolean;
  hint?: ReactNode;
  /** "Bu rakam nasıl hesaplandı?" açıklaması (HowCalc); etiketin yanında gösterilir. */
  explain?: ReactNode;
  /** Çizgi simge (lucide); kartın sağ üstünde açık zemin üzerinde. */
  icon?: ReactNode;
  tone?: "alarm" | "warn";
  className?: string;
}) {
  const hasDelta = delta != null && Number.isFinite(delta);
  // Metin değerde punto kartın genişliğine sığacak kadar (en çok 32, en az 16 px): "348.348.258 ₺" ya da "60 Z · 60 POS"
  // dar kartta ortadan bölünmez. Diğer değerlerde kapsayıcı sorgusu kademeleri.
  const fit = typeof value === "string" ? `clamp(16px, calc(100cqi / ${emWidth(value).toFixed(2)}), 32px)` : undefined;
  const good = hasDelta && (delta! >= 0) === upIsGood;
  return (
    <div className={cn("@container flex min-w-0 flex-col rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)] sm:p-5 xl:p-6", className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="flex min-w-0 items-center gap-1 text-[13px] leading-snug font-medium text-ink-3">
          {tx(label)}
          {explain}
        </p>
        {icon ? (
          <span aria-hidden className="-mt-1 -mr-1 hidden size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-50 text-brand-600 @[200px]:inline-flex [&_svg]:size-[18px] [&_svg]:stroke-[1.75]">
            {icon}
          </span>
        ) : null}
      </div>
      <p
        className={cn(
          "kpi-value mt-2 leading-[1.1] font-bold [overflow-wrap:anywhere]",
          fit ? null : "text-[22px] @[140px]:text-[26px] @[190px]:text-[32px]",
          tone === "alarm" ? "text-critical" : tone === "warn" ? "text-warn" : "text-ink",
        )}
        style={fit ? { fontSize: fit } : undefined}
      >
        {value}
      </p>
      {hasDelta || deltaLabel || hint ? (
        <p className="mt-2 text-[12.5px] leading-snug text-ink-3">
          {hasDelta ? (
            <span className={cn("num mr-1.5 inline-flex items-center rounded-[5px] px-1.5 py-px text-[12px] font-semibold", good ? "bg-good-bg text-good" : "bg-critical-bg text-critical")}>
              {delta! >= 0 ? "▲" : "▼"} {formatPercent(delta!, 1, true)}
            </span>
          ) : null}
          {deltaLabel ? <span>{tx(deltaLabel)}</span> : null}
          {hint ? <span>{deltaLabel ? " · " : null}{tx(hint)}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
