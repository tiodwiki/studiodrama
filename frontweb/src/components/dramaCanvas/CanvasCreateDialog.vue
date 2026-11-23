<template>
  <el-dialog
    v-model="visible"
    :title="dialogTitle"
    width="420px"
    destroy-on-close
    @closed="resetForm"
  >
    <el-form label-position="top" size="default" @submit.prevent="onSubmit">
      <template v-if="type === 'storyboard'">
        <el-form-item label="Storyboard title">
          <el-input v-model="form.title" placeholder="Leave empty to auto-name" />
        </el-form-item>
        <el-form-item label="Description (optional)">
          <el-input v-model="form.description" type="textarea" :rows="2" placeholder="Brief description" />
        </el-form-item>
      </template>

      <template v-else-if="type === 'episode'">
        <el-form-item label="Episode title">
          <el-input v-model="form.title" placeholder="Leave empty to auto-name" />
        </el-form-item>
      </template>

      <template v-else-if="type === 'character'">
        <el-form-item label="Character name" required>
          <el-input v-model="form.name" placeholder="Required" />
        </el-form-item>
        <el-form-item label="Character type">
          <el-select v-model="form.role" placeholder="Optional" clearable style="width: 100%">
            <el-option label="Lead" value="main" />
            <el-option label="Supporting" value="supporting" />
          </el-select>
        </el-form-item>
        <el-form-item label="Appearance description">
          <el-input v-model="form.appearance" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item label="Bio">
          <el-input v-model="form.description" type="textarea" :rows="2" />
        </el-form-item>
      </template>

      <template v-else-if="type === 'scene'">
        <el-form-item label="Scene location" required>
          <el-input v-model="form.location" placeholder="Required, e.g. living room" />
        </el-form-item>
        <el-form-item label="Time">
          <el-input v-model="form.time" placeholder="e.g. day, night" />
        </el-form-item>
        <el-form-item label="Scene description">
          <el-input v-model="form.prompt" type="textarea" :rows="3" />
        </el-form-item>
      </template>

      <template v-else-if="type === 'prop'">
        <el-form-item label="Prop name" required>
          <el-input v-model="form.name" placeholder="Required" />
        </el-form-item>
        <el-form-item label="Description">
          <el-input v-model="form.description" type="textarea" :rows="2" />
        </el-form-item>
        <el-form-item label="Prompt">
          <el-input v-model="form.prompt" type="textarea" :rows="2" />
        </el-form-item>
      </template>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">Cancel</el-button>
      <el-button type="primary" :loading="submitting" @click="onSubmit">Create</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  type: { type: String, default: 'storyboard' },
  onSubmit: { type: Function, default: null },
})

const emit = defineEmits(['update:modelValue', 'submit'])

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const submitting = ref(false)
const form = reactive({
  title: '',
  description: '',
  name: '',
  role: '',
  appearance: '',
  location: '',
  time: '',
  prompt: '',
})

const dialogTitle = computed(() => {
  const map = {
    storyboard: 'New storyboard',
    episode: 'New episode',
    character: 'New character',
    scene: 'New scene',
    prop: 'New prop',
  }
  return map[props.type] || 'New'
})

function resetForm() {
  form.title = ''
  form.description = ''
  form.name = ''
  form.role = ''
  form.appearance = ''
  form.location = ''
  form.time = ''
  form.prompt = ''
  submitting.value = false
}

watch(() => props.type, () => resetForm())

function validate() {
  if (props.type === 'character' || props.type === 'prop') {
    if (!form.name.trim()) {
      ElMessage.warning('Please enter a name')
      return false
    }
  }
  if (props.type === 'scene' && !form.location.trim()) {
    ElMessage.warning('Please enter a scene location')
    return false
  }
  return true
}

async function onSubmit() {
  if (!validate()) return
  submitting.value = true
  try {
    const handler = props.onSubmit || ((form) => emit('submit', form))
    await handler({ ...form })
  } finally {
    submitting.value = false
  }
}
</script>
