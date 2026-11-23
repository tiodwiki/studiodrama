/**
 * Omni-mode universal_segment_text unified format: multi-shot paragraphs (shared by the generate / polish endpoints)
 */

const DEFAULT_LINE3 =
  'Environment, lighting and set dressing are a qualitative reference for @Image1. If @Image1 is a grid or multi-panel collage, do not reproduce its panels or side-by-side layout in the finished video; only extract the unified indoor space and lighting meaning; the shot must be a single continuous take.';

function trim(s) {
  return s != null && String(s).trim() ? String(s).trim() : '';
}

/** Keep multiple lines, only normalize line breaks */
function normalizeUniversalSegmentTextNewlines(text) {
  if (!text) return '';
  return String(text)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();
}

/** Decide the shot count M from the total seconds (about one beat per 5 seconds, 1-8) */
function chooseBeatCount(durationSec) {
  const dur = Math.max(1, Math.min(120, Math.round(Number(durationSec) || 5)));
  return Math.min(8, Math.max(1, Math.round(dur / 5)));
}

/** Split the total seconds into M positive integers summing to dur */
function splitDurationSeconds(dur, m) {
  const base = Math.floor(dur / m);
  const rem = dur - base * m;
  return Array.from({ length: m }, (_, i) => base + (i < rem ? 1 : 0));
}

/**
 * Multi-line fallback when the model returns no universal_segment_text during batch storyboard generation
 */
function buildFallbackUniversalMultiBeatText(sb, d, styleHint) {
  const dur = Math.max(1, Number(d.durationSec) || 5);
  const M = chooseBeatCount(dur);
  const secs = splitDurationSeconds(dur, M);
  const loc = [sb?.location, sb?.time].filter(Boolean).join(', ').trim() || 'narrative space';
  const act = trim(d.action) || 'the character completes this shot\'s core action in the scene';
  const res = trim(d.result);
  const dia = trim(d.dialogue);
  const narr = trim(d.narration);
  const atm = trim(sb?.atmosphere);
  const styleTail = trim(styleHint) || 'cinematic storytelling';
  const styleLine = `Visual style and type: live-action realistic, cinematic style, HD quality, ${styleTail}`;

  const lines = [styleLine, `Generate a video made of the following ${M} shots.`, DEFAULT_LINE3];

  for (let k = 0; k < M; k++) {
    const tk = secs[k];
    const isFirst = k === 0;
    const isLast = k === M - 1;
    let body = '';
    if (isFirst) {
      body = `The camera opens on the ${loc} from @Image1 and pushes in smoothly toward the heart of the action; @Image2 is ${act.slice(0, 80)}${atm ? `, ${atm},` : ''} with light and shadow opening up along the depth of the space.`;
    } else if (isLast) {
      body = `The camera slowly pulls back or pushes in to close the shot; @Image2 ${res || 'completes this shot\'s stage of the action'}, landing the emotion clearly.`;
    } else {
      body = `The camera keeps moving, following @Image2\'s rhythm of movement, ${act.slice(0, 100)}, with static framing and slow push-in moves joined together.`;
    }
    if (dia && (isLast || (M <= 2 && k === M - 1))) {
      body += ` @Image2 says: "${dia.replace(/"/g, '')}"`;
    } else if (!dia && k === M - 1) {
      body += ' No dialogue.';
    } else if (!dia && k < M - 1) {
      body += ' No dialogue.';
    }
    if (narr && isLast) {
      body += ` Narration (silent on screen): "${narr.replace(/"/g, '')}"`;
    }
    lines.push(`Shot ${k + 1}: ${tk} seconds: ${body}`);
  }
  return lines.join('\n');
}

module.exports = {
  DEFAULT_LINE3,
  normalizeUniversalSegmentTextNewlines,
  chooseBeatCount,
  splitDurationSeconds,
  buildFallbackUniversalMultiBeatText,
};
