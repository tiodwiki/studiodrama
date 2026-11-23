/** Normalize entity IDs to numbers so el-select does not show a raw id when string/number get mixed */
export function normalizeEntityId(id) {
  if (id == null || id === '') return null
  const n = Number(id)
  return Number.isFinite(n) ? n : null
}

export function normalizeEntityIdList(ids) {
  if (!Array.isArray(ids)) return []
  return ids.map(normalizeEntityId).filter((n) => n != null)
}

export function parseStoryboardCharacterIds(sb) {
  const charList = Array.isArray(sb?.characters)
    ? sb.characters
    : (sb?.characters != null ? [sb.characters] : [])
  return normalizeEntityIdList(
    charList.map((c) => (typeof c === 'object' && c != null ? c.id : c))
  )
}

export function parseStoryboardPropIds(sb) {
  return normalizeEntityIdList(sb?.prop_ids)
}

export function parseStoryboardSceneId(sb) {
  return normalizeEntityId(sb?.scene_id)
}
