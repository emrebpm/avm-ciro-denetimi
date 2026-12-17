import { requirePermission } from "@/lib/auth/session";
import { getSelectedMallIds } from "@/server/context";
import { getUnitOptions } from "@/server/queries/audit-tests";
import { todayIstanbul } from "@/lib/dates";
import { param, toId, type SearchParams } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/tabs";
import { InterviewForm, MysteryVisitForm, ObservationForm } from "@/components/forms/field-forms";

export const metadata = { title: "Yeni saha testi" };

const TYPES = {
  "gizli-musteri": { label: "Gizli müşteri", title: "Gizli müşteri ziyareti", description: "Alışverişten hemen sonra doldurun. Fiş, POS slibi ve kasa fotoğrafı eklenebilir." },
  gorusme: { label: "Kiracı görüşmesi", title: "Kiracı görüşmesi", description: "Sorular sırayla sorulur; yanıtlanmayan soru boş bırakılabilir. Riskli cevaplar bulguya dönüşür." },
  gozlem: { label: "Tam gün gözlemi", title: "Tam gün satış gözlemi", description: "Gözlem günü kasadan geçen tüm satışların toplamını girin. Sistem sonucu geçmiş aylara taşır." },
} as const;

export default async function NewFieldTestPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePermission("saha.yonet");
  const sp = await searchParams;
  const rawTur = param(sp, "tur") ?? "gizli-musteri";
  const tur = (Object.hasOwn(TYPES, rawTur) ? rawTur : "gizli-musteri") as keyof typeof TYPES;
  const type = TYPES[tur];
  const unitId = toId(param(sp, "birim"));
  const { ids } = await getSelectedMallIds(user);
  const units = await getUnitOptions(user, ids);
  const today = todayIstanbul();
  const now = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
  const q = (t: string) => `?tur=${t}${unitId ? `&birim=${unitId}` : ""}`;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader breadcrumbs={[{ label: "Saha testleri", href: "/saha-testleri" }, { label: type.label }]} title={type.title} description={type.description} />
      <div className="mb-4">
        <Segmented active={tur in TYPES ? tur : "gizli-musteri"} items={Object.entries(TYPES).map(([k, v]) => ({ key: k, label: v.label, href: q(k) }))} />
      </div>
      {tur === "gorusme" ? (
        <InterviewForm units={units} unitId={unitId} today={today} />
      ) : tur === "gozlem" ? (
        <ObservationForm units={units} unitId={unitId} today={today} />
      ) : (
        <MysteryVisitForm units={units} unitId={unitId} today={today} now={now} />
      )}
    </div>
  );
}
