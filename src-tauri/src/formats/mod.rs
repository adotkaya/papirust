pub mod epub;
pub mod pdf;

use std::fs::File;
use std::io::Read;
use std::path::Path;

use regex::Regex;
use sha2::{Digest, Sha256};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum FormatError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("ZIP archive error: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("XML parse error: {0}")]
    Xml(#[from] roxmltree::Error),
    #[error("Unsupported format")]
    Unsupported,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocumentFormat {
    Pdf,
    Epub,
}

impl DocumentFormat {
    pub fn from_path(path: &Path) -> Option<Self> {
        let ext = path.extension()?.to_str()?.to_ascii_lowercase();
        match ext.as_str() {
            "pdf" => Some(Self::Pdf),
            "epub" => Some(Self::Epub),
            _ => None,
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pdf => "pdf",
            Self::Epub => "epub",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ExtractedCover {
    pub bytes: Vec<u8>,
    pub extension: String,
}

#[derive(Debug, Clone)]
pub struct ExtractedMetadata {
    pub title: String,
    pub authors: String,
    pub year: Option<i32>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
    pub page_count: i64,
    pub word_count: i64,
    pub cover: Option<ExtractedCover>,
    pub text_body: String,
}

pub fn compute_sha256(path: &Path) -> Result<String, FormatError> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn clean_filename_title(path: &Path) -> String {
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled");
    let normalized = stem.replace(['_', '-'], " ");
    let collapsed = normalized.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        "Untitled".to_string()
    } else {
        collapsed
    }
}

pub fn extract_year_from_str(input: &str) -> Option<i32> {
    let re = Regex::new(r"\b(19\d{2}|20\d{2}|2100)\b").ok()?;
    let cap = re.captures(input)?;
    let year: i32 = cap.get(1)?.as_str().parse().ok()?;
    if (1900..=2100).contains(&year) {
        Some(year)
    } else {
        None
    }
}

pub fn extract_doi_and_arxiv(text: &str) -> (Option<String>, Option<String>) {
    let doi_re = Regex::new(r"\b(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)").ok();
    let arxiv_explicit_re = Regex::new(r"(?i)(?:arxiv[:\s]+)(\d{4}\.\d{4,5}(?:v\d+)?)").ok();
    let arxiv_bare_re = Regex::new(r"\b(\d{4}\.\d{4,5}(?:v\d+)?)\b").ok();

    let doi = doi_re.and_then(|re| {
        re.captures(text).and_then(|cap| {
            let raw = cap.get(1)?.as_str();
            let trimmed = raw.trim_end_matches(['.', ',', ';', ')', ']']);
            if trimmed.len() > 8 {
                Some(trimmed.to_string())
            } else {
                None
            }
        })
    });

    let arxiv_id = arxiv_explicit_re
        .and_then(|re| {
            re.captures(text)
                .and_then(|cap| cap.get(1).map(|m| m.as_str().to_string()))
        })
        .or_else(|| {
            if text.to_ascii_lowercase().contains("arxiv") {
                arxiv_bare_re.and_then(|re| {
                    re.captures(text)
                        .and_then(|cap| cap.get(1).map(|m| m.as_str().to_string()))
                })
            } else {
                None
            }
        });

    (doi, arxiv_id)
}

pub fn extract_metadata(
    path: &Path,
    format: DocumentFormat,
) -> Result<ExtractedMetadata, FormatError> {
    match format {
        DocumentFormat::Epub => epub::extract_epub_metadata(path),
        DocumentFormat::Pdf => pdf::extract_pdf_metadata(path),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_doi_and_arxiv_handles_standard_identifiers() {
        let sample = "Published in NeurIPS 2017. DOI: 10.5555/3295222.3295349. arXiv:1706.03762v7";
        let (doi, arxiv) = extract_doi_and_arxiv(sample);
        assert_eq!(doi.as_deref(), Some("10.5555/3295222.3295349"));
        assert_eq!(arxiv.as_deref(), Some("1706.03762v7"));
    }

    #[test]
    fn clean_filename_title_normalizes_separators() {
        let p = Path::new("/tmp/attention_is-all_you-need.pdf");
        assert_eq!(clean_filename_title(p), "attention is all you need");
    }

    #[test]
    fn compute_sha256_is_deterministic() {
        let mut path = std::env::temp_dir();
        path.push(format!("papirust_hash_test_{}.bin", uuid::Uuid::new_v4()));
        std::fs::write(&path, b"papirust-content").expect("write temp file");
        let h1 = compute_sha256(&path).expect("hash 1");
        let h2 = compute_sha256(&path).expect("hash 2");
        let _ = std::fs::remove_file(&path);
        assert_eq!(h1, h2);
        assert_eq!(h1.len(), 64);
    }
}
