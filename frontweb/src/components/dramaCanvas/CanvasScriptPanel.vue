<template>
  <div
    class="canvas-node-panel script-panel nodrag nopan nowheel"
    @pointerdown.stop
    @mousedown.stop
    @click.stop
    @mouseup.stop
    @wheel.stop
  >
    <div class="panel-head">
      <span>Script · Ep. {{ episode?.episode_number ?? '?' }}</span>
      <div class="head-right">
        <span v-if="busyLabel" class="busy-tag">{{ busyLabel }}</span>
        <el-button link size="small" @click.stop="closePanel">Collapse</el-button>
      </div>
    </div>

    <p class="flow-hint">Starting point: write the script → extract characters/scenes/props → AI-generate storyboards → generate images/videos</p>

    <el-form label-position="left" label-width="44px" size="small" class="compact-form">
      <el-form-item label="Episode title">
        <el-input v-model="form.title" placeholder="Ep. N" />
      </el-form-item>
      <el-form-item label="Script">
        <el-input
          v-model="form.scriptContent"
          type="textarea"
          :rows="6"
          resize="vertical"
          placeholder="Paste or write this episode's script here…"
          class="script-textarea"
        />
      </el-form-item>
    </el-form>

    <div class="stats-row">
      <span>Assets: {{ charCount }} characters · {{ sceneCount }} scenes · {{ propCount }} props</span>
      <span class="len">{{ scriptLen }} chars</span>
    </div>

    <div class="panel-actions">
      <el-button size="small" type="primary" :loading="saving" @click.stop="onSave">Save script</el-button>
      <el-button size="small" :loading="extracting" @click.stop="onExtractChars">Extract characters</el-button>
      <el-button size="small" :loading="extracting" @click.stop="onExtractScenes">Extract scenes</el-button>
      <el-button size="small" :loading="extracting" @click.stop="onExtractProps">Extract props</el-button>
      <el-button size="small" type="warning" :loading="extracting" @click.stop="onExtractAll">Extract all</el-button>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useCanvasContext } from '@/composables/useCanvasContext'

const props = defineProps({
  episode: { type: Object, required: true },
  nodeId: { type: String, required: true },
})

const ctx = useCanvasContext()
const saving = ref(false)
const extracting = ref(false)
const form = reactive({
  title: '',
  scriptContent: '',
})

const charCount = computed(() => (ctx?.drama?.value?.characters || []).length)
const sceneCount = computed(() => (ctx?.drama?.value?.scenes || []).length)
const propCount = computed(() => (ctx?.drama?.value?.props || []).length)
const scriptLen = computed(() => (form.scriptContent || '').length)

const busyLabel = computed(() => {
  const map = ctx?.nodeStatus?.map
  return map?.[props.nodeId]?.message || ''
})

function syncForm(ep) {
  form.title = ep?.title || `Ep. ${ep?.episode_number ?? ''}`
  form.scriptContent = ep?.script_content || ''
}

watch(() => props.episode, (ep) => syncForm(ep), { immediate: true, deep: true })

function closePanel() {
  ctx?.clearFocusedNode?.()
}

function getScriptApi() {
  return ctx?.scriptActions
}

async function onSave() {
  if (!form.scriptContent.trim()) {
    ElMessage.warning('Please enter the script content first')
    return
  }
  saving.value = true
  try {
    await getScriptApi()?.saveScript?.(props.episode.id, {
      scriptContent: form.scriptContent,
      title: form.title,
    })
  } catch (e) {
    ElMessage.error(e?.message || 'Failed to save')
  } finally {
    saving.value = false
  }
}

async function runExtract(fn) {
  extracting.value = true
  try {
    await fn()
  } catch (e) {
    if (e?.message) ElMessage.error(e.message)
  } finally {
    extracting.value = false
  }
}

async function onExtractChars() {
  await runExtract(() =>
    getScriptApi()?.extractCharacters?.(props.episode.id, form.scriptContent)
  )
}

async function onExtractScenes() {
  await runExtract(() => getScriptApi()?.extractScenes?.(props.episode.id))
}

async function onExtractProps() {
  await runExtract(() => getScriptApi()?.extractProps?.(props.episode.id))
}

async function onExtractAll() {
  if (!form.scriptContent.trim()) {
    ElMessage.warning('Please enter the script first')
    return
  }
  await runExtract(() =>
    getScriptApi()?.extractAll?.(props.episode.id, form.scriptContent)
  )
}
</script>

<style scoped>
.script-panel {
  margin-top: 10px;
  width: min(520px, 92vw);
  padding: 10px 14px 12px;
  border-radius: 12px;
  border: 1px solid rgba(251, 191, 36, 0.45);
  background: rgba(15, 15, 18, 0.97);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
  color: #fcd34d;
  margin-bottom: 6px;
}
.head-right {
  display: flex;
  align-items: center;
  gap: 6px;
}
.busy-tag {
  font-size: 10px;
  color: #93c5fd;
}
.flow-hint {
  margin: 0 0 10px;
  font-size: 10px;
  line-height: 1.45;
  color: #71717a;
}
.compact-form :deep(.el-form-item) {
  margin-bottom: 8px;
}
.compact-form :deep(.el-form-item__label) {
  color: #71717a;
  font-size: 11px;
}
.compact-form :deep(.el-textarea__inner) {
  resize: vertical;
  min-height: 120px;
  line-height: 1.5;
}
.stats-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 10px;
  color: #a1a1aa;
  margin-bottom: 8px;
}
.len {
  color: #71717a;
}
.panel-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(63, 63, 70, 0.6);
}
.panel-actions :deep(.el-button) {
  margin: 0;
}
</style>
