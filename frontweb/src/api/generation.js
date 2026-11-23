import request from '@/utils/request'

export const generationAPI = {
  /**
   * @param {string|number} dramaId
   * @param {{ episode_id?: string|number, outline?: string, count?: number, model?: string }} [options] - episode_id links the episode; outline is the synopsis/script summary
   */
  generateCharacters(dramaId, options = {}) {
    const body = { drama_id: dramaId }
    if (options.episode_id != null) body.episode_id = options.episode_id
    if (options.outline != null && String(options.outline).trim()) body.outline = options.outline
    if (options.count != null) body.count = options.count
    if (options.model != null) body.model = options.model
    return request.post('/generation/characters', body)
  },
  /** Generate a script from the story synopsis + style/genre/episode count; when drama_id is passed, generation runs async and is saved to the database, returning { task_id, status } */
  generateStory(body) {
    return request.post('/generation/story', body)
  }
}
