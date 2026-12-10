import { contextBridge } from 'electron'

contextBridge.exposeInMainWorld('studioQuickTools', Object.freeze({ desktop: true }))
