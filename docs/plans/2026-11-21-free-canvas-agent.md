# Free Canvas & Canvas Agent Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a free canvas on the home page that doesn't belong to any drama. The agent only edits the canvas document via commands, and runs script, storyboard, image, video, voiceover, and composition through — then a person materializes that chain into a drama.

**Architecture:** Pure functions handle nodes, edges, commands, prompt assembly, and materialization previews; the SQLite table `free_canvases` uses `revision` for compare-and-write. Running and materializing call the existing image, video, voiceover, ffmpeg, and drama-creation functions, and don't write drama tables during generation. The canvas agent is a separate `canvas-assistant` — no commands are added to the drama assistant's tool list. The old `/film/:id/canvas` stays unchanged.

**Tech Stack:** Express, better-sqlite3, the existing Mastra assistant, Vue 3, `@vue-flow/core` 1.48, Node built-in `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-21-free-canvas-agent-design.md`

---

## File Map

| Path | Responsibility |
|------|------|
| `backend-node/migrations/24_free_canvases.sql` | Create the table |
| `backend-node/src/services/freeCanvas/document.js` | Nodes, edges, validation, summaries |
| `backend-node/src/services/freeCanvas/commands.js` | `apply_ops` and other write commands; failures don't change the document |
| `backend-node/src/services/freeCanvas/layout.js` | Missing coordinates and `layout_nodes` |
| `backend-node/src/services/freeCanvas/store.js` | Listing, reading, revision-aware saving |
| `backend-node/src/services/freeCanvas/prompts.js` | Assemble prompts before running |
| `backend-node/src/services/freeCanvas/run.js` | Text runs, paid-run confirmation, composition |
| `backend-node/src/services/freeCanvas/materialize.js` | Materialization preview and transactional writes |
| `backend-node/src/routes/freeCanvas.js` | REST |
| `backend-node/src/mastra/canvasAgent.mjs` | Assistant containing only canvas tools |
| `backend-node/src/routes/freeCanvasAgent.js` | Canvas chat SSE |
| `frontweb/src/utils/freeCanvasReceipt.js` | Receipt merging, confirmation cards |
| `frontweb/src/utils/freeCanvasSummary.js` | Materialization confirm-dialog counts |
| `frontweb/src/api/freeCanvas.js` | Requests |
| `frontweb/src/views/StudioList.vue` | `/studio` |
| `frontweb/src/views/StudioCanvas.vue` | `/studio/:id` |

Test fakes are injected via parameters; no real model is called.

---

### Task 1: Create the Table and Read/Write Canvas Rows

**Files:**
- Create: `backend-node/migrations/24_free_canvases.sql`
- Create: `backend-node/src/services/freeCanvas/store.js`
- Test: `backend-node/test/freeCanvas-store.test.js`

**Step 1: Write the failing test**

```js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

function openDb() {
  const db = new Database(':memory:');
  const sql = fs.readFileSync(path.join(__dirname, '../migrations/24_free_canvases.sql'), 'utf8');
  db.exec(sql);
  return db;
}

describe('free canvas store', () => {
  it('creates a blank canvas and rejects a stale revision', () => {
    const { createCanvas, getCanvas, saveDocument } = require('../src/services/freeCanvas/store');
    const db = openDb();
    const created = createCanvas(db, 'Untitled canvas');
    assert.equal(created.revision, 1);
    assert.equal(created.aspect_ratio, '9:16');
    assert.deepEqual(created.document.nodes, []);

    const saved = saveDocument(db, created.id, 1, { nodes: [{ id: 'script_1' }], edges: [] });
    assert.equal(saved.ok, true);
    assert.equal(saved.canvas.revision, 2);

    const stale = saveDocument(db, created.id, 1, { nodes: [], edges: [] });
    assert.equal(stale.ok, false);
    assert.equal(stale.revision, 2);
    assert.equal(getCanvas(db, created.id).document.nodes[0].id, 'script_1');
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-store.test.js`

Expected: FAIL — the `store` module or migration file is missing.

**Step 3: Write minimal implementation**

`backend-node/migrations/24_free_canvases.sql`

```sql
CREATE TABLE IF NOT EXISTS free_canvases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL DEFAULT 'Untitled canvas',
  revision INTEGER NOT NULL DEFAULT 1,
  aspect_ratio TEXT NOT NULL DEFAULT '9:16',
  materialized_drama_id INTEGER,
  document TEXT NOT NULL DEFAULT '{"viewport":{"x":0,"y":0,"zoom":1},"nodes":[],"edges":[]}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

`backend-node/src/services/freeCanvas/store.js`

```js
function emptyDocument() {
  return { viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [] };
}

function rowToCanvas(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    aspect_ratio: row.aspect_ratio,
    materialized_drama_id: row.materialized_drama_id || null,
    document: JSON.parse(row.document),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function createCanvas(db, title) {
  const now = new Date().toISOString();
  const info = db.prepare(
    `INSERT INTO free_canvases (title, revision, aspect_ratio, document, created_at, updated_at)
     VALUES (?, 1, '9:16', ?, ?, ?)`
  ).run(title || 'Untitled canvas', JSON.stringify(emptyDocument()), now, now);
  return getCanvas(db, info.lastInsertRowid);
}

function listCanvases(db) {
  return db.prepare(
    'SELECT * FROM free_canvases ORDER BY updated_at DESC'
  ).all().map(rowToCanvas);
}

function getCanvas(db, id) {
  return rowToCanvas(db.prepare('SELECT * FROM free_canvases WHERE id = ?').get(Number(id)));
}

function saveDocument(db, id, revision, document) {
  const now = new Date().toISOString();
  const result = db.prepare(
    `UPDATE free_canvases SET document = ?, revision = revision + 1, updated_at = ?
     WHERE id = ? AND revision = ?`
  ).run(JSON.stringify(document), now, Number(id), Number(revision));
  if (result.changes !== 1) {
    const current = getCanvas(db, id);
    return { ok: false, error: 'Canvas has been updated', revision: current ? current.revision : null };
  }
  return { ok: true, canvas: getCanvas(db, id) };
}

function saveColumns(db, id, revision, columns) {
  const sets = [];
  const params = [];
  for (const key of ['title', 'aspect_ratio', 'materialized_drama_id']) {
    if (columns[key] !== undefined) {
      sets.push(`${key} = ?`);
      params.push(columns[key]);
    }
  }
  if (columns.document !== undefined) {
    sets.push('document = ?');
    params.push(JSON.stringify(columns.document));
  }
  const now = new Date().toISOString();
  sets.push('revision = revision + 1', 'updated_at = ?');
  params.push(now, Number(id), Number(revision));
  const result = db.prepare(
    `UPDATE free_canvases SET ${sets.join(', ')} WHERE id = ? AND revision = ?`
  ).run(...params);
  if (result.changes !== 1) {
    const current = getCanvas(db, id);
    return { ok: false, error: 'Canvas has been updated', revision: current ? current.revision : null };
  }
  return { ok: true, canvas: getCanvas(db, id) };
}

module.exports = { emptyDocument, createCanvas, listCanvases, getCanvas, saveDocument, saveColumns };
```

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-store.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/migrations/24_free_canvases.sql backend-node/src/services/freeCanvas/store.js backend-node/test/freeCanvas-store.test.js
git commit -m "feat: store free canvases with a revision"
```

---

### Task 2: Node and Edge Validation

**Files:**
- Create: `backend-node/src/services/freeCanvas/document.js`
- Test: `backend-node/test/freeCanvas-document.test.js`

**Step 1: Write the failing test**

```js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const doc = require('../src/services/freeCanvas/document');

describe('free canvas document', () => {
  it('rejects a server field, a cycle, and a second storyboard image edge', () => {
    const id = doc.createIdFactory();
    let graph = doc.emptyGraph();
    const script = doc.createNode(graph, { type: 'script', data: { title: 'A' } }, id);
    graph = script.graph;
    const image = doc.createNode(graph, { type: 'image', data: { prompt: 'Image', image_url: 'secret' } }, id);
    assert.equal(image.ok, false);
    assert.match(image.error, /cannot be modified/);

    const story = doc.createNode(graph, { type: 'storyboard', data: { duration: 4 } }, id);
    assert.equal(story.ok, false);

    const board = doc.createNode(graph, { type: 'storyboard', data: { shot_number: 1, action: 'Walk' } }, id);
    graph = board.graph;
    const pic = doc.createNode(graph, { type: 'image', data: { prompt: 'Street' } }, id);
    graph = pic.graph;
    const linked = doc.addEdge(graph, { source: script.node.id, target: board.node.id, relation: 'prompt_for' }, id);
    graph = linked.graph;
    const toPic = doc.addEdge(graph, { source: board.node.id, target: pic.node.id, relation: 'prompt_for' }, id);
    graph = toPic.graph;
    const again = doc.addEdge(graph, { source: board.node.id, target: pic.node.id, relation: 'prompt_for' }, id);
    assert.equal(again.ok, false);
    const self = doc.addEdge(graph, { source: board.node.id, target: board.node.id, relation: 'prompt_for' }, id);
    assert.equal(self.ok, false);
    assert.equal(self.error, 'Connection would create a cycle');
    assert.equal(doc.reaches({ edges: [{ source: 'b', target: 'a' }] }, 'b', 'a'), true);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-document.test.js`

Expected: FAIL — `Cannot find module`.

**Step 3: Write minimal implementation**

`backend-node/src/services/freeCanvas/document.js` exports the behavior below. Types and writable fields match the spec table.

```js
const TYPES = ['text', 'script', 'character', 'scene', 'prop', 'storyboard', 'upload', 'image', 'video', 'audio', 'compose', 'style', 'group'];
const WRITABLE = {
  text: ['text'],
  script: ['title', 'premise', 'text'],
  character: ['name', 'prompt'],
  scene: ['name', 'prompt'],
  prop: ['name', 'prompt'],
  storyboard: ['shot_number', 'action', 'dialogue', 'prompt', 'duration'],
  upload: [],
  image: ['prompt'],
  video: ['prompt', 'duration'],
  audio: ['text', 'voice_id'],
  compose: [],
  style: ['text'],
  group: ['title'],
};
const LIMITS = { text: 20000, premise: 2000, prompt: 2000, action: 500, dialogue: 300, title: 80, name: 80 };
const DURATIONS = new Set([3, 5, 8, 10]);
const PAIRS = new Set([
  'text|prompt_for|script', 'text|prompt_for|storyboard', 'text|prompt_for|image', 'text|prompt_for|video',
  'style|prompt_for|script', 'style|prompt_for|storyboard', 'style|prompt_for|image', 'style|prompt_for|video',
  'script|prompt_for|storyboard', 'storyboard|prompt_for|image', 'storyboard|prompt_for|video',
  'upload|media_input_for|image', 'upload|media_input_for|video', 'image|media_input_for|video',
  'character|context_for|storyboard', 'character|context_for|image',
  'scene|context_for|storyboard', 'scene|context_for|image',
  'prop|context_for|storyboard', 'prop|context_for|image',
  'video|composition_input_for|compose', 'audio|composition_input_for|compose',
]);

function emptyGraph() {
  return { viewport: { x: 0, y: 0, zoom: 1 }, nodes: [], edges: [] };
}
function createIdFactory() {
  let n = 0;
  return (kind) => `${kind}_${++n}`;
}
function clone(graph) {
  return JSON.parse(JSON.stringify(graph));
}
function findNode(graph, id) {
  return graph.nodes.find((node) => node.id === id) || null;
}
function fail(error) {
  return { ok: false, error };
}
function defaults(type) {
  if (type === 'storyboard') return { shot_number: 1, action: '', dialogue: '', prompt: '', duration: 5 };
  if (type === 'script') return { title: '', premise: '', text: '' };
  if (type === 'audio') return { text: '', voice_id: '' };
  if (type === 'group') return { title: 'Group' };
  const data = {};
  for (const key of WRITABLE[type]) data[key] = '';
  return data;
}
function checkPatch(type, data) {
  const allowed = new Set(WRITABLE[type]);
  for (const key of Object.keys(data || {})) {
    if (!allowed.has(key)) return `Cannot modify ${key}`;
    if (LIMITS[key] && String(data[key] || '').length > LIMITS[key]) return `${key} exceeds ${LIMITS[key]} characters`;
  }
  if (data && data.duration !== undefined && !DURATIONS.has(Number(data.duration))) return 'Duration must be 3, 5, 8, or 10 seconds';
  return '';
}
function reaches(graph, from, target) {
  const stack = [from];
  const seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const edge of graph.edges) if (edge.source === id) stack.push(edge.target);
  }
  return false;
}
function createNode(graph, input, idFactory) {
  if (!TYPES.includes(input.type)) return fail('Unknown node type');
  const reason = checkPatch(input.type, input.data || {});
  if (reason) return fail(reason);
  const next = clone(graph);
  const node = {
    id: idFactory(input.type),
    type: input.type,
    position: input.position || null,
    parent_id: null,
    status: 'idle',
    error: null,
    data: { ...defaults(input.type), ...(input.data || {}) },
  };
  next.nodes.push(node);
  return { ok: true, graph: next, node };
}
function addEdge(graph, input, idFactory) {
  const source = findNode(graph, input.source);
  const target = findNode(graph, input.target);
  if (!source || !target) return fail('Connection endpoints do not exist');
  if (input.source === input.target || reaches(graph, input.target, input.source)) return fail('Connection would create a cycle');
  const key = `${source.type}|${input.relation}|${target.type}`;
  if (!PAIRS.has(key)) return fail('This connection is not allowed');
  if (input.relation === 'prompt_for' && source.type === 'storyboard' && target.type === 'image') {
    const exists = graph.edges.some((edge) => edge.relation === 'prompt_for' && edge.target === target.id && findNode(graph, edge.source)?.type === 'storyboard');
    if (exists) return fail('An image can have only one prompt connection from a storyboard');
  }
  if (input.relation === 'prompt_for' && source.type === 'script' && target.type === 'storyboard') {
    const exists = graph.edges.some((edge) => edge.target === target.id && findNode(graph, edge.source)?.type === 'script');
    if (exists) return fail('A storyboard can connect to only one script');
  }
  if (input.relation === 'media_input_for' && target.type === 'video' && source.type === 'image') {
    const exists = graph.edges.some((edge) => edge.relation === 'media_input_for' && edge.target === target.id && findNode(graph, edge.source)?.type === 'image');
    if (exists) return fail('A video can have only one upstream image');
  }
  const next = clone(graph);
  const edge = { id: idFactory('edge'), source: input.source, target: input.target, relation: input.relation };
  next.edges.push(edge);
  return { ok: true, graph: next, edge };
}

module.exports = {
  TYPES, WRITABLE, emptyGraph, createIdFactory, clone, findNode, createNode, addEdge, checkPatch, reaches,
};
```

Self-loops and `reaches` are checked before valid types, so the test's self-loop gets `Edge would form a cycle` rather than `This edge is not allowed`. `image_url` isn't a writable field, so it returns `Cannot modify image_url`. Duration `4` goes through `checkPatch`.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-document.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/services/freeCanvas/document.js backend-node/test/freeCanvas-document.test.js
git commit -m "feat: validate free canvas nodes and edges"
```

---

### Task 3: apply_ops Succeeds or Fails as a Batch

**Files:**
- Create: `backend-node/src/services/freeCanvas/commands.js`
- Test: `backend-node/test/freeCanvas-commands.test.js`

**Step 1: Write the failing test**

```js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { applyCommand } = require('../src/services/freeCanvas/commands');
const { emptyGraph, createIdFactory } = require('../src/services/freeCanvas/document');

describe('free canvas commands', () => {
  it('builds a script-storyboard-image chain or rolls back', () => {
    const ids = createIdFactory();
    const ok = applyCommand(emptyGraph(), {
      name: 'apply_ops',
      ops: [
        { op: 'create_node', temp_id: 's', type: 'script', data: { title: 'A' } },
        { op: 'create_node', temp_id: 'b', type: 'storyboard', data: { shot_number: 1, action: 'Pushing the door open' } },
        { op: 'create_node', temp_id: 'i', type: 'image', data: { prompt: '' } },
        { op: 'create_edge', source: 's', target: 'b', relation: 'prompt_for' },
        { op: 'create_edge', source: 'b', target: 'i', relation: 'prompt_for' },
      ],
    }, ids);
    assert.equal(ok.ok, true);
    assert.equal(ok.graph.nodes.length, 3);
    assert.equal(ok.graph.edges.length, 2);
    assert.equal(ok.receipt.created.length, 3);

    const bad = applyCommand(emptyGraph(), {
      name: 'apply_ops',
      ops: [
        { op: 'create_node', temp_id: 's', type: 'script', data: { title: 'A' } },
        { op: 'create_edge', source: 's', target: 'missing', relation: 'prompt_for' },
      ],
    }, ids);
    assert.equal(bad.ok, false);
    assert.equal(bad.graph, undefined);
  });

  it('rejects the 41st op and a server field inside the batch', () => {
    const ids = createIdFactory();
    const ops = Array.from({ length: 41 }, (_, index) => ({
      op: 'create_node', temp_id: `t${index}`, type: 'text', data: { text: String(index) },
    }));
    assert.equal(applyCommand(emptyGraph(), { name: 'apply_ops', ops }, ids).ok, false);
    const secret = applyCommand(emptyGraph(), {
      name: 'apply_ops',
      ops: [{ op: 'create_node', temp_id: 'i', type: 'image', data: { prompt: 'a', image_url: 'x' } }],
    }, ids);
    assert.equal(secret.ok, false);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-commands.test.js`

Expected: FAIL — the module doesn't exist.

**Step 3: Write minimal implementation**

`commands.js`'s `applyCommand(graph, command, idFactory)`:

- `apply_ops` with more than 40 ops returns `{ ok: false, error: 'At most 40 steps per batch' }` and no `graph`.
- A batch containing `delete_node` or `run_node` returns `{ ok: false, error: 'This batch cannot delete or run' }`.
- Executes step by step on a copy. If any step fails, the copy is discarded and `{ ok: false, error }` is returned.
- `create_node` calls `document.createNode`. `temp_id` is recorded in the mapping to the real id.
- `create_edge` / `add_next_node` map `source` and `target` through the mapping to real ids first.
- `update_node` uses `checkPatch` and merges only writable fields.
- `delete_edges` removes edges from the copy by id or by `{ source, target, relation }`. If a removed edge connects to a storyboard that still has an outgoing edge to an `image` or `video`, return `{ ok: false, error: 'This storyboard already has an image or video; delete the node first' }`.
- `move_nodes` writes `position`.
- On success return `{ ok: true, graph, receipt }`. `receipt` is `{ ok: true, created: [{ temp_id, id, type }], updated: [], connected: [], summary }`. `summary` counts node types in Chinese, e.g. `Added 1 script, 1 storyboard, 1 image`.
- `select_nodes` returns `{ ok: true, select: command.node_ids || [], revisionChanged: false }` without changing the graph.
- `delete_nodes` returns `{ ok: false, pending: true, error: 'Deletion needs approval', node_ids }` when `command.approved !== true`, without changing the graph. When `approved === true`, it deletes the nodes and related edges. When the type is `group` and `command.include_ids` doesn't contain the children, only the group box is deleted and the children's `parent_id` is cleared.
- `add_next_node`'s default types: `script→storyboard`, `storyboard→image`, `image→video`, `video→compose`. Other types without a `type` return `Must specify the next node type`. After creating the node, connect the matching relation per the table above.
- `group_nodes` creates a `group` node and sets `node_ids`' `parent_id` to the group id.
- `update_canvas` isn't handled in the graph; the route changes the columns. Encountering it here returns `{ ok: false, error: 'update_canvas is not written in document commands' }` to avoid silent success.

Chinese type names: `script` script, `storyboard` storyboard, `image` image; other types use their type name. Tests only assert `created.length`.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-commands.test.js test/freeCanvas-document.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/services/freeCanvas/commands.js backend-node/test/freeCanvas-commands.test.js
git commit -m "feat: apply free canvas edits as one batch"
```

---

### Task 4: Auto Layout

**Files:**
- Create: `backend-node/src/services/freeCanvas/layout.js`
- Modify: `backend-node/src/services/freeCanvas/commands.js` (`create_node` calls `placeNode` when there's no coordinate, `layout_nodes` calls `layoutGraph`)
- Test: `backend-node/test/freeCanvas-layout.test.js`

**Step 1: Write the failing test**

```js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { applyCommand } = require('../src/services/freeCanvas/commands');
const { emptyGraph, createIdFactory } = require('../src/services/freeCanvas/document');

describe('free canvas layout', () => {
  it('places a storyboard to the right of its script', () => {
    const ids = createIdFactory();
    const result = applyCommand(emptyGraph(), {
      name: 'apply_ops',
      ops: [
        { op: 'create_node', temp_id: 's', type: 'script', data: { title: 'A' } },
        { op: 'create_node', temp_id: 'b', type: 'storyboard', data: { shot_number: 1 } },
        { op: 'create_edge', source: 's', target: 'b', relation: 'prompt_for' },
        { op: 'layout_nodes' },
      ],
    }, ids);
    const script = result.graph.nodes.find((node) => node.type === 'script');
    const board = result.graph.nodes.find((node) => node.type === 'storyboard');
    assert.equal(script.position.x, 80);
    assert.equal(board.position.x, 400);
    assert.ok(board.position.y >= script.position.y);
  });
});
```

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-layout.test.js`

Expected: FAIL — `position` is `null` or the command doesn't recognize `layout_nodes`.

**Step 3: Write minimal implementation**

`layout.js`:

```js
const X = { script: 80, storyboard: 400, image: 720, video: 1040, audio: 1040, compose: 1360 };
const Y0 = 80;
const GAP_Y = 220;

function layoutGraph(graph, onlyIds) {
  const next = JSON.parse(JSON.stringify(graph));
  const allow = onlyIds && onlyIds.length ? new Set(onlyIds) : null;
  const scripts = next.nodes.filter((node) => node.type === 'script');
  scripts.forEach((script, index) => {
    if (!allow || allow.has(script.id)) script.position = { x: X.script, y: Y0 + index * GAP_Y };
  });
  const boards = next.nodes.filter((node) => node.type === 'storyboard');
  boards.forEach((board, index) => {
    if (!allow || allow.has(board.id)) board.position = { x: X.storyboard, y: Y0 + index * GAP_Y };
  });
  for (const node of next.nodes) {
    if (allow && !allow.has(node.id)) continue;
    if (node.type === 'image' || node.type === 'video' || node.type === 'audio' || node.type === 'compose') {
      const upstream = next.edges.find((edge) => edge.target === node.id);
      const source = upstream && next.nodes.find((item) => item.id === upstream.source);
      const y = source && source.position ? source.position.y : Y0;
      const yShift = node.type === 'audio' ? 160 : 0;
      node.position = { x: X[node.type], y: y + yShift };
    }
    if (!node.position && node.type !== 'group') node.position = { x: 80, y: Y0 };
  }
  return next;
}

module.exports = { layoutGraph };
```

When `apply_ops` meets `layout_nodes`, `graph = layoutGraph(graph, op.node_ids)`. When `create_node`'s `position` is `null`, place it in the graph first; at the end of the batch, if nodes with `position === null` remain, call `layoutGraph` on the whole graph. Nodes that already have coordinates are also re-laid-out when `onlyIds` is empty; the spec says "when unspecified, re-lay out the whole canvas". Pass `null` when `layout_nodes` carries no ids.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-layout.test.js test/freeCanvas-commands.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/services/freeCanvas/layout.js backend-node/src/services/freeCanvas/commands.js backend-node/test/freeCanvas-layout.test.js
git commit -m "feat: lay out free canvas chains from the script"
```

---

### Task 5: Command HTTP

**Files:**
- Create: `backend-node/src/routes/freeCanvas.js`
- Modify: `backend-node/src/routes/index.js` (mount the route at the end of `setupRouter`, before `return r`)
- Test: `backend-node/test/freeCanvas-routes.test.js`

**Step 1: Write the failing test**

Call the handler directly the way existing route tests do, without starting a port. See `backend-node/test/agent-routes.test.js` for how to fake `req`/`res`. Assertions:

- After `POST` creates one, `GET /` lists it.
- `POST /:id/commands` with body `{ name: 'apply_ops', revision: 1, ops: [...] }` succeeds and revision becomes 2.
- Submitting again with revision `1`: the handler calls `response.badRequest` with a body containing `Canvas has been updated`. `response.badRequest`'s JSON field is `error.message`. The test reads `res.body.error.message`.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-routes.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

`freeCanvas.js` exports `routes(db, log)` with methods: `list`, `create`, `get`, `command`.

`command`:

```js
const canvas = getCanvas(db, req.params.id);
if (!canvas) return response.notFound(res, 'Canvas does not exist');
if (req.body.name === 'get_canvas' || req.body.name === 'get_node') {
  return response.success(res, summarize(canvas, req.body));
}
if (Number(req.body.revision) !== canvas.revision) {
  return response.badRequest(res, 'Canvas has been updated');
}
const applied = applyCommand(canvas.document, req.body, createIdFactory());
if (!applied.ok) return response.badRequest(res, applied.error);
const saved = saveDocument(db, canvas.id, canvas.revision, applied.graph);
if (!saved.ok) return response.badRequest(res, saved.error);
return response.success(res, { canvas: saved.canvas, receipt: { ...applied.receipt, revision: saved.canvas.revision } });
```

`get_canvas`'s summary comes from `document.summarize(canvas)`: each node only gets `id`, `type`, `status`, `shot_number`, text truncated to 120 characters, all edges, `revision`, `title`, `aspect_ratio`. `get_node` returns one node in full. Neither writes to the DB.

`update_canvas` is handled in the route: validate the ratio is one of `9:16`, `16:9`, `1:1`, then call `saveColumns`.

In `routes/index.js`:

```js
const freeCanvasRoutes = require('./freeCanvas');
const freeCanvas = freeCanvasRoutes(db, log);
r.get('/free-canvases', freeCanvas.list);
r.post('/free-canvases', freeCanvas.create);
r.get('/free-canvases/:id', freeCanvas.get);
r.post('/free-canvases/:id/commands', freeCanvas.command);
```

`createIdFactory` in production uses timestamp plus randomness — don't use the test factory starting from 1, or ids will collide after a restart. `document.js` also exports `runtimeIdFactory()`: `() => (kind) => `${kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}``. Routes use it. Tests still pass `createIdFactory()`. `applyCommand`'s third parameter is optional and defaults to `runtimeIdFactory()`.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-routes.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/routes/freeCanvas.js backend-node/src/routes/index.js backend-node/src/services/freeCanvas/document.js backend-node/test/freeCanvas-routes.test.js
git commit -m "feat: expose free canvas commands over HTTP"
```

---

### Task 6: Upload a File onto a Node

**Files:**
- Modify: `backend-node/src/routes/freeCanvas.js`
- Modify: `backend-node/src/routes/index.js`
- Test: `backend-node/test/freeCanvas-upload.test.js`

**Step 1: Write the failing test**

Build a canvas in the in-memory DB, create an `upload` node with `apply_ops`. Call the upload handler with `{ node_id, revision, filename: 'a.png', buffer: Buffer.from('png') }` and an injected fake `writeFile(absPath, buffer)` that records the path ending in `free-canvases/<id>/uploads/`. Assert the node's `data.local_path` is written, `source_file_name` is `a.png`, and revision increments by 1. Without `node_id`, no file is written.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-upload.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

Uploads don't go through `apply_ops`' writable fields. The route `upload(req, res, deps)` directly changes the node's `data.local_path`, `data.image_url`, `data.source_file_name` when the revision matches, and sets `status` to `succeeded`. `image_url` uses the existing static prefix `/static/` plus the relative path. The on-disk relative path is `free-canvases/<canvasId>/uploads/<nodeId>-<filename>`. Filenames keep only the basename, stripping `..` and slashes. `deps.writeFile` defaults to `fs.promises.writeFile`; the root directory uses the same config read as `videoMergeService.getStorageRoot()`: `loadConfig().storage.local_path`.

`index.js` uses multer `memoryStorage`, field name `file`, limit 20MB:

```js
r.post('/free-canvases/:id/upload', uploadImage.single('file'), freeCanvas.upload);
```

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-upload.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/routes/freeCanvas.js backend-node/src/routes/index.js backend-node/test/freeCanvas-upload.test.js
git commit -m "feat: upload a file onto a free canvas node"
```

---

### Task 7: Frontend Receipts & Confirmation Cards

**Files:**
- Create: `frontweb/src/utils/freeCanvasReceipt.js`
- Test: `frontweb/test/freeCanvasReceipt.test.js`

**Step 1: Write the failing test**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { applyReceipt, pendingConfirmNodes, assistantTextChangesGraph } from '../src/utils/freeCanvasReceipt.js'

test('applies a receipt and ignores assistant prose', () => {
  const doc = { nodes: [], edges: [] }
  const next = applyReceipt(doc, {
    ok: true,
    graph: { nodes: [{ id: 'script_1', type: 'script' }], edges: [] },
  })
  assert.equal(next.nodes[0].id, 'script_1')
  assert.equal(assistantTextChangesGraph('Script node already created'), false)
})

test('one canvas has a single confirm card', () => {
  const nodes = [
    { id: 'a', status: 'awaiting_confirm' },
    { id: 'b', status: 'awaiting_confirm' },
    { id: 'c', status: 'idle' },
  ]
  assert.deepEqual(pendingConfirmNodes(nodes).map((node) => node.id), ['a', 'b'])
})
```

**Step 2: Run test to verify it fails**

Run: `cd frontweb && node --test test/freeCanvasReceipt.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

```js
export function applyReceipt(document, receipt) {
  if (!receipt || receipt.ok !== true || !receipt.graph) return document
  return receipt.graph
}

export function assistantTextChangesGraph() {
  return false
}

export function pendingConfirmNodes(nodes) {
  return (nodes || []).filter((node) => node.status === 'awaiting_confirm')
}
```

The API actually returns `{ canvas, receipt }`. `applyReceipt` also accepts `payload.canvas.document`:

```js
export function documentFromCommandResponse(payload) {
  if (payload && payload.canvas && payload.canvas.document) return payload.canvas.document
  return null
}
```

Add a test: `documentFromCommandResponse({ canvas: { document: { nodes: [{ id: 'n' }] } } })` returns that document; `{ reply: 'Already done' }` returns `null`.

**Step 4: Run test to verify it passes**

Run: `cd frontweb && node --test test/freeCanvasReceipt.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add frontweb/src/utils/freeCanvasReceipt.js frontweb/test/freeCanvasReceipt.test.js
git commit -m "feat: merge free canvas receipts without trusting chat text"
```

---

### Task 8: Canvas List & Blank Canvas Page

**Files:**
- Create: `frontweb/src/api/freeCanvas.js`
- Create: `frontweb/src/views/StudioList.vue`
- Create: `frontweb/src/views/StudioCanvas.vue`
- Modify: `frontweb/src/router/index.js`
- Modify: `frontweb/src/views/FilmList.vue` (add a button in the quick-start card, below the New Short Drama button)

**Step 1: Write the failing test**

This task's pure logic is already in Task 7. No tests that hit the real backend are added here. Wire up the routes and pages first and verify with the manual checklist.

**Step 2: Skip a standalone failing test**

There is no ready facility to render Vue inside `node --test`. Don't introduce a new component test framework for this step.

**Step 3: Write the implementation**

`frontweb/src/api/freeCanvas.js` uses `@/utils/request`:

- `list()` → `GET /free-canvases`
- `create(title)` → `POST /free-canvases`
- `get(id)` → `GET /free-canvases/:id`
- `command(id, body)` → `POST /free-canvases/:id/commands`
- `upload(id, nodeId, revision, file)` → `FormData` fields `file`, `node_id`, `revision`

Add to `router/index.js`:

```js
{ path: '/studio', name: 'studio-list', component: () => import('@/views/StudioList.vue'), meta: { title: 'Free Canvas' } },
{ path: '/studio/:id', name: 'studio', component: () => import('@/views/StudioCanvas.vue'), meta: { title: 'Free Canvas' } },
```

In `FilmList.vue`'s quick start, add a "Free Canvas" button with `@click="$router.push('/studio')"`. Don't restore the commented-out "Free Creation".

`StudioList.vue`: call `list()` on entry. An empty list shows "No canvases yet" and "New Canvas". Creating calls `create('Untitled Canvas')` then `router.push('/studio/' + id)`. Each card shows the title and update time; clicking enters it.

`StudioCanvas.vue` in this task only does manual edits, no chat:

- `onMounted` calls `get(id)` and hands `document` to `<VueFlow>`.
- All node types first use one `StudioNode`, showing the Chinese name and main text field by `type`.
- Top bar: the title input sends `update_canvas` on blur; the ratio dropdown only contains `9:16`, `16:9`, `1:1`.
- The "Add Node" menu only contains the spec's 13 types. Clicking sends one `create_node` via `apply_ops`, with `revision` as the current canvas revision.
- When an edge is dropped, pick the first valid relation from the spec table based on the two endpoint types; if none, `ElMessage.error('This edge is not allowed')` and remove the local edge.
- Dragging is debounced 400ms, merging all current `position`s into one `move_nodes`. When a request returns `Canvas has been updated`, re-`get`.
- On success, only replace the local document via `documentFromCommandResponse`.
- Don't reference `DramaCanvas.vue`.

Import `@vue-flow/core`'s background and controls with the same component names as `DramaCanvas.vue`: `VueFlow`, `Background`, `Controls`.

**Step 4: Manual test**

Start `npm run dev` in `backend-node` and `frontweb`. Open the home page, enter Free Canvas, create one, add a script node, drag it and refresh — the position stays. Change the ratio to `16:9` and refresh — it stays.

**Step 5: Commit**

```bash
git add frontweb/src/api/freeCanvas.js frontweb/src/views/StudioList.vue frontweb/src/views/StudioCanvas.vue frontweb/src/router/index.js frontweb/src/views/FilmList.vue
git commit -m "feat: open a free canvas from the project list"
```

---

### Task 9: Prompt Assembly

**Files:**
- Create: `backend-node/src/services/freeCanvas/prompts.js`
- Test: `backend-node/test/freeCanvas-prompts.test.js`

**Step 1: Write the failing test**

```js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { promptForImage, promptForVideo, spokenText } = require('../src/services/freeCanvas/prompts');

const graph = {
  nodes: [
    { id: 'style_2', type: 'style', data: { text: 'Ink wash' } },
    { id: 'style_1', type: 'style', data: { text: 'Night scene' } },
    { id: 'c', type: 'character', data: { name: 'Alan', prompt: 'Short hair' } },
    { id: 'b', type: 'storyboard', data: { prompt: 'Pushing the door open', duration: 5, dialogue: 'Who is it?' } },
    { id: 'i', type: 'image', data: { prompt: '' } },
    { id: 'v', type: 'video', data: {} },
    { id: 'a', type: 'audio', data: { text: '' } },
  ],
  edges: [
    { source: 'b', target: 'i', relation: 'prompt_for' },
    { source: 'c', target: 'i', relation: 'context_for' },
    { source: 'style_2', target: 'i', relation: 'prompt_for' },
    { source: 'style_1', target: 'i', relation: 'prompt_for' },
    { source: 'i', target: 'v', relation: 'media_input_for' },
    { source: 'b', target: 'a', relation: 'prompt_for' },
  ],
};

describe('free canvas prompts', () => {
  it('joins the storyboard, character, and styles sorted by id', () => {
    const text = promptForImage(graph, 'i');
    assert.match(text, /Pushing the door open/);
    assert.match(text, /Alan/);
    assert.match(text, /Short hair/);
    assert.ok(text.indexOf('Night scene') < text.indexOf('Ink wash'));
    assert.equal(promptForVideo(graph, 'v').duration, 5);
    assert.match(promptForVideo(graph, 'v').prompt, /Night scene/);
    assert.equal(spokenText(graph, 'a'), 'Who is it?');
  });
});
```

The video node has no direct style edge. `promptForVideo` collects styles from the upstream image, or from the upstream storyboard. The test requires the video prompt to also contain "night scene". Implementation: the video first finds the `media_input_for` image, then collects style and storyboard prompts along the image's incoming edges.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-prompts.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

`promptForImage`: use the node's own `prompt` when non-empty, otherwise the upstream `storyboard.prompt`. Append the `name` and `prompt` of all `context_for` incoming edges. Style nodes are sorted by id ascending and joined at the end with Chinese commas.

`promptForVideo` returns `{ prompt, duration, imagePath }`. `duration` uses the video node's own value, otherwise the storyboard's, otherwise 5. `imagePath` takes the upstream image's `local_path` or `image_url`.

`spokenText`: use the audio node's `text` when non-empty, otherwise the upstream storyboard's `dialogue`.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-prompts.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/services/freeCanvas/prompts.js backend-node/test/freeCanvas-prompts.test.js
git commit -m "feat: assemble free canvas prompts from connected nodes"
```

---

### Task 10: Text Runs & Storyboard Splitting

**Files:**
- Create: `backend-node/src/services/freeCanvas/run.js`
- Test: `backend-node/test/freeCanvas-run-text.test.js`

**Step 1: Write the failing test**

Inject `completeText`. Cases:

- No text config: `deps.hasTextModel` returns false. `runNode` on a script with `generate_text` returns `{ ok: false, error: 'Please add the corresponding model in AI Config first' }`, and the graph's node count is unchanged.
- `completeText` returns `'main text'`. The script `text` becomes `main text`, `status` is `succeeded`.
- `split_storyboards`: `completeText` returns a JSON array of 2 `{ action, dialogue, prompt, duration }`. The graph gains 2 storyboards connected to the script.
- When a storyboard already connects to an image, calling `split_storyboards` again fails and the node count is unchanged.
- Returning 31 items fails and the node count is unchanged.
- When `completeText` throws, the node count is unchanged.

`runNode(graph, { node_ids, action, instruction }, deps)`.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-run-text.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

`split_storyboards` only allows script nodes, and there must be no path from that script through a storyboard to an `image` or `video`. More directly: reject when the script already has any storyboard outgoing edge, with error `This script already has storyboards`. The spec says "only allowed when the script has no storyboards yet" and "reject splitting when downstream already has images". Rejecting whenever storyboards exist satisfies both. The test's "already has an image" case includes existing storyboards, so it will be rejected. Don't implement it as "allow overwriting when there are storyboards but no images".

Parse the model output: slice from the first `[` to the last `]`, then `JSON.parse`. Each item only uses `action`, `dialogue`, `prompt`, `duration`. `shot_number` increments from 1. More than 30 items is rejected before writing.

`generate_text` for a script: put `premise`, the existing `text`, and `instruction` into the user prompt. For a storyboard: put the upstream script text and this shot's existing fields in, asking the model to return only JSON `{ action, dialogue, prompt }`.

When no model is configured, don't call `completeText`.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-run-text.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/services/freeCanvas/run.js backend-node/test/freeCanvas-run-text.test.js
git commit -m "feat: write script and storyboard text on the free canvas"
```

---

### Task 11: Confirm Paid Runs First

**Files:**
- Modify: `backend-node/src/services/freeCanvas/run.js`
- Test: `backend-node/test/freeCanvas-run-confirm.test.js`

**Step 1: Write the failing test**

- Two image nodes with `generate_image`: `deps.createImage` is called 0 times, both nodes have `status` `awaiting_confirm`, and the result is `{ ok: true, pending: true }`.
- When an `awaiting_confirm` already exists, calling `generate_video` on a video returns failure `There is still an unconfirmed generation`, and the video node stays `idle`.
- `confirmRun(graph, false)` returns the waiting nodes to `idle`; the error text is fixed by the route as `The user cancelled this generation`. The function returns `{ ok: true, cancelled: true, graph }`.
- `confirmRun(graph, true, deps)` calls `createImage` with `drama_id` `0` and `storyboard_id` `null`. The node `status` is `running` and `data.generation_id` equals the fake service's returned id.
- Video and voiceover likewise don't call `createVideo` or `synthesize` before confirmation.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-run-confirm.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

`PAID` is `generate_image`, `generate_video`, `generate_audio`. When `runNode` sees these actions:

- Reject if the graph already has an `awaiting_confirm`.
- Otherwise mark the target nodes `awaiting_confirm` and record the action in `data.pending_action`. This is a server-side field, not exposed via `update_node`.
- Don't call deps.

`confirmRun`:

- `approved === false`: these nodes return to `idle` and `pending_action` is removed.
- `approved === true`: call deps per action. Images use `prompts.promptForImage` and write it back to `data.prompt`. `createImage`'s parameters are `{ drama_id: 0, storyboard_id: null, prompt, aspect_ratio }`, with the ratio from the caller's canvas ratio. The returned `id` is written to `generation_id`.
- Video calls `createVideo({ drama_id: 0, storyboard_id: null, prompt, duration, aspect_ratio, image_url })`.
- Voiceover calls `synthesize({ text, voice_id, storyboard_id: null })`. The fake service may synchronously return `{ local_path, audio_url }`, in which case mark it `succeeded` directly. Real TTS writes files synchronously, so it can be marked `succeeded` after confirmation. Images and video are async, so they're marked `running` after confirmation.

When the image, video, or voiceover config is missing, the corresponding `deps` `hasImageModel` / `hasVideoModel` / `hasTts` is false, so the whole `runNode` fails without changing the graph. The error text is the same as for text: `Please add the corresponding model in AI Config first`.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-run-confirm.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/services/freeCanvas/run.js backend-node/test/freeCanvas-run-confirm.test.js
git commit -m "feat: confirm paid free canvas runs before calling providers"
```

---

### Task 12: Wire Runs to Existing Services

**Files:**
- Modify: `backend-node/src/routes/videos.js` (extract the create body into `videoService.createGeneration(db, log, body)`; the route calls it instead)
- Modify: `backend-node/src/services/videoService.js`
- Modify: `backend-node/src/routes/freeCanvas.js`
- Modify: `backend-node/src/routes/index.js`(`POST /free-canvases/:id/confirm-run`)
- Test: `backend-node/test/freeCanvas-run-route.test.js`

**Step 1: Write the failing test**

The route test injects fake `createImage`, `createVideo`, `synthesize`. First `run_node` two images and assert `image_generations` doesn't grow (the fake service doesn't insert rows; assert the fake function is called 0 times and the response has `pending: true`). Then `confirm-run` with `{ approved: true }` and assert the fake function was called with `drama_id === 0`.

Also test `compose_video`: two video nodes both have `local_path`; `mergeVideos` is called after sorting by shot number. When one video lacks `local_path`, the compose node's `status === 'failed'`, its `error` contains the shot number, and `mergeVideos` is not called. When `hasFfmpeg: false`, the `error` contains `ffmpeg`.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-run-route.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

`videoService.createGeneration` is the insert and `setImmediate(processVideoGeneration)` currently in `routes/videos.js`'s `create`. The route `create` changes to call it and then `response.created`. Free canvas confirmation calls it directly, not over HTTP. Pass `drama_id` 0, `aspect_ratio` as the canvas ratio, `image_url` as the upstream image address. The existing insert already allows these two ids to be empty — no new table.

Image confirmation calls `imageService.create(db, log, { drama_id: 0, storyboard_id: null, prompt, aspect_ratio })`.

Voiceover confirmation calls `ttsService.synthesize`. When there's no `voice_id`, don't pass one — let it use the configured default voice.

Composition: collect videos pointing at the node via `composition_input_for`, sorted by the upstream storyboard's `shot_number` ascending, ties by edge order in the array. When calling `videoMergeService.create`, `drama_id` and `episode_id` are 0, `scenes` is `[{ video_url: local_path, duration }]`, then `processVideoMerge`. Don't actually run ffmpeg in tests. `deps.mergeVideos` wraps these two steps and tests replace it.

The command entry `run_node`: call `runNode` before `apply`. If `pending`, save with `saveDocument` and return `{ pending: true, revision, nodeIds, summary }`. Text runs are also saved on success. `summary` example: `Will generate images for 2 nodes`.

`confirm-run` body `{ approved: true|false }`. On rejection, save the idle graph and set the response's `agent_message` to `The user cancelled this generation`. The frontend shows this in the chat. This task may only return JSON; chat display goes in Task 14.

Task-completion write-back: add `noteFreeCanvasResult(db, { generation_id, kind, url, local_path, error })`. It finds the node by `data.generation_id` across all canvas documents. Once found, loop up to 5 times: read the revision, change the node's `status`, `error`, and addresses, then `saveColumns`. Retry when `changes !== 1`. Add one call each to the existing image and video completion callbacks. Test by calling `noteFreeCanvasResult` while concurrently calling `saveDocument` once with a stale revision, and assert the address is still on the node at the end. This test goes in `test/freeCanvas-complete.test.js` and can be committed with this task.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-run-route.test.js test/freeCanvas-complete.test.js`

Expected: PASS. Then run `node --test test/freeCanvas-*.test.js` — all PASS.

**Step 5: Commit**

```bash
git add backend-node/src/services/videoService.js backend-node/src/routes/videos.js backend-node/src/services/freeCanvas/run.js backend-node/src/routes/freeCanvas.js backend-node/src/routes/index.js backend-node/test/freeCanvas-run-route.test.js backend-node/test/freeCanvas-complete.test.js
git commit -m "feat: run free canvas image video audio and compose jobs"
```

---

### Task 13: The Canvas Agent Only Gets Canvas Tools

**Files:**
- Create: `backend-node/src/mastra/canvasAgent.mjs`
- Create: `backend-node/src/routes/freeCanvasAgent.js`
- Modify: `backend-node/src/routes/index.js`
- Test: `backend-node/test/freeCanvas-agent.test.js`

**Step 1: Write the failing test**

Don't load a real model. Exporting pure functions `canvasToolNames(tools)` and `dramaToolNames` for comparison is unnecessary. Test the `toolIds` constant exported by `canvasAgent.mjs`:

```js
const { CANVAS_TOOL_IDS } = await import('../src/mastra/canvasAgent.mjs');
assert.deepEqual(CANVAS_TOOL_IDS, [
  'get_canvas', 'get_node', 'apply_ops', 'add_next_node', 'update_node',
  'delete_edges', 'move_nodes', 'layout_nodes', 'group_nodes', 'select_nodes',
  'update_canvas', 'delete_nodes', 'run_node',
]);
```

Then assert from `backend-node/src/mastra/index.mjs` that `buildTools`' keys don't include `apply_ops`. If `buildTools` isn't exported, reading the source isn't practical. Export `dramaToolIds()` from `index.mjs` and test:

```js
const { dramaToolIds } = await import('../src/mastra/index.mjs');
assert.equal(dramaToolIds().includes('apply_ops'), false);
assert.equal(dramaToolIds().includes('get_current_project'), true);
```

The `delete_nodes` tool definition carries `requireApproval: true`. The test checks `canvasAgent.deleteNodesNeedsApproval === true`.

Canvas id: `execute` uses `requestContext.get('canvasId')` and ignores `canvasId` in model parameters. Test with a fake db and by directly calling the exported `executeApplyOps({ requestContext, input })`. Input `{ canvasId: 999, ops }` still edits the canvas in context.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-agent.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

`canvasAgent.mjs` follows `index.mjs`'s `createTool` style. Each tool's `execute` calls a `freeCanvas` command or `runNode`, taking the canvas id only from `requestContext`. `delete_nodes` sets `requireApproval: true`; `execute` is only called in the resume run after approval, when Mastra has already passed `approved`, and the command passes `approved: true`.

`streamCanvasChat({ canvasId, message, writeEvent })` uses thread `studio-${canvasId}`. The model uses the existing `resolveTextModel`. The system prompt states: only change the canvas via tools; image, video, and voiceover generation must wait for user approval; don't say you've already made the change unless the tool receipt has `ok === true`; cannot materialize a project.

If `initCanvasAgent` fails, only the canvas assistant is marked not ready — it doesn't affect the drama assistant's `isAgentReady()`. When the canvas route sees it not ready, it returns 503 with body `Assistant not ready`.

`freeCanvasAgent.js` copies `agent.js`'s SSE style. `POST /free-canvas-agent/chat` body `{ message, canvasId }`. `POST /free-canvas-agent/approve` and `decline` only handle pending node-deletion approvals, verifying the run's thread belongs to `studio-<canvasId>`. When a `select_nodes` tool result carries `select`, `writeEvent({ type: 'select', nodeIds })`.

`index.mjs` only adds `export function dramaToolIds()` — don't stuff canvas tools into `buildTools`.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-agent.test.js test/agent-tools.test.js`

Expected: PASS. The drama assistant's existing tests still pass.

**Step 5: Commit**

```bash
git add backend-node/src/mastra/canvasAgent.mjs backend-node/src/mastra/index.mjs backend-node/src/routes/freeCanvasAgent.js backend-node/src/routes/index.js backend-node/test/freeCanvas-agent.test.js
git commit -m "feat: add a canvas agent that cannot edit dramas"
```

---

### Task 14: Chat & Confirmation Cards on the Canvas Page

**Files:**
- Create: `frontweb/src/components/studio/StudioChat.vue`
- Modify: `frontweb/src/views/StudioCanvas.vue`
- Modify: `frontweb/src/api/freeCanvas.js`

**Step 1: Don't add a browser test framework**

Chat event parsing reuses `parseSseBlock`. To test "a select event yields nodeIds", add `selectIdsFromEvent(event)` in `freeCanvasReceipt.js` and assert in `frontweb/test/freeCanvasReceipt.test.js` that `{ type: 'select', nodeIds: ['a'] }` yields `['a']` and other events yield an empty array. Write this failing test first.

**Step 2: Run test to verify it fails**

Run: `cd frontweb && node --test test/freeCanvasReceipt.test.js`

Expected: FAIL — `selectIdsFromEvent` is not a function.

**Step 3: Write minimal implementation**

`StudioChat.vue` sits on the right of the canvas, 360px wide. Enter in the input sends. It requests `streamAgent('/free-canvas-agent/chat', { message, canvasId }, onEvent)`, reusing `streamAgent` already exported from `frontweb/src/api/agent.js`. If it isn't exported, export it from that file — don't copy a second SSE reader.

`onEvent`:

- `text-delta` appends to the current bubble.
- `tool-result` with `pending === true`, or a local node becoming `awaiting_confirm`, shows one card: "Will generate images/videos/voiceovers for N nodes" with Allow and Reject. Allow calls `POST /free-canvases/:id/confirm-run`. Reject calls the same with `approved: false` and appends the returned `agent_message` to the chat.
- `tool-call-approval` reuses `AgentDrawer.vue`'s Allow/Reject, with requests changed to `/free-canvas-agent/approve` and `decline`, body carrying `canvasId` instead of `dramaId`.
- `select` calls the parent component's `setSelection`.
- When `error`'s message is `Assistant not ready`, the input is disabled with the hint "Assistant not ready". Node buttons still work.

When the page opens, if `get` returns nodes already `awaiting_confirm`, show the same card immediately.

After each command or confirmation returns, update the graph with `documentFromCommandResponse`. Don't write assistant text into nodes.

**Step 4: Run test to verify it passes**

Run: `cd frontweb && node --test test/freeCanvasReceipt.test.js`

Expected: PASS

Manual test: with the assistant unconfigured, the page can still add nodes. After configuring a text model, say "write a two-shot script and split it into two shots" — the canvas shows a script and two storyboards. Then say "generate images for both shots" — one confirmation card appears; clicking Reject creates no new image generation record.

**Step 5: Commit**

```bash
git add frontweb/src/components/studio/StudioChat.vue frontweb/src/views/StudioCanvas.vue frontweb/src/api/freeCanvas.js frontweb/src/api/agent.js frontweb/src/utils/freeCanvasReceipt.js frontweb/test/freeCanvasReceipt.test.js
git commit -m "feat: chat with the free canvas and confirm paid runs"
```

---

### Task 15: Materialization Preview Counts

**Files:**
- Create: `frontweb/src/utils/freeCanvasSummary.js`
- Create: `backend-node/src/services/freeCanvas/materialize.js` (this task only holds `reachableChain` and `previewCounts`)
- Test: `frontweb/test/freeCanvasSummary.test.js`
- Test: `backend-node/test/freeCanvas-preview.test.js`

**Step 1: Write the failing test**

Backend: one script connected to two storyboards, only the first shot having an image `local_path`. `previewCounts` yields `{ characters: 0, scenes: 0, props: 0, storyboards: 2, images: 1, videos: 0, audios: 0, compose: false }`. Another unconnected character isn't counted. With no script, all storyboards on the canvas count and `scriptText` is `''`.

Frontend `summarizePreview(preview)` turns that object into confirm-dialog rows: `2 storyboards`, `1 usable image`. `removedLabels(preview.removed)` returns an empty array when `removed` is empty.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-preview.test.js`

Then: `cd frontweb && node --test test/freeCanvasSummary.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

`reachableChain(graph, scriptNodeId)`: walk from the script along outgoing edges. When `scriptNodeId` is empty and there is more than 1 script node, return `{ ok: false, error: 'Please choose a script' }`. With 0 scripts, collect all `storyboard`s. With 1 script, use it.

`previewCounts` counts by type within the reachable set. Images, videos, and voiceovers only count as usable when they have a `local_path` or url and `status !== 'failed'`. A compose node with `local_path` means `compose: true`.

**Step 4: Run test to verify it passes**

Tests pass on both sides.

**Step 5: Commit**

```bash
git add backend-node/src/services/freeCanvas/materialize.js backend-node/test/freeCanvas-preview.test.js frontweb/src/utils/freeCanvasSummary.js frontweb/test/freeCanvasSummary.test.js
git commit -m "feat: preview what a free canvas will write into a drama"
```

---

### Task 16: Materialization Transaction

**Files:**
- Modify: `backend-node/src/services/freeCanvas/materialize.js`
- Modify: `backend-node/src/routes/freeCanvas.js`
- Test: `backend-node/test/freeCanvas-materialize.test.js`
- The test DB table structure copies `backend-node/test/helpers/agentTestDb.js`, plus the columns materialization writes in `image_generations`, `video_generations`, `video_merges`, and `free_canvases`.

**Step 1: Write the failing test**

Prepare a canvas: script, character, scene, prop, two shots, the first shot having `generation_id` and `local_path`. The fake `copyFile` records the source path and succeeds.

Assert on the first `materialize`:

- 1 new drama and 1 episode, with `script_content` equal to the script text.
- 1 row each for character, scene, and prop, with image addresses as the copied drama-directory paths, not the canvas's original paths.
- 2 storyboards. The first shot's `image_prompt` has a value, and `image_generations.drama_id` and `storyboard_id` are updated. The second shot has no image address.
- The canvas's `materialized_drama_id` and the nodes' `bound_id` are written.
- Character table inserts must not call `saveCharacters`. Since tests can't spy on an unexported function, assert that another pre-inserted character not part of this run is still there.

Second time: change the first shot's `action` to `turn back`, remove the second shot node, and don't pass `delete_bound_ids`. Assert the first shot's action is updated, the second shot's row remains, and the drama id is unchanged.

After passing the second shot's `bound_id`, that storyboard's `deleted_at` is non-empty.

Failure: `copyFile` throws for the first shot. Assert the storyboard row exists, `image_url` is empty, the result's `missing` contains that shot number, and the drama is still created. This is the spec's "copy failure only skips the file". Also test transaction failure: make the step after inserting storyboards throw (inject `failAfter: 'episode'` into `materialize`). Assert `dramas` has 0 rows and the canvas's `materialized_drama_id` is still empty.

**Step 2: Run test to verify it fails**

Run: `cd backend-node && node --test test/freeCanvas-materialize.test.js`

Expected: FAIL

**Step 3: Write minimal implementation**

`materialize(db, log, canvasId, { script_node_id, delete_bound_ids, copyFile, dramaDir })` is wrapped in `db.transaction`.

First time:

- `dramaService.createDrama`'s title uses the canvas title, `metadata.aspect_ratio` the canvas ratio, `style` the reachable style nodes sorted by id ascending, comma-joined.
- Insert one episode, or call a single-row insert that won't soft-delete other episodes. Fields: `episode_number = 1`, `title` from the script title, `script_content` from the main text.
- Character insert columns match the single `INSERT INTO characters` in `dramaService.js`: only name, `appearance` (node prompt), and image address. Don't call `saveCharacters`.
- Scenes use `sceneService.createScene`. Props use the existing single-row creation in `propService`. If that function would write another drama's data, use the same single-row `INSERT` instead.
- Storyboards use `storyboardService.createStoryboard`. `scene_id` uses the `bound_id` of the scene node connected to that shot. The character list holds the new ids of the shot's `context_for` characters.
- Copy files to `dramaDir` with target name `<nodeId>-<basename>`. Only write the address into the storyboard and generation records after a successful copy. Update `image_generations`' `drama_id` and `storyboard_id`. Same for the video table. Voiceover writes the storyboard's `audio_local_path`. Composition inserts into `video_merges` with `merged_url` pointing at the copied file and `status` `completed`, without calling ffmpeg.
- Nodes write `data.bound_id`. The canvas writes `materialized_drama_id`. Both steps happen at the end of the same transaction.

Materializing again: `UPDATE` by `bound_id`, without `saveEpisodes`. Storyboards, characters, scenes, and props in `delete_bound_ids` get soft-deleted (`deleted_at`). Rows not in the list and no longer on the canvas stay untouched.

`failAfter: 'episode'` is only injected in tests, never in production. Implementation: after inserting the episode, if `deps.failAfter === 'episode'` then `throw`. The transaction rolls back.

Route `POST /free-canvases/:id/materialize`. Also provide `POST /free-canvases/:id/materialize-preview`, which only returns counts, script options, and `removed`. `removed`'s algorithm: previously materialized `bound_id`s not in this run's reachable nodes. The preview reads the ids in the drama tables that aren't soft-deleted yet, so already-deleted ones aren't listed again.

**Step 4: Run test to verify it passes**

Run: `cd backend-node && node --test test/freeCanvas-materialize.test.js test/freeCanvas-preview.test.js`

Expected: PASS

**Step 5: Commit**

```bash
git add backend-node/src/services/freeCanvas/materialize.js backend-node/src/routes/freeCanvas.js backend-node/test/freeCanvas-materialize.test.js
git commit -m "feat: materialize a free canvas chain into one drama"
```

---

### Task 17: Materialize Button

**Files:**
- Modify: `frontweb/src/views/StudioCanvas.vue`
- Modify: `frontweb/src/api/freeCanvas.js`

**Step 1: The frontend count tests are already in Task 15**

No repeats. This step wires the preview into the dialog.

**Step 2: No new failing unit tests**

**Step 3: Write the implementation**

Top-bar button "Materialize Project". Clicking first requests `materialize-preview`. With multiple scripts, use an `el-select` to choose, then re-request the preview. The confirm dialog lists counts via `summarizePreview`, with one unchecked-by-default checkbox per `removed` item. On confirm, send the checked `bound_id`s and `script_node_id` to `materialize`.

On success, `ElMessage.success` plus an "Open Project" button with `router.push('/film/' + dramaId)`. The dialog shows the `missing` text, e.g. `Shot 2's image failed to copy`.

On failure, show the API's Chinese `error.message`, don't close the canvas or change the local document, and re-`get` once.

**Step 4: Manual test**

Build a canvas with a script, one shot, and one confirmed generated image. After materializing, open `/film/:id` and see the episode 1 script and this shot. Go back to the free canvas, change the action, materialize again — the action in the list changes and the drama doesn't become two. When the "Delete" checkbox is unchecked, a shot removed from the canvas still remains in the list.

**Step 5: Commit**

```bash
git add frontweb/src/views/StudioCanvas.vue frontweb/src/api/freeCanvas.js
git commit -m "feat: materialize a free canvas from the studio toolbar"
```

---

### Task 18: Full Regression

**Step 1: Run backend tests**

Run: `cd backend-node && node --test test/freeCanvas-*.test.js test/agent-tools.test.js test/agent-routes.test.js`

Expected: PASS

**Step 2: Run frontend tests**

Run: `cd frontweb && node --test test/freeCanvasReceipt.test.js test/freeCanvasSummary.test.js test/agentStream.test.js`

Expected: PASS

**Step 3: Manually test the whole chain**

1. Enter Free Canvas from the home page without opening any existing project.
2. Have the assistant write a script and split it into two shots.
3. Click Reject on image generation; the `image_generations` table doesn't grow.
4. Generate images again and allow — the node runs, and after completion the image appears on the node. It stays after refresh.
5. Generate video, voiceover, and composition. Without ffmpeg, the compose node shows ffmpeg is missing and the other nodes remain.
6. Materialize and open list mode. The old canvas `/film/:id/canvas` is still this drama's structure view.
7. Open another pre-existing drama — its drama assistant chat has no canvas commands.

**Step 4: Commit**

Only commit documentation or test fixes, with message `test: cover the free canvas chain`. Don't make an empty commit when there's nothing to change.
