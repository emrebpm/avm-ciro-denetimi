import { LogOut } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { can, isTenantRole, ROLE_LABELS, type Permission } from "@/lib/auth/rbac";
import { getSelectedMallIds, getUserMalls } from "@/server/context";
import { MobileNav, Sidebar, type NavIcon, type NavSection } from "@/components/layout/sidebar";
import { MallSwitcher } from "@/components/layout/mall-switcher";
import { logout } from "@/app/giris/actions";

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

  return (
    <div className="flex min-h-screen">
      <Sidebar sections={sections} productLabel={tenant ? "Ciro Beyan Portalı" : "AVM Ciro Denetimi"} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header data-topbar className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            {tenant ? (
              <span className="text-[13px] font-medium text-ink-2">{malls.map((m) => m.name).join(" · ")}</span>
            ) : (
              <MallSwitcher malls={malls.map((m) => ({ id: m.id, name: m.name }))} value={selected.value} />
            )}
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-[13px] font-semibold leading-tight text-ink">{user.name}</p>
              <p className="text-[12px] leading-tight text-ink-3">{ROLE_LABELS[user.role]}</p>
            </div>
            <span aria-hidden className="flex size-8 items-center justify-center rounded-full bg-brand-100 text-[12px] font-semibold text-brand-800">
              {user.name.split(" ").map((p) => p[0]).slice(0, 2).join("")}
            </span>
            <form action={logout}>
              <button type="submit" className="flex size-8 items-center justify-center rounded-[var(--radius-control)] text-ink-3 hover:bg-surface-2 hover:text-ink" title="Çıkış yap">
                <LogOut className="size-4" aria-hidden />
                <span className="sr-only">Çıkış yap</span>
              </button>
            </form>
          </div>
        </header>
        <MobileNav sections={sections} />
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
