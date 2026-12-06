use std::time::Duration;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::formats::extract_year_from_str;

pub fn is_valid_doi(doi: &str) -> bool {
    let trimmed = doi.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('?')
        || trimmed.contains('#')
        || trimmed.contains('@')
        || trimmed.chars().any(char::is_whitespace)
    {
        return false;
    }
    let Ok(re) = Regex::new(r"^10\.\d{4,9}/[-._;()/:A-Za-z0-9]+$") else {
        return false;
    };
    re.is_match(trimmed)
}

pub fn is_valid_arxiv_id(arxiv_id: &str) -> bool {
    let trimmed = arxiv_id.trim();
    let Ok(re) =
        Regex::new(r"^(?:\d{4}\.\d{4,5}(?:v\d+)?|[a-z\-]+(?:\.[A-Z]{2})?/\d{7}(?:v\d+)?)$")
    else {
        return false;
    };
    re.is_match(trimmed)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaperMetadata {
    pub title: Option<String>,
    pub authors: Option<String>,
    pub year: Option<i32>,
    pub venue: Option<String>,
    pub doi: Option<String>,
    pub arxiv_id: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CrossRefEnvelope {
    message: CrossRefMessage,
}

#[derive(Debug, Deserialize)]
struct CrossRefMessage {
    title: Option<Vec<String>>,
    author: Option<Vec<CrossRefAuthor>>,
    #[serde(rename = "container-title")]
    container_title: Option<Vec<String>>,
    published: Option<CrossRefPublished>,
}

#[derive(Debug, Deserialize)]
struct CrossRefAuthor {
    given: Option<String>,
    family: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CrossRefPublished {
    #[serde(rename = "date-parts")]
    date_parts: Option<Vec<Vec<i32>>>,
}

pub async fn lookup_paper_metadata(
    doi: Option<String>,
    arxiv_id: Option<String>,
) -> Result<PaperMetadata, String> {
    let client = reqwest::Client::builder()
        .user_agent("Papirust/0.1 (desktop reader)")
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;

    if let Some(clean_doi) = doi
        .as_ref()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        if !is_valid_doi(&clean_doi) {
            return Err("Invalid DOI format".to_string());
        }
        let url = format!("https://api.crossref.org/works/{clean_doi}");
        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("CrossRef request failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("CrossRef returned status {}", resp.status()));
        }
        let parsed: CrossRefEnvelope = resp
            .json()
            .await
            .map_err(|e| format!("Failed to parse CrossRef response: {e}"))?;

        let msg = parsed.message;
        let title = msg
            .title
            .and_then(|v| v.into_iter().next())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let authors = msg.author.map(|list| {
            list.into_iter()
                .filter_map(|a| {
                    let full = match (a.given, a.family) {
                        (Some(g), Some(f)) => format!("{} {}", g.trim(), f.trim()),
                        (None, Some(f)) => f.trim().to_string(),
                        (Some(g), None) => g.trim().to_string(),
                        (None, None) => String::new(),
                    };
                    if full.is_empty() {
                        None
                    } else {
                        Some(full)
                    }
                })
                .collect::<Vec<_>>()
                .join(", ")
        });

        let venue = msg
            .container_title
            .and_then(|v| v.into_iter().next())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let year = msg
            .published
            .and_then(|p| p.date_parts)
            .and_then(|parts| parts.into_iter().next())
            .and_then(|first| first.into_iter().next());

        return Ok(PaperMetadata {
            title,
            authors: authors.filter(|s| !s.is_empty()),
            year,
            venue,
            doi: Some(clean_doi),
            arxiv_id,
        });
    }

    if let Some(clean_arxiv) = arxiv_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        if !is_valid_arxiv_id(&clean_arxiv) {
            return Err("Invalid arXiv ID format".to_string());
        }
        let url = format!("https://export.arxiv.org/api/query?id_list={clean_arxiv}");
        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("arXiv request failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("arXiv returned status {}", resp.status()));
        }
        let xml = resp
            .text()
            .await
            .map_err(|e| format!("Failed to read arXiv response: {e}"))?;
        let doc = roxmltree::Document::parse(&xml)
            .map_err(|e| format!("Failed to parse arXiv XML: {e}"))?;

        let entry = doc
            .descendants()
            .find(|n| n.is_element() && n.tag_name().name() == "entry")
            .ok_or_else(|| "No arXiv entry found for that ID".to_string())?;

        let title = entry
            .children()
            .find(|n| n.is_element() && n.tag_name().name() == "title")
            .and_then(|n| n.text())
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .filter(|s| !s.is_empty());

        let authors: Vec<String> = entry
            .children()
            .filter(|n| n.is_element() && n.tag_name().name() == "author")
            .filter_map(|author_node| {
                author_node
                    .children()
                    .find(|n| n.is_element() && n.tag_name().name() == "name")
                    .and_then(|n| n.text())
                    .map(|s| s.trim().to_string())
            })
            .collect();

        let year = entry
            .children()
            .find(|n| n.is_element() && n.tag_name().name() == "published")
            .and_then(|n| n.text())
            .and_then(extract_year_from_str);

        return Ok(PaperMetadata {
            title,
            authors: if authors.is_empty() {
                None
            } else {
                Some(authors.join(", "))
            },
            year,
            venue: Some("arXiv".to_string()),
            doi,
            arxiv_id: Some(clean_arxiv),
        });
    }

    Err("Provide a DOI or arXiv ID to look up metadata".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_doi_and_rejects_injection_payloads() {
        assert!(is_valid_doi("10.5555/3295222.3295349"));
        assert!(is_valid_doi("10.1145/3368089.3409741"));
        assert!(!is_valid_doi("../../admin"));
        assert!(!is_valid_doi("10.1000/foo?x=1"));
        assert!(!is_valid_doi("10.1000/foo#frag"));
        assert!(!is_valid_doi("10.1000/foo@evil.com"));
        assert!(!is_valid_doi("10.1000/foo bar"));
    }

    #[test]
    fn validates_arxiv_id_and_rejects_injection_payloads() {
        assert!(is_valid_arxiv_id("1706.03762"));
        assert!(is_valid_arxiv_id("1706.03762v7"));
        assert!(is_valid_arxiv_id("cs.CL/0501001"));
        assert!(!is_valid_arxiv_id("1706.03762&max_results=999"));
        assert!(!is_valid_arxiv_id("../../etc/passwd"));
    }
}
