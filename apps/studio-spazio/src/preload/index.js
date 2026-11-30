import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('studioSpazio', Object.freeze({ desktop: true }))
