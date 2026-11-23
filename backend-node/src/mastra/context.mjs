export function dramaThreadId(dramaId) {
  return `drama-${Number(dramaId)}`;
}

export function resolveEpisode(db, dramaId, episodeId) {
  const drama = db.prepare('SELECT id FROM dramas WHERE id = ? AND deleted_at IS NULL').get(Number(dramaId));
  if (!drama) return { ok: false, error: 'Project does not exist' };

  if (episodeId != null && episodeId !== '') {
    const episode = db.prepare(
      'SELECT id FROM episodes WHERE id = ? AND drama_id = ? AND deleted_at IS NULL'
    ).get(Number(episodeId), Number(dramaId));
    if (!episode) return { ok: false, error: 'This episode does not belong to the current project' };
    return { ok: true, episodeId: episode.id };
  }

  const episodes = db.prepare(
    'SELECT id FROM episodes WHERE drama_id = ? AND deleted_at IS NULL ORDER BY episode_number ASC, id ASC'
  ).all(Number(dramaId));
  if (episodes.length === 0) return { ok: false, error: 'This drama has no episodes yet' };
  if (episodes.length === 1) return { ok: true, episodeId: episodes[0].id };
  return { ok: false, error: 'Please specify which episode' };
}

export function assertOwned(db, dramaId, type, id) {
  const dramaIdNum = Number(dramaId);
  if (type === 'character') {
    const row = db.prepare(
      'SELECT id, name, drama_id FROM characters WHERE id = ? AND deleted_at IS NULL'
    ).get(Number(id));
    if (!row || Number(row.drama_id) !== dramaIdNum) return { ok: false, error: 'This character does not belong to the current project' };
    return { ok: true, label: row.name || String(id) };
  }
  if (type === 'scene') {
    const row = db.prepare(
      'SELECT id, location, drama_id FROM scenes WHERE id = ? AND deleted_at IS NULL'
    ).get(Number(id));
    if (!row || Number(row.drama_id) !== dramaIdNum) return { ok: false, error: 'This scene does not belong to the current project' };
    return { ok: true, label: row.location || String(id) };
  }
  if (type === 'storyboard') {
    const row = db.prepare(
      `SELECT s.id, s.storyboard_number, e.drama_id
       FROM storyboards s
       JOIN episodes e ON e.id = s.episode_id
       WHERE s.id = ? AND s.deleted_at IS NULL AND e.deleted_at IS NULL`
    ).get(Number(id));
    if (!row || Number(row.drama_id) !== dramaIdNum) return { ok: false, error: 'This storyboard does not belong to the current project' };
    return { ok: true, label: String(row.storyboard_number) };
  }
  if (type === 'task') {
    const row = db.prepare(
      'SELECT id, type, resource_id FROM async_tasks WHERE id = ? AND deleted_at IS NULL'
    ).get(String(id));
    if (!row) return { ok: false, error: 'Task does not exist' };
    const resource = String(row.resource_id);
    if (resource === String(dramaIdNum)) return { ok: true, label: row.type || String(id) };
    const episode = db.prepare(
      'SELECT id FROM episodes WHERE id = ? AND drama_id = ? AND deleted_at IS NULL'
    ).get(Number(resource), dramaIdNum);
    if (episode) return { ok: true, label: row.type || String(id) };
    return { ok: false, error: 'This task does not belong to the current project' };
  }
  return { ok: false, error: 'Unknown type' };
}

// Episode rule at the chat entry point: when none is specified it stays null (never guess);
// When one is specified it must belong to the current project. Shared by chat and approve/decline resume.
export function resolveChatEpisode(db, dramaId, episodeId) {
  if (episodeId == null || episodeId === '') return { ok: true, episodeId: null };
  const episode = db.prepare(
    'SELECT id FROM episodes WHERE id = ? AND drama_id = ? AND deleted_at IS NULL'
  ).get(Number(episodeId), Number(dramaId));
  if (!episode) return { ok: false, message: 'This episode does not belong to the current project' };
  return { ok: true, episodeId: episode.id };
}

export function validateChatBody(db, body) {
  const message = body && typeof body.message === 'string' ? body.message.trim() : '';
  if (!message) return { ok: false, status: 400, message: 'Please enter some content' };
  const dramaId = Number(body && body.dramaId);
  if (!Number.isInteger(dramaId) || dramaId <= 0) return { ok: false, status: 400, message: 'Project does not exist' };
  const drama = db.prepare('SELECT id FROM dramas WHERE id = ? AND deleted_at IS NULL').get(dramaId);
  if (!drama) return { ok: false, status: 400, message: 'Project does not exist' };
  const episode = resolveChatEpisode(db, dramaId, body.episodeId);
  if (!episode.ok) return { ok: false, status: 400, message: episode.message };
  return { ok: true, dramaId, episodeId: episode.episodeId };
}
