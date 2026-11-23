/**
 * Local images/media are layered by "project directory": projects/{id}_{date}_{frozen drama title}/...
 * - Public assets and generated items without a drama_id -> library/{category}/...
 * - storage_folder_label is written to dramas.metadata so new files do not land in a different directory (and split the project) after the user renames the drama
 */

const PROJECTS = 'projects';
const LIBRARY = 'library';

function sanitizeFolderLabel(title) {
  let s = String(title || 'untitled').trim().slice(0, 20);
  s = s.replace(/[\\/:*?"<>|#\x00-\x1f]/g, '_').replace(/\s+/g, '_');
  return s || 'untitled';
}

function parseMetadata(raw) {
  if (raw == null || raw === '') return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch (_) {
    return {};
  }
}

/**
 * When missing, write storage_folder_label into dramas.metadata (only once)
 * @returns {object} the updated drama row fields (including the metadata string)
 */
function ensureDramaStorageFolderLabel(db, dramaRow) {
  if (!dramaRow || !dramaRow.id) return dramaRow;
  const meta = parseMetadata(dramaRow.metadata);
  if (meta.storage_folder_label && String(meta.storage_folder_label).trim()) {
    return dramaRow;
  }
  const label = sanitizeFolderLabel(dramaRow.title);
  meta.storage_folder_label = label;
  const metaStr = JSON.stringify(meta);
  try {
    db.prepare('UPDATE dramas SET metadata = ?, updated_at = ? WHERE id = ?').run(
      metaStr,
      new Date().toISOString(),
      dramaRow.id
    );
  } catch (_) {}
  return { ...dramaRow, metadata: metaStr };
}

function datePrefixFromCreatedAt(iso) {
  if (!iso) return new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const d = String(iso).slice(0, 10).replace(/-/g, '');
  return d || new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

/**
 * Build a stable relative directory from a drama row (without the category)
 */
function buildProjectRelativeDir(dramaRow) {
  const id = String(Number(dramaRow.id) || 0).padStart(4, '0');
  const datePart = datePrefixFromCreatedAt(dramaRow.created_at);
  const meta = parseMetadata(dramaRow.metadata);
  const labelSrc = meta.storage_folder_label || dramaRow.title;
  const label = sanitizeFolderLabel(labelSrc);
  return `${PROJECTS}/${id}_${datePart}_${label}`;
}

/**
 * @param {import('better-sqlite3').Database} db
 * @param {number|null|undefined} dramaId
 * @returns {string} the prefix relative to the storage root: projects/... or library
 */
function getProjectStorageSubdir(db, dramaId) {
  const id = Number(dramaId);
  if (!id || id <= 0) return LIBRARY;
  let row = db.prepare(
    'SELECT id, title, created_at, metadata FROM dramas WHERE id = ? AND deleted_at IS NULL'
  ).get(id);
  if (!row) return LIBRARY;
  row = ensureDramaStorageFolderLabel(db, row);
  return buildProjectRelativeDir(row);
}

module.exports = {
  PROJECTS,
  LIBRARY,
  sanitizeFolderLabel,
  parseMetadata,
  ensureDramaStorageFolderLabel,
  buildProjectRelativeDir,
  getProjectStorageSubdir,
};
