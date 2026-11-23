const response = require('../response');

function writeSse(res, event) {
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function beginSse(res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
}

let runtimeModule;

function loadRuntime() {
  if (!runtimeModule) {
    runtimeModule = import('../mastra/index.mjs').catch((err) => {
      console.warn('agent runtime unavailable', err.message);
      return null;
    });
  }
  return runtimeModule;
}

function defaultRuntime() {
  return {
    isAgentReady() {
      return loadRuntime().then((mod) => (mod && mod.isAgentReady ? mod.isAgentReady() : false));
    },
    streamChat(args) {
      return loadRuntime().then((mod) => mod.streamChat(args));
    },
    resumeApproval(args) {
      return loadRuntime().then((mod) => mod.resumeApproval(args));
    },
    getHistory(dramaId) {
      return loadRuntime().then((mod) => mod.getHistory(dramaId));
    },
  };
}

function createAgentHandlers(db, log, runtime) {
  const api = runtime || defaultRuntime();

  async function chat(req, res) {
    if (!(await api.isAgentReady())) return response.serviceUnavailable(res, 'Assistant is not ready');
    const { validateChatBody } = await import('../mastra/context.mjs');
    const parsed = validateChatBody(db, req.body || {});
    if (!parsed.ok) return response.badRequest(res, parsed.message);
    const { resolveTextModel } = await import('../mastra/model.mjs');
    const model = resolveTextModel(db);
    if (!model.ok) return response.badRequest(res, model.error);
    beginSse(res);
    try {
      await api.streamChat({
        dramaId: parsed.dramaId,
        episodeId: parsed.episodeId,
        message: req.body.message,
        writeEvent(event) { writeSse(res, event); },
      });
    } catch (err) {
      writeSse(res, { type: 'error', message: err.message || 'Chat failed' });
    }
    if (!res.writableEnded) res.end();
  }

  async function decide(req, res, approved) {
    if (!(await api.isAgentReady())) return response.serviceUnavailable(res, 'Assistant is not ready');
    const body = req.body || {};
    const dramaId = Number(body.dramaId);
    // Resume must carry the episode the user currently has selected, otherwise the tool calls in the round after approval lose the episode scope
    const { resolveChatEpisode } = await import('../mastra/context.mjs');
    const episode = resolveChatEpisode(db, dramaId, body.episodeId);
    if (!episode.ok) return response.badRequest(res, episode.message);
    const history = await api.getHistory(dramaId);
    const pending = history && Array.isArray(history.pendingApprovals) ? history.pendingApprovals : [];
    const owned = pending.some((item) => item.runId === body.runId && item.toolCallId === body.toolCallId);
    if (!owned) return response.notFound(res, 'Confirmation not found');
    beginSse(res);
    try {
      await api.resumeApproval({
        dramaId,
        episodeId: episode.episodeId,
        runId: body.runId,
        toolCallId: body.toolCallId,
        approved,
        writeEvent(event) { writeSse(res, event); },
      });
    } catch (err) {
      writeSse(res, { type: 'error', message: err.message || 'Confirmation failed' });
    }
    if (!res.writableEnded) res.end();
  }

  async function history(req, res) {
    if (!(await api.isAgentReady())) return response.serviceUnavailable(res, 'Assistant is not ready');
    const data = await api.getHistory(Number(req.query.dramaId));
    response.success(res, data);
  }

  return {
    chat,
    approve: (req, res) => decide(req, res, true),
    decline: (req, res) => decide(req, res, false),
    history,
  };
}

module.exports = { createAgentHandlers };
