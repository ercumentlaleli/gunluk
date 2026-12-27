'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Kasa } = require('../uygulama/kasa');

const SIFRE = 'dogru-sifre-1';
const kod = (k) => (e) => e.kod === k;

async function kur(t, an = new Date(2025, 2, 10, 14, 0)) {
  const klasor = fs.mkdtempSync(path.join(os.tmpdir(), 'gunluk-'));
  t.after(() => fs.rmSync(klasor, { recursive: true, force: true }));
  const saat = { an };
  const kasa = new Kasa(path.join(klasor, 'gunluk.kasa'), () => saat.an);
  await kasa.olustur(SIFRE);
  return { kasa, saat, klasor };
}

test('kaydedilen yazı kilitleyip açınca geri gelir, dosyada açık metin yoktur', async (t) => {
  const { kasa } = await kur(t);
  kasa.yaz('2025-03-10', 'Bugün çok gizli bir şey oldu');
  kasa.kilitle();
  assert.throws(() => kasa.oku('2025-03-10'), kod('kilitli'));
  const ham = fs.readFileSync(kasa.yol, 'utf8');
  assert.ok(!ham.includes('gizli') && !ham.includes('2025-03-10'));
  assert.equal(fs.statSync(kasa.yol).mode & 0o777, 0o600);
  await assert.rejects(kasa.ac('yanlis-sifre'), kod('yanlis'));
  assert.equal(kasa.acikMi(), false);
  await kasa.ac(SIFRE);
  assert.equal(kasa.oku('2025-03-10').text, 'Bugün çok gizli bir şey oldu');
});

test('geçmiş ve gelecek günlere yazılamaz', async (t) => {
  const { kasa, saat } = await kur(t);
  kasa.yaz('2025-03-10', 'pazartesi');
  assert.throws(() => kasa.yaz('2025-03-11', 'x'), kod('kapali'));
  saat.an = new Date(2025, 2, 11, 9, 0);
  for (const m of ['değişti', '']) assert.throws(() => kasa.yaz('2025-03-10', m), kod('kapali'));
  assert.throws(() => kasa.yaz('2025-03-09', 'x'), kod('kapali'));
  assert.equal(kasa.oku('2025-03-10').text, 'pazartesi');
  assert.equal(kasa.oku('2025-03-10').yazilabilir, false);
});

test('saat geri alınsa da daha yeni yazı varsa eski gün açılmaz', async (t) => {
  const { kasa, saat } = await kur(t);
  kasa.yaz('2025-03-10', 'pazartesi');
  saat.an = new Date(2025, 2, 11, 9, 0);
  kasa.yaz('2025-03-11', 'salı');
  saat.an = new Date(2025, 2, 10, 9, 0);
  assert.throws(() => kasa.yaz('2025-03-10', 'değişti'), kod('kapali'));
});

test('gece yarısından hemen önce yazılanlar kısa süre daha kaydedilebilir', async (t) => {
  const { kasa, saat } = await kur(t);
  saat.an = new Date(2025, 2, 11, 0, 0, 5);
  kasa.yaz('2025-03-10', 'son cümle');
  assert.equal(kasa.oku('2025-03-10').yazilabilir, false);
  saat.an = new Date(2025, 2, 11, 0, 0, 11);
  assert.throws(() => kasa.yaz('2025-03-10', 'geç kaldı'), kod('kapali'));
});

test('bugünün yazısı silinince gün işaretsiz kalır', async (t) => {
  const { kasa } = await kur(t);
  kasa.yaz('2025-03-10', 'a');
  assert.deepEqual(kasa.gunler(), ['2025-03-10']);
  kasa.yaz('2025-03-10', '  \n');
  assert.deepEqual(kasa.gunler(), []);
});

test('arama Türkçe karakter ve büyük harf farkını yok sayar, tarihi de arar', async (t) => {
  const { kasa, saat } = await kur(t);
  kasa.yaz('2025-03-10', 'Öğretmenim ISPARTA’dan İzmir’e taşındı 🎉 sonra çay içtik');
  saat.an = new Date(2025, 3, 2, 9, 0);
  kasa.yaz('2025-04-02', 'Çay demledim');
  const gunler = (s) => kasa.ara(s).map((r) => r.gun);
  assert.deepEqual(gunler('ogretmen'), ['2025-03-10']);
  assert.deepEqual(gunler('ısparta izmir'), ['2025-03-10']);
  assert.deepEqual(gunler('CAY'), ['2025-04-02', '2025-03-10']);
  assert.deepEqual(gunler('mart 2025 çay'), ['2025-03-10']);
  assert.deepEqual(gunler('çay kahve'), []);
  assert.deepEqual(gunler('   '), []);
  const { text, eslesmeler } = kasa.oku('2025-03-10', 'cay');
  assert.deepEqual(eslesmeler.map(([b, s]) => text.slice(b, s)), ['çay']);
});

test('şifre değişince eskisi çalışmaz, yazılar kalır', async (t) => {
  const { kasa } = await kur(t);
  kasa.yaz('2025-03-10', 'yazı');
  await assert.rejects(kasa.sifreDegistir('yanlis-sifre', 'yeni-sifre-2'), kod('yanlis'));
  await assert.rejects(kasa.sifreDegistir(SIFRE, 'kisa'), kod('kisa'));
  await kasa.sifreDegistir(SIFRE, 'yeni-sifre-2');
  kasa.yaz('2025-03-10', 'yazı 2');
  kasa.kilitle();
  await assert.rejects(kasa.ac(SIFRE), kod('yanlis'));
  await kasa.ac('yeni-sifre-2');
  assert.equal(kasa.oku('2025-03-10').text, 'yazı 2');
});

test('var olan veya bozuk dosyanın üzerine yeni günlük yazılmaz', async (t) => {
  const { kasa } = await kur(t);
  await assert.rejects(kasa.olustur(SIFRE), kod('var'));
  const d = JSON.parse(fs.readFileSync(kasa.yol, 'utf8'));
  d.entries.data = Buffer.from('xx').toString('base64');
  fs.writeFileSync(kasa.yol, JSON.stringify(d));
  await assert.rejects(kasa.ac(SIFRE), kod('bozuk'));
  fs.writeFileSync(kasa.yol, 'çöp');
  await assert.rejects(kasa.ac(SIFRE), kod('bozuk'));
  await assert.rejects(kasa.olustur(SIFRE), kod('var'));
});

test('yedek alınıp boş kuruluma yüklenebilir', async (t) => {
  const { kasa, saat, klasor } = await kur(t);
  kasa.yaz('2025-03-10', 'yedekli');
  const yedek = path.join(klasor, 'y.kasa');
  kasa.yedekle(yedek);
  assert.throws(() => kasa.yedekle(kasa.yol), kod('gecersiz'));
  assert.throws(() => kasa.yedektenYukle(yedek), kod('var'));
  const yeni = new Kasa(path.join(klasor, 'yeni', 'g.kasa'), () => saat.an);
  yeni.yedektenYukle(yedek);
  await yeni.ac(SIFRE);
  assert.equal(yeni.oku('2025-03-10').text, 'yedekli');
});
