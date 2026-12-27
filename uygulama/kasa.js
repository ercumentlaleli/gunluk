'use strict';
// Şifreli günlük dosyası. Kurallar (yalnızca bugün yazılabilir) burada uygulanır;
// arayüz atlatılsa bile geçmiş bir gün bu sınıf üzerinden değiştirilemez.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const KDF = { N: 2 ** 17, r: 8, p: 1 };
const MIN_SIFRE = 8;
// Gece yarısından hemen önce yazılanların kaydı birkaç saniye geç ulaşabilir.
const GECE_YARISI_PAYI_MS = 10_000;

class KasaHatasi extends Error {
  constructor(kod, mesaj) {
    super(mesaj);
    this.kod = kod;
  }
}

function gunAnahtari(d) {
  const iki = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`;
}

// Uzunluğu koruyarak büyük/küçük harf ve Türkçe karakter farkını yok sayar:
// "ogretmen" araması "Öğretmen"i bulur ve konumlar asıl metinle aynı kalır.
function sadelestir(metin) {
  let s = '';
  for (let i = 0; i < metin.length; i++) {
    const c = metin[i];
    if (c === 'ı' || c === 'I' || c === 'İ') s += 'i';
    else {
      const k = c.normalize('NFD')[0].toLowerCase();
      s += k.length === 1 ? k : c;
    }
  }
  return s;
}

function terimler(sorgu) {
  return [...new Set(sadelestir(String(sorgu).normalize('NFC')).split(/\s+/).filter(Boolean))];
}

// Terimlerin metindeki [başlangıç, bitiş] aralıkları; sıralı ve birleştirilmiş.
function eslesmeler(metin, liste) {
  const sade = sadelestir(metin);
  const ham = [];
  for (const t of liste) {
    for (let i = sade.indexOf(t); i !== -1; i = sade.indexOf(t, i + t.length)) ham.push([i, i + t.length]);
  }
  ham.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const sonuc = [];
  for (const [b, s] of ham) {
    const son = sonuc[sonuc.length - 1];
    if (son && b <= son[1]) son[1] = Math.max(son[1], s);
    else sonuc.push([b, s]);
  }
  return sonuc;
}

function uzunTarih(gun) {
  const [y, a, g] = gun.split('-').map(Number);
  return new Date(y, a - 1, g, 12).toLocaleDateString('tr-TR', {
    day: 'numeric', month: 'long', year: 'numeric', weekday: 'long',
  });
}

function sifrele(anahtar, veri, etiket) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', anahtar, iv);
  c.setAAD(Buffer.from(etiket));
  const data = Buffer.concat([c.update(veri), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function coz(anahtar, kutu, etiket) {
  const d = crypto.createDecipheriv('aes-256-gcm', anahtar, Buffer.from(kutu.iv, 'base64'), { authTagLength: 16 });
  d.setAAD(Buffer.from(etiket));
  d.setAuthTag(Buffer.from(kutu.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(kutu.data, 'base64')), d.final()]);
}

function sifredenAnahtar(sifre, kdf) {
  return scrypt(String(sifre).normalize('NFKC'), Buffer.from(kdf.salt, 'base64'), 32, {
    N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * 1024 * 1024,
  });
}

function dosyaOku(yol) {
  let d;
  try {
    d = JSON.parse(fs.readFileSync(yol, 'utf8'));
  } catch {
    throw new KasaHatasi('bozuk', 'Günlük dosyası okunamadı.');
  }
  if (d?.format !== 'gunluk' || d.version !== 1 || !d.kdf || !d.key || !d.entries) {
    throw new KasaHatasi('bozuk', 'Bu geçerli bir günlük dosyası değil.');
  }
  return d;
}

// Önce geçici dosyaya yazıp sonra yerine koyar: elektrik kesilse bile
// ya eski ya yeni dosya sağlam kalır.
function guvenliYaz(yol, icerik) {
  fs.mkdirSync(path.dirname(yol), { recursive: true, mode: 0o700 });
  const gecici = `${yol}.gecici`;
  const fd = fs.openSync(gecici, 'w', 0o600);
  try {
    fs.writeFileSync(fd, icerik);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(gecici, yol);
}

class Kasa {
  #anahtar = null;
  #zarf = null; // { kdf, key }: şifreyle korunan veri anahtarı
  #yazilar = null; // { 'YYYY-AA-GG': { text, updatedAt } }

  constructor(yol, simdi = () => new Date()) {
    this.yol = yol;
    this.simdi = simdi;
  }

  varMi() {
    return fs.existsSync(this.yol);
  }

  acikMi() {
    return this.#anahtar !== null;
  }

  bugun() {
    return gunAnahtari(this.simdi());
  }

  async olustur(sifre) {
    if (this.varMi()) throw new KasaHatasi('var', 'Zaten bir günlük var.');
    const { anahtar, zarf } = await this.#yeniAnahtar(sifre);
    if (this.varMi()) throw new KasaHatasi('var', 'Zaten bir günlük var.');
    this.#diskeYaz(anahtar, zarf, {});
    this.#ata(anahtar, zarf, {});
  }

  async ac(sifre) {
    const { anahtar, zarf, yazilar } = await this.#coz(sifre);
    this.#ata(anahtar, zarf, yazilar);
  }

  kilitle() {
    this.#anahtar?.fill(0);
    this.#ata(null, null, null);
  }

  async sifreDegistir(eski, yeni) {
    this.#acikOlmali();
    await this.#coz(eski);
    const { anahtar, zarf } = await this.#yeniAnahtar(yeni);
    this.#acikOlmali();
    this.#diskeYaz(anahtar, zarf, this.#yazilar);
    this.#ata(anahtar, zarf, this.#yazilar);
  }

  gunler() {
    this.#acikOlmali();
    return Object.keys(this.#yazilar).sort();
  }

  yazilabilirMi(gun) {
    const t = this.simdi();
    const acikGunler = [gunAnahtari(t), gunAnahtari(new Date(t.getTime() - GECE_YARISI_PAYI_MS))];
    if (!acikGunler.includes(gun)) return false;
    // Bilgisayarın saati geri alınarak eski bir günün yeniden açılmasını önler.
    return !this.gunler().some((g) => g > gun);
  }

  oku(gun, sorgu = '') {
    this.#acikOlmali();
    const y = Object.hasOwn(this.#yazilar, gun) ? this.#yazilar[gun] : null;
    const text = y?.text ?? '';
    return {
      gun,
      text,
      updatedAt: y?.updatedAt ?? null,
      yazilabilir: gun === this.bugun() && this.yazilabilirMi(gun),
      eslesmeler: eslesmeler(text, terimler(sorgu)),
    };
  }

  yaz(gun, metin) {
    this.#acikOlmali();
    if (typeof metin !== 'string') throw new KasaHatasi('gecersiz', 'Geçersiz metin.');
    if (!this.yazilabilirMi(gun)) {
      throw new KasaHatasi('kapali', 'Geçmiş günlerin yazıları değiştirilemez.');
    }
    const yeni = { ...this.#yazilar };
    const updatedAt = this.simdi().toISOString();
    if (metin.trim() === '') delete yeni[gun];
    else yeni[gun] = { text: metin.normalize('NFC'), updatedAt };
    this.#diskeYaz(this.#anahtar, this.#zarf, yeni);
    this.#yazilar = yeni;
    return { updatedAt };
  }

  // Tüm kelimeleri içeren günler, yeniden eskiye. Tarih de aranır ("mart 2025").
  ara(sorgu) {
    this.#acikOlmali();
    const liste = terimler(sorgu);
    if (!liste.length) return [];
    const sonuc = [];
    for (const gun of this.gunler().reverse()) {
      const { text } = this.#yazilar[gun];
      const saman = `${sadelestir(text)}\n${sadelestir(uzunTarih(gun))}`;
      if (!liste.every((t) => saman.includes(t))) continue;
      const ilk = eslesmeler(text, liste)[0]?.[0] ?? 0;
      const bas = Math.max(0, ilk - 40);
      const son = Math.min(text.length, bas + 160);
      const ozet = text.slice(bas, son);
      sonuc.push({
        gun, ozet, eslesmeler: eslesmeler(ozet, liste), oncesiVar: bas > 0, sonrasiVar: son < text.length,
      });
    }
    return sonuc;
  }

  yedekle(hedef) {
    if (path.resolve(hedef) === path.resolve(this.yol)) {
      throw new KasaHatasi('gecersiz', 'Yedek, günlüğün kendi dosyasının üzerine yazılamaz.');
    }
    dosyaOku(this.yol);
    guvenliYaz(hedef, fs.readFileSync(this.yol));
  }

  yedektenYukle(kaynak) {
    if (this.varMi()) throw new KasaHatasi('var', 'Zaten bir günlük var.');
    dosyaOku(kaynak);
    guvenliYaz(this.yol, fs.readFileSync(kaynak));
  }

  #ata(anahtar, zarf, yazilar) {
    this.#anahtar = anahtar;
    this.#zarf = zarf;
    this.#yazilar = yazilar;
  }

  #acikOlmali() {
    if (!this.acikMi()) throw new KasaHatasi('kilitli', 'Günlük kilitli.');
  }

  async #yeniAnahtar(sifre) {
    if (typeof sifre !== 'string' || sifre.length < MIN_SIFRE) {
      throw new KasaHatasi('kisa', `Şifre en az ${MIN_SIFRE} karakter olmalı.`);
    }
    const kdf = { name: 'scrypt', ...KDF, salt: crypto.randomBytes(16).toString('base64') };
    const anahtar = crypto.randomBytes(32);
    const key = sifrele(await sifredenAnahtar(sifre, kdf), anahtar, 'gunluk-anahtar-v1');
    return { anahtar, zarf: { kdf, key } };
  }

  async #coz(sifre) {
    const d = dosyaOku(this.yol);
    let anahtar;
    try {
      anahtar = coz(await sifredenAnahtar(sifre, d.kdf), d.key, 'gunluk-anahtar-v1');
    } catch {
      throw new KasaHatasi('yanlis', 'Şifre yanlış.');
    }
    try {
      const yazilar = JSON.parse(coz(anahtar, d.entries, 'gunluk-yazilar-v1').toString('utf8'));
      return { anahtar, zarf: { kdf: d.kdf, key: d.key }, yazilar };
    } catch {
      throw new KasaHatasi('bozuk', 'Şifre doğru ama günlük dosyası bozulmuş. Yedeğini kullanman gerekebilir.');
    }
  }

  #diskeYaz(anahtar, zarf, yazilar) {
    const entries = sifrele(anahtar, Buffer.from(JSON.stringify(yazilar)), 'gunluk-yazilar-v1');
    guvenliYaz(this.yol, JSON.stringify({ format: 'gunluk', version: 1, ...zarf, entries }));
  }
}

module.exports = { Kasa, KasaHatasi, gunAnahtari, sadelestir };
