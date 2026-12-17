"use client";

import { useSyncExternalStore } from "react";

/** localStorage'daki bir değeri bileşen durumu gibi okur; writeStored ile yazılınca aynı sekmedeki okuyucular güncellenir. */
const EVENT = "avm:yerel-kayit";

export function writeStored(key: string, value: string) {
  localStorage.setItem(key, value);
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Sunucuda ve ilk çizimde null; tarayıcıda kayıtlı değer. */
export function useStored(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key),
    () => null,
  );
}

/** İlk çizimden sonra true (sunucu çiziminde gösterilmeyecek öğeler için). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
