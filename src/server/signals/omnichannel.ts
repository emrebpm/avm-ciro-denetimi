import "server-only";
import { CHANNEL_INFO } from "@/domain/omnichannel";
import type { ControlSignal } from "@/domain/signals/types";
import { loadChannelMonths } from "@/server/queries/omnichannel";
import type { SignalProvider } from "./index";

const tl = (v: number) => `${Math.round(v).toLocaleString("tr-TR")}\u00a0₺`;

/** Omnikanal: sözleşmeye göre ciroya dahil olduğu hâlde beyan dışında kalan kanal satışı (OMN-1). */
export const omnichannelProvider: SignalProvider = async (tx, { mallIds, from, to }) => {
  const months = await loadChannelMonths(tx, { mallIds, from, to });
  return months
    .filter((m) => m.rec.underDeclared > 0)
    .map((m): ControlSignal => {
      const missing = m.rec.lines.filter((l) => l.status === "eksik");
      return {
        source: "omnikanal",
        code: "OMN-1",
        title: "Ciroya dahil kanal satışı beyan dışında",
        mallId: m.mallId,
        tenantId: m.tenantId,
        unitId: m.unitId,
        leaseId: m.leaseId,
        periodStart: m.month,
        periodEnd: m.month,
        certainty: "kesin",
        severity: Math.min(1, Math.max(0.25, (m.rec.underDeclared / Math.max(1, m.declared ?? 1)) * 8)),
        turnoverEffect: m.rec.underDeclared,
        rentEffect: m.rentEffect,
        message: missing.map((l) => `${CHANNEL_INFO[l.channel].short} ${tl(l.net)} ${CHANNEL_INFO[l.channel].kind === "iade" ? "beyandan düşülmüş (sözleşme izin vermiyor)" : "beyana eklenmemiş"}`).join("; "),
        href: `/omnikanal/${m.leaseId}`,
        action: "belge_iste",
      };
    });
};
