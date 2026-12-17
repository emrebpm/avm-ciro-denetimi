import Link from "next/link";
import { BPM } from "@/lib/brand";

export const metadata = { title: "KVKK Aydınlatma Metni" };

/**
 * Oturum gerektirmeyen aydınlatma metni. TASLAK: veri sorumlusu (AVM yönetimi) ve hukuk danışmanı
 * onayından önce yayın ortamında nihai metinle değiştirilmelidir.
 */
export default function PrivacyNoticePage() {
  return (
    <main className="mx-auto max-w-[760px] px-5 py-10 text-[14.5px] leading-relaxed text-ink">
      <p className="mb-6 rounded-[var(--radius-control)] border border-warn/40 bg-warn-bg px-4 py-3 text-[13px] text-ink-2">
        Taslak metin. Hukuki inceleme ve veri sorumlusu onayı tamamlanınca nihai metinle değiştirilecektir.
      </p>
      <h1 className="text-[22px] font-semibold">AVM Ciro Denetimi Platformu · KVKK Aydınlatma Metni</h1>
      <p className="mt-2 text-[13px] text-ink-3">6698 sayılı Kişisel Verilerin Korunması Kanunu 10. madde kapsamında</p>

      <h2 className="mt-8 text-[16px] font-semibold">1. Veri sorumlusu</h2>
      <p className="mt-2">
        Platformu kullanan alışveriş merkezi yönetim şirketi veri sorumlusudur. BPM Türkiye, platformu veri sorumlusu adına işleten veri işleyendir.
      </p>

      <h2 className="mt-6 text-[16px] font-semibold">2. İşlenen veriler</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Kimlik ve iletişim: ad soyad, kurumsal e-posta adresi, rol ve yetkili olunan mağazalar.</li>
        <li>İşlem güvenliği: oturum kayıtları, IP adresi, tarayıcı bilgisi, platformdaki işlemlerin denetim izi.</li>
        <li>Kiracı ticari verileri: ciro beyanları, Z raporu ve POS gün sonu özetleri, yüklenen belgeler. Bu veriler kural olarak tüzel kişiye aittir; gerçek kişi tacirlerde kişisel veri sayılır.</li>
      </ul>

      <h2 className="mt-6 text-[16px] font-semibold">3. Amaçlar ve hukuki sebepler</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>Kira sözleşmesindeki ciro kirasının hesaplanması ve sözleşmenin denetim maddesinin uygulanması: sözleşmenin ifası (m. 5/2-c).</li>
        <li>Muhasebe ve vergi kayıtlarının tutulması: hukuki yükümlülük (m. 5/2-ç).</li>
        <li>Platform güvenliği, yetkisiz erişimin önlenmesi ve denetim izi: meşru menfaat (m. 5/2-f).</li>
      </ul>

      <h2 className="mt-6 text-[16px] font-semibold">4. Aktarım</h2>
      <p className="mt-2">
        Veriler; AVM yönetiminin yetkili çalışanlarına, sözleşmede tanımlı bağımsız denetçilere ve yeminli mali müşavirlere, barındırma hizmeti alınan bulut sağlayıcısına ve
        yasal olarak yetkili kamu kurumlarına aktarılabilir. Barındırma sağlayıcısının sunucularının yurt dışında olması hâlinde aktarım, Kanun&apos;un 9. maddesindeki şartlara
        uygun olarak yapılır.
      </p>

      <h2 className="mt-6 text-[16px] font-semibold">5. Toplama yöntemi</h2>
      <p className="mt-2">Veriler platforma girilen formlar, Excel yüklemeleri, kiracının yetkilendirdiği ÖKC/POS ve ERP entegrasyonları üzerinden elektronik ortamda toplanır.</p>

      <h2 className="mt-6 text-[16px] font-semibold">6. Demo ortamındaki görüşme talebi</h2>
      <p className="mt-2">
        Demo ortamındaki &quot;Görüşme talep edin&quot; formuna yazdığınız ad soyad, kurum ve iletişim bilgisi için veri sorumlusu BPM Türkiye&apos;dir. Bu bilgiler yalnız sizinle
        görüşme planlamak ve teklif sürecini yürütmek için, açık talebinize dayanarak işlenir (m. 5/2-c, sözleşme kurulmasıyla doğrudan ilgili); üçüncü kişilere aktarılmaz ve
        görüşme süreci bitince en geç bir yıl içinde silinir. IP adresiniz kaydedilmez; yalnız formun kötüye kullanımını sınırlamak için geri döndürülemez kısa özeti tutulur.
      </p>

      <h2 className="mt-6 text-[16px] font-semibold">7. Haklarınız</h2>
      <p className="mt-2">
        Kanun&apos;un 11. maddesindeki haklarınız (bilgi talep etme, düzeltme, silme, itiraz vb.) için veri sorumlusuna ya da{" "}
        <a href={`mailto:${BPM.support}`} className="underline underline-offset-2">
          {BPM.support}
        </a>{" "}
        adresine başvurabilirsiniz.
      </p>

      <p className="mt-10 text-[13px]">
        <Link href="/giris" className="underline underline-offset-2">
          Giriş ekranına dön
        </Link>
      </p>
    </main>
  );
}
