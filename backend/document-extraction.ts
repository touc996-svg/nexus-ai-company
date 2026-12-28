import {fileURLToPath} from 'node:url'
import mammoth from 'mammoth'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { Problem } from './db.ts'

const MAX_TEXT = 18_000
const MAX_DOCX_UNCOMPRESSED = 10 * 1024 * 1024

function validateDocxArchive(bytes: Uint8Array) {
  const zip = Buffer.from(bytes)
  const minEnd = Math.max(0, zip.length - 65_557)
  let end = -1
  for (let offset = zip.length - 22; offset >= minEnd; offset--) {
    if (zip.readUInt32LE(offset) === 0x06054b50) {
      end = offset
      break
    }
  }
  if (end < 0) throw new Problem(400, 'document_invalid')
  const entries = zip.readUInt16LE(end + 10)
  const directorySize = zip.readUInt32LE(end + 12)
  const directoryOffset = zip.readUInt32LE(end + 16)
  if (entries > 1000 || entries === 0xffff || directorySize === 0xffffffff ||
      directoryOffset === 0xffffffff || directoryOffset + directorySize > end) {
    throw new Problem(400, 'document_invalid')
  }
  let position = directoryOffset
  let expandedBytes = 0
  let hasDocument = false
  for (let index = 0; index < entries; index++) {
    if (position + 46 > end || zip.readUInt32LE(position) !== 0x02014b50) {
      throw new Problem(400, 'document_invalid')
    }
    const flags = zip.readUInt16LE(position + 8)
    const compressed = zip.readUInt32LE(position + 20)
    const uncompressed = zip.readUInt32LE(position + 24)
    const nameLength = zip.readUInt16LE(position + 28)
    const extraLength = zip.readUInt16LE(position + 30)
    const commentLength = zip.readUInt16LE(position + 32)
    if (flags & 1 || compressed === 0xffffffff || uncompressed === 0xffffffff) {
      throw new Problem(400, 'document_invalid')
    }
    expandedBytes += uncompressed
    if (expandedBytes > MAX_DOCX_UNCOMPRESSED) throw new Problem(413, 'document_expansion_limit')
    const nameEnd = position + 46 + nameLength
    if (nameEnd + extraLength + commentLength > end) throw new Problem(400, 'document_invalid')
    const name = zip.toString('utf8', position + 46, nameEnd)
    if (name.split('/').includes('..') || name.startsWith('/')) throw new Problem(400, 'document_invalid')
    if (name === 'word/document.xml') hasDocument = true
    position = nameEnd + extraLength + commentLength
  }
  if (position > directoryOffset + directorySize || !hasDocument) throw new Problem(400, 'document_invalid')
}

export async function extractDocumentText(mime: string, bytes: Uint8Array): Promise<string | null> {
  let text: string | null = null
  if (mime === 'text/plain' || mime === 'text/csv' || mime === 'application/json') {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (mime === 'application/json') {
        const parsed: unknown = JSON.parse(text)
        text = JSON.stringify(parsed, null, 2)
      }
    } catch {
      throw new Problem(400, 'document_invalid')
    }
  } else if (mime === 'application/pdf') {
    const loading = getDocument({ data: Uint8Array.from(bytes), stopAtErrors: true, useSystemFonts: false, standardFontDataUrl: fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/',import.meta.url)) })
    let document: Awaited<typeof loading.promise> | undefined
    try {
      document = await loading.promise
      const pages: string[] = []
      const pageCount = Math.min(document.numPages, 100)
      let length = 0
      for (let pageNumber = 1; pageNumber <= pageCount && length < MAX_TEXT; pageNumber++) {
        const page = await document.getPage(pageNumber)
        const content = await page.getTextContent()
        const pageText = content.items.map((item) => 'str' in item ? item.str : '').filter(Boolean).join(' ')
        pages.push(pageText.slice(0, MAX_TEXT - length))
        length += pageText.length + 1
      }
      text = pages.join('\n').trim()
    } catch {
      throw new Problem(400, 'document_invalid')
    } finally {
      if (document) await document.destroy()
    }
  } else if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    try {
      validateDocxArchive(bytes)
      const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) })
      text = result.value
    } catch {
      throw new Problem(400, 'document_invalid')
    }
  }
  return text?.replace(/\0/g, '').trim().slice(0, MAX_TEXT) || null
}
