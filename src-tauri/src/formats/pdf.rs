use std::path::Path;

use lopdf::{Document, Object};

use super::{
    clean_filename_title, extract_doi_and_arxiv, extract_year_from_str, ExtractedMetadata,
    FormatError,
};

fn decode_pdf_string(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let utf16: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&utf16).trim().to_string();
    }
    String::from_utf8(bytes.to_vec())
        .unwrap_or_else(|_| bytes.iter().map(|&b| b as char).collect())
        .trim()
        .to_string()
}

fn info_field(doc: &Document, key: &[u8]) -> Option<String> {
    let info_ref = doc.trailer.get(b"Info").ok()?.as_reference().ok()?;
    let info_dict = doc.get_dictionary(info_ref).ok()?;
    let obj = info_dict.get(key).ok()?;
    match obj {
        Object::String(bytes, _) => {
            let s = decode_pdf_string(bytes);
            if s.is_empty() {
                None
            } else {
                Some(s)
            }
        }
        _ => None,
    }
}

pub fn extract_pdf_metadata(path: &Path) -> Result<ExtractedMetadata, FormatError> {
    let fallback_title = clean_filename_title(path);
    let filename_str = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default();

    let doc = match Document::load(path) {
        Ok(d) => d,
        Err(_) => {
            let (doi, arxiv_id) = extract_doi_and_arxiv(filename_str);
            return Ok(ExtractedMetadata {
                title: fallback_title,
                authors: String::new(),
                year: extract_year_from_str(filename_str),
                doi,
                arxiv_id,
                page_count: 0,
                word_count: 0,
                cover: None,
                text_body: String::new(),
            });
        }
    };

    let pages = doc.get_pages();
    let page_count = pages.len() as i64;

    let title = info_field(&doc, b"Title").unwrap_or(fallback_title);
    let authors = info_field(&doc, b"Author").unwrap_or_default();
    let year = info_field(&doc, b"CreationDate")
        .as_deref()
        .and_then(extract_year_from_str)
        .or_else(|| extract_year_from_str(filename_str));

    let file_size_bytes = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    const MAX_EXTRACT_FILE_BYTES: u64 = 50 * 1024 * 1024;
    let sample_pages: Vec<u32> = if file_size_bytes > MAX_EXTRACT_FILE_BYTES {
        Vec::new()
    } else {
        pages.keys().copied().take(5).collect()
    };
    const MAX_BODY_CHARS: usize = 80_000;
    let raw_text = if sample_pages.is_empty() {
        String::new()
    } else {
        doc.extract_text(&sample_pages).unwrap_or_default()
    };

    let text_body: String = raw_text.chars().take(MAX_BODY_CHARS).collect();
    let word_count = text_body.split_whitespace().count() as i64;

    let identifier_haystack = format!("{filename_str}\n{text_body}");
    let (doi, arxiv_id) = extract_doi_and_arxiv(&identifier_haystack);

    Ok(ExtractedMetadata {
        title,
        authors,
        year,
        doi,
        arxiv_id,
        page_count,
        word_count,
        cover: None,
        text_body,
    })
}
