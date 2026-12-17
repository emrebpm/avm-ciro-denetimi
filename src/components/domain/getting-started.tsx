import Link from "next/link";
import { Check } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import type { DataState } from "@/server/queries/setup-state";
import { cn } from "@/lib/utils";

/** Yeni ortamda genel bakış yerine gösterilen kurulum adımları: her adım veriye göre işaretlenir. */
export function GettingStarted({ state, canImport, canUsers }: { state: DataState; canImport: boolean; canUsers: boolean }) {
  const steps = [
    { done: true, title: "Platform kuruldu", text: "Şirketiniz, ilk AVM'niz ve yönetici hesabınız hazır." },
    {
      done: state.leases > 0,
      title: "Mağaza, kiracı ve sözleşmeleri yükleyin",
      text: state.leases ? `${state.units} birim, ${state.tenants} kiracı, ${state.leases} sözleşme yüklendi.` : "Şablonu indirip Mağazalar, Kiracılar ve Sözleşmeler sayfalarını doldurun.",
      href: canImport ? "/yonetim/veri-aktarimi" : undefined,
      cta: "Excel ile aktar",
    },
    {
      done: state.declarations > 0,
      title: "Geçmiş dönem beyanlarını ekleyin",
      text: state.declarations ? `${state.declarations.toLocaleString("tr-TR")} dönem beyanı var.` : "En az 12 aylık beyan, analizin mağazaları kendi geçmişiyle kıyaslamasını sağlar. Aynı şablonun Beyanlar sayfası.",
      href: canImport ? "/yonetim/veri-aktarimi" : undefined,
      cta: "Excel ile aktar",
    },
    {
      done: state.tenantUsers > 0,
      title: "Kiracıları beyan portalına davet edin",
      text: state.tenantUsers
        ? `${state.tenantUsers} kiracı kullanıcısı var.`
        : "Excel'deki kiracı e-postalarına tek tıkla davet bağlantısı gider; kiracı kendi şifresini belirler, aylık beyanını portaldan girer.",
      href: canUsers ? "/yonetim/kullanicilar#kiraci-davetleri" : undefined,
      cta: "Kiracı davetleri",
    },
    { done: state.analysed, title: "Analiz", text: state.analysed ? "Risk puanları ve bulgular hazır." : "Beyanlar yüklenince analiz kendiliğinden çalışır." },
  ];
  return (
    <Card>
      <CardHeader
        title="Başlarken"
        description={`${steps.filter((s) => s.done).length} / ${steps.length} adım`}
        actions={
          <Link href="/veri-yukleme" className="text-[13px] text-brand-500 hover:underline">
            Veri yükleme rehberi
          </Link>
        }
      />
      <CardBody className="p-0">
        <ol className="divide-y divide-line">
          {steps.map((s, i) => (
            <li key={i} className="flex items-start gap-3 px-4 py-3">
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-[12px] font-semibold",
                  s.done ? "border-good bg-good text-white" : "border-line-strong text-ink-3",
                )}
              >
                {s.done ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn("text-[14px] font-semibold", s.done ? "text-ink-2" : "text-ink")}>
                  {s.title}
                  <span className="sr-only">{s.done ? " (tamamlandı)" : ""}</span>
                </p>
                <p className="mt-0.5 text-[13px] text-ink-3">{s.text}</p>
              </div>
              {!s.done && s.href ? (
                <LinkButton href={s.href} size="sm">
                  {s.cta}
                </LinkButton>
              ) : null}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}

/** Boş liste ekranları için kısa yönlendirme. */
export function NoDataYet({ what, canImport }: { what: string; canImport: boolean }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <p className="text-[14px] font-semibold text-ink">Henüz {what} yok</p>
      <p className="mt-1 max-w-md text-[13px] text-ink-3">
        {canImport ? (
          <>
            Mağaza, kiracı ve sözleşme listenizi{" "}
            <Link href="/yonetim/veri-aktarimi" className="text-brand-500 hover:underline">
              Excel ile toplu aktarım
            </Link>{" "}
            sayfasından Excel ile yükleyin.
          </>
        ) : (
          "Sistem yöneticiniz verileri yüklediğinde burada görünecek."
        )}
      </p>
    </div>
  );
}
