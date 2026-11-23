const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { promptForImage, promptForVideo, spokenText } = require('../src/services/freeCanvas/prompts');

const graph = {
  nodes: [
    { id: 'style_2', type: 'style', data: { text: 'Ink wash' } },
    { id: 'style_1', type: 'style', data: { text: 'Night scene' } },
    { id: 'c', type: 'character', data: { name: 'Alan', prompt: 'Short hair' } },
    { id: 'b', type: 'storyboard', data: { prompt: 'Push the door open', duration: 5, dialogue: 'Who' } },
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
    assert.match(text, /Push the door open/);
    assert.match(text, /Alan/);
    assert.match(text, /Short hair/);
    assert.ok(text.indexOf('Night scene') < text.indexOf('Ink wash'));
    assert.equal(promptForVideo(graph, 'v').duration, 5);
    assert.match(promptForVideo(graph, 'v').prompt, /Night scene/);
    assert.equal(spokenText(graph, 'a'), 'Who');
  });

  it('uses video prompt and upstream image path for i2v', () => {
    const withMedia = {
      nodes: [
        { id: 'i', type: 'image', data: { prompt: 'Still frame', image_url: '/static/bird.png', local_path: 'free/bird.png' } },
        { id: 'v', type: 'video', data: { prompt: 'Bird flying', duration: 8 } },
      ],
      edges: [{ source: 'i', target: 'v', relation: 'media_input_for' }],
    };
    const built = promptForVideo(withMedia, 'v');
    assert.match(built.prompt, /Bird flying/);
    assert.equal(built.duration, 8);
    assert.equal(built.imagePath, 'free/bird.png');
    assert.deepEqual(built.imagePaths, ['free/bird.png']);
  });

  it('collects multiple media_input_for references in edge order', () => {
    const withMedia = {
      nodes: [
        { id: 'i1', type: 'image', data: { image_url: '/static/a.png', local_path: 'a.png' } },
        { id: 'u1', type: 'upload', data: { image_url: '/static/b.png', local_path: 'b.png' } },
        { id: 'v', type: 'video', data: { prompt: 'Fly up', duration: 5 } },
      ],
      edges: [
        { source: 'i1', target: 'v', relation: 'media_input_for' },
        { source: 'u1', target: 'v', relation: 'media_input_for' },
      ],
    };
    const built = promptForVideo(withMedia, 'v');
    assert.equal(built.imagePath, 'a.png');
    assert.deepEqual(built.imagePaths, ['a.png', 'b.png']);
  });
});
