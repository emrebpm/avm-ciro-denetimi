/** Sade panel turu (17.12.2026, parti 3): kira farkı hunisi, sade menü, risk düzeyi, açık kural adları, özet şeritleri. */
export const EN_SIMPLE: Record<string, string> = {
  // Kira farkı hunisi (Genel bakış)
  "Kira farkı: şüpheden faturaya": "Rent gap: from suspicion to invoice",
  "{a} – {b} · tahmini ek ciro kirası, KDV hariç · her aşama bir öncekinin içinde": "{a} – {b} · estimated additional turnover rent, excl. VAT · each stage sits inside the previous one",
  Şüpheli: "Suspected",
  Doğrulanan: "Verified",
  Faturalanan: "Invoiced",
  "{n} sözleşme-ay, {s} sözleşme · risk puanı 30 ve üstü": "{n} lease-months, {s} leases · risk score 30 or above",
  "{n} sözleşme-ay belgeyle kanıtlı · {u} vakası açılmamış": "{n} lease-months proven by documents · {u} without a case",
  "{n} sözleşme-ay belgeyle kanıtlı": "{n} lease-months proven by documents",
  "{n} vaka kararıyla tahakkuk defterine yazıldı": "Written to the accrual ledger by {n} case decisions",
  "Vaka kararıyla tahakkuk defterine yazılan fark": "Gap written to the accrual ledger by a case decision",
  "{n} kayıt onaylandı ya da ERP'ye aktarıldı": "{n} entries approved or sent to the ERP",
  "Onaylanan ya da ERP'ye aktarılan fark": "Gap approved or sent to the ERP",
  "Bir önceki aşamaya oranı": "Share of the previous stage",
  "Son analiz {d}: {n} bulgu, {k} mağazada kesin bulgu": "Last analysis {d}: {n} findings, definite findings in {k} stores",
  "geçen yılın aynı ayına göre ({v})": "vs the same month last year ({v})",
  "Vakası açılmamış kesin bulgu": "Definite finding without a case",
  "{u} mağaza · {n} mağaza-ay": "{u} stores · {n} store-months",
  // Sade menü (AVM yönetimi)
  "Tüm modüller": "All modules",
  "Veri toplama, risk analizi, denetim testleri, vaka ve raporlama ekranlarının hepsi": "All data collection, risk analysis, audit test, case and reporting screens",
  // Risk düzeyi ve kural adları
  "Risk puanı {n} / 100": "Risk score {n} / 100",
  "Ana bulgu": "Main finding",
  "+{n} kural": "+{n} rules",
  Filtreler: "Filters",
  "AVM'ler": "Malls",
  // Ciro kirası
  "Dönem özeti": "Period summary",
  "Faturalanacak fark (işaretli)": "Gap to invoice (signed)",
  "Onaylı · partide · ERP'de": "Approved · in batch · in ERP",
  "ERP'ye aktarılan": "Exported to ERP",
};
