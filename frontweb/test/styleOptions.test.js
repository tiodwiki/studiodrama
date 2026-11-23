import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CUSTOM_STYLE_VALUE,
  stylePromptMetadataForSave,
  findStyleOption,
  getStyleLabel,
  getStylePromptEn,
} from '../src/constants/styleOptions.js'

test('preset returns the English style prompt only', () => {
  const m = stylePromptMetadataForSave('realistic')
  assert.ok(m.style_prompt_en.includes('photorealistic'))
  assert.deepEqual(Object.keys(m), ['style_prompt_en'])
})

test('empty style clears the prompt', () => {
  assert.deepEqual(stylePromptMetadataForSave(''), {
    style_prompt_en: '',
  })
})

test('custom with prompt writes it as the English prompt', () => {
  const desc = 'cyberpunk ink wash, neon reflected on rice paper'
  assert.deepEqual(stylePromptMetadataForSave(CUSTOM_STYLE_VALUE, desc), {
    style_prompt_en: desc,
  })
})

test('custom without prompt does not write literal custom', () => {
  assert.deepEqual(stylePromptMetadataForSave(CUSTOM_STYLE_VALUE), {
    style_prompt_en: '',
  })
  assert.deepEqual(stylePromptMetadataForSave(CUSTOM_STYLE_VALUE, '  '), {
    style_prompt_en: '',
  })
})

test('unknown legacy string still mirrors to the English prompt', () => {
  assert.deepEqual(stylePromptMetadataForSave('ancient xianxia'), {
    style_prompt_en: 'ancient xianxia',
  })
})

test('getStyleLabel covers custom and presets', () => {
  assert.equal(getStyleLabel('realistic'), 'Realistic')
  assert.equal(getStyleLabel(CUSTOM_STYLE_VALUE), 'Custom')
  assert.equal(getStyleLabel('2d gufeng'), '2D Ancient Style')
  assert.equal(getStyleLabel('unknown-x'), 'unknown-x')
})

test('findStyleOption does not treat custom as preset', () => {
  assert.equal(findStyleOption(CUSTOM_STYLE_VALUE), null)
})

test('getStylePromptEn does not return literal custom', () => {
  assert.equal(getStylePromptEn(CUSTOM_STYLE_VALUE), undefined)
})

test('style options carry a single English prompt', () => {
  const opt = findStyleOption('realistic')
  assert.ok(opt.style_prompt_en.includes('photorealistic'))
  assert.equal(opt.prompt, undefined)
  assert.equal(opt.promptEn, undefined)
})
