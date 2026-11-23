// Stub implementations matching the Go routes one-to-one, so the frontend can switch over in one step; they can be replaced with real logic gradually
const response = require('../response');
const taskService = require('../services/taskService');
const episodeStoryboardService = require('../services/episodeStoryboardService');

function stubSuccess(res, data = {}) {
  response.success(res, data);
}
function stubCreated(res, data = {}) {
  response.created(res, data);
}

module.exports = function stubRoutes(db, cfg, log) {
  return {
    // POST /generation/characters
    generationCharacters: (req, res) => {
      const body = req.body || {};
      const task = taskService.createTask(db, log, 'character_generation', body.drama_id || '');
      setTimeout(() => taskService.updateTaskResult(db, task.id, { characters: [], count: 0 }), 100);
      response.success(res, { task_id: task.id, status: 'pending' });
    },

    // character-library
    characterLibraryList: (req, res) => stubSuccess(res, []),
    characterLibraryCreate: (req, res) => stubCreated(res, { id: 0, name: '', image_url: '', ...req.body }),
    characterLibraryGet: (req, res) => stubSuccess(res, { id: req.params.id, name: '', image_url: '' }),
    characterLibraryDelete: (req, res) => response.success(res, { message: 'Deleted successfully' }),

    // characters
    characterUpdate: (req, res) => response.success(res, { message: 'Saved successfully' }),
    characterDelete: (req, res) => response.success(res, { message: 'Deleted successfully' }),
    characterBatchGenerateImages: (req, res) => {
      const task = taskService.createTask(db, log, 'batch_character_image', '');
      setTimeout(() => taskService.updateTaskResult(db, task.id, {}), 100);
      response.success(res, { task_id: task.id });
    },
    characterGenerateImage: (req, res) => {
      const task = taskService.createTask(db, log, 'character_image', req.params.id);
      setTimeout(() => taskService.updateTaskResult(db, task.id, {}), 100);
      response.success(res, { task_id: task.id });
    },
    characterUploadImage: (req, res) => response.success(res, { message: 'Uploaded successfully' }),
    characterPutImage: (req, res) => response.success(res, { message: 'Saved successfully' }),
    characterImageFromLibrary: (req, res) => response.success(res, { message: 'Applied successfully' }),
    characterAddToLibrary: (req, res) => response.success(res, { message: 'Added to the character library' }),

    // upload
    uploadImage: (req, res) => response.success(res, { url: '', path: '' }),

    // episodes (finalize and download are already implemented in drama)
    episodeStoryboardsGenerate: (req, res) => {
      const taskId = episodeStoryboardService.generateStoryboard(
        db,
        log,
        req.params.episode_id,
        req.query.model,
        req.query.style
      );
      response.success(res, { task_id: taskId, status: 'pending', message: 'Storyboard generation task created, processing in the background...' });
    },
    episodeStoryboardsGet: (req, res) => {
      const list = episodeStoryboardService.getStoryboardsForEpisode(db, req.params.episode_id);
      response.success(res, list);
    },
    episodeCharactersExtract: (req, res) => {
      const task = taskService.createTask(db, log, 'character_extraction', req.params.episode_id);
      setTimeout(() => taskService.updateTaskResult(db, task.id, { characters: [], count: 0 }), 100);
      response.success(res, { task_id: task.id });
    },

    // scenes
    sceneUpdate: (req, res) => response.success(res, { message: 'Saved successfully' }),
    sceneUpdatePrompt: (req, res) => response.success(res, { message: 'Saved successfully' }),
    sceneDelete: (req, res) => response.success(res, { message: 'Deleted successfully' }),
    sceneGenerateImage: (req, res) => response.success(res, { task_id: '', image_url: '' }),
    sceneCreate: (req, res) => stubCreated(res, { id: 0, ...req.body }),

    // images
    imageList: (req, res) => response.success(res, []),
    imageCreate: (req, res) => {
      const task = taskService.createTask(db, log, 'image_generation', '');
      setTimeout(() => taskService.updateTaskResult(db, task.id, { id: 0, status: 'pending' }), 100);
      response.created(res, { id: 0, task_id: task.id, status: 'pending' });
    },
    imageGet: (req, res) => response.notFound(res, 'Record does not exist'),
    imageDelete: (req, res) => response.success(res, { message: 'Deleted successfully' }),
    imageScene: (req, res) => response.success(res, []),
    imageUpload: (req, res) => response.created(res, { id: 0, image_url: '' }),
    imageEpisodeBackgrounds: (req, res) => response.success(res, []),
    imageEpisodeBackgroundsExtract: (req, res) => {
      try {
        const task = taskService.createTask(db, log, 'background_extraction', req.params.episode_id);
        const taskId = task && task.id ? task.id : '';
        setTimeout(() => {
          try { taskService.updateTaskResult(db, taskId, { backgrounds: [] }); } catch (_) {}
        }, 100);
        if (!res.headersSent) {
          response.success(res, { task_id: taskId, status: 'pending', message: 'Scene extraction task created, processing in the background...' });
        }
      } catch (err) {
        log.errorw('backgrounds/extract failed', { error: err.message });
        if (!res.headersSent) response.internalError(res, err.message || 'Failed to create the task');
      }
    },
    imageEpisodeBatch: (req, res) => response.success(res, []),

    // videos
    videoList: (req, res) => response.success(res, []),
    videoCreate: (req, res) => {
      const task = taskService.createTask(db, log, 'video_generation', '');
      setTimeout(() => taskService.updateTaskResult(db, task.id, { id: 0, status: 'pending' }), 100);
      response.created(res, { id: 0, task_id: task.id, status: 'pending' });
    },
    videoGet: (req, res) => response.notFound(res, 'Record does not exist'),
    videoDelete: (req, res) => response.success(res, { message: 'Deleted successfully' }),
    videoFromImage: (req, res) => {
      const task = taskService.createTask(db, log, 'video_generation', '');
      response.success(res, { task_id: task.id });
    },
    videoEpisodeBatch: (req, res) => response.success(res, []),

    // video-merges
    videoMergeList: (req, res) => response.success(res, []),
    videoMergeCreate: (req, res) => {
      const task = taskService.createTask(db, log, 'video_merge', req.body?.episode_id || '');
      response.success(res, { merge_id: 0, task_id: task.id });
    },
    videoMergeGet: (req, res) => response.notFound(res, 'Record does not exist'),
    videoMergeDelete: (req, res) => response.success(res, { message: 'Deleted successfully' }),

    // assets
    assetList: (req, res) => response.success(res, []),
    assetCreate: (req, res) => stubCreated(res, { id: 0 }),
    assetGet: (req, res) => response.notFound(res, 'Resource does not exist'),
    assetUpdate: (req, res) => response.success(res, { message: 'Saved successfully' }),
    assetDelete: (req, res) => response.success(res, { message: 'Deleted successfully' }),
    assetImportImage: (req, res) => stubCreated(res, { id: 0 }),
    assetImportVideo: (req, res) => stubCreated(res, { id: 0 }),

    // storyboards (episode generate is above; create/update/delete/frame-prompt)
    storyboardCreate: (req, res) => stubCreated(res, { id: 0, ...req.body }),
    storyboardUpdate: (req, res) => response.success(res, { message: 'Saved successfully' }),
    storyboardDelete: (req, res) => response.success(res, { message: 'Deleted successfully' }),
    storyboardFramePrompt: (req, res) => {
      const task = taskService.createTask(db, log, 'frame_prompt_generation', req.params.id);
      response.success(res, task.id);
    },
    storyboardFramePromptsGet: (req, res) => response.success(res, []),

    // audio
    audioExtract: (req, res) => response.success(res, { url: '' }),
    audioExtractBatch: (req, res) => response.success(res, []),
  };
};
