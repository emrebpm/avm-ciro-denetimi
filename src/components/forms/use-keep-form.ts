"use client";

import { startTransition, useActionState, useRef, type FormEvent } from "react";

/**
 * Server Action formu, hata durumunda alanları silmeden: React 19 `<form action>` gönderimi bitince denetimsiz alanları
 * sıfırlar (sunucu hata döndürse bile). Burada gönderim onSubmit ile yapılır; form yalnız başarıda (istenirse) sıfırlanır.
 * Tıklanan düğmenin adı/değeri (ör. karar=onaylandi) FormData'ya eklenir.
 */
export function useKeepForm<S extends { ok?: boolean }>(action: (s: Awaited<S>, f: FormData) => Promise<S>, initial: Awaited<S>, opts: { resetOnSuccess?: boolean } = {}) {
  const [state, formAction, pending] = useActionState<S, FormData>(action, initial);
  const ref = useRef<HTMLFormElement>(null);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const fd = new FormData(form);
    if (submitter?.name) fd.set(submitter.name, submitter.value);
    startTransition(() => formAction(fd));
  };
  return { state, onSubmit, pending, ref, reset: () => (opts.resetOnSuccess ?? true) && ref.current?.reset() };
}
