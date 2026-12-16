import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { getEvidence } from "@/server/queries/field-evidence";
import { formatDateTime, formatTL } from "@/lib/format";
import { toId } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Callout } from "@/components/ui/callout";
import { ToneMark } from "@/components/domain/scorecard";
import { CERTAINTY_TONE, CHECKLIST, COUNT_FIELDS } from "@/domain/field-evidence";

export const metadata = { title: "Saha kanıtı" };

const ANSWER: Record<string, { text: string; tone: "good" | "critical" | "neutral" }> = {
  evet: { text: "Evet", tone: "good" },
  hayir: { text: "Hayır", tone: "critical" },
  gozlenmedi: { text: "Gözlenmedi", tone: "neutral" },
};

const kb = (n: number) => `${Math.round(n / 1024).toLocaleString("tr-TR")} KB`;

export default async function FieldEvidenceDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("denetim.gor");
  const id = toId((await params).id);
  const e = id ? await getEvidence(user, id) : null;
  if (!e) notFound();
  const c = e.counts ?? {};
  const conv = c.visitors && c.receipts != null ? c.receipts / c.visitors : null;

  return (
    <>
      <PageHeader
        title={`Saha kanıtı #${e.id}`}
        description={`${e.brand} ${e.unit_code} · ${e.mall} · ${e.kindLabel}`}
        meta={
          <>
            <Link href="/saha-kanitlari" className="text-brand-500 hover:underline">
              Tüm saha kanıtları
            </Link>
            <Link href={`/saha-kanitlari?birim=${e.unit_id}`} className="text-brand-500 hover:underline">
              Bu mağazanın kayıtları
            </Link>
            <Link href={`/kiraci-karnesi/${e.lease_id}`} className="text-brand-500 hover:underline">
              Kiracı karnesi
            </Link>
          </>
        }
      />

      {e.findings.length ? (
        <Callout tone="critical" title={`${e.findings.length} saha bulgusu kiracı karnesine yansıdı`} className="mb-4">
          {e.case_id ? (
            <>
              Kayıt{" "}
              <Link href={`/vakalar/${e.case_id}`} className="underline">
                vaka #{e.case_id}
              </Link>{" "}
              ile ilişkili; karar verilirken bu kanıt kullanılabilir.
            </>
          ) : (
            "Kayıt bir vakaya bağlı değil. Karne bulgu kesinse tam denetim, güçlüyse yerinde denetim önerir; konum AVM dışındaysa bulgu bir kademe zayıf sayılır."
          )}
        </Callout>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader title="Kontrol listesi" />
            <ul className="divide-y divide-line text-[13px]">
              {CHECKLIST.map((q) => {
                const a = ANSWER[e.checklist?.[q.key] ?? "gozlenmedi"] ?? ANSWER.gozlenmedi;
                const f = e.findings.find((x) => x.code === q.finding?.code);
                return (
                  <li key={q.key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-2">
                    <span className="min-w-0 flex-1">
                      {q.label}
                      {f ? (
                        <span className="mt-0.5 block text-[12px]">
                          <ToneMark tone={CERTAINTY_TONE[f.certainty]} label={`${f.code} · ${f.title}`} />
                        </span>
                      ) : null}
                    </span>
                    <ToneMark tone={a.tone} label={<strong>{a.text}</strong>} />
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Sayımlar ve not" />
            <CardBody className="space-y-3 text-[13px]">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {COUNT_FIELDS.map((f) => (
                  <div key={f.key}>
                    <dt className="text-[12px] text-ink-3">{f.label}</dt>
                    <dd className="num font-semibold">{c[f.key] == null ? "–" : f.key === "observedSales" ? formatTL(c[f.key]) : `${c[f.key]!.toLocaleString("tr-TR")} ${f.unit}`}</dd>
                  </div>
                ))}
              </dl>
              {conv != null && conv > 1 ? (
                <p className="rounded-[3px] border border-warn/40 bg-warn-bg px-2.5 py-1.5 text-ink">
                  Fiş sayısı mağazaya giren kişi sayısını aşıyor (dönüşüm %{Math.round(conv * 100)}): sayım hatası olabilir; bu kayıt dönüşüm oranı için kullanılmamalı.
                </p>
              ) : conv != null ? (
                <p className="text-ink-3">
                  Gözlenen dönüşüm oranı <strong className="num text-ink">%{(conv * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}</strong>
                  {c.receipts && c.observedSales ? (
                    <>
                      , ortalama sepet <strong className="num text-ink">{formatTL(c.observedSales / c.receipts)}</strong>
                    </>
                  ) : null}
                  . Tam gün gözlemi istatistik sayfasında beyanla karşılaştırılır.
                </p>
              ) : null}
              <p className="whitespace-pre-wrap">{e.note ?? <span className="text-ink-3">Not yok</span>}</p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Fotoğraflar" description={`${e.photos.length} / ${e.photo_count}`} />
            {e.photos.length ? (
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
                {e.photos.map((p) => (
                  <figure key={p.id} className="min-w-0 overflow-hidden rounded-[6px] border border-line">
                    <a href={`/api/saha/foto/${p.id}`} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/saha/foto/${p.id}`} alt={`Fotoğraf ${p.id}`} className="aspect-[4/3] w-full bg-surface-2 object-cover" loading="lazy" />
                    </a>
                    <figcaption className="space-y-0.5 px-2 py-1.5 text-[11px] text-ink-3">
                      <span className="num block">{formatDateTime(p.taken_at)} · {kb(p.size_bytes)}{p.width ? ` · ${p.width}×${p.height}` : ""}</span>
                      <span className="num block truncate" title={p.sha256}>
                        SHA-256 {p.sha256}
                      </span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            ) : (
              <CardBody className="text-[13px] text-ink-3">Fotoğraf yok.</CardBody>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Kanıt bütünlüğü" />
            <ul className="space-y-1.5 px-4 py-3 text-[13px]">
              {e.flags.map((f) => (
                <li key={f.key}>
                  <ToneMark tone={f.tone} label={f.text} />
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Zaman damgaları" />
            <dl className="divide-y divide-line text-[13px]">
              {[
                ["Form açıldı (cihaz)", e.started_at],
                ["Kaydedildi (cihaz)", e.captured_at],
                ["Gönderildi (cihaz)", e.sent_at],
                ["Sunucuya ulaştı", e.received_at],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 px-4 py-1.5">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="num">{formatDateTime(v)}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-3 px-4 py-1.5">
                <dt className="text-ink-3">Cihaz saati farkı</dt>
                <dd className="num">{e.clock_skew_sec} sn</dd>
              </div>
            </dl>
          </Card>
          <Card>
            <CardHeader title="Konum ve cihaz" />
            <dl className="divide-y divide-line text-[13px]">
              <div className="flex justify-between gap-3 px-4 py-1.5">
                <dt className="text-ink-3">Koordinat</dt>
                <dd className="num">{e.lat != null && e.lon != null ? `${e.lat.toFixed(5)}, ${e.lon.toFixed(5)}` : "–"}</dd>
              </div>
              <div className="flex justify-between gap-3 px-4 py-1.5">
                <dt className="text-ink-3">Doğruluk</dt>
                <dd className="num">{e.accuracy_m != null ? `±${Math.round(e.accuracy_m)} m` : "–"}</dd>
              </div>
              <div className="flex justify-between gap-3 px-4 py-1.5">
                <dt className="text-ink-3">AVM&apos;ye uzaklık</dt>
                <dd className="num">{e.distance_m != null ? `${Math.round(e.distance_m).toLocaleString("tr-TR")} m` : "–"}</dd>
              </div>
              <div className="flex justify-between gap-3 px-4 py-1.5">
                <dt className="text-ink-3">Denetçi</dt>
                <dd>{e.auditor ?? "?"}</dd>
              </div>
              <div className="px-4 py-1.5">
                <dt className="text-ink-3">Cihaz</dt>
                <dd className="text-[12px] break-words text-ink-3">{e.device ?? "–"}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
