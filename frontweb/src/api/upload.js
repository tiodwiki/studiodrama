import request from '@/utils/request'

export const uploadAPI = {
  /**
   * Upload an image file; returns { url, local_path }. A File object is required.
   * @param {File} file
   * @param {{ dramaId?: number|string|null }} [opts] When a drama id is given, files go under projects/…/uploads/; otherwise they stay in the root uploads/ folder
   */
  uploadImage(file, opts = {}) {
    const form = new FormData()
    form.append('file', file)
    const did = opts.dramaId
    if (did != null && did !== '' && Number(did) > 0) {
      form.append('drama_id', String(did))
    }
    return request.post('/upload/image', form, {
      headers: { 'Content-Type': 'multipart/form-data' }
    })
  },
  /**
   * Extract an entity's feature description from an image (base64 data URL or http URL), without needing an existing entity ID.
   * entityType: 'character' | 'scene' | 'prop'
   * imageUrl: data:image/xxx;base64,... or an http URL
   */
  extractDescriptionFromImage(entityType, imageUrl, entityName) {
    return request.post('/extract-description-from-image', {
      entity_type: entityType,
      image_url: imageUrl,
      entity_name: entityName || undefined,
    })
  }
}
