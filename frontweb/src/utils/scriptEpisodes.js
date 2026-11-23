/**
 * Split script text into episodes by lines starting with an episode/chapter/section marker
 * (same rule as novel import; body text may directly follow an episode title on the same line).
 * Markers are English: "Episode 1", "Chapter 2", "Part 3", "Section 4" (case-insensitive).
 * @param {string} text
 * @returns {{ split: boolean, episodes: Array<{ title: string, script_content: string }> }}
 */
export function parseScriptIntoEpisodes(text) {
  const raw = (text ?? '').toString()
  const trimmedAll = raw.trim()
  if (!trimmedAll) {
    return { split: false, episodes: [] }
  }

  const markerRe =
    /^((?:Episode|Chapter|Part|Section)\s+\d+)\s*(.*)$/i

  /** When a line starts with an episode/chapter/section marker wrapped in brackets, flatten it to "Episode 1 …" form first, then match markerRe */
  const TITLE_IN_EP =
    '(?:Episode|Chapter|Part|Section)\\s+\\d+'
  const EP_LINE_UNWRAPPERS = [
    new RegExp(`^\\[\\s*(${TITLE_IN_EP})(?:\\s*\\]\\s*|\\s{1,})(.*)$`, 'i'),
    new RegExp(`^\\(\\s*(${TITLE_IN_EP})(?:\\s*\\)\\s*|\\s{1,})(.*)$`, 'i'),
  ]

  /** Normalize a marker like "episode  1" to "Episode 1" */
  function normalizeMarkerTitle(title) {
    const t = (title || '').replace(/\s+/g, ' ').trim()
    return t.replace(/^(episode|chapter|part|section)/i,
      (w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
  }

  function normalizeLineForEpisodeMarkers(trimmedLine) {
    const t = trimmedLine
    if (!t) return t
    for (const re of EP_LINE_UNWRAPPERS) {
      const um = re.exec(t)
      if (um) {
        const titlePart = normalizeMarkerTitle(um[1] || '')
        const bodyPart = (um[2] ?? '').trim()
        return bodyPart ? `${titlePart} ${bodyPart}` : titlePart
      }
    }
    return t
  }

  const lines = raw.split(/\r?\n/)
  const segments = []
  let preamble = []
  let current = null

  function flush() {
    if (!current) return
    const script_content = current.lines.join('\n').replace(/\s+$/, '')
    segments.push({ title: current.title, script_content })
    current = null
  }

  for (const line of lines) {
    const t = normalizeLineForEpisodeMarkers(line.trim())
    const m = t.match(markerRe)
    if (m) {
      if (current) flush()
      current = { title: normalizeMarkerTitle(m[1]), lines: preamble.length ? [...preamble] : [] }
      preamble = []
      const tail = m[2] ?? ''
      if (tail.length) current.lines.push(tail)
    } else if (!current) {
      preamble.push(line)
    } else {
      current.lines.push(line)
    }
  }
  flush()

  if (segments.length === 0) {
    return { split: false, episodes: [{ title: '', script_content: trimmedAll }] }
  }

  const split = segments.length >= 2
  return { split, episodes: segments }
}

/**
 * Join the episode list into plain text (each episode's "title" on its own line above its body), so it can be split again by line-leading titles when saved.
 * @param {Array<{ title: string, script_content?: string }>} episodes
 */
export function episodesListToPlainScript(episodes) {
  if (!episodes?.length) return ''
  return episodes
    .map((e) => {
      const t = (e.title || '').trim()
      const body = (e.script_content ?? '').toString().replace(/\s+$/, '')
      return body ? `${t}\n${body}` : t
    })
    .filter(Boolean)
    .join('\n\n')
}
