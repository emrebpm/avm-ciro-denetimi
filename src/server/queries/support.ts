import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { withScope, type Tx } from "@/db/scoped";
import type { AuthUser } from "@/lib/auth/session";
import { can, isTenantRole, ROLE_LABELS, type Role } from "@/lib/auth/rbac";
import { addMonths, monthStart, todayIstanbul } from "@/lib/dates";
import { parseTicketCode, type SupportCategory, type SupportPriority, type SupportStatus } from "@/domain/support";
import { mallIn, one, rows } from "./common";

/** Kullanıcının destek ekranındaki konumu. */
export type SupportAccess = {
  /** Denetim ekibi: tüm talepleri yanıtlar, atar, kapatır, iç not yazar. */
  manage: boolean;
  /** AVM yönetimi: AVM'sindeki tüm talepleri izler (iç notlar hariç). */
  watch: boolean;
  tenant: boolean;
};

export const supportAccess = (user: AuthUser): SupportAccess => ({
  manage: can(user.role, "destek.yonet"),
  watch: !can(user.role, "destek.yonet") && can(user.role, "destek.izle"),
  tenant: isTenantRole(user.role),
});

/**
 * Uygulama katmanındaki görünürlük (RLS'e ek): denetim ekibi ve izleyen yönetim AVM seçimine göre hepsini, kiracı kendi
 * kiracısınınkileri (RLS), diğer AVM kullanıcıları yalnız kendi açtıklarını görür.
 */
function visibleWhere(user: AuthUser, access: SupportAccess, mallIds: number[]): SQL {
  if (access.manage || access.watch) return sql`(t.mall_id is null or ${mallIn("t.mall_id", mallIds)})`;
  if (access.tenant) return sql`true`;
  return sql`t.requester_id = ${user.id}`;
}

/** Kullanıcının bu talepte "talep eden taraf" olup olmadığı (yazabilir, kapatabilir, değerlendirebilir). */
export function isParty(user: AuthUser, t: { tenant_id: number | null; requester_id: number }) {
  if (isTenantRole(user.role)) return t.tenant_id != null && t.tenant_id === user.tenantId;
  return t.tenant_id == null && t.requester_id === user.id;
}

export type TicketRow = {
  id: number;
  subject: string;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportStatus;
  origin: "kullanici" | "denetci";
  mall_id: number | null;
  tenant_id: number | null;
  unit_id: number | null;
  case_id: number | null;
  request_id: number | null;
  period_month: string | null;
  requester_id: number;
  requester: string;
  requester_role: Role;
  tenant: string | null;
  unit_code: string | null;
  brand: string | null;
  mall: string | null;
  assigned_to: number | null;
  assignee: string | null;
  created_at: string;
  updated_at: string;
  due_at: string | null;
  first_response_at: string | null;
  last_party_at: string | null;
  last_support_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  outcome: string | null;
  rating: number | null;
  messages: number;
  read_at: string | null;
};

const TICKET_COLUMNS = sql`
  t.id, t.subject, t.category, t.priority, t.status, t.origin, t.mall_id, t.tenant_id, t.unit_id, t.case_id, t.request_id,
  t.period_month::text as period_month, t.requester_id, ru.name as requester, ru.role::text as requester_role,
  tn.legal_name as tenant, u.code as unit_code, lb.brand, m.name as mall, t.assigned_to, au.name as assignee,
  t.created_at, t.updated_at, t.due_at, t.first_response_at, t.last_party_at, t.last_support_at, t.resolved_at, t.closed_at,
  t.outcome, t.rating, r.read_at`;

const TICKET_JOINS = (userId: number) => sql`
  join users ru on ru.id = t.requester_id
  left join users au on au.id = t.assigned_to
  left join tenants tn on tn.id = t.tenant_id
  left join units u on u.id = t.unit_id
  left join malls m on m.id = t.mall_id
  left join lateral (
    select b.name as brand from leases l join brands b on b.id = l.brand_id
    where l.unit_id = t.unit_id and (t.tenant_id is null or l.tenant_id = t.tenant_id)
    order by l.start_date desc limit 1
  ) lb on t.unit_id is not null
  left join support_reads r on r.ticket_id = t.id and r.user_id = ${userId}`;

/** Okunmamış: karşı tarafın son mesajı kullanıcının son okumasından yeni. */
export function isUnread(t: Pick<TicketRow, "last_party_at" | "last_support_at" | "read_at">, side: "taraf" | "destek") {
  const last = side === "destek" ? t.last_party_at : t.last_support_at;
  if (!last) return false;
  return !t.read_at || new Date(last).getTime() > new Date(t.read_at).getTime();
}

export type SupportTab = "bekleyen" | "bana" | "bilgi" | "acik" | "cozulen" | "kapandi" | "tum";

export type SupportFilter = { tab: SupportTab; category?: string; priority?: string; assignee?: string; q?: string };

function tabWhere(tab: SupportTab, userId: number): SQL {
  switch (tab) {
    case "bekleyen":
      return sql`t.status in ('yeni', 'inceleniyor') and t.last_party_at is not null and (t.last_support_at is null or t.last_party_at > t.last_support_at)`;
    case "bana":
      return sql`t.assigned_to = ${userId} and t.status in ('yeni', 'inceleniyor', 'bilgi_bekleniyor')`;
    case "bilgi":
      return sql`t.status = 'bilgi_bekleniyor'`;
    case "acik":
      return sql`t.status <> 'kapandi'`;
    case "cozulen":
      return sql`t.status in ('cozuldu', 'kapandi')`;
    case "kapandi":
      return sql`t.status = 'kapandi'`;
    default:
      return sql`true`;
  }
}

export type SupportCounts = { bekleyen: number; bana: number; bilgi: number; acik: number; cozulen: number; kapandi: number; tum: number; gecikti: number; unread: number };

/** Talep listesi, sekme sayıları ve (denetim ekibi için) özet göstergeler. */
export async function getTickets(user: AuthUser, mallIds: number[], f: SupportFilter) {
  const access = supportAccess(user);
  const vis = visibleWhere(user, access, mallIds);
  const side = access.manage ? "destek" : "taraf";
  const code = f.q ? parseTicketCode(f.q) : null;
  const like = f.q ? `%${f.q.trim().slice(0, 80)}%` : null;
  const filters: SQL[] = [vis, tabWhere(f.tab, user.id)];
  if (f.category) filters.push(sql`t.category = ${f.category}`);
  if (f.priority) filters.push(sql`t.priority = ${f.priority}`);
  if (f.assignee === "ben") filters.push(sql`t.assigned_to = ${user.id}`);
  else if (f.assignee === "yok") filters.push(sql`t.assigned_to is null`);
  else if (f.assignee && /^\d+$/.test(f.assignee)) filters.push(sql`t.assigned_to = ${Number(f.assignee)}`);
  if (code) filters.push(sql`t.id = ${code}`);
  else if (like) filters.push(sql`(t.subject ilike ${like} or tn.legal_name ilike ${like} or u.code ilike ${like} or lb.brand ilike ${like} or ru.name ilike ${like})`);
  const where = sql.join(filters, sql` and `);

  return withScope(user.scope, async (tx) => {
    const list = await rows<TicketRow>(
      tx,
      sql`select ${TICKET_COLUMNS}, (select count(*)::int from support_messages sm where sm.ticket_id = t.id and sm.kind = 'mesaj') as messages
          from support_tickets t ${TICKET_JOINS(user.id)}
          where ${where}
          order by (t.status in ('yeni', 'inceleniyor', 'bilgi_bekleniyor')) desc, greatest(t.last_party_at, t.last_support_at, t.updated_at) desc
          limit 300`,
    );
    const c = await one<SupportCounts>(
      tx,
      sql`select
            count(*) filter (where ${tabWhere("bekleyen", user.id)})::int as bekleyen,
            count(*) filter (where ${tabWhere("bana", user.id)})::int as bana,
            count(*) filter (where ${tabWhere("bilgi", user.id)})::int as bilgi,
            count(*) filter (where ${tabWhere("acik", user.id)})::int as acik,
            count(*) filter (where ${tabWhere("cozulen", user.id)})::int as cozulen,
            count(*) filter (where ${tabWhere("kapandi", user.id)})::int as kapandi,
            count(*)::int as tum,
            count(*) filter (where t.origin = 'kullanici' and t.first_response_at is null and t.status in ('yeni', 'inceleniyor', 'bilgi_bekleniyor') and t.due_at < now())::int as gecikti,
            count(*) filter (where ${side === "destek" ? sql`t.last_party_at` : sql`t.last_support_at`} > coalesce(r.read_at, '-infinity'::timestamptz))::int as unread
          from support_tickets t left join support_reads r on r.ticket_id = t.id and r.user_id = ${user.id}
          where ${vis}`,
    );
    // Son 30 günde ilk yanıt süresi (dakika, medyan) ve memnuniyet ortalaması: yalnız denetim ekibinin göstergesi.
    const kpi = access.manage
      ? await one<{ median_min: number | null; resolved: number; rating: number | null; rated: number }>(
          tx,
          sql`select percentile_cont(0.5) within group (order by extract(epoch from (t.first_response_at - t.created_at)) / 60)
                       filter (where t.first_response_at is not null and t.origin = 'kullanici') as median_min,
                     count(*) filter (where t.resolved_at >= now() - interval '30 days')::int as resolved,
                     avg(t.rating)::float8 as rating, count(t.rating)::int as rated
              from support_tickets t
              where ${vis} and t.created_at >= now() - interval '30 days'`,
        )
      : null;
    const assignees = access.manage
      ? await rows<{ id: number; name: string }>(
          tx,
          sql`select distinct au.id, au.name from support_tickets t join users au on au.id = t.assigned_to where ${vis} order by au.name`,
        )
      : [];
    return { list, counts: c ?? { bekleyen: 0, bana: 0, bilgi: 0, acik: 0, cozulen: 0, kapandi: 0, tum: 0, gecikti: 0, unread: 0 }, kpi, assignees, access, side: side as "destek" | "taraf" };
  });
}

export type MessageRow = {
  id: number;
  side: "taraf" | "destek" | "sistem";
  kind: "mesaj" | "ic_not" | "olay";
  body: string;
  created_at: string;
  author_id: number | null;
  author: string | null;
  author_title: string | null;
  author_role: Role | null;
};
export type AttachmentRow = { id: number; message_id: number; file_name: string; size_bytes: number; sha256: string; internal: boolean };

/** Talep, yazışma ve ekler. Görünmüyorsa null. Açılışta okundu işaretlenir. */
export async function getTicket(user: AuthUser, id: number) {
  const access = supportAccess(user);
  return withScope(user.scope, async (tx) => {
    const t = await one<TicketRow & { resolution_note: string | null; rating_note: string | null; context: Record<string, string | null> | null; case_title: string | null; request_month: string | null }>(
      tx,
      sql`select ${TICKET_COLUMNS}, t.resolution_note, t.rating_note, t.context,
                 ${access.tenant ? sql`null::text` : sql`(select c.title from cases c where c.id = t.case_id)`} as case_title,
                 (select c.month::text from document_requests dr join cases c on c.id = dr.case_id where dr.id = t.request_id) as request_month,
                 0 as messages
          from support_tickets t ${TICKET_JOINS(user.id)}
          where t.id = ${id}`,
    );
    if (!t) return null;
    const party = isParty(user, t);
    if (!(access.manage || access.watch || party)) return null;
    const internal = access.manage;
    const messages = await rows<MessageRow>(
      tx,
      sql`select sm.id, sm.side, sm.kind, sm.body, sm.created_at, sm.author_id, au.name as author, au.title as author_title, au.role::text as author_role
          from support_messages sm left join users au on au.id = sm.author_id
          where sm.ticket_id = ${id} ${internal ? sql`` : sql`and sm.kind <> 'ic_not'`}
          order by sm.created_at, sm.id`,
    );
    const files = await rows<AttachmentRow>(
      tx,
      sql`select id::int as id, message_id, file_name, size_bytes, sha256, internal from support_attachments
          where ticket_id = ${id} ${internal ? sql`` : sql`and not internal`} order by id`,
    );
    // Okundu: talebin tarafı ve denetim ekibi için (izleyen yönetimin okuması kimseyi etkilemez ama kendi işareti için yazılır).
    await tx.execute(sql`insert into support_reads (ticket_id, user_id, read_at) values (${id}, ${user.id}, now())
                         on conflict (ticket_id, user_id) do update set read_at = excluded.read_at`);
    return { ticket: t, messages, files, access, party, unreadBefore: t.read_at };
  });
}

/** Denetim ekibindeki kullanıcılar (atama listesi). */
export async function getSupportAgents(user: AuthUser) {
  return withScope(user.scope, (tx) =>
    rows<{ id: number; name: string; title: string | null }>(
      tx,
      sql`select id, name, title from users where org_id = ${user.orgId} and is_active and role in ('denetci', 'sistem_yoneticisi') order by role desc, name`,
    ),
  );
}

/** Vaka ekranındaki "Destek yazışmaları" kartı. */
export async function getCaseTickets(user: AuthUser, caseId: number) {
  const access = supportAccess(user);
  return withScope(user.scope, (tx) =>
    rows<Pick<TicketRow, "id" | "subject" | "status" | "category" | "requester" | "tenant" | "updated_at" | "origin" | "last_party_at" | "last_support_at" | "read_at">>(
      tx,
      sql`select t.id, t.subject, t.status, t.category, ru.name as requester, tn.legal_name as tenant, t.updated_at, t.origin, t.last_party_at, t.last_support_at, r.read_at
          from support_tickets t join users ru on ru.id = t.requester_id left join tenants tn on tn.id = t.tenant_id
          left join support_reads r on r.ticket_id = t.id and r.user_id = ${user.id}
          where t.case_id = ${caseId} ${access.manage || access.watch ? sql`` : sql`and t.requester_id = ${user.id}`}
          order by t.created_at desc`,
    ),
  );
}

export type LinkOption = { unit_id: number; unit_code: string; brand: string; mall: string; mall_id: number; tenant_id: number };
export type NewTicketContext = {
  units: LinkOption[];
  caseRef: { id: number; title: string; unit_id: number; tenant_id: number; mall_id: number; month: string; unit_code: string; brand: string } | null;
  requestRef: { id: number; case_id: number; unit_id: number; tenant_id: number; mall_id: number; month: string; unit_code: string; brand: string } | null;
  months: string[];
};

async function unitOptions(tx: Tx, mallIds: number[], tenant: boolean) {
  const today = todayIstanbul();
  return rows<LinkOption>(
    tx,
    sql`select distinct on (u.id) u.id as unit_id, u.code as unit_code, b.name as brand, m.name as mall, m.id as mall_id, l.tenant_id
        from leases l join units u on u.id = l.unit_id join brands b on b.id = l.brand_id join malls m on m.id = l.mall_id
        where l.start_date <= ${today} and l.end_date >= ${addMonths(today, -14)} ${tenant ? sql`` : sql`and ${mallIn("l.mall_id", mallIds)}`}
        order by u.id, l.start_date desc`,
  );
}

/** Yeni talep formunun bağlam seçenekleri: mağazalar, adresten gelen vaka ya da belge talebi, beyan dönemleri. */
export async function getNewTicketContext(user: AuthUser, mallIds: number[], p: { caseId?: number | null; requestId?: number | null }): Promise<NewTicketContext> {
  const access = supportAccess(user);
  const today = todayIstanbul();
  return withScope(user.scope, async (tx) => {
    const units = (await unitOptions(tx, mallIds, access.tenant)).sort((a, b) => a.mall.localeCompare(b.mall, "tr") || a.unit_code.localeCompare(b.unit_code, "tr"));
    const caseRef =
      p.caseId && !access.tenant && (can(user.role, "denetim.gor") || can(user.role, "kira.onayla"))
        ? await one<NonNullable<NewTicketContext["caseRef"]>>(
            tx,
            sql`select c.id, c.title, c.unit_id, c.tenant_id, c.mall_id, c.month::text as month, u.code as unit_code, b.name as brand
                from cases c join units u on u.id = c.unit_id join leases l on l.id = c.lease_id join brands b on b.id = l.brand_id where c.id = ${p.caseId}`,
          )
        : null;
    const requestRef = p.requestId
      ? await one<NonNullable<NewTicketContext["requestRef"]>>(
          tx,
          sql`select r.id, r.case_id, r.unit_id, r.tenant_id, r.mall_id, c.month::text as month, u.code as unit_code, b.name as brand
              from document_requests r join cases c on c.id = r.case_id join units u on u.id = r.unit_id join leases l on l.id = c.lease_id join brands b on b.id = l.brand_id
              where r.id = ${p.requestId}`,
        )
      : null;
    const last = monthStart(addMonths(today, -1));
    const months = Array.from({ length: 15 }, (_, i) => addMonths(last, -i));
    return { units, caseRef, requestRef, months };
  });
}

/** Bekleyen işler kutusu için sayılar. */
export async function getSupportInbox(tx: Tx, user: AuthUser, mallIds: number[]) {
  const access = supportAccess(user);
  if (access.manage) {
    const r = await one<{ waiting: number; late: number; mine: number }>(
      tx,
      sql`select count(*) filter (where ${tabWhere("bekleyen", user.id)})::int as waiting,
                 count(*) filter (where t.origin = 'kullanici' and t.first_response_at is null and t.status in ('yeni', 'inceleniyor') and t.due_at < now())::int as late,
                 count(*) filter (where ${tabWhere("bana", user.id)} and ${tabWhere("bekleyen", user.id)})::int as mine
          from support_tickets t where (t.mall_id is null or ${mallIn("t.mall_id", mallIds)})`,
    );
    return { kind: "destek" as const, waiting: r?.waiting ?? 0, late: r?.late ?? 0, mine: r?.mine ?? 0, info: 0, replies: 0 };
  }
  const vis = access.tenant ? sql`true` : sql`t.requester_id = ${user.id} and t.tenant_id is null`;
  const r = await one<{ info: number; replies: number }>(
    tx,
    sql`select count(*) filter (where t.status = 'bilgi_bekleniyor')::int as info,
               count(*) filter (where t.status <> 'bilgi_bekleniyor' and t.last_support_at > coalesce(r.read_at, '-infinity'::timestamptz))::int as replies
        from support_tickets t left join support_reads r on r.ticket_id = t.id and r.user_id = ${user.id}
        where ${vis} and t.status <> 'kapandi'`,
  );
  return { kind: "taraf" as const, waiting: 0, late: 0, mine: 0, info: r?.info ?? 0, replies: r?.replies ?? 0 };
}

/** Menüdeki "Destek" satırının sayısı: denetim ekibinde yanıt bekleyen, diğerlerinde okunmamış yanıt ve bilgi isteği. */
export async function getSupportBadge(user: AuthUser, mallIds: number[]): Promise<number> {
  if (!can(user.role, "destek.kullan")) return 0;
  try {
    const r = await withScope(user.scope, (tx) => getSupportInbox(tx, user, mallIds));
    return r.kind === "destek" ? r.waiting : r.info + r.replies;
  } catch {
    return 0;
  }
}


/** Rol adı (talep edenin yanında küçük yazı). */
export const roleLabel = (r: Role | null | undefined) => (r ? ROLE_LABELS[r] : "");
