# Upstream Sync

This fork lives on branch `web-only-en-xai` and differs from upstream in three ways:

- **Web-only** — the Electron desktop app (`desktop/`) has been removed. The app runs in the browser: backend on port 5679, frontend on port 3013.
- **English** — all user-facing docs, UI text in `index.html`, and templates are translated to English. Code identifiers, API field names, model names, and URLs are unchanged.
- **xAI theme** — the frontend uses an xAI-inspired visual theme.

Upstream is [xuanyustudio/LocalMiniDrama](https://github.com/xuanyustudio/LocalMiniDrama).

## How to Sync with Upstream

```bash
# One-time setup (if the upstream remote is not configured yet)
git remote add upstream https://github.com/xuanyustudio/LocalMiniDrama.git

# Pull the latest upstream work
git fetch upstream
git merge upstream/main
```

## Resolving Conflicts

Upstream changes will often touch files that this fork has translated. When a merge conflicts in a translated file:

1. Take the upstream change, then re-apply the English translation to the affected lines.
2. Re-run a CJK scan over the translated files to make sure no Chinese slipped back in:

```bash
python3 -c "
import re, pathlib
pat = re.compile(r'[\u4e00-\u9fff]')
for p in pathlib.Path('.').rglob('*'):
    if '.git' in p.parts or p.is_dir():
        continue
    try:
        text = p.read_text(encoding='utf-8')
    except Exception:
        continue
    n = len(pat.findall(text))
    if n:
        print(f'{n:6d}  {p}')
"
```

3. If upstream adds a new desktop/Electron feature, it does not apply to this fork — skip it and keep the web-only setup (backend on 5679 + frontend on 3013).
