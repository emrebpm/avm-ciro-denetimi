import Link from "next/link";
import type { ReactNode } from "react";
import { FileDown } from "lucide-react";
import { createDraft } from "@/server/actions/wizard";
import type { DraftKind } from "@/domain/wizard/personas";
import type { StoreLine } from "@/domain/wizard/facts";
import { decisionFor } from "@/domain/wizard/narrative";
import { formatTL } from "@/lib/format";
import { getT } from "@/lib/i18n/server";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { PendingButton } from "@/components/wizard/pending-button";
import { tx } from "@/components/ui/tx-node";

export const tl = (v: number) => formatTL(Math.round(v));

/** Sihirbaz bağlantısı: adım ve (varsa) mağaza. */
export const stepHref = (adim: string, extra?: Record<string, string | number | null | undefined>) => {
  const q = new URLSearchParams({ adim });
  for (const [k, v] of Object.entries(extra ?? {})) if (v != null && v !== "") q.set(k, String(v));
  return `/sihirbaz?${q}`;
};

/** Şablondan e-posta taslağı oluşturan düğme (taslak onay adımında açılır). */
export async function DraftButton({ kind, leaseId, label, variant = "secondary", size = "md" }: { kind: DraftKind; leaseId?: number | null; label: string; variant?: "primary" | "secondary" | "ghost"; size?: "sm" | "md" }) {
  const t = await getT();
  return (
    <form action={createDraft}>
      <input type="hidden" name="kind" value={kind} />
      {leaseId ? <input type="hidden" name="leaseId" value={leaseId} /> : null}
      <PendingButton variant={variant} size={size}>
        {t(label)}
      </PendingButton>
    </form>
  );
}

/** İndirme bağlantısı (dosya). */
export async function DownloadLink({ href, label, note, primary = false }: { href: string; label: string; note?: string; primary?: boolean }) {
  const t = await getT();
  return (
    <a href={href} className={buttonClass(primary ? "primary" : "secondary", "md")} title={note ? t(note) : undefined}>
      <FileDown aria-hidden />
      {t(label)}
    </a>
  );
}

export async function DecisionBadge({ s }: { s: StoreLine }) {
  const t = await getT();
  const d = decisionFor(s);
  return <Badge tone={d.tone}>{t(d.label)}</Badge>;
}

export function StoreCell({ s, href }: { s: Pick<StoreLine, "brand" | "unit" | "mall" | "leaseId">; href?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <Link href={href ?? stepHref("derin", { sozlesme: s.leaseId })} className="truncate font-medium text-brand-500 hover:underline">
        {s.brand}
      </Link>
      <span className="truncate text-[12px] text-ink-3">
        <span className="code">{s.unit}</span> · {s.mall}
      </span>
    </span>
  );
}

/** Adım içi bölüm başlığı (kart dışı, ince çizgi). */
export function StepSection({ title, description, actions, children, id }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="space-y-2.5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-ink">{tx(title)}</h2>
          {description ? <p className="text-[12.5px] text-ink-3">{tx(description)}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
