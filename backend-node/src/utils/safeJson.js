// Aligned with Go pkg/utils/json_parser.go SafeParseAIJSON: strip markdown, extract JSON, parse
let _jsonrepair = null;
try { _jsonrepair = require('jsonrepair').jsonrepair; } catch (_) {}
function extractJsonCandidate(text) {
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{' || text[i] === '[') {
      start = i;
      break;
    }
  }
  if (start === -1) return '';
  const stack = [];
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (c === '\\') {
        escape = true;
        continue;
      }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') {
      inString = true;
      continue;
    }
    if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') {
      stack.pop();
      if (stack.length === 0) return text.slice(start, i + 1);
    }
  }
  return text.slice(start);
}

/**
 * When the AI output is truncated by max_tokens and the JSON array is incomplete,
 * try to rescue the completed top-level array elements and reassemble them into a valid JSON array.
 * Only handles the case where the top level is an array ([...{...}...]).
 */
function repairTruncatedJsonArray(str) {
  const trimmed = str.trimStart();
  if (!trimmed.startsWith('[')) return null;

  let depth = 0;
  let inString = false;
  let escape = false;
  let lastCompletePos = -1;

  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (inString) {
      if (escape) { escape = false; continue; }
      if (c === '\\') { escape = true; continue; }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === '{' || c === '[') {
      depth++;
    } else if (c === '}' || c === ']') {
      depth--;
      // depth === 1 means a top-level array element (object) was just closed
      if (depth === 1) lastCompletePos = i + 1;
      // depth === 0 means the whole array closed normally
      if (depth === 0) return trimmed.slice(0, i + 1);
    }
  }

  if (lastCompletePos === -1) return null;
  return trimmed.slice(0, lastCompletePos) + ']';
}

/**
 * Aggressive truncation repair: used when repairTruncatedJsonArray finds no complete top-level element.
 * Scenario: the truncation happened inside the first (or only) object, so the depth tracker recorded no complete boundary.
 * Strategy: find the last } in the string, cut there and append ],
 *       so a later JSON.parse / jsonrepair gets another try on cleaner input.
 * Returns null when no candidate string can be built.
 */
function repairByLastBrace(str) {
  const trimmed = str.trimStart();
  if (!trimmed.startsWith('[')) return null;
  const lastBrace = trimmed.lastIndexOf('}');
  if (lastBrace === -1) return null;
  // Cut at the last }, drop any trailing comma right after it, then append ]
  const cut = trimmed.slice(0, lastBrace + 1).trimEnd().replace(/,\s*$/, '');
  return cut + ']';
}

/**
 * When the AI returns a wrapper object (e.g. {"storyboards":[...]}) instead of a bare array,
 * extract the content after the first [ outside a string as the inner array candidate for truncation repair.
 * Returns null when no inner array is found.
 */
function extractWrappedArrayStr(str) {
  const trimmed = str.trimStart();
  if (trimmed.startsWith('[')) return null; // Already an array, nothing to do
  let inString = false;
  let escape = false;
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed[i];
    if (inString) {
      if (escape) { escape = false; continue; }
      if (c === '\\') { escape = true; continue; }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === '[') return trimmed.slice(i); // Found the first [ outside a string
  }
  return null;
}

/**
 * Strip illegal raw control characters (0x00-0x08, 0x0B, 0x0C, 0x0E-0x1F) from JSON strings.
 * The JSON spec requires control characters to be escaped as \uXXXX, but the AI sometimes outputs raw bytes (e.g. backspace \b / 0x08).
 * Keep 0x09(\t), 0x0A(\n) and 0x0D(\r); they are common and legal in JSON.
 */
function sanitizeControlChars(str) {
  // eslint-disable-next-line no-control-regex
  return str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

/**
 * Escape raw newlines inside JSON string values as \n / \r.
 * A common problem with AI models: dialogue/description fields contain raw newline bytes, making JSON.parse fail with
 * "Unterminated string" or "Bad control character".
 * This function uses a character-level state machine to locate string internals precisely and replace them without touching JSON structural characters.
 */
function escapeNewlinesInStrings(str) {
  let result = '';
  let inString = false;
  let escape = false;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    if (inString) {
      if (escape) { escape = false; result += c; continue; }
      if (c === '\\') { escape = true; result += c; continue; }
      if (c === '"') { inString = false; result += c; continue; }
      if (c === '\n') { result += '\\n'; continue; }
      if (c === '\r') { result += '\\r'; continue; }
      if (c === '\t') { result += '\\t'; continue; }
      result += c;
    } else {
      if (c === '"') inString = true;
      result += c;
    }
  }
  return result;
}

/**
 * Fix a common AI JSON defect: a string value missing its opening quote (it has a closing quote but no opening quote).
 * Scenario: the AI outputs "key": some text"  ->  it should be "key": "some text"
 * Only handles the case where the value's first character is not a legal JSON value start (" { [ digit - t f n).
 */
function fixUnquotedStringValues(str) {
  // Match pattern: colon-space + a non-JSON-legal value start + arbitrary content (no quotes / newlines / brackets) + closing quote
  // The closing quote must be followed immediately by , } ] or a newline, to make sure this really is a value boundary
  return str.replace(
    /(:\s*)([^"\s{[\-\d+tfn\r\n][^",\r\n[\]{}]*?)("(?=\s*[,}\]\r\n]))/g,
    '$1"$2$3'
  );
}

/**
 * @param {string} aiResponse
 * @param {object|Array} v - the default value's type (used to judge the expected return type)
 * @param {object} [log] - optional logger with warn/info methods; falls back to console.warn when omitted
 * @param {object} [outMeta] - optional output metadata object; { truncated: boolean } is written into it after parsing
 */
function safeParseAIJSON(aiResponse, v, log, outMeta) {
  const _warn = (msg, extra) => {
    if (log && typeof log.warn === 'function') {
      log.warn(msg, extra);
    } else {
      console.warn('[safeParseAIJSON]', msg, extra || '');
    }
  };

  if (!_jsonrepair) {
    _warn('jsonrepair is not loaded; truncation repair falls back to structural repair only', {});
  }

  if (!aiResponse || typeof aiResponse !== 'string') {
    throw new Error('AI returned empty content');
  }
  let cleaned = sanitizeControlChars(aiResponse).trim()
    .replace(/^```json\s*/gm, '')
    .replace(/^```\s*/gm, '')
    .replace(/```\s*$/gm, '')
    .trim();
  // Pre-process: escape raw newlines/tabs inside string values (common with AI models; causes "Unterminated string")
  cleaned = escapeNewlinesInStrings(cleaned);
  const jsonStr = extractJsonCandidate(cleaned);
  if (!jsonStr) {
    throw new Error('No valid JSON object or array found in the response');
  }

  // Try a full parse first (the normal path, no damage)
  try {
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(v)) {
      v.length = 0;
      v.push(...(Array.isArray(parsed) ? parsed : []));
    } else if (v && typeof v === 'object') {
      Object.assign(v, parsed);
    }
    return parsed;
  } catch (err) {
    _warn('AI JSON is damaged, attempting repair', { original_error: err.message, text_length: jsonStr.length, text_head: jsonStr.slice(0, 120000) });

    // Strategy 0: the AI wrapped the array in an object (e.g. {"storyboards":[...]}) and truncation left the outer object incomplete.
    // Extract the inner array candidate; every later truncation repair strategy runs again on it.
    const innerArrayStr = extractWrappedArrayStr(jsonStr);
    if (innerArrayStr) {
      // 0a: inner array truncation repair
      const innerRepaired = repairTruncatedJsonArray(innerArrayStr);
      if (innerRepaired && innerRepaired !== innerArrayStr) {
        try {
          const parsed = JSON.parse(innerRepaired);
          const items = Array.isArray(parsed) ? parsed : extractFirstArray(parsed);
          if (items && items.length > 0) {
            _warn('AI JSON repair succeeded (strategy 0a: unwrap object + truncation repair)', { rescued_items: items.length, original_len: jsonStr.length });
            if (outMeta) outMeta.truncated = true;
            if (Array.isArray(v)) { v.length = 0; v.push(...items); }
            return items;
          }
        } catch (_) {}
        // 0b: unwrap + truncation repair + jsonrepair
        if (_jsonrepair) {
          try {
            const fixed = _jsonrepair(innerRepaired);
            const parsed = JSON.parse(fixed);
            const items = Array.isArray(parsed) ? parsed : extractFirstArray(parsed);
            if (items && items.length > 0) {
              _warn('AI JSON repair succeeded (strategy 0b: unwrap object + truncation repair + jsonrepair)', { rescued_items: items.length });
              if (outMeta) outMeta.truncated = true;
              if (Array.isArray(v)) { v.length = 0; v.push(...items); }
              return items;
            }
          } catch (_) {}
        }
      }
      // 0c: aggressive truncation (cut at the last })
      const innerRough = repairByLastBrace(innerArrayStr);
      if (innerRough && innerRough !== innerArrayStr) {
        try {
          const parsed = JSON.parse(innerRough);
          const items = Array.isArray(parsed) ? parsed : extractFirstArray(parsed);
          if (items && items.length > 0) {
            _warn('AI JSON repair succeeded (strategy 0c: unwrap object + aggressive truncation)', { rescued_items: items.length });
            if (outMeta) outMeta.truncated = true;
            if (Array.isArray(v)) { v.length = 0; v.push(...items); }
            return items;
          }
        } catch (_) {}
        // 0d: aggressive truncation + jsonrepair
        if (_jsonrepair) {
          try {
            const fixed = _jsonrepair(innerRough);
            const parsed = JSON.parse(fixed);
            const items = Array.isArray(parsed) ? parsed : extractFirstArray(parsed);
            if (items && items.length > 0) {
              _warn('AI JSON repair succeeded (strategy 0d: unwrap object + aggressive truncation + jsonrepair)', { rescued_items: items.length });
              if (outMeta) outMeta.truncated = true;
              if (Array.isArray(v)) { v.length = 0; v.push(...items); }
              return items;
            }
          } catch (_) {}
        }
      }
    }

    // Repair strategy 1: truncated array repair (for max_tokens truncation)
    // Find fully closed top-level elements via depth tracking, truncate and append ]
    const repaired = repairTruncatedJsonArray(jsonStr);
    if (repaired && repaired !== jsonStr) {
      // Strategy 1a: parse the truncation repair result directly
      try {
        const parsed = JSON.parse(repaired);
        _warn('AI JSON repair succeeded (strategy 1a: truncation repair)', {
          rescued_items: Array.isArray(parsed) ? parsed.length : 1,
          original_len: jsonStr.length,
          repaired_len: repaired.length,
        });
        if (outMeta) outMeta.truncated = true;
        if (Array.isArray(v)) {
          v.length = 0;
          v.push(...(Array.isArray(parsed) ? parsed : []));
        } else if (v && typeof v === 'object') {
          Object.assign(v, parsed);
        }
        return parsed;
      } catch (_) {}

      // Strategy 1b: the truncated result itself has small problems (e.g. an illegal character in the last field); use jsonrepair for the final fix
      if (_jsonrepair) {
        try {
          const fixed = _jsonrepair(repaired);
          const parsed = JSON.parse(fixed);
          _warn('AI JSON repair succeeded (strategy 1b: truncation repair + jsonrepair)', {
            rescued_items: Array.isArray(parsed) ? parsed.length : 1,
            original_len: jsonStr.length,
            repaired_len: repaired.length,
            fixed_len: fixed.length,
          });
          if (outMeta) outMeta.truncated = true;
          if (Array.isArray(v)) {
            v.length = 0;
            v.push(...(Array.isArray(parsed) ? parsed : []));
          } else if (v && typeof v === 'object') {
            Object.assign(v, parsed);
          }
          return parsed;
        } catch (_) {}
      }
    }

    // Strategies 1c/1d: aggressive truncation — when repairTruncatedJsonArray finds no complete top-level element
    // (the truncation happened inside the first object); force a cut at the last } and append ]
    const roughCut = repairByLastBrace(jsonStr);
    if (roughCut && roughCut !== jsonStr) {
      // Strategy 1c: parse the rough truncation result directly
      try {
        const parsed = JSON.parse(roughCut);
        if (Array.isArray(parsed) && parsed.length > 0) {
          _warn('AI JSON repair succeeded (strategy 1c: aggressive truncation repair)', {
            rescued_items: parsed.length,
            original_len: jsonStr.length,
            roughcut_len: roughCut.length,
          });
          if (outMeta) outMeta.truncated = true;
          if (Array.isArray(v)) {
            v.length = 0;
            v.push(...parsed);
          } else if (v && typeof v === 'object') {
            Object.assign(v, parsed);
          }
          return parsed;
        }
      } catch (_) {}

      // Strategy 1d: the rough truncation result still has small problems; hand it to jsonrepair for the final fix
      if (_jsonrepair) {
        try {
          const fixed = _jsonrepair(roughCut);
          const parsed = JSON.parse(fixed);
          if (Array.isArray(parsed) && parsed.length > 0) {
            _warn('AI JSON repair succeeded (strategy 1d: aggressive truncation repair + jsonrepair)', {
              rescued_items: parsed.length,
              original_len: jsonStr.length,
              roughcut_len: roughCut.length,
              fixed_len: fixed.length,
            });
            if (outMeta) outMeta.truncated = true;
            if (Array.isArray(v)) {
              v.length = 0;
              v.push(...parsed);
            } else if (v && typeof v === 'object') {
              Object.assign(v, parsed);
            }
            return parsed;
          }
        } catch (_) {}
      }
    }

    // Repair strategy 2: deep jsonrepair (full repair of the complete damaged string)
    if (_jsonrepair) {
      // Strategy 2a: jsonrepair directly
      try {
        const fixed = _jsonrepair(jsonStr);
        const parsed = JSON.parse(fixed);
        _warn('AI JSON repair succeeded (jsonrepair)', {
          rescued_items: Array.isArray(parsed) ? parsed.length : 1,
          original_len: jsonStr.length,
          fixed_len: fixed.length,
        });
        if (Array.isArray(v)) {
          v.length = 0;
          v.push(...(Array.isArray(parsed) ? parsed : []));
        } else if (v && typeof v === 'object') {
          Object.assign(v, parsed);
        }
        return parsed;
      } catch (_) {}

      // Strategy 2b: pre-process bare values that have a closing quote but no opening quote, then hand them to jsonrepair
      // Scenario: the AI generates "key": some value" instead of "key": "some value"
      try {
        const preFixed = fixUnquotedStringValues(jsonStr);
        if (preFixed !== jsonStr) {
          const fixed2 = _jsonrepair(preFixed);
          const parsed = JSON.parse(fixed2);
          _warn('AI JSON repair succeeded (pre-process bare value + jsonrepair)', {
            rescued_items: Array.isArray(parsed) ? parsed.length : 1,
            original_len: jsonStr.length,
            fixed_len: fixed2.length,
          });
          if (Array.isArray(v)) {
            v.length = 0;
            v.push(...(Array.isArray(parsed) ? parsed : []));
          } else if (v && typeof v === 'object') {
            Object.assign(v, parsed);
          }
          return parsed;
        }
      } catch (_) {}
    }

    throw new Error('JSON parsing failed: ' + err.message);
  }
}

/**
 * Extract an array from a safeParseAIJSON parse result.
 * Supports three common AI return formats:
 *   1. A plain array [...]
 *   2. A wrapper object {"scenes":[...]} / {"data":[...]} / {"  ":[...]} (any key, including a blank key)
 *   3. Returns null when nothing is found
 */
function extractFirstArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    for (const key of Object.keys(parsed)) {
      if (Array.isArray(parsed[key])) return parsed[key];
    }
  }
  return null;
}

module.exports = { safeParseAIJSON, extractJsonCandidate, repairTruncatedJsonArray, repairByLastBrace, extractFirstArray, escapeNewlinesInStrings, extractWrappedArrayStr, _jsonrepair };
