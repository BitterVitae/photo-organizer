import type { PhotoClient } from '@photo-organizer/api/commands';
import { IPC } from '@photo-organizer/foundation';
import { contextBridge, ipcRenderer } from 'electron';

const client: PhotoClient = {
  call: (name, args) => ipcRenderer.invoke(IPC.call, name, args),
  thumbnail: (id) => ipcRenderer.invoke(IPC.thumbnail, id),
  preview: (id) => ipcRenderer.invoke(IPC.preview, id),
};
contextBridge.exposeInMainWorld(IPC.bridge, client);
