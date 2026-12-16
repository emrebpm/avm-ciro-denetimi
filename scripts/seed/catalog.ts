/**
 * Demo verisinin sabitleri. Tüm AVM, kiracı ve marka adları kurgusaldır.
 * Senaryolar (sc alanı) gerçek hayatta görülen eksik beyan örüntülerini taklit eder ve
 * kural motorunun her MVP kuralını en az bir kez tetikleyecek şekilde kurgulanmıştır.
 */

export type CategorySpec = {
  code: string;
  name: string;
  aydCode: string;
  cpiCode: string;
  m2Sales: number; // Ocak 2025, aylık m² başına net ciro (TL, KDV hariç)
  cash: number;
  other: number;
  refund: number;
  discount: number;
  vat: number;
  basket: number; // Ocak 2025 ortalama sepet (TL, KDV hariç)
  inflation: number; // yıllık kategori fiyat artışı
  elasticity: number; // ziyaretçi esnekliği
  season: number[]; // 12 ay
};

const flat = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];

export const CATEGORIES: CategorySpec[] = [
  { code: "giyim", name: "Giyim", aydCode: "giyim", cpiCode: "tufe_giyim", m2Sales: 12000, cash: 0.14, other: 0.02, refund: 0.045, discount: 0.08, vat: 0.1, basket: 1250, inflation: 0.16, elasticity: 0.85, season: [0.95, 0.75, 0.9, 1, 1.05, 1, 1.05, 0.95, 1, 1, 1.1, 1.25] },
  { code: "ayakkabi", name: "Ayakkabı ve Çanta", aydCode: "giyim", cpiCode: "tufe_giyim", m2Sales: 11000, cash: 0.13, other: 0.02, refund: 0.04, discount: 0.07, vat: 0.1, basket: 1600, inflation: 0.16, elasticity: 0.85, season: [0.95, 0.8, 0.95, 1.05, 1.05, 1, 1, 0.95, 1.1, 1, 1.05, 1.15] },
  { code: "spor", name: "Spor Giyim ve Ekipman", aydCode: "giyim", cpiCode: "tufe_giyim", m2Sales: 11500, cash: 0.1, other: 0.02, refund: 0.04, discount: 0.07, vat: 0.15, basket: 1900, inflation: 0.2, elasticity: 0.85, season: [1.05, 0.85, 0.95, 1, 1.05, 1.05, 1, 0.95, 1.05, 0.95, 1.05, 1.2] },
  { code: "yeme_icme", name: "Yeme-İçme", aydCode: "yeme_icme", cpiCode: "tufe_lokanta", m2Sales: 19000, cash: 0.28, other: 0.12, refund: 0.003, discount: 0.02, vat: 0.1, basket: 420, inflation: 0.38, elasticity: 0.95, season: [0.95, 0.92, 0.98, 1, 1.02, 1.05, 1.08, 1.08, 0.98, 0.98, 1, 1.05] },
  { code: "market", name: "Market", aydCode: "gida", cpiCode: "tufe_gida", m2Sales: 13000, cash: 0.24, other: 0.06, refund: 0.01, discount: 0.03, vat: 0.06, basket: 520, inflation: 0.31, elasticity: 0.6, season: flat },
  { code: "elektronik", name: "Elektronik", aydCode: "elektronik", cpiCode: "tufe_ev", m2Sales: 26000, cash: 0.05, other: 0.01, refund: 0.02, discount: 0.05, vat: 0.2, basket: 4800, inflation: 0.24, elasticity: 0.75, season: [0.95, 0.85, 0.95, 0.95, 1, 0.95, 0.95, 0.95, 1, 0.95, 1.35, 1.2] },
  { code: "kozmetik", name: "Kozmetik ve Kişisel Bakım", aydCode: "kozmetik", cpiCode: "tufe_genel", m2Sales: 17000, cash: 0.1, other: 0.02, refund: 0.015, discount: 0.06, vat: 0.2, basket: 650, inflation: 0.32, elasticity: 0.8, season: [0.9, 1.1, 0.95, 0.95, 1.15, 0.95, 0.95, 0.95, 0.95, 0.95, 1.05, 1.25] },
  { code: "aksesuar", name: "Saat, Takı ve Aksesuar", aydCode: "diger", cpiCode: "tufe_genel", m2Sales: 20000, cash: 0.12, other: 0.01, refund: 0.02, discount: 0.04, vat: 0.2, basket: 2100, inflation: 0.3, elasticity: 0.75, season: [0.9, 1.15, 0.95, 0.95, 1.15, 0.95, 0.95, 0.95, 0.95, 0.95, 1, 1.3] },
  { code: "ev", name: "Ev ve Dekorasyon", aydCode: "ev", cpiCode: "tufe_ev", m2Sales: 7000, cash: 0.08, other: 0.01, refund: 0.03, discount: 0.06, vat: 0.2, basket: 1450, inflation: 0.26, elasticity: 0.7, season: [0.95, 0.9, 1.05, 1.05, 1.05, 1, 0.95, 0.95, 1, 1, 1.05, 1.1] },
  { code: "cocuk", name: "Çocuk ve Oyuncak", aydCode: "diger", cpiCode: "tufe_genel", m2Sales: 9000, cash: 0.12, other: 0.02, refund: 0.03, discount: 0.06, vat: 0.15, basket: 850, inflation: 0.28, elasticity: 0.8, season: [0.9, 0.85, 0.95, 1.1, 1, 0.95, 0.95, 1, 1.2, 0.95, 1, 1.2] },
  { code: "eglence", name: "Eğlence ve Sinema", aydCode: "eglence", cpiCode: "tufe_eglence", m2Sales: 4500, cash: 0.18, other: 0.03, refund: 0.005, discount: 0.03, vat: 0.1, basket: 380, inflation: 0.36, elasticity: 0.7, season: [1.1, 1.05, 0.95, 0.95, 0.9, 1, 1.1, 1.1, 0.85, 0.9, 0.95, 1.1] },
  { code: "hizmet", name: "Optik ve Hizmet", aydCode: "diger", cpiCode: "tufe_genel", m2Sales: 8500, cash: 0.09, other: 0.01, refund: 0.01, discount: 0.04, vat: 0.2, basket: 1700, inflation: 0.33, elasticity: 0.6, season: flat },
  { code: "kitap", name: "Kitap, Kırtasiye ve Hobi", aydCode: "diger", cpiCode: "tufe_genel", m2Sales: 6500, cash: 0.12, other: 0.02, refund: 0.01, discount: 0.04, vat: 0.05, basket: 480, inflation: 0.3, elasticity: 0.75, season: [0.95, 0.9, 0.95, 0.95, 0.95, 0.9, 0.9, 1.05, 1.35, 0.95, 0.95, 1.1] },
];

export type MallSpec = {
  code: string;
  name: string;
  city: string;
  district: string;
  region: "istanbul" | "anadolu";
  gla: number;
  gates: string[];
  baseFootfall: number;
  cityFactor: number;
  parkingShare: number;
  climate: { tMin: number; tMax: number; rainWinter: number; rainSummer: number };
};

export const MALLS: MallSpec[] = [
  { code: "LAL", name: "Lalezar AVM", city: "İstanbul", district: "Ataşehir", region: "istanbul", gla: 62000, gates: ["Ana Giriş", "Otopark", "Metro Bağlantısı"], baseFootfall: 36000, cityFactor: 1.15, parkingShare: 0.11, climate: { tMin: 6, tMax: 28, rainWinter: 0.42, rainSummer: 0.1 } },
  { code: "DEF", name: "Defne AVM", city: "İzmir", district: "Bornova", region: "anadolu", gla: 38000, gates: ["Ana Giriş", "Otopark"], baseFootfall: 21000, cityFactor: 0.9, parkingShare: 0.15, climate: { tMin: 9, tMax: 33, rainWinter: 0.32, rainSummer: 0.03 } },
];

export type Scenario =
  | "nakit_eksik" // S1: nakit satışların bir kısmı beyan dışı (R08, R09)
  | "pos_alti" // S2: beyan banka POS kart tutarının altında (R01)
  | "z_eksik" // S3: Z numarası boşlukları ve Z'nin altında beyan (R04, R02)
  | "donem_farki" // S4: aylık beyan düşük, 3 aylık beyan gerçeği gösteriyor (R24)
  | "yillik_fark" // S14: 2025 yıllık (YMM) beyanı aylıkların toplamından yüksek (R24)
  | "okc_disi_pos" // S5: ÖKC dışı POS (R03)
  | "sifir_gun" // S6: faal mağaza Kasım 2026 aylık beyanını vermedi (R07)
  | "iade_yuksek" // S7: hayali iadeler (R14)
  | "dusuk_verim" // S8: gerçekten düşük verimli mağaza (R17, yanlış alarm örneği)
  | "gec_beyan" // S9: geç aylık beyan, düzeltme talebi ve fiş farkı (R23, R06)
  | "kumulatif" // S10: kümülatif toplam tutarsızlığı (R05)
  | "tadilat" // S13: tadilat kapanışı (bastırılan bulgu)
  | "son_ay_eksik" // S15 (sunum senaryosu): son beyan edilen ayda satışların ~%20'si beyan dışı; Z ve banka POS yakalar (R01, R02)
  | "yeni"; // S12: yeni açılan mağaza (soğuk başlangıç)

export type TenantSpec = {
  key: string;
  legalName: string;
  taxOffice: string;
  type: "tuzel_kisi" | "sahis_sirketi";
  brand: string;
  category: string;
  stores: {
    mall: "LAL" | "DEF";
    code: string;
    floor: number;
    m2: number;
    location?: string;
    pf?: number; // mağazaya özgü verim çarpanı
    z?: boolean; // Z raporu paylaşıyor mu
    pos?: boolean; // banka POS gün sonu paylaşıyor mu
    sc?: Scenario;
    opened?: string;
    reconciliation?: "aylik" | "yillik";
  }[];
};

export const TENANTS: TenantSpec[] = [
  { key: "modakuzey", legalName: "Moda Kuzey Tekstil A.Ş.", taxOffice: "Kozyatağı", type: "tuzel_kisi", brand: "Moda Kuzey", category: "giyim", stores: [
    { mall: "LAL", code: "L-112", floor: 1, m2: 620, z: false, pos: true, sc: "nakit_eksik" },
    { mall: "DEF", code: "D-105", floor: 1, m2: 480, z: true, pos: true },
  ] },
  { key: "atlas", legalName: "Atlas Spor Ürünleri A.Ş.", taxOffice: "Kadıköy", type: "tuzel_kisi", brand: "Atlas Spor", category: "spor", stores: [
    { mall: "LAL", code: "L-140", floor: 1, m2: 540, z: true, pos: true },
    { mall: "DEF", code: "D-120", floor: 1, m2: 420, z: true, pos: true, sc: "okc_disi_pos" },
  ] },
  { key: "teknonokta", legalName: "Tekno Nokta Elektronik A.Ş.", taxOffice: "Ataşehir", type: "tuzel_kisi", brand: "TeknoNokta", category: "elektronik", stores: [
    { mall: "LAL", code: "L-005", floor: 0, m2: 900, location: "capa", z: false, pos: true, sc: "pos_alti" },
  ] },
  { key: "lezzet", legalName: "Lezzet Sofrası Gıda Ltd. Şti.", taxOffice: "Üsküdar", type: "tuzel_kisi", brand: "Lezzet Sofrası", category: "yeme_icme", stores: [
    { mall: "LAL", code: "F-03", floor: 2, m2: 140, location: "food_court", z: true, pos: true, sc: "z_eksik" },
  ] },
  { key: "kahve", legalName: "Kahve Durağı Gıda Ltd. Şti.", taxOffice: "Bornova", type: "tuzel_kisi", brand: "Kahve Durağı", category: "yeme_icme", stores: [
    { mall: "LAL", code: "F-07", floor: 2, m2: 90, location: "food_court", z: true, pos: true },
    { mall: "DEF", code: "DF-02", floor: 1, m2: 110, location: "food_court", z: false, pos: false, sc: "donem_farki" },
  ] },
  { key: "lale", legalName: "Lale Kozmetik A.Ş.", taxOffice: "Kozyatağı", type: "tuzel_kisi", brand: "Lale Kozmetik", category: "kozmetik", stores: [
    { mall: "LAL", code: "L-020", floor: 0, m2: 210, location: "ana_giris", z: false, pos: true, sc: "sifir_gun" },
    { mall: "DEF", code: "D-012", floor: 0, m2: 180, z: true, pos: true },
  ] },
  { key: "minik", legalName: "Minik Adımlar Çocuk Ürünleri Ltd. Şti.", taxOffice: "Ataşehir", type: "tuzel_kisi", brand: "Minik Adımlar", category: "cocuk", stores: [
    { mall: "LAL", code: "L-215", floor: 2, m2: 380, z: false, pos: true, sc: "iade_yuksek" },
  ] },
  { key: "evsanat", legalName: "A. Yılmaz Ev Sanat Dekorasyon", taxOffice: "Bornova", type: "sahis_sirketi", brand: "Ev Sanat", category: "ev", stores: [
    { mall: "DEF", code: "D-030", floor: 1, m2: 520, pf: 0.33, z: true, pos: true, sc: "dusuk_verim" },
  ] },
  { key: "burger", legalName: "Burger Atölyesi Gıda A.Ş.", taxOffice: "Kadıköy", type: "tuzel_kisi", brand: "Burger Atölyesi", category: "yeme_icme", stores: [
    { mall: "LAL", code: "F-11", floor: 2, m2: 160, location: "food_court", z: true, pos: true, sc: "gec_beyan" },
  ] },
  { key: "gorus", legalName: "Görüş Optik Ltd. Şti.", taxOffice: "Ataşehir", type: "tuzel_kisi", brand: "Görüş Optik", category: "hizmet", stores: [
    { mall: "LAL", code: "L-118", floor: 1, m2: 95, z: true, pos: true, sc: "kumulatif" },
  ] },
  { key: "meraki", legalName: "Meraki Kitap Kırtasiye A.Ş.", taxOffice: "Kozyatağı", type: "tuzel_kisi", brand: "Meraki Kitap", category: "kitap", stores: [
    { mall: "LAL", code: "L-230", floor: 2, m2: 450, z: true, pos: true, sc: "tadilat" },
  ] },
  { key: "bereket", legalName: "Bereket Market Gıda A.Ş.", taxOffice: "Kadıköy", type: "tuzel_kisi", brand: "Bereket Market", category: "market", stores: [
    { mall: "LAL", code: "B-01", floor: -1, m2: 1800, location: "capa", z: true, pos: true, reconciliation: "yillik" },
    { mall: "DEF", code: "DB-01", floor: 0, m2: 1500, location: "capa", z: true, pos: true, reconciliation: "yillik" },
  ] },
  { key: "zumrut", legalName: "Zümrüt Saat ve Takı Ltd. Şti.", taxOffice: "Üsküdar", type: "tuzel_kisi", brand: "Zümrüt", category: "aksesuar", stores: [
    { mall: "LAL", code: "L-012", floor: 0, m2: 85, z: true, pos: true },
    { mall: "DEF", code: "D-008", floor: 0, m2: 70, z: true, pos: true },
  ] },
  { key: "perde", legalName: "Perde Sinema İşletmeciliği A.Ş.", taxOffice: "Beşiktaş", type: "tuzel_kisi", brand: "Perde Sinemaları", category: "eglence", stores: [
    { mall: "LAL", code: "S-01", floor: 2, m2: 2600, location: "capa", z: true, pos: true, reconciliation: "yillik" },
    { mall: "DEF", code: "DS-01", floor: 1, m2: 1900, location: "capa", z: true, pos: true, reconciliation: "yillik" },
  ] },
  { key: "adimlar", legalName: "Adımlar Ayakkabı A.Ş.", taxOffice: "Kadıköy", type: "tuzel_kisi", brand: "Adımlar", category: "ayakkabi", stores: [
    { mall: "LAL", code: "L-105", floor: 1, m2: 260, z: true, pos: true },
    { mall: "DEF", code: "D-110", floor: 1, m2: 240, z: false, pos: true },
  ] },
  { key: "vadi", legalName: "Yeşil Vadi Giyim A.Ş.", taxOffice: "Ataşehir", type: "tuzel_kisi", brand: "Vadi", category: "giyim", stores: [
    { mall: "LAL", code: "L-120", floor: 1, m2: 480, z: true, pos: true, sc: "son_ay_eksik" },
    { mall: "DEF", code: "D-115", floor: 1, m2: 390, z: true, pos: true },
  ] },
  { key: "nova", legalName: "Nova Moda Tekstil Ltd. Şti.", taxOffice: "Şişli", type: "tuzel_kisi", brand: "Nova", category: "giyim", stores: [
    { mall: "LAL", code: "L-125", floor: 1, m2: 350, z: true, pos: true },
  ] },
  { key: "urban", legalName: "Urban Hat Giyim A.Ş.", taxOffice: "Beyoğlu", type: "tuzel_kisi", brand: "Urban Hat", category: "giyim", stores: [
    { mall: "LAL", code: "L-130", floor: 1, m2: 410, z: false, pos: true },
    { mall: "DEF", code: "D-118", floor: 1, m2: 300, z: true, pos: true },
  ] },
  { key: "sahil", legalName: "Sahil Denim Tekstil A.Ş.", taxOffice: "Konak", type: "tuzel_kisi", brand: "Sahil Denim", category: "giyim", stores: [
    { mall: "LAL", code: "L-135", floor: 1, m2: 300, z: true, pos: true },
    { mall: "DEF", code: "D-122", floor: 1, m2: 280, z: true, pos: false },
  ] },
  { key: "kusak", legalName: "Kuşak Erkek Giyim Ltd. Şti.", taxOffice: "Kadıköy", type: "tuzel_kisi", brand: "Kuşak", category: "giyim", stores: [
    { mall: "LAL", code: "L-210", floor: 2, m2: 330, z: false, pos: false, sc: "yillik_fark" },
  ] },
  { key: "elif", legalName: "E. Kaya Elif Butik", taxOffice: "Bornova", type: "sahis_sirketi", brand: "Elif Butik", category: "giyim", stores: [
    { mall: "DEF", code: "D-125", floor: 1, m2: 160, z: false, pos: true },
  ] },
  { key: "pera", legalName: "Pera Çanta Deri Ltd. Şti.", taxOffice: "Beyoğlu", type: "tuzel_kisi", brand: "Pera Çanta", category: "ayakkabi", stores: [
    { mall: "LAL", code: "L-108", floor: 1, m2: 140, z: true, pos: true },
  ] },
  { key: "kartal", legalName: "Kartal Spor Malzemeleri A.Ş.", taxOffice: "Ataşehir", type: "tuzel_kisi", brand: "Kartal Spor", category: "spor", stores: [
    { mall: "LAL", code: "L-145", floor: 1, m2: 380, z: true, pos: true },
    { mall: "DEF", code: "D-135", floor: 1, m2: 300, z: false, pos: true },
  ] },
  { key: "dijital", legalName: "Dijital Dünya Teknoloji A.Ş.", taxOffice: "Şişli", type: "tuzel_kisi", brand: "Dijital Dünya", category: "elektronik", stores: [
    { mall: "LAL", code: "L-008", floor: 0, m2: 420, z: true, pos: true },
    { mall: "DEF", code: "D-001", floor: 0, m2: 650, location: "capa", z: true, pos: true },
  ] },
  { key: "mobil", legalName: "Mobil Merkez İletişim Ltd. Şti.", taxOffice: "Kozyatağı", type: "tuzel_kisi", brand: "Mobil Merkez", category: "elektronik", stores: [
    { mall: "LAL", code: "L-015", floor: 0, m2: 120, z: false, pos: true },
    { mall: "DEF", code: "D-005", floor: 0, m2: 100, z: true, pos: true },
  ] },
  { key: "pizza", legalName: "Pizza Fırını Gıda A.Ş.", taxOffice: "Kadıköy", type: "tuzel_kisi", brand: "Pizza Fırını", category: "yeme_icme", stores: [
    { mall: "LAL", code: "F-05", floor: 2, m2: 130, location: "food_court", z: true, pos: true },
    { mall: "DEF", code: "DF-04", floor: 1, m2: 120, location: "food_court", z: true, pos: true },
  ] },
  { key: "doner", legalName: "Döner Ustası Gıda Ltd. Şti.", taxOffice: "Üsküdar", type: "tuzel_kisi", brand: "Döner Ustası", category: "yeme_icme", stores: [
    { mall: "LAL", code: "F-09", floor: 2, m2: 110, location: "food_court", z: false, pos: true },
    { mall: "DEF", code: "DF-06", floor: 1, m2: 100, location: "food_court", z: true, pos: true },
  ] },
  { key: "tatli", legalName: "Tatlı Köşe Pastacılık Ltd. Şti.", taxOffice: "Ataşehir", type: "tuzel_kisi", brand: "Tatlı Köşe", category: "yeme_icme", stores: [
    { mall: "LAL", code: "F-14", floor: 2, m2: 80, location: "food_court", z: true, pos: true },
  ] },
  { key: "guzellik", legalName: "Güzellik Durağı Kozmetik A.Ş.", taxOffice: "Kozyatağı", type: "tuzel_kisi", brand: "Güzellik Durağı", category: "kozmetik", stores: [
    { mall: "LAL", code: "L-025", floor: 0, m2: 160, z: true, pos: true },
  ] },
  { key: "parfum", legalName: "Parfüm Evi Kozmetik Ltd. Şti.", taxOffice: "Konak", type: "tuzel_kisi", brand: "Parfüm Evi", category: "kozmetik", stores: [
    { mall: "DEF", code: "D-015", floor: 0, m2: 120, z: true, pos: true },
  ] },
  { key: "evkonforu", legalName: "Ev Konforu Mobilya A.Ş.", taxOffice: "Ataşehir", type: "tuzel_kisi", brand: "Ev Konforu", category: "ev", stores: [
    { mall: "LAL", code: "L-220", floor: 2, m2: 700, z: true, pos: true },
  ] },
  { key: "oyuncak", legalName: "Oyuncak Adası Ltd. Şti.", taxOffice: "Bornova", type: "tuzel_kisi", brand: "Oyuncak Adası", category: "cocuk", stores: [
    { mall: "DEF", code: "D-130", floor: 1, m2: 350, z: true, pos: true },
  ] },
  { key: "caybahcesi", legalName: "Çay Bahçesi Gıda Ltd. Şti.", taxOffice: "Bornova", type: "tuzel_kisi", brand: "Çay Bahçesi", category: "yeme_icme", stores: [
    { mall: "DEF", code: "DF-08", floor: 1, m2: 150, location: "food_court", z: true, pos: true, sc: "yeni", opened: "2026-06-01" },
  ] },
  { key: "isik", legalName: "Işık Optik Ltd. Şti.", taxOffice: "Konak", type: "tuzel_kisi", brand: "Işık Optik", category: "hizmet", stores: [
    { mall: "DEF", code: "D-020", floor: 0, m2: 90, z: true, pos: true },
    { mall: "LAL", code: "L-030", floor: 0, m2: 85, z: true, pos: true },
  ] },
  { key: "altin", legalName: "Altın Saat Kuyumculuk A.Ş.", taxOffice: "Beyoğlu", type: "tuzel_kisi", brand: "Altın Saat", category: "aksesuar", stores: [
    { mall: "LAL", code: "L-018", floor: 0, m2: 75, z: true, pos: true },
  ] },
  { key: "oyun", legalName: "Oyun Dünyası Eğlence A.Ş.", taxOffice: "Ataşehir", type: "tuzel_kisi", brand: "Oyun Dünyası", category: "eglence", stores: [
    { mall: "LAL", code: "L-240", floor: 2, m2: 900, z: true, pos: true },
  ] },
  { key: "kitapci", legalName: "Sayfa Kitabevi Ltd. Şti.", taxOffice: "Bornova", type: "tuzel_kisi", brand: "Sayfa Kitabevi", category: "kitap", stores: [
    { mall: "DEF", code: "D-140", floor: 1, m2: 280, z: true, pos: true },
  ] },
  { key: "cicek", legalName: "Bahar Ev Tekstili A.Ş.", taxOffice: "Kadıköy", type: "tuzel_kisi", brand: "Bahar Ev", category: "ev", stores: [
    { mall: "LAL", code: "L-225", floor: 2, m2: 400, z: false, pos: true },
    { mall: "DEF", code: "D-145", floor: 1, m2: 330, z: true, pos: true },
  ] },
  { key: "minikler", legalName: "Minikler Dünyası Ltd. Şti.", taxOffice: "Kozyatağı", type: "tuzel_kisi", brand: "Minikler", category: "cocuk", stores: [
    { mall: "LAL", code: "L-218", floor: 2, m2: 260, z: true, pos: true },
  ] },
];

export const DEMO_PASSWORD = "Demo2026!";
