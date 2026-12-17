/** Kiracı daveti, ilk girişte şifre belirleme ve şifre sıfırlama; yükleme önizlemesi süzgeci (17.12.2026, parti 4). */
export const EN_INVITE: Record<string, string> = {
  // Kiracı davetleri kartı (Kullanıcılar)
  "Kiracı davetleri": "Tenant invitations",
  "Excel'deki kiracı e-postalarına toplu davet; kiracı ilk girişte kendi şifresini belirler": "Bulk invitations to the tenant e-mails from the Excel file; tenants choose their own password on first sign-in",
  "Davet edilebilir": "Can be invited",
  "Eksik / sorunlu": "Missing / blocked",
  Giriyor: "Signing in",
  "Davet edilecek": "To be invited",
  "Hesap açık, girmedi": "Account open, never signed in",
  "Davet bekliyor": "Invitation pending",
  "Başka hesapla giriyor": "Uses another account",
  "Hesap kapalı": "Account disabled",
  "E-posta başka hesapta": "E-mail used by another account",
  "E-posta yok": "No e-mail",
  "E-posta hatalı": "Invalid e-mail",
  "Kiracı süzgeci": "Tenant filter",
  "Görünen davet edilebilir kiracıların tümünü seç": "Select all invitable tenants shown",
  "{d} tarihine kadar": "until {d}",
  "Bu süzgeçte kiracı yok.": "No tenants in this filter.",
  "E-postası olmayan kiracılar için Excel'in Kiracılar sayfasına E-posta sütununu doldurup dosyayı yeniden yükleyin.":
    "For tenants without an e-mail, fill in the E-mail column on the Tenants sheet of the Excel file and upload it again.",
  "Demoda davet gönderilmez: hesaplar bütün ziyaretçilerde ortak. Pilot ortamında bu listeden tek tıkla davet bağlantısı oluşturulur.":
    "No invitations are sent in the demo: the accounts are shared by all visitors. In the pilot environment this list creates invitation links in one click.",
  "Bağlantıyı kiracıya e-postayla da gönder": "Also e-mail the link to the tenant",
  "E-posta servisi bu ortamda tanımlı değil; bağlantıları listeden indirip kendiniz iletin.": "No e-mail service is configured here; download the links and send them yourself.",
  "Bağlantılar oluşturuluyor…": "Creating links…",
  "Seçilen {n} kiracıya davet bağlantısı oluştur": "Create invitation links for {n} selected tenants",
  "{n} kiracıya davet bağlantısı oluşturuldu, {s} e-posta gönderildi.": "Invitation links created for {n} tenants; {s} e-mails sent.",
  "{n} kiracıya davet bağlantısı oluşturuldu.": "Invitation links created for {n} tenants.",
  "Bağlantılar güvenlik için yalnız şimdi gösterilir. Kiracılara iletmek için listeyi indirin; her bağlantı 14 gün ve bir kez geçerli.":
    "For security the links are shown only now. Download the list to pass them on; each link works once and for 14 days.",
  "{n} e-posta gönderilemedi; bu kiracılara bağlantıyı kendiniz iletin.": "{n} e-mails could not be sent; send the link to these tenants yourself.",
  "Bağlantıları indir (CSV)": "Download links (CSV)",
  Kopyalandı: "Copied",
  "Tümünü kopyala": "Copy all",
  "Listeye dön": "Back to the list",
  "e-posta gönderildi": "e-mail sent",
  "e-posta gönderilemedi": "e-mail failed",
  "{name} bağlantısını kopyala": "Copy link for {name}",
  Bağlantı: "Link",
  "Davet bağlantısı {d} tarihine kadar geçerli": "Invitation link valid until {d}",
  "İlk girişte şifre belirleyecek": "Sets password at first sign-in",
  "Davet edilecek kiracı seçin": "Select tenants to invite",
  "Bir seferde en çok 100 kiracı davet edilir; seçimi bölün": "At most 100 tenants can be invited at once; split the selection",
  "Seçilen kiracıların hiçbiri davet edilebilir durumda değil": "None of the selected tenants can be invited",

  // Davet / sıfırlama bağlantısı ekranı
  "Bağlantı geçerli değil": "This link is not valid",
  "Bağlantının süresi dolmuş, daha önce kullanılmış ya da yerine yenisi gönderilmiş olabilir. Davet bağlantısı 14 gün, şifre sıfırlama bağlantısı 2 saat geçerlidir.":
    "The link may have expired, been used already or been replaced by a newer one. Invitation links are valid for 14 days, password reset links for 2 hours.",
  "Kiracıysanız AVM yönetiminizden yeni davet isteyin. Şifrenizi daha önce belirlediyseniz giriş ekranından girin.":
    "If you are a tenant, ask your mall management for a new invitation. If you already set your password, sign in from the sign-in page.",
  "Giriş ekranı": "Sign-in page",
  "Şifreniz yalnız sizde kalır; AVM yönetimi ve BPM göremez.": "Your password stays with you; neither the mall management nor BPM can see it.",
  Davet: "Invitation",
  "Şifre sıfırlama": "Password reset",
  "Hoş geldiniz, {name}": "Welcome, {name}",
  "Yeni şifrenizi belirleyin": "Choose your new password",
  "Ciro beyanlarınızı bu ekrandan ileteceksiniz. Önce kendi şifrenizi belirleyin; ardından doğrudan giriş yaparsınız.":
    "You will submit your turnover reports here. First choose your own password; you are then signed in directly.",
  "Yeni şifre belirlendiğinde açık oturumlarınız kapanır ve bu cihazda yeniden giriş yapılır.": "When the new password is saved, your open sessions close and you are signed in again on this device.",
  "Giriş e-postanız": "Your sign-in e-mail",
  "Şifremi belirle ve gir": "Set my password and sign in",
  "Şifreyi kaydet ve gir": "Save password and sign in",
  "Yeni şifre": "New password",
  "Yeni şifre (tekrar)": "New password (again)",
  "En az 10 karakter; en az bir harf ve bir rakam.": "At least 10 characters, with at least one letter and one digit.",
  "Kaydediliyor…": "Saving…",
  "Şifreler aynı değil": "The passwords do not match",
  "Şifre en az 10 karakter olmalı": "The password must be at least 10 characters",
  "Şifre çok uzun": "The password is too long",
  "Şifrede en az bir harf ve bir rakam olmalı": "The password needs at least one letter and one digit",
  "Bağlantının süresi dolmuş ya da daha önce kullanılmış. AVM yönetiminizden yeni bağlantı isteyin.": "The link has expired or was already used. Ask your mall management for a new one.",
  "Bağlantı az önce kullanıldı. Giriş ekranından yeni şifrenizle girin.": "The link was just used. Sign in with your new password.",

  // İlk girişte şifre belirleme
  "İlk giriş": "First sign-in",
  "Kendi şifrenizi belirleyin": "Choose your own password",
  "Geçici şifreyle girdiniz. Devam etmeden önce yalnız sizin bildiğiniz bir şifre belirleyin; diğer cihazlardaki oturumlarınız kapanır.":
    "You signed in with a temporary password. Before continuing, choose a password only you know; sessions on other devices are closed.",
  "Şifremi kaydet ve devam et": "Save my password and continue",
  "Bu hesap benim değil, çıkış yap": "This is not my account, sign out",
  "Yönetici tarafından verilen geçici şifreden farklı bir şifre seçin": "Choose a password different from the temporary one you were given",
  "Önce kendi şifrenizi belirleyin": "Choose your own password first",

  // Şifremi unuttum
  "Giriş ekranına dön": "Back to sign-in",
  "Hesabınızın e-posta adresini yazın; yeni şifre belirleme bağlantısını gönderelim.": "Enter your account's e-mail address and we will send you a link to choose a new password.",
  "Bu ortamda şifre e-postayla sıfırlanmıyor.": "Passwords are not reset by e-mail in this environment.",
  "Kiracıysanız AVM yönetiminize yazın: Kullanıcılar ekranından size yeni davet bağlantısı gönderirler. AVM çalışanıysanız kurumunuzun sistem yöneticisi geçici şifre verir; ilk girişte kendi şifrenizi belirlersiniz.":
    "If you are a tenant, write to your mall management: they send you a new invitation link from the Users page. If you work for the mall, your system administrator issues a temporary password and you choose your own at first sign-in.",
  "Yöneticinize ulaşamıyorsanız": "If you cannot reach your administrator, contact",
  "Gönderiliyor…": "Sending…",
  "Sıfırlama bağlantısı gönder": "Send reset link",
  "Geçerli bir e-posta girin": "Enter a valid e-mail address",
  "Bu adres kayıtlıysa birkaç dakika içinde şifre sıfırlama bağlantısı gelecek. Bağlantı 2 saat geçerli. Gelmezse istenmeyen e-posta klasörüne bakın ya da AVM yönetiminize yazın.":
    "If this address is registered, a password reset link will arrive within a few minutes. The link is valid for 2 hours. If it does not arrive, check your spam folder or write to your mall management.",

  // Yükleme önizlemesi süzgeci
  "Satırları süz": "Filter rows",
  Tekrar: "Duplicate",
  "Eşleşmesi belirsiz": "Ambiguous match",
  Uyarı: "Warning",
  "İlk 300 satır gösteriliyor; tümü için dosyayı bölerek yükleyin.": "Showing the first 300 rows; split the file to see them all.",
  "Dosyaları süz": "Filter files",
  Kaydedilen: "Saved",

  // Açılış sayfası: Pilot nasıl işler
  Pilot: "Pilot",
  "Pilot nasıl işler?": "How does the pilot work?",
  "İlk sonuç 48 saatte.": "First results in 48 hours.",
  "Kendi verinizle açılan ayrı bir ortamda başlar. Kiracılardan hiçbir şey istemeden önce, elinizdeki iki dosyayla nereye bakılacağını gösteririz.":
    "It starts in a separate environment opened with your own data. Before asking tenants for anything, we show where to look using two files you already have.",
  "1. gün": "Day 1",
  "48 saat içinde": "Within 48 hours",
  "1. hafta": "Week 1",
  "pilot sonunda": "End of pilot",
  "İki dosya gönderirsiniz": "You send two files",
  "Kira sözleşmeleri ve son 24 ayın aylık ciro beyanları, Excel şablonumuzla. Sunucu ya da program kurulmaz.":
    "Lease contracts and the last 24 months of monthly sales reports, in our Excel template. No server or software to install.",
  "Ön tarama raporu": "Pre-screening report",
  "Hangi mağazalarda beyan emsalden ve sözleşmeden sapıyor, düzeyi ne, tahmini kira etkisi ne kadar. Yalnız bu iki dosyayla.":
    "Which stores report sales that deviate from peers and the contract, how serious it is and the estimated rent impact. Using only these two files.",
  "Kiracılar davet edilir": "Tenants are invited",
  "Dosyadaki e-postalara tek tıkla davet bağlantısı gider; kiracı kendi şifresini belirler, beyanını ve Z raporunu portaldan gönderir.":
    "Invitation links go to the e-mails in the file in one click; tenants choose their own password and send reports and Z reports through the portal.",
  "Doğrulanan fark faturalanır": "Verified gaps are invoiced",
  "Belgeyle doğrulanan fark vaka olur, sözleşmeye göre kiraya çevrilir ve ERP'ye aktarılır. Sonuç ön tarama raporuyla karşılaştırılır.":
    "A gap verified by documents becomes a case, is converted to rent under the contract and exported to the ERP. The result is compared with the pre-screening report.",
  "Ön tarama bulgu değil, önceliklendirmedir: Z raporu ve POS verisi geldikçe belgeye dayalı kontroller çalışır.":
    "Pre-screening is prioritisation, not a finding: document-based checks run as Z report and POS data arrive.",
  "Pilot için görüşelim": "Let's talk about a pilot",
};
