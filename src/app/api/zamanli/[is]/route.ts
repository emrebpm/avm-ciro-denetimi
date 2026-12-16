import { timingSafeEqual } from "node:crypto";
import { runReminders, runWeeklyDigest } from "@/server/notify/jobs";

/*
 * Zamanlanmış işler: scripts/zamanlayici.mjs (ya da dış bir cron) çağırır.
 *   POST /api/zamanli/haftalik-ozet   her pazartesi 08:30
 *   POST /api/zamanli/hatirlatma      her gün 10:00
 * Yetki: Authorization: Bearer <ZAMANLAYICI_ANAHTARI>. Anahtar tanımlı değilse uç kapalıdır.
 */

const JOBS = { "haftalik-ozet": runWeeklyDigest, hatirlatma: runReminders } as const;

function authorized(req: Request) {
  const key = process.env.ZAMANLAYICI_ANAHTARI?.trim();
  if (!key) return false;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request, ctx: RouteContext<"/api/zamanli/[is]">) {
  if (!authorized(req)) return Response.json({ hata: "yetkisiz" }, { status: 401 });
  const { is } = await ctx.params;
  const job = JOBS[is as keyof typeof JOBS];
  if (!job) return Response.json({ hata: "bilinmeyen iş" }, { status: 404 });
  // Yalnız geliştirmede: ?bugun=YYYY-AA-GG ile başka bir günü dener.
  const day = process.env.NODE_ENV !== "production" ? new URL(req.url).searchParams.get("bugun") : null;
  const started = Date.now();
  const result = await job(day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : undefined);
  console.log(`[zamanli] ${is}`, JSON.stringify(result), `${Date.now() - started} ms`);
  return Response.json({ is, ...result, sureMs: Date.now() - started });
}
