-- Geç beyan cezası sözleşmeye göre ayarlanır: yöntem, matrah, oran veya tutar, hoşgörü günü, üst sınır.
-- Geriye uyumlu: yalnız sütun eklenir, veri silinmez. Eski serbest metin (late_penalty) sözleşme maddesi olarak kalır.
ALTER TABLE "leases" ADD COLUMN IF NOT EXISTS "late_penalty_method" text NOT NULL DEFAULT 'yok';--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN IF NOT EXISTS "late_penalty_basis" text NOT NULL DEFAULT 'asgari_kira';--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN IF NOT EXISTS "late_penalty_rate" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN IF NOT EXISTS "late_penalty_amount" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN IF NOT EXISTS "late_penalty_grace_days" smallint NOT NULL DEFAULT 0;--> statement-breakpoint
ALTER TABLE "leases" ADD COLUMN IF NOT EXISTS "late_penalty_cap" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "leases" DROP CONSTRAINT IF EXISTS "leases_late_penalty_chk";--> statement-breakpoint
ALTER TABLE "leases" ADD CONSTRAINT "leases_late_penalty_chk" CHECK (
  late_penalty_method IN ('yok', 'oran', 'gunluk_oran', 'sabit', 'gunluk_sabit')
  AND late_penalty_basis IN ('asgari_kira', 'ciro_kirasi', 'asgari_ustu', 'toplam_kira', 'net_ciro')
  AND late_penalty_grace_days BETWEEN 0 AND 90
  AND (late_penalty_rate IS NULL OR (late_penalty_rate > 0 AND late_penalty_rate <= 1))
  AND (late_penalty_amount IS NULL OR late_penalty_amount > 0)
  AND (late_penalty_cap IS NULL OR late_penalty_cap > 0)
);--> statement-breakpoint
-- Onaylanan tahakkukta ceza dondurulur: sözleşme maddesi sonradan değişse de onaylı tutar değişmez.
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "late_days" smallint;--> statement-breakpoint
ALTER TABLE "accruals" ADD COLUMN IF NOT EXISTS "late_penalty" numeric(14, 2);--> statement-breakpoint
-- Eski metinde "asgari kira ... %5" yazan sözleşmeler yapılandırılmış alana taşınır (yalnız ayarı boş olanlar).
UPDATE "leases" SET late_penalty_method = 'oran', late_penalty_basis = 'asgari_kira', late_penalty_rate = 0.05
 WHERE late_penalty_method = 'yok' AND late_penalty ILIKE '%asgari kira%' AND late_penalty LIKE '%\%5%';
