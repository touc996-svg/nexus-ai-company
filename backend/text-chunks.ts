export function semanticChunks(text: string, maxCharacters = 1200) {
  const sentences = text
    .split(/(?<=[.!?。！？])\s+|\n+/u)
    .map((part) => part.trim())
    .filter(Boolean)
  const chunks: string[] = []
  let current = ''
  for (const sentence of sentences) {
    if (sentence.length > maxCharacters) {
      if (current) {
        chunks.push(current)
        current = ''
      }
      const words = sentence.split(/\s+/)
      let segment = ''
      for (const word of words) {
        if (segment && (segment + ' ' + word).length > maxCharacters) {
          chunks.push(segment)
          segment = word
        } else segment = segment ? segment + ' ' + word : word
      }
      if (segment) chunks.push(segment)
      continue
    }
    if (current && (current + ' ' + sentence).length > maxCharacters) {
      chunks.push(current)
      current = sentence
    } else current = current ? current + ' ' + sentence : sentence
  }
  if (current) chunks.push(current)
  return chunks
}
