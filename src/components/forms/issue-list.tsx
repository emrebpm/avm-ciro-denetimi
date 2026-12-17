"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { issueGroup, type ImportIssue, type IssueGroup } from "@/domain/import/sheets";

const fmt = (n: number) => n.toLocaleString("tr-TR");

const GROUPS: { key: IssueGroup; label: string }[] = [
  { key: "hata", label: "Hatalı" },
  { key: "tekrar", label: "Tekrar" },
  { key: "belirsiz", label: "Eşleşmesi belirsiz" },
  { key: "uyari", label: "Uyarı" },
];

/**
 * Aktarım önizlemesindeki hata ve uyarılar: üstteki düğmelerle yalnız hatalı, tekrar eden ya da eşleşmesi belirsiz
 * satırlar süzülür (GPT incelemesi). Her grup için sayı yazılır; boş grup gösterilmez. En çok 300 satır listelenir.
 */
export function IssueList({ issues, done, className }: { issues: ImportIssue[]; done: boolean; className?: string }) {
  const t = useT();
  const [group, setGroup] = useState<IssueGroup | "tum">("tum");
  if (!issues.length) return null;
  const errors = issues.filter((i) => !i.warning);
  const warnings = issues.filter((i) => i.warning);
  const counts = new Map<IssueGroup, number>();
  for (const i of issues) counts.set(issueGroup(i), (counts.get(issueGroup(i)) ?? 0) + 1);
  const chips = GROUPS.filter((g) => counts.get(g.key));
  // Hatalar önce, uyarılar sonra; seçili grup varsa yalnız o grup.
  // Yeni dosyada seçili grup yoksa süzgeç "Tümü"ne döner (boş liste gösterilmez).
  const active = group !== "tum" && counts.get(group) ? group : "tum";
  const list = [...errors, ...warnings].filter((i) => active === "tum" || issueGroup(i) === active);
  const chip = (active: boolean) =>
    cn(
      "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-medium transition-colors",
      active ? "border-brand-500 bg-brand-50 text-brand-700" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-hover-soft",
    );
  return (
    <div className={cn("rounded-[var(--radius-control)] border border-line", className)}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface-2 px-3 py-2">
        <p className="text-[12.5px] font-semibold">
          {errors.length ? t("{n} hata", { n: fmt(errors.length) }) : ""}
          {errors.length && warnings.length ? " · " : ""}
          {warnings.length ? t("{n} uyarı", { n: fmt(warnings.length) }) : ""}
          {errors.length && !done ? <span className="font-normal text-ink-3"> · {t("hatalı satırlar aktarılmaz")}</span> : null}
        </p>
        {chips.length > 1 ? (
          <div role="group" aria-label={t("Satırları süz")} className="flex flex-wrap gap-1.5 sm:ml-auto">
            <button type="button" aria-pressed={active === "tum"} onClick={() => setGroup("tum")} className={chip(active === "tum")}>
              {t("Tümü")} <span className="num text-ink-3">{fmt(issues.length)}</span>
            </button>
            {chips.map((g) => (
              <button key={g.key} type="button" aria-pressed={active === g.key} onClick={() => setGroup(g.key)} className={chip(active === g.key)}>
                {t(g.label)} <span className={cn("num", g.key === "hata" ? "text-critical" : "text-ink-3")}>{fmt(counts.get(g.key) ?? 0)}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <ul className="max-h-72 divide-y divide-line overflow-y-auto text-[12.5px]" aria-live="polite">
        {list.slice(0, 300).map((i, k) => (
          <li key={k} className="flex gap-3 px-3 py-1.5">
            <span className="w-36 shrink-0 text-ink-3">
              {t(i.sheet)} · {t("satır")} {i.row}
            </span>
            <span className={i.warning ? "text-warn" : "text-ink"}>{i.message}</span>
          </li>
        ))}
        {list.length > 300 ? <li className="px-3 py-1.5 text-ink-3">{t("İlk 300 satır gösteriliyor; tümü için dosyayı bölerek yükleyin.")}</li> : null}
      </ul>
    </div>
  );
}
