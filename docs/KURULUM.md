# Sunucu kurulumu

> Durum notu: Docker Compose dosyalarının YAML sözdizimi okundu, ancak `docker compose config` çalıştırılamadı ve geliştirme ortamında Docker daemon olmadığından imajlar **derlenip çalıştırılmadı**. Uygulama bileşenleri (API, işçi, web, PostgreSQL, Redis) Docker dışında çalıştırılarak uçtan uca doğrulandı. İlk kurulumda `docker compose up --build` çıktısını kontrol edin.

## 1. Gereksinimler
Linux sunucu, Docker Engine + Compose eklentisi, en az 2 GB RAM, bir alan adı (DNS kaydı sunucuya işaret etmeli).

## 2. Yapılandırma
```bash
git clone https://github.com/velvetfoxgroup/ragyu-pazar-analiz.git && cd ragyu-pazar-analiz
cp .env.example .env && chmod 600 .env
```
`.env` içinde: `APP_DOMAIN`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD` (aynı parolaları `DATABASE_URL` ve `REDIS_URL` içine de yazın), `SETUP_TOKEN` (≥16 karakter). Rastgele değer: `openssl rand -base64 32`. **`.env` depoya eklenmez** (.gitignore'dadır). `SCRAPER_ALLOW_HOSTS` canlıda boş kalmalıdır.

## 3. Başlatma
```bash
docker compose up -d --build
docker compose ps                      # db, redis, api (healthy), worker, web, proxy
curl -k https://APP_DOMAIN/api/health  # {"status":"ok",...}
```
Veritabanı geçişleri API açılırken otomatik uygulanır (`migrations/`). Yalnızca `proxy` servisi 80/443 portlarını açar; **PostgreSQL ve Redis hiçbir porta yayınlanmaz**, yalnızca Docker iç ağından erişilir. Güvenlik duvarında yalnızca 80/443 (ve yönetim için SSH) açık olmalıdır.

## 4. HTTPS ve erişim sınırlama
- Genel alan adı: Caddy, Let's Encrypt sertifikasını otomatik alır/yeniler (80 ve 443 internetten erişilebilir olmalı).
- Şirket içi alan adı: `.env` → `TLS_MODE=tls internal` (Caddy'nin iç CA'sı; kök sertifikayı çalışan bilgisayarlarına güvenilir olarak ekleyin) veya `deploy/Caddyfile` içinde kendi sertifikanızı `tls /yol/cert.pem /yol/key.pem` ile tanımlayın.
- IT'nin verdiği pfx sertifikası: `./deploy/sertifika-kur.sh /yol/sertifika.pfx` (cert/key `deploy/certs/` altına çıkar, `TLS_MODE=tls /certs/cert.pem /certs/key.pem` yazılır). `APP_DOMAIN` sertifikadaki ad olmalı.
- Yalnızca IP ile kurulum: `APP_DOMAIN=<sunucu IP>` ve `TLS_MODE=tls internal`; tarayıcıda uyarı bir kez geçilir. Tarayıcı IP ile girişte SNI göndermediğinden `deploy/Caddyfile` başındaki `default_sni {$APP_DOMAIN}` ayarı gereklidir (yoksa `curl -kv https://IP` → `tlsv1 alert internal error`).
- Erişimi yalnızca şirket ağı/VPN ile sınırlamak için `.env` → `ALLOWED_CIDRS="10.0.0.0/8 192.168.0.0/16"` (VPN çıkış adresleri dahil). Yetki verilmiş dış kullanıcılar için kendi sabit IP'lerini listeye ekleyin. Varsayılan herkese açıktır; **canlıda daraltın**. Ek katman olarak sunucu güvenlik duvarında da aynı kısıtı uygulayın.
- `COOKIE_SECURE=true` ve `TRUST_PROXY=true` canlıda açıktır.

## 5. İlk yönetici
Varsayılan kullanıcı veya şifre yoktur. Sistemde hiç kullanıcı yokken iki yoldan biri:
1. Tarayıcıda `https://APP_DOMAIN/kurulum` → `.env`'deki `SETUP_TOKEN`, kullanıcı adı, ad, şifre (≥10 karakter, harf+rakam). Kullanıcı oluştuktan sonra bu uç kapanır (409).
2. Komut satırı: `docker compose exec -it api node packages/core/dist/cli/create-admin.js` (şifre ekrana yazılmaz). Ortam değişkeniyle de verilebilir: `ADMIN_USERNAME`, `ADMIN_DISPLAY_NAME`, `ADMIN_PASSWORD`.
Kurulumdan sonra `SETUP_TOKEN` satırını `.env`'den silip `docker compose up -d` çalıştırabilirsiniz.

## 6. Çalışan hesabı açma
Yönetici → **Çalışan hesapları → Çalışan hesabı aç**: kullanıcı adı, ad soyad, rol. Sistem güvenli bir geçici şifre üretir ve **bir kez** gösterir; çalışana güvenli kanaldan iletin. Çalışan ilk girişte şifresini değiştirmek zorundadır. Her çalışanın ayrı hesabı olmalıdır; herkese açık kayıt yoktur.

| Rol | Yetki |
|---|---|
| Sistem yöneticisi | Hesaplar, kaynaklar, sistem ayarları, tüm veriler, denetim |
| E-ticaret editörü | Ürünler, rakip URL'leri, raporlar; başkasının eşleşmesini ve Ragyu fiyatını onaylar; kendi eklediği eşleşme ve gramaj düzeltmesi yönetici onayında; yeni kaynak/kaynak ayarı yönetici onayına gider; toplu tarama/okuma günde 3 kez, fazlası onaya düşer |
| Onay yetkilisi | Eşleşme ve gramaj düzeltmesi onayları, denetim kaydı okuma, "şimdi kontrol et" |
| Salt okunur yönetici | Panel ve raporlar; veri değiştiremez |

Yetkiler API'de her istekte denetlenir (arayüzde menü gizlemek tek başına yeterli sayılmaz).

## 7. Şifre sıfırlama
E-posta altyapısı yoktur. Yönetici → Çalışan hesapları → **Şifre sıfırla**: yeni geçici şifre üretilir, çalışanın açık oturumları kapanır, ilk girişte değişim zorunlu olur. Yönetici şifresini unutursa: `docker compose exec -it api node packages/core/dist/cli/create-admin.js` ile yeni bir yönetici açın (sunucuya erişim yetkisi gerektirir).

## 8. Yedekleme ve geri yükleme
```bash
./deploy/backup.sh /srv/yedekler      # pg_dump (-Fc), 30 günden eskileri siler
# cron örneği (her gece 03:00):  0 3 * * * cd /srv/ragyu-pazar-analiz && ./deploy/backup.sh /srv/yedekler
./deploy/restore.sh /srv/yedekler/ragyu-YYYYMMDD-HHMMSS.dump   # mevcut veritabanının üzerine yazar
```
Yedek dosyaları kullanıcı bilgisi (şifre özeti) içerir: şifreli diske/erişimi kısıtlı bir yere koyun ve **depoya eklemeyin**. Düzenli olarak bir test geri yüklemesi yapın. Redis yalnızca iş kuyruğudur; kaybı veri kaybı değildir (zamanlayıcı işleri yeniden kuyruğa alır).

## 9. İşletim
- Veri toplama işçisi API'den bağımsızdır: `docker compose restart worker`.
- Günlükler: `docker compose logs -f api worker`.
- Güncelleme: `git pull && docker compose up -d --build` (geçişler otomatik).
- Kaynak başına hız sınırı (`min_interval_ms`), zaman aşımı (10 sn), yanıt boyutu (2 MB), en çok 3 yönlendirme; yerel/dahili adresler ve bunlara yönlendirmeler engellenir.

## 10. Demo
Windows: `.\deploy\demo.ps1` (`.env`'i rastgele parolalarla üretir; adres http://localhost:8080). Elle: `.env` hazırlayıp (README) `docker compose -f docker-compose.yml -f docker-compose.demo.yml up -d --build` ardından `docker compose exec api node_modules/.bin/tsx apps/sample-site/seed.ts`. Demo, yerel sahte rakip sitelerini tarar; geçmiş fiyat gözlemleri örnek amaçlı üretilmiştir (`raw.method = demo-backfill`). Gerçek rakip sitelerde doğrulama yapılmamıştır.

## 11. Gerçek katalog ve rakip URL'lerini yükleme (önerilen sıra)
1. **Katalog:** İçe aktar → `data/ragyu-katalog.csv` (PriceRest raporlarından: gerçek ürün kodları aynen, Ragyu paket fiyatı). Gramaj kaynağı sütunu (`gramaj_kaynagi`): ürün adında yazıyorsa o; yoksa Ragyu paket fiyatı ÷ kg fiyatı oranından **türetilmiştir** (16 satır "standart dışı, doğrulayın" etiketli, 3 satır gramajsız → `adet`, kg kıyasına girmez). Türetilmiş gramajları ürün sorumlusuna doğrulatın.
2. **Rakip URL'leri:** İçe aktar → "Rakip URL'lerini toplu içe aktar" (PriceRest "Tüm Satıcı URL'leri" CSV). Kayıtlar *inceleme bekliyor*, URL'ler *pasif* açılır. Ragyu'nun kendi sitesi (`OWN_DOMAINS`, varsayılan ragyu.com.tr) atlanır.
2b. **Ragyu'nun kendi sayfaları (güncel fiyat):** Katalogdaki fiyatlar eskiyebilir; Ragyu fiyatı ragyu.com.tr ürün sayfalarından okunur. İçe aktar → "Ragyu ürün sayfalarını toplu içe aktar" (aynı PriceRest "Tüm Satıcı URL'leri" CSV'si; yalnızca Seller Name = ragyu.com.tr satırları alınır) veya sunucuda `docker compose exec api node_modules/.bin/tsx packages/core/src/cli/own-urls-import.ts veri/rakip-satici-urlleri.csv`. Ürün koduyla (SKU/ürün kodu) eşlenir; katalogda olmayan kodlar hata olarak listelenir. Tek tek eklemek/düzenlemek için ürün detayı → "Ragyu sayfası" sekmesi. İşçi her `OWN_CHECK_INTERVAL_MINUTES` (varsayılan 120) dakikada okur; bir ürünün birden fazla adresi varsa başarılı okunanların en düşüğü geçerli olur. Okunamazsa eski fiyat kalır, listede/ürün sayfasında uyarı görünür; fiyat `OWN_PRICE_JUMP_THRESHOLD` (varsayılan %50) üzerinde değişirse onay yetkilisi onaylayana kadar uygulanmaz. Site fiyatı olan varyantlarda katalog dosyası yeniden yüklense de fiyat ezilmez.
3. **Öneriler (isteğe bağlı):** "Rakip ürün önerilerini içe aktar" (PriceRest product_suggestions). Dosyadaki puana güvenilmez, yeniden hesaplanır; zayıflar alınmaz; hepsi *önerildi*.
4. **Adaptör doğrulama:** Şirket sunucusundan `npm run adapter:test -- <rakip ürün URL'si>` ile tek istekle ayrıştırmayı deneyin (veritabanına yazmaz). Fiyat bulunamazsa kaynak için `config.selectors` tanımlayın (Kaynaklar sayfası / API).
5. **Etkinleştirme:** Kaynaklar → "N pasif URL'yi etkinleştir" (kaynak bazında; ilk kontroller kaynağın istek aralığıyla kademelendirilir). Eşleşmeleri onay yetkilisi Eşleşmeler sayfasından onaylar; onaysızlar kıyasa girmez.


**Demo verisini gerçek veriden ayırma.** Demo kurulumu aynı katalogla birlikte 3 sahte rakip kaynağı ("… (demo)") yükler. Gerçek verilere geçmeden önce:
```
docker compose exec api node_modules/.bin/tsx packages/core/src/cli/demo-temizle.ts            # ne silineceğini sayar
docker compose exec api node_modules/.bin/tsx packages/core/src/cli/demo-temizle.ts --onayla   # siler
```
Yalnızca demo kaynakları ve onlara bağlı rakip ürün/URL/gözlem/uyarı silinir; katalog, kullanıcılar ve gerçek kaynaklar kalır (Docker dışında: `npm run demo:temizle [-- --onayla]`). Geri alınamaz; gerçek kurulumda önce yedek alın.

**Rakip URL CSV'sini yükleme:** İçe / dışa aktar → "Rakip URL'lerini toplu içe aktar" → PriceRest "Tüm Satıcı URL'leri" CSV'si (sütunlar `Product Code` ve `Seller URL`; diğer sütunlar yok sayılır). 363 satırlık dosyada 95 satır Ragyu'nun kendi sitesidir (atlanır), 268 rakip URL'si eklenir ve 9 kaynak kendi adaptörüyle otomatik oluşur. URL'ler *pasif*, eşleşmeler *inceleme bekliyor* açılır; kaynak kaynak etkinleştirin (bölüm 12).

## 12. Rakip site adaptörleri (kayıtlı sayfalarla yazıldı, canlı site ile DOĞRULANMADI)

Aşağıdaki siteler için özel adaptör vardır. Adaptörler yalnızca elle kaydedilmiş sayfa örnekleriyle (`tests/fixtures`) test edildi;
geliştirme ortamından gerçek sitelere erişilemediği için **canlı sitede çalıştığı doğrulanmadı**.

| Site | Adaptör anahtarı | Not |
|---|---|---|
| etineniyisi.com | `etineniyisi` | Gramaj sepet kutusundaki birim etiketinden ("400 gr"); etiket yoksa gramaj bilinmiyor sayılır |
| nebyandogal.com | `nebyandogal` | Fiyat sayfada "100 g" için yazılır; adaptör bunu paket miktarı olarak okur |
| organikasap.com | `organikasap` | Seçili varyantı sepet formundan okur; seçilemezse fiyat vermez |
| tazedirekt.com, macrocenter.com.tr | `tazedirekt`, `macrocenter` | Fiyat ve stok sayfadaki JSON-LD teklifinden, yedek olarak `og:price:amount`; gramaj başlıktan. Stok verisi yoksa "bilinmiyor" |
| migros.com.tr | `migros` | Aynı yapı; kaydedilen sayfada JSON-LD fiyatı var. Canlıda denenmedi |
| fumeci.com | `fumeci` | IdeaSoft microdata; birim ana ürün miktar kutusundan (kg) |
| dilekgurme.net | `dilekgurme` | KDV dahil fiyat (JSON-LD) |
| market.amasyaeturunleri.com.tr | `amasya` | Gramaj ürün adından ("500g") |

**Etkinleştirmeden önce (şirket sunucusunda):**

1. `npm run adapter:test -- <ürün-URL'si> <adaptör-anahtarı>` ile her site için 1–2 gerçek sayfayı deneyin. Fiyat, gramaj ve stok
   doğruysa devam edin; fiyat çıkmazsa komut hata koduyla biter ve hiçbir veri yazılmaz. `--dump` sayfayı dosyaya kaydeder.
2. Kaynaklar sayfasında **Site adaptörlerini ata** düğmesi (veya URL içe aktarımı sırasında otomatik) kaynağa adaptörü bağlar.
3. Ancak ondan sonra kaynağın pasif URL'lerini etkinleştirin (ilk kontroller kademeli başlar).
4. Bir sitenin şablonu değişirse adaptör fiyatı bulamaz; sayfa "geçersiz" olur ve Kaynaklar'da hata olarak görünür — yanlış fiyat yazılmaz.


## 13. Sunucuda yapılması gereken doğrulama (Docker imajları burada denenemedi)

Geliştirme ortamında Docker daemon yoktu: imajlar derlenmedi, Compose ile ayağa kaldırılmadı, Caddy/HTTPS ve yedek/geri yükleme betikleri gerçek sunucuda çalıştırılmadı. Uygulama kodu (API, işçi, web), PostgreSQL ile birlikte Docker dışında test edildi: 66 otomatik test, `npm audit` 0 açık, web üretim derlemesi ve `next start`. Sunucuda sırayla:

1. `docker compose config` hatasız çıkmalı (`.env` değişkenleri eksikse hangisinin eksik olduğunu söyler).
2. `docker compose up -d --build` — derleme hatasız bitmeli; `docker compose ps` çıktısında api "healthy" olmalı.
3. `./deploy/dogrula.sh https://APP_DOMAIN` — servisler, DB/Redis'in dışarıya kapalı olduğu, `.env` izinleri, HTTPS, oturumsuz API reddi ve yedek alma kontrolü. Tüm satırlar [OK] olmalı.
4. HTTPS: tarayıcıda alan adı açılıyor ve sertifika geçerli mi? (Genel alan adı: Let's Encrypt için 80/443 internetten erişilebilir olmalı. Şirket içi: `TLS_MODE=tls internal` ve kök sertifikayı güvenilir yapın.)
5. İlk yönetici: bölüm 5. Sonra bir çalışan hesabı açıp giriş yapın; çıkış yapın.
6. **Yedek geri yükleme denemesi** (veri yokken yapın): `./deploy/backup.sh /srv/yedekler`, bir ürün ekleyin, `./deploy/restore.sh <dosya>`; eklediğiniz ürün kaybolmalı (yedeğin alındığı ana dönülmüş demektir). Betikler bu ortamda yalnızca `bash -n` ile sözdizimi açısından denendi.
7. Bölüm 11 sırasıyla gerçek kataloğu ve URL'leri yükleyin, bölüm 12'deki gibi adaptörleri atayın, kaynakları tek tek etkinleştirin.
8. 24 saat sonra: Kaynaklar sayfasında her kaynağın "Son başarılı kontrol" zamanı güncel, "Hatalı" sayısı 0 veya anlaşılır nedenli olmalı; Günlük sayfasında bayat veri uyarısı olmamalı.
9. Sunucu yeniden başlatıldığında (`reboot`) tüm servisler kendiliğinden kalkmalı (`restart: unless-stopped`).

Bir adım başarısız olursa çıktıyı (`docker compose logs --tail=100 <servis>`) paylaşın.

## PDF raporları (Raporlar > Ürün karşılaştırma > "PDF indir")
- PDF, web uygulamasının baskı sayfasının (`/rapor-pdf`) API konteynerindeki başsız Chromium ile PDF'e çevrilmesiyle üretilir; ekran ve PDF aynı bileşenlerdir.
- İmaja Chromium ve Türkçe/₺ destekli yazı tipleri eklendi: güncelleme için `git pull && docker compose up -d --build` (imaj yeniden derlenir, ilk seferde uzun sürebilir).
- Ortam: `WEB_URL` (compose'ta `http://web:3000`), isteğe bağlı `CHROMIUM_PATH`, `PDF_CONCURRENCY` (varsayılan 2).
- Raporu görebilen tüm roller (`read`) PDF indirebilir; her indirme denetim kaydına `report.pdf_exported` olarak yazılır.
