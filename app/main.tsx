import React from 'react'
import { createRoot } from 'react-dom/client'
import Portal from './portal'
import {PublicIndustrySite} from './industry-center'

createRoot(document.getElementById('root')!).render(location.pathname==='/business-site'?<PublicIndustrySite/>:<Portal />)

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
