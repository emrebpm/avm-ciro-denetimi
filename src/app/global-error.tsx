"use client";

/**
 * Kök düzende (layout) hata olursa gösterilen sayfa. Uygulamanın stilleri yüklenmez: biçim satır içi verilir.
 * Tarayıcının İngilizce "This page couldn't load" sayfası yerine Türkçe açıklama ve yenileme düğmesi.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const skew = error instanceof Error && /Server Action|Failed to find|ChunkLoadError|Loading chunk/i.test(error.message);
  return (
    <html lang="tr">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif", background: "#f4f6fa", color: "#172033" }}>
        <title>AVM Ciro Denetimi</title>
        <div style={{ background: "#0f1b33", color: "#fff", padding: "12px 20px", fontWeight: 600, fontSize: 15 }}>BPM · AVM Ciro Denetimi</div>
        <main style={{ maxWidth: 480, margin: "64px auto", padding: 24, background: "#fff", border: "1px solid #e3e8ef", borderRadius: 14 }}>
          <h1 style={{ fontSize: 18, margin: "0 0 8px" }}>{skew ? "Uygulama güncellendi" : "Sayfa açılamadı"}</h1>
          <p style={{ fontSize: 14, lineHeight: 1.5, color: "#5c667a", margin: 0 }}>
            {skew
              ? "Siz bu sayfadayken yeni sürüm yayına alındı. Sayfayı yenileyerek devam edin."
              : "Geçici bir sorun oluştu. Sayfayı yenileyin; sorun sürerse sistem yöneticisine aşağıdaki kodu iletin."}
          </p>
          {error.digest ? <p style={{ fontFamily: "ui-monospace, monospace", fontSize: 12, color: "#5c667a" }}>Hata kodu: {error.digest}</p> : null}
          <div style={{ marginTop: 20, display: "flex", gap: 8 }}>
            <button
              onClick={() => window.location.reload()}
              style={{ height: 36, padding: "0 16px", background: "#0e7c73", color: "#fff", border: 0, borderRadius: 8, fontWeight: 600, cursor: "pointer" }}
            >
              Sayfayı yenile
            </button>
            <a href="/panel" style={{ height: 36, lineHeight: "36px", padding: "0 16px", border: "1px solid #cdd5e0", borderRadius: 6, color: "#172033", textDecoration: "none" }}>
              Ana sayfaya dön
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
