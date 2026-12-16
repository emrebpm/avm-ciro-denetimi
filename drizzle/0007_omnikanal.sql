-- Omnikanal satış dökümü: tıkla-al, mağazadan gönderim, QR sipariş, paket servis, mağazada online iade.
-- Kanal politikası sözleşmenin ciro tanımında (leases.turnover_definition -> 'kanallar') tutulur.
CREATE TYPE "public"."omni_kanal" AS ENUM('tikla_al', 'magazadan_gonderim', 'magazada_siparis', 'qr_siparis', 'paket_servis', 'online_iade_magazada', 'online_genel');
--> statement-breakpoint
CREATE TABLE "channel_sales" (
  "id" serial PRIMARY KEY NOT NULL,
  "mall_id" integer NOT NULL,
  "tenant_id" integer NOT NULL,
  "unit_id" integer NOT NULL,
  "lease_id" integer NOT NULL REFERENCES "leases"("id"),
  "month" date NOT NULL,
  "channel" "omni_kanal" NOT NULL,
  "order_count" integer DEFAULT 0 NOT NULL,
  "gross" numeric(18, 2) DEFAULT 0 NOT NULL,
  "refunds" numeric(18, 2) DEFAULT 0 NOT NULL,
  "net" numeric(18, 2) NOT NULL,
  "in_declaration" boolean NOT NULL,
  "source" text NOT NULL,
  "note" text,
  "created_by" integer,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "channel_sales_net_chk" CHECK ("net" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "channel_sales_uq" ON "channel_sales" USING btree ("unit_id","month","channel","source");
--> statement-breakpoint
CREATE INDEX "channel_sales_mall_month_idx" ON "channel_sales" USING btree ("mall_id","month");
--> statement-breakpoint
ALTER TABLE "channel_sales" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "channel_sales" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "channel_sales_sahip" ON "channel_sales" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "channel_sales_kapsam" ON "channel_sales" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "channel_sales" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "channel_sales_id_seq" TO avm_app;
