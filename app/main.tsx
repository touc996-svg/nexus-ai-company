import React from 'react'
import { createRoot } from 'react-dom/client'
import Portal from './portal'

createRoot(document.getElementById('root')!).render(<Portal />)

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
