'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const cagir = (ad) => (...a) => ipcRenderer.invoke(ad, ...a);
const kopru = Object.fromEntries(
  ['durum', 'olustur', 'ac', 'kilitle', 'sifreDegistir', 'gunler', 'oku', 'ara', 'yedekle', 'yedektenYukle']
    .map((ad) => [ad, cagir(ad)]),
);
kopru.yaz = (gun, metin) => ipcRenderer.sendSync('yaz', gun, metin);
kopru.komutGelince = (fn) => ipcRenderer.on('komut', (_olay, ad) => fn(ad));

contextBridge.exposeInMainWorld('gunluk', kopru);
