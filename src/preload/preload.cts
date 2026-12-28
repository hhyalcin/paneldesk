import type { PanelApi } from '../shared/types.ts' with { 'resolution-mode': 'import' };
import electron = require('electron');

const { contextBridge, ipcRenderer } = electron;

// ipcRenderer arayüze verilmez; yalnızca adı sabit işlemler açılır. Doğrulama ana süreçtedir.
const api: PanelApi = {
  list: () => ipcRenderer.invoke('list'),
  recent: () => ipcRenderer.invoke('recent'),
  create: (size, cwd) => ipcRenderer.invoke('create', size, cwd),
  openShell: (size, cwd) => ipcRenderer.invoke('openShell', size, cwd),
  attach: (key, size) => ipcRenderer.invoke('attach', key, size),
  adopt: (key) => ipcRenderer.invoke('adopt', key),
  createPair: (size, idea, build) => ipcRenderer.invoke('createPair', size, idea, build),
  resume: (key, size) => ipcRenderer.invoke('resume', key, size),
  restart: (key, size) => ipcRenderer.invoke('restart', key, size),
  close: (key) => ipcRenderer.invoke('close', key),
  closePair: (pairId) => ipcRenderer.invoke('closePair', pairId),
  remove: (key) => ipcRenderer.invoke('remove', key),
  setColor: (key, color) => ipcRenderer.invoke('setColor', key, color),
  select: (key) => ipcRenderer.send('select', key),
  write: (key, data) => ipcRenderer.send('write', key, data),
  resize: (key, size) => ipcRenderer.send('resize', key, size),
  ack: (key, count) => ipcRenderer.send('ack', key, count),
  onSessions: (cb) => { ipcRenderer.on('sessions', (_e, list) => cb(list)); },
  onData: (cb) => { ipcRenderer.on('data', (_e, key, data) => cb(key, data)); },
  onReset: (cb) => { ipcRenderer.on('reset', (_e, key) => cb(key)); },
  onSelect: (cb) => { ipcRenderer.on('selectKey', (_e, key) => cb(key)); },
  onBubble: (cb) => { ipcRenderer.on('bubble', (_e, key, bubble) => cb(key, bubble)); },
};

contextBridge.exposeInMainWorld('panel', api);
