# Kumdan Kale

Tarayıcıda çalışan, dokunmatik destekli 3B kumdan kale oyunu. Çocuk kalıplarla kule, sur ve köprü basar, bunları üst üste koyar, kumu kazar ve denizden kanal açıp kalenin etrafına su çeker.

Derleme adımı ve dış bağımlılık yoktur. three.js 0.172.0 `vendor/` klasöründedir. Yalnızca yazı tipi internetten gelir; bağlantı yoksa sistem yazı tipi kullanılır.

## Çalıştırma

```bash
cd kumdan_kale
npm start          # python3 -m http.server 8080
```

- Bilgisayarda: `http://localhost:8080`
- Aynı ağdaki telefonda: `http://<bilgisayarın IP adresi>:8080`

`index.html` dosyası çift tıklanarak açılmaz; tarayıcılar ES modüllerini `file://` üzerinden yüklemez. Kalıcı yayın için klasörün herhangi bir statik sunucuya kopyalanması yeterlidir (`tests/` ve `package.json` gerekmez).

WebGL 2 destekleyen bir tarayıcı gerekir.

## Oynanış

| Araç | Ne yapar |
|---|---|
| Kalıp | 15 kalıptan birini kuma veya başka bir yapının üstüne basar. Sur kalıbı iki nokta arasında sürüklenir. |
| Kaz | Kumu kazar. Denizden başlayan kanala su dolar. Yapıya dokununca pencere veya tünel oyar. |
| Dök | Kum döker, tepe yapar. |
| Damlat | Islak kum damlatarak sivri kuleler oluşturur. |
| Düzle | Kumu düzleştirir ve sıkıştırır. |
| Su | Kovayla su döker. |
| Süsle | Bayrak, flama, deniz kabuğu, taş, yosun ve dal yerleştirir. |
| Düzenle | Yapıyı taşır, döndürür, boyutlandırır, kopyalar veya yıkar. |

Kamera: iki parmakla kaydırma, yakınlaştırma ve çevirme. Farede sağ tuş döndürür, tekerlek yakınlaştırır. Klavyede `1`-`8` araç seçer, `Q`/`E` döndürür, `Ctrl+Z`/`Ctrl+Y` geri alır ve yineler.

Kumsal tarayıcının IndexedDB deposuna kendiliğinden kaydedilir. Sunucuya veri gönderilmez.

## Adres parametreleri

| Parametre | Değer |
|---|---|
| `kalite` | `akici`, `dengeli`, `yuksek` (verilmezse cihaza göre seçilir) |
| `saat` | `oglen`, `ikindi`, `gunbatimi` |
| `bos` | Boş kumsalla başlar |
| `ornek` | Örnek kaleyle başlar |
| `sabit` | Kare hızına göre çözünürlük ayarını kapatır (test için) |

## Yapı

```
js/core/     Tarayıcıdan bağımsız mantık: kum ve su benzetimi, kalıp geometrisi
js/render/   Görüntü: kum, su, gökyüzü, gölge, son işlem
js/app/      Oyun kuralları, girdi, kamera, ses, kayıt, arayüz
js/main.js   Parçaları bağlayan ana döngü
```

- **Kum** (`core/field.js`): yükseklik alanı. Kuru ve gevşek kum duruş açısını aşınca kayar, sıkışmış veya ıslak kum daha dik durur.
- **Su** (`core/field.js`): sığ su çözücüsü. Kanala dolan su canlandırma değil, hesap sonucudur.
- **Kalıplar** (`core/molds.js`, `core/sdf.js`): işaretli uzaklık alanı (signed distance field) olarak tanımlanır, bu sayede her yapı sonradan oyulabilir.
- `core/beach.js` içindeki `bend` ve `swell` işlevlerinin gölgelendirici (shader) karşılıkları `render/glsl.js` içindedir. Biri değişirse diğeri de değişmelidir.

Yeni kalıp eklemek için `core/molds.js` içindeki `MOLDS` listesine tanım eklenir; tepsi ve küçük resim kendiliğinden oluşur.

## Testler

```bash
npm test                                              # kum, su ve kalıp mantığı
node tests/e2e/oyun.mjs http://localhost:8080         # telefon boyutunda dokunmatik oynanış, Playwright gerekir
```

## Bilinen sınırlar

- Testler yazılım tabanlı GPU ile yapılmıştır. Gerçek telefonlarda kare hızı ve iOS Safari davranışı doğrulanmalıdır. Takılma olursa menüden "Akıcı" kalite seçilir.
- Kayıt tek tarayıcıya aittir. Tarayıcı verisi silinirse kumsal da silinir.
- Su köprünün, kapının ve zemine kadar oyulmuş tünellerin altından geçer. Yerden yüksekte açılan pencereden su ancak pencere eşiğine ulaşınca akar.
