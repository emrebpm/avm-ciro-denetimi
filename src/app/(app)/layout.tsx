import { requireUser } from "@/lib/auth/session";
import { can, isTenantRole, ROLE_LABELS, type Permission } from "@/lib/auth/rbac";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { Sidebar, Topbar, type NavIcon, type NavSection } from "@/components/layout/sidebar";
import { MallSwitcher } from "@/components/layout/mall-switcher";

type Item = { href: string; label: string; icon: NavIcon; perm: Permission };

const MALL_NAV: { title?: string; items: Item[] }[] = [
  {
    items: [
      { href: "/panel", label: "Genel bakış", icon: "LayoutDashboard", perm: "panel.gor" },
      { href: "/denetim", label: "Denetim masası", icon: "ShieldAlert", perm: "denetim.gor" },
      { href: "/vakalar", label: "Vakalar", icon: "FolderSearch", perm: "denetim.gor" },
      { href: "/magazalar", label: "Mağazalar", icon: "Store", perm: "magaza.gor" },
    ],
  },
  {
    title: "Ciro ve kira",
    items: [
      { href: "/beyanlar", label: "Beyan takibi", icon: "ClipboardCheck", perm: "beyan.takip" },
      { href: "/raporlar", label: "Dönem raporları", icon: "BarChart3", perm: "rapor.gor" },
      { href: "/ciro-kirasi", label: "Ciro kirası", icon: "Receipt", perm: "kira.gor" },
      { href: "/sozlesmeler", label: "Sözleşmeler", icon: "FileText", perm: "sozlesme.gor" },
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
      { href: "/yonetim/kullanicilar", label: "Kullanıcılar", icon: "Users", perm: "kullanici.yonet" },
      { href: "/yonetim/denetim-izi", label: "Denetim izi", icon: "ScrollText", perm: "denetim_izi.gor" },
    ],
  },
];

const TENANT_NAV: { title?: string; items: Item[] }[] = [
  {
    items: [
      { href: "/portal", label: "Özet", icon: "Home", perm: "portal.gor" },
      { href: "/portal/beyan", label: "Günlük beyan", icon: "PenLine", perm: "beyan.gir" },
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
  const shellUser = { name: user.name, role: ROLE_LABELS[user.role], demo: process.env.DEMO_MODE === "true" };
  const scope = tenant ? (
    <div className="rounded-[8px] border border-line-strong/70 bg-surface px-2.5 py-2">
      <p className="text-[11.5px] text-ink-3">Kiracı olduğunuz AVM&apos;ler</p>
      <p className="truncate text-[13px] font-medium text-ink">{malls.map((m) => m.name).join(" · ")}</p>
    </div>
  ) : (
    <MallSwitcher malls={malls.map((m) => ({ id: m.id, name: m.name, city: m.city }))} value={selected.value} />
  );

  return (
    <div className="flex min-h-screen bg-canvas">
      <Sidebar sections={sections} productLabel={productLabel} scope={scope} user={shellUser} />
      <div className="flex min-w-0 flex-1 flex-col lg:py-2 lg:pr-2">
        <div data-shell className="flex min-h-screen flex-1 flex-col bg-surface lg:min-h-[calc(100vh-16px)] lg:rounded-[12px] lg:border lg:border-black/[0.07] lg:shadow-[0_1px_3px_rgba(14,17,19,0.05)]">
          <Topbar sections={sections} productLabel={productLabel} scope={scope} user={shellUser} canSearchStores={can(user.role, "magaza.gor")} />
          <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 pt-6 pb-10 sm:px-6 lg:px-8 lg:pt-7">{children}</main>
        </div>
      </div>
    </div>
  );
}
