/**
 * Novel / long-article chapter import service
 * Flow: upload txt/docx content -> the AI detects chapter splits -> episode scripts are auto-filled
 */
const aiClient = require('./aiClient');
const { safeParseAIJSON } = require('../utils/safeJson');

/**
 * Simple chapter detection (no AI call, rule-based)
 * Recognise common chapter heading formats
 */
function detectChaptersByRules(text) {
  const lines = text.split(/\r?\n/);
  const chapterPatterns = [
    /^第[零一二三四五六七八九十百千\d]+章/,
    /^第[零一二三四五六七八九十百千\d]+节/,
    /^Chapter\s+\d+/i,
    /^CHAPTER\s+\d+/,
    /^\d+[\.、]\s*.{2,20}$/,
    /^【.{1,30}】$/,
    /^「.{1,30}」$/,
  ];
  const chapters = [];
  let currentStart = 0;
  let currentTitle = 'Prologue';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const isChapter = chapterPatterns.some((p) => p.test(line));
    if (isChapter) {
      if (i > currentStart) {
        const content = lines.slice(currentStart, i).join('\n').trim();
        if (content.length > 20) {
          chapters.push({ title: currentTitle, content });
        }
      }
      currentTitle = line;
      currentStart = i + 1;
    }
  }
  // The last chapter
  const lastContent = lines.slice(currentStart).join('\n').trim();
  if (lastContent.length > 20) {
    chapters.push({ title: currentTitle, content: lastContent });
  }
  return chapters;
}

/**
 * Use the AI to summarise a chapter into script form
 */
async function summarizeChapterToScript(db, log, chapterTitle, chapterContent, dramaTitle) {
  const maxLen = 2000;
  const truncated = chapterContent.length > maxLen ? chapterContent.slice(0, maxLen) + '...' : chapterContent;
  const userPrompt = `Novel title: ${dramaTitle || 'Unknown'}
Chapter title: ${chapterTitle}

Original chapter text (excerpt):
${truncated}

Please rewrite the chapter content above into a short-drama script format, including: scene descriptions, character dialogue, and action notes. Output plain English text, no JSON format, 200-500 words.`;

  try {
    const result = await aiClient.generateText(db, log, 'text', userPrompt, null, {
      scene_key: 'novel_import',
      max_tokens: 800,
      temperature: 0.7,
    });
    return result || chapterContent.slice(0, 500);
  } catch (err) {
    log.warn('[Novel import] AI chapter rewrite failed, using truncated original text', { error: err.message });
    return chapterContent.slice(0, 500);
  }
}

/**
 * Main entry point: parse the novel text and return the chapter list
 * @returns {{ chapters: Array<{title, content, script}> }}
 */
async function importNovel(db, log, { text, title, maxChapters, aiSummarize }) {
  if (!text || !text.trim()) throw new Error('Novel content must not be empty');

  const chapters = detectChaptersByRules(text);
  if (chapters.length === 0) {
    // No chapters detected; treat the whole text as one chapter
    chapters.push({ title: title || 'Episode 1', content: text.trim() });
  }

  const limit = Math.min(maxChapters || 20, chapters.length);
  const result = [];

  for (let i = 0; i < limit; i++) {
    const ch = chapters[i];
    let script = ch.content;
    if (aiSummarize) {
      script = await summarizeChapterToScript(db, log, ch.title, ch.content, title);
    }
    result.push({
      index: i + 1,
      title: ch.title,
      content: ch.content.slice(0, 300),
      script,
    });
  }

  return { chapters: result, total: chapters.length };
}

module.exports = { importNovel, detectChaptersByRules };
