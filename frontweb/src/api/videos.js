import request from '@/utils/request'

export const videosAPI = {
  list(params) {
    return request.get('/videos', { params: params || {} })
  },
  /** Create a video generation task for a single storyboard, body: { drama_id, storyboard_id, prompt, image_url?, model?, ... } */
  create(body) {
    return request.post('/videos', body)
  },
  /** After a failure, reuse the stored upstream task and keep polling; returns the video_generations record (including task_id) */
  resumePoll(id) {
    return request.post(`/videos/${id}/resume-poll`)
  },
}
