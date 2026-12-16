"use client";

import { buttonClass } from "@/components/ui/button";

/**
 * Formdaki alanları belgeden hesaplanan değerlerle doldurur (ör. vaka kararında Z raporu farkı).
 * Kullanıcı değeri yine kendisi gönderir; düğme yalnız yazma işini kısaltır.
 */
export function FillFieldsButton({ fields, children }: { fields: Record<string, string>; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={buttonClass("secondary", "sm")}
      onClick={() => {
        let first: HTMLInputElement | null = null;
        for (const [id, value] of Object.entries(fields)) {
          const el = document.getElementById(id) as HTMLInputElement | null;
          if (!el) continue;
          el.value = value;
          first ??= el;
        }
        first?.focus();
      }}
    >
      {children}
    </button>
  );
}
