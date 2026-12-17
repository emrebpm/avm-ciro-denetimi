/*
 * Kiracı toplu daveti: Excel'den gelen kiracı e-postasına göre her kiracının davet durumu. Saf işlev (test edilir).
 */

export type InviteStatus =
  /** E-posta var, hesap yok: davet edilir. */
  | "davet_edilecek"
  /** Hesap açılmış ama kullanıcı henüz girmemiş (davetin süresi dolmuş ya da geçici şifre): yeniden davet edilebilir. */
  | "girmedi"
  /** Geçerli davet bağlantısı var, kullanılmadı: yenisi eskisini geçersiz kılar. */
  | "bekliyor"
  /** Kiracının başka e-postayla açılmış ve kullanılan hesabı var; bu e-postaya ikinci hesap açılabilir. */
  | "baska_hesap"
  /** Davet kabul edilmiş, kullanıcı giriyor. */
  | "aktif"
  /** Hesap devre dışı (yönetici kapatmış): önce etkinleştirilmeli. */
  | "pasif"
  /** E-posta başka bir kiracının ya da kurumun hesabında: davet açılmaz. */
  | "cakisma"
  /** Excel'de e-posta yok. */
  | "eposta_yok"
  /** E-posta biçimi geçersiz. */
  | "eposta_hatali";

export const INVITABLE: InviteStatus[] = ["davet_edilecek", "girmedi", "bekliyor", "baska_hesap"];
/** Listede kendiliğinden seçili gelenler. */
export const DEFAULT_SELECTED: InviteStatus[] = ["davet_edilecek", "girmedi"];

export const STATUS_LABELS: Record<InviteStatus, string> = {
  davet_edilecek: "Davet edilecek",
  girmedi: "Hesap açık, girmedi",
  bekliyor: "Davet bekliyor",
  baska_hesap: "Başka hesapla giriyor",
  aktif: "Giriyor",
  pasif: "Hesap kapalı",
  cakisma: "E-posta başka hesapta",
  eposta_yok: "E-posta yok",
  eposta_hatali: "E-posta hatalı",
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string | null | undefined): string | null {
  const e = (raw ?? "").trim().toLowerCase();
  return e ? e : null;
}

export function inviteStatus(p: {
  orgId: number;
  tenantId: number;
  email: string | null;
  /** Bu e-postayla açılmış hesap (varsa). */
  user: { orgId: number; tenantId: number | null; active: boolean; lastLoginAt: Date | string | null; mustChangePassword: boolean } | null;
  /** Hesabın kullanılmamış, süresi dolmamış davet bağlantısı var. */
  invitePending: boolean;
  /** Kiracının başka e-postayla açılmış ve en az bir kez girilmiş etkin hesabı var. */
  otherActiveUser: boolean;
}): InviteStatus {
  if (!p.email) return "eposta_yok";
  if (!EMAIL.test(p.email)) return "eposta_hatali";
  const u = p.user;
  if (u) {
    if (u.orgId !== p.orgId || u.tenantId !== p.tenantId) return "cakisma";
    if (!u.active) return "pasif";
    if (u.lastLoginAt && !u.mustChangePassword) return "aktif";
    return p.invitePending ? "bekliyor" : "girmedi";
  }
  return p.otherActiveUser ? "baska_hesap" : "davet_edilecek";
}

/** Bağlantı listesinin CSV'si (Excel Türkçe ayarında açılsın diye ; ayraç ve UTF-8 BOM). */
export function invitesCsv(list: { tenant: string; email: string; link: string; expiresAt: string }[]): string {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [["Kiracı", "E-posta", "Davet bağlantısı", "Son geçerlilik"].map(q).join(";")];
  for (const r of list) lines.push([r.tenant, r.email, r.link, r.expiresAt.slice(0, 10)].map(q).join(";"));
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}
