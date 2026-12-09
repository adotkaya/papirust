/// Ordered list of SQLite schema migrations: `(version, name, sql)`.
pub const MIGRATIONS: &[(i64, &str, &str)] = &[
    (
    1,
    "001_initial_schema",
    r#"
    CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY,
        file_path TEXT NOT NULL UNIQUE,
        content_hash TEXT NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('book', 'paper')),
        format TEXT NOT NULL CHECK(format IN ('pdf', 'epub')),
        title TEXT NOT NULL,
        authors TEXT NOT NULL DEFAULT '',
        year INTEGER,
        venue TEXT,
        doi TEXT,
        arxiv_id TEXT,
        cover_path TEXT,
        page_count INTEGER NOT NULL DEFAULT 0,
        word_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'unread' CHECK(status IN ('unread', 'reading', 'finished', 'archived')),
        progress_pct REAL NOT NULL DEFAULT 0.0,
        last_location TEXT,
        total_active_seconds INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_opened_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_documents_hash ON documents(content_hash);
    CREATE INDEX IF NOT EXISTS idx_documents_kind ON documents(kind);
    CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);
    CREATE INDEX IF NOT EXISTS idx_documents_last_opened ON documents(last_opened_at);

    CREATE TABLE IF NOT EXISTS tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        color TEXT
    );

    CREATE TABLE IF NOT EXISTS document_tags (
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
        PRIMARY KEY (document_id, tag_id)
    );

    CREATE TABLE IF NOT EXISTS collections (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS collection_documents (
        collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        added_at TEXT NOT NULL,
        PRIMARY KEY (collection_id, document_id)
    );

    CREATE TABLE IF NOT EXISTS watched_folders (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        default_kind TEXT NOT NULL DEFAULT 'book' CHECK(default_kind IN ('book', 'paper')),
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS highlights (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        color TEXT NOT NULL DEFAULT 'amber',
        kind TEXT NOT NULL DEFAULT 'text' CHECK(kind IN ('text', 'area')),
        page_number INTEGER,
        location_json TEXT NOT NULL,
        quote_text TEXT NOT NULL DEFAULT '',
        note_md TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_highlights_document ON highlights(document_id);

    CREATE TABLE IF NOT EXISTS document_notes (
        document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        content_md TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS note_links (
        source_doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        target_doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        PRIMARY KEY (source_doc_id, target_doc_id)
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        page_number INTEGER,
        location_json TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bookmarks_document ON bookmarks(document_id);

    CREATE TABLE IF NOT EXISTS reading_sessions (
        id TEXT PRIMARY KEY,
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL,
        active_seconds INTEGER NOT NULL DEFAULT 0,
        start_progress_pct REAL NOT NULL DEFAULT 0.0,
        end_progress_pct REAL NOT NULL DEFAULT 0.0,
        pages_covered INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_document ON reading_sessions(document_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_started_at ON reading_sessions(started_at);

    CREATE TABLE IF NOT EXISTS page_timings (
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        section_key TEXT NOT NULL,
        section_label TEXT NOT NULL DEFAULT '',
        active_seconds INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (document_id, section_key)
    );

    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
        entity_type,
        entity_id,
        document_id,
        title,
        body,
        tokenize='unicode61 remove_diacritics 2'
    );
    "#,
    ),
    (
        2,
        "002_library_folders",
        r#"
        CREATE TABLE IF NOT EXISTS folders (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE,
            created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id);

        ALTER TABLE documents ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;

        CREATE INDEX IF NOT EXISTS idx_documents_folder ON documents(folder_id);
        "#,
    ),
];
