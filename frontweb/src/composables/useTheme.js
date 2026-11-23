import { ref } from 'vue'

// Dark-only theme. The app has no light mode (see styles/theme.css):
// `isDark` is always true and `toggle` is a no-op, kept only so
// existing callers of useTheme() keep working unchanged.
const STORAGE_KEY = 'lmd-theme'
const isDark = ref(true)

function apply() {
  document.documentElement.classList.remove('light')
  document.documentElement.classList.add('dark')
  try {
    localStorage.setItem(STORAGE_KEY, 'dark')
  } catch {
    // Storage unavailable (e.g. private mode) — theme still applies.
  }
}

// Apply immediately on import, before mount.
apply()

export function useTheme() {
  function toggle() {
    // No-op: dark only, there is no light mode to switch to.
  }
  return { isDark, toggle }
}
