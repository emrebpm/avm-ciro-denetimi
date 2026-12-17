/**
 * Rol ve yetki modeli. Yetki kontrolü hem sayfa/aksiyon düzeyinde (bu dosya) hem de
 * veritabanında (RLS) yapılır. Her Server Action kendi kontrolünü ayrıca yapar.
 */
export type Role =
  | "sistem_yoneticisi"
  | "avm_yonetimi"
  | "finans"
  | "denetci"
  | "analist"
  | "kiraci_magaza"
  | "kiraci_merkez"
  | "dis_denetci";

export const ROLE_LABELS: Record<Role, string> = {
  sistem_yoneticisi: "Sistem yöneticisi",
  avm_yonetimi: "AVM yönetimi",
  finans: "Finans / kiralama",
  denetci: "Denetçi",
  analist: "Analist",
  kiraci_magaza: "Kiracı mağaza kullanıcısı",
  kiraci_merkez: "Kiracı merkez kullanıcısı",
  dis_denetci: "Dış denetçi (salt okunur)",
};

export const TENANT_ROLES: Role[] = ["kiraci_magaza", "kiraci_merkez", "dis_denetci"];
export const PRIVILEGED_ROLES: Role[] = ["sistem_yoneticisi", "avm_yonetimi", "finans", "denetci", "analist"];

export type Permission =
  | "panel.gor"
  | "denetim.gor"
  | "vaka.yonet"
  | "magaza.gor"
  | "rapor.gor"
  | "kira.gor"
  | "kira.onayla"
  | "sozlesme.gor"
  | "sozlesme.yonet"
  | "beyan.takip"
  | "duzeltme.onayla"
  | "dis_veri.gor"
  | "dis_veri.yonet"
  | "entegrasyon.yonet"
  | "kural.gor"
  | "kural.yonet"
  | "analiz.calistir"
  | "kullanici.yonet"
  | "denetim_izi.gor"
  | "portal.gor"
  | "beyan.gir"
  | "beyan.toplu"
  | "belge.yukle"
  | "talep.yanitla"
  | "api_anahtari.yonet"
  | "karne.gor"
  | "omnikanal.gor"
  | "omnikanal.yonet"
  | "saha.yonet"
  | "mutabakat.yonet"
  | "plan.gor"
  | "plan.yonet"
  | "plan.onayla"
  | "hukuk.gor"
  | "hukuk.yonet"
  | "sihirbaz.kullan"
  | "sihirbaz.onayla"
  | "destek.kullan"
  | "destek.yonet"
  | "destek.izle";

const P: Record<Role, Permission[]> = {
  sistem_yoneticisi: [
    "panel.gor", "denetim.gor", "vaka.yonet", "magaza.gor", "rapor.gor", "kira.gor", "sozlesme.gor", "sozlesme.yonet",
    "beyan.takip", "dis_veri.gor", "dis_veri.yonet", "entegrasyon.yonet", "kural.gor", "kural.yonet", "analiz.calistir",
    "kullanici.yonet", "denetim_izi.gor", "karne.gor", "omnikanal.gor", "omnikanal.yonet", "saha.yonet", "mutabakat.yonet",
    "plan.gor", "plan.yonet", "plan.onayla", "hukuk.gor", "hukuk.yonet", "sihirbaz.kullan", "sihirbaz.onayla",
  ],
  avm_yonetimi: ["panel.gor", "denetim.gor", "magaza.gor", "rapor.gor", "kira.gor", "sozlesme.gor", "beyan.takip", "dis_veri.gor", "kural.gor", "karne.gor", "omnikanal.gor", "plan.gor", "plan.onayla", "hukuk.gor", "sihirbaz.kullan", "sihirbaz.onayla"],
  finans: ["panel.gor", "magaza.gor", "rapor.gor", "kira.gor", "kira.onayla", "sozlesme.gor", "sozlesme.yonet", "beyan.takip", "duzeltme.onayla", "dis_veri.gor", "karne.gor", "omnikanal.gor", "omnikanal.yonet", "hukuk.gor", "hukuk.yonet", "sihirbaz.kullan", "sihirbaz.onayla"],
  denetci: ["panel.gor", "denetim.gor", "vaka.yonet", "saha.yonet", "mutabakat.yonet", "magaza.gor", "rapor.gor", "kira.gor", "sozlesme.gor", "beyan.takip", "dis_veri.gor", "kural.gor", "denetim_izi.gor", "karne.gor", "omnikanal.gor", "omnikanal.yonet", "plan.gor", "plan.yonet", "hukuk.gor", "sihirbaz.kullan", "sihirbaz.onayla"],
  analist: ["panel.gor", "denetim.gor", "magaza.gor", "rapor.gor", "dis_veri.gor", "dis_veri.yonet", "kural.gor", "kural.yonet", "analiz.calistir", "karne.gor", "omnikanal.gor", "plan.gor", "sihirbaz.kullan"],
  kiraci_magaza: ["portal.gor", "beyan.gir", "beyan.toplu", "belge.yukle", "talep.yanitla"],
  kiraci_merkez: ["portal.gor", "beyan.gir", "beyan.toplu", "belge.yukle", "talep.yanitla", "api_anahtari.yonet"],
  dis_denetci: ["portal.gor"],
};

/**
 * Destek ve yazışma: herkes talep açar ve kendi talebini yazışır (destek.kullan); denetim ekibi tüm talepleri yanıtlar,
 * atar ve kapatır (destek.yonet); AVM yönetimi AVM'sindeki talepleri izler, iç notları görmez (destek.izle).
 */
const SUPPORT: Record<Role, Permission[]> = {
  sistem_yoneticisi: ["destek.kullan", "destek.yonet"],
  avm_yonetimi: ["destek.kullan", "destek.izle"],
  finans: ["destek.kullan"],
  denetci: ["destek.kullan", "destek.yonet"],
  analist: ["destek.kullan"],
  kiraci_magaza: ["destek.kullan"],
  kiraci_merkez: ["destek.kullan"],
  dis_denetci: ["destek.kullan"],
};

export function can(role: Role, perm: Permission): boolean {
  return (P[role]?.includes(perm) || SUPPORT[role]?.includes(perm)) ?? false;
}

export const isTenantRole = (role: Role) => TENANT_ROLES.includes(role);

export function homePath(role: Role): string {
  return isTenantRole(role) ? "/portal" : "/panel";
}
