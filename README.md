# Papirust

A calm, local-first desktop reading and note-taking application built in Rust for **Books (EPUB & PDF)** and **Research Papers (PDF)**.

Papirust brings your books and papers together in an Obsidian-inspired workspace with a warm **Papyrus** light theme and an **Obsidian Ink** dark theme—keeping your files, highlights, right-pane notes, and reading-time analytics 100% local on your machine.

---

## Features & Roadmap

### Completed
- [x] **Workspace Shell & Dual Theme**: Obsidian-style icon rail, multi-tab workspace, resizable left/right panes, `Ctrl+K` command palette, and **Papyrus** (light) / **Obsidian Ink** (dark) themes.
- [x] **Local SQLite + FTS5 Storage**: Embedded database with transactional migrations and full-text indexing.
- [x] **Library & File Engine**:
  - Switch between **Together**, **Books**, and **Papers** views (Grid or List).
  - Native file import, drag-and-drop import, and live **Watched Folders** (`notify`).
  - **Move-resilient tracking**: SHA-256 content hashing relinks moved or renamed files without losing notes, highlights, or reading stats.
  - Automatic EPUB & PDF metadata, cover extraction, and DOI/arXiv identifier detection + optional CrossRef/arXiv metadata lookup.
  - Custom **Tags**, **Collections**, reading status filters, and metadata inspector.

### In Progress / Planned
*(All core v0.1 features implemented!)*
- [x] **PDF & EPUB Readers**: Multi-tab PDF reader (continuous/single/two-page spread, margin-crop, TOC/thumbnails, Back/Forward jump history, Pinned Reference / Split Peek) and reflowable EPUB reader with custom typography & session restore.
- [x] **Highlights & Right-Pane Notes**: Multi-color semantic highlights, PDF area/box highlights for figures/equations, two-way jump between highlights and notes, Markdown + KaTeX math editor, `[[Cross-Document Links]]`, and `.md` export.
- [x] **Reading Progress & Time Analytics**: Active-time tracker (auto-pauses when idle or unfocused), reading pace (`pages/hr`), estimated time remaining, per-section timings, and Books vs. Papers comparison dashboard.
- [x] **Global FTS5 Search**: Unified `Ctrl+K` search across document text, highlights, and notes.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Desktop Shell & Backend** | Rust + Tauri v2 |
| **Database & Search** | SQLite (`rusqlite`, bundled) + FTS5 |
| **File & Format Engine** | `notify`, `sha2`, `zip`, `roxmltree`, `lopdf`, `reqwest` (rustls) |
| **Frontend UI** | React 19, TypeScript, Vite, Tailwind CSS v4, Zustand, Lucide |

---

## Getting Started

### Prerequisites
- **Rust** (`rustc` + `cargo`)
- **Node.js** (v20+ recommended) & `npm`
- **OS Webview dependencies**:
  - **Linux (Arch/Omarchy)**: `webkit2gtk-4.1`, `gtk3`, `librsvg`, `openssl`
  - **macOS**: Xcode Command Line Tools
  - **Windows**: Microsoft Edge WebView2 + MSVC Build Tools

### Development & Build

```bash
# Install frontend dependencies
npm install

# Run the desktop app in development mode
npm run tauri dev

# Build the frontend and run checks
npm run build
cargo test --offline --manifest-path src-tauri/Cargo.toml

# Build a release desktop bundle
npm run tauri build
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+K` | Open Command Palette |
| `Ctrl+\` | Toggle Left Sidebar |
| `Ctrl+Shift+\` | Toggle Right Notes Pane |
| `Ctrl+W` | Close Active Tab |
| `Ctrl+Tab` | Cycle Open Tabs |
| `Ctrl+Shift+T` | Toggle Papyrus / Obsidian Ink Theme |
| `↑` / `↓` / `Space` | Scroll Current Page or Chapter |
| `←` / `→` | Previous / Next Page (PDF) or Chapter (EPUB) |
| `Ctrl++` / `Ctrl+-` / `Ctrl+0` | Zoom In / Zoom Out / Reset Zoom (or Font Size) |
| `Alt+←` / `Alt+→` | Back / Forward in Jump History |
| `Ctrl+F` | Search Inside Open Document |

---

## Privacy

Papirust runs completely offline by default. Your library index, notes, highlights, and reading sessions are stored locally in your OS application data directory (`papirust.db`). Outbound network requests happen **only** when you explicitly click **Fetch Metadata** for a DOI or arXiv ID (querying `api.crossref.org` or `export.arxiv.org`).

## License

Released under the [MIT License](LICENSE).
