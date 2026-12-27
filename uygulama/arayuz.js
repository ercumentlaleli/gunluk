'use strict';
const $ = (id) => document.getElementById(id);
const api = window.gunluk;

const KAYIT_GECIKMESI_MS = 700;
const OTOMATIK_KILIT_MS = 10 * 60 * 1000;

let acik = false;
let ilkKurulum = false;
let bugun = '';
let doluGunler = new Set();
let secili = null; // ekrandaki gün
let ay = null; // takvimde görünen ay: { y, a } (a: 0-11)
let kirli = false; // kaydedilmemiş yazı var
let kayitZamanlayici = null;
let sonHareket = Date.now();
let istek = 0; // geç gelen yanıtların yeni ekranı ezmesini önler

// ---- Tarih yardımcıları ----
const anahtar = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const tarihe = (gun) => {
  const [y, a, g] = gun.split('-').map(Number);
  return new Date(y, a - 1, g, 12);
};
const bicim = (d, secenek) => d.toLocaleDateString('tr-TR', secenek);
const saat = (d) => d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
const UZUN = { day: 'numeric', month: 'long', year: 'numeric' };

function isaretle(hedef, metin, araliklar) {
  hedef.replaceChildren();
  let son = 0;
  for (const [b, s] of araliklar) {
    const m = document.createElement('mark');
    m.textContent = metin.slice(b, s);
    hedef.append(metin.slice(son, b), m);
    son = s;
  }
  hedef.append(metin.slice(son));
}

// ---- Giriş ----
async function girisGoster() {
  const d = await api.durum();
  ilkKurulum = !d.veri.var;
  $('uygulama').hidden = true;
  $('giris').hidden = false;
  $('girisForm').reset();
  $('girisHata').textContent = '';
  $('girisAciklama').textContent = ilkKurulum
    ? 'Günlüğünü koruyacak bir şifre belirle. En az 8 karakter olsun.'
    : 'Açmak için şifreni yaz.';
  $('girisDugme').textContent = ilkKurulum ? 'Günlüğü oluştur' : 'Aç';
  for (const id of ['tekrarAlani', 'girisUyari', 'yedektenYukle']) $(id).hidden = !ilkKurulum;
  $('sifre').focus();
}

$('girisForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const sifre = $('sifre').value;
  const hata = $('girisHata');
  hata.textContent = '';
  if (ilkKurulum && sifre !== $('sifreTekrar').value) {
    hata.textContent = 'İki şifre aynı değil.';
    return;
  }
  $('girisDugme').disabled = true;
  const r = await (ilkKurulum ? api.olustur(sifre) : api.ac(sifre));
  $('girisDugme').disabled = false;
  if (!r.ok) {
    hata.textContent = r.mesaj;
    $('sifre').select();
    return;
  }
  $('girisForm').reset();
  await uygulamayiAc();
});

$('yedektenYukle').addEventListener('click', async () => {
  const r = await api.yedektenYukle();
  if (!r.ok) $('girisHata').textContent = r.mesaj;
  else if (r.veri) await girisGoster();
});

async function uygulamayiAc() {
  acik = true;
  sonHareket = Date.now();
  $('giris').hidden = true;
  $('uygulama').hidden = false;
  await gunleriYenile();
  await gunAc(bugun);
}

async function kilitle({ sor }) {
  if (!acik) return;
  if (!kaydet() && !(sor && window.confirm('Son yazdıkların kaydedilemedi. Yine de kilitlersen kaybolacak. Kilitlensin mi?'))) return;
  acik = false;
  istek++;
  temizligiYap();
  await api.kilitle();
  await girisGoster();
}

function temizligiYap() {
  clearTimeout(kayitZamanlayici);
  kayitZamanlayici = null;
  kirli = false;
  secili = null;
  doluGunler = new Set();
  $('yazi').value = '';
  $('okuma').replaceChildren();
  $('arama').value = '';
  $('aramaDurum').textContent = '';
  $('sonuclar').replaceChildren();
  $('gunIzgara').replaceChildren();
  bildir('');
  if ($('sifrePenceresi').open) $('sifrePenceresi').close();
}

// ---- Takvim ----
async function gunleriYenile() {
  const r = await api.gunler();
  if (!r.ok) return;
  bugun = r.veri.bugun;
  doluGunler = new Set(r.veri.gunler);
}

function takvimCiz() {
  const ilk = new Date(ay.y, ay.a, 1, 12);
  $('ayAdi').textContent = bicim(ilk, { month: 'long', year: 'numeric' });
  const b = tarihe(bugun);
  $('sonrakiAy').disabled = ay.y * 12 + ay.a >= b.getFullYear() * 12 + b.getMonth();
  const izgara = $('gunIzgara');
  const odaktaki = izgara.contains(document.activeElement) ? document.activeElement.dataset.gun : null;
  izgara.replaceChildren();
  const gunSayisi = new Date(ay.y, ay.a + 1, 0).getDate();
  for (let g = 1; g <= gunSayisi; g++) {
    const d = new Date(ay.y, ay.a, g, 12);
    const k = anahtar(d);
    const dugme = document.createElement('button');
    dugme.className = 'gun';
    dugme.textContent = g;
    dugme.dataset.gun = k;
    if (g === 1) dugme.style.gridColumnStart = ((d.getDay() + 6) % 7) + 1; // hafta pazartesi başlar
    const dolu = doluGunler.has(k);
    dugme.classList.toggle('dolu', dolu);
    dugme.classList.toggle('bugun', k === bugun);
    dugme.classList.toggle('secili', k === secili);
    if (k === secili) dugme.setAttribute('aria-current', 'date');
    dugme.setAttribute('aria-label', `${bicim(d, UZUN)}${dolu ? ', yazı var' : ''}`);
    dugme.disabled = k > bugun;
    dugme.addEventListener('click', () => gunAc(k));
    izgara.append(dugme);
    if (k === odaktaki) dugme.focus();
  }
}

function ayDegistir(fark) {
  const d = new Date(ay.y, ay.a + fark, 1);
  ay = { y: d.getFullYear(), a: d.getMonth() };
  takvimCiz();
}
$('oncekiAy').addEventListener('click', () => ayDegistir(-1));
$('sonrakiAy').addEventListener('click', () => ayDegistir(1));
$('bugunDugme').addEventListener('click', () => gunAc(bugun));
for (const g of ['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz']) {
  const s = document.createElement('span');
  s.textContent = g;
  $('haftaGunleri').append(s);
}

// ---- Sayfa ----
async function gunAc(gun, sorgu = '') {
  if (!acik || !kaydet()) return;
  const no = ++istek;
  const r = await api.oku(gun, sorgu);
  if (no !== istek || !acik) return;
  if (!r.ok) {
    bildir(r.mesaj);
    return;
  }
  // Yanıt beklenirken yazılmış bir şey varsa sayfa değişmeden önce kaydedilir.
  if (!kaydet()) return;
  const v = r.veri;
  secili = gun;
  const d = tarihe(gun);
  ay = { y: d.getFullYear(), a: d.getMonth() };
  $('tarih').textContent = bicim(d, UZUN);
  $('haftaGunu').textContent = bicim(d, { weekday: 'long' });
  bildir('');
  $('yazi').hidden = !v.yazilabilir;
  $('okuma').hidden = v.yazilabilir;
  if (v.yazilabilir) {
    $('okuma').replaceChildren();
    $('yazi').value = v.text;
    kayitYaz(v.updatedAt);
    $('yazi').focus();
    const imlec = v.eslesmeler[0]?.[1] ?? v.text.length;
    $('yazi').setSelectionRange(imlec, imlec);
  } else {
    $('yazi').value = '';
    $('kayitDurumu').textContent = v.text ? '🔒 Salt okunur' : '';
    $('okuma').classList.toggle('bos', !v.text);
    isaretle($('okuma'), v.text || 'Bu gün yazı yazılmamış.', v.eslesmeler);
    $('okuma').scrollTop = 0;
    if (gun === bugun) bildir('Günlükte daha ileri tarihli bir yazı var, bu yüzden bugüne yazılamıyor. Bilgisayarının tarih ayarını kontrol et.');
    $('okuma').querySelector('mark')?.scrollIntoView({ block: 'center' });
  }
  takvimCiz();
  sonucuIsaretle();
}

function kayitYaz(updatedAt) {
  $('kayitDurumu').textContent = updatedAt ? `Kaydedildi ${saat(new Date(updatedAt))}` : '';
}

function bildir(mesaj) {
  $('bildirim').textContent = mesaj;
  $('bildirim').hidden = !mesaj;
}

$('yazi').addEventListener('input', () => {
  kirli = true;
  $('kayitDurumu').textContent = 'Kaydediliyor…';
  kayitZamanlayici ??= setTimeout(kaydet, KAYIT_GECIKMESI_MS);
});

// Bekleyen yazıyı kaydeder; kaydedilmemiş bir şey kalmadıysa true döner.
function kaydet() {
  clearTimeout(kayitZamanlayici);
  kayitZamanlayici = null;
  if (!kirli) return true;
  const metin = $('yazi').value;
  const r = api.yaz(secili, metin);
  if (!r.ok) {
    $('kayitDurumu').textContent = 'Kaydedilmedi';
    bildir(`${r.mesaj} Son yazdıkların kaydedilmedi; kaybetmemek için kopyala.`);
    return false;
  }
  kirli = false;
  bildir('');
  const dolu = metin.trim() !== '';
  kayitYaz(dolu ? r.veri.updatedAt : null);
  if (dolu !== doluGunler.has(secili)) {
    if (dolu) doluGunler.add(secili);
    else doluGunler.delete(secili);
    takvimCiz();
  }
  return true;
}

window.addEventListener('beforeunload', (e) => {
  if (acik && !kaydet()) e.preventDefault();
});

// ---- Arama ----
let aramaZamanlayici = null;
let aramaNo = 0;
$('arama').addEventListener('input', () => {
  clearTimeout(aramaZamanlayici);
  aramaZamanlayici = setTimeout(ara, 150);
});
$('arama').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('sonuclar').querySelector('button')?.click();
  if (e.key === 'Escape') {
    $('arama').value = '';
    ara();
  }
});

async function ara() {
  if (!acik) return;
  kaydet();
  const sorgu = $('arama').value;
  const no = ++aramaNo;
  const r = await api.ara(sorgu);
  if (no !== aramaNo || !acik) return;
  $('sonuclar').replaceChildren();
  if (!r.ok) {
    $('aramaDurum').textContent = r.mesaj;
    return;
  }
  $('aramaDurum').textContent = !sorgu.trim() ? '' : r.veri.length ? `${r.veri.length} gün bulundu` : 'Sonuç yok';
  for (const s of r.veri) {
    const li = document.createElement('li');
    const dugme = document.createElement('button');
    dugme.dataset.gun = s.gun;
    const baslik = document.createElement('strong');
    baslik.textContent = bicim(tarihe(s.gun), UZUN);
    const ozet = document.createElement('span');
    isaretle(ozet, s.ozet, s.eslesmeler);
    if (s.oncesiVar) ozet.prepend('…');
    if (s.sonrasiVar) ozet.append('…');
    dugme.append(baslik, ozet);
    dugme.addEventListener('click', () => gunAc(s.gun, sorgu));
    li.append(dugme);
    $('sonuclar').append(li);
  }
  sonucuIsaretle();
}

function sonucuIsaretle() {
  for (const b of $('sonuclar').querySelectorAll('button')) {
    if (b.dataset.gun === secili) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  }
}

// ---- Şifre değiştirme, yedek, kilit ----
function sifrePenceresiAc() {
  if (!acik || $('sifrePenceresi').open) return;
  $('sifreForm').reset();
  $('sifreHata').textContent = '';
  $('sifrePenceresi').showModal();
}
$('sifrePenceresi').addEventListener('close', () => $('sifreForm').reset());
$('sifreVazgec').addEventListener('click', () => $('sifrePenceresi').close());
$('sifreForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const hata = $('sifreHata');
  hata.textContent = '';
  if ($('yeniSifre').value !== $('yeniSifreTekrar').value) {
    hata.textContent = 'Yeni şifreler aynı değil.';
    return;
  }
  $('sifreKaydet').disabled = true;
  const r = await api.sifreDegistir($('eskiSifre').value, $('yeniSifre').value);
  $('sifreKaydet').disabled = false;
  if (!r.ok) {
    hata.textContent = r.mesaj;
    return;
  }
  $('sifrePenceresi').close();
  $('kayitDurumu').textContent = 'Şifre değiştirildi';
});

async function yedekle() {
  if (!acik || !kaydet()) return;
  const r = await api.yedekle();
  if (!r.ok) bildir(r.mesaj);
  else if (r.veri) $('kayitDurumu').textContent = 'Yedek alındı';
}

$('kilitleDugme').addEventListener('click', () => kilitle({ sor: true }));
$('yedekleDugme').addEventListener('click', yedekle);
$('sifreDugme').addEventListener('click', sifrePenceresiAc);

api.komutGelince((ad) => {
  if (ad === 'otomatik-kilit') kilitle({ sor: false });
  if (!acik || $('sifrePenceresi').open) return;
  if (ad === 'kilitle') kilitle({ sor: true });
  if (ad === 'sifre') sifrePenceresiAc();
  if (ad === 'yedekle') yedekle();
  if (ad === 'ara') $('arama').select();
  if (ad === 'bugun') gunAc(bugun);
});

for (const olay of ['keydown', 'pointerdown', 'pointermove', 'wheel']) {
  window.addEventListener(olay, () => { sonHareket = Date.now(); }, { passive: true });
}

// Saniyede bir: hareketsizlikte kilitle, gece yarısında yeni güne geç.
setInterval(async () => {
  if (!acik) return;
  if (Date.now() - sonHareket > OTOMATIK_KILIT_MS) {
    kilitle({ sor: false });
    return;
  }
  const simdi = anahtar(new Date());
  if (simdi === bugun) return;
  if (!kaydet()) return; // hata bildirimi ekranda; yazı kaybolmasın diye sayfa değişmez
  const dunkuSayfadaydi = secili === bugun;
  await gunleriYenile();
  if (!acik) return;
  if (dunkuSayfadaydi) await gunAc(bugun);
  else takvimCiz();
}, 1000);

girisGoster();
