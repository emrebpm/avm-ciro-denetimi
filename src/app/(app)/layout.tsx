import { requireUser } from "@/lib/auth/session";
import { can, isTenantRole, ROLE_LABELS, type Permission, type Role } from "@/lib/auth/rbac";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { Sidebar, Topbar, type NavIcon, type NavSection } from "@/components/layout/sidebar";
import { ShellStateProvider } from "@/components/layout/shell-state";
import { cookies } from "next/headers";
import { parseSidebar, SIDEBAR_COOKIE } from "@/lib/prefs";
import { MallSwitcher } from "@/components/layout/mall-switcher";
import { SetupBanner } from "@/components/layout/setup-banner";
import { getDataState } from "@/server/queries/setup-state";
import { getSupportBadge } from "@/server/queries/support";
import { Tx } from "@/components/ui/tx";
import { formatDate, toIstanbulDateString } from "@/lib/format";
import { isPresentationMode } from "@/lib/presentation";
import { withScope } from "@/db/scoped";
import { sql } from "drizzle-orm";
import type { AuthUser } from "@/lib/auth/session";

type Item = { href: string; label: string; icon: NavIcon; perm: Permission; tag?: string };
type Section = { title?: string; step?: number; hint?: string; collapsed?: boolean; items: Item[] };

/*
 * Menü denetim akışını baştan sona izler: veri girer → risk analizi hangi mağazaya bakılacağını söyler →
 * testler (güvenilirlik sırasıyla: belgeye dayalı üstte, istatistiksel en altta) → vaka, karar ve tahsilat → raporlama.
 * Yönetim ekranları en altta, numarasız.
 */
const MALL_NAV: Section[] = [
  {
    items: [
      { href: "/panel", label: "Genel bakış", icon: "LayoutDashboard", perm: "panel.gor" },
      { href: "/sihirbaz", label: "Denetim sihirbazı", icon: "Bot", perm: "sihirbaz.kullan", tag: "AI" },
      // Akışın dışında: denetim ekibiyle yazışma, sistem sorunu ve öneri (denetçi için gelen kutusu).
      { href: "/destek", label: "Destek", icon: "LifeBuoy", perm: "destek.kullan" },
    ],
  },
  {
    step: 1,
    title: "Veri toplama",
    hint: "Sözleşme, beyan, belge ve dış veriler sisteme buradan girer",
    items: [
      { href: "/veri-yukleme", label: "Veri yükleme rehberi", icon: "Upload", perm: "panel.gor" },
      { href: "/beyanlar", label: "Beyan takibi", icon: "ClipboardCheck", perm: "beyan.takip" },
      { href: "/sozlesmeler", label: "Sözleşmeler", icon: "FileText", perm: "sozlesme.gor" },
      { href: "/yonetim/veri-aktarimi", label: "Excel ile toplu aktarım", icon: "FileSpreadsheet", perm: "sozlesme.yonet" },
      { href: "/entegrasyonlar", label: "Entegrasyonlar (API)", icon: "Plug", perm: "entegrasyon.yonet" },
      { href: "/veri-kaynaklari", label: "Dış veri kaynakları", icon: "Database", perm: "dis_veri.gor" },
    ],
  },
  {
    step: 2,
    title: "Risk analizi",
    hint: "Kurallar ve modeller hangi mağazanın inceleneceğini gösterir; plan buna göre yapılır",
    items: [
      { href: "/denetim", label: "Denetim masası", icon: "ShieldAlert", perm: "denetim.gor" },
      { href: "/magazalar", label: "Mağazalar", icon: "Store", perm: "magaza.gor" },
      { href: "/denetim-plani", label: "Denetim planı", icon: "CalendarRange", perm: "plan.gor" },
    ],
  },
  {
    step: 3,
    title: "Denetim testleri",
    hint: "Güvenilirlik sırasıyla: belgeye dayalı testler üstte, istatistiksel testler en altta",
    items: [
      { href: "/mutabakat", label: "Ciro yeniden hesaplama", icon: "FileCheck2", perm: "denetim.gor" },
      { href: "/omnikanal", label: "Omnikanal satış", icon: "Shuffle", perm: "omnikanal.gor" },
      { href: "/saha-testleri", label: "Saha testleri", icon: "ClipboardList", perm: "denetim.gor" },
      { href: "/saha-kanitlari", label: "Saha kanıtları", icon: "Camera", perm: "denetim.gor" },
      { href: "/istatistik", label: "İstatistiksel testler", icon: "Sigma", perm: "denetim.gor" },
    ],
  },
  {
    step: 4,
    title: "Vaka ve tahsilat",
    hint: "Bulgudan vakaya, karardan ek kira tahakkukuna ve hukuki takibe",
    items: [
      { href: "/vakalar", label: "Vakalar", icon: "FolderSearch", perm: "denetim.gor" },
      { href: "/ciro-kirasi", label: "Ciro kirası", icon: "Receipt", perm: "kira.gor" },
      { href: "/hukuki", label: "Hukuki takip", icon: "Scale", perm: "hukuk.gor" },
    ],
  },
  {
    step: 5,
    title: "Raporlama ve karar",
    hint: "Kiracı karnesi, dönem raporları ve sorularınıza tablo ya da grafikle yanıt",
    items: [
      { href: "/kiraci-karnesi", label: "Kiracı karnesi", icon: "Gauge", perm: "karne.gor" },
      { href: "/raporlar", label: "Dönem raporları", icon: "BarChart3", perm: "rapor.gor" },
      { href: "/asistan", label: "Soru sor", icon: "MessageSquareText", perm: "rapor.gor" },
    ],
  },
  {
    title: "Yönetim",
    items: [
      { href: "/yonetim/kurallar", label: "Kurallar ve eşikler", icon: "SlidersHorizontal", perm: "kural.gor" },
      { href: "/yonetim/analiz", label: "Model doğrulama", icon: "Activity", perm: "kural.gor" },
      { href: "/yonetim/kullanicilar", label: "Kullanıcılar", icon: "Users", perm: "kullanici.yonet" },
      { href: "/yonetim/bildirimler", label: "Bildirimler", icon: "Mail", perm: "panel.gor" },
      { href: "/yonetim/denetim-izi", label: "Denetim izi", icon: "ScrollText", perm: "denetim_izi.gor" },
    ],
  },
];

const TENANT_NAV: Section[] = [
  {
    items: [
      { href: "/portal", label: "Özet", icon: "Home", perm: "portal.gor" },
      { href: "/portal/beyan", label: "Beyan gir", icon: "PenLine", perm: "beyan.gir" },
      { href: "/portal/excel", label: "Excel ile yükleme", icon: "Upload", perm: "beyan.toplu" },
      { href: "/portal/belgeler", label: "Belgeler", icon: "FolderUp", perm: "belge.yukle" },
      { href: "/portal/talepler", label: "Talepler", icon: "Inbox", perm: "portal.gor" },
      { href: "/portal/asistan", label: "Beyan asistanı", icon: "MessageSquareText", perm: "portal.gor" },
      { href: "/destek", label: "Destek", icon: "LifeBuoy", perm: "destek.kullan" },
      { href: "/portal/raporlar", label: "Raporlarım", icon: "BarChart3", perm: "portal.gor" },
      { href: "/portal/entegrasyon", label: "Entegrasyon (API)", icon: "Plug", perm: "api_anahtari.yonet" },
    ],
  },
];

/**
 * AVM yönetimi için sade menü: karar vereceği altı ekran üstte, denetim akışının bütün ekranları "Tüm modüller" altında
 * (ilk açılışta katlı). Denetçi, finans ve diğer roller 1–5 adımlı akışı görür.
 */
const SIMPLE_MENU: Partial<Record<Role, string[]>> = {
  avm_yonetimi: ["/panel", "/denetim", "/vakalar", "/ciro-kirasi", "/kiraci-karnesi", "/raporlar"],
};

function simplify(sections: NavSection[], hrefs: string[]): NavSection[] {
  const all = sections.flatMap((s) => s.items);
  const top = hrefs.map((h) => all.find((i) => i.href === h)).filter((i): i is NavSection["items"][number] => Boolean(i));
  const rest = all.filter((i) => !hrefs.includes(i.href));
  return [
    { items: top },
    ...(rest.length ? [{ title: "Tüm modüller", hint: "Veri toplama, risk analizi, denetim testleri, vaka ve raporlama ekranlarının hepsi", collapsed: true, items: rest }] : []),
  ];
}

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const tenant = isTenantRole(user.role);
  const malls = await getUserMalls(user);
  const selected = await getSelectedMallIds(user);
  // Destek satırındaki sayı: denetim ekibinde yanıt bekleyen talep, diğerlerinde okunmamış yanıt ve bilgi isteği.
  const supportBadge = await getSupportBadge(user, selected.ids);
  const flow: NavSection[] = (tenant ? TENANT_NAV : MALL_NAV)
    .map((s) => ({
      title: s.title,
      step: s.step,
      hint: s.hint,
      items: s.items.filter((i) => can(user.role, i.perm)).map(({ href, label, icon, tag }) => ({ href, label, icon, tag, badge: href === "/destek" && supportBadge ? supportBadge : undefined })),
    }))
    .filter((s) => s.items.length);
  const simple = SIMPLE_MENU[user.role];
  const sections = simple ? simplify(flow, simple) : flow;

  const productLabel = tenant ? "Ciro Beyan Portalı" : "AVM Ciro Denetimi";
  // Yayın sürümü: Railway derlemesindeki commit (destek talebinde hangi sürüm olduğu görülsün).
  const version = process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? null;
  const demo = process.env.DEMO_MODE === "true";
  // Demo tarihi sabitlenmişse (DEMO_TODAY) ve bugünden farklıysa kenar menüsündeki "Demo ortamı" ipucunda söylenir.
  const demoDate = demo && process.env.DEMO_TODAY && process.env.DEMO_TODAY !== toIstanbulDateString(new Date()) ? formatDate(process.env.DEMO_TODAY) : null;
  // Demo: "Görüşme talep edin" düğmesi (sunum modunda gizli) ve hikâye turu (Vadi, Lalezar AVM L-120).
  const presenting = demo && (await isPresentationMode());
  const story = demo && !tenant && can(user.role, "magaza.gor") ? await storyStore(user) : null;
  const shellUser = {
    name: user.name,
    role: ROLE_LABELS[user.role],
    demo,
    demoDate,
    version,
    cta: demo && !presenting,
    story: story ? { ...story, rent: can(user.role, "kira.gor"), cases: can(user.role, "vaka.yonet"), cta: !presenting } : null,
  };
  const sidebarMode = parseSidebar((await cookies()).get(SIDEBAR_COOKIE)?.value);
  // Yeni (pilot) ortam: sözleşme yüklenene kadar AVM ekranlarında yönlendirme şeridi.
  const empty = !tenant && !shellUser.demo && (await getDataState(user)).leases === 0;
  const mallList = malls.map((m) => ({ id: m.id, name: m.name, city: m.city }));
  const tenantMalls = malls.map((m) => m.name).join(", ");
  const scope = tenant ? <span className="truncate text-[14px] font-semibold">{tenantMalls}</span> : <MallSwitcher malls={mallList} value={selected.value} variant="header" />;
  const drawerScope = tenant ? (
    <div>
      <p className="text-[12px] text-ink-3">
        <Tx>Kiracı olduğunuz AVM&apos;ler</Tx>
      </p>
      <p className="text-[14px] font-semibold">{tenantMalls}</p>
    </div>
  ) : (
    <MallSwitcher malls={mallList} value={selected.value} />
  );

  return (
    <ShellStateProvider initialSidebar={sidebarMode}>
      {/*
       * Yüzen kart düzeni: buz grisi zemin üstünde ayrı kartlar. Masaüstünde (xl) solda yapışkan beyaz kenar menüsü,
       * sağda üst çubuk ve içerik; daha dar ekranda menü çekmeceye döner, üst çubuk yine ayrı bir kart olarak kalır.
       */}
      <div data-shell className="min-h-screen bg-canvas xl:flex xl:items-start xl:gap-5 xl:px-5">
        <a
          href="#icerik"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-[6px] focus:border focus:border-line focus:bg-surface focus:px-3 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-brand-500 focus:shadow-[var(--shadow-pop)]"
        >
          <Tx>Ana içeriğe geç</Tx>
        </a>
        <Sidebar sections={sections} user={shellUser} productLabel={productLabel} />
        <div className="min-w-0 flex-1">
          <Topbar sections={sections} productLabel={productLabel} scope={scope} drawerScope={drawerScope} user={shellUser} canSearchStores={can(user.role, "magaza.gor")} tenant={tenant} canAsk={!tenant && can(user.role, "rapor.gor")} />
          {empty ? <SetupBanner canImport={can(user.role, "sozlesme.yonet")} /> : null}
          <main id="icerik" tabIndex={-1} className="min-w-0 px-3 pt-5 pb-12 outline-none sm:px-5 sm:pt-6 xl:px-0">
            <div className="mx-auto w-full max-w-[1400px]">{children}</div>
          </main>
        </div>
      </div>
    </ShellStateProvider>
  );
}

/** Demodaki hikâye mağazası: Lalezar AVM L-120 (Vadi). Kullanıcının kapsamında değilse tur gösterilmez. */
async function storyStore(user: AuthUser): Promise<{ unitId: number; name: string; code: string } | null> {
  try {
    const rows = await withScope(user.scope, (tx) =>
      tx.execute<{ id: number; name: string; code: string }>(sql`
        select u.id, b.name, u.code from units u
        join malls m on m.id = u.mall_id
        join leases l on l.unit_id = u.id
        join brands b on b.id = l.brand_id
        where u.code = 'L-120' and m.code = 'LAL'
        order by l.start_date desc limit 1`),
    );
    const r = rows[0];
    return r ? { unitId: r.id, name: r.name, code: r.code } : null;
  } catch {
    return null;
  }
}
