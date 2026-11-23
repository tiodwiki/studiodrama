import { reactive } from 'vue'

/** Canvas node operation status (image/video/reference-image generation, etc.) */
export function createCanvasNodeStatusStore() {
  const map = reactive({})

  function set(nodeId, payload) {
    if (!nodeId) return
    if (!payload) {
      delete map[nodeId]
      return
    }
    map[nodeId] = {
      step: payload.step || 'busy',
      message: payload.message || 'Processing…',
      at: Date.now(),
    }
  }

  function clear(nodeId) {
    if (nodeId) delete map[nodeId]
  }

  function get(nodeId) {
    return nodeId ? map[nodeId] || null : null
  }

  function isBusy(nodeId) {
    return !!get(nodeId)
  }

  return { map, set, clear, get, isBusy }
}

export const CANVAS_NODE_STATUS_LABELS = {
  image: 'Generating image',
  video: 'Generating video',
  audio: 'Dubbing',
  polish: 'Polishing',
  save: 'Saving',
  ref_image: 'Generating reference image',
  generate_sb: 'AI-generate storyboards',
  save_script: 'Saving script',
  extract_chars: 'Extracting characters',
  extract_scenes: 'Extracting scenes',
  extract_props: 'Extracting props',
  extract_all: 'Extract all',
}
