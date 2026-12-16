import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getSelectedMallIds } from "@/server/context";
import { buildWorkbook, xlsxResponse, type SheetColumn } from "@/server/excel";
import { getAuditDesk } from "@/server/queries/audit-desk";
import { getCases } from "@/server/queries/cases";
import { getUnitList } from "@/server/queries/units";
import { CASE_DECISION_LABELS, CASE_ORIGIN_LABELS, CASE_STATUS_LABELS, type CaseDecision, type CaseStatus } from "@/domain/labels";
import { formatDate, formatMonth, toIstanbulDateString } from "@/lib/format";
import { diffDays, todayIstanbul } from "@/lib/dates";
import { audit } from "@/server/audit";
import { withScope } from "@/db/scoped";

/**
 * Liste ekranlarının Excel dökümü (denetim masası, vakalar, mağazalar): ekrandaki süzgeçlerle aynı satırlar.
 * Dışa aktarım denetim izine yazılır.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ liste: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new Response("Oturum gerekli", { status: 401 });
  const liste = (await ctx.params).liste;
  const sp = req.nextUrl.searchParams;
  const { ids } = await getSelectedMallIds(user);
  const today = todayIstanbul();
  let name: string;
  let title: string;
  let columns: SheetColumn[];
  let data: Record<string, unknown>[];

  if (liste === "denetim") {
    if (!can(user.role, "denetim.gor")) return new Response("Yetkisiz", { status: 403 });
    const d = await getAuditDesk(user, ids, { month: sp.get("ay") ?? undefined, level: sp.get("duzey") ?? undefined, sample: sp.get("orneklem") === "1", q: sp.get("q") ?? undefined });
    if (!d) return new Response("Henüz analiz yok", { status: 404 });
    name = `denetim-masasi-${d.month.slice(0, 7)}`;
    title = `Denetim masası · ${formatMonth(d.month)} · oluşturma ${formatDate(today)}`;
    columns = [
      { header: "Marka", key: "brand", width: 24 },
      { header: "Birim", key: "unit_code", width: 10 },
      { header: "AVM", key: "mall", width: 18 },
      { header: "Kategori", key: "category", width: 20 },
      { header: "Risk puanı", key: "probability", format: "int", width: 11 },
      { header: "Kesin bulgu", key: "certain", width: 11 },
      { header: "Kurallar", key: "rules", width: 26 },
      { header: "Beyan (net)", key: "declared", format: "tl", width: 16 },
      { header: "Tahmini eksik ciro", key: "est_turnover_gap", format: "tl", width: 18 },
      { header: "Tahmini kira etkisi", key: "est_rent_loss", format: "tl", width: 18 },
      { header: "Rastgele örneklem", key: "sample", width: 12 },
      { header: "Vaka", key: "case", width: 14 },
    ];
    data = d.list.map((r) => ({
      ...r,
      probability: Math.round(r.probability),
      certain: r.has_certain ? "Evet" : "",
      rules: [...new Set((r.explanation ?? []).map((c) => c.ruleCode))].join(", "),
      sample: r.in_random_sample ? "Evet" : "",
      case: r.case_id ? `#${r.case_id} ${CASE_STATUS_LABELS[r.case_status as CaseStatus] ?? r.case_status ?? ""}` : "",
    }));
  } else if (liste === "vakalar") {
    if (!can(user.role, "denetim.gor")) return new Response("Yetkisiz", { status: 403 });
    const durum = sp.get("durum") ?? "acik";
    const { list } = await getCases(user, ids, durum);
    const ay = sp.get("ay");
    const sorumlu = sp.get("sorumlu");
    const rows = list.filter((c) => (!ay || c.month === ay) && (!sorumlu || (sorumlu === "ben" ? c.assigned_to === user.id : sorumlu === "yok" ? c.assigned_to == null : String(c.assigned_to) === sorumlu)));
    name = `vakalar-${durum}`;
    title = `Vakalar · ${durum === "acik" ? "açık" : durum === "kapandi" ? "kapanan" : "tümü"} · oluşturma ${formatDate(today)}`;
    columns = [
      { header: "Vaka", key: "id", format: "int", width: 8 },
      { header: "Marka", key: "brand", width: 22 },
      { header: "Birim", key: "unit_code", width: 10 },
      { header: "AVM", key: "mall", width: 18 },
      { header: "Ay", key: "monthLabel", width: 14 },
      { header: "Durum", key: "statusLabel", width: 16 },
      { header: "Kaynak", key: "originLabel", width: 18 },
      { header: "Sorumlu", key: "assignee", width: 18 },
      { header: "Risk", key: "risk", format: "int", width: 8 },
      { header: "Tahmini kira kaybı", key: "est_rent_loss", format: "tl", width: 18 },
      { header: "Bekleyen talep", key: "pending_docs", format: "int", width: 12 },
      { header: "Talep son günü", key: "next_due", format: "date", width: 14 },
      { header: "Sonuç", key: "decisionLabel", width: 20 },
      { header: "Ek kira", key: "additional_rent", format: "tl", width: 16 },
      { header: "Açılış", key: "opened", format: "date", width: 12 },
      { header: "Gün", key: "age", format: "int", width: 8 },
    ];
    data = rows.map((c) => {
      const opened = toIstanbulDateString(new Date(c.opened_at));
      return {
        ...c,
        monthLabel: formatMonth(c.month),
        statusLabel: CASE_STATUS_LABELS[c.status as CaseStatus] ?? c.status,
        originLabel: CASE_ORIGIN_LABELS[c.origin as keyof typeof CASE_ORIGIN_LABELS] ?? c.origin,
        risk: c.risk_probability == null ? null : Math.round(c.risk_probability),
        decisionLabel: c.decision ? CASE_DECISION_LABELS[c.decision as CaseDecision] : "",
        opened,
        age: Math.max(0, diffDays(c.closed_at ? toIstanbulDateString(new Date(c.closed_at)) : today, opened)),
      };
    });
  } else if (liste === "magazalar") {
    if (!can(user.role, "magaza.gor")) return new Response("Yetkisiz", { status: 403 });
    const { month, list: all } = await getUnitList(user, ids, sp.get("q") ?? undefined);
    const cat = sp.get("kategori");
    const floor = sp.get("kat");
    const risk = sp.get("risk");
    const list = all.filter(
      (r) =>
        (!cat || r.category === cat) &&
        (!floor || String(r.floor) === floor) &&
        (!risk || (risk === "inceleme" ? (r.probability ?? 0) >= 30 : risk === "beyan_yok" ? !!r.brand && r.net == null : true)),
    );
    name = `magazalar-${month.slice(0, 7)}`;
    title = `Mağazalar · ${formatMonth(month)} beyanları · oluşturma ${formatDate(today)}`;
    columns = [
      { header: "Marka", key: "brand", width: 22 },
      { header: "Kiracı", key: "tenant", width: 30 },
      { header: "Birim", key: "unit_code", width: 10 },
      { header: "AVM", key: "mall", width: 18 },
      { header: "Kategori", key: "category", width: 20 },
      { header: "Kat", key: "floor", format: "int", width: 6 },
      { header: "Net m²", key: "net_m2", format: "int", width: 9 },
      { header: "Net ciro", key: "net", format: "tl", width: 16 },
      { header: "Geçen yıl", key: "net_ly", format: "tl", width: 16 },
      { header: "m² verimi", key: "per_m2", format: "tl", width: 12 },
      { header: "Risk puanı", key: "risk", format: "int", width: 11 },
      { header: "Belge kapsamı", key: "evidence_share", format: "pct", width: 13 },
      { header: "Sözleşme bitişi", key: "lease_end", format: "date", width: 14 },
    ];
    data = list.map((u) => ({ ...u, brand: u.brand ?? "Boş birim", risk: u.probability == null ? null : Math.round(u.probability) }));
  } else return new Response("Bilinmeyen liste", { status: 404 });

  await withScope(user.scope, (tx) => audit(tx, user, { action: "liste.disa_aktar", entity: "excel", entityId: liste, after: { liste, satir: data.length, filtre: Object.fromEntries(sp) } }));
  const buf = await buildWorkbook([{ name: "Liste", title, columns, rows: data }]);
  return xlsxResponse(buf, `${name}-${today}.xlsx`);
}
