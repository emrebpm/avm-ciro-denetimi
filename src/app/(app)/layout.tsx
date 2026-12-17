import { requireUser } from "@/lib/auth/session";
import { can, isTenantRole, ROLE_LABELS, type Permission } from "@/lib/auth/rbac";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { Sidebar, Topbar, type NavIcon, type NavSection } from "@/components/layout/sidebar";
import { ShellStateProvider } from "@/components/layout/shell-state";
import { cookies } from "next/headers";
import { parseSidebar, SIDEBAR_COOKIE } from "@/lib/prefs";
import { MallSwitcher } from "@/components/layout/mall-switcher";
import { SetupBanner } from "@/components/layout/setup-banner";
import { getDataState } from "@/server/queries/setup-state";
import { Tx } from "@/components/ui/tx";
import { formatDate, toIstanbulDateString } from "@/lib/format";

type Item = { href: string; label: string; icon: NavIcon; perm: Permission };

const MALL_NAV: { title?: string; items: Item[] }[] = [
  {
    items: [
      { href: "/panel", label: "Genel bakış", icon: "LayoutDashboard", perm: "panel.gor" },
      { href: "/denetim", label: "Denetim masası", icon: "ShieldAlert", perm: "denetim.gor" },
      { href: "/vakalar", label: "Vakalar", icon: "FolderSearch", perm: "denetim.gor" },
      { href: "/denetim-plani", label: "Denetim planı", icon: "CalendarRange", perm: "plan.gor" },
      { href: "/magazalar", label: "Mağazalar", icon: "Store", perm: "magaza.gor" },
      { href: "/kiraci-karnesi", label: "Kiracı karnesi", icon: "Gauge", perm: "karne.gor" },
      { href: "/asistan", label: "Soru sor", icon: "MessageSquareText", perm: "rapor.gor" },
    ],
  },
  {
    title: "Denetim testleri",
    items: [
      { href: "/istatistik", label: "İstatistiksel testler", icon: "Sigma", perm: "denetim.gor" },
      { href: "/saha-testleri", label: "Saha testleri", icon: "ClipboardList", perm: "denetim.gor" },
      { href: "/saha-kanitlari", label: "Saha kanıtları", icon: "Camera", perm: "denetim.gor" },
      { href: "/mutabakat", label: "Belge mutabakatı", icon: "FileCheck2", perm: "denetim.gor" },
    ],
  },
  {
    title: "Ciro ve kira",
    items: [
      { href: "/beyanlar", label: "Beyan takibi", icon: "ClipboardCheck", perm: "beyan.takip" },
      { href: "/raporlar", label: "Dönem raporları", icon: "BarChart3", perm: "rapor.gor" },
      { href: "/ciro-kirasi", label: "Ciro kirası", icon: "Receipt", perm: "kira.gor" },
      { href: "/omnikanal", label: "Omnikanal satış", icon: "Shuffle", perm: "omnikanal.gor" },
      { href: "/sozlesmeler", label: "Sözleşmeler", icon: "FileText", perm: "sozlesme.gor" },
      { href: "/hukuki", label: "Hukuki takip", icon: "Scale", perm: "hukuk.gor" },
    ],
  },
  {
    title: "Veri",
    items: [
      { href: "/veri-kaynaklari", label: "Dış veri kaynakları", icon: "Database", perm: "dis_veri.gor" },
      { href: "/entegrasyonlar", label: "Entegrasyonlar", icon: "Plug", perm: "entegrasyon.yonet" },
    ],
  },
  {
    title: "Yönetim",
    items: [
      { href: "/yonetim/kurallar", label: "Kurallar ve eşikler", icon: "SlidersHorizontal", perm: "kural.gor" },
      { href: "/yonetim/analiz", label: "Model doğrulama", icon: "Activity", perm: "kural.gor" },
      { href: "/yonetim/veri-aktarimi", label: "Veri aktarımı", icon: "Upload", perm: "sozlesme.yonet" },
      { href: "/yonetim/kullanicilar", label: "Kullanıcılar", icon: "Users", perm: "kullanici.yonet" },
      { href: "/yonetim/bildirimler", label: "Bildirimler", icon: "Mail", perm: "panel.gor" },
      { href: "/yonetim/denetim-izi", label: "Denetim izi", icon: "ScrollText", perm: "denetim_izi.gor" },
    ],
  },
];

const TENANT_NAV: { title?: string; items: Item[] }[] = [
  {
    items: [
      { href: "/portal", label: "Özet", icon: "Home", perm: "portal.gor" },
      { href: "/portal/beyan", label: "Beyan gir", icon: "PenLine", perm: "beyan.gir" },
      { href: "/portal/excel", label: "Excel ile yükleme", icon: "Upload", perm: "beyan.toplu" },
      { href: "/portal/belgeler", label: "Belgeler", icon: "FolderUp", perm: "belge.yukle" },
      { href: "/portal/talepler", label: "Talepler", icon: "Inbox", perm: "portal.gor" },
      { href: "/portal/raporlar", label: "Raporlarım", icon: "BarChart3", perm: "portal.gor" },
      { href: "/portal/entegrasyon", label: "Entegrasyon (API)", icon: "Plug", perm: "api_anahtari.yonet" },
    ],
  },
];

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const tenant = isTenantRole(user.role);
  const malls = await getUserMalls(user);
  const selected = await getSelectedMallIds(user);
  const sections: NavSection[] = (tenant ? TENANT_NAV : MALL_NAV)
    .map((s) => ({ title: s.title, items: s.items.filter((i) => can(user.role, i.perm)).map(({ href, label, icon }) => ({ href, label, icon })) }))
    .filter((s) => s.items.length);

  const productLabel = tenant ? "Ciro Beyan Portalı" : "AVM Ciro Denetimi";
  // Yayın sürümü: Railway derlemesindeki commit (destek talebinde hangi sürüm olduğu görülsün).
  const version = process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? null;
  const demo = process.env.DEMO_MODE === "true";
  // Demo tarihi sabitlenmişse (DEMO_TODAY) ve bugünden farklıysa kenar menüsündeki "Demo ortamı" ipucunda söylenir.
  const demoDate = demo && process.env.DEMO_TODAY && process.env.DEMO_TODAY !== toIstanbulDateString(new Date()) ? formatDate(process.env.DEMO_TODAY) : null;
  const shellUser = { name: user.name, role: ROLE_LABELS[user.role], demo, demoDate, version };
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
    <div className="min-h-screen bg-surface">
      <a
        href="#icerik"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-[6px] focus:border focus:border-line focus:bg-surface focus:px-3 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-brand-500 focus:shadow-[var(--shadow-pop)]"
      >
        <Tx>Ana içeriğe geç</Tx>
      </a>
      <Topbar sections={sections} productLabel={productLabel} scope={scope} drawerScope={drawerScope} user={shellUser} canSearchStores={can(user.role, "magaza.gor")} tenant={tenant} canAsk={!tenant && can(user.role, "rapor.gor")} />
      {empty ? <SetupBanner canImport={can(user.role, "sozlesme.yonet")} /> : null}
      <div className="flex">
        <Sidebar sections={sections} user={shellUser} />
        <main id="icerik" tabIndex={-1} className="min-w-0 flex-1 px-4 pt-4 pb-10 outline-none sm:px-6 lg:px-8 lg:pt-5">
          <div className="mx-auto w-full max-w-[1280px]">{children}</div>
        </main>
      </div>
    </div>
    </ShellStateProvider>
  );
}
