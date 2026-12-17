import { monthEnd } from "@/lib/dates";

type LeasePeriod = { leaseId: number; leaseStart: string; leaseEnd: string };

/** Aynı ayda devir varsa, beyanın sözleşmesi belirleyicidir. Beyan yoksa ay tek sözleşmeye ait olmalıdır. */
export function leaseForMonth<T extends LeasePeriod>(leases: T[], month: string, declaredLeaseId?: number, through = monthEnd(month)): T | undefined {
  const end = monthEnd(month) < through ? monthEnd(month) : through;
  const active = leases.filter((l) => month <= end && l.leaseStart <= end && l.leaseEnd >= month);
  return declaredLeaseId != null ? active.find((l) => l.leaseId === declaredLeaseId)
    : active.length === 1 ? active[0] : undefined;
}
