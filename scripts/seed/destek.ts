/**
 * Destek ve yazışma demo verisi: kiracıların, AVM yönetiminin ve finansın denetim ekibiyle yazışmaları.
 * Talepler gerçek saate göre kurulur (yanıt hedefi gerçek saatle izlendiği için): biri hedef süresi aşılmış,
 * biri yanıt bekliyor, biri kiracıdan bilgi bekliyor, biri sonuçlanmış ve onay bekliyor, biri kapanmış ve değerlendirilmiş.
 * Tablo boş değilse hiçbir şey yapmaz.
 */
import { createHash } from "node:crypto";
import type postgres from "postgres";
import { addMonths, monthStart } from "../../src/lib/dates";

type Sql = postgres.Sql;

/** Tek sayfalık, ASCII metinli geçerli PDF (demo eki). */
function tinyPdf(lines: string[]): Buffer {
  const text = lines.map((l, i) => `BT /F1 ${i === 0 ? 14 : 11} Tf 56 ${780 - i * 22} Td (${l.replace(/[()\\]/g, "")}) Tj ET`).join("\n");
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

type Msg = { at: number; by: string | null; side: "taraf" | "destek" | "sistem"; kind?: "mesaj" | "ic_not" | "olay"; body: string; file?: { name: string; lines: string[] } };
type TicketSpec = {
  requester: string;
  unitCode?: string;
  caseOf?: string; // vakanın birim kodu
  category: string;
  priority: string;
  status: string;
  origin?: "kullanici" | "denetci";
  subject: string;
  period?: string | null;
  assignee?: string | null;
  outcome?: string | null;
  rating?: number | null;
  ratingNote?: string | null;
  context?: Record<string, string | null> | null;
  /** Saat cinsinden: talep açılışı (şimdiden geriye). */
  openedHoursAgo: number;
  messages: Msg[];
};

export async function seedSupport(sql: Sql, today: string) {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from support_tickets`;
  if (n > 0) return 0;
  const users = await sql<{ id: number; email: string; org_id: number; tenant_id: number | null; mall_ids: number[] | null }[]>`select id, email, org_id, tenant_id, mall_ids from users`;
  const uid = (email: string) => users.find((u) => u.email === email);
  if (!uid("denetci@avm.example.com")) return 0;
  const units = await sql<{ unit_id: number; code: string; mall_id: number; tenant_id: number }[]>`
    select distinct on (u.id) u.id as unit_id, u.code, u.mall_id, l.tenant_id from units u join leases l on l.unit_id = u.id order by u.id, l.start_date desc`;
  const cases = await sql<{ id: number; code: string; month: string }[]>`select c.id, u.code, c.month::text as month from cases c join units u on u.id = c.unit_id order by c.id`;
  const lastMonth = monthStart(addMonths(today, -1));
  const now = Date.now();
  // postgres.js ham sorguda Date parametresini kabul etmiyor: ISO metni geçirilir.
  const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();
  const DUE: Record<string, number> = { acil: 4, yuksek: 24, normal: 48, dusuk: 120 };
  const E = "denetci@avm.example.com";

  const specs: TicketSpec[] = [
    {
      requester: "magaza@vadi.example.com",
      unitCode: "L-120",
      category: "bulgu",
      priority: "yuksek",
      status: "bilgi_bekleniyor",
      subject: "Beyan ile Z raporu toplamı arasındaki fark: toplu iade",
      period: lastMonth,
      assignee: E,
      openedHoursAgo: 30,
      messages: [
        {
          at: 30,
          by: "magaza@vadi.example.com",
          side: "taraf",
          body: "AVM yönetiminden beyanımızla Z raporu toplamı arasında fark olduğu bilgisi geldi. Fark, ay ortasında yapılan toplu kurumsal iadeden kaynaklanıyor: iade Z raporunda brüt satışın içinde kaldı, beyanda ise düşüldü.\n\nİade faturalarının dökümünü ekte gönderiyorum. Farkın bu iadeyle açıklandığını değerlendirmenizi rica ederiz.",
          file: { name: "iade_faturalari_dokumu.pdf", lines: ["Vadi - L-120 iade faturalari dokumu (demo)", "Fatura VD2026-1182 ... 18.450,00 TL", "Fatura VD2026-1183 ... 9.920,00 TL", "Fatura VD2026-1184 ... 12.300,00 TL", "Toplam iade ......... 40.670,00 TL"] },
        },
        { at: 27, by: E, side: "sistem", kind: "olay", body: "Talebi üstlendi" },
        { at: 27, by: E, side: "destek", kind: "ic_not", body: "İade tutarı fark ile örtüşüyor (40,7 bin TL). Aynı güne ait ÖKC iade fişleri gelmeden kabul etmeyelim; mali hafıza raporunda iade satırı var mı bakılacak." },
        {
          at: 26.5,
          by: E,
          side: "destek",
          body: "Merhaba Cem Bey, iade faturalarını aldık; tutar farkla örtüşüyor. Değerlendirmeyi tamamlamak için iadenin yapıldığı güne ait ÖKC iade fişlerini ya da mali hafıza (Z) iade dökümünü yükler misiniz? Belge geldiğinde aynı gün sonuçlandırırız.",
        },
        { at: 26.5, by: E, side: "sistem", kind: "olay", body: "Durum: Bilgi bekleniyor" },
      ],
    },
    {
      requester: "merkez@modakuzey.example.com",
      category: "beyan",
      priority: "normal",
      status: "yeni",
      subject: "3 aylık beyanda e-ticaret iadelerinin gösterimi",
      openedHoursAgo: 5,
      messages: [
        {
          at: 5,
          by: "merkez@modakuzey.example.com",
          side: "taraf",
          body: "Mağazadan teslim edilen internet siparişlerinin iadeleri bazen başka mağazada yapılıyor. 3 aylık beyanda bu iadeleri hangi mağazanın cirosundan düşmeliyiz: satışın yapıldığı mağazadan mı, iadenin alındığı mağazadan mı?\n\nSözleşmemizdeki ciro tanımında bu konuda açık hüküm göremedik.",
        },
      ],
    },
    {
      requester: "finans@avm.example.com",
      caseOf: "L-005",
      category: "bulgu",
      priority: "normal",
      status: "cozuldu",
      subject: "Denetim farkı faturası öncesi dayanak teyidi",
      assignee: E,
      outcome: "bilgi",
      openedHoursAgo: 96,
      messages: [
        { at: 96, by: "finans@avm.example.com", side: "taraf", body: "Vakadaki ek ciro kirasını faturalamadan önce dayanağın hangi belgelere ve hangi aylara dayandığını teyit etmek istiyoruz. Kiracı itiraz ederse ihtarnamede de aynı dayanağı kullanacağız." },
        { at: 94, by: E, side: "sistem", kind: "olay", body: "Talebi üstlendi" },
        {
          at: 93,
          by: E,
          side: "destek",
          body: "Fark, Temmuz–Eylül Z raporlarının net toplamı ile beyan arasındaki farka dayanıyor; mali hafıza dökümü ve banka POS ekstresiyle mutabakatı yapıldı (vaka ekranında Belgeler bölümü). Kiracıya gönderilen belge talebi ve yanıtı da vakada kayıtlı.\n\nFaturalamada vaka kararındaki tutar esas alınabilir; ihtarnamede vaka numarası dayanak olarak geçer.",
        },
        { at: 93, by: E, side: "sistem", kind: "olay", body: "Durum: Çözüldü · Açıklama yapıldı" },
      ],
    },
    {
      requester: "merkez@bereket.example.com",
      category: "sistem",
      priority: "yuksek",
      status: "kapandi",
      subject: "Excel şablonunda dönem sütunu tarihe dönüşüyor",
      assignee: "admin@avm.example.com",
      outcome: "giderildi",
      rating: 5,
      ratingNote: "Hızlı dönüş için teşekkürler.",
      context: { page: "/portal/excel", version: null, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Excel 16", error: null },
      openedHoursAgo: 240,
      messages: [
        { at: 240, by: "merkez@bereket.example.com", side: "taraf", body: "Şablonu Excel'de açıp kaydedince “Dönem” sütunundaki 2026-10 değerleri Eki.26 tarihine dönüşüyor ve yükleme “dönem hatalı” uyarısı veriyor." },
        { at: 236, by: "admin@avm.example.com", side: "sistem", kind: "olay", body: "Talebi üstlendi" },
        {
          at: 235,
          by: "admin@avm.example.com",
          side: "destek",
          body: "Excel'in otomatik tarih dönüşümünden kaynaklanıyor. Yükleme artık hem 2026-10 hem de Excel'in tarih biçimindeki dönemi kabul ediyor; şablonu yeniden indirmenize gerek yok. Dosyayı tekrar yükleyebilirsiniz.",
        },
        { at: 235, by: "admin@avm.example.com", side: "sistem", kind: "olay", body: "Durum: Çözüldü · Sorun giderildi" },
        { at: 230, by: "merkez@bereket.example.com", side: "sistem", kind: "olay", body: "Durum: Kapandı · Değerlendirme: 5/5 (Çok memnunum)\nHızlı dönüş için teşekkürler." },
      ],
    },
    {
      requester: "lalezar@avm.example.com",
      category: "oneri",
      priority: "dusuk",
      status: "inceleniyor",
      subject: "Kiracı karnesine yaya trafiği ve dönüşüm oranı eklensin",
      assignee: E,
      openedHoursAgo: 72,
      messages: [
        { at: 72, by: "lalezar@avm.example.com", side: "taraf", body: "Kiracı görüşmelerinde karneyi kullanıyoruz. Mağaza önü yaya sayımı ve dönüşüm oranının aylık grafiği karnede olursa kira yenileme görüşmelerinde çok işimize yarar." },
        { at: 50, by: E, side: "sistem", kind: "olay", body: "Durum: İnceleniyor" },
        { at: 50, by: E, side: "destek", body: "Öneriniz için teşekkürler. Yaya sayacı olan mağazalar için veri mevcut; karnede nasıl görüneceğine dair örnek ekranı hazırlayıp bu talep üzerinden paylaşacağız." },
      ],
    },
    {
      requester: E,
      unitCode: "L-112",
      caseOf: "L-112",
      origin: "denetci",
      category: "bulgu",
      priority: "normal",
      status: "bilgi_bekleniyor",
      subject: "Yerinde denetim öncesi: kasa kapanış saatleri",
      assignee: E,
      openedHoursAgo: 20,
      messages: [
        {
          at: 20,
          by: E,
          side: "destek",
          body: "Merhaba, mağazanızın aylık beyanını değerlendiriyoruz. Yerinde denetimi planlamadan önce kasaların gün sonu (Z) alma saatini ve AVM kapanışından sonra satış yapılıp yapılmadığını paylaşır mısınız?\n\nBelge göndermeniz gerekmiyor; kısa bir açıklama yeterli.",
        },
      ],
    },
    {
      requester: "magaza@modakuzey.example.com",
      unitCode: "L-112",
      category: "genel",
      priority: "normal",
      status: "yeni",
      subject: "Mağaza müdürü değişikliği: portal kullanıcısının devri",
      openedHoursAgo: 75,
      messages: [
        { at: 75, by: "magaza@modakuzey.example.com", side: "taraf", body: "Ay sonunda görevimi yeni mağaza müdürümüze devrediyorum. Portal kullanıcısının yeni müdüre nasıl devredileceğini ve geçmiş beyanların ona görünüp görünmeyeceğini öğrenebilir miyim?" },
      ],
    },
  ];

  let count = 0;
  for (const s of specs) {
    const req = uid(s.requester);
    if (!req) continue;
    const unit = s.unitCode ? units.find((u) => u.code === s.unitCode) : null;
    const kase = s.caseOf ? cases.find((c) => c.code === s.caseOf) : null;
    const reqTenant = req.tenant_id;
    const origin = s.origin ?? "kullanici";
    const tenantId = origin === "denetci" ? (unit?.tenant_id ?? null) : reqTenant;
    // AVM: mağazanın ya da vakanın AVM'si; yoksa tek AVM'ye yetkili kullanıcının AVM'si.
    const mallId = unit?.mall_id ?? (kase ? (units.find((u) => u.code === s.caseOf)?.mall_id ?? null) : req.mall_ids?.length === 1 ? req.mall_ids[0] : null);
    const opened = at(s.openedHoursAgo);
    const pub = s.messages.filter((m) => (m.kind ?? "mesaj") === "mesaj");
    const lastParty = pub.filter((m) => m.side === "taraf").at(-1);
    const lastSupport = pub.filter((m) => m.side === "destek").at(-1);
    const firstSupport = origin === "kullanici" ? pub.find((m) => m.side === "destek") : undefined;
    const resolved = s.status === "cozuldu" || s.status === "kapandi" ? s.messages.find((m) => m.kind === "olay" && m.body.startsWith("Durum: Çözüldü")) : undefined;
    const closed = s.status === "kapandi" ? s.messages.findLast((m) => m.kind === "olay" && m.body.startsWith("Durum: Kapandı")) : undefined;
    const last = s.messages.at(-1)!;
    const [t] = await sql<{ id: number }[]>`
      insert into support_tickets ${sql({
        org_id: req.org_id,
        mall_id: mallId,
        tenant_id: tenantId,
        unit_id: unit?.unit_id ?? null,
        case_id: kase?.id ?? null,
        request_id: null,
        period_month: s.period ?? kase?.month ?? null,
        category: s.category,
        priority: s.priority,
        status: s.status,
        subject: s.subject,
        requester_id: req.id,
        origin,
        assigned_to: s.assignee ? (uid(s.assignee)?.id ?? null) : null,
        outcome: s.outcome ?? null,
        resolution_note: resolved && lastSupport ? lastSupport.body : null,
        rating: s.rating ?? null,
        rating_note: s.ratingNote ?? null,
        context: s.context ? JSON.stringify(s.context) : null,
        created_at: opened,
        updated_at: at(last.at),
        due_at: origin === "kullanici" ? new Date(Date.parse(opened) + DUE[s.priority] * 3_600_000).toISOString() : null,
        first_response_at: firstSupport ? at(firstSupport.at) : null,
        last_party_at: lastParty ? at(lastParty.at) : null,
        last_support_at: lastSupport ? at(lastSupport.at) : null,
        resolved_at: resolved ? at(resolved.at) : null,
        closed_at: closed ? at(closed.at) : null,
      } as Record<string, unknown>)} returning id`;
    for (const m of s.messages) {
      const author = m.by ? (uid(m.by)?.id ?? null) : null;
      const [row] = await sql<{ id: number }[]>`
        insert into support_messages ${sql({
          ticket_id: t.id,
          org_id: req.org_id,
          mall_id: mallId,
          tenant_id: tenantId,
          unit_id: unit?.unit_id ?? null,
          author_id: author,
          side: m.side,
          kind: m.kind ?? "mesaj",
          body: m.body,
          created_at: at(m.at),
        })} returning id`;
      if (m.file) {
        const buf = tinyPdf(m.file.lines);
        await sql`insert into support_attachments ${sql({
          ticket_id: t.id,
          message_id: row.id,
          org_id: req.org_id,
          mall_id: mallId,
          tenant_id: tenantId,
          unit_id: unit?.unit_id ?? null,
          internal: m.kind === "ic_not",
          sha256: createHash("sha256").update(buf).digest("hex"),
          file_name: m.file.name,
          mime: "application/pdf",
          size_bytes: buf.length,
          content: buf,
          uploaded_by: author,
          uploaded_at: at(m.at),
        })}`;
      }
    }
    // Yazan taraf kendi mesajını okumuş sayılır; karşı tarafın son mesajı okunmamış kalır.
    const readers = new Map<number, string>();
    for (const m of s.messages) if (m.by && (m.kind ?? "mesaj") !== "olay") readers.set(uid(m.by)!.id, at(m.at));
    for (const [userId, readAt] of readers) await sql`insert into support_reads ${sql({ ticket_id: t.id, user_id: userId, read_at: readAt })} on conflict do nothing`;
    count++;
  }
  return count;
}
