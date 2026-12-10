import { contextBridge } from 'electron'
contextBridge.exposeInMainWorld('studioAudio', Object.freeze({ desktop: true }))
