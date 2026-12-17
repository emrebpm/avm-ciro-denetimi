-- Banka hareketinin hesap izi (IBAN / hesap numarasının son 4 hanesi + özet): iki ayrı hesabın aynı gün, aynı tutarlı
-- hareketleri tekilleştirmede birbirini silmesin (B04). Yalnız sütun eklenir; mevcut satırlar boş kalır, veri silinmez.
ALTER TABLE "bank_lines" ADD COLUMN IF NOT EXISTS "account_ref" text;
