import { cn } from "@/lib/utils";
import { RULE_CATALOG } from "@/domain/rules/catalog";

const RULE_NAMES = new Map(RULE_CATALOG.map((r) => [r.code, r.name]));

/** Kural kodları: eş aralıklı küçük etiketler; üstüne gelince kuralın adı görünür. */
export function RuleCodes({ codes, className }: { codes: string[]; className?: string }) {
  if (!codes.length) return <span className="text-[12.5px] text-ink-3">—</span>;
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {codes.map((c) => (
        <span key={c} title={RULE_NAMES.get(c)} className="code rounded-[4px] bg-[#eef0f2] px-1.5 py-px text-[11px] leading-[16px] text-ink-2">
          {c}
        </span>
      ))}
    </span>
  );
}

/** "R01, R08" → ["R01", "R08"] (sıralı, tekrarsız) */
export function splitCodes(list: string | null | undefined): string[] {
  return [...new Set((list ?? "").split(",").map((s) => s.trim()).filter(Boolean))].sort();
}
