/**
 * Binding of storyboard first/last-frame reference images to storyboards and image_generations.
 * frame_type: storyboard_first | storyboard_last | null (null is treated as first frame / main image, for legacy data)
 */

function bindStoryboardFrameImage(db, storyboardId, frameType, imageGenId, imageUrl, localPath) {
  const sid = Number(storyboardId);
  if (!Number.isFinite(sid)) return;
  const now = new Date().toISOString();
  const url = imageUrl != null && String(imageUrl).trim() ? String(imageUrl).trim() : null;
  const lp = localPath != null && String(localPath).trim() ? String(localPath).trim() : null;
  const igId = imageGenId != null && Number.isFinite(Number(imageGenId)) ? Number(imageGenId) : null;
  let ft = frameType != null && String(frameType).trim() ? String(frameType).trim() : null;

  // Normalize common aliases so last frames route correctly
  if (ft === 'storyboard_last' || ft === 'tail' || ft === 'last_frame') ft = 'last';
  if (ft === 'storyboard_first' || ft === 'first_frame') ft = 'first';

  const isLast = ft === 'last';
  if (isLast) {
    db.prepare(
      `UPDATE storyboards SET last_frame_image_url = ?, last_frame_local_path = ?, last_frame_image_id = ?, updated_at = ?
       WHERE id = ? AND deleted_at IS NULL`
    ).run(url, lp, igId, now, sid);
    try { require('../logger').info?.('[binding] Last-frame image bound to storyboards.last_frame_* (main image and history are untouched)', { storyboard_id: sid, image_gen_id: igId }); } catch (_) {}
    return;
  }
  // First frame or regular storyboard image: write to the main-image / first-frame fields
  db.prepare(
    `UPDATE storyboards SET image_url = ?, local_path = ?, first_frame_image_id = ?, updated_at = ?
     WHERE id = ? AND deleted_at IS NULL`
  ).run(url, lp, igId, now, sid);
}

module.exports = { bindStoryboardFrameImage };
