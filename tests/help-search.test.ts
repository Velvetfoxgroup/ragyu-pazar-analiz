import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { HELP } from '../apps/web/src/help/content';
import { fold, searchHelp, editDistance } from '../apps/web/src/help/search';

const top = (q: string, n = 3) => searchHelp(q).slice(0, n).map((s) => s.sectionId);

describe('Yardım arama', () => {
  it('Türkçe karakterleri ve büyük/küçük harfi yok sayar', () => {
    expect(fold('Işı HARİTASI Şifre Öğle Çığ')).toBe('isi haritasi sifre ogle cig');
    expect(top('ISI HARITASI')[0]).toBe('isi-haritasi');
    expect(top('ısı haritası')[0]).toBe('isi-haritasi');
    expect(top('sifre degistir')).toContain('hesabim');
    expect(top('ŞİFRE')).toEqual(expect.arrayContaining(['hesabim']));
  });
  it('yazım hatasına toleranslıdır', () => {
    expect(top('alram')[0]).toBe('alarmlar');
    expect(top('fyat gecmisi')[0]).toBe('fiyat-gecmisi');
    expect(top('eslesmme onayla')[0]).toBe('eslesmeler');
    expect(top('marjj')[0]).toBe('fiyat-onerisi');
    expect(top('pazar konumu nokta')[0]).toBe('pazar-konumu');
  });
  it('çekimli sözcükleri kökle eşleştirir', () => {
    expect(top('alarmlar')[0]).toBe('alarmlar');
    expect(top('raporları')[0]).toMatch(/rapor/);
    expect(top('bayramlar')[0]).toBe('mevsim');
  });
  it('eş anlamlı ve konuşma diliyle bulur', () => {
    expect(top('404 veren ürünleri nasıl pasife alırım')[0]).toBe('pasife-alma');
    expect(top('excel indir')[0]).toBe('disa-aktar');
    expect(top('kim en ucuz')).toContain('diger-raporlar');
    expect(top('ortalama çizgisi')[0]).toBe('pazar-konumu');
    expect(top('yeşil nokta ne demek')[0]).toBe('pazar-konumu');
    expect(top('toplu onay')[0]).toBe('eslesmeler');
    expect(top('geçen yıl')).toContain('mevsim');
    expect(top('hesap açmak')).toContain('kullanicilar');
  });
  it('soru cümlelerinden SSS önerir', () => {
    const r = searchHelp('şifremi unuttum');
    expect(r.some((s) => s.faqIndex !== null)).toBe(true);
  });
  it('boş ve anlamsız sorguda boş döner', () => {
    expect(searchHelp('')).toEqual([]);
    expect(searchHelp('   ')).toEqual([]);
    expect(searchHelp('qqxzzv')).toEqual([]);
  });
  it('editDistance doğru çalışır', () => {
    expect(editDistance('alarm', 'alram', 2)).toBe(1);
    expect(editDistance('alarm', 'alarm', 2)).toBe(0);
    expect(editDistance('abc', 'abcdefg', 2)).toBeGreaterThan(2);
  });
});

describe('Yardım içeriği bütünlüğü', () => {
  it('konu kimlikleri benzersiz ve zorunlu alanlar dolu', () => {
    const ids = HELP.map((s) => s.id); expect(new Set(ids).size).toBe(ids.length);
    for (const s of HELP) {
      expect(s.title.length, s.id).toBeGreaterThan(3); expect(s.purpose.length, s.id).toBeGreaterThan(20); expect(s.steps.length, s.id).toBeGreaterThan(0); expect(s.reading.length, s.id).toBeGreaterThan(0); expect(s.faq.length, s.id).toBeGreaterThan(0); expect(s.keywords.length, s.id).toBeGreaterThan(2);
    }
  });
  it('her görsel dosyası public/yardim altında var', () => {
    for (const s of HELP) for (const im of s.images) {
      expect(fs.existsSync(path.resolve(__dirname, '../apps/web/public/yardim', im.file)), `${s.id}/${im.file}`).toBe(true);
    }
  });
  it('görsellerin numaralı açıklamaları 9’u geçmez', () => {
    for (const s of HELP) for (const im of s.images) expect((im.marks ?? []).length, im.file).toBeLessThanOrEqual(9);
  });
});
