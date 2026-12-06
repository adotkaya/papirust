use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::Path;

use zip::ZipArchive;

use super::{
    clean_filename_title, extract_doi_and_arxiv, extract_year_from_str, ExtractedCover,
    ExtractedMetadata, FormatError,
};

struct ManifestItem {
    href: String,
    media_type: String,
    properties: String,
}

fn resolve_zip_path(base_dir: &str, href: &str) -> String {
    let cleaned = href.split('#').next().unwrap_or(href).trim_start_matches('/');
    if base_dir.is_empty() {
        cleaned.to_string()
    } else {
        format!("{}/{}", base_dir.trim_end_matches('/'), cleaned)
    }
}

fn extension_from_media_type(media_type: &str, href: &str) -> String {
    match media_type {
        "image/png" => "png".to_string(),
        "image/webp" => "webp".to_string(),
        "image/gif" => "gif".to_string(),
        "image/jpeg" | "image/jpg" => "jpg".to_string(),
        _ => match Path::new(href)
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .as_deref()
        {
            Some("png") => "png".to_string(),
            Some("webp") => "webp".to_string(),
            Some("gif") => "gif".to_string(),
            Some("jpg" | "jpeg") => "jpg".to_string(),
            _ => "jpg".to_string(),
        },
    }
}

fn strip_xml_tags(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() / 2);
    let mut in_tag = false;
    let mut prev_space = true;
    for ch in raw.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                if !prev_space {
                    out.push(' ');
                    prev_space = true;
                }
            }
            c if !in_tag => {
                if c.is_whitespace() {
                    if !prev_space {
                        out.push(' ');
                        prev_space = true;
                    }
                } else {
                    out.push(c);
                    prev_space = false;
                }
            }
            _ => {}
        }
    }
    out.trim().to_string()
}

const MAX_ZIP_ENTRY_BYTES: u64 = 10 * 1024 * 1024;

fn read_zip_string(archive: &mut ZipArchive<File>, entry_name: &str) -> Option<String> {
    let entry = archive.by_name(entry_name).ok()?;
    let mut buf = String::new();
    entry.take(MAX_ZIP_ENTRY_BYTES).read_to_string(&mut buf).ok()?;
    Some(buf)
}

fn read_zip_bytes(archive: &mut ZipArchive<File>, entry_name: &str) -> Option<Vec<u8>> {
    let entry = archive.by_name(entry_name).ok()?;
    let mut buf = Vec::new();
    entry.take(MAX_ZIP_ENTRY_BYTES).read_to_end(&mut buf).ok()?;
    Some(buf)
}

pub fn extract_epub_metadata(path: &Path) -> Result<ExtractedMetadata, FormatError> {
    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)?;

    let container_xml = read_zip_string(&mut archive, "META-INF/container.xml")
        .ok_or(FormatError::Unsupported)?;
    let container_doc = roxmltree::Document::parse(&container_xml)?;

    let opf_path = container_doc
        .descendants()
        .find(|n| n.has_tag_name("rootfile"))
        .and_then(|n| n.attribute("full-path"))
        .ok_or(FormatError::Unsupported)?
        .to_string();

    let opf_dir = opf_path
        .rsplit_once('/')
        .map(|(dir, _)| dir.to_string())
        .unwrap_or_default();

    let opf_xml = read_zip_string(&mut archive, &opf_path).ok_or(FormatError::Unsupported)?;
    let opf_doc = roxmltree::Document::parse(&opf_xml)?;

    let mut title = String::new();
    let mut creators: Vec<String> = Vec::new();
    let mut year: Option<i32> = None;
    let mut meta_cover_id: Option<String> = None;

    for node in opf_doc.descendants().filter(|n| n.is_element()) {
        let local = node.tag_name().name();
        if local == "title" && title.is_empty() {
            if let Some(t) = node.text() {
                let trimmed = t.trim();
                if !trimmed.is_empty() {
                    title = trimmed.to_string();
                }
            }
        } else if local == "creator" {
            if let Some(c) = node.text() {
                let trimmed = c.trim();
                if !trimmed.is_empty() {
                    creators.push(trimmed.to_string());
                }
            }
        } else if local == "date" && year.is_none() {
            if let Some(d) = node.text() {
                year = extract_year_from_str(d);
            }
        } else if local == "meta" && node.attribute("name") == Some("cover") {
            meta_cover_id = node.attribute("content").map(|s| s.to_string());
        }
    }

    if title.is_empty() {
        title = clean_filename_title(path);
    }

    let mut manifest: HashMap<String, ManifestItem> = HashMap::new();
    for node in opf_doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name() == "item")
    {
        if let (Some(id), Some(href)) = (node.attribute("id"), node.attribute("href")) {
            manifest.insert(
                id.to_string(),
                ManifestItem {
                    href: href.to_string(),
                    media_type: node.attribute("media-type").unwrap_or("").to_string(),
                    properties: node.attribute("properties").unwrap_or("").to_string(),
                },
            );
        }
    }

    // Locate cover image via meta[name=cover], properties=cover-image, or manifest fallback.
    let cover_item = meta_cover_id
        .as_deref()
        .and_then(|id| manifest.get(id))
        .or_else(|| {
            manifest
                .values()
                .find(|item| item.properties.split_whitespace().any(|p| p == "cover-image"))
        })
        .or_else(|| {
            manifest.iter().find_map(|(id, item)| {
                let is_img = item.media_type.starts_with("image/");
                let looks_cover = id.to_ascii_lowercase().contains("cover")
                    || item.href.to_ascii_lowercase().contains("cover");
                if is_img && looks_cover {
                    Some(item)
                } else {
                    None
                }
            })
        });

    let cover = cover_item.and_then(|item| {
        let zip_entry = resolve_zip_path(&opf_dir, &item.href);
        let bytes = read_zip_bytes(&mut archive, &zip_entry)?;
        Some(ExtractedCover {
            bytes,
            extension: extension_from_media_type(&item.media_type, &item.href),
        })
    });

    let spine_ids: Vec<String> = opf_doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name() == "itemref")
        .filter_map(|n| n.attribute("idref").map(|s| s.to_string()))
        .collect();

    let page_count = spine_ids.len() as i64;
    let mut word_count: i64 = 0;
    let mut text_body = String::new();
    const MAX_BODY_CHARS: usize = 200_000;

    for idref in spine_ids {
        if let Some(item) = manifest.get(&idref) {
            let zip_entry = resolve_zip_path(&opf_dir, &item.href);
            if let Some(xhtml) = read_zip_string(&mut archive, &zip_entry) {
                let plain = strip_xml_tags(&xhtml);
                word_count += plain.split_whitespace().count() as i64;
                if text_body.len() < MAX_BODY_CHARS && !plain.is_empty() {
                    if !text_body.is_empty() {
                        text_body.push('\n');
                    }
                    let remaining = MAX_BODY_CHARS - text_body.len();
                    if plain.len() <= remaining {
                        text_body.push_str(&plain);
                    } else {
                        let clipped: String = plain.chars().take(remaining).collect();
                        text_body.push_str(&clipped);
                    }
                }
            }
        }
    }

    let (doi, arxiv_id) = extract_doi_and_arxiv(&text_body);

    Ok(ExtractedMetadata {
        title,
        authors: creators.join(", "),
        year,
        doi,
        arxiv_id,
        page_count,
        word_count,
        cover,
        text_body,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    #[test]
    fn parses_minimal_epub_metadata_cover_and_text() {
        let mut path = std::env::temp_dir();
        path.push(format!("papirust_test_{}.epub", uuid::Uuid::new_v4()));

        {
            let file = File::create(&path).expect("create temp epub");
            let mut zip = zip::ZipWriter::new(file);
            let opts = SimpleFileOptions::default();

            zip.start_file("META-INF/container.xml", opts).unwrap();
            zip.write_all(
                br#"<?xml version="1.0"?>
                <container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                  <rootfiles>
                    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
                  </rootfiles>
                </container>"#,
            )
            .unwrap();

            zip.start_file("OEBPS/content.opf", opts).unwrap();
            zip.write_all(
                br#"<?xml version="1.0" encoding="utf-8"?>
                <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
                  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
                    <dc:title>Meditations on Rust</dc:title>
                    <dc:creator>Marcus Aurelius</dc:creator>
                    <dc:date>2024-05-01</dc:date>
                  </metadata>
                  <manifest>
                    <item id="cover-img" href="images/cover.png" media-type="image/png" properties="cover-image"/>
                    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
                  </manifest>
                  <spine>
                    <itemref idref="ch1"/>
                  </spine>
                </package>"#,
            )
            .unwrap();

            zip.start_file("OEBPS/images/cover.png", opts).unwrap();
            zip.write_all(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
                .unwrap();

            zip.start_file("OEBPS/ch1.xhtml", opts).unwrap();
            zip.write_all(
                br#"<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Chapter One</h1><p>Calm reading on papyrus paper.</p></body></html>"#,
            )
            .unwrap();

            zip.finish().unwrap();
        }

        let meta = extract_epub_metadata(&path).expect("extract epub");
        let _ = std::fs::remove_file(&path);

        assert_eq!(meta.title, "Meditations on Rust");
        assert_eq!(meta.authors, "Marcus Aurelius");
        assert_eq!(meta.year, Some(2024));
        assert_eq!(meta.page_count, 1);
        assert!(meta.word_count >= 6);
        assert!(meta.text_body.contains("Calm reading on papyrus paper"));
        let cover = meta.cover.expect("cover extracted");
        assert_eq!(cover.extension, "png");
        assert_eq!(cover.bytes.len(), 8);
    }
}
