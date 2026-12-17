"use client";

import { durationLabel } from "@/domain/support";
import { useLocale } from "@/lib/i18n/client";

/** Süre metni ("3 sa 20 dk" / "3 h 20 min"): seçili arayüz diline göre. */
export function Duration({ minutes }: { minutes: number }) {
  return <>{durationLabel(minutes, useLocale())}</>;
}
