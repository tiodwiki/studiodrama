# Security Policy

## Supported Versions

Security fixes are only provided for the latest release.

| Version | Support |
|---------------|---------|
| Latest | ✅ Supported |
| Older  | ❌ Not supported |

## Reporting a Vulnerability

**Please do NOT report security vulnerabilities via public Issues.**

### Contact

If you discover a security vulnerability, please contact us privately:

- **GitHub Security Advisory**: on the repo page, go to the [Security](../../security/advisories/new) tab → Report a vulnerability
- **WeChat**: add the author on WeChat via the QR code in the README and send a private message

### Response Process

1. We will confirm receipt within **3 business days**
2. Assess the severity and plan a fix
3. After the fix, release a new version and note it in the Changelog (without disclosing details)
4. Thank the reporter (with credit in the Changelog if they wish)

### Notes

This is a **local web application** with no server-side data transfer. Users' AI API keys and project data are stored locally and never pass through any third-party server. Security risks are mainly related to local file access, outbound AI API requests, and known dependency vulnerabilities.
