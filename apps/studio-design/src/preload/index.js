import { contextBridge } from 'electron'
contextBridge.exposeInMainWorld('studioDesign', Object.freeze({ desktop: true }))
