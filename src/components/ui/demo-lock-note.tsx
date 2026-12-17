import { Lock } from "lucide-react";
import { getT } from "@/lib/i18n/server";
import { DEMO_LOCKED_MESSAGE } from "@/lib/demo";
import { cn } from "@/lib/utils";

/** Demoda kapalı olan bir formun yerine çıkan not (src/lib/demo.ts). */
export async function DemoLockNote({ text = DEMO_LOCKED_MESSAGE, className }: { text?: string; className?: string }) {
  const t = await getT();
  return (
    <div className={cn("flex items-start gap-2.5 rounded-[10px] border border-line bg-surface-2 px-3.5 py-3 text-[13px] text-ink-2", className)}>
      <Lock className="mt-0.5 size-4 shrink-0 text-ink-3" aria-hidden />
      <p>{t(text)}</p>
    </div>
  );
}
