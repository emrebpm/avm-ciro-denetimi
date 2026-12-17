import "server-only";
import ExcelJS from "exceljs";
import { and, inArray } from "drizzle-orm";
import { devices } from "@/db/schema";
import { withScope } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { csvMatrix, deviceKey as key, EVIDENCE_SHEETS, identifyByHeader, identifyEvidenceSheet, type EvidenceSheetId, type ParsedEvidence } from "@/domain/import/evidence";
import { norm, type Cell, type ImportIssue } from "@/domain/import/sheets";
import { audit } from "@/server/audit";
import { insertPosEod, insertZReport, type IngestContext } from "./ingest";
import { unwrap } from "./import";

/** eklenen: kaydedildi; mevcut: aynı Z no ya da gün sonu daha önce alınmış (yeniden yüklemede atlanır); hatali: kaydedilmedi. */
export type EvidenceCounts = { eklenen: number; mevcut: number; hatali: number };
export type EvidenceReport = {
  mode: "kontrol" | "aktar";
  fileName: string;
  sheets: { id: EvidenceSheetId; name: string; rows: number }[];
  counts: Record<EvidenceSheetId, EvidenceCounts>;
  issues: ImportIssue[];
  /** Kaydedilen (kontrolde kaydedilecek) kayıtların mağaza sayısı ve tarih aralığı. */
  units: number;
  range: { from: string; to: string } | null;
  changes: number;
};

class DryRun extends Error {
  constructor(public report: EvidenceReport) {
    super("kontrol");
  }
}

/** Türkçe karakterli CSV'ler Windows-1254 gelebilir: bozuk karakter varsa latin1 olarak okunur. */
const decode = (buf: Buffer) => {
  const utf8 = buf.toString("utf8");
  return utf8.includes("\uFFFD") ? buf.toString("latin1") : utf8;
};

/** .xlsx ya da .csv dosyasını sayfa kimliği → hücre matrisi biçiminde okur. Sayfa adı tanınmazsa başlık satırına bakılır. */
export async function readEvidenceFile(buf: Buffer, fileName: string): Promise<{ input: Partial<Record<EvidenceSheetId, Cell[][]>>; unknown: string[] }> {
  const input: Partial<Record<EvidenceSheetId, Cell[][]>> = {};
  const unknown: string[] = [];
  if (/\.(csv|txt)$/i.test(fileName)) {
    const matrix = csvMatrix(decode(buf));
    const id = identifyByHeader(matrix);
    if (id) input[id] = matrix;
    else unknown.push(fileName);
    return { input, unknown };
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  for (const ws of wb.worksheets) {
    const matrix: Cell[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      matrix[row.number - 1] = (row.values as unknown[]).slice(1).map(unwrap);
    });
    // Şablonun Açıklama ve Cihazlar sayfaları okunmaz.
    if (["aciklama", "cihazlar", "okubeni"].includes(norm(ws.name))) continue;
    const id = identifyEvidenceSheet(ws.name) ?? identifyByHeader(matrix);
    if (!id) {
      unknown.push(ws.name);
      continue;
    }
    if (!input[id]) input[id] = matrix;
  }
  return { input, unknown };
}

const sheetName = (id: EvidenceSheetId) => EVIDENCE_SHEETS.find((s) => s.id === id)!.name;

/**
 * Z raporu ve POS gün sonu satırlarını tek tek kayıtla aynı kurallarla (cihaz kayıtlı mı, Z no tekrarı, kümülatif
 * tutarlılığı) kaydeder. `kontrol` aynı işlemi çalıştırıp geri alır. Cihaz kullanıcının AVM kapsamında olmalı;
 * kayıt cihazın kiracısı ve mağazası adına, kaynağı "yükleme" olarak düşer.
 */
export async function runEvidenceImport(user: AuthUser, parsed: ParsedEvidence, opts: { mode: "kontrol" | "aktar"; fileName: string }): Promise<EvidenceReport> {
  const report: EvidenceReport = {
    mode: opts.mode,
    fileName: opts.fileName,
    sheets: parsed.sheets,
    counts: { z: { eklenen: 0, mevcut: 0, hatali: 0 }, pos: { eklenen: 0, mevcut: 0, hatali: 0 } },
    issues: [...parsed.issues],
    units: 0,
    range: null,
    changes: 0,
  };
  for (const iss of parsed.issues) {
    const s = EVIDENCE_SHEETS.find((x) => x.name === iss.sheet);
    if (s && !iss.warning) report.counts[s.id].hatali++;
  }
  const issue = (id: EvidenceSheetId, row: number, message: string, warning = false) => {
    report.issues.push({ sheet: sheetName(id), row, message, warning });
    if (!warning) report.counts[id].hatali++;
  };
  const units = new Set<number>();
  const dates: string[] = [];

  try {
    await withScope(user.scope, async (tx) => {
      // Cihazlar kapsamdaki AVM'lerden okunur, eşleştirme uygulamada yapılır (veritabanının büyük harf kuralına bağlı kalmasın).
      const kinds = [...(parsed.z.length ? (["okc"] as const) : []), ...(parsed.pos.length ? (["banka_pos"] as const) : [])];
      const found = kinds.length
        ? await tx
            .select({ id: devices.id, kind: devices.kind, serialNo: devices.serialNo, terminalId: devices.terminalId, tenantId: devices.tenantId, unitId: devices.unitId, mallId: devices.mallId })
            .from(devices)
            .where(and(inArray(devices.mallId, user.scope.mallIds), inArray(devices.kind, kinds)))
        : [];
      const okc = new Map<string, typeof found>();
      const pos = new Map<string, typeof found>();
      for (const d of found) {
        const map = d.kind === "okc" ? okc : pos;
        const k = key(d.kind === "okc" ? d.serialNo : (d.terminalId ?? ""));
        if (k) map.set(k, [...(map.get(k) ?? []), d]);
      }
      const ctxOf = (tenantId: number): IngestContext => ({ tenantId, mallIds: user.scope.mallIds, userId: user.id, unitIds: user.scope.unitIds });

      // Z'ler cihaz ve gün sırasıyla işlenir: kümülatif ve Z no denetimi bir önceki günü görür.
      const zRows = [...parsed.z].sort((a, b) => a.input.cihazSeriNo.localeCompare(b.input.cihazSeriNo) || a.input.isGunu.localeCompare(b.input.isGunu) || a.input.zNo - b.input.zNo);
      for (const { row, input } of zRows) {
        const list = okc.get(key(input.cihazSeriNo)) ?? [];
        if (list.length !== 1) {
          issue("z", row, list.length ? `${input.cihazSeriNo} seri numarası birden çok mağazada kayıtlı; cihazı Entegrasyonlar sayfasında düzeltin` : `${input.cihazSeriNo} seri numaralı ÖKC kayıtlı değil (şablondaki Cihazlar sayfasına bakın)`);
          continue;
        }
        const d = list[0];
        const r = await insertZReport(tx, ctxOf(d.tenantId), { ...input, cihazSeriNo: d.serialNo }, "yukleme", opts.fileName);
        if (!r.ok) {
          if (r.status === 409) report.counts.z.mevcut++;
          else issue("z", row, r.error);
          continue;
        }
        report.counts.z.eklenen++;
        units.add(d.unitId);
        dates.push(input.isGunu);
        for (const w of r.warnings ?? []) issue("z", row, w, true);
      }
      for (const { row, input } of [...parsed.pos].sort((a, b) => a.input.isGunu.localeCompare(b.input.isGunu))) {
        const list = pos.get(key(input.terminalId)) ?? [];
        if (list.length !== 1) {
          issue("pos", row, list.length ? `${input.terminalId} terminali birden çok mağazada kayıtlı; Entegrasyonlar sayfasında düzeltin` : `${input.terminalId} numaralı POS terminali kayıtlı değil (şablondaki Cihazlar sayfasına bakın)`);
          continue;
        }
        const d = list[0];
        const r = await insertPosEod(tx, ctxOf(d.tenantId), { ...input, terminalId: d.terminalId ?? input.terminalId }, "yukleme", opts.fileName);
        if (!r.ok) {
          if (r.status === 409) report.counts.pos.mevcut++;
          else issue("pos", row, r.error);
          continue;
        }
        report.counts.pos.eklenen++;
        units.add(d.unitId);
        dates.push(input.isGunu);
      }

      report.changes = report.counts.z.eklenen + report.counts.pos.eklenen;
      report.units = units.size;
      if (dates.length) {
        dates.sort();
        report.range = { from: dates[0], to: dates[dates.length - 1] };
      }
      const order = EVIDENCE_SHEETS.map((s) => s.name);
      report.issues.sort((a, b) => order.indexOf(a.sheet) - order.indexOf(b.sheet) || a.row - b.row);
      if (opts.mode === "kontrol") throw new DryRun(report);
      if (report.changes)
        await audit(tx, user, {
          action: "veri.kanit_aktar",
          entity: "import",
          entityId: opts.fileName.slice(0, 120),
          after: { z: report.counts.z, pos: report.counts.pos, magaza: report.units, donem: report.range },
        });
    });
  } catch (e) {
    if (e instanceof DryRun) return e.report;
    throw e;
  }
  return report;
}
