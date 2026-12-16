import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth/session";
import { getLegalFile } from "@/server/queries/legal";
import { toId } from "@/lib/utils";
import { PrintToolbar } from "@/components/print/print-toolbar";

/*
 * İhtarname, A4 (yazdır ya da PDF). Uygulama kabuğu olmadan açılır; metin birden çok sayfaya taşabilir.
 * Kâğıt her zaman açık renklidir. Taslak dosyada sayfanın üstünde "TASLAK" ibaresi basılır.
 */

type Props = { params: Promise<{ id: string }> };

const load = cache(async (raw: string) => {
  const user = await requirePermission("hukuk.gor");
  const id = toId(raw);
  if (!id) return null;
  return getLegalFile(user, id);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load((await params).id);
  if (!data) return { title: "İhtarname" };
  return { title: { absolute: `İhtarname - ${data.file.brand} ${data.file.unit_code} - #${data.file.id}` } };
}

const FORCE_LIGHT = `document.documentElement.removeAttribute('data-theme');document.documentElement.style.colorScheme='light'`;
const PAGE_CSS = `@page{size:A4;margin:0}`;

export default async function NoticePrintPage({ params }: Props) {
  const data = await load((await params).id);
  if (!data) notFound();
  const f = data.file;
  const [head, ...rest] = f.notice_text.split("\n");
  const titled = head.trim() === "İHTARNAME";
  const body = titled ? rest.join("\n").replace(/^\n+/, "") : f.notice_text;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: FORCE_LIGHT }} />
      <style>{PAGE_CSS}</style>
      <PrintToolbar backHref={`/hukuki/${f.id}`} />
      <article className="paper text-[12.5px] leading-[1.6] text-[#0e1113]" style={{ height: "auto", minHeight: "297mm", padding: "22mm 22mm 24mm", overflow: "visible" }} aria-label="İhtarname">
        {f.status === "taslak" ? <p className="mb-4 border border-[#cf222e] px-2 py-1 text-center text-[11px] font-semibold tracking-wide text-[#cf222e]">TASLAK · avukat kontrolünden geçmeden gönderilmez</p> : null}
        {titled ? <h1 className="mb-5 text-center text-[15px] font-bold tracking-[0.2em]">İHTARNAME</h1> : null}
        <pre className="whitespace-pre-wrap font-serif text-[12.5px] leading-[1.6]">{body}</pre>
      </article>
    </>
  );
}
