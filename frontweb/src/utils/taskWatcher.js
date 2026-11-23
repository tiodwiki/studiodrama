/**
 * Async task poller for the assistant drawer (extracted from components/AgentDrawer.vue so node --test can unit-test it directly).
 *
 * Fix #79: the original implementation only cleared the timer when a task reached completed/failed; request errors, empty responses,
 * and tasks stuck in processing would keep polling forever at one request every 3 seconds. This keeps the same polling cadence and
 * "return as soon as a terminal state is reached" semantics, but adds an overall time limit: once it expires without a terminal state, polling stops and the callback fires with
 * status: 'timeout', leaving it to the caller to decide how to present it to the user.
 */

export const TASK_WATCH_INTERVAL_MS = 3000

// Overall polling cap. Storyboard/character/scene image generation (including batches) normally finishes within a few minutes; on backend restart, leftover
// pending/processing tasks are all marked failed (taskService.failOrphanedAsyncTasksOnStartup),
// but an AI call stuck inside a process or a cleaned-up task record never reaches a terminal state. Stop querying past the limit
// to avoid unlimited one-request-every-3-seconds traffic against the local backend while the drawer stays open.
export const TASK_WATCH_MAX_DURATION_MS = 15 * 60 * 1000

export function createTaskWatcher({
  getTask,
  intervalMs = TASK_WATCH_INTERVAL_MS,
  maxDurationMs = TASK_WATCH_MAX_DURATION_MS,
  now = () => Date.now(),
  setInterval: setTimer = (fn, ms) => setInterval(fn, ms),
  clearInterval: clearTimer = (timer) => clearInterval(timer),
} = {}) {
  const timers = new Set()

  function stop(timer) {
    clearTimer(timer)
    timers.delete(timer)
  }

  /**
   * Start watching a task. getTask(taskId) returns the API response (supports both a { data } wrapper and a bare task object);
   * Calls onTerminal({ status, task }) once when a terminal state is reached or the overall limit expires, then stops polling automatically.
   */
  function watch(taskId, onTerminal) {
    const startedAt = now()
    const timer = setTimer(async () => {
      let data = null
      try {
        const task = await getTask(taskId)
        data = task?.data ?? task
      } catch (_) {
        /* On a transient error, retry next round; the overall limit is the backstop */
      }
      if (data && (data.status === 'completed' || data.status === 'failed')) {
        stop(timer)
        onTerminal({ status: data.status, task: data })
        return
      }
      if (now() - startedAt >= maxDurationMs) {
        stop(timer)
        onTerminal({ status: 'timeout' })
      }
    }, intervalMs)
    timers.add(timer)
    return timer
  }

  /** Clear all unfinished watches (called when the component unmounts). */
  function stopAll() {
    for (const timer of timers) clearTimer(timer)
    timers.clear()
  }

  return { watch, stopAll, size: () => timers.size }
}
