import { describe, expect, it } from "vitest";
import { buildAuditPlan, PLAN_TEST_INFO, PLAN_TESTS, type PlanCandidate } from "@/domain/audit-plan";

const base = (id: number, o: Partial<PlanCandidate> = {}): PlanCandidate => ({
  leaseId: id,
  label: `K${id}`,
  grade: "A",
  score: 90,
  risk: 0,
  hasCertain: false,
  knownRentGap: 0,
  exposure: 20_000,
  lastAudit: null,
  openCase: false,
  ...o,
});
const settings = { capacityDays: 60, dayRate: 9_000, sampleRate: 0.2 };
const rank = (t: string) => PLAN_TESTS.indexOf(t as (typeof PLAN_TESTS)[number]);

describe("yıllık denetim planı", () => {
  it("kesin işaret en az belge talebi, E notu en az yerinde gözlem ister", () => {
    const plan = buildAuditPlan([base(1, { hasCertain: true, risk: 90, grade: "D" }), base(2, { grade: "E", score: 30, risk: 40 })], settings, "2027|1");
    const one = plan.items.find((i) => i.leaseId === 1)!;
    const two = plan.items.find((i) => i.leaseId === 2)!;
    expect(rank(one.test)).toBeGreaterThanOrEqual(rank("belge_mutabakat"));
    expect(one.reason).toBe("kesin");
    expect(rank(two.test)).toBeGreaterThanOrEqual(rank("yerinde_gozlem"));
    expect(two.reason).toBe("not");
  });

  it("acil kalemler yılın başına, düşük riskliler örnekleme kalır", () => {
    const list = [base(1, { hasCertain: true, risk: 95, knownRentGap: 400_000 }), ...Array.from({ length: 20 }, (_, i) => base(10 + i))];
    const plan = buildAuditPlan(list, settings, "2027|1");
    expect(plan.items.find((i) => i.leaseId === 1)!.month).toBe(1);
    const sampled = plan.items.filter((i) => i.reason === "orneklem");
    expect(sampled.length).toBe(4);
    expect(sampled.every((i) => i.test === "masa_basi")).toBe(true);
    expect(plan.skipped.length).toBe(16);
  });

  it("kapasiteyi aşmaz; zorunlu kalem önce yerleşir", () => {
    const list = Array.from({ length: 30 }, (_, i) => base(i + 1, { risk: 60, exposure: 600_000 }));
    list.push(base(99, { hasCertain: true, risk: 90 }));
    const plan = buildAuditPlan(list, { ...settings, capacityDays: 20 }, "2027|1");
    expect(plan.totals.days).toBeLessThanOrEqual(20);
    expect(plan.items.some((i) => i.leaseId === 99)).toBe(true);
    expect(plan.skipped.some((s) => s.reason.startsWith("Kapasite"))).toBe(true);
  });

  it("açık vakası olan kiracı plana alınmaz", () => {
    const plan = buildAuditPlan([base(1, { openCase: true, hasCertain: true, risk: 90 })], settings, "2027|1");
    expect(plan.items).toHaveLength(0);
    expect(plan.skipped[0].reason).toContain("Açık vaka");
  });

  it("acil olmayan tam denetim yıllık beyandan sonraya planlanır ve plan tekrarlanabilir", () => {
    const list = [base(1, { risk: 70, exposure: 2_000_000 }), base(2, { risk: 65, exposure: 1_500_000 })];
    const a = buildAuditPlan(list, settings, "2027|1");
    const b = buildAuditPlan(list, settings, "2027|1");
    expect(a).toEqual(b);
    for (const i of a.items.filter((x) => x.test === "tam_denetim")) expect(PLAN_TEST_INFO.tam_denetim.months).toContain(i.month);
  });
});
