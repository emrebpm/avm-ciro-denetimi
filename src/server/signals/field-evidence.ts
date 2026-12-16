import "server-only";
import type { ControlSignal, SignalCertainty } from "@/domain/signals/types";
import { toIstanbulDateString } from "@/lib/format";
import { loadEvidence } from "@/server/queries/field-evidence";
import type { SignalProvider } from "./index";

const WEAKER: Record<SignalCertainty, SignalCertainty> = { kesin: "guclu", guclu: "zayif", zayif: "zayif" };

/**
 * Telefondaki saha formundan gelen kanıtlar (SAH-1…SAH-5). Konum AVM'den 400 m'den uzaksa ya da alınamadıysa
 * bulgunun kesinliği bir kademe düşürülür: kanıt yerinde toplandığı gösterilemeyen bulgu tek başına kesin sayılmaz.
 */
export const fieldEvidenceProvider: SignalProvider = async (tx, { mallIds, from }) => {
  // Karne penceresi son kapanmış ayda biter; saha tespiti ise bugüne aittir. Bu ayın kayıtları da sayılır
  // (beyanı beklenen bir dönem yok, gözlem anında kesinleşir).
  const list = await loadEvidence(tx, { mallIds, from });
  const out: ControlSignal[] = [];
  for (const e of list) {
    // AVM koordinatı tanımlı değilse uzaklık bilinmez; bu denetçinin değil kurulumun eksiği, kesinlik düşürülmez.
    const located = e.lat != null && e.lon != null && (e.distance_m == null || e.distance_m <= 400);
    const day = toIstanbulDateString(new Date(e.captured_at));
    for (const f of e.findings) {
      const certainty = located ? f.certainty : WEAKER[f.certainty];
      out.push({
        source: "saha",
        code: f.code,
        title: f.title,
        mallId: e.mall_id,
        tenantId: e.tenant_id,
        unitId: e.unit_id,
        leaseId: e.lease_id,
        periodStart: day,
        periodEnd: day,
        certainty,
        severity: located ? f.severity : f.severity * 0.7,
        turnoverEffect: null,
        rentEffect: null,
        message: `${e.kindLabel} (${e.auditor ?? "denetçi"}, ${e.photos_received} fotoğraf${located ? "" : ", konum doğrulanamadı"}): ${f.message}`,
        href: `/saha-kanitlari/${e.id}`,
        action: certainty === "kesin" ? "tam_denetim" : certainty === "guclu" ? "yerinde_denetim" : "izle",
      });
    }
  }
  return out;
};
