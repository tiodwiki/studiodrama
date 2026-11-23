import request from '@/utils/request'

/**
 * @param {string} url
 * @param {object} body
 * @param {(delta: string) => void} [onDelta]
 * @returns {Promise<{ universal_segment_text: string }>}
 */
function postUniversalSegmentNdjsonStream(url, body, onDelta) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
    body: JSON.stringify(body || {}),
  }).then(async (res) => {
    if (!res.ok) {
      let msg = `Request failed (${res.status})`
      try {
        const j = await res.json()
        if (j?.error?.message) msg = j.error.message
      } catch (_) {
        try {
          const t = await res.text()
          if (t) msg = t.slice(0, 200)
        } catch (_) {}
      }
      throw new Error(msg)
    }
    const reader = res.body && res.body.getReader()
    if (!reader) throw new Error('Browser does not support streaming reads')
    const dec = new TextDecoder()
    let buf = ''
    let finalText = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let nl
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (!line) continue
        let obj
        try {
          obj = JSON.parse(line)
        } catch (_) {
          continue
        }
        if (obj.type === 'delta' && obj.text && typeof onDelta === 'function') onDelta(String(obj.text))
        if (obj.type === 'error') throw new Error(obj.message || 'Request failed')
        if (obj.type === 'done') {
          finalText = (obj.universal_segment_text && String(obj.universal_segment_text).trim()) || ''
        }
      }
    }
    const tail = buf.trim()
    if (tail) {
      try {
        const obj = JSON.parse(tail)
        if (obj.type === 'error') throw new Error(obj.message || 'Request failed')
        if (obj.type === 'done') finalText = (obj.universal_segment_text && String(obj.universal_segment_text).trim()) || finalText
      } catch (e) {
        if (e instanceof Error && e.message && !e.message.includes('JSON')) throw e
      }
    }
    return { universal_segment_text: finalText }
  })
}

export const storyboardsAPI = {
  get(id) {
    return request.get(`/storyboards/${id}`)
  },
  create(data) {
    return request.post('/storyboards', data)
  },
  update(id, data) {
    return request.put(`/storyboards/${id}`, data)
  },
  delete(id) {
    return request.delete(`/storyboards/${id}`)
  },
  generateFramePrompt(id, data) {
    return request.post(`/storyboards/${id}/frame-prompt`, data)
  },
  getFramePrompts(id) {
    return request.get(`/storyboards/${id}/frame-prompts`)
  },
  /** Save/overwrite the first- or last-frame prompt (used after the user edits it manually) */
  saveFramePrompt(id, frameType, data) {
    return request.put(`/storyboards/${id}/frame-prompts/${frameType}`, data || {})
  },
  polishPrompt(id) {
    return request.post(`/storyboards/${id}/polish-prompt`, {})
  },
  /** Omni mode: AI-generates the segment description from the storyboard (non-streaming, backwards-compatible call) */
  generateUniversalSegmentPrompt(id, body = {}) {
    return request.post(`/storyboards/${id}/universal-segment-prompt`, body)
  },
  /** Omni mode generation: NDJSON streaming; optional body.duration and body.force_without_reference_images */
  generateUniversalSegmentPromptStream(id, body, onDelta) {
    return postUniversalSegmentNdjsonStream(
      `/api/v1/storyboards/${id}/universal-segment-prompt-stream`,
      body,
      onDelta
    )
  },
  /**
   * Stream-polish an omni segment: NDJSON lines {type:'delta',text} / {type:'done',universal_segment_text} / {type:'error',message}
   * body.draft_universal_segment_text is the full text of the current editor; optional duration, force_without_reference_images
   */
  polishUniversalSegmentPromptStream(id, body, onDelta) {
    return postUniversalSegmentNdjsonStream(
      `/api/v1/storyboards/${id}/universal-segment-polish-stream`,
      body,
      onDelta
    )
  },
  insertBefore(id) {
    return request.post(`/storyboards/${id}/insert-before`, {})
  },
  batchInferParams(episodeId, overwrite = false) {
    return request.post('/storyboards/batch-infer-params', { episode_id: episodeId, overwrite })
  },
  upscale(id) {
    return request.post(`/storyboards/${id}/upscale`, {})
  },
  /** Last-frame carry-over: extract the last frame of the current storyboard video and use it as the next storyboard's first frame */
  linkTailFrame(id, data) {
    return request.post(`/storyboards/${id}/link-tail-frame`, data || {})
  },
  /** One-click AI regeneration/optimization of this storyboard's layout_description (spatial layout contract), automatically referencing the neighboring storyboards */
  regenerateLayoutDescription(id) {
    return request.post(`/storyboards/${id}/regenerate-layout-description`, {})
  },
  /** Rebuild a single shot's video_prompt per the latest backend rules (includes voice anchor; does not call AI) */
  rebuildVideoPrompt(id) {
    return request.post(`/storyboards/${id}/rebuild-video-prompt`, {})
  },
  /** Split into multiple storyboards by dialogue/narration (each with only one speaker, or only off-screen narration) */
  splitByAudio(id) {
    return request.post(`/storyboards/${id}/split-by-audio`, {})
  },
}
