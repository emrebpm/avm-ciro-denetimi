"use client";

import { useActionState, useMemo, useState } from "react";
import { Check, Copy, Download, Lock, MailCheck } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Badge, type Tone } from "@/components/ui/badge";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import { DEFAULT_SELECTED, INVITABLE, STATUS_LABELS, invitesCsv, type InviteStatus } from "@/domain/tenant-invite";
import { inviteTenants, type InviteState } from "@/server/actions/tenant-invites";

export type InviteRow = { tenantId: number; name: string; email: string | null; malls: string; units: number; status: InviteStatus; inviteExpires: string | null };

const TONE: Record<InviteStatus, Tone> = {
  davet_edilecek: "brand",
  girmedi: "warn",
  bekliyor: "neutral",
  baska_hesap: "neutral",
  aktif: "good",
  pasif: "neutral",
  cakisma: "critical",
  eposta_yok: "serious",
  eposta_hatali: "serious",
};

type Filter = "tum" | "davet" | "eksik" | "aktif";
const inFilter = (f: Filter, s: InviteStatus) =>
  f === "tum" ? true : f === "davet" ? INVITABLE.includes(s) : f === "eksik" ? s === "eposta_yok" || s === "eposta_hatali" || s === "cakisma" || s === "pasif" : s === "aktif";

const trDate = (iso: string) => new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "Europe/Istanbul" }).format(new Date(iso));

/**
 * Kullanıcılar ekranındaki "Kiracı davetleri" kartı: Excel'den gelen kiracı e-postalarına toplu davet bağlantısı.
 * Bağlantılar yalnız oluşturulduğu anda gösterilir (veritabanında özeti durur); CSV olarak indirilebilir.
 */
export function TenantInvitePanel({ rows, canEmail, locked }: { rows: InviteRow[]; canEmail: boolean; locked: boolean }) {
  const t = useT();
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteTenants, {});
  const counts = useMemo(() => {
    const c = { tum: rows.length, davet: 0, eksik: 0, aktif: 0 };
    for (const r of rows) for (const f of ["davet", "eksik", "aktif"] as const) if (inFilter(f, r.status)) c[f]++;
    return c;
  }, [rows]);
  const [filter, setFilter] = useState<Filter>(counts.davet ? "davet" : "tum");
  const [selected, setSelected] = useState<Set<number>>(() => new Set(rows.filter((r) => DEFAULT_SELECTED.includes(r.status)).map((r) => r.tenantId)));
  const [copied, setCopied] = useState<string | null>(null);
  const shown = rows.filter((r) => inFilter(filter, r.status));
  const selectable = shown.filter((r) => INVITABLE.includes(r.status));
  const allOn = selectable.length > 0 && selectable.every((r) => selected.has(r.tenantId));

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = () =>
    setSelected((s) => {
      const n = new Set(s);
      for (const r of selectable) if (allOn) n.delete(r.tenantId);
      else n.add(r.tenantId);
      return n;
    });
  const copy = async (key: string, text: string) => {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
  };
  const download = () => {
    if (!state.invites) return;
    const blob = new Blob([invitesCsv(state.invites)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "kiraci-davet-baglantilari.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (state.ok && state.invites) {
    const sent = state.invites.filter((i) => i.mail === "gonderildi").length;
    const failed = state.invites.filter((i) => i.mail === "hata").length;
    return (
      <div className="space-y-3">
        <div role="status" className="flex gap-2.5 rounded-[10px] border border-good/30 bg-good/10 px-3.5 py-3 text-[13px] text-ink">
          <MailCheck className="mt-0.5 size-4 shrink-0 text-good" aria-hidden />
          <div>
            <p className="font-semibold">
              {state.mailed
                ? t("{n} kiracıya davet bağlantısı oluşturuldu, {s} e-posta gönderildi.", { n: state.invites.length, s: sent })
                : t("{n} kiracıya davet bağlantısı oluşturuldu.", { n: state.invites.length })}
            </p>
            <p className="mt-0.5 text-ink-2">
              {t("Bağlantılar güvenlik için yalnız şimdi gösterilir. Kiracılara iletmek için listeyi indirin; her bağlantı 14 gün ve bir kez geçerli.")}
              {failed ? ` ${t("{n} e-posta gönderilemedi; bu kiracılara bağlantıyı kendiniz iletin.", { n: failed })}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={download} className={buttonClass("primary", "sm")}>
            <Download className="size-3.5" aria-hidden /> {t("Bağlantıları indir (CSV)")}
          </button>
          <button type="button" onClick={() => copy("tum", state.invites!.map((i) => `${i.tenant}\t${i.email}\t${i.link}`).join("\n"))} className={buttonClass("secondary", "sm")}>
            {copied === "tum" ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />} {copied === "tum" ? t("Kopyalandı") : t("Tümünü kopyala")}
          </button>
          <a href="/yonetim/kullanicilar" className={buttonClass("ghost", "sm")}>
            {t("Listeye dön")}
          </a>
        </div>
        <ul className="max-h-[360px] divide-y divide-line overflow-y-auto rounded-[10px] border border-line">
          {state.invites.map((i) => (
            <li key={i.link} className="flex items-center gap-3 px-3 py-2 text-[13px]">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{i.tenant}</p>
                <p className="truncate text-[12px] text-ink-3">
                  {i.email}
                  {i.mail === "gonderildi" ? ` · ${t("e-posta gönderildi")}` : i.mail === "hata" ? ` · ${t("e-posta gönderilemedi")}` : ""}
                </p>
              </div>
              <button type="button" onClick={() => copy(i.link, i.link)} className={buttonClass("secondary", "sm", "shrink-0")} aria-label={t("{name} bağlantısını kopyala", { name: i.tenant })}>
                {copied === i.link ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                {copied === i.link ? t("Kopyalandı") : t("Bağlantı")}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const chips: [Filter, string][] = [
    ["davet", "Davet edilebilir"],
    ["eksik", "Eksik / sorunlu"],
    ["aktif", "Giriyor"],
    ["tum", "Tümü"],
  ];
  const chosen = rows.filter((r) => selected.has(r.tenantId) && INVITABLE.includes(r.status)).length;

  return (
    <form action={action} className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Kiracı süzgeci")}>
        {chips.map(([f, label]) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-medium transition-colors",
              filter === f ? "border-brand-300 bg-brand-50 text-brand-700" : "border-line bg-surface text-ink-2 hover:bg-surface-2",
            )}
          >
            {t(label)} <span className="num text-ink-3">{counts[f]}</span>
          </button>
        ))}
      </div>

      {shown.length ? (
        <div className="max-h-[420px] overflow-y-auto rounded-[10px] border border-line">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-[1] bg-surface-2 text-left text-[12px] text-ink-3">
              <tr>
                <th className={cn("py-2", locked ? "w-3 pl-3" : "w-9 px-3")}>
                  {locked ? null : <input type="checkbox" checked={allOn} onChange={toggleAll} disabled={!selectable.length} aria-label={t("Görünen davet edilebilir kiracıların tümünü seç")} className="size-3.5 accent-brand-600" />}
                </th>
                <th className="py-2 pr-3 font-semibold">{t("Kiracı")}</th>
                <th className="py-2 pr-3 font-semibold">{t("Durum")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((r) => {
                const can = INVITABLE.includes(r.status);
                return (
                  <tr key={r.tenantId} className={cn(!can && "text-ink-2")}>
                    <td className={cn("py-2 align-top", locked ? "pl-3" : "px-3")}>
                      {can && !locked ? (
                        <input type="checkbox" name="t" value={r.tenantId} checked={selected.has(r.tenantId)} onChange={() => toggle(r.tenantId)} aria-label={r.name} className="mt-0.5 size-3.5 accent-brand-600" />
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 align-top">
                      <p className="font-medium text-ink">{r.name}</p>
                      <p className="text-[12px] text-ink-3">
                        <span className="[overflow-wrap:anywhere]">{r.email ?? t("E-posta yok")}</span> · {r.malls} · {t("{n} mağaza", { n: r.units })}
                      </p>
                    </td>
                    <td className="py-2 pr-3 align-top whitespace-nowrap">
                      <Badge tone={TONE[r.status]}>{t(STATUS_LABELS[r.status])}</Badge>
                      {r.status === "bekliyor" && r.inviteExpires ? <p className="mt-0.5 text-[11.5px] text-ink-3">{t("{d} tarihine kadar", { d: trDate(r.inviteExpires) })}</p> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-[10px] border border-line bg-surface-2 px-3.5 py-3 text-[13px] text-ink-2">{t("Bu süzgeçte kiracı yok.")}</p>
      )}

      {/* Süzgeçle gizlenen seçili satırlar da gönderilsin. */}
      {rows
        .filter((r) => selected.has(r.tenantId) && INVITABLE.includes(r.status) && !inFilter(filter, r.status))
        .map((r) => (
          <input key={r.tenantId} type="hidden" name="t" value={r.tenantId} />
        ))}

      {counts.eksik ? (
        <p className="text-[12.5px] text-ink-2">
          {t("E-postası olmayan kiracılar için Excel'in Kiracılar sayfasına E-posta sütununu doldurup dosyayı yeniden yükleyin.")}{" "}
          <a href="/veri-aktarimi" className="font-medium text-brand-600 hover:underline">
            {t("Veri aktarımı")}
          </a>
        </p>
      ) : null}

      {locked ? (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-line bg-surface-2 px-3.5 py-3 text-[13px] text-ink-2">
          <Lock className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
          <p>{t("Demoda davet gönderilmez: hesaplar bütün ziyaretçilerde ortak. Pilot ortamında bu listeden tek tıkla davet bağlantısı oluşturulur.")}</p>
        </div>
      ) : (
        <>
          <label className={cn("flex items-start gap-2 text-[13px]", !canEmail && "text-ink-3")}>
            <input type="checkbox" name="gonder" value="1" defaultChecked={canEmail} disabled={!canEmail} className="mt-0.5 size-3.5 accent-brand-600" />
            <span>
              {t("Bağlantıyı kiracıya e-postayla da gönder")}
              {!canEmail ? <span className="block text-[12px]">{t("E-posta servisi bu ortamda tanımlı değil; bağlantıları listeden indirip kendiniz iletin.")}</span> : null}
            </span>
          </label>
          {state.error ? (
            <p role="alert" className="text-[13px] text-critical">
              {t(state.error)}
            </p>
          ) : null}
          <button disabled={pending || !chosen} className={buttonClass("primary", "md", "w-full justify-center")}>
            {pending ? t("Bağlantılar oluşturuluyor…") : t("Seçilen {n} kiracıya davet bağlantısı oluştur", { n: chosen })}
          </button>
        </>
      )}
    </form>
  );
}
