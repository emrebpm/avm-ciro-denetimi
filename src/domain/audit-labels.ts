/**
 * Denetim izi kayıtlarının okunur hâli: işlem kodu, kayıt türü ve önce/sonra alanları Türkçe etiketle.
 * Ham kayıt (JSON) değişmez; ekranda ve CSV'de bu etiketler kullanılır.
 */

export const ACTION_LABELS: Record<string, string> = {
  "analiz.calistir": "Analiz çalıştırıldı",
  "api_anahtari.iptal": "API anahtarı iptal edildi",
  "api_anahtari.olustur": "API anahtarı oluşturuldu",
  "avm.konum": "AVM konumu girildi",
  "belge.pos_gun_sonu": "POS gün sonu girildi",
  "belge.z_raporu": "Z raporu girildi",
  "beyan.gonder": "Beyan gönderildi",
  "bildirim.calistir": "Bildirim gönderimi çalıştı",
  "denetim_izi.disa_aktar": "Denetim izi dışa aktarıldı",
  "destek.ac": "Destek talebi açıldı",
  "destek.guncelle": "Destek talebi güncellendi",
  "destek.ic_not": "Destek talebine iç not eklendi",
  "destek.kapat": "Destek talebi kapatıldı",
  "destek.yanit": "Destek talebine yazıldı",
  "destek.yeniden_ac": "Destek talebi yeniden açıldı",
  "dis_veri.endeks": "Endeks verisi güncellendi",
  "dis_veri.takvim": "Takvim güncellendi",
  "duzeltme.onayla": "Beyan düzeltmesi onaylandı",
  "duzeltme.reddet": "Beyan düzeltmesi reddedildi",
  "duzeltme.talep": "Beyan düzeltmesi istendi",
  "entegrasyon.simulasyon": "Entegrasyon denemesi",
  "erp.parti_hazirla": "ERP partisi hazırlandı",
  "excel.onayla": "Excel yüklemesi onaylandı",
  "excel.reddet": "Excel yüklemesi iptal edildi",
  "excel.yukle": "Excel yüklendi",
  "hukuk.dosya_ac": "Hukuki dosya açıldı",
  "hukuk.metin": "İhtarname metni hazırlandı",
  "kullanici.bildirim": "Bildirim tercihi değişti",
  "kullanici.magaza_ata": "Kullanıcıya mağaza atandı",
  "kullanici.olustur": "Kullanıcı oluşturuldu",
  "kullanici.sifre_sifirla": "Geçici şifre verildi",
  "kural.guncelle": "Kural eşiği güncellendi",
  "liste.disa_aktar": "Liste Excel'e aktarıldı",
  "mutabakat.banka_ekstresi": "Banka ekstresi yüklendi",
  "mutabakat.belge_ekle": "Mutabakat belgesi eklendi",
  "mutabakat.belge_sil": "Mutabakat belgesi silindi",
  "mutabakat.fis_dokumu": "Fiş dökümü yüklendi",
  "mutabakat.sozlesme_ayari": "Ciro tanımı ayarı değişti",
  "mutabakat.tahakkuk": "Mutabakat farkı tahakkuka aktarıldı",
  "omnikanal.kaydet": "Omnikanal satış girildi",
  "oturum.ac": "Oturum açıldı",
  "oturum.basarisiz": "Başarısız giriş",
  "oturum.cikis": "Oturum kapandı",
  "oturum.giris": "Oturum açıldı",
  "oturum.kapat": "Oturum kapandı",
  "plan.ayar": "Denetim planı ayarı değişti",
  "plan.kalem": "Plan kalemi değişti",
  "plan.kalem_basla": "Plan kalemi başlatıldı",
  "plan.onay": "Denetim planı onaylandı",
  "plan.taslaga_don": "Plan taslağa döndü",
  "saha.gizli_musteri": "Gizli müşteri kaydı",
  "saha.gorusme": "Saha görüşmesi kaydı",
  "saha.tam_gun_gozlem": "Tam gün gözlem kaydı",
  "sifre.degistir": "Şifre değiştirildi",
  "sihirbaz.belge": "Sihirbaz belgesi indirildi",
  "sihirbaz.duzeltme_iste": "E-posta taslağı düzeltmeye gönderildi",
  "sihirbaz.eposta_onay": "E-posta taslağı onaylandı ve gönderildi",
  "sihirbaz.onaya_sun": "E-posta taslağı onaya sunuldu",
  "sihirbaz.otomatik_baslat": "AI ile denetim koşusu başlatıldı",
  "sihirbaz.otomatik_bitir": "AI ile denetim koşusu bitti",
  "sihirbaz.otomatik_durdur": "AI ile denetim koşusu durduruldu",
  "sihirbaz.taslak_duzenle": "E-posta taslağı düzenlendi",
  "sihirbaz.taslak_iptal": "E-posta taslağı iptal edildi",
  "sihirbaz.taslak_olustur": "E-posta taslağı hazırlandı",
  "sihirbaz.taslak_yeniden_ac": "E-posta taslağı yeniden açıldı",
  "sozlesme.ceza_maddesi": "Geç beyan cezası maddesi değişti",
  "sozlesme.kanal_tanimi": "Kanal bazlı ciro tanımı değişti",
  "sozlesme.kosul_ekle": "Sözleşme koşulu eklendi",
  "tahakkuk.erp_aktar": "Tahakkuk ERP'ye aktarıldı",
  "tahakkuk.onayla": "Tahakkuk onaylandı",
  "tahakkuk.reddet": "Tahakkuk reddedildi",
  "tahakkuk.ters_kayit": "Tahakkuk ters kayıtla kapatıldı",
  "tahakkuk.yeniden_hesapla": "Tahakkuk yeniden hesaplandı",
  "talep.yanitla": "Belge talebi yanıtlandı",
  "vaka.ac": "Vaka açıldı",
  "vaka.ata": "Vaka atandı",
  "vaka.belge_iste": "Kiracıdan belge istendi",
  "vaka.karar": "Vaka karara bağlandı",
  "vaka.yeniden_ac": "Vaka yeniden açıldı",
  "vaka.yerinde_denetim": "Yerinde denetim girildi",
  "veri.aktar": "Excel ile veri aktarıldı",
  "veri.kanit_aktar": "Z raporu ve POS gün sonu toplu aktarıldı",
};

export const PREFIX_LABELS: Record<string, string> = {
  analiz: "Analiz",
  api_anahtari: "API anahtarı",
  avm: "AVM",
  belge: "Belge",
  beyan: "Beyan",
  bildirim: "Bildirim",
  denetim_izi: "Denetim izi",
  destek: "Destek",
  dis_veri: "Dış veri",
  duzeltme: "Düzeltme",
  entegrasyon: "Entegrasyon",
  erp: "ERP",
  excel: "Excel",
  hukuk: "Hukuki takip",
  kullanici: "Kullanıcı",
  kural: "Kural",
  liste: "Liste dökümü",
  mutabakat: "Ciro yeniden hesaplama",
  omnikanal: "Omnikanal",
  oturum: "Oturum",
  plan: "Denetim planı",
  saha: "Saha",
  sifre: "Şifre",
  sihirbaz: "Denetim sihirbazı",
  sozlesme: "Sözleşme",
  tahakkuk: "Tahakkuk",
  talep: "Belge talebi",
  vaka: "Vaka",
  veri: "Veri aktarımı",
};

export const ENTITY_LABELS: Record<string, string> = {
  accruals: "Tahakkuk",
  ai_drafts: "E-posta taslağı",
  ai_runs: "AI denetim koşusu",
  analysis_runs: "Analiz",
  api_keys: "API anahtarı",
  audit_documents: "Mutabakat belgesi",
  audit_log: "Denetim izi",
  audit_plans: "Denetim planı",
  audit_plan_items: "Plan kalemi",
  bank_lines: "Banka ekstresi",
  cases: "Vaka",
  channel_sales: "Omnikanal satış",
  correction_requests: "Düzeltme talebi",
  support_tickets: "Destek talebi",
  declarations: "Beyan",
  document_requests: "Belge talebi",
  erp_batches: "ERP partisi",
  evidence: "Belge",
  excel: "Excel dökümü",
  field_tests: "Saha testi",
  ingest_batches: "Yükleme",
  leases: "Sözleşme",
  legal_files: "Hukuki dosya",
  malls: "AVM",
  rules: "Kural",
  sessions: "Oturum",
  users: "Kullanıcı",
};

const KEY_LABELS: Record<string, string> = {
  adet: "Adet",
  aktarimNo: "Aktarım no",
  aylar: "Ay sayısı",
  bulgu: "Bulgu",
  dosya: "Dosya",
  donem: "Dönem",
  durum: "Durum",
  ekler: "Ekler",
  eksik: "Bekleyen",
  esik: "Eşik",
  filtre: "Filtre",
  gecerli: "Geçerli satır",
  hata: "Hatalı satır",
  ilkAy: "İlk ay",
  islenen: "İşlenen",
  karar: "Karar",
  kalem: "Kalem",
  magaza: "Mağaza",
  neden: "Neden",
  not: "Not",
  reddedilen: "Reddedilen",
  satir: "Satır",
  sureMs: "Süre (ms)",
  toplam: "Toplam",
  tur: "Tür",
  tutar: "Tutar",
  ekKira: "Ek kira",
  ekCiro: "Ek ciro",
  agirlik: "Ağırlık",
  aktif: "Etkin",
  kategori: "Konu türü",
  oncelik: "Öncelik",
  konu: "Konu",
  ek: "Ek dosya",
  sonuc: "Sonuç",
  sorumlu: "Sorumlu",
  degerlendirme: "Değerlendirme",
};

const VALUE_LABELS: Record<string, string> = {
  kismen: "kısmen yanıtlandı",
  yanitlandi: "yanıtlandı",
  beklemede: "bekliyor",
  kapandi: "kapandı",
  aylik: "aylık",
  yil_sonu: "yıl sonu",
  denetim_farki: "denetim farkı",
  duzeltme: "düzeltme",
  dogrulandi: "fark doğrulandı",
  kismen_dogrulandi: "kısmen doğrulandı",
  dogrulanmadi: "fark doğrulanmadı",
  onaylandi: "onaylandı",
  aktarildi: "ERP'ye aktarıldı",
  taslak: "taslak",
  iptal: "iptal",
};

/** Ayrıntıda gösterilmeyen (çok büyük ya da teknik) alanlar; ham kayıtta ve CSV'de kalır. */
const HIDDEN = new Set(["testler", "regresyon", "artikQ05", "artikQ95", "aylikMAPE", "aylikMedyanAPE", "aralikKapsamasi", "bastirilanBulgu", "sha256", "hash"]);

export function actionLabel(action: string): string {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  const [prefix, rest] = action.split(".");
  const p = PREFIX_LABELS[prefix] ?? prefix;
  return rest ? `${p} · ${rest.replace(/_/g, " ")}` : p;
}

export const entityLabel = (e: string) => ENTITY_LABELS[e] ?? e.replace(/_/g, " ");

function keyLabel(k: string): string {
  if (KEY_LABELS[k]) return KEY_LABELS[k];
  const words = k.replace(/([a-zçğıöşü])([A-ZÇĞİÖŞÜ])/g, "$1 $2").replace(/_/g, " ").toLocaleLowerCase("tr-TR");
  return words.charAt(0).toLocaleUpperCase("tr-TR") + words.slice(1);
}

const nf = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

function valueText(k: string, v: unknown): string {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "evet" : "hayır";
  if (typeof v === "number") return /toplam|tutar|kira|ciro/i.test(k) ? `${nf.format(v)}\u00a0₺` : nf.format(v);
  if (typeof v === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return `${v.slice(8, 10)}.${v.slice(5, 7)}.${v.slice(0, 4)}`;
    const t = VALUE_LABELS[v] ?? v;
    return t.length > 120 ? `${t.slice(0, 120)}…` : t;
  }
  if (Array.isArray(v)) {
    if (!v.length) return "—";
    if (v.every((x) => typeof x !== "object" || x == null)) {
      const s = v.map((x) => valueText(k, x)).join(", ");
      return s.length > 160 ? `${s.slice(0, 160)}… (${v.length})` : s;
    }
    const names = v.map((x) => (x && typeof x === "object" ? ((x as Record<string, unknown>).dosya ?? (x as Record<string, unknown>).ad ?? (x as Record<string, unknown>).name) : null)).filter(Boolean);
    return names.length ? `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` +${names.length - 3}` : ""}` : `${v.length} kayıt`;
  }
  if (typeof v === "object") return `${Object.keys(v as object).length} alan`;
  return String(v);
}

export type AuditLine = { label: string; before?: string; value: string };

/** Önce/sonra alanlarından okunur satırlar: değişen alanlar "önce → sonra", yalnız sonrası olanlar değer olarak. */
export function describeAudit(before: unknown, after: unknown, limit = 6): { lines: AuditLine[]; more: number } {
  const b = before && typeof before === "object" && !Array.isArray(before) ? (before as Record<string, unknown>) : null;
  const a = after && typeof after === "object" && !Array.isArray(after) ? (after as Record<string, unknown>) : null;
  const lines: AuditLine[] = [];
  if (!b && !a) {
    if (before != null) lines.push({ label: "Önce", value: valueText("", before) });
    if (after != null) lines.push({ label: "Sonra", value: valueText("", after) });
    return { lines, more: 0 };
  }
  const keys = [...new Set([...Object.keys(b ?? {}), ...Object.keys(a ?? {})])].filter((k) => !HIDDEN.has(k));
  for (const k of keys) {
    const bv = b?.[k];
    const av = a?.[k];
    if (b && a && k in b && k in a) {
      if (JSON.stringify(bv) === JSON.stringify(av)) continue;
      lines.push({ label: keyLabel(k), before: valueText(k, bv), value: valueText(k, av) });
    } else if (a && k in a) lines.push({ label: keyLabel(k), value: valueText(k, av) });
    else lines.push({ label: keyLabel(k), before: valueText(k, bv), value: "silindi" });
  }
  return { lines: lines.slice(0, limit), more: Math.max(0, lines.length - limit) };
}
