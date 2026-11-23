const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const svc = require('../src/services/episodeStoryboardService');

const noopLog = { info() {}, warn() {}, error() {} };

function createTestDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE dramas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT, style TEXT, metadata TEXT, deleted_at TEXT
    );
    CREATE TABLE episodes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      drama_id INTEGER, title TEXT, script_content TEXT, description TEXT, deleted_at TEXT
    );
    CREATE TABLE storyboards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      episode_id INTEGER, scene_id INTEGER, storyboard_number INTEGER,
      title TEXT, description TEXT, location TEXT, time TEXT, duration INTEGER,
      dialogue TEXT, narration TEXT, action TEXT, result TEXT, atmosphere TEXT,
      image_prompt TEXT, video_prompt TEXT, characters TEXT,
      shot_type TEXT, angle TEXT, angle_h TEXT, angle_v TEXT, angle_s TEXT,
      movement TEXT, lighting_style TEXT, depth_of_field TEXT,
      segment_index INTEGER, segment_title TEXT, creation_mode TEXT,
      universal_segment_text TEXT, status TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT
    );
    CREATE TABLE characters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      drama_id INTEGER, name TEXT, role TEXT, description TEXT, personality TEXT,
      appearance TEXT, image_url TEXT, local_path TEXT, sort_order INTEGER,
      created_at TEXT, updated_at TEXT, deleted_at TEXT
    );
    CREATE TABLE storyboard_characters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      storyboard_id INTEGER, character_id INTEGER
    );
    CREATE TABLE storyboard_props (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      storyboard_id INTEGER, prop_id INTEGER
    );
  `);
  return db;
}

/** Seed: 1 drama / 1 episode / 1 character (Lin Wei) / 1 storyboard */
function seedStoryboard(db, { charactersJson = JSON.stringify([{ id: 1, name: 'Lin Wei' }]), appearance = 'plain-colored dress, hair in a bun' } = {}) {
  const now = new Date().toISOString();
  db.prepare('INSERT INTO dramas (id, title, style, metadata) VALUES (1, ?, ?, NULL)').run('Test drama', 'anime');
  db.prepare('INSERT INTO episodes (id, drama_id, title, script_content) VALUES (1, 1, ?, ?)').run('Episode 1', 'Lin Wei returns to the old house.');
  db.prepare('INSERT INTO characters (id, drama_id, name, appearance) VALUES (1, 1, ?, ?)').run('Lin Wei', appearance);
  db.prepare(
    `INSERT INTO storyboards (id, episode_id, storyboard_number, title, action, characters, created_at, updated_at)
     VALUES (1, 1, 1, 'Opening', 'Lin Wei walks into the room', ?, ?, ?)`
  ).run(charactersJson, now, now);
}

describe('#38 character appearance injected into the video prompt', () => {
  it('rebuildVideoPromptForStoryboard returns normally and video_prompt contains the character appearance', () => {
    const db = createTestDb();
    seedStoryboard(db);
    const sb = svc.rebuildVideoPromptForStoryboard(db, noopLog, 1);
    assert.ok(sb, 'should return the updated storyboard');
    assert.match(sb.video_prompt, /Character appearance:/);
    assert.match(sb.video_prompt, /"Lin Wei" plain-colored dress, hair in a bun/);
  });

  it('does not inject a character appearance section when the character has no appearance info', () => {
    const db = createTestDb();
    seedStoryboard(db, { appearance: '' });
    const sb = svc.rebuildVideoPromptForStoryboard(db, noopLog, 1);
    assert.ok(sb);
    assert.doesNotMatch(sb.video_prompt, /Character appearance:/);
  });

  it('falls back to the storyboard_characters link table when the characters JSON is empty', () => {
    const db = createTestDb();
    seedStoryboard(db, { charactersJson: '[]' });
    db.prepare('INSERT INTO storyboard_characters (storyboard_id, character_id) VALUES (1, 1)').run();
    const sb = svc.rebuildVideoPromptForStoryboard(db, noopLog, 1);
    assert.match(sb.video_prompt, /"Lin Wei" plain-colored dress, hair in a bun/);
  });

  it('composeStoryboardVideoPrompt outputs a character appearance section when character_appearances is present', () => {
    const prompt = svc.composeStoryboardVideoPrompt(
      { title: 'Opening', action: 'Lin Wei walks into the room', character_appearances: '"Lin Wei" plain-colored dress, hair in a bun' },
      'anime',
      '16:9'
    );
    assert.match(prompt, /Character appearance: "Lin Wei" plain-colored dress, hair in a bun/);
  });

  it('deriveStoryboardFieldsFromAi injects the appearance through the characterAppearances map', () => {
    const map = { '1': '"Lin Wei" plain-colored dress, hair in a bun', 'name:Lin Wei': '"Lin Wei" plain-colored dress, hair in a bun' };
    const d = svc.deriveStoryboardFieldsFromAi(
      { title: 'Opening', action: 'Lin Wei walks into the room', characters: [{ id: 1, name: 'Lin Wei' }] },
      'anime',
      '16:9',
      { characterAppearances: map }
    );
    assert.match(d.videoPrompt, /Character appearance: "Lin Wei" plain-colored dress, hair in a bun/);
  });

  it('deriveStoryboardFieldsFromAi does not inject without a map (keeps the original behaviour)', () => {
    const d = svc.deriveStoryboardFieldsFromAi(
      { title: 'Opening', action: 'Lin Wei walks into the room', characters: [{ id: 1, name: 'Lin Wei' }] },
      'anime',
      '16:9',
      {}
    );
    assert.doesNotMatch(d.videoPrompt, /Character appearance:/);
  });

  it('saveStoryboards video_prompt stored via deriveOpts contains the character appearance', () => {
    const db = createTestDb();
    seedStoryboard(db, { charactersJson: '[]' });
    svc.saveStoryboards(
      db,
      noopLog,
      1,
      [{ shot_number: 1, title: 'Opening', action: 'Lin Wei walks into the room', characters: [{ id: 1, name: 'Lin Wei' }] }],
      { style: {} },
      'anime',
      null,
      { characterAppearances: { '1': '"Lin Wei" plain-colored dress, hair in a bun', 'name:Lin Wei': '"Lin Wei" plain-colored dress, hair in a bun' } }
    );
    const row = db.prepare('SELECT video_prompt FROM storyboards WHERE episode_id = 1 AND deleted_at IS NULL').get();
    assert.match(row.video_prompt, /Character appearance: "Lin Wei" plain-colored dress, hair in a bun/);
  });
});
