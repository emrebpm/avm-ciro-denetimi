import type { ReactNode } from "react";
import { Badge, CertaintyBadge, type Tone } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatTL } from "@/lib/format";
import { STATUS_LABELS, type TestStatus } from "@/domain/stat-tests/types";
import type { FieldFindingJson } from "@/db/schema";

const STATUS_TONE: Record<TestStatus, Tone> = { supheli: "critical", izle: "warn", normal: "neutral", yetersiz_veri: "neutral" };

/** İstatistik testi sonucu: şüpheli kırmızı, izle sarı, normal ve veri yetersiz gri. */
export function TestStatusBadge({ status }: { status: TestStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} className={cn(status === "yetersiz_veri" && "border-dashed")}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}

/** Matris hücresi: yalnız istisnalar renkli, normal sonuç sessiz. */
export function TestStatusCell({ status, title }: { status: TestStatus | undefined; title?: string }) {
  if (!status) return <span className="text-ink-3">–</span>;
  if (status === "normal")
    return (
      <span title={title} className="text-ink-3" aria-label="Normal">
        ·
      </span>
    );
  if (status === "yetersiz_veri")
    return (
      <span title={title} className="text-[11px] text-ink-3">
        veri yok
      </span>
    );
  return (
    <span title={title} className={cn("inline-flex items-center gap-1 text-[12px] font-semibold", status === "supheli" ? "text-critical" : "text-warn")}>
      <span aria-hidden className={cn("inline-block size-2 rounded-full", status === "supheli" ? "bg-critical" : "bg-warn")} />
      {STATUS_LABELS[status]}
    </span>
  );
}

/** Saha ve görüşme bulguları: kesinlik etiketi, başlık, açıklama ve (varsa) tutar. */
export function FieldFindingList({ findings, empty }: { findings: FieldFindingJson; empty?: ReactNode }) {
  if (!findings.length) return <p className="px-4 py-3 text-[13px] text-ink-3">{empty ?? "Bulgu yok."}</p>;
  return (
    <ul className="divide-y divide-line">
      {findings.map((f, i) => (
        <li key={i} className="flex gap-3 px-4 py-2.5 text-[13px]">
          <CertaintyBadge certainty={f.certainty} />
          <div className="min-w-0">
            <p className="font-semibold text-ink">
              <span className="mr-1.5 font-mono text-[12px] text-ink-3">{f.code}</span>
              {f.title}
            </p>
            <p className="text-ink-2">{f.message}</p>
            {f.gap ? <p className="num mt-0.5 text-[12px] text-ink-3">İlgili tutar: {formatTL(f.gap, 2)}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Tanım listesi satırı (etiket solda, değer sağda). */
export function KV({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-line text-[13px]">
      {items.map((it) => (
        <div key={it.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-3 px-4 py-2">
          <dt className="text-ink-3">{it.label}</dt>
          <dd className="text-ink">{it.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
