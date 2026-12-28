# Paneldesk

[English](README.md)

> Resmî olmayan bir projedir; Anthropic ile bağlantılı değildir. "Claude" ve "Claude Code" Anthropic'in markalarıdır.

![Paneldesk](docs/screenshot.png)

Bütün Claude Code oturumlarını tek pencerede ve durumlarıyla gösterir. Mac'te (Apple Silicon) denendi. Windows desteği deneyseldir; Linux desteklenmez. Arayüz sistem dili Türkçe ise Türkçe, değilse İngilizce açılır.

## Gereksinimler

- [Claude Code](https://claude.com/claude-code), kurulu ve giriş yapılmış (2.1.358 ile geliştirildi)
- Node.js 24

## Çalıştırma

```
git clone https://github.com/hhyalcin/paneldesk.git
cd paneldesk
npm ci
npx install-electron
npm start
```

`npm test` birim testlerini çalıştırır. `npm run dist` uygulamayı `release/` altına paketler.

## Sanal ofis

Ana ekranda her oturum bir pixel karakterdir: çalışan masasında, seni bekleyen senin masanda, boşta olan mola köşesinde, uygulama dışında çalışan camdadır; dışarıda çalışmayan oturum yalnızca listede görünür. Yazılar üst üste binmez, sığmayan ad ve balon karakterin üzerine gelince açılır. Renk projeyi, aksesuar oturumu gösterir. Karaktere tıklayınca ofis solda kalır, terminali sağda açılır; "Ofis" düğmesi ofisi tekrar tam ekran yapar.

## Dışarıdaki oturumlar ve hızlı erişim

- Arka plan oturumuna (`claude --bg`) tıklayınca terminali burada açılır. "Ayrıl" oturumu durdurmaz.
- Başka terminalde açık oturumda "Buraya al" de, sonra orada kapat; "Devam et" burada çıkar.
- `Cmd J` (Windows'ta `Ctrl Shift J`) en uzun bekleyen oturumu açar. Mac'te Dock simgesi bekleyen sayısını gösterir.
- "Yeni oturum" son klasörleri listeler.
- "Düz terminal" seçilen klasörde Claude'suz bir kabuk açar (Mac'te oturum kabuğun, Windows'ta PowerShell). Kaydedilmez, kapanınca geri açılmaz.
- `«` düğmesi veya `Cmd B` (Windows'ta `Ctrl Shift B`) sol paneli daraltır; durum simgeleri görünür kalır.
- Dışarıdaki oturum beklemeye geçince de bildirim gelir; 30 saniye gecikebilir.

## Terminal görünümü

Seçili terminalin üstünde karakteri masasında durur; balonunda ne yaptığı veya ne sorduğu yazar. "Aa" düğmesi tema (Ofis, Sakin, Klasik), yazı, imleç ve proje rengini değiştirir. `Cmd +`, `Cmd -`, `Cmd 0` (Windows'ta `Ctrl`) yazı boyutunu ayarlar. Ofisle terminal arasındaki sınır sürüklenir, yanındaki düğme ofisi gizler. Görünüm ayarları bu bilgisayarda, uygulamanın veri klasöründe saklanır.

## Balon verisi

Üstteki balon Claude'un ne yaptığını veya ne sorduğunu yazar. Veri, uygulamanın açtığı yerel kapıdan gelir:

- Yalnızca `127.0.0.1` üzerinde rastgele bir portu dinler; uygulama kapanınca kapanır.
- Her oturumun ayrı anahtarı vardır; yalnızca ortam değişkeniyle verilir, diske yazılmaz.
- Claude Code'a `--settings` ile oturuma özel HTTP hook eklenir. Kullanıcının kendi ayar dosyaları değişmez.
- Balon, araç girdilerinden komut metnini, dosya içeriğini ve tam yolu almaz. Claude'un kendi yazdığı satır balonda görünür; o satırda yol veya komut geçiyorsa görünür (kod blokları atlanır).

Oda resimleri depodadır. Sahneyi değiştirirsen `npx electron scripts/rooms.mjs` ile yeniden üret.

## Mac'te imzalı derleme

Node.js 24, `claude` ve Anahtar Zinciri'nde bir imza sertifikası gerekir.

```
security find-identity -v -p codesigning
npm ci
npx install-electron
npm test
npm start
npm run dist
codesign --verify --deep --strict --verbose=2 "release/mac-arm64/Paneldesk.app"
```

- `npm run dist` Anahtar Zinciri'ndeki uygun sertifikayı kendisi bulur. Intel Mac'te çıktı `release/mac/` altındadır.
- Yalnızca kendi Mac'inde kullanacaksan noter onayı (notarization) gerekmez. Başka Mac'lere dağıtmak için "Developer ID Application" sertifikası ve noter onayı gerekir.
- Sertifikayı, `.p12` dosyasını ve Apple parolalarını depoya koyma.

## Bilinmesi gerekenler

- Windows'ta `claude.exe` gerekir; npm ile kurulan `claude.cmd` desteklenmez.
- Uygulamayı kısa bir klasör yoluna koy. Yol toplam 260 karakteri aşarsa terminal açılamaz (`Cannot find conpty.dll`).
- Uygulama kapanınca içindeki oturumlar durur. "Devam et" konuşmayı geri açar.
- Kayıt yalnızca klasör, iş adı, model, oturum kimliği, renk ve aksesuar içerir. Terminal içeriği ve balon metni yazılmaz.
- Electron güncel tutulmalıdır: `npm outdated electron`, `npm audit`.

## Elle denemeler

- `npx electron scripts/smoke.mjs <proje> <çıktı>`: gerçek Claude oturumu açar, kota harcar. `SMOKE=ikili` ikiliyi, `SMOKE=balon` balonları, `SMOKE=guvenlik` saldırı senaryolarını, `SMOKE=ofis` sahte oturumlarla ofisi ve terminal görünümünü dener (son ikisi kota harcamaz; `SMOKE=ofis OLCUM=1` ofisin yükünü ölçer).
- `node scripts/measure.mjs <exe> <veri klasörü> <oturum sayısı>`: kaynak tüketimini ölçer.

## Lisans

[MIT](LICENSE). Üçüncü taraf bildirimleri: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
