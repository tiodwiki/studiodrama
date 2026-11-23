const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Database = require('better-sqlite3');
const videoService = require('../src/services/videoService');

const silentLog = { info() {}, warn() {}, error() {} };

function createTestDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE ai_service_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      service_type TEXT NOT NULL,
      provider TEXT DEFAULT '',
      api_protocol TEXT DEFAULT '',
      name TEXT DEFAULT '',
      base_url TEXT DEFAULT '',
      api_key TEXT,
      model TEXT,
      default_model TEXT,
      endpoint TEXT,
      query_endpoint TEXT,
      priority INTEGER DEFAULT 0,
      is_default INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      settings TEXT,
      created_at TEXT,
      updated_at TEXT,
      deleted_at TEXT
    );
    CREATE TABLE video_generations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      drama_id INTEGER,
      storyboard_id INTEGER,
      provider TEXT,
      prompt TEXT,
      model TEXT,
      duration REAL,
      aspect_ratio TEXT,
      resolution TEXT,
      seed INTEGER,
      camera_fixed INTEGER,
      watermark INTEGER,
      image_url TEXT,
      first_frame_url TEXT,
      last_frame_url TEXT,
      reference_image_urls TEXT,
      video_url TEXT,
      local_path TEXT,
      status TEXT,
      task_id TEXT,
      provider_task_id TEXT,
      scene_id INTEGER,
      completed_at TEXT,
      error_msg TEXT,
      created_at TEXT,
      updated_at TEXT,
      deleted_at TEXT
    );
  `);
  return db;
}

function insertDashScopeConfig(db, baseUrl, model) {
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO ai_service_configs
        (service_type, provider, api_protocol, name, base_url, api_key, model, default_model, endpoint, priority, is_default, is_active, created_at, updated_at)
       VALUES ('video', 'dashscope', '', 'DashScope test', ?, 'test-key', ?, NULL, '/api/v1/services/aigc/image2video/video-synthesis', 0, 1, 1, ?, ?)`
    )
    .run(baseUrl, JSON.stringify([model]), now, now);
  return info.lastInsertRowid;
}

function insertTraditionalVideoRow(db, model, referenceUrls) {
  const now = new Date().toISOString();
  // Traditional-mode frontend contract (FilmCreate.vue generates storyboard videos):
  // first_frame_url/image_url = the storyboard main image (relative path), reference_image_urls = [main image absolute URL(, tail frame)]
  const info = db
    .prepare(
      `INSERT INTO video_generations
        (provider, prompt, model, aspect_ratio, image_url, first_frame_url, last_frame_url, reference_image_urls, status, created_at, updated_at)
       VALUES ('dashscope', 'He pushes the door open, the camera slowly pushes in', ?, '16:9', '/static/sb-main.png', '/static/sb-main.png', '/static/sb-last.png', ?, 'pending', ?, ?)`
    )
    .run(model, JSON.stringify(referenceUrls), now, now);
  return info.lastInsertRowid;
}

function startFakeDashScope() {
  const submissions = [];
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      submissions.push({ path: req.url, headers: req.headers, body: data ? JSON.parse(data) : null });
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'InvalidApiKey', message: 'dashscope fake unauthorized' }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, submissions, baseUrl: 'http://127.0.0.1:' + server.address().port }));
  });
}

describe('DashScope traditional mode: the first frame is not swallowed by the reference image list (#77)', () => {
  let fake;

  before(async () => {
    fake = await startFakeDashScope();
  });

  after(() => {
    fake.server.close();
  });

  it('wan2.2-kf2v-flash: still submits the first/last frames to DashScope when the reference image list is non-empty', async () => {
    const db = createTestDb();
    const configId = insertDashScopeConfig(db, fake.baseUrl, 'wan2.2-kf2v-flash');
    assert.ok(configId);
    const rowId = insertTraditionalVideoRow(db, 'wan2.2-kf2v-flash', [fake.baseUrl + '/static/sb-main.png']);

    await videoService.processVideoGeneration(db, silentLog, Number(rowId));

    const kfSubmissions = fake.submissions.filter((s) => s.path === '/api/v1/services/aigc/image2video/video-synthesis');
    assert.equal(kfSubmissions.length, 1, 'should submit once to the DashScope image2video endpoint (the old code failed at local validation and never sent a request)');
    const body = kfSubmissions[0].body;
    assert.equal(body.model, 'wan2.2-kf2v-flash');
    // The image-host base_url comes from configs/config.yaml (toPublicUrl); here we assert the storyboard image really lands in the first/last frame fields
    assert.ok(String(body.input.first_frame_url).endsWith('/static/sb-main.png'), 'first_frame_url=' + body.input.first_frame_url);
    assert.ok(String(body.input.last_frame_url).endsWith('/static/sb-last.png'), 'last_frame_url=' + body.input.last_frame_url);

    const row = db.prepare('SELECT status, error_msg FROM video_generations WHERE id = ?').get(Number(rowId));
    assert.equal(row.status, 'failed');
    assert.ok(
      String(row.error_msg || '').includes('dashscope fake unauthorized'),
      'the failure should come from the vendor response, not local first-frame validation, actual: ' + row.error_msg
    );
  });

  it('wan2.6-i2v-flash: img_url is likewise kept when the reference image list is non-empty', async () => {
    const db = createTestDb();
    insertDashScopeConfig(db, fake.baseUrl, 'wan2.6-i2v-flash');
    const rowId = insertTraditionalVideoRow(db, 'wan2.6-i2v-flash', [fake.baseUrl + '/static/sb-main.png']);

    await videoService.processVideoGeneration(db, silentLog, Number(rowId));

    const i2vSubmissions = fake.submissions.filter((s) => s.path === '/api/v1/services/aigc/video-generation/video-synthesis');
    assert.equal(i2vSubmissions.length, 1);
    const body = i2vSubmissions[0].body;
    assert.equal(body.model, 'wan2.6-i2v-flash');
    assert.ok(String(body.input.img_url).endsWith('/static/sb-main.png'), 'img_url=' + body.input.img_url);
  });
});
