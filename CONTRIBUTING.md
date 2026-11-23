# Contributing Guide

Thank you for your interest in LocalMiniDrama! All forms of contribution are welcome — bug reports, feature suggestions, or code.

---

## Table of Contents

- [Code of Conduct](#code-of-conduct)
- [Reporting Bugs](#reporting-bugs)
- [Feature Requests](#feature-requests)
- [Contributing Code](#contributing-code)
- [Development Setup](#development-setup)
- [Code Style](#code-style)
- [Commit Convention](#commit-convention)

---

## Code of Conduct

By participating, you agree to abide by our [Code of Conduct](CODE_OF_CONDUCT.md).

---

## Reporting Bugs

1. First search [Issues](../../issues) to check whether the same problem has already been reported
2. If not, click [New Issue](../../issues/new/choose) and pick the **Bug Report** template
3. Fill in complete reproduction steps, environment info, and screenshots where possible

---

## Feature Requests

1. Search [Issues](../../issues) for a similar suggestion
2. Create a new Issue using the **Feature Request** template
3. Describe the use case clearly — it helps us judge priority

---

## Contributing Code

### Basic Flow

```bash
# 1. Fork this repo, then clone your fork
git clone https://github.com/<your-username>/LocalMiniDrama.git
cd LocalMiniDrama

# 2. Create a feature branch (from main)
git checkout -b feature/your-feature-name
# or bugfix/your-bug-description

# 3. Develop and commit
git add .
git commit -m "feat: short description of the change"

# 4. Push the branch
git push origin feature/your-feature-name

# 5. Open a Pull Request on GitHub
```

### PR Requirements

- Branch off `main`
- One PR does one thing — don't mix unrelated changes
- Fill in every section of the PR template
- Test locally before submitting

---

## Development Setup

> Requires Node.js >= 18

### Start the Backend

```bash
cd backend-node
npm install
cp configs/config.example.yaml configs/config.yaml
# Edit config.yaml and fill in your AI API config
npm run migrate   # first run only, initializes the database
npm start         # default port 5679
```

### Start the Frontend

```bash
cd frontweb
npm install
npm run dev       # default port 3013
```

Open `http://localhost:3013` in your browser.

### One-Click Start (Windows)

Double-click `run_dev.bat` in the repo root to start the frontend and backend together.

See the [quickstart docs](docs/quickstart.md) for details.

---

## Code Style

- **Language**: plain JavaScript, no TypeScript
- **Frontend**: Vue 3 Composition API + Element Plus, following the existing component structure
- **Backend**: modular Express routes, matching the existing style in `src/routes/`
- **Naming**: camelCase for variables/functions, kebab-case for file names
- **Comments**: key logic should be commented in English

---

## Commit Convention

Follow the [Conventional Commits](https://www.conventionalcommits.org/) format:

```
<type>: <short description>

[optional body]
```

Common types:

| type | Meaning |
|------|------|
| `feat` | New feature |
| `fix` | Bug fix |
| `docs` | Documentation update |
| `style` | Code formatting (no logic change) |
| `refactor` | Refactoring |
| `perf` | Performance improvement |
| `chore` | Build / dependency / config change |

Examples:
```
feat: add batch storyboard generation
fix: fix missing video files when exporting ZIP
docs: update Volcengine config notes in the AI configuration guide
```

---

Thanks again for contributing! Feel free to open an issue or join the WeChat group if you have any questions.
