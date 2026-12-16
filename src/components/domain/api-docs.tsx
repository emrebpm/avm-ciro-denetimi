/** API belgeleri: uç noktalar ve örnek istek (portal ve yönetim ekranında ortak). */
export function ApiDocs({ baseUrl, sampleUnit = "L-112", sampleKey = "avm_xxxxxxxx" }: { baseUrl: string; sampleUnit?: string; sampleKey?: string }) {
  const endpoints = [
    { method: "POST", path: "/api/v1/beyan/donem", scope: "beyan:donem", desc: "Dönem ciro beyanı: aylık, 3 aylık ya da yıllık (birim kodu, dönem türü, dönem, brüt/iade/indirim/net, KDV, tahsilat kırılımı, fiş adedi)" },
    { method: "POST", path: "/api/v1/okc/z-raporu", scope: "okc:z_raporu", desc: "ÖKC Z raporu (cihaz seri no, Z no, kümülatif toplam, KDV hariç toplam, kart/nakit, fiş adedi)" },
    { method: "POST", path: "/api/v1/pos/gun-sonu", scope: "pos:gun_sonu", desc: "Banka POS gün sonu (terminal kimliği, kart toplamı, işlem adedi, iade)" },
    { method: "GET", path: "/api/v1/saglik", scope: "—", desc: "Servis durumu" },
  ];
  const curl = `curl -X POST ${baseUrl}/api/v1/beyan/donem \\
  -H "Authorization: Bearer ${sampleKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "birimKodu": "${sampleUnit}", "donemTuru": "aylik", "donem": "2026-11",
    "brut": 15370215, "iade": 307500, "indirim": 462000, "net": 14600715,
    "kdv": 1460071.50, "nakit": 2040000, "kart": 13720786.50, "diger": 300000,
    "fisAdedi": 12360
  }'`;
  return (
    <div className="space-y-4 text-[13px]">
      <div className="overflow-x-auto">
      <table className="w-full min-w-[560px]">
        <thead>
          <tr className="text-left text-[11.5px] uppercase tracking-[0.03em] text-ink-3">
            <th className="pb-2 font-semibold">Uç nokta</th>
            <th className="pb-2 font-semibold">Yetki</th>
            <th className="pb-2 font-semibold">Açıklama</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {endpoints.map((e) => (
            <tr key={e.path}>
              <td className="py-2 pr-3 whitespace-nowrap">
                <span className={`mr-2 rounded px-1.5 py-0.5 text-[11px] font-semibold ${e.method === "POST" ? "bg-brand-50 text-brand-700" : "bg-[#eef0f3] text-ink-2"}`}>{e.method}</span>
                <code className="font-mono text-[12.5px]">{e.path}</code>
              </td>
              <td className="py-2 pr-3">
                <code className="text-[12px] text-ink-3">{e.scope}</code>
              </td>
              <td className="py-2 text-ink-2">{e.desc}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <div>
        <p className="mb-1.5 font-medium text-ink-2">Örnek istek</p>
        <pre className="overflow-x-auto rounded-[var(--radius-control)] bg-nav p-3 font-mono text-[12px] leading-relaxed text-[#dbe4f0]">{curl}</pre>
      </div>
      <ul className="list-disc space-y-1 pl-5 text-ink-3">
        <li>Yanıtlar: 201 alındı · 401 anahtar geçersiz · 403 yetki yok · 404 birim/cihaz bulunamadı · 409 aynı dönem beyanı ya da aynı Z no tekrar · 422 doğrulama hatası (alan bazında).</li>
        <li>Kabul edilen her istek gelen haliyle değiştirilemez ham kayıt olarak da saklanır; aynı birim ve dönem için ikinci beyan reddedilir (409), düzeltme portal üzerinden talep edilir.</li>
        <li>Brüt − iade − indirim = net kuralı ve tahsilat toplamı = net + KDV (%1 tolerans) kontrol edilir.</li>
      </ul>
    </div>
  );
}
