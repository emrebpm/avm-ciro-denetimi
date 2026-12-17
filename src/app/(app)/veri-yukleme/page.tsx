import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requirePermission } from "@/lib/auth/session";
import { can, PRIVILEGED_ROLES, ROLE_LABELS, type Permission } from "@/lib/auth/rbac";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Callout } from "@/components/ui/callout";
import { LinkButton } from "@/components/ui/button";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";

export const metadata = { title: "Veri yükleme rehberi" };

type Row = {
  data: string;
  detail?: string;
  who: string;
  how: string;
  href: string;
  label: string;
  perm: Permission;
  /** Saha formu gibi konum ve kamera izni isteyen sayfalar tam yüklemeyle açılır. */
  document?: boolean;
};
type Group = { step: number; title: string; note: string; rows: Row[] };

/** Denetim akışı: kenar menüsündeki numaralı bölümlerle aynı sıra. */
const FLOW = [
  { step: 1, title: "Veri toplama", text: "Sözleşme, beyan, belge ve dış veriler girer", href: "/veri-yukleme" },
  { step: 2, title: "Risk analizi", text: "Kurallar hangi mağazaya bakılacağını gösterir", href: "/denetim" },
  { step: 3, title: "Denetim testleri", text: "Belgeden yeniden hesaplamadan istatistiğe", href: "/mutabakat" },
  { step: 4, title: "Vaka ve tahsilat", text: "Fark kararı, ek kira ve hukuki takip", href: "/vakalar" },
  { step: 5, title: "Raporlama ve karar", text: "Kiracı karnesi ve dönem raporları", href: "/kiraci-karnesi" },
];

const GROUPS: Group[] = [
  {
    step: 1,
    title: "Kurulumda bir kez",
    note: "Sistem bu kayıtlar olmadan analiz yapamaz",
    rows: [
      {
        data: "AVM, mağaza, kiracı ve sözleşme listesi",
        detail: "Ciro kirası oranı, kademeler, asgari kira, beyan günü, belge ve kayıt erişim maddeleri",
        who: "AVM yönetimi / finans",
        how: "Tek Excel şablonu: indirip doldurun, yükleyin. Önce kontrol edilir, sonra içe aktarılır; kayıtlar güncellenir, silinmez.",
        href: "/yonetim/veri-aktarimi",
        label: "Excel ile toplu aktarım",
        perm: "sozlesme.yonet",
      },
      {
        data: "Geçmiş dönem beyanları",
        detail: "En az 12 ay önerilir; mevsimsellik ve emsal kıyası buna dayanır",
        who: "Finans",
        how: "Aynı Excel şablonunun Beyanlar sayfası. Yüklenince analiz kendiliğinden yeniden çalışır.",
        href: "/yonetim/veri-aktarimi",
        label: "Excel ile toplu aktarım",
        perm: "sozlesme.yonet",
      },
    ],
  },
  {
    step: 1,
    title: "Her dönem kiracıdan gelir",
    note: "Kiracı kendi portalından girer; siz yalnız takip edersiniz",
    rows: [
      {
        data: "Dönem ciro beyanı",
        detail: "Aylık, üç aylık ya da yıllık; sözleşmedeki beyan gününe kadar",
        who: "Kiracı",
        how: "Kiracı portalı › Beyan formu ya da Excel. Zincir mağazalar API ile gönderir (POST /api/v1/beyan/donem). Geciken ve eksik beyanlar Beyan takibinde.",
        href: "/beyanlar",
        label: "Beyan takibi",
        perm: "beyan.takip",
      },
      {
        data: "Z raporu ve banka POS gün sonu",
        detail: "Belge protokolü olan mağazalarda günlük",
        who: "Kiracı / ÖKC ve POS entegrasyonu / Denetçi",
        how: "Kiracı portalı › Belgeler (fotoğraf yüklenebilir) ya da API (/api/v1/okc/z-raporu, /api/v1/pos/gun-sonu). Kiracıdan toplu alınan Z ve POS dökümlerini denetçi AI ile denetim › Verileri toplu yükleyin › Z raporu ve POS sekmesinden tek dosyayla yükler. API anahtarları Entegrasyonlar ekranında.",
        href: "/entegrasyonlar",
        label: "Entegrasyonlar (API)",
        perm: "entegrasyon.yonet",
      },
    ],
  },
  {
    step: 1,
    title: "Dış veriler",
    note: "Beklenen ciro modelinin girdileri",
    rows: [
      {
        data: "Ziyaretçi sayısı, AYD endeksi, TÜFE, hava, tatil takvimi",
        who: "Analist",
        how: "Dış veri kaynakları ekranında elle ya da dosyayla güncellenir.",
        href: "/veri-kaynaklari",
        label: "Dış veri kaynakları",
        perm: "dis_veri.yonet",
      },
    ],
  },
  {
    step: 3,
    title: "Denetçi toplar",
    note: "Testlerin güvenilirlik sırasıyla: belge en üstte",
    rows: [
      {
        data: "Muhasebe, vergi ve banka belgeleri",
        detail: "e-Defter 600/610, KDV beyannamesi, Form Bs, banka ekstresi (MT940/CSV), fiş dökümü, franchise ve paket servis raporları",
        who: "Denetçi",
        how: "Ciro yeniden hesaplama › mağazayı açın › Belge ekle ve Banka ekstresi. Birden çok mağazanın ekstresi AI ile denetim › Verileri toplu yükleyin › Banka ekstresi sekmesinden bir kerede yüklenir. Ciro bu belgelerden yeniden hesaplanır, fark ek kira olarak çıkar.",
        href: "/mutabakat",
        label: "Ciro yeniden hesaplama",
        perm: "mutabakat.yonet",
      },
      {
        data: "Omnikanal kanal dökümü",
        detail: "E-ticaret, pazaryeri, paket servis ve mağazadan teslim satışları",
        who: "Denetçi / finans",
        how: "Omnikanal satış › mağazayı açın › Kanal satışı ekle. Sözleşmedeki kanal hükmüne göre ciroya eklenir.",
        href: "/omnikanal",
        label: "Omnikanal satış",
        perm: "omnikanal.yonet",
      },
      {
        data: "Saha testi sonucu",
        detail: "Gizli müşteri ziyareti, kiracı görüşmesi, tam gün satış gözlemi",
        who: "Denetçi",
        how: "Saha testleri › test türünü seçin, mağazayı ve sonucu girin. Riskli cevaplar bulguya dönüşür.",
        href: "/saha-testleri/yeni",
        label: "Yeni saha testi",
        perm: "saha.yonet",
      },
      {
        data: "Saha kanıtı (fotoğraf, konum)",
        detail: "Kapalı mağaza, fişsiz satış, kampanya ilanı",
        who: "Denetçi",
        how: "Telefondaki Saha formu: çekim yeri ve saati kaydedilir, internet yokken de çalışır.",
        href: "/saha",
        label: "Saha formu",
        perm: "saha.yonet",
        document: true,
      },
    ],
  },
];

const whoCan = (perm: Permission) =>
  PRIVILEGED_ROLES.filter((r) => r !== "sistem_yoneticisi" && can(r, perm))
    .map((r) => ROLE_LABELS[r])
    .join(", ") || ROLE_LABELS.sistem_yoneticisi;

export default async function DataEntryGuidePage() {
  const user = await requirePermission("panel.gor");

  return (
    <>
      <PageHeader
        title="Veri yükleme rehberi"
        description="Hangi veri, kim tarafından, nasıl ve nereye girilir? Satırdaki düğme sizi doğrudan ilgili ekrana götürür. Analiz her gece kendiliğinden çalışır; sonuçlar 2. adımda, Denetim masasında görünür."
      />

      <ol aria-label="Denetim akışı" className="mb-4 grid gap-px overflow-hidden rounded-[var(--radius-card)] border border-line bg-line sm:grid-cols-5">
        {FLOW.map((f) => (
          <li key={f.step} className={f.step === 1 ? "bg-brand-50" : "bg-surface"}>
            <Link href={f.href} className="flex h-full items-start gap-2 px-3 py-2.5 hover:bg-brand-50">
              <span aria-hidden className="num mt-px flex size-5 shrink-0 items-center justify-center rounded-[3px] bg-brand-600 text-[11px] font-bold text-surface">
                {f.step}
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold text-brand-600">{f.title}</span>
                <span className="block text-[12px] leading-snug text-ink-3">{f.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>

      <Card>
        <CardHeader title="Hangi veri nereye girer" description="Yetkiniz olan ekranlar düğmeyle açılır; olmayanlarda hangi rolün girdiği yazar" />
        <TableWrap label="Veri yükleme rehberi">
          <Table className="min-w-[820px]">
            <THead>
              <tr>
                <TH className="w-[26%]">Veri</TH>
                <TH className="w-[14%]">Kim sağlar</TH>
                <TH>Nasıl</TH>
                <TH className="w-[200px]">Nereye</TH>
              </tr>
            </THead>
            {GROUPS.map((g) => (
              <tbody key={g.title}>
                <tr className="border-b border-line bg-surface-2">
                  <td colSpan={4} className="px-3 py-1.5">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-[12px] font-semibold text-brand-500">
                        {g.step}. adım · {g.title}
                      </span>
                      <span className="text-[12px] text-ink-3">{g.note}</span>
                    </span>
                  </td>
                </tr>
                {g.rows.map((r) => {
                  const allowed = can(user.role, r.perm);
                  return (
                    <TR key={r.data}>
                      <TD className="align-top">
                        <span className="font-semibold">{r.data}</span>
                        {r.detail ? <span className="block text-[12px] text-ink-3">{r.detail}</span> : null}
                      </TD>
                      <TD className="align-top text-[13px]">{r.who}</TD>
                      <TD className="align-top text-[13px] text-ink-2">{r.how}</TD>
                      <TD className="align-top">
                        {allowed ? (
                          <LinkButton href={r.href} size="sm" document={r.document}>
                            {r.label} <ArrowRight aria-hidden />
                          </LinkButton>
                        ) : (
                          <span className="text-[12px] text-ink-3">
                            {r.label}: {whoCan(r.perm)} girer
                          </span>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </tbody>
            ))}
          </Table>
        </TableWrap>
      </Card>

      <Callout title="Veri girdikten sonra" className="mt-4">
        Analiz her gece kendiliğinden çalışır; Excel ile beyan yüklendiğinde de hemen yeniden çalışır. Kural ve model sonuçları <Link href="/denetim" className="text-brand-500 hover:underline">Denetim masasında</Link>, mağaza bazında
        risk sırasıyla listelenir. Oradan 3. adımdaki testlere geçilir: önce belgeden ciro yeniden hesaplanır, en son istatistiksel testlere bakılır.
      </Callout>
    </>
  );
}
