const response = require('../response');
const sceneService = require('../services/sceneService');
const sceneLibraryService = require('../services/sceneLibraryService');
const imageService = require('../services/imageService');

function routes(db, log, cfg) {
  return {
    getOne: (req, res) => {
      try {
        const scene = sceneService.getSceneById(db, Number(req.params.scene_id));
        if (!scene) return response.notFound(res, 'Scene does not exist');
        response.success(res, { scene });
      } catch (err) {
        log.error('scenes getOne', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    generatePrompt: async (req, res) => {
      try {
        const body = req.body || {};
        // mode: 'single' generates a single-image prompt (polished_prompt_single); the default is the four-panel grid (polished_prompt)
        const single = String(body.mode || '').trim().toLowerCase() === 'single';
        const out = single
          ? await sceneService.generateSceneSinglePromptOnly(
              db, log, cfg, req.params.scene_id, body.model || undefined, body.style || undefined
            )
          : await sceneService.generateScenePromptOnly(
              db, log, cfg, req.params.scene_id, body.model || undefined, body.style || undefined
            );
        if (!out.ok) {
          if (out.error === 'scene not found') return response.notFound(res, 'Scene does not exist');
          return response.badRequest(res, out.error);
        }
        if (single) {
          return response.success(res, { message: 'Single-image prompt generated', polished_prompt_single: out.polished_prompt_single });
        }
        response.success(res, { message: 'Prompt generated', polished_prompt: out.polished_prompt });
      } catch (err) {
        log.error('scenes generatePrompt', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    extractFromImage: async (req, res) => {
      try {
        const out = await sceneService.extractSceneFromImage(db, log, cfg, req.params.scene_id);
        if (!out.ok) {
          if (out.error === 'scene not found') return response.notFound(res, 'Scene does not exist');
          return response.badRequest(res, out.error);
        }
        response.success(res, { message: 'Scene description extracted', prompt: out.prompt });
      } catch (err) {
        log.error('scenes extract-from-image', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    update: (req, res) => {
      try {
        const out = sceneService.updateScene(db, log, req.params.scene_id, req.body || {});
        if (!out.ok) return response.notFound(res, 'Scene does not exist');
        response.success(res, { message: 'Saved successfully' });
      } catch (err) {
        log.error('scenes update', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    updatePrompt: (req, res) => {
      try {
        const out = sceneService.updateScenePrompt(db, log, req.params.scene_id, req.body || {});
        if (!out.ok) return response.notFound(res, 'Scene does not exist');
        response.success(res, { message: 'Scene prompt updated' });
      } catch (err) {
        log.error('scenes updatePrompt', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    delete: (req, res) => {
      try {
        const out = sceneService.deleteScene(db, log, req.params.scene_id);
        if (!out.ok) return response.notFound(res, 'Scene does not exist');
        response.success(res, { message: 'Scene deleted' });
      } catch (err) {
        log.error('scenes delete', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    create: (req, res) => {
      try {
        const body = req.body || {};
        const dramaId = body.drama_id;
        if (dramaId == null) return response.badRequest(res, 'Missing drama_id');
        const scene = sceneService.createScene(db, log, dramaId, body);
        response.created(res, scene);
      } catch (err) {
        log.error('scenes create', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    generateImage: async (req, res) => {
      try {
        const body = req.body || {};
        const sceneId = body.scene_id != null ? Number(body.scene_id) : null;
        if (sceneId == null) return response.badRequest(res, 'Missing scene_id');
        const modelName = body.model || undefined;
        const style = body.style || undefined;
        // use_quad_grid: passed explicitly by the frontend scene checkbox. Checked means four views, unchecked means a single image;
        // Legacy callers that do not pass this field (canvas, old detail pages) keep the four-view behaviour
        const useQuadGrid = body.use_quad_grid == null
          ? true
          : (body.use_quad_grid === true || body.use_quad_grid === 1 || body.use_quad_grid === 'true');
        const out = useQuadGrid
          ? await sceneService.generateSceneFourViewImage(db, log, cfg, sceneId, modelName, style)
          : await sceneService.generateSceneSingleImage(db, log, cfg, sceneId, modelName, style);
        if (!out.ok) {
          if (out.error === 'scene not found') return response.notFound(res, 'Scene does not exist');
          if (out.error === 'unauthorized') return response.notFound(res, 'Episode does not exist or no permission');
          return response.badRequest(res, out.error);
        }
        response.success(res, {
          message: useQuadGrid ? 'Scene four-view generation task submitted' : 'Scene single-image generation task submitted',
          image_generation: out.image_generation,
        });
      } catch (err) {
        log.error('scenes generateImage', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    addToLibrary: (req, res) => {
      try {
        const out = sceneLibraryService.addSceneToLibrary(db, log, req.params.scene_id);
        if (!out.ok) {
          if (out.error === 'scene not found') return response.notFound(res, 'Scene does not exist');
          if (out.error === 'unauthorized') return response.forbidden(res, 'No permission');
          return response.badRequest(res, out.error);
        }
        response.success(res, { message: 'Added to the scene library of this drama', item: out.item });
      } catch (err) {
        log.error('scenes add-to-library', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    addToMaterialLibrary: (req, res) => {
      try {
        const out = sceneLibraryService.addSceneToMaterialLibrary(db, log, req.params.scene_id);
        if (!out.ok) {
          if (out.error === 'scene not found') return response.notFound(res, 'Scene does not exist');
          return response.badRequest(res, out.error);
        }
        response.success(res, { message: 'Added to the global asset library', item: out.item });
      } catch (err) {
        log.error('scenes add-to-material-library', { error: err.message });
        response.internalError(res, err.message);
      }
    },
    generateFourViewImage: async (req, res) => {
      try {
        const body = req.body || {};
        const modelName = body.model_name || body.model || undefined;
        const style = body.style || undefined;
        const out = await sceneService.generateSceneFourViewImage(db, log, cfg, req.params.scene_id, modelName, style);
        if (!out.ok) {
          if (out.error === 'scene not found') return response.notFound(res, 'Scene does not exist');
          if (out.error === 'unauthorized') return response.notFound(res, 'Episode does not exist or no permission');
          return response.badRequest(res, out.error);
        }
        response.success(res, { message: 'Scene four-view generation task submitted', image_generation: out.image_generation });
      } catch (err) {
        log.error('scenes generate-four-view-image', { error: err.message });
        response.internalError(res, err.message);
      }
    },
  };
}

module.exports = routes;
