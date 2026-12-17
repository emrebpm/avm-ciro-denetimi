import { beforeEach, describe, expect, it, vi } from "vitest";
import { approveAccruals } from "@/server/actions/rent";

const mocks = vi.hoisted(() => {
  const candidates = vi.fn();
  const locked = vi.fn();
  const current = vi.fn();
  const updated = vi.fn();
  const update = vi.fn(() => ({ set: () => ({ where: () => ({ returning: updated }) }) }));
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ orderBy: candidates, for: locked, then: current }) }) }),
    update,
  };
  return { tx, candidates, locked, current, update, updated, refresh: vi.fn(), lock: vi.fn(), freeze: vi.fn(), audit: vi.fn() };
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/db/scoped", () => ({ withScope: (_scope: unknown, work: (tx: typeof mocks.tx) => unknown) => work(mocks.tx) }));
vi.mock("@/lib/auth/session", () => ({ requirePermission: async () => ({ id: 1, mallIds: [1], scope: {} }) }));
vi.mock("@/server/audit", () => ({ audit: mocks.audit }));
vi.mock("@/server/services/penalty", () => ({ freezePenalties: mocks.freeze, PENALTY_SELECT: "" }));
vi.mock("@/server/services/accruals", async (original) => ({
  ...(await original<typeof import("@/server/services/accruals")>()),
  lockAccrualYear: mocks.lock,
  syncYearEndAccrual: mocks.refresh,
}));

const yearEnd = { id: 11, leaseId: 7, periodStart: "2025-01-01", status: "taslak", kind: "yil_sonu", turnover: 1_400_000, additionalRent: 30_000, alreadyInvoiced: 110_000, declarationMissing: false, refAccrualId: null };

function selectAccrual(kind = "yil_sonu", single = true) {
  const data = new FormData();
  data.set("kind", kind);
  if (single) data.set("id", "11");
  else {
    data.set("mallIds", "1");
    data.set("teyit", "on");
    data.set("expected", "1");
  }
  return data;
}

describe("tahakkuk finans onayı", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.candidates.mockResolvedValue([yearEnd]);
    mocks.locked.mockResolvedValue([yearEnd]);
    mocks.current.mockImplementation((resolve: (rows: unknown[]) => unknown) => resolve([yearEnd]));
    mocks.updated.mockResolvedValue([yearEnd]);
    mocks.refresh.mockResolvedValue({ action: "guncellendi", approvalBlocked: false });
  });

  it("eski bir taslağın eksik bayrağı false olsa dahi canlı beyan kontrolünden geçirmeden onaylamaz", async () => {
    mocks.refresh.mockResolvedValue({ action: "guncellendi", approvalBlocked: true, missingMonths: 1 });
    expect(await approveAccruals({}, selectAccrual())).toMatchObject({ error: expect.stringContaining("beyanların") });
    expect(mocks.refresh).toHaveBeenCalledWith(mocks.tx, 7, 2025, { origin: "onay_kontrolu" });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("toplu onayda da eksik yıl sonunu onaylamaz", async () => {
    mocks.refresh.mockResolvedValue({ action: "guncellendi", approvalBlocked: true });
    expect(await approveAccruals({}, selectAccrual("yil_sonu", false))).toMatchObject({ error: expect.stringContaining("1 → 0") });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("aylık mahsup değişmişse yenilenen taslağı ikinci inceleme olmadan onaylamaz", async () => {
    mocks.current.mockImplementation((resolve: (rows: unknown[]) => unknown) => resolve([{ ...yearEnd, additionalRent: 20_000, alreadyInvoiced: 120_000 }]));
    expect(await approveAccruals({}, selectAccrual())).toMatchObject({ error: expect.stringContaining("mahsup değişti") });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("tam ve güncel yıl sonu kaydını onaylar", async () => {
    expect(await approveAccruals({}, selectAccrual())).toMatchObject({ ok: true });
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.audit).toHaveBeenCalledOnce();
  });

  it("eski hesap sürümünden gelen denetim farkı taslağını yeniden değerlendirmeye gönderir", async () => {
    const oldAudit = { ...yearEnd, kind: "denetim_farki", auditCalculationVersion: null };
    mocks.candidates.mockResolvedValue([oldAudit]);
    mocks.locked.mockResolvedValue([oldAudit]);
    expect(await approveAccruals({}, selectAccrual("denetim_farki"))).toMatchObject({ error: expect.stringContaining("eski hesap") });
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
