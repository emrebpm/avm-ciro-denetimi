ALTER TABLE "bank_lines" ADD COLUMN "transaction_ref" text;
--> statement-breakpoint
ALTER TABLE "accruals" ADD COLUMN "audit_calculation_version" smallint;
