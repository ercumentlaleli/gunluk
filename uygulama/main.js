'use strict';
const { app, BrowserWindow, Menu, dialog, ipcMain, powerMonitor, session, shell } = require('electron');
const path = require('node:path');
const { Kasa, KasaHatasi } = require('./kasa');

app.setName('Günlük');
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', path.join(app.getPath('appData'), 'Gunluk'));
}
app.commandLine.appendSwitch('disable-background-networking');
// Parolalar Anahtar Zinciri'nde tutulmuyor; macOS boşuna izin sormasın.
app.commandLine.appendSwitch('use-mock-keychain');

// İki kopya aynı anda açılırsa birbirinin yazdığını ezebilir.
if (!app.requestSingleInstanceLock()) app.exit(0);

let pencere = null;
const kasa = new Kasa(path.join(app.getPath('userData'), 'gunluk.kasa'));

function hataya(e) {
  if (e instanceof KasaHatasi) return { ok: false, kod: e.kod, mesaj: e.message };
  console.error(e);
  return { ok: false, kod: 'disk', mesaj: `Dosya işlemi başarısız: ${e.message}` };
}

function kanal(ad, fn) {
  ipcMain.handle(ad, async (_olay, ...a) => {
    try {
      return { ok: true, veri: await fn(...a) };
    } catch (e) {
      return hataya(e);
    }
  });
}

kanal('durum', () => ({ var: kasa.varMi(), acik: kasa.acikMi() }));
kanal('olustur', (sifre) => kasa.olustur(sifre));
kanal('ac', (sifre) => kasa.ac(sifre));
kanal('kilitle', () => kasa.kilitle());
kanal('sifreDegistir', (eski, yeni) => kasa.sifreDegistir(eski, yeni));
kanal('gunler', () => ({ bugun: kasa.bugun(), gunler: kasa.gunler() }));
kanal('oku', (gun, sorgu) => kasa.oku(gun, sorgu));
kanal('ara', (sorgu) => kasa.ara(sorgu));
kanal('yedekle', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog(pencere, {
    title: 'Günlüğü yedekle',
    defaultPath: path.join(app.getPath('documents'), `gunluk-yedek-${kasa.bugun()}.kasa`),
  });
  if (canceled || !filePath) return false;
  kasa.yedekle(filePath);
  return true;
});
kanal('yedektenYukle', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(pencere, {
    title: 'Yedek dosyasını seç',
    properties: ['openFile'],
    filters: [{ name: 'Günlük yedeği', extensions: ['kasa'] }],
  });
  if (canceled || !filePaths[0]) return false;
  kasa.yedektenYukle(filePaths[0]);
  return true;
});

// Eşzamanlı: pencere kapanırken de son harfler kaydedilebilsin.
ipcMain.on('yaz', (olay, gun, metin) => {
  try {
    olay.returnValue = { ok: true, veri: kasa.yaz(gun, metin) };
  } catch (e) {
    olay.returnValue = hataya(e);
  }
});

function komut(ad) {
  pencere?.webContents.send('komut', ad);
}

function menuKur() {
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Günlük',
      submenu: [
        { label: 'Kilitle', accelerator: 'CmdOrCtrl+L', click: () => komut('kilitle') },
        { label: 'Şifreyi Değiştir…', click: () => komut('sifre') },
        { type: 'separator' },
        { label: 'Yedekle…', click: () => komut('yedekle') },
        { label: 'Günlük Dosyasını Göster', click: () => shell.showItemInFolder(kasa.yol) },
        { type: 'separator' },
        ...(mac ? [{ role: 'hide', label: 'Günlük’ü Gizle' }, { type: 'separator' }] : []),
        { role: 'quit', label: 'Çık' },
      ],
    },
    {
      label: 'Düzen',
      submenu: [
        { role: 'undo', label: 'Geri Al' },
        { role: 'redo', label: 'Yinele' },
        { type: 'separator' },
        { role: 'cut', label: 'Kes' },
        { role: 'copy', label: 'Kopyala' },
        { role: 'paste', label: 'Yapıştır' },
        { role: 'selectAll', label: 'Tümünü Seç' },
        { type: 'separator' },
        { label: 'Ara', accelerator: 'CmdOrCtrl+F', click: () => komut('ara') },
      ],
    },
    {
      label: 'Görünüm',
      submenu: [
        { label: 'Bugün', accelerator: 'CmdOrCtrl+T', click: () => komut('bugun') },
        { type: 'separator' },
        { role: 'zoomIn', label: 'Yakınlaştır' },
        { role: 'zoomOut', label: 'Uzaklaştır' },
        { role: 'resetZoom', label: 'Gerçek Boyut' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Tam Ekran' },
      ],
    },
  ]));
}

function pencereAc() {
  pencere = new BrowserWindow({
    width: 1080,
    height: 740,
    minWidth: 760,
    minHeight: 560,
    title: 'Günlük',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // macOS'un kendi denetleyicisi yereldir; diğer sistemlerde sözlük internetten iner.
      spellcheck: process.platform === 'darwin',
      backgroundThrottling: false,
    },
  });
  const wc = pencere.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  // Yalnızca son yazılanlar kaydedilemediyse tetiklenir.
  wc.on('will-prevent-unload', (e) => {
    const secim = dialog.showMessageBoxSync(pencere, {
      type: 'warning',
      message: 'Son yazdıkların kaydedilemedi.',
      detail: 'Şimdi çıkarsan kaydedilmeyen kısım kaybolur.',
      buttons: ['Geri dön', 'Yine de çık'],
      defaultId: 0,
      cancelId: 0,
    });
    if (secim === 1) e.preventDefault();
  });
  pencere.once('ready-to-show', () => pencere.show());
  pencere.on('closed', () => {
    pencere = null;
  });
  pencere.loadFile(path.join(__dirname, 'index.html'));
}

app.whenReady().then(() => {
  // Uygulama hiçbir koşulda ağa çıkmaz.
  session.defaultSession.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !d.url.startsWith('file://') }));
  session.defaultSession.setPermissionRequestHandler((_wc, _izin, cb) => cb(false));
  menuKur();
  pencereAc();
  for (const olay of ['suspend', 'lock-screen']) powerMonitor.on(olay, () => komut('otomatik-kilit'));
});

app.on('second-instance', () => {
  if (pencere?.isMinimized()) pencere.restore();
  pencere?.focus();
});
app.on('window-all-closed', () => app.quit());
