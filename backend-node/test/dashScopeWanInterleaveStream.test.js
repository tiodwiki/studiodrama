const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { supportsDashScopeWanInterleaveStream } = require('../src/services/imageClient');

describe('#40 supportsDashScopeWanInterleaveStream: whether the Tongyi Wanxiang Wan series supports the "no-reference-image streaming + enable_interleave" combination', () => {
  // wan2.6 is the only model that clearly supports this combination
  it('wan2.6 series: supported', () => {
    assert.equal(supportsDashScopeWanInterleaveStream('wan2.6-image'), true);
    assert.equal(supportsDashScopeWanInterleaveStream('wan2.6'), true);
    assert.equal(supportsDashScopeWanInterleaveStream('WAN2.6-IMAGE'), true);
  });

  // wan2.7 is the failing model reproduced by the issue reporter
  it('wan2.7+ series: not supported (triggers 400)', () => {
    assert.equal(supportsDashScopeWanInterleaveStream('wan2.7-image'), false);
    assert.equal(supportsDashScopeWanInterleaveStream('wan2.8-image'), false);
    assert.equal(supportsDashScopeWanInterleaveStream('wan3.0-image'), false);
  });

  // Future models (placeholder): conservatively return false too, to avoid the same pitfall
  it('unknown model: not supported (conservative policy)', () => {
    assert.equal(supportsDashScopeWanInterleaveStream('qwen-image-max'), false);
    assert.equal(supportsDashScopeWanInterleaveStream('unknown-model'), false);
    assert.equal(supportsDashScopeWanInterleaveStream(''), false);
    assert.equal(supportsDashScopeWanInterleaveStream(null), false);
    assert.equal(supportsDashScopeWanInterleaveStream(undefined), false);
  });

  // Verify the logic for what "stream" should be in the 4 core scenarios:
  // stream = interleave = !hasRefs && supportsInterleaveStream
  it('4 core scenarios: parameter matrix is correct', () => {
    const cases = [
      // [model, hasRefs, expectedStream, expectedInterleave]
      ['wan2.6-image', false, true, true],   // Old path: streaming + interleave
      ['wan2.6-image', true, false, false],   // Multiple reference images: already non-streaming
      ['wan2.7-image', false, false, false],  // Fix: wan2.7 no longer uses streaming (no more 400)
      ['wan2.7-image', true, false, false],   // Multiple reference images: already non-streaming
    ];
    for (const [model, hasRefs, expStream, expInterleave] of cases) {
      const supports = supportsDashScopeWanInterleaveStream(model);
      const stream = !hasRefs && supports;
      const interleave = !hasRefs && supports;
      assert.equal(stream, expStream, `${model} hasRefs=${hasRefs}: stream`);
      assert.equal(interleave, expInterleave, `${model} hasRefs=${hasRefs}: interleave`);
    }
  });
});
