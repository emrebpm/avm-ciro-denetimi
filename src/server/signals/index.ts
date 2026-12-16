import "server-only";
import type { Tx } from "@/db/scoped";
import type { ControlSignal } from "@/domain/signals/types";
import { findingsProvider } from "./findings";
import { fieldProvider, statTestsProvider } from "./audit";
import { omnichannelProvider } from "./omnichannel";
import { fieldEvidenceProvider } from "./field-evidence";

export type SignalQuery = { orgId: number; mallIds: number[]; from: string; to: string };

/** Bir modülün kontrol sonuçlarını ortak sinyal biçiminde döndürür (kapsam RLS ile zaten daraltılmıştır). */
export type SignalProvider = (tx: Tx, q: SignalQuery) => Promise<ControlSignal[]>;

/**
 * Kiracı karnesine akan tüm kontrol modülleri. Yeni modül: bu klasöre bir sağlayıcı dosyası ekleyip
 * aşağıdaki listeye bir satır eklemek yeterlidir.
 */
export const SIGNAL_PROVIDERS: { key: string; provider: SignalProvider }[] = [
  { key: "kural", provider: findingsProvider },
  { key: "istatistik", provider: statTestsProvider },
  { key: "saha", provider: fieldProvider },
  { key: "omnikanal", provider: omnichannelProvider },
  { key: "saha_kanit", provider: fieldEvidenceProvider },
];

/**
 * Tüm sağlayıcıların sinyalleri. Sağlayıcılar aynı veritabanı işleminde sırayla çalışır;
 * bir sorgu hatası işlemi iptal ettiği için hata yukarı taşınır (sayfanın hata sınırı gösterir).
 */
export async function collectSignals(tx: Tx, q: SignalQuery): Promise<ControlSignal[]> {
  const out: ControlSignal[] = [];
  for (const { provider } of SIGNAL_PROVIDERS) out.push(...(await provider(tx, q)));
  return out;
}
