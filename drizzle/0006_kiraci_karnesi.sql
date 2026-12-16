-- Kiracı karnesi: kira faturaları ve tahsilatları (ERP'den). Ödeme davranışı karnedeki disiplin dayanağını,
-- vadesi geçmiş kira ise hukuki takibi besler.
CREATE TABLE "rent_payments" (
  "id" serial PRIMARY KEY NOT NULL,
  "mall_id" integer NOT NULL,
  "tenant_id" integer NOT NULL,
  "unit_id" integer NOT NULL,
  "lease_id" integer NOT NULL REFERENCES "leases"("id"),
  "accrual_id" integer,
  "period_start" date NOT NULL,
  "invoice_no" text,
  "due_date" date NOT NULL,
  "amount" numeric(18, 2) NOT NULL,
  "paid_amount" numeric(18, 2) DEFAULT 0 NOT NULL,
  "paid_at" date,
  "source" text DEFAULT 'erp' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rent_payments_lease_idx" ON "rent_payments" USING btree ("lease_id","due_date");
--> statement-breakpoint
CREATE INDEX "rent_payments_mall_idx" ON "rent_payments" USING btree ("mall_id","due_date");
--> statement-breakpoint
ALTER TABLE "rent_payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "rent_payments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "rent_payments_sahip" ON "rent_payments" TO CURRENT_USER USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "rent_payments_kapsam" ON "rent_payments" TO avm_app USING (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id)) WITH CHECK (app.mall_ok(mall_id) AND app.tenant_ok(tenant_id) AND app.unit_ok(unit_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "rent_payments" TO avm_app;
--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "rent_payments_id_seq" TO avm_app;
