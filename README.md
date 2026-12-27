# Günlük

Apple işlemcili Mac'ler (M1, M2 ve sonrası) için şifreli, tamamen yerel günlük uygulaması.

## Kurulum

macOS 13 (Ventura) veya daha yenisi gerekir. Başka bir program kurman gerekmez.

1. Bu depoyu GitHub'da **Code → Download ZIP** ile indir ve ZIP'e çift tıklayıp aç.
2. **Terminal** uygulamasını aç, `bash ` yaz (sonunda bir boşluk olsun).
3. Açılan klasördeki `kur.sh` dosyasını Terminal penceresine sürükle ve Enter'a bas.

Betik, uygulamanın altyapısını (Electron, yaklaşık 120 MB) bir kez indirir, doğrular ve
uygulamayı **Uygulamalar** klasörüne `Gunluk` adıyla kurar. Güncellemek için aynı adımları
yinele; yazıların yerinde kalır.

## Nasıl çalışır?

- **Şifre:** Uygulama her açılışta şifre ister. 10 dakika dokunulmazsa, ekran kilitlenince veya
  Mac uykuya geçince kendiliğinden kilitlenir. Elle kilitlemek için ⌘L.
- **Yazma:** Yalnızca bugünün sayfasına yazılır ve yazdıkça kaydedilir. Gün boyunca
  düzeltebilirsin; gece yarısından sonra o sayfa salt okunur olur. Boş geçmiş günlere de
  sonradan yazı eklenemez.
- **Takvim:** Yazı yazdığın günler kalın ve noktalı görünür. Güne tıklayınca yazısı açılır.
- **Arama (⌘F):** Yazıların tamamında arar. Büyük/küçük harf ve Türkçe karakter fark etmez
  (`ogretmen`, "Öğretmen"i bulur). Birden çok kelime ve `mart 2026` gibi tarihler de yazılabilir.

## Verilerin

Bütün yazılar tek bir şifreli dosyadadır:

    ~/Library/Application Support/Gunluk/gunluk.kasa

- Dosya AES-256-GCM ile şifrelenir; anahtar, şifrenden scrypt ile türetilen bir anahtarla korunur.
- Uygulama ağa çıkmaz; ağ istekleri uygulamanın içinde engellenir.
- **Şifreni unutursan yazıların kurtarılamaz.** Arka kapı veya sıfırlama yoktur.
- **Yedekle** düğmesi bu şifreli dosyanın bir kopyasını seçtiğin yere kaydeder. Yeni bir Mac'te
  ilk ekrandaki "Yedeğim var, onu yükle" ile geri yüklersin.

Geçmişin değiştirilememesi uygulamanın kuralıdır. Bilgisayarının saatini değiştiren ya da
şifreni bilip dosyayla kendi yazdığı bir programla oynayan biri bunu aşabilir.

## Geliştirme

    node --test test/*.test.js
