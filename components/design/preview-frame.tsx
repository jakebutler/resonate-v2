'use client'

import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Isolate example headings and use the frame's viewport for responsive styles. */
export function PreviewFrame({ title, children, phone = false, height = 240 }: { title: string; children: ReactNode; phone?: boolean; height?: number }) {
  const [body, setBody] = useState<HTMLElement | null>(null)
  // The initial srcDoc load can finish before Next hydrates the server markup.
  // Attach on mount as well as on subsequent document loads.
  function attach(frame: HTMLIFrameElement | null) {
    const doc = frame?.contentDocument
    if (!doc?.body || doc.body === body) return
    doc.head.replaceChildren(...Array.from(document.head.querySelectorAll('style, link[rel="stylesheet"]')).map(node => node.cloneNode(true)))
    doc.documentElement.className = document.documentElement.className
    doc.body.style.margin = '0'
    setBody(doc.body)
  }
  return <iframe ref={attach} title={title} className="block max-w-full rounded-panel border border-rs-line bg-rs-canvas" style={{ width: phone ? 390 : '100%', height }} srcDoc="<!doctype html><html lang='en'><head></head><body></body></html>" onLoad={event => attach(event.currentTarget)}>
    {body && createPortal(children, body)}
  </iframe>
}
