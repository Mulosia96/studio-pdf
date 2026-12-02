import { contextBridge } from 'electron'
contextBridge.exposeInMainWorld('studioMeeting', Object.freeze({ desktop: true }))
