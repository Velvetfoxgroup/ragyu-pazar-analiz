/**
 * Kullanım kılavuzunun TEK kaynağı. Uygulamadaki Yardım sayfası (/yardim) buradan okur.
 * Yeni özellik eklenince ilgili konuyu burada güncelleyin ya da yeni bir konu ekleyin; ekran görüntüleri apps/web/public/yardim/ altındadır.
 * Her konu: ne işe yarar (purpose), nasıl kullanılır (steps), sonuç nasıl okunur (reading), sık sorulanlar (faq).
 */
export type HelpGroup = 'start' | 'daily' | 'products' | 'reports' | 'data' | 'admin';
/** Konuyu kimlerin görebileceği: boş = herkes. */
export type HelpAccess = 'catalog:write' | 'user:manage' | 'audit:read' | 'not-viewer' | 'marketing:read';

export interface HelpImage {
  file: string;            // apps/web/public/yardim/<file>
  alt: string;
  caption: string;
  /** Küçük görüntüler büyütülmesin (piksel). */
  maxWidth?: number;
  /** Görüntü üzerindeki 1, 2, 3… numaraların açıklaması (sırayla). */
  marks?: string[];
}
export interface HelpSection {
  id: string;
  title: string;
  group: HelpGroup;
  access?: HelpAccess;
  /** Menüdeki sayfa adresi (varsa “Sayfayı aç” bağlantısı). */
  href?: string;
  summary: string;
  purpose: string;
  steps: string[];
  reading: string[];
  faq: { q: string; a: string }[];
  images: HelpImage[];
  /** Arama için: konuyla ilgili sözcükler ve halk arasında kullanılan eş anlamlılar. */
  keywords: string[];
}

export const GROUPS: Record<HelpGroup, { title: string; note?: string }> = {
  start: { title: 'Başlarken' },
  daily: { title: 'Günlük kullanım' },
  products: { title: 'Ürünler ve eşleşmeler' },
  reports: { title: 'Raporlar ve analizler' },
  data: { title: 'Veri ve kaynaklar' },
  admin: { title: 'Yönetici ve yetkili bölümü', note: 'Bu konular yalnızca ilgili sayfayı kullanma yetkisi olan çalışanlara görünür.' },
};

export const HELP: HelpSection[] = [
  // ───────────────────────── BAŞLARKEN ─────────────────────────
  {
    id: 'giris', group: 'start', href: '/login', title: 'Giriş yapma ve çıkış',
    summary: 'Kullanıcı adı ve şifrenizle girersiniz. Hesabı sistem yöneticisi açar, kayıt ekranı yoktur.',
    purpose: 'Uygulamaya yalnızca size tanımlanan kullanıcı adı ve şifreyle girilir. Böylece rakip fiyatlarına ve maliyet bilgilerine sadece yetkili çalışanlar ulaşır.',
    steps: [
      'Tarayıcıda şirketin verdiği adresi açın (şirket ağında veya VPN açıkken).',
      'Kullanıcı adınızı ve şifrenizi yazıp “Giriş yap” düğmesine basın.',
      'İlk girişte sistem sizden geçici şifrenizi değiştirmenizi ister (bkz. “Hesabım ve şifre değiştirme”). Değiştirmeden başka sayfalara geçemezsiniz.',
      'İşiniz bitince sol menünün altındaki “Çıkış” düğmesine basın. Bilgisayarı başkasıyla paylaşıyorsanız çıkış yapmayı unutmayın.',
    ],
    reading: [
      'Tarayıcı “bağlantı güvenli değil” uyarısı verebilir. Şirket sunucusu kendi sertifikasını kullandığı için bu normaldir; uyarıyı bir kez geçmeniz yeterlidir.',
      'Bir süre hiçbir şey yapmazsanız oturum güvenlik için kapanır ve giriş sayfasına dönersiniz. Uzun süre açık kalan oturumlar da otomatik kapanır.',
    ],
    faq: [
      { q: 'Kullanıcı adım yok, kendim hesap açabilir miyim?', a: 'Hayır. Hesapları yalnızca sistem yöneticisi açar. Yöneticinize ulaşın; size kullanıcı adı ve geçici bir şifre verecektir.' },
      { q: 'Şifremi unuttum.', a: 'Sistem yöneticisi “Çalışan hesapları” sayfasından şifrenizi sıfırlar ve size yeni bir geçici şifre verir. İlk girişte yine değiştirmeniz istenir.' },
      { q: 'Birkaç kez yanlış şifre yazdım ve giriş durdu.', a: 'Güvenlik için art arda yanlış denemeden sonra giriş bir süre kilitlenir. Biraz bekleyip doğru şifreyle tekrar deneyin; olmazsa yöneticiye haber verin.' },
      { q: 'Sayfa açılmıyor.', a: 'Şirket VPN’inin açık olduğundan emin olun. Uygulama yalnızca şirket ağından erişilebilir.' },
    ],
    images: [{ file: 'giris.png', alt: 'Çalışan girişi ekranı', caption: 'Giriş ekranı.', maxWidth: 440, marks: ['Kullanıcı adınız', 'Şifreniz', 'Giriş yap düğmesi'] }],
    keywords: ['giriş', 'login', 'oturum', 'şifre', 'kullanıcı adı', 'parola', 'çıkış', 'kilitlendi', 'sertifika', 'vpn', 'açılmıyor', 'kayıt ol', 'hesap'],
  },
  {
    id: 'hesabim', group: 'start', href: '/hesabim', title: 'Hesabım ve şifre değiştirme',
    summary: 'Kendi şifrenizi buradan değiştirirsiniz.',
    purpose: 'Geçici şifrenizi kendinize ait bir şifreyle değiştirmek ve ileride şifrenizi yenilemek için kullanılır.',
    steps: [
      'Sol menüden “Hesabım” sayfasını açın (ilk girişte otomatik açılır).',
      'Yeni şifrenizi iki kez yazın. Şifre en az 10 karakter olmalı; harf ve rakam içermelidir.',
      '“Şifreyi değiştir” düğmesine basın. “Şifreniz değiştirildi” mesajını görünce işlem tamamdır.',
    ],
    reading: ['Sayfanın üstünde adınız, kullanıcı adınız ve rolünüz yazar. Hangi sayfaları görebildiğiniz rolünüze bağlıdır (bkz. “Roller ve yetkiler”).'],
    faq: [
      { q: 'Şifre kurallarım neden kabul edilmiyor?', a: 'En az 10 karakter, içinde hem harf hem rakam olmalı. Önceki şifrenizle aynı olmaması da iyi olur.' },
      { q: 'Şifreyi değiştirince başka cihazlardaki oturumum ne olur?', a: 'Güvenlik için şifre değiştirildiğinde başka yerlerdeki oturumlar kapanabilir; gerekirse yeniden giriş yapın.' },
    ],
    images: [{ file: 'hesabim.png', alt: 'Hesabım ekranı', caption: 'Hesabım sayfası.', marks: ['Yeni şifre alanları', 'Şifreyi değiştir düğmesi'] }],
    keywords: ['şifre değiştir', 'parola', 'hesabım', 'şifremi unuttum', 'geçici şifre', 'yeni şifre', 'güvenlik'],
  },
  {
    id: 'roller', group: 'start', title: 'Roller ve yetkiler',
    summary: 'Dört rol vardır: sistem yöneticisi, e-ticaret editörü, onay yetkilisi ve salt okunur yönetici.',
    purpose: 'Herkes yalnızca işine yarayan ekranları görür ve yalnızca yetkisi olan işlemleri yapar. Menüde göremediğiniz bir sayfa sizin rolünüze açık değildir.',
    steps: [
      'Rolünüzü sol menünün altında, adınızın altında görebilirsiniz.',
      'Bir işlem düğmesi görünmüyorsa ya da pasifse, o işlem rolünüze kapalıdır. Gerekirse yöneticinizden rol değişikliği isteyin.',
    ],
    reading: [
      'Sistem yöneticisi: hesapları, kaynakları, tüm veriyi ve işlem kaydını yönetir.',
      'E-ticaret editörü: ürünleri, rakip bağlantılarını ve raporları kullanır; başkasının eklediği eşleşmeleri ve Ragyu sitesinden okunan fiyatları onaylar. Kendi eklediği eşleşmeyi ve gramaj düzeltmesini sistem yöneticisi onaylar. Yeni kaynak ekleme ve kaynak ayarı değişikliği “Onay istekleri” sayfasından yönetici onayına gider. Toplu taramayı ve Ragyu sayfalarını toplu okumayı günde 3 kez başlatabilir; fazlası yönetici onayına düşer.',
      'Onay yetkilisi: eşleşmeleri ve gramaj düzeltmelerini onaylar, “şimdi kontrol et” komutunu verir.',
      'Salt okunur yönetici: gösterge panelini ve raporları görür, hiçbir şeyi değiştiremez. Maliyet ve “Fiyat önerisi ve marj” sayfası bu rolden gizlidir.',
    ],
    faq: [
      { q: 'Neden “Fiyat takibi” altında “Fiyat önerisi ve marj” sekmesini göremiyorum?', a: 'Bu sayfa maliyet bilgisi içerdiği için salt okunur yöneticilere kapalıdır.' },
      { q: 'Rolümü kim değiştirir?', a: 'Yalnızca sistem yöneticisi, “Çalışan hesapları” sayfasından.' },
    ],
    images: [],
    keywords: ['rol', 'yetki', 'izin', 'editör', 'onay yetkilisi', 'salt okunur', 'yönetici', 'göremiyorum', 'düğme yok', 'erişim'],
  },
  {
    id: 'temel-kavramlar', group: 'start', title: 'Temel kavramlar: TL/kg, onaylı eşleşme, güvenilir kıyas',
    summary: 'Uygulamanın her yerinde geçen birkaç temel fikir. Önce bunları bilmek işi kolaylaştırır.',
    purpose: 'Rakiplerin ürünleri farklı gramajlarda satılır. Adil kıyas için hepsi kilogram fiyatına (TL/kg) çevrilir ve yalnızca doğru eşleştirildiği onaylanan ürünler birbiriyle kıyaslanır.',
    steps: [
      'TL/kg: paket fiyatı ÷ (gramaj ÷ 1000). Örneğin 500 g’lık paket 2.125 TL ise 2 ile çarpılır: 4.250 TL/kg. Ürün sayfasında bu hesap mavi satırda yazılıdır.',
      'Eşleşme: bir rakip ürününün hangi Ragyu ürünüyle aynı olduğunu söyleyen bağdır. Sistem öneri yapar; insan onaylamadan kıyasa girmez.',
      'Güvenilir kıyas: yalnızca onaylı eşleşme, geçerli fiyat, bilinen gramaj, güncel veri ve stokta olan rakip teklifleri hesaba katılır. Kargo varsayılan olarak hariçtir.',
      'Pazar konumu: Ragyu’nun fiyatının bu güvenilir rakipler arasında nerede durduğudur (en ucuz, ortalama, en pahalı gibi).',
    ],
    reading: [
      'Bir ürün “Kıyas yok” görünüyorsa genellikle onaylı eşleşmesi yoktur, rakip stokta değildir ya da gramajı bilinmiyordur.',
      'Renkler yalnızca yardımcıdır; her yerde yazılı bir karşılığı da vardır.',
    ],
    faq: [
      { q: 'Neden bir rakibin fiyatı listede var ama kıyasa girmiyor?', a: 'Eşleşme onay bekliyor olabilir, fiyat çok eski olabilir, stokta olmayabilir ya da gramajı belirsizdir. Ürün sayfasındaki teklif tablosunda “kıyasa dahil değil” nedeni yazar.' },
      { q: 'Gramaj yanlış okunmuş, ne yapmalıyım?', a: 'Ürün sayfasında “Gramaj düzeltmesi” ile doğru gramajı girin. Onay yetkilisi onaylayınca uygulanır; yetkiniz varsa hemen uygulanır.' },
    ],
    images: [],
    keywords: ['tl/kg', 'kilogram', 'gramaj', 'kıyas', 'güvenilir', 'eşleşme', 'onaylı', 'birim fiyat', 'kıyas yok', 'hesap', 'çarpan', 'nasıl hesaplanıyor'],
  },
  {
    id: 'menu', group: 'start', title: 'Ekranı tanıma: sol menü',
    summary: 'Tüm sayfalara soldaki menüden ulaşırsınız.',
    purpose: 'Sol menü uygulamanın haritasıdır. Her başlık bir sayfayı açar; Yönetim bölümü yalnızca yetkili kişilerde görünür.',
    steps: [
      'Gitmek istediğiniz başlığa tıklayın; açık olan sayfa mavi görünür.',
      'Sayfaların çoğunda üstte sekmeler vardır (örn. Raporlar’da “Genel özet”, “Fiyat ısı haritası”). Sekmelere tıklayarak aynı sayfada farklı görünümlere geçersiniz.',
      'Bu Yardım sayfasına menünün altındaki “Yardım” başlığından ulaşırsınız.',
    ],
    reading: [
      '“Fiyat takibi” başlığındaki kırmızı sayı, okunmamış fiyat alarmı sayısıdır. Birbirine yakın sayfalar tek başlıkta toplanmıştır; başlığı açınca sayfanın üstünde sekmeler görürsünüz (örn. Raporlar ve analiz: Raporlar, Rakip performansı, En çok indirim, Mevsim ve bayram).',
      'Sayfanın en üstündeki büyük başlığın altında o sayfanın ne işe yaradığını anlatan kısa bir cümle bulunur.',
    ],
    faq: [{ q: 'Menüde bazı başlıkları göremiyorum.', a: 'Rolünüze açık olmayan sayfalar gizlenir (bkz. “Roller ve yetkiler”).' }],
    images: [{ file: 'menu.png', alt: 'Sol menü', caption: 'Sol menü ve sayfa başlığı.', marks: ['Ana sayfalar', 'Yönetim bölümü (yalnızca yetkililere)', 'Adınız, rolünüz ve Çıkış düğmesi', 'Sayfa başlığı ve kısa açıklaması'] }],
    keywords: ['menü', 'sol menü', 'sayfalar', 'sekme', 'nerede', 'bulamıyorum', 'navigasyon', 'harita'],
  },

  // ───────────────────────── GÜNLÜK KULLANIM ─────────────────────────
  {
    id: 'panel', group: 'daily', href: '/', title: 'Gösterge paneli',
    summary: 'Ragyu’nun rakiplere göre fiyat durumunu tek bakışta gösterir.',
    purpose: 'Güne buradan başlarsınız: kaç üründe en ucuz olduğunuzu, bekleyen işleri ve son günlerde rakip fiyat hareketlerini görürsünüz.',
    steps: [
      'Sol menüden “Gösterge paneli”ni açın.',
      'Üstteki yeşil cümle ve renkli çubuğa bakın: ürünlerin kaçında en ucuz olduğunuz yazar.',
      'Altındaki üç kutu sizden iş bekleyenleri gösterir: onay bekleyen eşleşmeler, açık inceleme uyarıları ve onaylı eşleşmesi olmayan ürünler.',
      'Sayfanın altındaki “Fiyat değişikliği tespit edilen siteler” bölümünde “Son 24 saat / Son 7 gün / Son 30 gün” sekmeleriyle hangi rakibin kaç ürünün fiyatını değiştirdiğini görürsünüz. Bir satırın başındaki ok ile ürünlere inebilirsiniz.',
      'İsterseniz bu bölümü “Excel indir” veya “CSV indir” ile dışarı alın.',
    ],
    reading: [
      'Renkli çubuk: yeşil = en ucuz, turkuaz = ortalamadan ucuz, sarı = ortalama, turuncu = ortalamadan pahalı, kırmızı = en pahalı, gri = kıyas yok. Her rengin altındaki etikette ürün sayısı yazar.',
      '“Kıyas yok” sayısı yüksekse çoğu ürünün henüz onaylı bir rakip eşleşmesi yoktur; önce “Eşleşmeler” sayfasındaki onayları verin.',
      '“Benden ucuz satanlar” kutusu, hangi rakibin kaç üründe sizden ucuz olduğunu söyler.',
      '“Güncel olmayan kaynak” 0’dan büyükse bir rakip sitesi uzun süredir taranamıyor demektir; “Kaynaklar ve toplama” sayfasına bakın.',
    ],
    faq: [
      { q: 'Toplam ürün 94 ama “kıyaslanan” çok az. Neden?', a: 'Kıyas yalnızca onaylı eşleşme, geçerli fiyat, bilinen gramaj, güncel veri ve stokta olan rakip teklifleriyle yapılır. Eşleşmeleri onayladıkça sayı artar.' },
      { q: 'Veriler ne kadar güncel?', a: 'Her rakip sayfası belirli aralıklarla (varsayılan birkaç saat) otomatik taranır. “Son tarama” sütunu her sitenin son taramasını gösterir.' },
    ],
    images: [{ file: 'panel.png', alt: 'Gösterge paneli', caption: 'Gösterge paneli.', marks: ['“Kaç üründe en ucuzsun” özeti ve renkli çubuk', 'Renk etiketleri ve ürün sayıları', 'Sizden iş bekleyen üç kutu', 'Hangi rakip kaç üründe sizden ucuz', 'Fiyat değişikliği olan siteler ve süre sekmeleri'] }],
    keywords: ['gösterge', 'panel', 'ana sayfa', 'özet', 'pazar durumu', 'en ucuz', 'kaç üründe', 'benden ucuz', 'fiyat değişikliği', 'dashboard', 'başlangıç'],
  },
  {
    id: 'gunluk', group: 'daily', href: '/gunluk', title: 'Günlük çalışma listesi',
    summary: 'Bugün ilgilenmeniz gereken işlerin kısa listesi.',
    purpose: 'Her sabah “bugün ne yapmalıyım?” sorusunun cevabıdır. Onay bekleyen eşleşmeler, başarısız taramalar, gramajı belirsiz ürünler ve büyük fiyat değişiklikleri tek sayfada toplanır.',
    steps: [
      'Sol menüden “Günlük çalışma listesi”ni açın.',
      'Üstteki dört kutuya bakın; sayısı sıfırdan büyük olanlar iş bekliyor demektir.',
      'Aşağıdaki listelerden bir satıra gidip ilgili işlemi yapın (örneğin eşleşmeyi onaylamak için “Eşleşmeler” sayfasını kullanın).',
      'Liste uzunsa “Excel indir / CSV indir” ile dışarı alıp paylaşabilirsiniz.',
    ],
    reading: [
      'Onay bekleyen eşleşme: sistemin önerdiği ama henüz onaylanmamış eşleşmeler.',
      'Başarısız tarama: son denemesinde hata alan rakip sayfaları.',
      'Gramaj belirsizliği: paket gramajı bilinmediği için kg fiyatı hesaplanamayan teklifler.',
      'Önemli fiyat değişimi: son 7 günde %10 veya daha fazla değişen fiyatlar.',
      'İnceleme uyarıları: her satırda uyarının hangi ürüne ait olduğu yazar. Ürün adına tıklayınca uygulamadaki ürün sayfası, “… ürün sayfası ↗” bağlantısına tıklayınca rakibin sayfası yeni sekmede açılır. Ürüne bağlanamayan uyarıda bağlantı yerine nedeni yazılır.',
      'Fiyat sıçraması uyarısı: “Fiyat 1.212 TL/kg iken 1.800 TL/kg oldu (arttı, %48,5)” gibi okunur. Gerçek bir zam olabilir ya da sayfadan yanlış okunmuş olabilir; rakip sayfasına bakarak karar verin.',
    ],
    faq: [{ q: 'Bir iş listeden nasıl kaybolur?', a: 'İşi yaptığınızda (eşleşmeyi onayladığınızda, gramajı düzelttiğinizde, hatalı sayfayı pasife aldığınızda) bir sonraki yenilemede listeden çıkar.' },
      { q: 'Fiyat sıçraması uyarısında “Fiyatı kabul et” ile “Kapat” arasındaki fark nedir?', a: '“Fiyatı kabul et” yeni fiyatı gerçek sayar: karşılaştırmalara girer, sonraki kontroller bu fiyatı esas alır ve uyarı kapanır. “Kapat” yalnızca uyarıyı kapatır; yeni fiyat kabul edilmediği için karşılaştırmalara girmez. Rakip fiyatı gerçekten yükseldiyse “Fiyatı kabul et”i seçin; sayfadan yanlış okunduğunu düşünüyorsanız “Kapat”ı seçin.' },
      { q: 'Aynı fiyat sıçraması uyarısı neden tekrar tekrar görünüyordu?', a: 'Kabul edilmeyen bir sıçrama, her taramada yeniden tespit edildiği için her seferinde yeni bir satır açıyordu. Artık aynı rakip ürün için tek satır tutulur: fiyat aynıysa satır olduğu gibi kalır, fiyat başka bir değere geçerse aynı satır güncellenir.' }],
    images: [{ file: 'gunluk.png', alt: 'Günlük çalışma listesi', caption: 'Günlük çalışma listesi.', marks: ['Dört sayaç kutusu', 'Onay bekleyen eşleşmelerin listesi'] }],
    keywords: ['günlük', 'iş listesi', 'yapılacaklar', 'bugün', 'çalışma listesi', 'bekleyen işler', 'başarısız tarama', 'gramaj belirsiz', 'önemli değişim', 'fiyat sıçraması', 'inceleme uyarısı', 'uyarı', 'fiyatı kabul et', 'kapat', 'ürün linki', 'tekrar eden uyarı'],
  },

  // ───────────────────────── ÜRÜNLER VE EŞLEŞMELER ─────────────────────────
  {
    id: 'urunler', group: 'products', href: '/urunler', title: 'Ürünler listesi',
    summary: 'Tüm Ragyu ürünlerini, kilogram fiyatlarını ve rakiplere göre konumlarını bir tabloda görürsünüz.',
    purpose: 'Ürün bazında “rakipler ne fiyatta, biz nerede duruyoruz?” sorusunu cevaplar. Arama, süzme, Excel/CSV alma ve yeni ürün ekleme buradan yapılır.',
    steps: [
      'Sol menüden “Ürünler ve eşleşmeler”i açın; “Ürünler” sekmesi açılır.',
      'Üstteki arama kutusuna ürün adı, kodu veya SKU yazın. Kategori, Etiket ve “Rakip stok durumu” seçicileriyle listeyi daraltın (etiketleri ürün sayfasından verirsiniz).',
      '“Yalnızca onaylı eşleşmesi olmayanlar” ve “Yalnızca gramajı şüpheli olanlar” kutularıyla sorunlu ürünleri öne çıkarın.',
      'Renkli etiketlere (En pahalı, Ortalamadan pahalı, En ucuz…) tıklayarak yalnızca o konumdaki ürünleri listeleyin.',
      'Bir ürünün adına tıklayınca ürün sayfası açılır (bkz. “Ürün sayfası”).',
      '“+ Ürün ekle” ile tek ürün ekleyin; toplu ürün için “İçe / dışa aktar” sayfasını kullanın. “Kart görünümü” düğmesi listeyi kartlara çevirir.',
      '“Ragyu sayfalarını şimdi oku” Ragyu’nun kendi site fiyatlarını hemen yeniler; “Gramaj dosyası yükle” gramajı eksik ürünler için toplu gramaj yüklemenizi sağlar; “Excel indir / CSV indir” tabloyu dışarı alır.',
    ],
    reading: [
      'Ragyu TL/kg: sizin kilogram fiyatınız. “En düşük TL/kg”: güvenilir rakipler arasındaki en ucuz fiyat ve hangi rakip olduğu. “Ortalama”: güvenilir rakiplerin ortalaması.',
      '“Pazar konumu” göstergesi fiyatınızın rakipler arasındaki yerini çizer (bkz. “Pazar konumu göstergesi”).',
      '“Fark”: en düşük rakibe göre yüzde fark. +%12 demek en ucuz rakipten %12 pahalı olduğunuz anlamına gelir.',
      '“Güvenilir rakip” sütunu “2 / 3” gibi yazar: 3 rakip eşleşmesinden 2’si kıyasa girebiliyor. Altındaki sarı rozetler “1 onay bekliyor” veya “1 indirimli” gibi uyarılardır.',
    ],
    faq: [
      { q: 'Bir ürün “Kıyas yok” görünüyor.', a: 'Onaylı rakip eşleşmesi yok, rakip stokta değil ya da gramaj bilinmiyor. Ürün sayfasındaki teklif tablosunda nedeni yazar; “Eşleşmeler” sayfasında onay bekleyenleri onaylayın.' },
      { q: 'Aynı ürünün farklı gramajları nasıl görünür?', a: 'Her gramaj ayrı bir paket olarak karşılaştırılır ve hepsi TL/kg’a çevrilir; ayrıntılar ürün sayfasındadır.' },
      { q: 'Kargo ücreti hesaba katılıyor mu?', a: 'Varsayılan olarak hayır. “Kargo ücretini dahil et” kutusunu işaretlerseniz bilinen kargo ücretleri eklenir.' },
    ],
    images: [{ file: 'urunler.png', alt: 'Ürünler listesi', caption: 'Ürünler listesi.', marks: ['Arama ve süzgeçler', 'Konuma göre renkli etiketler', 'İşlem düğmeleri (Ragyu sayfaları, gramaj dosyası, Excel/CSV, ürün ekle)', 'Pazar konumu sütunu'] }],
    keywords: ['ürünler', 'ürün listesi', 'ürün ara', 'sku', 'kategori', 'ürün ekle', 'kart görünümü', 'en pahalı', 'en ucuz', 'fark', 'excel', 'gramaj dosyası', 'ragyu sayfası'],
  },
  {
    id: 'pazar-konumu', group: 'products', href: '/urunler', title: 'Pazar konumu göstergesi (nokta, çubuk, çizgi)',
    summary: 'Ürünler listesindeki küçük çubuk, Ragyu fiyatının rakipler arasında nerede durduğunu gösterir.',
    purpose: 'Bir bakışta “ucuz muyuz, pahalı mıyız?” sorusunun cevabıdır. Rakamları tek tek karşılaştırmak yerine çubuktaki noktaya bakarsınız.',
    steps: [
      '“Ürünler” sayfasında “Pazar konumu” sütununa bakın.',
      'Çubuğu farenizle üzerine gelip bekletirseniz kısa bir cümle ve rakamlar görünür.',
    ],
    reading: [
      'Gri çubuk: rakiplerin güvenilir fiyat aralığıdır. Sol uç en ucuz rakibin, sağ uç en pahalı rakibin TL/kg fiyatıdır. Uçlardaki küçük sayılar bu fiyatlardır.',
      'İnce dik çizgi: rakiplerin ortalama fiyatı.',
      'Yuvarlak nokta: Ragyu’nun fiyatı. Nokta çizginin soluna doğruysa ortalamadan ucuz, sağına doğruysa pahalısınızdır.',
      'Nokta rengi: yeşil = tüm rakiplerden ucuz, mavi = rakiplerin arasında, kırmızı = tüm rakiplerden pahalı. Ragyu aralığın dışındaysa nokta çubuğun ucuna yapışık görünür.',
      'Altındaki “3. / 4” gibi yazı sıralamadır: bu ürünü satanlar arasında kaçıncı en ucuz olduğunuz. 1. en ucuz, son sıra en pahalı demektir. Renk sadece yardımcıdır; konum her zaman yazıyla da verilir.',
      'Çubuk yerine tire (—) görüyorsanız o ürün için güvenilir rakip fiyatı yoktur.',
    ],
    faq: [
      { q: 'Nokta neden çubuğun tam ucunda?', a: 'Ragyu fiyatı rakip aralığının dışında olduğu için. Sol uçta ve yeşilse tüm rakiplerden ucuzsunuz; sağ uçta ve kırmızıysa hepsinden pahalısınız.' },
      { q: 'Dik çizgi neyi gösteriyor?', a: 'Rakiplerin ortalama fiyatını. Noktanız çizginin solundaysa ortalamadan ucuzsunuzdur.' },
      { q: 'Sadece bir rakip varsa çubuk nasıl görünür?', a: 'Aralık tek bir fiyattan oluştuğu için çubuk kısa ve nokta ortada görünür; sıralama “1. / 2” ya da “2. / 2” gibi yazılır.' },
    ],
    images: [
      { file: 'pazar-konumu.png', alt: 'Pazar konumu göstergesi açıklaması', caption: 'Pazar konumu göstergesinin parçaları.', maxWidth: 560, marks: ['En ucuz rakibin TL/kg fiyatı (çubuğun sol ucu)', 'En pahalı rakibin TL/kg fiyatı (çubuğun sağ ucu)', 'Dik çizgi: rakip ortalaması', 'Yuvarlak nokta: Ragyu’nun fiyatı (rengi konumu gösterir)', 'Sıralama: kaçıncı en ucuz olduğunuz'] },
      { file: 'pazar-konumu-ucuz.png', alt: 'En ucuz olunan ürünlerde gösterge', caption: '“En ucuz” etiketine tıklayınca yalnızca en ucuz olduğunuz ürünler listelenir; noktalar yeşildir.' },
    ],
    keywords: ['pazar konumu', 'nokta', 'çubuk', 'çizgi', 'ortalama çizgisi', 'yeşil nokta', 'kırmızı nokta', 'gösterge', 'sıralama', 'kaçıncı', 'renk', 'ne demek', 'grafik'],
  },
  {
    id: 'urun-sayfasi', group: 'products', href: '/urunler', title: 'Ürün sayfası',
    summary: 'Tek bir ürünün tüm ayrıntıları: rakip teklifleri, bağlantılar, Ragyu sayfası ve geçmiş.',
    purpose: 'Bir ürünün neden öyle göründüğünü anlamak ve gerektiğinde düzeltmek için kullanılır: fiyatlar, gramaj hesabı, eşleşmeler, rakip bağlantıları.',
    steps: [
      '“Ürünler” listesinde ürün adına tıklayın.',
      'Her gramaj ayrı bir kutu olarak görünür. Satış fiyatını değiştirmek için “Düzenle”ye basın (yetkiniz varsa).',
      '“Rakip teklifleri” sekmesinde her rakibin paket fiyatını, gramajını, TL/kg’ını ve stok durumunu görürsünüz. “Gramaj hesabı” düğmesi hesabın nasıl yapıldığını açıklar.',
      '“Rakip bağlantıları” sekmesinde bu ürüne bağlı rakip sayfa adresleri vardır: “+ Rakip URL’si ekle”, “Şimdi kontrol et”, “Geçmiş” (taramalar ve fiyat gözlemleri), “Düzenle”, “Pasife al” ve “Gramaj düzeltmesi” buradadır.',
      '“Ragyu sayfası” sekmesinde Ragyu’nun kendi sitesindeki ürün adresi tanımlanır; fiyat oradan otomatik okunur.',
      'Yanlış eşleşmiş bir rakip ürünü için “Eşleşmeyi değiştir” veya “Reddet” düğmelerini kullanın.',
      'Ürünü artık takip etmek istemiyorsanız sağ üstteki “Pasife al” düğmesine basın; pasif ürün listelerde ve raporlarda görünmez, geçmişi silinmez.',
    ],
    reading: [
      'Dört kutu: Ragyu TL/kg, rakip ortalaması, rakip medyanı (ortadaki fiyat) ve en düşük rakibe göre yüzde fark.',
      'Mavi “Gramaj çarpanı” satırı hesabı gösterir: 1000 ÷ 500 = 2 → 2.125 TL × 2 = 4.250 TL/kg.',
      'Rakip teklifinin “Durum” sütunu: Önerildi, İnceleme bekliyor, Onaylandı, Reddedildi. Soluk görünen satır kıyasa girmiyor demektir; nedeni (onaylı değil, stok yok, eski veri, gramaj belirsiz) rozet olarak yazar.',
      'Sayfanın altındaki “Düzenleme geçmişi” kimin neyi ne zaman değiştirdiğini listeler.',
    ],
    faq: [
      { q: 'Rakibin gramajı yanlış okunmuş.', a: '“Rakip bağlantıları” sekmesinde “Gramaj düzeltmesi” ile doğru gramajı girin. Onay yetkilisi onaylayınca uygulanır; kendiniz onay yetkilisiyseniz hemen uygulanır.' },
      { q: 'Rakip ürün adresi değişti.', a: '“Düzenle” ile yeni adresi girin. Eski adres pasifleşir ama eski fiyat gözlemleri silinmez.' },
      { q: 'Pasife aldığım ürünü geri alabilir miyim?', a: 'Evet. Ürünü yeniden etkinleştirebilirsiniz; geçmiş fiyatlar korunur.' },
    ],
    images: [
      { file: 'urun-detay.png', alt: 'Ürün sayfası', caption: 'Ürün sayfası.', marks: ['Pasife al düğmesi', 'Not ve etiketler', 'Paket başlığı, satış fiyatı ve Düzenle düğmesi', 'Dört özet kutusu', 'Gramaj çarpanı hesabı', 'Sekmeler: teklifler, bağlantılar, Ragyu sayfası, fiyat geçmişi', 'Rakip teklifleri tablosu'] },
      { file: 'urun-baglantilar.png', alt: 'Rakip bağlantıları sekmesi', caption: '“Rakip bağlantıları” sekmesi.', marks: ['Rakip URL’si ekle', 'Eşleşme durumu', 'Şimdi kontrol et, Geçmiş, Düzenle, Pasife al (sağa kaydırınca Gramaj düzeltmesi)'] },
    ],
    keywords: ['ürün detayı', 'ürün sayfası', 'teklif', 'rakip url', 'bağlantı', 'gramaj hesabı', 'pasife al', 'gramaj düzeltmesi', 'ragyu sayfası', 'fiyat düzenle', 'eşleşmeyi değiştir', 'medyan', 'düzenleme geçmişi'],
  },
  {
    id: 'fiyat-gecmisi', group: 'products', href: '/urunler', title: 'Fiyat geçmişi',
    summary: 'Bir ürünün rakip bazında fiyatının zaman içinde nasıl değiştiğini, indirim ve stok dönemlerini gösterir.',
    purpose: 'Fiyatların ne zaman arttığını, düştüğünü, hangi rakibin ne zaman indirim yaptığını ve ne zaman stoksuz kaldığını görmek için kullanılır.',
    steps: [
      'Ürün sayfasında “Fiyat geçmişi” sekmesini açın.',
      'Sol üstten dönemi seçin: 30 gün, 90 gün, 1 yıl veya Tümü.',
      'Sağ üstten kilogram fiyatı (TL/kg) ile paket fiyatı arasında seçim yapın.',
      'Grafiğin üstündeki renkli rakip düğmelerine tıklayarak o rakibi gizleyip gösterebilirsiniz; karışık görünümü böyle sadeleştirirsiniz.',
      'Grafiğin altındaki tablolardan indirim dönemlerini, stokta olmayan dönemleri ve son değişiklikleri okuyun.',
    ],
    reading: [
      'Her renkli çizgi bir rakibi, mavi kesik çizgi Ragyu’yu gösterir. Çizgi fiyat değişene kadar yatay gider; yukarı sıçrarsa fiyat artmış, aşağı inerse düşmüştür.',
      'Turuncu nokta ve turuncu bölge indirimli (üstü çizili fiyatlı) dönemi, kırmızı bölge rakibin stokta olmadığı dönemi gösterir. Grafiğin altında her rakip için küçük bir şerit olarak yer alır.',
      '“Kampanya (indirim) dönemleri” tablosu hangi rakibin ne zaman, ne kadar indirim yaptığını (liste fiyatı → satış fiyatı) yazar; “devam ediyor” henüz bitmemiş demektir.',
      '“Stokta olmayan dönemler” rakibin ürünü ne kadar süre bulunduramadığını, “Son değişiklikler” ise “Fiyat değişti”, “İndirim başladı” gibi olayları tarih sırasıyla ve eski → yeni fiyatla listeler.',
    ],
    faq: [
      { q: 'Grafik çok karışık.', a: 'Önemsemediğiniz rakiplerin düğmesine tıklayıp gizleyin ve dönemi kısaltın (örn. 30 gün).' },
      { q: 'Neden çizgi sadece son günlerde var?', a: 'Sistem rakibi taramaya yeni başlamıştır; veri biriktikçe çizgi uzar.' },
      { q: 'İlk görülen fiyat değişim sayılır mı?', a: 'Hayır. Bir ürünün sisteme ilk girişte görülen fiyatı değişim olarak sayılmaz; değişim, iki gözlem arasındaki farktır.' },
    ],
    images: [{ file: 'fiyat-gecmisi.png', alt: 'Fiyat geçmişi sekmesi', caption: 'Ürün sayfasındaki fiyat geçmişi.', marks: ['Dönem seçici', 'TL/kg veya paket fiyatı seçici', 'Rakip düğmeleri (tıklayınca çizgi gizlenir)', 'Çizgi grafik', 'Grafik açıklaması', 'Kampanya (indirim) dönemleri', 'Stokta olmayan dönemler', 'Son değişiklikler'] }],
    keywords: ['fiyat geçmişi', 'geçmiş', 'grafik', 'zaman', 'trend', 'çizgi grafik', 'indirim', 'kampanya', 'stok', 'ne zaman değişti', 'tarihçe', 'stoksuz dönem'],
  },
  {
    id: 'not-etiket', group: 'products', href: '/urunler', title: 'Not ve etiket',
    summary: 'Ürünlere ve rakip kaynaklara not düşer, etiket yapıştırırsınız.',
    purpose: 'Ekip arkadaşlarınızın göreceği hatırlatmalar bırakmak (“rakip kampanyada, hafta sonu kontrol edilecek”) ve ürünleri “önemli”, “bayram ürünü” gibi etiketlerle gruplamak için kullanılır.',
    steps: [
      'Ürün sayfasında “Not ve etiketler” kutusunu bulun (kaynaklar için “Kaynaklar ve toplama” sayfasında “Not / etiket” düğmesi vardır).',
      'Etiket yazıp “Etiket ekle”ye basın. Etiketi silmek için üzerindeki küçük × işaretine tıklayın.',
      'Not alanına yazıp “Not ekle”ye basın. Notun altında kimin ne zaman yazdığı görünür.',
      'Kendi notunuzu “Sil” düğmesiyle silebilirsiniz.',
    ],
    reading: [
      'Etiketler hızlı süzme için de kullanılabilir (örneğin Kaynaklar sayfasında etikete göre süzgeç).',
      'Notu yazan kişi veya yönetici notu silebilir; başkalarının notunu silemezsiniz.',
    ],
    faq: [
      { q: 'Etiket sınırı var mı?', a: 'Bir kayda en fazla 20 etiket, her etiket en fazla 30 karakterdir. Not en fazla 2000 karakterdir.' },
      { q: 'Notu herkes görür mü?', a: 'Evet, aynı ürünü gören herkes görür. Kişisel bilgi veya şifre yazmayın.' },
    ],
    images: [{ file: 'not-etiket.png', alt: 'Not ve etiketler kutusu', caption: 'Not ve etiketler.', marks: ['Mevcut etiketler (× ile silinir)', 'Yeni etiket yazıp ekleme', 'Not yazma alanı', 'Eklenmiş not ve Sil düğmesi'] }],
    keywords: ['not', 'etiket', 'not ekle', 'etiket ekle', 'hatırlatma', 'yorum', 'tag', 'notlar', 'önemli'],
  },
  {
    id: 'eslesmeler', group: 'products', href: '/eslesmeler', title: 'Eşleşmeler: onaylama, reddetme, düzeltme',
    summary: 'Sistemin önerdiği rakip ürün eşleşmelerini siz onaylayınca kıyasa girer.',
    purpose: 'Bir rakip ürününün gerçekten sizin ürününüzle aynı olduğunu insan olarak onaylarsınız. Yanlış eşleşme yanlış kıyas demektir; bu yüzden onay şarttır.',
    steps: [
      '“Eşleşmeler” sayfasında “Onay bekleyenler” sekmesini açın.',
      'Her satırda solda Ragyu ürününüz, ortada rakip ürünü ve altında rakibin TL/kg fiyatı yazar. “Uyuşmazlık” sütunu marka, gramaj gibi farkları gösterir.',
      'Doğruysa “Onayla”, yanlışsa “Reddet”, kısmen doğruysa (örn. gramaj farklı) “Düzelt” düğmesine basın.',
      'Çok sayıda satır varsa toplu onay kullanın: “Uyuşmazlık uyarısı olmayanları seç” düğmesi sorunsuz satırları işaretler; “Benzerlik ≥ %” kutusuyla belirli bir benzerlikten yüksekleri seçebilirsiniz. Sonra “Seçilenleri onayla”ya basın.',
      '“Eşleşmeyenler” sekmesi hiçbir rakiple eşleşmemiş Ragyu ürünlerini, “Karara bağlananlar” sekmesi onaylanmış ve reddedilmiş eşleşmeleri gösterir.',
    ],
    reading: [
      'Durum rozetleri: Önerildi (sistem önerdi), İnceleme bekliyor (bir uyarı var), Onaylandı, Reddedildi, Geçersizleşti (rakip ürün değişti, yeniden bakılmalı).',
      'Benzerlik yüzdesi adların ne kadar benzediğidir; tek başına doğruluk garantisi değildir. Marka veya gramaj uyuşmazlığı varsa dikkatle kontrol edin.',
      'Uyuşmazlık uyarısı olan satırlar toplu onaya girmez; tek tek bakmanız gerekir.',
    ],
    faq: [
      { q: 'Toplu onay güvenli mi?', a: 'Toplu onay isteğe bağlıdır ve yalnızca uyuşmazlık uyarısı olmayan satırları seçer. Yine de listeye göz atıp emin olduktan sonra onaylayın.' },
      { q: 'Yanlış onayladım, geri alabilir miyim?', a: 'Evet. Ürün sayfasında ilgili rakip teklifinde “Eşleşmeyi değiştir” veya “Reddet” ile düzeltebilirsiniz; işlem İşlem kaydı’na yazılır.' },
      { q: 'Onayladım ama hâlâ kıyasa girmiyor.', a: 'Kıyas için ayrıca geçerli fiyat, bilinen gramaj, güncel veri ve stok gerekir. Ürün sayfasındaki teklif tablosunda nedeni yazar.' },
      { q: 'Onay yetkim yok.', a: 'Editör, kendi eklemediği eşleşmeleri onaylayabilir. Kendi eklediği eşleşmeyi onay yetkilisi veya sistem yöneticisi onaylar.' },
    ],
    images: [
      { file: 'eslesmeler-onay.png', alt: 'Onay bekleyen eşleşmeler', caption: 'Onay bekleyen eşleşmeler.', marks: ['Sekmeler', 'Toplu seçim düğmeleri ve benzerlik eşiği', 'Onayla / Reddet / Düzelt düğmeleri', 'Uyuşmazlık sütunu'] },
      { file: 'eslesmeler-karar.png', alt: 'Karara bağlananlar', caption: '“Karara bağlananlar” sekmesi: onaylanan ve reddedilen eşleşmelerin kaydı.' },
    ],
    keywords: ['eşleşme', 'onayla', 'reddet', 'düzelt', 'toplu onay', 'benzerlik', 'uyuşmazlık', 'eşleşmeyenler', 'karara bağlananlar', 'onay bekleyen', 'eşleştirme', 'aynı ürün'],
  },
  {
    id: 'yeni-urunler', group: 'products', href: '/eslesmeler', title: 'Yeni ürün keşfi',
    summary: 'Sisteme girmiş ama henüz hiçbir Ragyu ürünüyle eşleşmemiş rakip ürünleri listeler.',
    purpose: 'Rakibin yeni bir ürünü ya da yüklediğiniz yeni bağlantılar olduğunda, hangi Ragyu ürününe benzediğini sistem önerir; siz tek tıkla eşleştirirsiniz.',
    steps: [
      '“Eşleşmeler” sayfasında “Yeni ürünler” sekmesini açın (yanındaki sayı yeni ürün sayısıdır).',
      'Üstten “Ne zaman girdi” ve “Rakip” süzgeçlerini kullanın.',
      'Her satırda sağda sistemin önerdiği Ragyu ürünü ve benzerliği yazar. Doğruysa “Eşleştir”e basın: eşleşme “Onay bekleyenler”e düşer, onay ayrıca verilir.',
      'Öneri yanlışsa “Başka ürünle eşleştir”e basıp doğru ürünü seçin. İlgisiz bir ürünse “Yok say” ile listeden kaldırın.',
    ],
    reading: [
      'Bu liste rakip sitelerin ürün sayfalarını kendiliğinden gezmez; yalnızca sisteme eklenen veya dosyayla yüklenen bağlantılardan gelen ürünleri gösterir.',
      '“Yok say” kaydı silmez; “Yok sayılanları göster” kutusuyla geri alınabilir.',
    ],
    faq: [
      { q: 'Rakip sitedeki tüm yeni ürünleri sistem kendisi bulur mu?', a: 'Hayır. Şimdilik yalnızca sisteme eklediğiniz bağlantılardaki ürünler görünür. Rakip sitelerde otomatik keşif ayrı bir geliştirme olarak planlanabilir.' },
      { q: 'Eşleştirdim ama kıyasa girmiyor.', a: 'Eşleştir dedikten sonra eşleşme önce onay bekler; “Onay bekleyenler” sekmesinden onaylayın.' },
    ],
    images: [{ file: 'eslesmeler-yeni.png', alt: 'Yeni ürünler sekmesi', caption: '“Yeni ürünler” sekmesi.', marks: ['Süzgeçler', 'Sistemin önerdiği Ragyu ürünü ve benzerliği', 'Eşleştir düğmesi', 'Başka ürünle eşleştir ve Yok say'] }],
    keywords: ['yeni ürün', 'keşif', 'yeni rakip ürünü', 'eşleştir', 'yok say', 'bağlanmamış', 'öneri', 'otomatik bulma'],
  },

  // ───────────────────────── RAPORLAR VE ANALİZLER ─────────────────────────
  {
    id: 'raporlar', group: 'reports', href: '/raporlar', title: 'Raporlar: genel bilgi ve süzgeçler',
    summary: 'Dokuz rapor sekmesi vardır; hepsi aynı süzgeçleri kullanır ve Excel veya CSV olarak indirilebilir.',
    purpose: 'Fiyat durumunu yöneticilere sunmaya hazır, açıklamalı raporlar halinde verir. Hangi tekliflerin hesaba katıldığı ve hangilerinin dışlandığı şeffaf biçimde gösterilir.',
    steps: [
      'Sol menüden “Raporlar ve analiz”i açın, üstte “Raporlar” sekmesini seçin, sonra alttaki sekmelerden birini seçin.',
      'Süzgeçlerle raporu daraltın: ürün adı/kodu, kategori, tarih aralığı, stok durumu, fiyat esası (indirimli satış fiyatı veya liste fiyatı) ve “Kargo dahil”.',
      'Sayfanın üstündeki mavi “Hesap kuralı” kutusunu okuyun; raporun nasıl hesaplandığı ve hangi anın verisi olduğu orada yazar.',
      'Raporu dışarı almak için “Excel indir” veya “CSV indir” düğmelerini kullanın. “PDF indir” düğmesi, sekmelerden hazır olanlar için biçimlendirilmiş PDF üretir.',
    ],
    reading: [
      'Her raporun üstünde özet kutuları (izlenen ürün sayısı, rakip sayısı, 7 günlük fiyat değişimi vb.) bulunur.',
      '“Veri sağlığı sorunu” sayısı, hesaba girmeyen ya da kontrol edilmesi gereken kayıtları söyler.',
      'Yüzdeler her zaman “(Ragyu − rakip) ÷ rakip” biçimindedir: artı değer Ragyu’nun daha pahalı, eksi değer daha ucuz olduğunu gösterir.',
    ],
    faq: [
      { q: 'Rapordaki sayı panelle neden farklı?', a: 'Süzgeçler (stok durumu, kategori, tarih) farklı olabilir. “Hesap kuralı” kutusu hangi koşulların uygulandığını yazar.' },
      { q: 'Fiyat esası nedir?', a: 'Rakibin indirimli satış fiyatıyla mı yoksa üstü çizili liste fiyatıyla mı hesap yapılacağını seçersiniz. Varsayılan indirimli satış fiyatıdır.' },
    ],
    images: [{ file: 'raporlar-genel.png', alt: 'Raporlar sayfası', caption: 'Raporlar sayfası ve süzgeçler.', marks: ['Rapor sekmeleri', 'Süzgeçler', 'PDF’e girecek bölümlerin seçimi (Genel özet)', 'Hesap kuralı kutusu', 'Özet kutuları'] }],
    keywords: ['rapor', 'raporlar', 'süzgeç', 'filtre', 'fiyat esası', 'kargo dahil', 'hesap kuralı', 'rapor al', 'indir', 'pdf', 'sekme'],
  },
  {
    id: 'genel-ozet', group: 'reports', href: '/raporlar', title: 'Genel özet raporu',
    summary: 'Beş raporun konsolide özeti: kısa yorumlar, tablolar ve seçtiğiniz bölümler.',
    purpose: 'Yönetime sunulacak tek sayfalık durum özeti. Hangi bölümlerin ve hangi rakiplerin girmesini siz seçersiniz.',
    steps: [
      '“Raporlar → Genel özet” sekmesini açın.',
      '“PDF’e dahil edilecek bölümler” bölümünde istediğiniz bölümleri işaretleyin: Ürün karşılaştırma, En ucuz satıcılar, Seçilen satıcıyla kıyas, Fiyat özeti, Dönemsel fiyat değişimi.',
      '“Seçilen satıcıyla kıyas” bölümüne girecek rakipleri işaretleyin. Hiçbirini işaretlemezseniz en çok eşleşmesi olan rakip otomatik kullanılır.',
      'Aşağıdaki “Özet yorum” maddelerini okuyun; sayfa en çok dikkat çeken noktaları cümleyle yazar.',
      '“PDF indir” ile biçimlendirilmiş raporu alın.',
    ],
    reading: [
      'Özet yorum örneği: “Kıyaslanabilen 22 ürünün 14 tanesinde rakip ortalamasından ucuzuz.” Bu cümleler verilerden otomatik üretilir.',
      'Kategori cümleleri (örn. Wagyu kategorisinde ortalamanın %8,7 altındayız) hangi kategoride avantajlı veya dezavantajlı olduğunuzu söyler.',
    ],
    faq: [{ q: 'PDF’te hangi bölümler çıkacak?', a: 'Yalnızca işaretlediğiniz bölümler. İşaretlemediğiniz bölüm PDF’e girmez.' }],
    images: [{ file: 'raporlar-genel.png', alt: 'Genel özet', caption: 'Genel özet sekmesi; bölüm ve satıcı seçimi.' }],
    keywords: ['genel özet', 'konsolide', 'özet rapor', 'yönetim raporu', 'bölüm seç', 'özet yorum', 'pdf'],
  },
  {
    id: 'isi-haritasi', group: 'reports', href: '/raporlar', title: 'Fiyat ısı haritası',
    summary: 'Her ürün ile her rakibin fiyat farkını renkli bir tabloda gösterir.',
    purpose: 'Hangi rakibin hangi üründe sizden ucuz ya da pahalı olduğunu tek ekranda taramak için kullanılır.',
    steps: [
      '“Raporlar → Fiyat ısı haritası” sekmesini açın.',
      'Gerekirse ürün, kategori, stok ve fiyat esası süzgeçlerini kullanın.',
      'Üstteki “Rakip bazında ortalama fark” satırına bakarak hangi rakibin genel olarak sizden ucuz olduğunu görün; sonra satırlarda ürün ürün inceleyin.',
      'Tabloyu “Excel indir / CSV indir” ile dışarı alın.',
    ],
    reading: [
      'Her hücre rakibin güvenilir TL/kg fiyatını ve Ragyu’nun o rakibe göre yüzde farkını yazar.',
      'Kırmızı hücre: Ragyu daha pahalı. Yeşil hücre: Ragyu daha ucuz. Renk ne kadar koyuysa fark o kadar büyüktür. Renk yalnızca yönü gösterir; rakamlar her zaman yazılıdır.',
      'Boş hücre (nokta): o rakipte güvenilir teklif yok.',
      'Üstteki renk skalası (−%15 … +%15) renklerin ne kadar farka karşılık geldiğini gösterir.',
    ],
    faq: [{ q: 'Bir rakip hiç görünmüyor.', a: 'O rakipte onaylı eşleşme yok ya da teklifler stokta değil/güncel değil. “Eşleşmeler” ve “Kaynaklar ve toplama” sayfalarına bakın.' }],
    images: [{ file: 'raporlar-isi-haritasi.png', alt: 'Fiyat ısı haritası', caption: 'Fiyat ısı haritası.', marks: ['Renk skalası: yeşil Ragyu daha ucuz, kırmızı daha pahalı', 'Rakip bazında ortalama fark satırı', 'Bir ürünün rakipteki fiyatı ve yüzde fark', 'Excel / CSV indirme'] }],
    keywords: ['ısı haritası', 'harita', 'renkli tablo', 'ürün rakip', 'fiyat farkı', 'kırmızı', 'yeşil', 'heatmap', 'hangi rakip pahalı'],
  },
  {
    id: 'kategori-raporu', group: 'reports', href: '/raporlar', title: 'Kategori raporu',
    summary: 'Fiyat durumunuzu kategori bazında (Dana, Kuzu, Şarküteri…) özetler.',
    purpose: 'Hangi kategoride rakiplere göre avantajlı, hangisinde dezavantajlı olduğunuzu görmek için kullanılır.',
    steps: ['“Raporlar → Kategori raporu” sekmesini açın.', 'Süzgeçleri gerektiği gibi ayarlayın.', 'Her kategorinin satırında ürün sayısı, ortalama fark ve konum dağılımını okuyun; Excel/CSV ile indirin.'],
    reading: ['Ortalama fark eksi ise o kategoride rakip ortalamasının altındasınız (ucuzsunuz), artı ise üstündesiniz.', 'Küçük kategorilerde az ürün olduğu için yüzde dalgalı olabilir; ürün sayısına da bakın.'],
    faq: [{ q: 'Kategori nereden geliyor?', a: 'Ürünün kataloğa girerken verilen kategorisinden. Eksik kategori varsa içe aktarma dosyasında düzeltip yeniden yükleyebilirsiniz.' }],
    images: [{ file: 'raporlar-kategori.png', alt: 'Kategori raporu', caption: 'Kategori raporu.' }],
    keywords: ['kategori', 'kategori raporu', 'dana', 'kuzu', 'şarküteri', 'wagyu', 'kategori bazında'],
  },
  {
    id: 'diger-raporlar', group: 'reports', href: '/raporlar', title: 'Diğer raporlar: karşılaştırma, en ucuz, satıcı kıyası, özet, dönemsel değişim, satış',
    summary: 'Altı rapor daha vardır; hepsi aynı süzgeçleri ve indirme düğmelerini kullanır.',
    purpose: 'Farklı sorulara farklı rapor cevap verir: ürün ürün kıyas, kim en ucuz, tek bir rakiple kıyas, genel rakamlar, dönemsel değişim ve satış performansı.',
    steps: [
      'Ürün karşılaştırma: her ürünün rakiplerle yan yana TL/kg fiyatları. Bir ürünün satırına tıklayınca ayrıntıyı görürsünüz.',
      'En ucuz satıcılar: her üründe hangi rakibin en ucuz olduğunu ve fiyat farkını gösterir.',
      'Seçilen satıcıyla kıyas: tek bir rakibi seçip bütün ürünlerde onunla karşılaştırır (önce rakibi seçin).',
      'Fiyat özeti: konum dağılımı, ortalama farklar ve kategori rakamlarını kısa özetler.',
      'Dönemsel fiyat değişimi: seçtiğiniz iki tarih arasında hangi rakibin hangi üründe fiyatı ne kadar değiştirdi.',
      'Satış performansı: satış verisi yüklendiyse fiyat konumuyla satışı birlikte gösterir; veri yoksa bunu açıkça yazar.',
    ],
    reading: [
      'Dönemsel değişimde yeşil rakam fiyat düşüşünü, kırmızı rakam artışı gösterir; Ragyu’nun kendi değişimi ürün adının altında yazar.',
      'Her raporda hesaba katılan ve dışlanan teklifler görülebilir; dışlama nedeni yazılıdır.',
    ],
    faq: [
      { q: '“Satış verisi yok” yazıyor.', a: 'Satış performansı raporu için satış verisi yüklenmesi gerekir. Veri yüklenene kadar rapor boş kalır, bu bir hata değildir.' },
      { q: 'Seçilen satıcıyla kıyas boş geliyor.', a: 'Önce üstten bir satıcı seçmelisiniz. Seçtiğiniz satıcıda onaylı eşleşme yoksa tablo boş olur.' },
    ],
    images: [
      { file: 'raporlar-karsilastirma.png', alt: 'Ürün karşılaştırma raporu', caption: 'Ürün karşılaştırma.' },
      { file: 'raporlar-en-ucuz.png', alt: 'En ucuz satıcılar raporu', caption: 'En ucuz satıcılar.' },
      { file: 'raporlar-donemsel.png', alt: 'Dönemsel fiyat değişimi raporu', caption: 'Dönemsel fiyat değişimi.' },
    ],
    keywords: ['ürün karşılaştırma', 'en ucuz satıcılar', 'seçilen satıcı', 'fiyat özeti', 'dönemsel', 'haftalık', 'satış performansı', 'rapor çeşitleri', 'kim en ucuz'],
  },
  {
    id: 'disa-aktar', group: 'reports', href: '/urunler', title: 'Excel ve CSV olarak dışa aktarma',
    summary: 'Hemen her tablonun yanında “Excel indir” ve “CSV indir” düğmeleri vardır.',
    purpose: 'Ekrandaki tabloyu Excel’de açıp süzmek, sunuma koymak veya başkalarına göndermek için kullanılır.',
    steps: [
      'Dışa aktarmak istediğiniz sayfada önce süzgeçleri ayarlayın (ekrandakiyle indirilen aynı olur).',
      '“Excel indir” (.xlsx) veya “CSV indir” (.csv) düğmesine basın; dosya bilgisayarınıza iner.',
      'CSV dosyasını Excel’de açarken Türkçe karakterler bozuksa “Veri → Metinden” ile UTF-8 olarak içe aktarın; doğrudan “Excel indir” seçeneği bu sorunu yaşatmaz.',
    ],
    reading: ['İndirilen dosya o anki süzgeçleri yansıtır. Tüm kayıtları istiyorsanız süzgeçleri temizleyin.', 'Dosyanın ilk satırı sütun başlıklarıdır.'],
    faq: [
      { q: 'Hangi sayfalarda var?', a: 'Gösterge paneli, günlük liste, ürünler, eşleşmeler, kaynaklar, raporlar ve mevsim analizi gibi tablo içeren sayfaların çoğunda.' },
      { q: 'PDF alabilir miyim?', a: 'Raporlar sayfasında hazır sekmeler için “PDF indir” düğmesi vardır.' },
    ],
    images: [{ file: 'disa-aktar.png', alt: 'Excel ve CSV indirme düğmeleri', caption: 'Ürünler sayfasındaki indirme düğmeleri.', marks: ['Excel indir', 'CSV indir'] }],
    keywords: ['excel', 'csv', 'indir', 'dışa aktar', 'xlsx', 'tablo indir', 'export', 'dosya', 'yazdır', 'pdf'],
  },
  {
    id: 'rakip-performansi', group: 'reports', href: '/rakip-performansi', title: 'Rakip performansı',
    summary: 'Hangi rakip fiyatını ne sıklıkla değiştiriyor, hangi ürünlerde sık stoksuz kalıyor?',
    purpose: 'Rakiplerin davranışını anlamak için: fiyatını çok oynatan rakibi daha sık izlemek, sık stoksuz kalan üründe fırsat aramak mümkün olur.',
    steps: [
      'Sol menüden “Raporlar ve analiz”i açın, üstte “Rakip performansı” sekmesini seçin ve dönemi seçin (Son 7, 30, 90, 180 gün veya Son 1 yıl).',
      '“Fiyat değiştirme sıklığı” sekmesinde her rakibin satırını okuyun.',
      '“Stoksuz kalma” sekmesine geçip hangi rakibin hangi ürünlerde sık stoksuz kaldığına bakın; bir satıra tıklayınca etkilenen ürünler açılır.',
    ],
    reading: [
      'Sıklık rozeti: Çok sık, Orta, Seyrek, Değişmedi veya Veri yok. “Çok sık” rakip fiyatını neredeyse her hafta oynatıyor demektir.',
      '“Ürün başına haftalık değişim”: bir ürün için haftada ortalama kaç fiyat değişimi olduğu; yandaki çubuk bunu görselleştirir.',
      '“Fiyatı değişen ürün”: izlenen ürünlerin kaçının fiyatı değişti. “Zam / indirim”: kaçı arttı, kaçı düştü. “Ortalama değişim”: değişimin ortalama yüzdesi.',
      'Stoksuz kalma oranı yüksekse o rakibin o ürünü sık bulunduramadığı anlamına gelir; müşteri size yönelebilir.',
      'Bir rakipte 7 günden az tarama verisi varsa sonuçlar henüz güvenilir değildir; sayfa bunu uyarıyla belirtir. İlk görülen fiyat değişim sayılmaz.',
    ],
    faq: [{ q: 'Hiç rakip görünmüyor.', a: 'Rakip bağlantıları taranmaya başlayıp bir miktar veri birikince burada görünür. Önce “Kaynaklar ve toplama” sayfasında taramaların çalıştığından emin olun.' }],
    images: [
      { file: 'rakip-performansi.png', alt: 'Rakip performansı, fiyat değiştirme sıklığı', caption: 'Fiyat değiştirme sıklığı.', marks: ['Dönem seçici', 'Sıklık rozeti', 'Ürün başına haftalık değişim', 'Fiyatı değişen ürün sayısı ve oranı', 'Zam / indirim sayısı'] },
      { file: 'rakip-performansi-stok.png', alt: 'Rakip performansı, stoksuz kalma', caption: 'Stoksuz kalma sekmesi.' },
    ],
    keywords: ['rakip performansı', 'sıklık', 'ne kadar sık', 'stoksuz', 'stok', 'fiyat değiştiriyor', 'rakip davranışı', 'haftalık değişim', 'kim fiyat oynatıyor'],
  },
  {
    id: 'mobil-ozet', group: 'daily', href: '/mobil', title: 'Mobil özet (telefon ekranı)',
    summary: 'Telefondan açılan çok sade sayfa: bugünün önemli değişimleri ve seçtiğiniz ürünlerin rakip fiyatları.',
    purpose: 'Masa başında olmadığınızda tek bakışta “bugün ne oldu?” sorusunu yanıtlar. Tek sütun, büyük yazı ve grafiksiz tasarlanmıştır. Giriş yapan her çalışan görür; maliyet ve marj bilgisi bu sayfada hiç yoktur.',
    steps: [
      'Telefonda VPN’i açın, uygulamanın adresinin sonuna /mobil ekleyin (örn. https://…/mobil) ya da bilgisayardaki sol menüden “Mobil özet”i seçin. Telefonun tarayıcısında “Ana ekrana ekle” derseniz uygulama gibi tek dokunuşla açılır.',
      'Üstteki üç kutu son 24 saati özetler: fiyatı en çok değişen 5 ürün, yeni stoksuz kalanlar ve fiyat uyarıları. Sayı rozeti toplam adedi gösterir.',
      'Aşağıda ürünlerin rakip fiyat karşılaştırması vardır. Her kartta Ragyu fiyatı (TL/kg), fiyat konumunuz (En ucuz, Ortalama, En pahalı…) ve en ucuz 4 rakibin TL/kg fiyatı görünür.',
      'Kendi ürünlerinizi görmek için “Ürün seç”e basın, ürün adı veya kodunu yazın, çıkan ürüne dokunarak ekleyin (en fazla 20). Seçilenlerin üzerine dokunursanız listeden çıkar. “Kaydet”e basınca seçiminiz kaydedilir.',
      '“Varsayılana dön” seçiminizi siler; bu durumda en çok rakip eşleşmesi olan ürünler gösterilir. “Tam sürüm” bağlantısı normal ekrana götürür.',
    ],
    reading: [
      'Seçiminiz yalnızca sizin hesabınıza aittir; başka çalışanların ekranını etkilemez ve her cihazda sizinle birlikte gelir.',
      'Fiyat değişimi, aynı bağlantının bir önceki güvenilir fiyatına göre TL/kg farkıdır; kırmızı artış, yeşil düşüştür. “Yeni stoksuz kalan”, son 24 saatte stoğu biten ve hâlâ dönmemiş rakip ürünlerdir.',
      '“Kıyas yok” görünen üründe onaylı ve güncel bir rakip fiyatı yoktur; ürünü “Eşleşmeler” sayfasından tamamlayabilirsiniz.',
    ],
    faq: [
      { q: 'Telefonda şirket ağı dışından açılır mı?', a: 'Hayır. Uygulamaya yalnızca şirket VPN’i açıkken ulaşılır; mobil sayfa da aynıdır.' },
      { q: 'Bu ekrandan bir şeyi değiştirebilir miyim?', a: 'Hayır, yalnızca ürün seçimini kaydedersiniz. Diğer işlemler için “Tam sürüm”ü kullanın.' },
    ],
    images: [
      { file: 'mobil-ozet.png', alt: 'Telefonda mobil özet ekranı', caption: 'Bugünün özeti: fiyat değişimleri, stoksuz kalanlar, uyarılar.', maxWidth: 360 },
      { file: 'mobil-urunler.png', alt: 'Telefonda ürün karşılaştırma kartları', caption: 'Seçtiğiniz ürünlerin rakip fiyat karşılaştırması.', maxWidth: 360 },
      { file: 'mobil-secim.png', alt: 'Telefonda ürün seçme', caption: 'Ürün seç: arayın, dokunup ekleyin, Kaydet.', maxWidth: 360 },
    ],
    keywords: ['mobil', 'telefon', 'cep', 'özet', 'sade', 'ana ekran', 'günlük özet', 'seçili ürünler', 'stoksuz', 'vpn', 'küçük ekran'],
  },
  {
    id: 'rakip-kampanyalari', group: 'daily', href: '/kampanyalar', access: 'marketing:read', title: 'Rakip kampanyaları',
    summary: 'Rakip sitelerin ana sayfasındaki kampanyaları her gün okur; yenileri Gösterge panelinde gösterir.',
    purpose: 'Rakiplerin hangi kampanyayı ne zaman çıkardığını kendiniz siteleri gezmeden görmeniz için. Sistem günde bir kez her rakibin ana sayfasındaki afiş ve duyuruları (ve varsa “Kampanyalar” sayfasını) okur; kampanyanın kendi sayfasına da girip açıklamasına, bitiş tarihine ve içindeki ürünlere bakar. Siteyi yormamak için günde en çok birkaç sayfa açılır.',
    steps: [
      'Gösterge panelinde “Rakip kampanyaları” kartına bakın: kaç kampanya görünüyor, kaçı yeni çıktı ve en yenileri listelenir. “Hepsini gör” sol menüdeki “Pazarlama” başlığının “Rakip kampanyaları” sekmesini açar.',
      'Sayfada kampanyalar rakibe göre sade tablolar halinde listelenir: kampanya adı, açıklaması, teklif (örn. %15 indirim), bitiş tarihi ve ürünler. İki sekme vardır: “Kampanyalar” ve “Biten” (son 14 günde ana sayfadan kalkanlar). Yalnızca somut teklifi olan (indirim, yüzde, 3 al 2 öde, hediye, ücretsiz kargo) kampanya sayılır; logo, kategori ve genel tanıtım görselleri artık gösterilmez.',
      'Bir satırdaki başlığa tıklayınca rakibin kampanya sayfası yeni sekmede açılır; ayrıntıyı orada doğrulayın. “Karşılaştırdığımız ürünlerde” rozeti, kampanya sayfasındaki ürünlerden en az biri sizin eşleştirdiğiniz bir ürünse çıkar; üstteki kutuyla yalnız bunları süzebilirsiniz.',
      'Beklemek istemezseniz “Şimdi tara” düğmesine basın (tüm siteler ya da tek site). Aynı site 30 dakikada bir kez okunur.',
    ],
    reading: [
      '“Yeni” rozeti, son 3 günde ilk kez görülen kampanyadır. Sistemin bir siteyi ilk okuduğu gün orada zaten var olanlar “yeni” sayılmaz.',
      'Bir kampanya art arda iki okumada görünmezse “Biten”e geçer; başlığında bitiş tarihi yazıyorsa o tarih geçince de biter.',
      'Görsel afişlerin üzerindeki yazı, sunucudaki Tesseract programıyla okunur (görsel dışarı gönderilmez; aynı görsel tekrar okunmaz). Okunan yazıda indirim ifadesi varsa kampanya olur (satırda “afişteki yazı okundu” yazar). Süslü yazı tipleri, fotoğraf üstündeki küçük yazılar ve düşük kontrast zayıf okunur; okunamayan afişler kampanya sayılmaz, sayfanın altındaki “Okunamayan afişler” listesinde durur, merak ederseniz açıp bakın. Tesseract kurulu değilse sayfada uyarı çıkar; güncelleme için sunucuda docker compose up -d --build çalıştırılır.',
      '“Özel günlere göre” sekmesi: başlığında, açıklamasında ya da afişindeki yazıda özel gün adı (Yılbaşı, Ramazan Bayramı, Kurban Bayramı, Black Friday / Efsane Cuma, Sevgililer, Anneler, Babalar Günü, Cumhuriyet Bayramı, 23 Nisan vb.) geçen kampanyaları özel güne göre ayrı listeler: hangi rakip, hangi kampanya (bağlantılı), teklif, ilk görüldüğü tarih, bitiş ve durum. Aynı kampanya diğer sekmelerde de ilgili özel gün rozetiyle görünür. Etiket yalnızca yazıdan çıkarılır; Türkçe harf ve büyük-küçük harf farkı önemsenmez. Afişin yazısı okunamadıysa ya da yazıda özel gün adı yoksa kampanya etiketlenmez. Mevsim ve bayram analizi sayfasında da seçili özel günün altında aynı liste çıkar. Sistem özel gün için ayrıca tarama yapmaz; aynı günlük kampanya okumasından yararlanır.',
      '“Okuma durumu” tablosu her sitenin son okumasını ve hatayı gösterir. “Sayfada kampanya bulunamadı” yazıyorsa o sitenin ana sayfasında kampanya yoktur ya da sayfa yapısı değişmiştir.',
    ],
    faq: [
      { q: 'Neden bir rakipte hiç kampanya görünmüyor?', a: 'Sitenin ana sayfasında indirim içeren bir kampanya yoksa ya da afişin yazısı okunamayacak kadar süslüyse görünmez; “Okunamayan afişler” listesine bakın. Siteler farklı yapıda olduğu için bazı rakiplerde okuma zayıf kalabilir.' },
      { q: 'Kampanyalar ürün fiyatlarını da etkiler mi?', a: 'Hayır. Bu bölüm yalnızca ana sayfadaki duyuruları okur; ürün fiyatları kendi taramasıyla ayrıca izlenir.' },
      { q: 'Okumayı kapatmak istersem?', a: 'Sunucu yöneticisi işçi ayarlarına CAMPAIGN_SCAN=false ekleyerek günlük okumayı kapatabilir.' },
    ],
    images: [],
    keywords: ['kampanya', 'özel gün', 'yılbaşı', 'bayram', 'black friday', 'özel günlere göre', 'indirim', 'afiş', 'okunamayan afiş', 'görsel okuma', 'tesseract', 'karşılaştırdığımız ürünlerde', 'banner', 'rakip kampanyası', 'ana sayfa', '3 al 2 öde', 'ücretsiz teslimat', 'yeni kampanya', 'pazarlama', 'duyuru'],
  },
  {
    id: 'indirim-takvimi', group: 'daily', href: '/indirim-takvimi', access: 'marketing:read', title: 'İndirim takvimi ve kampanya fırsatı',
    summary: 'Rakiplerin ne zaman indirim yaptığını ve indirim yapılan ürünlerde sizin fiyatınızın durumunu gösterir.',
    purpose: 'Pazarlama için iki soruya yanıt verir: “Rakip hangi gün, hangi üründe indirim yapıyor?” ve “Rakip indirime girdiğinde benim fiyatım nerede kalıyor, karşı kampanya ne olmalı?”. Her ikisi de taramalarda zaten izlenen fiyat verisinden hesaplanır; rakip sitelere ek istek gitmez.',
    steps: [
      'Sol menüden “Pazarlama”yı açın, üstte “İndirim takvimi ve fırsatlar” sekmesini seçin. İlk sekme “Fırsat önerisi”dir: son 3–30 günde rakibin indirim yaptığı ve hâlâ sürdürdüğü, eşleşmiş ürünleriniz listelenir.',
      'Her satırda rakibin indirimi, rakibin ve sizin TL/kg fiyatınız ve bir öneri görürsünüz. “Karşı kampanya” rakibin TL/kg fiyatına eşitlemektir. Ürün için maliyet ve en düşük marj girdiyseniz (Fiyat önerisi ve marj sayfası) öneri bu sınırın altına inmez; sınırlandığında satırda yazar.',
      '“İndirim takvimi” sekmesinde dönemi seçin (30, 90, 180 gün): hangi günlerde daha çok indirim yapıldığı, bayram ve özel günlerde günlük hamle sayısının normal günlere göre kaç kat olduğu, rakip rakip özet ve son indirim hamleleri görünür.',
    ],
    reading: [
      '“İndirim hamlesi”: rakip ürününde yeni başlayan indirim (üstü çizili liste fiyatı) ya da fiyatın en az %5 düşmesi. Bir sitenin ilk okunduğu gün zaten indirimli olan ürünler sayılmaz, çünkü ne zaman başladığı bilinmez.',
      '“Önde” rozeti: rakip indirim yaptı ama sizin fiyatınız hâlâ ondan düşük ya da eşit; bunu kampanya mesajınızda öne çıkarabilirsiniz.',
      'Hafta günü ve bayram desenleri veri biriktikçe sağlamlaşır. Sistemde 2 haftadan az veri varsa ekranda uyarı çıkar; bu durumda yalnızca eğilim olarak okuyun. Dini bayramların tarihi birkaç gün oynayabilir.',
      'Öneri yalnızca bir tavsiyedir; Ragyu fiyatı kendiliğinden değişmez.',
    ],
    faq: [
      { q: 'Liste neden boş?', a: 'Eşleşmiş ürünlerinizde son günlerde indirim yapan rakip yoktur ya da sistem henüz yeterince tarama yapmamıştır. Aralığı 30 güne çıkarmayı deneyin.' },
      { q: 'Neden bazı ürünlerde “Fiyatla karşılanamaz” yazıyor?', a: 'Rakibin fiyatına inmek, girdiğiniz maliyet ve en düşük marj sınırının altına düşürürdü. Bu durumda fiyat yerine hediye ya da paket kampanyası düşünebilirsiniz.' },
      { q: 'Hafta sonu payı neye göre hesaplanıyor?', a: 'Hamlenin fark edildiği günün (Türkiye saatiyle) cumartesi ya da pazar olmasına göre. Rakip fiyatı gece değiştirip sabah taranırsa gün bir kayabilir.' },
    ],
    images: [],
    keywords: ['indirim', 'takvim', 'hafta sonu', 'bayram', 'karşı kampanya', 'fırsat', 'rakip indirimi', 'pazarlama', 'fiyat düşüşü', 'öne çıkma'],
  },
  {
    id: 'en-cok-indirim', group: 'daily', href: '/en-cok-indirim', title: 'En çok indirim uygulanan ürünler',
    summary: 'Hangi rakibin hangi ürüne ne sıklıkla ve ne oranda indirim yaptığını, sektörde en çok indirime giden ürünleri gösterir.',
    purpose: 'Taramalarda kaydedilen indirim hamlelerini (kalıcı kayıt) ürün, kategori ve rakip bazında toplar. Yeni veri toplamaz; rakip sitelere ek istek gitmez. Tüm kullanıcılar görebilir.',
    steps: [
      'Sol menüden “Raporlar ve analiz”i açın, üstte “En çok indirim uygulanan ürünler” sekmesini seçin ya da Gösterge paneli ve Genel özet’teki aynı başlıklı bölüme bakın.',
      'Dönemi seçin (7, 30 ya da 90 gün). Üstte sektörde en çok indirime giden ürünler, altta kategori, rakip ve rakip-ürün tabloları vardır.',
    ],
    reading: [
      '“İndirim sayısı”: dönemde ürünün kaç kez yeni indirime girdiği ya da fiyatının en az %5 düştüğü. Ortalama oran bu hamlelerin ortalama derinliğidir.',
      'Aynı ürünü birden fazla rakip indirime sokmuşsa (onaylı eşleşme varsa) tek satırda birleşir. Kategori listesi yalnızca onaylı eşleşmesi olan ürünleri kapsar.',
      'Bir sitenin ilk okunduğu günde zaten var olan indirimler sayılmaz. Sistemde az veri varsa sayılar eksik olur; ekranda uyarı çıkar.',
    ],
    faq: [{ q: 'Liste neden boş?', a: 'Seçilen dönemde fiyatı düşen ya da yeni indirime giren rakip ürünü kaydedilmemiştir. Dönemi 90 güne çıkarın ya da veri biriktirmek için bekleyin.' }],
    images: [],
    keywords: ['en çok indirim', 'indirim', 'sektör', 'rakip indirimi', 'kategori', 'indirim oranı', 'indirim sayısı'],
  },
  {
    id: 'rakip-durum', group: 'daily', href: '/rakip-durum', access: 'marketing:read', title: 'Rakip stok, yeni ürün ve kargo koşulları',
    summary: 'Rakibin stoğu bitince, yeni ürün girince ve kargo koşulu değişince bilgi verir.',
    purpose: 'Pazarlama fırsatlarını tek yerde toplar: rakibin stoğu tükenen ürünü öne çıkarmak, sisteme giren yeni rakip ürünlerden haberdar olmak ve rakiplerin ücretsiz kargo sınırındaki değişiklikleri izlemek.',
    steps: [
      '“Rakip stok, yeni ürün ve kargo” sayfasını açın. “Stoğu biten rakipler” sekmesinde, eşleşmiş ürünlerinizde stoğu tükenen rakipler listelenir; sağdaki öneri, rakiplerin tamamı mı yoksa bir kısmı mı stoksuz olduğuna göre ürünü öne çıkarmayı ya da önce fiyatı gözden geçirmeyi söyler.',
      '“Yeni rakip ürünler” sekmesinde sisteme yeni girmiş ve henüz hiçbir ürününüzle eşleşmemiş rakip ürünleri görürsünüz. “Pazarlama” başlığındaki sarı sayı okunmamış bildirim sayısıdır. Ürünü eşleştirmek için Eşleşmeler sayfasındaki “Yeni ürünler”e gidin; bildirimi “Okundu” ile kapatın.',
      '“Kargo ve sepet koşulları” sekmesinde her rakibin ücretsiz kargo sınırı ve minimum sepet tutarı ile değişiklik geçmişi görünür.',
    ],
    reading: [
      'Stok bilgisi, rakip ürün sayfasındaki stok durumundan gelir ve fiyat taramasıyla birlikte güncellenir. Veri güncel değilse ya da eşleşme onaylı değilse ürün listeye girmez.',
      'Önemli sınır (yeni ürün): sistem rakip sitelerin ürün listesini kendiliğinden taramaz. Bildirim, rakip ürün sisteme elle (ya da ileride otomatik keşifle) girdiğinde oluşur; dosyayla toplu yüklenenler bildirim üretmez. Rakibin sitesine yeni ürün koyduğunu kendiliğinden fark etmek ayrı bir geliştirmedir.',
      'Önemli sınır (kargo): koşul yalnızca rakibin ana sayfasında yazı olarak geçiyorsa okunur (“1.500 TL ve üzeri ücretsiz kargo” gibi). Görselin içindeyse ya da sepet sayfasındaysa “Bulunamadı” yazar. Sistemin ilk okuduğu koşul “değişiklik” sayılmaz; sonraki farklar geçmişe yazılır.',
    ],
    faq: [
      { q: 'Neden kargo koşulu “Bulunamadı”?', a: 'Rakip bu bilgiyi ana sayfada yazı olarak vermiyordur (ör. afiş görselinde ya da sepette). O rakip için koşulu şimdilik sitesinden elle kontrol edin.' },
      { q: 'Yeni ürün bildirimi neden gelmedi?', a: 'Ürün sisteme elle eklenmemiştir ya da dosyayla yüklenmiştir; ayrıca zaten bir ürününüzle eşleşmiş ürünler için bildirim açılmaz.' },
      { q: 'Stoğu biten ürün neden listede yok?', a: 'Eşleşme onay bekliyor, veri 48 saatten eski ya da ürünün adresi pasif olabilir. Ürün sayfasından durumu kontrol edin.' },
    ],
    images: [],
    keywords: ['stok', 'stokta yok', 'tükendi', 'yeni ürün', 'alarm', 'kargo', 'ücretsiz kargo', 'minimum sepet', 'sepet tutarı', 'rakip', 'öne çıkar', 'pazarlama'],
  },
  {
    id: 'pazarlama-ozeti', group: 'reports', href: '/raporlar', access: 'marketing:read', title: 'Haftalık pazarlama özeti',
    summary: 'Rakip kampanyaları, en çok değişen fiyatlar ve fırsatlar tek sayfada; PDF olarak indirilir.',
    purpose: 'Pazarlama toplantısına ya da haftalık değerlendirmeye hazır tek sayfalık özet. Rakip kampanyaları, indirim hamleleri, karşı kampanya gereken ürünler, stoğu biten rakipler, yeni rakip ürünleri ve kargo koşulu değişikliklerini bir araya getirir.',
    steps: [
      'Raporlar sayfasında “Haftalık pazarlama özeti” sekmesini açın. Başlangıç ve bitiş tarihi boşsa son 7 gün alınır; isterseniz tarihleri seçin.',
      '“PDF indir” düğmesi aynı özeti PDF olarak indirir (yatay A4).',
      'Genel özet raporunda “Pazarlama özeti” bölümü de bulunur. PDF’e dahil edilecek bölümler listesinden bu bölümü işaretleyip kaldırabilirsiniz.',
    ],
    reading: [
      'Üstteki dört kutu: rakip kampanya sayısı (yeni ve biten), dönemdeki indirim hamlesi, karşı kampanya gereken ürün sayısı ve stoğu biten rakip ürünü sayısı.',
      '“Özet yorum” maddeleri verilerden otomatik üretilir; her madde ilgili bölümün ayrıntısına işaret eder. Ayrıntı için ilgili sayfalara bakın: Rakip kampanyaları, İndirim takvimi ve fırsatlar, Rakip stok yeni ürün ve kargo.',
      'Bu özet, o sayfalardaki verilerin derlemesidir; sınırları da aynıdır: kampanyalar rakip ana sayfalarından okunur ve görselin içindeki yazı okunamaz; fırsat önerisi yalnızca tavsiyedir.',
      'Excel/CSV çıktısı yoktur; yalnızca ekran ve PDF vardır.',
    ],
    faq: [
      { q: 'Neden “Kampanya yok” görünüyor?', a: 'Rakip kampanya okuması günde bir çalışır. İlk günlerde ya da rakip yalnızca görsel afiş kullanıyorsa boş kalabilir. Rakip kampanyaları sayfasından “Şimdi tara” ile deneyebilirsiniz.' },
      { q: 'Bu rapor otomatik e-posta ile gelir mi?', a: 'Hayır, şimdilik elle indirilir. Haftalık e-posta, e-posta (SMTP) ayarları hazır olunca eklenebilir.' },
    ],
    images: [],
    keywords: ['pazarlama', 'haftalık', 'özet', 'pdf', 'kampanya', 'rapor', 'fırsat', 'genel özet', 'tek sayfa'],
  },
  {
    id: 'alarmlar', group: 'reports', href: '/alarmlar', title: 'Fiyat alarmları',
    summary: 'Rakip fiyatı sizin fiyatınızın altına inince veya belirli oranda değişince haber verir.',
    purpose: 'Rakip hamlelerinden hemen haberdar olmanız için. Alarmlar uygulamanın içinde görünür (e-posta gönderimi yoktur).',
    steps: [
      '“Fiyat alarmları” sayfasında önce “Kurallar” sekmesini açın. Kural yoksa alarm oluşmaz; hızlı başlamak için “Önerilen iki kuralı ekle”ye basın.',
      'Kendi kuralınızı kurmak için “Yeni kural” kutusunda: ne zaman haber verilsin (rakip bizim fiyatımızın altına inince / rakip fiyatı belirli % değişince), yüzde eşiği, yön (zam veya indirim / yalnız indirim) ve hangi rakip için olduğunu seçip “Kuralı ekle”ye basın.',
      'Kurallar listesinde her kuralın yanındaki “Kapat” düğmesi kuralı geçici olarak durdurur (tekrar açabilirsiniz), “Sil” düğmesi kalıcı olarak kaldırır; her kuralın yanında şimdiye kadar kaç alarm ürettiği yazar.',
      '“Alarmlar” sekmesinde üretilen alarmlar listelenir. Okuduklarınızı “Okundu” ile, hepsini “Tümünü okundu yap” ile kapatın. Üstteki seçiciyle okunmuşları da görebilirsiniz.',
      'Bir alarmın altındaki “Ürüne git” bağlantısı ürün sayfasını açar.',
    ],
    reading: [
      'Her alarm ne olduğunu cümleyle yazar: örn. “Demo Kasap, Flank Steak fiyatı %22 düştü (… → … TL/kg)”. Sağdaki sütunlarda rakibin TL/kg’ı, sizin TL/kg’ınız ve yüzde fark yer alır.',
      '“Fiyat takibi” başlığındaki kırmızı sayı okunmamış alarm sayısıdır.',
      '“Rakip bizim fiyatımızın altına inince” kuralı için ürünün onaylı bir eşleşmesi ve Ragyu fiyatı olmalıdır. Aynı durum için alarm yalnızca geçiş anında bir kez oluşur; tekrar tekrar uyarmaz.',
    ],
    faq: [
      { q: 'Neden hiç alarm gelmiyor?', a: 'Kural tanımlı değildir ya da koşul henüz oluşmamıştır. “Kurallar” sekmesinden kural ekleyin; alarmlar yeni bir tarama fiyat değişimi bulduğunda oluşur.' },
      { q: 'Alarmlar e-posta ile gelir mi?', a: 'Şimdilik hayır; yalnızca uygulama içinde görünür. E-posta bildirimi ileride eklenebilir.' },
      { q: 'Belirli bir rakip için alarm kurabilir miyim?', a: 'Evet. Yeni kuralda “Rakip” seçicisinden tek bir rakibi seçebilirsiniz; “Tüm rakipler” hepsini kapsar.' },
    ],
    images: [
      { file: 'alarmlar.png', alt: 'Alarmlar listesi', caption: 'Alarmlar sekmesi.', marks: ['Okunmamış / tümü seçici ve “Tümünü okundu yap”', 'Alarm metni ve ürüne git bağlantısı', 'Rakip fiyatı, bizim fiyatımız ve fark', 'Okundu düğmesi'] },
      { file: 'alarmlar-kurallar.png', alt: 'Alarm kuralları', caption: 'Kurallar sekmesi.', marks: ['Ne zaman haber verilsin', 'Yüzde eşiği (0 = tam altına inince)', 'Hangi rakip', 'Kuralı ekle düğmesi'] },
    ],
    keywords: ['alarm', 'uyarı', 'bildirim', 'kural', 'rakip altına indi', 'fiyat düştü', 'haber ver', 'okundu', 'e-posta', 'eşik'],
  },
  {
    id: 'fiyat-onerisi', group: 'admin', href: '/fiyat-onerisi', access: 'not-viewer', title: 'Fiyat önerisi ve marj',
    summary: 'Rakip ortalamasına göre önerilen fiyat; maliyet ve marj bilgisiyle birlikte.',
    purpose: 'Her ürün için “fiyatı artırabilir miyim, indirmeli miyim?” sorusuna yanıt verir. Öneri yalnızca bir fikirdir; fiyatlar otomatik değişmez.',
    steps: [
      '“Fiyat önerisi ve marj” sayfasını açın (salt okunur yöneticilere kapalıdır).',
      'Üstteki dört kutu kaç ürünün artırılabilir, indirilebilir veya aynı kalmasının önerildiğini ve kaç paketin maliyetinin girilmediğini söyler.',
      'Maliyetleri girmek için bir satıra tıklayın: paket maliyeti, istenen en düşük marj, alt/üst fiyat limiti ve “rakip ortalamasına göre hedef fark” yazıp kaydedin.',
      'Çok sayıda maliyeti birden girmek için “Toplu maliyet gir”e basın; her satıra “SKU;paket maliyeti” yazın (Excel’den iki sütunu kopyalayıp yapıştırabilirsiniz).',
      'Listeyi arama, kategori ve öneri türüne göre süzün.',
    ],
    reading: [
      '“Önerilen fiyat” rakip ortalamasına göre hesaplanır; maliyet girdiyseniz maliyetin altına inmez ve istediğiniz en düşük marjı korur.',
      '“Değişim” sütunu önerinin şimdiki fiyata göre yüzde farkını ve “Artır / İndir / Aynı kalsın” etiketini gösterir.',
      '“Marj (şimdi → öneri)” = (fiyat − maliyet) ÷ fiyat. Maliyet girilmemişse “maliyet yok” yazar.',
      '“Not” sütunu güvenilirliği söyler: Güvenilir (3+ rakip), Orta (2 rakip), Zayıf (1 rakip). Tek rakibe dayanan öneriye temkinli yaklaşın.',
      'Önerinin yanında “En düşük marj nedeniyle yükseltildi”, “Üst limit nedeniyle düşürüldü” gibi açıklamalar da çıkabilir.',
    ],
    faq: [
      { q: 'Öneri fiyatı otomatik uygular mı?', a: 'Hayır. Fiyatları siz kendi sisteminizde değiştirirsiniz; bu sayfa yalnızca önerir.' },
      { q: 'Hedef farkı (%) ne demek?', a: '0 = rakip ortalaması, −2 = ortalamanın %2 altı, +3 = ortalamanın %3 üstü. Boş bıraktığınız alan uygulanmaz.' },
      { q: 'Maliyeti herkes görür mü?', a: 'Hayır. Maliyet ve marj bilgisi salt okunur yöneticilere kapalıdır.' },
    ],
    images: [
      { file: 'fiyat-onerisi.png', alt: 'Fiyat önerisi ve marj', caption: 'Fiyat önerisi ve marj sayfası.', marks: ['Açıklama kutusu', 'Artırılabilir / indirilebilir / aynı kalsın sayaçları', 'Süzgeçler ve Toplu maliyet gir', 'Önerilen fiyat, değişim ve marj sütunları'] },
      { file: 'fiyat-onerisi-duzenle.png', alt: 'Maliyet ve limit girme penceresi', caption: 'Bir satıra tıklayınca açılan maliyet ve limit penceresi.' },
    ],
    keywords: ['fiyat önerisi', 'marj', 'maliyet', 'önerilen fiyat', 'fiyat artır', 'fiyat indir', 'kâr', 'kar marjı', 'toplu maliyet', 'alt limit', 'üst limit', 'hedef fark'],
  },
  {
    id: 'mevsim', group: 'reports', href: '/mevsim-analizi', title: 'Mevsim ve bayram analizi',
    summary: 'Ramazan, bayram ve özel günlerde rakip fiyatlarının normal döneme göre nasıl değiştiğini gösterir.',
    purpose: 'Bir sonraki özel günde fiyatı ne zaman ve ne kadar ayarlamanız gerektiğini önceden görmek ve geçen yıl ile kıyaslamak için.',
    steps: [
      '“Mevsim ve bayram analizi” sayfasını açın ve “Özel gün” seçicisinden bir dönem seçin (Ramazan, bayramlar, Efsane Cuma gibi).',
      'Altta o dönem için rakip tablosunu okuyun.',
      'Geçen yılla kıyas için geçmiş yıl fiyatlarını yükleyin: “Geçmiş yıl fiyatlarını yükle” kutusunda CSV dosyasını seçip “Yükle”ye basın. Dosya biçimini “Örnek şablonu indir” ile görebilirsiniz.',
      'Yanlış dosya yüklediyseniz sayfanın altındaki yükleme listesinden “Sil” ile kaldırın.',
    ],
    reading: [
      'Kıyas, özel günden önceki 28 günlük “normal dönem” ortalamasına göre yapılır; tablo, rakip bazında bu yılki ortalama değişimi, fiyatı değişen ürün sayısını, stoksuz kalmayı ve geçen yıla göre fiyatı gösterir.',
      '“Bu dönem için yeterli veri yok” uyarısı, sistemde tarama kaydı özel günden sonra başladığı veya onaylı eşleşmeli ürünler yeterince taranmadığı için hesap yapılamadığı anlamına gelir; bu bir hata değildir. Veri biriktikçe kaybolur.',
      '“Geçen yıla göre fiyat”: aynı rakip ve ürün için bu yılki özel gün fiyatının geçen yıla oranıdır (enflasyon dahil).',
      'Sayfanın altında (yalnız pazarlama yetkisi olanlara) seçili özel güne ait rakip kampanyaları listelenir: başlığında o özel günün adı geçenler. Tablodaki fiyat analizi kampanya yazısına değil, taranan ürün fiyatlarına dayanır; kampanya listesi onu tamamlayan ayrı bir bilgidir.',
      'Tablonun altındaki not, yüklediğiniz geçen yıl verisiyle kaç ürünün kıyaslandığını ve geçen yılki ortalama değişimi (örn. %-7) yazar.',
    ],
    faq: [
      { q: 'CSV dosyam nasıl olmalı?', a: 'Sütunlar: Tarih; Rakip; Ürün Kodu; TL/kg. Her satır bir gün, bir rakip ve bir ürün içindir. Rakip adı “Kaynaklar” sayfasındaki adla, ürün kodu ürün listesindeki kodla aynı yazılmalıdır. Ne kadar sık günlük veri olursa kıyas o kadar sağlam olur.' },
      { q: 'Yüklediğim bazı satırlar sayılmadı.', a: 'Yükleme sonucunda okunamayan satırlar ve tanınmayan rakip/ürün adları listelenir; bunları düzeltip yeniden yükleyin.' },
    ],
    images: [{ file: 'mevsim.png', alt: 'Mevsim ve bayram analizi', caption: 'Mevsim ve bayram analizi.', marks: ['Özel gün seçici', 'Karşılaştırma dönemleri', 'Veri yetersizliği uyarısı', 'Rakip tablosu', 'Geçen yıl verisi yükleme alanı'] }],
    keywords: ['mevsim', 'bayram', 'ramazan', 'kurban', 'özel gün', 'efsane cuma', 'black friday', 'geçen yıl', 'geçmiş yıl', 'yıllık kıyas', 'sezon'],
  },

  // ───────────────────────── VERİ VE KAYNAKLAR ─────────────────────────
  {
    id: 'kaynaklar', group: 'data', href: '/kaynaklar', title: 'Kaynaklar ve veri toplama',
    summary: 'Hangi rakip sitesinin ne zaman, ne kadar başarıyla tarandığını gösterir.',
    purpose: 'Verilerin güncel ve sağlıklı olup olmadığını izlemek; yeni rakip eklemek ve tarama sıklığını ayarlamak için kullanılır.',
    steps: [
      '“Kaynaklar ve toplama” sayfasında “Kaynaklar” sekmesini açın. Her rakip site bir satırdır.',
      'Yeni rakip için “+ Kaynak ekle”ye basın ve alan adını (örn. rakip.com) yazın. Ürüne rakip URL’si eklerseniz kaynak otomatik de oluşur.',
      'Taramanın sıklığını “Aralığı düzenle” ile değiştirin (en az 5 dakika).',
      '“Site adaptörlerini ata”, bilinen sitelerde okuma yöntemini otomatik seçer. “Durdur” kaynağın taramasını durdurur; toplu yüklenen pasif adresleri “N pasif URL’yi etkinleştir” ile açarsınız.',
      '“Not / etiket” düğmesiyle kaynağa not düşersiniz.',
    ],
    reading: [
      '“Veri durumu” rozeti: Güncel, Güncel değil (taranamıyor), Hiç veri yok, Pasif. Altında “48 sa sonra eskir” gibi ne zaman bayatlayacağı yazar.',
      '“Son deneme” ve “Son başarılı kontrol” arasında fark varsa son denemeler hata almış olabilir.',
      '“İzlenen URL” ve “Hatalı” sayıları kaç sayfa izlendiğini ve kaçının hata verdiğini gösterir.',
    ],
    faq: [
      { q: 'Veri durumu “Güncel değil” görünüyor.', a: 'Site bir süredir taranamıyor. Hatalı sayfalar için “Hata veren ürünler” sekmesine, gerekirse yöneticiye bakın.' },
      { q: 'Tarama aralığını çok kısa yapabilir miyim?', a: 'En az 5 dakika girilebilir. Çok sık tarama rakip siteyi yorabilir; varsayılan aralığı korumak daha güvenlidir.' },
    ],
    images: [{ file: 'kaynaklar.png', alt: 'Kaynaklar listesi', caption: 'Kaynaklar sekmesi.', marks: ['Sekmeler: kaynaklar, hata veren, pasif ürünler', '+ Kaynak ekle ve Site adaptörlerini ata', 'Veri durumu ve son tarama zamanları', 'İzlenen URL ve hatalı sayısı', 'Aralığı düzenle ve Not / etiket (sağa kaydırınca Durdur)'] }],
    keywords: ['kaynak', 'rakip sitesi', 'tarama', 'veri toplama', 'güncel değil', 'kaynak ekle', 'adaptör', 'aralık', 'durdur', 'site ekle', 'rakip ekle', 'tarama sıklığı'],
  },
  {
    id: 'pasife-alma', group: 'data', href: '/kaynaklar', title: '404 veren ürünleri pasife alma',
    summary: 'Sayfası siteden kalkmış rakip ürünleri tek tıkla taramadan çıkarırsınız; geçmiş fiyatlar silinmez.',
    purpose: 'Rakip bir ürünü satıştan kaldırınca sayfası “bulunamadı” (404) verir. Bu ürünler listelerde hata olarak kalıp sizi yanıltmasın diye pasife alınır.',
    steps: [
      '“Kaynaklar ve toplama” sayfasında “Hata veren ürünler” sekmesini açın.',
      'Tek bir ürünü pasife almak için satırdaki “Pasife al”a basın. Birden fazla için kutularını işaretleyip “Seçilenleri pasife al”a basın.',
      '“Tüm 404 verenleri pasife al” düğmesi sayfası bulunamayan hepsini birden pasife alır.',
      'Dilerseniz “Art arda 404 alan ürünü otomatik pasife al” kutusunu işaretleyip kaç gün beklenmesi gerektiğini (1–60 gün) yazın ve “Kaydet”e basın; sistem bunu kendisi yapar.',
      'Sayfa sitede geri gelirse “Pasif ürünler” sekmesinden ürünü seçip “Seçilenleri geri aç”a basın.',
    ],
    reading: [
      'Pasif ürünler taranmaz; hata listelerinde ve günlük listede çıkmazlar. Geçmiş fiyat gözlemleri silinmez.',
      '“Pasif ürünler” sekmesinde pasife alınma nedeni yazar: “Otomatik” olanlar art arda 404 aldığı için sistemce pasife alınmıştır.',
      '“404 sayısı”, ürünün art arda kaç kez bulunamadığını gösterir.',
    ],
    faq: [
      { q: 'Pasife aldığım ürünün geçmişi silinir mi?', a: 'Hayır. Pasife almak yalnızca taramayı durdurur; geçmiş fiyatlar raporlarda ve geçmişte durur.' },
      { q: 'Yanlışlıkla pasife aldım.', a: '“Pasif ürünler” sekmesinden geri açın; hemen taranmaya başlar.' },
      { q: 'Otomatik pasife alma güvenli mi?', a: 'Sadece art arda belirlediğiniz gün sayısı kadar 404 alan ürünler için çalışır. Kısa süreli site arızalarında pasife alınmaması için gün sayısını 3 veya daha yüksek tutmanız önerilir.' },
    ],
    images: [
      { file: 'kaynaklar-hata.png', alt: 'Hata veren ürünler sekmesi', caption: '“Hata veren ürünler” sekmesi.', marks: ['Seçilenleri pasife al ve Tüm 404 verenleri pasife al', 'Otomatik pasife alma ayarı', 'Hata mesajı ve son deneme', 'Satır bazında Pasife al'] },
      { file: 'kaynaklar-pasif.png', alt: 'Pasif ürünler sekmesi', caption: '“Pasif ürünler” sekmesi: geri açma buradan yapılır.' },
    ],
    keywords: ['404', 'pasife al', 'pasif', 'bulunamadı', 'hata veren', 'sayfa kalktı', 'satıştan kalktı', 'geri aç', 'otomatik pasife alma', 'ürün kaldırıldı'],
  },
  {
    id: 'ice-aktar', group: 'admin', href: '/ice-aktar', access: 'catalog:write', title: 'İçe / dışa aktarma (toplu yükleme)',
    summary: 'Ürün kataloğunu, Ragyu sayfa adreslerini ve rakip bağlantılarını dosyayla toplu yüklersiniz.',
    purpose: 'Yüzlerce ürünü tek tek girmek yerine Excel veya CSV dosyasıyla topluca yüklemek için kullanılır. Satır bazında hata raporu verilir.',
    steps: [
      '“İçe / dışa aktar” sayfasını açın.',
      'Önce “Excel şablonu” veya “CSV şablonu”nu indirip doldurun. Aynı ürün kodu birden fazla satırda ise her satır ayrı bir gramaj varyantı olur. Başlık adları esnektir (Ürün Adı, SKU, Fiyat, Marka, Kategori gibi).',
      '“Katalog içe aktar” kutusunda dosyayı seçip “İçe aktar”a basın. Gramajı olmayan satırlar için varsayılan bir paket (örn. 1 kg) yazabilirsiniz; boş bırakırsanız o satırlar hata olarak raporlanır.',
      '“Ragyu ürün sayfalarını toplu içe aktar”: Product Code (veya SKU) ve Seller URL sütunlu bir dosya yükleyin. Yüklenen sayfalar sıraya girer ve Ragyu’nun güncel satış fiyatı oradan okunur. “Ragyu sayfalarını şimdi oku” bu sırayı beklemeden hemen çalıştırır.',
      '“Rakip URL’lerini toplu içe aktar”: Product Code ve Seller URL sütunlu dosya yükleyin. Kayıtlar “inceleme bekliyor” olarak açılır, adresler pasif eklenir; taramayı Kaynaklar sayfasından kaynak bazında başlatırsınız.',
      '“Rakip ürün önerilerini içe aktar (Excel/CSV)”: daha önce başka bir sistemden aldığınız eşleşme önerilerini yükler. Dosyadaki puana güvenilmez, puan ve uyuşmazlıklar yeniden hesaplanır; hepsi “önerildi” olur ve insan onayı bekler.',
      '“Mevcut kataloğu Excel’e aktar” tüm kataloğu dışarı alır. Sayfanın en altındaki “Ticimax” kutusu, Ticimax katalog bağlantısının henüz yapılandırılmadığını söyler; şimdilik katalog CSV/Excel ile yönetilir.',
    ],
    reading: [
      'Her içe aktarmanın sonunda kaç satırın eklendiği, atlandığı ve hata aldığı yazar; hatalı satırların numarası ve nedeni listelenir.',
      'Rakip URL’leri pasif eklenir; “Kaynaklar” sayfasında “pasif URL’yi etkinleştir” demeden gerçek siteye istek gitmez.',
    ],
    faq: [
      { q: 'Dosyam hata verdi.', a: 'Hata raporunda satır numarası ve nedeni yazar; dosyada düzeltip yeniden yükleyin. Başarılı satırlar zaten eklenmiştir, aynı ürünler tekrarlanmaz.' },
      { q: 'Gramaj sütunum yok.', a: 'Varsayılan paket kutusuna (örn. 1 kg) bir değer yazın veya gramaj bilgisini sonradan Ürünler sayfasından “Gramaj dosyası yükle” ile ekleyin.' },
    ],
    images: [{ file: 'ice-aktar.png', alt: 'İçe aktar sayfası', caption: 'İçe / dışa aktar sayfası.', marks: ['Excel / CSV şablonları ve katalog dışa aktarma', 'Katalog içe aktarma ve varsayılan gramaj', 'Ragyu ürün sayfalarını toplu yükleme', 'Ragyu sayfalarını şimdi oku', 'Rakip URL’lerini toplu yükleme', 'Rakip ürün önerilerini içe aktarma', 'Ticimax bilgi kutusu (henüz yapılandırılmadı)'] }],
    keywords: ['içe aktar', 'toplu yükle', 'excel yükle', 'csv yükle', 'katalog', 'şablon', 'dosya yükle', 'import', 'rakip url yükle', 'ragyu sayfası yükle', 'toplu ürün', 'hata raporu'],
  },

  // ───────────────────────── YÖNETİM ─────────────────────────
  {
    id: 'kullanicilar', group: 'admin', href: '/kullanicilar', access: 'user:manage', title: 'Çalışan hesapları',
    summary: 'Yalnızca sistem yöneticisi hesap açar, rol değiştirir ve şifre sıfırlar.',
    purpose: 'Her çalışanın ayrı hesabı olur; kimin ne yaptığı bu sayede izlenebilir. Herkese açık kayıt yoktur.',
    steps: [
      '“Çalışan hesapları” sayfasında “+ Çalışan hesabı aç”a basın.',
      'Kullanıcı adı, ad soyad ve rol seçin (e-posta isteğe bağlıdır) ve hesabı oluşturun.',
      'Ekranda bir kez gösterilen geçici şifreyi güvenli bir kanaldan çalışana iletin; sonra gösterilmez.',
      'Şifresini unutan çalışan için “Şifre sıfırla”ya basın; yeni geçici şifre üretilir, çalışanın açık oturumları kapanır ve ilk girişte değiştirmesi istenir.',
      'Rolü satırdaki seçiciden değiştirirsiniz. Hesabı “Aktif / Devre dışı” duruma getirebilirsiniz; işten ayrılan çalışanın hesabını devre dışı bırakın. Kendi rolünüzü ve durumunuzu değiştiremezsiniz.',
    ],
    reading: ['“Şifre değişimi bekliyor” notu, çalışanın henüz geçici şifreyi değiştirmediğini gösterir. “Son giriş” sütunu en son ne zaman girdiğini söyler.', 'Her hesap işlemi “İşlem kaydı”na yazılır.'],
    faq: [
      { q: 'Aynı hesabı iki kişi kullanabilir mi?', a: 'Önerilmez. Her çalışanın ayrı hesabı olursa denetim kayıtları anlamlı olur.' },
      { q: 'Yönetici şifresini unutursa?', a: 'Sunucu yöneticisi komut satırından yeni bir yönetici hesabı açabilir (bkz. kurulum belgesi).' },
    ],
    images: [{ file: 'kullanicilar.png', alt: 'Çalışan hesapları', caption: 'Çalışan hesapları sayfası.', marks: ['Çalışan hesabı aç', 'Hesap listesi, rol ve durum', 'Şifre sıfırla'] }],
    keywords: ['kullanıcı', 'çalışan hesabı', 'hesap aç', 'şifre sıfırla', 'rol değiştir', 'yeni kullanıcı', 'personel', 'yönetici', 'geçici şifre', 'hesabı kapat', 'hesap açmak', 'kullanıcı açmak', 'yeni çalışan'],
  },
  {
    id: 'denetim', group: 'admin', href: '/denetim', access: 'audit:read', title: 'İşlem kaydı',
    summary: 'Kim, neyi, ne zaman yaptı: uygulamadaki tüm önemli işlemlerin kaydı. Yalnızca sistem yöneticisi görür.',
    purpose: 'Bir değişikliği kimin yaptığını bulmak ve güvenliği izlemek için kullanılır. Kayıtlar uygulama içinden değiştirilemez veya silinemez. Sol menüde “Yönetim” altında, yalnızca sistem yöneticisinin hesabında görünür.',
    steps: [
      'Sol menüde “Yönetim” altındaki “İşlem kaydı”nı açın.',
      '“Kişi” kutusundan bir çalışanı seçin; yalnızca onun işlemleri kalır.',
      '“Konu” kutusundan işlem grubunu seçin (Eşleşmeler, URL işlemleri, Ürün düzenleme, Maliyet ve fiyat sınırları, Alarmlar, Not ve etiket, Hesap işlemleri, Giriş ve şifre, Rakipler ve ayarlar gibi).',
      'Belirli bir günü görmek için “Başlangıç tarihi” ve “Bitiş tarihi”ni seçin. Tek gün için ikisine de aynı tarihi girin.',
      'Ürün kodu, URL veya not içinden aramak için “Ara” kutusunu kullanın. Hepsini silmek için “Süzgeçleri temizle”ye basın.',
      'Tabloyu dosya olarak almak için “Excel” veya “CSV” düğmesine basın. Dosya, ekrandaki süzgece uyan tüm kayıtları içerir.',
    ],
    reading: [
      'Her satırda zaman, işlemi yapan çalışan, işlemin adı ve kısa bir ayrıntı yazar. Ayrıntının altındaki “Ham kayıt”, işlemin tam teknik kaydını gösterir.',
      'Şunlar kaydedilir: eşleşme onay/ret/değiştirme, ürün ve paket düzenleme, katalog ve liste içe aktarma, maliyet girişi, not ve etiket, alarm kuralları, rakip ve URL ayarları, hesap işlemleri (açma, rol, şifre sıfırlama), giriş, çıkış ve hatalı giriş denemeleri, Excel/PDF indirmeleri.',
      'Çalışanların yalnızca baktığı sayfalar kaydedilmez; değişiklik yapan işlemler kaydedilir.',
    ],
    faq: [
      { q: 'Kayıtları silebilir miyim?', a: 'Hayır. İşlem kayıtları güvenlik amacıyla uygulama içinden silinemez veya düzenlenemez. Güncelleme sırasında eski kayıtlar korunur.' },
      { q: 'Onay yetkilisi de bu sayfayı görür mü?', a: 'Hayır. Bu sayfa yalnızca sistem yöneticisine açıktır.' },
      { q: 'Birisi yanlış şifre girerse görünür mü?', a: 'Evet. Hesabı bilinen bir kullanıcı adıyla yapılan hatalı giriş denemeleri “Hatalı giriş denemesi” olarak yazılır.' },
    ],
    images: [{ file: 'denetim.png', alt: 'İşlem kaydı', caption: 'İşlem kaydı sayfası.' }],
    keywords: ['denetim', 'işlem kaydı', 'kayıt', 'log', 'kim yaptı', 'kim değiştirdi', 'geçmiş işlemler', 'audit', 'izleme', 'hatalı giriş'],
  },
  {
    id: 'sorun-giderme', group: 'start', title: 'Sık karşılaşılan durumlar ve çözümleri',
    summary: 'Takılırsanız önce buraya bakın.',
    purpose: 'En sık sorulan durumlar için kısa çözüm listesi.',
    steps: [
      'Bir ürün “Kıyas yok” görünüyorsa: Eşleşmeler sayfasında onay bekleyen eşleşmesi var mı bakın; ürün sayfasında teklifin neden dışlandığını okuyun.',
      'Fiyat çok eski görünüyorsa: Kaynaklar sayfasında o sitenin “Veri durumu”na bakın; Hata veren ürünler sekmesinde sorunlu adresler çıkar.',
      'Fiyat veya gramaj yanlışsa: Ürün sayfasında “Gramaj hesabı”na bakın, gerekirse “Gramaj düzeltmesi” girin.',
      'Rapor boş geliyorsa: süzgeçleri (kategori, stok, tarih) temizleyin; “Yalnızca stokta olanlar” seçiliyse stoksuz teklifler gelmez.',
      'Bir düğme görünmüyorsa: rolünüz o işleme izin vermiyor olabilir (bkz. Roller ve yetkiler).',
    ],
    reading: ['Sorun geçmezse ekran görüntüsünü ve ne yapmaya çalıştığınızı sistem yöneticisine iletin.'],
    faq: [
      { q: 'Tarayıcı güvenlik uyarısı veriyor.', a: 'Şirket içi sertifika kullanıldığı için normaldir; bir kez geçmeniz yeterlidir.' },
      { q: 'Sayfa yükleniyor yazıp kaldı.', a: 'Sayfayı yenileyin (F5). Devam ederse VPN bağlantınızı kontrol edin.' },
    ],
    images: [],
    keywords: ['sorun', 'hata', 'çalışmıyor', 'yardım', 'boş geliyor', 'eski fiyat', 'yanlış fiyat', 'yükleniyor', 'takıldım', 'çözüm', 'neden'],
  },
];
