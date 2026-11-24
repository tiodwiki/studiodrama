<template>
  <div class="scene-model-map-page">
    <div class="page-header">
      <div class="header-left">
        <p class="page-desc">
          Configure which AI model route each business scenario uses. When generateText is called with a scene_key, the model configured here takes priority.
        </p>
      </div>
      <div class="header-right">
        <el-button type="primary" @click="openAdd">
          <el-icon><Plus /></el-icon>
          Add business scenario config
        </el-button>
      </div>
    </div>

    <div v-if="loading" v-loading="true" class="loading-wrap" />
    
    <template v-else>
      <el-table
        :data="list"
        stripe
        style="width: 100%"
      >
        <el-table-column prop="key" label="Scene key (scene_key)" min-width="220">
          <template #default="{ row }">
            <div class="">
              <code class="scene-key">{{ row.key }}</code>
              <span class="scene-key-label">{{ getSceneKeyLabel(row.key) }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="service_type" label="Service type" width="120">
          <template #default="{ row }">
            <el-tag :type="serviceTypeTagType(row.service_type)" size="small">
              {{ serviceTypeLabel(row.service_type) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="config_name" label="AI config" min-width="180">
          <template #default="{ row }">
            <span v-if="row.config_id">{{ row.config_name || 'Config #' + row.config_id }}</span>
            <el-tag v-else type="info" size="small">Use default config</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="model_override" label="Model override" min-width="180">
          <template #default="{ row }">
            <span v-if="row.model_override" class="model-override">{{ row.model_override }}</span>
            <span v-else class="text-muted">Use the config's default model</span>
          </template>
        </el-table-column>
        <el-table-column prop="description" label="Description" min-width="200" show-overflow-tooltip />
        <el-table-column label="Actions" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="openEdit(row)">Edit</el-button>
            <el-button link type="danger" size="small" @click="onDelete(row)">Delete</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-empty v-if="list.length === 0" description="No scene-model mappings yet" />
    </template>

    <!-- Add/Edit dialog -->
    <el-dialog
      v-model="dialogVisible"
      :title="editingKey ? 'Edit business scenario mapping' : 'Add business scenario mapping'"
      width="560px"
      :close-on-click-modal="false"
      @closed="resetForm"
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="120px">
        <el-form-item prop="key" label="Scene key">
          <el-select
            v-model="form.key"
            filterable
            allow-create
            default-first-option
            placeholder="Select or enter a scene key"
            style="width: 100%"
            :disabled="!!editingKey"
            @change="onKeyChange"
          >
            <el-option
              v-for="k in predefinedKeys"
              :key="k.value"
              :label="k.label"
              :value="k.value"
            />
          </el-select>
          <p class="field-tip">Identifies the business scenario in code; the service type is set automatically after selection</p>
        </el-form-item>

        <el-form-item prop="service_type" label="Service type">
          <el-select v-model="form.service_type" placeholder="Select a service type" style="width: 100%" disabled>
            <el-option label="Text/Chat" value="text" />
            <el-option label="Text-to-image" value="image" />
            <el-option label="Storyboard image generation" value="storyboard_image" />
            <el-option label="Video generation" value="video" />
            <el-option label="Text-to-speech (TTS)" value="tts" />
          </el-select>
          <p class="field-tip">Decided automatically by the scene key; cannot be changed</p>
        </el-form-item>

        <el-form-item label="AI config">
          <el-select
            v-model="form.config_id"
            clearable
            placeholder="Select an AI config (leave empty to use the default)"
            style="width: 100%"
            @change="onConfigChange"
          >
            <el-option
              v-for="c in filteredConfigs"
              :key="c.id"
              :label="`${c.name} (${c.provider})`"
              :value="c.id"
            />
          </el-select>
          <p class="field-tip">Specify an AI service config; if none is selected, the default config for that service type is used</p>
        </el-form-item>

        <el-form-item label="Model override">
          <el-select
            v-model="form.model_override"
            clearable
            placeholder="Select a model (leave empty to use the config default)"
            style="width: 100%"
            :disabled="!selectedConfigModels.length"
          >
            <el-option
              v-for="m in selectedConfigModels"
              :key="m"
              :label="m"
              :value="m"
            />
          </el-select>
          <p class="field-tip">
            {{ selectedConfigModels.length ? 'Choose from this config’s available models' : 'Please select an AI config first' }}
          </p>
        </el-form-item>
        <el-form-item prop="description" label="Description">
          <el-input
            v-model="form.description"
            placeholder="Enter a scene description so its purpose is clear"
          />
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="dialogVisible = false">Cancel</el-button>
        <el-button type="primary" :loading="saving" @click="save">Save</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import { sceneModelMapAPI } from '@/api/sceneModelMap'
import { aiAPI } from '@/api/ai'
import { getSelectableModels } from '@/utils/modelSelection'

const loading = ref(false)
const saving = ref(false)
const list = ref([])
const configs = ref([])
const dialogVisible = ref(false)
const editingKey = ref(null)
const formRef = ref(null)

const form = ref({
  key: '',
  description: '',
  service_type: 'text',
  config_id: null,
  model_override: ''
})

const rules = {
  key: [{ required: true, message: 'Please enter a scene key', trigger: 'blur' }],
  service_type: [{ required: true, message: 'Please select a service type', trigger: 'change' }]
}

// Predefined scene keys and their service types
const predefinedKeys = [
  { value: 'image_polish', label: 'image_polish - Storyboard image prompt polishing', service_type: 'text' },
  // Only one scene key is built in for now: image_polish
  // The scene keys below are new and have been added to the corresponding APIs
  { value: 'role_image_polish', label: 'role_image_polish - Character image prompt polishing', service_type: 'text' },
  { value: 'prop_image_polish', label: 'prop_image_polish - Prop image prompt polishing', service_type: 'text' },
  { value: 'scene_image_polish', label: 'scene_image_polish - Scene image prompt polishing', service_type: 'text' },
  { value: 'role_extraction', label: 'role_extraction - Character extraction', service_type: 'text' },
  { value: 'prop_extraction', label: 'prop_extraction - Prop extraction', service_type: 'text' },
  { value: 'scene_extraction', label: 'scene_extraction - Scene extraction', service_type: 'text' },
  { value: 'storyboard_extraction', label: 'storyboard_extraction - Storyboard generation', service_type: 'text' },
  { value: 'identity_anchors', label: 'identity_anchors - Character visual anchor refinement', service_type: 'text' },
  { value: 'frame_prompt', label: 'frame_prompt - Frame prompt generation', service_type: 'text' },
  { value: 'novel_import', label: 'novel_import - Novel import rewriting', service_type: 'text' },
  { value: 'story_generation', label: 'story_generation - Story generation', service_type: 'text' },
  // Other service types below... not implemented yet
  // Image generation
  // { value: 'role_image_gen', label: 'role_image_gen - Character image generation', service_type: 'image' },
  // { value: 'prop_image_gen', label: 'prop_image_gen - Prop image generation', service_type: 'image' },
  // { value: 'scene_image_gen', label: 'scene_image_gen - Scene image generation', service_type: 'image' },
  // { value: 'storyboard_image_gen', label: 'storyboard_image_gen - Storyboard image generation', service_type: 'image' },
  // { value: 'video_frame_gen', label: 'video_frame_gen - Video frame generation', service_type: 'video' },// First/last-frame video generation
  // { value: 'video_full_gen', label: 'video_full_gen - Omni video generation', service_type: 'video' },// Omni-mode video generation
]

// Filter configs by service type
const filteredConfigs = computed(() => {
  const currentServiceType = form.value.service_type
  console.log('filteredConfigs computed, service_type:', currentServiceType, 'configs:', configs.value.length)
  const filtered = configs.value.filter(c => {
    const match = c.service_type === currentServiceType && c.is_active
    console.log('  config:', c.name, 'service_type:', c.service_type, 'match:', match)
    return match
  })
  console.log('  filtered result:', filtered.length)
  return filtered
})

// Get the selected config's available model list
const selectedConfigModels = computed(() => {
  return getSelectableModels(configs.value, form.value.service_type, form.value.config_id)
})

function serviceTypeLabel(type) {
  const map = {
    text: 'Text/Chat',
    image: 'Text-to-image',
    storyboard_image: 'Storyboard image generation',
    video: 'Video generation',
    tts: 'Text-to-speech (TTS)'
  }
  return map[type] || type
}

function serviceTypeTagType(type) {
  const map = {
    text: 'primary',
    image: 'success',
    storyboard_image: 'warning',
    video: 'danger',
    tts: 'info'
  }
  return map[type] || ''
}

// Get a scene key's label
function getSceneKeyLabel(key) {
  const matched = predefinedKeys.find(k => k.value === key)
  if (matched) {
    // Extract the description part from the label (drop the key prefix)
    return matched.label.replace(matched.value + ' - ', '')
  }
  return ''
}

// Set the service type automatically when the scene key changes
function onKeyChange(key) {
  console.log('onKeyChange called with key:', key)
  const matched = predefinedKeys.find(k => k.value === key)
  console.log('matched predefined key:', matched)
  if (matched) {
    form.value.service_type = matched.service_type
    console.log('service_type set to:', form.value.service_type)
  }
  // Reset the config and model selection
  form.value.config_id = null
  form.value.model_override = ''
}

// Reset the model selection when the config changes
function onConfigChange(configId) {
  form.value.model_override = ''
}

async function load() {
  loading.value = true
  try {
    const [mapsData, configsData] = await Promise.all([
      sceneModelMapAPI.list(),
      aiAPI.list()
    ])
    configs.value = configsData || []
    console.log('Loaded configs:', configs.value.map(c => ({ id: c.id, name: c.name, service_type: c.service_type, is_active: c.is_active })))
    
    // Merge config names
    list.value = (mapsData || []).map(item => {
      const config = configs.value.find(c => c.id === item.config_id)
      return {
        ...item,
        config_name: config?.name || null
      }
    })
  } catch (err) {
    ElMessage.error('Failed to load scene-model mappings: ' + (err.message || 'Unknown error'))
  } finally {
    loading.value = false
  }
}

function openAdd() {
  editingKey.value = null
  form.value = {
    key: '',
    description: '',
    service_type: 'text',
    config_id: null,
    model_override: ''
  }
  dialogVisible.value = true
}

function openEdit(row) {
  editingKey.value = row.key
  form.value = {
    key: row.key,
    description: row.description || '',
    service_type: row.service_type || 'text',
    config_id: row.config_id || null,
    model_override: row.model_override || ''
  }
  dialogVisible.value = true
}

async function save() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return

  saving.value = true
  try {
    const body = {
      description: form.value.description,
      service_type: form.value.service_type,
      config_id: form.value.config_id || null,
      model_override: form.value.model_override || null
    }
    
    if (editingKey.value) {
      await sceneModelMapAPI.update(editingKey.value, body)
      ElMessage.success('Updated successfully')
    } else {
      await sceneModelMapAPI.create({ ...body, key: form.value.key })
      ElMessage.success('Created successfully')
    }
    dialogVisible.value = false
    await load()
  } catch (err) {
    ElMessage.error('Failed to save: ' + (err.message || 'Unknown error'))
  } finally {
    saving.value = false
  }
}

async function onDelete(row) {
  try {
    await ElMessageBox.confirm(
      `Are you sure you want to delete the model mapping for scene "${row.key}"?`,
      'Confirm deletion',
      { type: 'warning' }
    )
    await sceneModelMapAPI.delete(row.key)
    ElMessage.success('Deleted successfully')
    await load()
  } catch (err) {
    if (err !== 'cancel') {
      ElMessage.error('Failed to delete: ' + (err.message || 'Unknown error'))
    }
  }
}

function resetForm() {
  formRef.value?.resetFields()
}

onMounted(() => {
  load()
})
</script>

<style scoped>
.scene-model-map-page {
  padding: 0;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 20px;
}

.page-desc {
  margin: 0;
  color: #666;
  font-size: 14px;
  line-height: 1.6;
}

.loading-wrap {
  padding: 40px;
}

.scene-key {
  background: #f5f7fa;
  padding: 2px 8px;
  border-radius: 4px;
  font-family: 'Courier New', monospace;
  font-size: 13px;
  color: #409eff;
  width: fit-content;
}

.scene-key-label {
  font-size: 12px;
  color: #666;
}

.model-override {
  background: #e6f7ff;
  padding: 2px 8px;
  border-radius: 4px;
  font-family: 'Courier New', monospace;
  font-size: 13px;
  color: #096dd9;
}

.text-muted {
  color: #999;
  font-size: 13px;
}

.field-tip {
  margin: 6px 0 0;
  font-size: 12px;
  color: #999;
  line-height: 1.4;
}
</style>
