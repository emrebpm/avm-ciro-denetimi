import { cn } from "@/lib/utils";
import { RULE_CATALOG } from "@/domain/rules/catalog";
import { Tx } from "@/components/ui/tx";

const RULE_NAMES = new Map(RULE_CATALOG.map((r) => [r.code, r.name]));
const RULES = new Map(RULE_CATALOG.map((r) => [r.code, r]));
const CERTAINTY_RANK = { kesin: 0, guclu: 1, zayif: 2 } as const;

/** Önem sırası: önce belgeye dayalı (kesin) kurallar, sonra ağırlığı büyük olan; eşitlikte kod sırası. */
export function rankCodes(codes: string[]): string[] {
  const rank = (c: string) => CERTAINTY_RANK[RULES.get(c)?.certainty ?? "zayif"] ?? 2;
  return [...codes].sort((a, b) => rank(a) - rank(b) || (RULES.get(b)?.weight ?? 0) - (RULES.get(a)?.weight ?? 0) || a.localeCompare(b));
}

/**
 * Kart ve özet satırlarında kod yerine en önemli kuralın açık adı; kalanlar "+N kural". Tüm kodlar ve adları üstüne
 * gelince (title) ve ekran okuyucuda okunur.
 */
export function RuleNames({ codes, className }: { codes: string[]; className?: string }) {
  if (!codes.length) return <span className="text-[12.5px] text-ink-3">—</span>;
  const ranked = rankCodes(codes);
  const [top, ...rest] = ranked;
  return (
    <span className={cn("flex min-w-0 items-baseline gap-1.5 text-[12.5px]", className)} title={ranked.map((c) => `${c} · ${RULE_NAMES.get(c) ?? ""}`).join("\n")}>
      <span className="min-w-0 truncate text-ink-2">
        <Tx>{RULE_NAMES.get(top) ?? top}</Tx>
      </span>
      {rest.length ? (
        <span className="shrink-0 whitespace-nowrap text-ink-3">
          <Tx vars={{ n: rest.length }}>{"+{n} kural"}</Tx>
        </span>
      ) : null}
    </span>
  );
}

/** Kural kodları: eş aralıklı küçük etiketler; üstüne gelince kuralın adı görünür. */
export function RuleCodes({ codes, className }: { codes: string[]; className?: string }) {
  if (!codes.length) return <span className="text-[12.5px] text-ink-3">—</span>;
  return (
    <span className={cn("flex flex-wrap gap-1", className)}>
      {codes.map((c) => (
        <span key={c} title={RULE_NAMES.get(c)} className="code rounded-[3px] bg-hover px-1.5 py-px text-[11px] leading-[16px] text-ink-2">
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
