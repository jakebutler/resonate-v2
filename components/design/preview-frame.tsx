'use client'

import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Isolate example headings and use the frame's viewport for responsive styles. */
export function PreviewFrame({ title, children, phone = false, height = 240 }: { title: string; children: ReactNode; phone?: boolean; height?: number }) {
  const [body, setBody] = useState<HTMLElement | null>(null)
  return <iframe title={title} className="block max-w-full rounded-panel border border-rs-line bg-rs-canvas" style={{ width: phone ? 390 : '100%', height }} srcDoc="<!doctype html><html lang='en'><head></head><body></body></html>" onLoad={event => {
    const frameDocument = event.currentTarget.contentDocument
    if (!frameDocument) return
    frameDocument.head.replaceChildren(...Array.from(document.head.querySelectorAll('style, link[rel="stylesheet"]')).map(node => node.cloneNode(true)))
    frameDocument.documentElement.className = document.documentElement.className
    frameDocument.body.style.margin = '0'
    setBody(frameDocument.body)
  }}>{body && createPortal(children, body)}</iframe>
}
