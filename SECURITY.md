# Security Policy

## Security & Privacy Model

Papirust is a local-first desktop application:
- **No telemetry, analytics, or cloud sync.** All documents, highlights, notes, and reading metrics remain on your local filesystem.
- **Content Security Policy (CSP):** Enforced in `src-tauri/tauri.conf.json` to restrict script, style, and resource origins inside the Tauri webview.
- **Bounded File Parsing:** EPUB ZIP entries are read with strict per-entry size caps to guard against malformed/zip-bomb archives.
- **Cover Asset Isolation:** The `papirust-cover://` custom protocol validates filenames, canonicalizes paths inside the app's `covers` directory to prevent path traversal or symlink escapes, and sends `X-Content-Type-Options: nosniff`.
- **Validated Metadata Lookups:** Optional CrossRef (DOI) and arXiv lookups are only triggered by explicit user action and validate identifier syntax before making HTTPS requests via `rustls`.

## Reporting a Vulnerability

If you discover a security issue in Papirust, please avoid opening a public issue with exploit details. Instead, report it privately via **GitHub Security Advisories** on the repository (`Security` → `Advisories` → `Report a vulnerability`) or contact the maintainer directly.
