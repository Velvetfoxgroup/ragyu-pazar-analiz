/**
 * Yardım sayfasının (apps/web/src/help/content.ts) ekran görüntülerini DEMO VERİYLE yeniden üretir; numaralı işaretler görüntüye çizilir.
 * Çalışan uygulamayı gezer (API + web ayakta, demo verisi yüklü, `playwright` kurulu). Çıktı: apps/web/public/yardim/*.png
 *   E2E_USER=demo E2E_PASS=... [E2E_URL=http://localhost:3100] node tools/yardim-goruntu-al.cjs [çıktı-klasörü] [ad1,ad2]
 * Tek bir görüntüyü yenilemek için ikinci argümana adını (örn. panel,urunler) yazın. İşaret sırası content.ts içindeki `marks` sırasıyla aynı olmalıdır.
 * Üretilen görüntülerde yalnızca demo veri vardır; kimlik bilgisi saklanmaz.
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.argv[2] || path.resolve(__dirname, '../apps/web/public/yardim'); const ONLY = process.argv[3] ? process.argv[3].split(',') : null;
const BASE = process.env.E2E_URL || 'http://localhost:3100';
const USER = process.env.E2E_USER, PASS = process.env.E2E_PASS;
if (!USER || !PASS) { console.error('E2E_USER ve E2E_PASS gerekli.'); process.exit(1); }
let PID = '';
fs.mkdirSync(OUT, { recursive: true });

// ---- sayfa içi yardımcılar: spec -> kutu (belge koordinatı)
const HELPERS = `
window.__find = function(spec){
  const vis=(e)=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0;};
  const norm=(s)=>(s||'').replace(/\\s+/g,' ').trim().toLowerCase();
  if (typeof spec==='string'){
    const starts = spec.startsWith('~'); const t=norm(starts?spec.slice(1):spec);
    let best=null,ba=1e12;
    for(const e of document.querySelectorAll('.main *, .side *, form *, body *')){
      if(!vis(e)) continue; const x=norm(e.textContent); if(!x) continue;
      if(starts? !x.startsWith(t): x!==t) continue;
      const r=e.getBoundingClientRect(); const a=r.width*r.height; if(a<ba){ba=a;best=e;}
    }
    return best;
  }
  if (spec.css){const l=[...document.querySelectorAll(spec.css)].filter(vis);return l[spec.i||0]||null;}
  if (spec.card){const h=window.__find(spec.card);return h?h.closest('.card'):null;}
  if (spec.tr){const c=window.__find(spec.tr);return c?c.closest('tr'):null;}
  if (spec.parent){const c=window.__find(spec.parent);return c?c.parentElement:null;}
  if (spec.js){return (new Function('return ('+spec.js+')'))();}
  return null;
};
window.__box = function(spec){
  const els=(spec.union?spec.union:[spec]).map(s=>window.__find(s)).filter(Boolean);
  if(!els.length) return null;
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(const e of els){const r=e.getBoundingClientRect();x0=Math.min(x0,r.left+scrollX);y0=Math.min(y0,r.top+scrollY);x1=Math.max(x1,r.right+scrollX);y1=Math.max(y1,r.bottom+scrollY);}
  return {x:x0,y:y0,w:x1-x0,h:y1-y0};
};
window.__mark = function(boxes,pins){
  let o=document.getElementById('__marks'); if(o) o.remove(); o=document.createElement('div'); o.id='__marks'; o.style.cssText='position:absolute;left:0;top:0;width:0;height:0;z-index:99999;pointer-events:none';
  boxes.forEach((b,i)=>{ if(!b) return;
    if(pins){ const cx=b.x+b.w/2, up=pins[i]==='above'; const cy=up? b.y-20 : b.y+b.h+20; const ln=document.createElement('div'); ln.style.cssText='position:absolute;left:'+(cx-1)+'px;top:'+(up?cy+10:b.y+b.h)+'px;width:2px;height:'+(up?(b.y-cy-10):(cy-10-(b.y+b.h)))+'px;background:#141ed2'; const n=document.createElement('div'); n.textContent=String(i+1); n.style.cssText='position:absolute;left:'+(cx-11)+'px;top:'+(cy-11)+'px;width:22px;height:22px;border-radius:50%;background:#141ed2;color:#fff;font:700 13px/22px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff'; o.appendChild(ln);o.appendChild(n); return; }
    const r=document.createElement('div'); r.style.cssText='position:absolute;left:'+(b.x-3)+'px;top:'+(b.y-3)+'px;width:'+(b.w+6)+'px;height:'+(b.h+6)+'px;border:2px solid #141ed2;border-radius:8px;background:rgba(20,30,210,.04)';
    const n=document.createElement('div'); n.textContent=String(i+1); n.style.cssText='position:absolute;left:'+(Math.max(2,b.x-14))+'px;top:'+(Math.max(2,b.y-14))+'px;width:24px;height:24px;border-radius:50%;background:#141ed2;color:#fff;font:700 14px/24px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff';
    o.appendChild(r);o.appendChild(n);});
  document.body.appendChild(o);
};
`;

const main = (h) => ({ main: true, h });
// Tanımlar. clip: {main:true,h} ana alan | {full:true,w,h} sol menü dahil | {around:[spec], pad:[l,t,r,b]}
const SHOTS = [
  { f: 'giris', url: '/login', auth: false, clip: { around: [{ css: 'form' }], pad: [60, 240, 60, 50] }, marks: [{ css: '#u' }, { css: '#p' }, { css: 'form button' }] },
  { f: 'hesabim', url: '/hesabim', clip: main(330), marks: [{ union: [{ css: 'input[type=password]', i: 0 }, { css: 'input[type=password]', i: 1 }] }, 'Şifreyi değiştir'] },
  { f: 'menu', url: '/', clip: { full: true, w: 760, h: 860 }, marks: [{ css: '.side .nav' }, { union: [{ css: '.side .nav .sec' }, 'Denetim kayıtları'] }, { css: '.side .user' }, { css: '.main .head' }] },
  { f: 'panel', url: '/', clip: main(1250), marks: [{ css: '.main > .card', i: 0 }, { css: '.main .chips', i: 0 }, { css: '.main .grid.g3', i: 0 }, { css: '.main .grid.g2', i: 0 }, { union: ['Fiyat değişikliği tespit edilen siteler', { css: '.main .tabs', i: 0 }] }] },
  { f: 'gunluk', url: '/gunluk', clip: main(640), marks: [{ css: '.main .grid', i: 0 }, { css: '.main .card', i: 0 }] },
  { f: 'urunler', url: '/urunler', clip: main(700), marks: [{ css: '.main .card', i: 0 }, { css: '.main .chips', i: 0 }, { union: ['Ragyu sayfalarını şimdi oku', '+ Ürün ekle'] }, { css: '.main thead th', i: 7 }] },
  { f: 'pazar-konumu', url: '/urunler', scale: 3, pins: ['below', 'below', 'above', 'above', 'below'],
    clip: { around: [{ js: "[...document.querySelectorAll('.main tbody [role=img]')].find(g=>g.querySelectorAll('i').length===2).parentElement" }], pad: [40, 48, 40, 52] },
    marks: [
      { js: "[...document.querySelectorAll('.main tbody [role=img]')].find(g=>g.querySelectorAll('i').length===2).parentElement.querySelector('.sub span:first-child')" },
      { js: "[...document.querySelectorAll('.main tbody [role=img]')].find(g=>g.querySelectorAll('i').length===2).parentElement.querySelector('.sub span:last-child')" },
      { js: "[...document.querySelectorAll('.main tbody [role=img]')].find(g=>g.querySelectorAll('i').length===2).querySelectorAll('i')[0]" },
      { js: "[...document.querySelectorAll('.main tbody [role=img]')].find(g=>g.querySelectorAll('i').length===2).querySelectorAll('i')[1]" },
      { js: "[...document.querySelectorAll('.main tbody [role=img]')].find(g=>g.querySelectorAll('i').length===2).parentElement.querySelector('.sub b')" },
    ] },
  { f: 'pazar-konumu-ucuz', url: '/urunler', prep: async (p) => { await p.locator('button.chip', { hasText: /^En ucuz$/ }).click(); await p.waitForTimeout(2200); }, clip: { around: [{ css: '.main thead' }, { js: "document.querySelectorAll('.main tbody tr')[2]" }], pad: [-560, 10, 20, 18] } },
  { f: 'urun-detay', url: '/urunler/@PID@', clip: main(1280), marks: ['Pasife al', { card: 'Not ve etiketler' }, { js: "[...document.querySelectorAll('.main h2')].find(h=>h.textContent.startsWith('500 g')).parentElement" }, { css: '.main .grid.g4', i: 0 }, { js: "[...document.querySelectorAll('.main .note')].find(n=>n.textContent.includes('Gramaj çarpanı'))" }, { css: '.main .tabs', i: 0 }, { css: '.main .tw', i: 0 }] },
  { f: 'urun-baglantilar', url: '/urunler/@PID@', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Rakip bağlantıları/ }).click(); await p.waitForTimeout(1500); }, clip: { around: [{ css: '.main .tabs', i: 0 }, { css: '.main .tw', i: 0 }], pad: [18, 70, 0, 20] }, marks: ['+ Rakip URL’si ekle', { css: '.main .tw tbody tr:first-child td:nth-child(2)' }, { css: '.main .tw tbody tr:first-child td:last-child' }] },
  { f: 'fiyat-gecmisi', url: '/urunler/@PID@', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Fiyat geçmişi/ }).click(); await p.waitForTimeout(2400); },
    clip: { around: [{ css: '.main .tabs', i: 0 }, { js: "[...document.querySelectorAll('.main h3')].find(h=>h.textContent.includes('Son değişiklikler')).nextElementSibling" }], pad: [18, 10, 6, 6] },
    marks: [{ parent: '30 gün' }, { parent: 'Paket fiyatı' }, { js: "[...document.querySelectorAll('.main button.chip')].find(b=>b.textContent.includes('(demo)')).parentElement" }, { js: "[...document.querySelectorAll('.main svg')].find(s=>s.getBoundingClientRect().width>400)" }, '~Ragyu (kesik çizgi)', { union: [{ js: "[...document.querySelectorAll('.main h3')].find(h=>h.textContent.includes('Kampanya'))" }, { js: "[...document.querySelectorAll('.main h3')].find(h=>h.textContent.includes('Kampanya')).nextElementSibling" }] }, { union: [{ js: "[...document.querySelectorAll('.main h3')].find(h=>h.textContent.includes('Stokta olmayan'))" }, { js: "[...document.querySelectorAll('.main h3')].find(h=>h.textContent.includes('Stokta olmayan')).nextElementSibling" }] }, { union: [{ js: "[...document.querySelectorAll('.main h3')].find(h=>h.textContent.includes('Son değişiklikler'))" }, { js: "[...document.querySelectorAll('.main h3')].find(h=>h.textContent.includes('Son değişiklikler')).nextElementSibling" }] }] },
  { f: 'not-etiket', url: '/urunler/@PID@', clip: { around: [{ card: 'Not ve etiketler' }], pad: [0, 8, 0, 8] }, marks: [{ union: ['~bayram ürünü', '~önemli'] }, { union: [{ css: '.main .card:nth-child(3) input', i: 0 }, 'Etiket ekle'] }, { css: '.main .card:nth-child(3) textarea' }, { js: "[...document.querySelectorAll('.main .card')].find(c=>c.textContent.includes('Not ve etiketler')).querySelector('button.btn.sm:not(.pri):last-of-type')" }] },
  { f: 'eslesmeler-onay', url: '/eslesmeler', clip: main(640), marks: [{ css: '.main .tabs', i: 0 }, { css: '.main .row', i: 2 }, { css: '.main tbody tr:first-child td:last-child' }, { css: '.main thead th', i: 4 }] },
  { f: 'eslesmeler-karar', url: '/eslesmeler', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Karara/ }).click(); await p.waitForTimeout(1800); }, clip: main(560) },
  { f: 'eslesmeler-yeni', url: '/eslesmeler', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Yeni ürünler/ }).click(); await p.waitForTimeout(1800); }, clip: main(760), marks: [{ css: '.main .card', i: 0 }, { css: '.main tbody tr:first-child td:nth-child(2) b' }, '~Eşleştir', { union: ['~Başka ürünle eşleştir', '~Yok say'] }] },
  { f: 'raporlar-genel', url: '/raporlar', clip: main(740), marks: [{ css: '.main .tabs', i: 0 }, { css: '.main > .card', i: 0 }, { css: '.main > .card', i: 1 }, { css: '.main .note', i: 0 }, { css: '.rk-kpis', i: 0 }] },
  { f: 'raporlar-isi-haritasi', url: '/raporlar', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /ısı haritası/ }).click(); await p.waitForTimeout(2200); }, clip: main(820), marks: [{ js: "[...document.querySelectorAll('.main div')].filter(d=>d.textContent.startsWith('Ragyu daha ucuz')&&d.textContent.includes('Ragyu daha pahalı')&&d.children.length>3).pop()" }, { js: "[...document.querySelectorAll('.main tbody tr')][0]" }, { js: "[...document.querySelectorAll('.main tbody tr')][1].querySelectorAll('td')[3]" }, { union: ['Excel indir', 'CSV indir'] }] },
  { f: 'raporlar-kategori', url: '/raporlar', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Kategori raporu/ }).click(); await p.waitForTimeout(2000); }, clip: main(820) },
  { f: 'raporlar-karsilastirma', url: '/raporlar', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Ürün karşılaştırma/ }).click(); await p.waitForTimeout(2000); }, clip: main(820) },
  { f: 'raporlar-en-ucuz', url: '/raporlar', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /En ucuz satıcılar/ }).click(); await p.waitForTimeout(2000); }, clip: main(820) },
  { f: 'raporlar-donemsel', url: '/raporlar', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Dönemsel/ }).click(); await p.waitForTimeout(2000); }, clip: main(820) },
  { f: 'disa-aktar', url: '/urunler', clip: { around: [{ css: '.main .card', i: 0 }], pad: [0, 0, 0, 0] }, marks: ['Excel indir', 'CSV indir'] },
  { f: 'rakip-performansi', url: '/rakip-performansi', clip: main(660), marks: [{ css: '.main select', i: 0 }, { css: '.main tbody tr:first-child td:nth-child(3)' }, { css: '.main tbody tr:first-child td:nth-child(4)' }, { css: '.main tbody tr:first-child td:nth-child(5)' }, { css: '.main tbody tr:first-child td:nth-child(6)' }] },
  { f: 'rakip-performansi-stok', url: '/rakip-performansi', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Stoksuz/ }).click(); await p.waitForTimeout(1800); }, clip: main(660) },
  { f: 'alarmlar', url: '/alarmlar', clip: main(640), marks: [{ union: [{ css: '.main select', i: 0 }, 'Tümünü okundu yap'] }, { css: '.main tbody tr:first-child td:nth-child(2)' }, { union: [{ css: '.main tbody tr:first-child td:nth-child(3)' }, { css: '.main tbody tr:first-child td:nth-child(4)' }, { css: '.main tbody tr:first-child td:nth-child(5)' }] }, { css: '.main tbody tr:first-child td:last-child' }] },
  { f: 'alarmlar-kurallar', url: '/alarmlar', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Kurallar/ }).click(); await p.waitForTimeout(1500); }, clip: main(820), marks: [{ js: "document.querySelectorAll('.main select')[0]" }, { js: "document.querySelector('.main input[type=number], .main input[inputmode]')" }, { js: "document.querySelectorAll('.main select')[1] || document.querySelectorAll('.main select')[2]" }, 'Kuralı ekle'] },
  { f: 'fiyat-onerisi', url: '/fiyat-onerisi', clip: main(760), marks: [{ css: '.main .card', i: 0 }, { css: '.main .grid.g4', i: 0 }, { union: [{ css: '.main input', i: 0 }, 'Toplu maliyet gir'] }, { union: [{ css: '.main thead th', i: 3 }, { css: '.main thead th', i: 4 }, { css: '.main thead th', i: 5 }] }] },
  { f: 'fiyat-onerisi-duzenle', url: '/fiyat-onerisi', prep: async (p) => { await p.locator('.main tbody tr').nth(1).click(); await p.waitForTimeout(1000); }, clip: { full: true, w: 1360, h: 700 }, hideBg: true },
  { f: 'mevsim', url: '/mevsim-analizi', clip: main(1000), marks: [{ css: '.main select', i: 0 }, { css: '.main > .card', i: 1 }, { css: '.main > .card', i: 2 }, { css: '.main table', i: 0 }, { js: "[...document.querySelectorAll('.main .card')].find(c=>c.textContent.includes('Geçmiş yıl fiyatlarını yükle'))" }] },
  { f: 'kaynaklar', url: '/kaynaklar', clip: main(660), marks: [{ css: '.main .tabs', i: 0 }, { union: ['+ Kaynak ekle', 'Site adaptörlerini ata'] }, { css: '.main thead th', i: 2 }, { union: [{ css: '.main thead th', i: 5 }, { css: '.main thead th', i: 6 }] }, { union: [{ css: '.main tbody tr:first-child button', i: 0 }, { css: '.main tbody tr:first-child button', i: 1 }] }] },
  { f: 'kaynaklar-hata', url: '/kaynaklar', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Hata veren/ }).click(); await p.waitForTimeout(1800); }, clip: main(700), marks: [{ union: ['~Seçilenleri pasife al', '~Tüm 404 verenleri pasife al'] }, { js: "[...document.querySelectorAll('.main label')].find(l=>l.textContent.includes('otomatik pasife al')).parentElement" }, { css: '.main tbody tr:first-child td:nth-child(4)' }, { css: '.main tbody tr:first-child td:last-child' }] },
  { f: 'kaynaklar-pasif', url: '/kaynaklar', prep: async (p) => { await p.locator('.main .tabs button', { hasText: /Pasif ürünler/ }).click(); await p.waitForTimeout(1800); }, clip: main(560) },
  { f: 'ice-aktar', url: '/ice-aktar', clip: main(1240), marks: [{ css: '.main .card', i: 0 }, { css: '.main .card', i: 1 }, { css: '.main .card', i: 2 }, { css: '.main .card', i: 3 }, { css: '.main .card', i: 4 }, { css: '.main .card', i: 5 }, { css: '.main .card', i: 6 }] },
  { f: 'kullanicilar', url: '/kullanicilar', clip: main(420), marks: ['+ Çalışan hesabı aç', { css: '.main tbody tr:first-child td', i: 1 }, '~Şifre sıfırla'] },
  { f: 'denetim', url: '/denetim', clip: main(640) },
];

(async () => {
  const b = await chromium.launch();
  const mk = async (auth, scale = 1) => {
    const c = await b.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: scale });
    await c.addInitScript(() => { const s = document.createElement('style'); s.textContent = 'nextjs-portal{display:none!important}'; document.addEventListener('DOMContentLoaded', () => document.head.appendChild(s)); });
    const p = await c.newPage();
    if (auth) { await p.goto(BASE + '/login'); await p.fill('#u', USER); await p.fill('#p', PASS); await p.click('form button'); await p.waitForURL((u) => !u.pathname.includes('login')); }
    return { c, p };
  };
  { const t = await mk(true); await t.p.goto(BASE + '/urunler?q=Antrikot%20Dry'); await t.p.waitForTimeout(2500); PID = (await t.p.evaluate(() => document.querySelector('.main tbody a[href^="/urunler/"]')?.getAttribute('href') || '')).split('/').pop(); await t.c.close(); if (!PID) { console.error('Demo ürünü (Antrikot Dry Aged) bulunamadı; demo veriyi yükleyin.'); process.exit(1); } }
  const ctxs = {}; const getc = async (auth, scale) => { const k = auth + ':' + scale; if (!ctxs[k]) ctxs[k] = await mk(auth, scale); return ctxs[k]; };
  for (const s of SHOTS) {
    if (ONLY && !ONLY.includes(s.f)) continue;
    const p = (await getc(s.auth !== false, s.scale || 1)).p;
    await p.goto(BASE + s.url.replace('@PID@', PID)); await p.waitForTimeout(2600);
    try { if (s.prep) await s.prep(p); } catch (e) { console.log('prep hata', s.f, e.message.slice(0, 80)); }
    await p.evaluate(HELPERS);
    let boxes = [];
    if (s.marks && s.marks.length) {
      boxes = await p.evaluate((m) => m.map((x) => window.__box(typeof x === 'string' ? x : x)), s.marks);
      boxes.forEach((bx, i) => { if (!bx) console.log('  !! kutu bulunamadı:', s.f, 'işaret', i + 1); });
      await p.evaluate(([bx, pn]) => window.__mark(bx, pn), [boxes, s.pins || null]);
    }
    let clip;
    const c = s.clip;
    if (c.main) { const m = await p.evaluate(() => { const r = document.querySelector('.main').getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width }; }); clip = { x: 232, y: 0, width: 1360 - 232, height: c.h }; }
    else if (c.full) clip = { x: 0, y: 0, width: c.w, height: c.h };
    else { const bx = await p.evaluate((a) => { const bs = a.map((x) => window.__box(x)).filter(Boolean); if (!bs.length) return null; const x0 = Math.min(...bs.map((b) => b.x)), y0 = Math.min(...bs.map((b) => b.y)), x1 = Math.max(...bs.map((b) => b.x + b.w)), y1 = Math.max(...bs.map((b) => b.y + b.h)); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; }, c.around);
      if (!bx) { console.log('clip bulunamadı', s.f); continue; } const [l, t, r, bt] = c.pad; const x = Math.max(0, bx.x - l), y = Math.max(0, bx.y - t); clip = { x, y, width: Math.min(1360 - x, bx.w + l + r), height: bx.h + t + bt }; }
    await p.screenshot({ path: `${OUT}/${s.f}.png`, clip, fullPage: true });
    await p.evaluate(() => document.getElementById('__marks')?.remove());
    console.log('ok', s.f);
  }
  await b.close();
})();
