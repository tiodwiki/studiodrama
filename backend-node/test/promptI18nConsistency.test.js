const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const promptI18n = require('../src/services/promptI18n');

/** Normalize: strip all ${...} interpolations, UI placeholders [xxx], and whitespace, for literal comparison */
function normalize(s) {
  return s
    .replace(/\$\{[^}]+\}/g, 'PLACEHOLDER')
    .replace(/\[[^\]]+\]/g, 'PLACEHOLDER')
    .replace(/\s+/g, '');
}

describe('#28 promptI18n.js default prompts literally match the runtime prompts', () => {
  it('character_extraction: item 3 in the default body literally matches the runtime default section', () => {
    const defaultBody = promptI18n.getDefaultPromptBody('character_extraction');
    const runtime = promptI18n.getCharacterExtractionPrompt({ app: { language: 'zh' } });
    // Extract item "3. Main characters..."
    const m1 = defaultBody.match(/3\.[^]*?(?=\n\n|$)/);
    const m2 = runtime.match(/3\.[^]*?(?=\n-|Output Format|$)/s);
    assert.ok(m1 && m2, 'should be able to extract item 3 from both sides');
    assert.equal(normalize(m1[0]), normalize(m2[0]),
      `item 3 should match literally\ndefault: ${m1[0]}\nruntime: ${m2[0]}`);
  });

  it('character_extraction: "supporting characters can be simplified" reads the same in default and runtime', () => {
    const defaultBody = promptI18n.getDefaultPromptBody('character_extraction');
    const runtime = promptI18n.getCharacterExtractionPrompt({ app: { language: 'zh' } });
    assert.match(defaultBody, /supporting characters can be simplified/);
    assert.match(runtime, /supporting characters can be simplified/);
    // Exact wording of item 3 (the distinction between the two Chinese
    // phrasings has no English equivalent, so the exact sentence is asserted instead).
    assert.match(defaultBody, /3\. Main characters need detailed appearance; supporting characters can be simplified/);
    assert.match(runtime, /3\. Main characters need detailed appearance; supporting characters can be simplified/);
  });

  it('prop_extraction: item 3 in the default literally matches the runtime (only / never)', () => {
    const defaultBody = promptI18n.getDefaultPromptBody('prop_extraction');
    const runtime = promptI18n.getPropExtractionPrompt({ app: { language: 'zh' } });
    // item 3 in the default
    const m1 = defaultBody.match(/3\.[^]*?(?=\n4\.|$)/s);
    const m2 = runtime.match(/3\.[^]*?(?=\n4\.|$)/s);
    assert.ok(m1 && m2);
    assert.equal(normalize(m1[0]), normalize(m2[0]),
      `prop_extraction item 3 should match literally\ndefault: ${m1[0]}\nruntime: ${m2[0]}`);
  });

  it('prop_extraction: item 3 uses "**only**" and "**never**" in both default and runtime', () => {
    const defaultBody = promptI18n.getDefaultPromptBody('prop_extraction');
    const runtime = promptI18n.getPropExtractionPrompt({ app: { language: 'zh' } });
    // item 3 should use "**only**" and "**never**"
    const line3Default = defaultBody.split('\n').find((l) => l.startsWith('3.')) || '';
    const line3Runtime = runtime.split('\n').find((l) => l.startsWith('3.')) || '';
    assert.match(line3Default, /\*\*only\*\*/);
    assert.match(line3Default, /\*\*never\*\*/);
    assert.match(line3Runtime, /\*\*only\*\*/);
    assert.match(line3Runtime, /\*\*never\*\*/);
  });
});
