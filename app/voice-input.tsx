import React, { useEffect, useRef, useState } from 'react'

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: {results: ArrayLike<ArrayLike<{transcript:string}>>}) => void) | null;
  onerror: (() => void) | null; onend: (() => void) | null;
  start(): void; abort(): void;
}
type RecognitionConstructor = new () => Recognition

export function VoiceInput({lang, disabled, onTranscript, answer}: {
  lang:string; disabled:boolean; onTranscript:(text:string)=>void; answer:string
}) {
  const [listening,setListening] = useState(false)
  const [message,setMessage] = useState('')
  const active = useRef<Recognition|null>(null)
  const browser = typeof window === 'undefined' ? undefined : window as Window & {
    SpeechRecognition?:RecognitionConstructor; webkitSpeechRecognition?:RecognitionConstructor
  }
  const Constructor = browser?.SpeechRecognition || browser?.webkitSpeechRecognition
  function stop() {
    const recognition = active.current
    active.current = null
    if (recognition) { recognition.onresult=null; recognition.onerror=null; recognition.onend=null; recognition.abort() }
    browser?.speechSynthesis?.cancel()
    setListening(false)
  }
  useEffect(() => {
    return () => {
      const recognition=active.current
      active.current=null
      if(recognition){recognition.onresult=null;recognition.onerror=null;recognition.onend=null;recognition.abort()}
      window.speechSynthesis?.cancel()
    }
  }, [lang])
  useEffect(() => { if(disabled) stop() }, [disabled])
  function listen() {
    if (!Constructor || disabled || active.current) return
    if (!window.confirm('Your browser speech service may process microphone audio remotely. Continue?')) return
    stop()
    setMessage('')
    const recognition=new Constructor()
    recognition.lang=lang==='ht'?'ht-HT':lang
    recognition.continuous=false
    recognition.interimResults=false
    active.current=recognition
    recognition.onresult=event=>{
      if(active.current!==recognition)return
      const text=Array.from(event.results).map(result=>result[0]?.transcript || '').join(' ').trim().slice(0,2000)
      if(text)onTranscript(text)
    }
    recognition.onerror=()=>{if(active.current===recognition){setMessage('Speech recognition unavailable. You can type instead.');stop()}}
    recognition.onend=()=>{if(active.current===recognition){active.current=null;setListening(false)}}
    try {recognition.start();setListening(true)} catch {stop();setMessage('Could not start microphone.')}
  }
  function speak() {
    if(!answer || !browser?.speechSynthesis)return
    stop()
    const utterance=new SpeechSynthesisUtterance(answer)
    utterance.lang=lang==='ht'?'ht-HT':lang
    browser.speechSynthesis.speak(utterance)
  }
  return <div className="stack">
    <small>Browser voice preview · review the transcript before sending. Speech support depends on your browser and language.</small>
    <button type="button" className="ghost" disabled={disabled || !Constructor || listening} onClick={listen}>Start microphone</button>
    <button type="button" className="ghost" disabled={disabled || !answer || !browser?.speechSynthesis} onClick={speak}>Read answer aloud</button>
    <button type="button" className="ghost" onClick={stop}>Stop audio</button>
    {message && <small role="status">{message}</small>}
  </div>
}
