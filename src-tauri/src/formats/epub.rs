use std::collections::HashMap;
use std::fs::File;
use std::io::Read;
use std::path::Path;

use regex::Regex;
use serde::Serialize;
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
    let cleaned = href.split('#').next().unwrap_or(href).trim();
    if cleaned.starts_with('/') {
        return cleaned.trim_start_matches('/').to_string();
    }
    let mut parts: Vec<&str> = if base_dir.is_empty() {
        Vec::new()
    } else {
        base_dir
            .trim_matches('/')
            .split('/')
            .filter(|s| !s.is_empty())
            .collect()
    };
    for seg in cleaned.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    parts.join("/")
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpubSpineItem {
    pub index: usize,
    pub id: String,
    pub href: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpubTocItem {
    pub title: String,
    pub href: String,
    pub spine_index: Option<usize>,
    pub children: Vec<EpubTocItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpubManifest {
    pub spine: Vec<EpubSpineItem>,
    pub toc: Vec<EpubTocItem>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpubChapter {
    pub spine_index: usize,
    pub title: String,
    pub html: String,
}

struct ParsedOpf {
    opf_dir: String,
    manifest: HashMap<String, ManifestItem>,
    spine_ids: Vec<String>,
    nav_href: Option<String>,
    ncx_href: Option<String>,
}

fn parse_opf(archive: &mut ZipArchive<File>) -> Result<ParsedOpf, FormatError> {
    let container_xml = read_zip_string(archive, "META-INF/container.xml")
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

    let opf_xml = read_zip_string(archive, &opf_path).ok_or(FormatError::Unsupported)?;
    let opf_doc = roxmltree::Document::parse(&opf_xml)?;

    let mut manifest: HashMap<String, ManifestItem> = HashMap::new();
    let mut nav_href: Option<String> = None;
    let mut ncx_href: Option<String> = None;

    for node in opf_doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name() == "item")
    {
        if let (Some(id), Some(href)) = (node.attribute("id"), node.attribute("href")) {
            let media_type = node.attribute("media-type").unwrap_or("").to_string();
            let properties = node.attribute("properties").unwrap_or("").to_string();
            if properties.split_whitespace().any(|p| p == "nav") {
                nav_href = Some(href.to_string());
            }
            if media_type == "application/x-dtbncx+xml" {
                ncx_href = Some(href.to_string());
            }
            manifest.insert(
                id.to_string(),
                ManifestItem {
                    href: href.to_string(),
                    media_type,
                    properties,
                },
            );
        }
    }

    let spine_ids: Vec<String> = opf_doc
        .descendants()
        .filter(|n| n.is_element() && n.tag_name().name() == "itemref")
        .filter_map(|n| n.attribute("idref").map(|s| s.to_string()))
        .collect();

    Ok(ParsedOpf {
        opf_dir,
        manifest,
        spine_ids,
        nav_href,
        ncx_href,
    })
}

fn collect_nav_list(
    ol_node: roxmltree::Node<'_, '_>,
    nav_dir: &str,
    spine_map: &HashMap<String, usize>,
) -> Vec<EpubTocItem> {
    let mut items = Vec::new();
    for li in ol_node
        .children()
        .filter(|n| n.is_element() && n.tag_name().name() == "li")
    {
        let link = li
            .children()
            .find(|n| n.is_element() && n.tag_name().name() == "a");
        let span = li
            .children()
            .find(|n| n.is_element() && n.tag_name().name() == "span");

        let title = link
            .or(span)
            .map(|n| {
                n.descendants()
                    .filter_map(|d| d.text())
                    .collect::<Vec<_>>()
                    .join(" ")
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .unwrap_or_default();

        let raw_href = link.and_then(|n| n.attribute("href")).unwrap_or("");
        let resolved_zip = if raw_href.is_empty() {
            String::new()
        } else {
            resolve_zip_path(nav_dir, raw_href)
        };
        let fragment = raw_href
            .split_once('#')
            .map(|(_, f)| format!("#{f}"))
            .unwrap_or_default();
        let full_href = format!("{resolved_zip}{fragment}");
        let spine_index = spine_map.get(&resolved_zip).copied();

        let children = li
            .children()
            .find(|n| n.is_element() && n.tag_name().name() == "ol")
            .map(|sub_ol| collect_nav_list(sub_ol, nav_dir, spine_map))
            .unwrap_or_default();

        if !title.is_empty() {
            items.push(EpubTocItem {
                title,
                href: full_href,
                spine_index,
                children,
            });
        }
    }
    items
}

fn collect_ncx_points(
    parent: roxmltree::Node<'_, '_>,
    ncx_dir: &str,
    spine_map: &HashMap<String, usize>,
) -> Vec<EpubTocItem> {
    let mut items = Vec::new();
    for np in parent
        .children()
        .filter(|n| n.is_element() && n.tag_name().name() == "navPoint")
    {
        let title = np
            .children()
            .find(|n| n.is_element() && n.tag_name().name() == "navLabel")
            .and_then(|nl| {
                nl.descendants()
                    .find(|n| n.is_element() && n.tag_name().name() == "text")
            })
            .and_then(|t| t.text())
            .map(|s| s.split_whitespace().collect::<Vec<_>>().join(" "))
            .unwrap_or_default();

        let raw_src = np
            .children()
            .find(|n| n.is_element() && n.tag_name().name() == "content")
            .and_then(|c| c.attribute("src"))
            .unwrap_or("");

        let resolved_zip = if raw_src.is_empty() {
            String::new()
        } else {
            resolve_zip_path(ncx_dir, raw_src)
        };
        let fragment = raw_src
            .split_once('#')
            .map(|(_, f)| format!("#{f}"))
            .unwrap_or_default();
        let full_href = format!("{resolved_zip}{fragment}");
        let spine_index = spine_map.get(&resolved_zip).copied();

        let children = collect_ncx_points(np, ncx_dir, spine_map);
        if !title.is_empty() {
            items.push(EpubTocItem {
                title,
                href: full_href,
                spine_index,
                children,
            });
        }
    }
    items
}

pub fn load_epub_manifest(path: &Path) -> Result<EpubManifest, FormatError> {
    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)?;
    let parsed = parse_opf(&mut archive)?;

    let mut spine = Vec::new();
    let mut spine_map: HashMap<String, usize> = HashMap::new();

    for (idx, idref) in parsed.spine_ids.iter().enumerate() {
        if let Some(item) = parsed.manifest.get(idref) {
            let zip_href = resolve_zip_path(&parsed.opf_dir, &item.href);
            spine_map.insert(zip_href.clone(), idx);
            let label = Path::new(&item.href)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("Chapter")
                .replace(['_', '-'], " ");
            spine.push(EpubSpineItem {
                index: idx,
                id: idref.clone(),
                href: zip_href,
                title: format!("{} {}", idx + 1, label),
            });
        }
    }

    let mut toc: Vec<EpubTocItem> = Vec::new();

    if let Some(nav_href) = &parsed.nav_href {
        let nav_zip = resolve_zip_path(&parsed.opf_dir, nav_href);
        let nav_dir = nav_zip
            .rsplit_once('/')
            .map(|(d, _)| d)
            .unwrap_or("");
        if let Some(nav_xml) = read_zip_string(&mut archive, &nav_zip) {
            if let Ok(nav_doc) = roxmltree::Document::parse(&nav_xml) {
                let toc_nav = nav_doc.descendants().find(|n| {
                    n.is_element()
                        && n.tag_name().name() == "nav"
                        && n.attributes().any(|a| a.value() == "toc")
                });
                if let Some(nav) = toc_nav {
                    if let Some(ol) = nav
                        .children()
                        .find(|n| n.is_element() && n.tag_name().name() == "ol")
                    {
                        toc = collect_nav_list(ol, nav_dir, &spine_map);
                    }
                }
            }
        }
    }

    if toc.is_empty() {
        if let Some(ncx_href) = &parsed.ncx_href {
            let ncx_zip = resolve_zip_path(&parsed.opf_dir, ncx_href);
            let ncx_dir = ncx_zip
                .rsplit_once('/')
                .map(|(d, _)| d)
                .unwrap_or("");
            if let Some(ncx_xml) = read_zip_string(&mut archive, &ncx_zip) {
                if let Ok(ncx_doc) = roxmltree::Document::parse(&ncx_xml) {
                    if let Some(nav_map) = ncx_doc
                        .descendants()
                        .find(|n| n.is_element() && n.tag_name().name() == "navMap")
                    {
                        toc = collect_ncx_points(nav_map, ncx_dir, &spine_map);
                    }
                }
            }
        }
    }

    if toc.is_empty() {
        toc = spine
            .iter()
            .map(|s| EpubTocItem {
                title: s.title.clone(),
                href: s.href.clone(),
                spine_index: Some(s.index),
                children: Vec::new(),
            })
            .collect();
    }

    Ok(EpubManifest { spine, toc })
}

fn extract_body_inner(xhtml: &str) -> String {
    let body_re = Regex::new(r"(?is)<body[^>]*>(.*)</body>").ok();
    if let Some(re) = body_re {
        if let Some(cap) = re.captures(xhtml) {
            if let Some(m) = cap.get(1) {
                return m.as_str().to_string();
            }
        }
    }
    xhtml.to_string()
}

fn sanitize_and_rewrite_html(
    raw_html: &str,
    chapter_dir: &str,
    doc_id: &str,
    asset_base_url: &str,
) -> String {
    let mut html = extract_body_inner(raw_html);

    for tag in ["script", "iframe", "object"] {
        let pattern = format!(r"(?is)<{tag}\b[^>]*>.*?</{tag}>");
        if let Ok(re) = Regex::new(&pattern) {
            html = re.replace_all(&html, "").into_owned();
        }
    }
    if let Ok(re) = Regex::new(r"(?is)<embed\b[^>]*?/?>") {
        html = re.replace_all(&html, "").into_owned();
    }
    if let Ok(re) = Regex::new(r#"(?is)\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)"#) {
        html = re.replace_all(&html, "").into_owned();
    }
    if let Ok(re) = Regex::new(r"(?is)javascript\s*:") {
        html = re.replace_all(&html, "blocked:").into_owned();
    }

    let base = asset_base_url.trim_end_matches('/');
    if let Ok(img_re) =
        Regex::new(r#"(?is)(<(?:img|image)\b[^>]*?\b(?:src|href|xlink:href)\s*=\s*)(["'])([^"']+)["']"#)
    {
        html = img_re
            .replace_all(&html, |caps: &regex::Captures<'_>| {
                let prefix = &caps[1];
                let quote = &caps[2];
                let url = caps[3].trim();
                if url.starts_with("http://")
                    || url.starts_with("https://")
                    || url.starts_with("data:")
                    || url.starts_with("papirust-epub:")
                {
                    format!("{prefix}{quote}{url}{quote}")
                } else {
                    let resolved = resolve_zip_path(chapter_dir, url);
                    format!("{prefix}{quote}{base}/{doc_id}/{resolved}{quote}")
                }
            })
            .into_owned();
    }

    html
}

fn sanitize_and_scope_css(raw_css: &str) -> String {
    let mut css = if let Ok(re) = Regex::new(r"(?s)/\*.*?\*/") {
        re.replace_all(raw_css, "").into_owned()
    } else {
        raw_css.to_string()
    };

    // Drop @import / @charset / @namespace statements.
    if let Ok(re) = Regex::new(r"(?im)@(?:import|charset|namespace)\b[^;]*;") {
        css = re.replace_all(&css, "").into_owned();
    }

    // Drop @page / @font-face blocks.
    if let Ok(re) = Regex::new(r"(?is)@(?:page|font-face)\b[^{]*\{[^{}]*\}") {
        css = re.replace_all(&css, "").into_owned();
    }

    // Drop nested @media / @supports wrappers so simple rule parser stays flat.
    if let Ok(re) = Regex::new(r"(?is)@[a-z-]+\b[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}") {
        css = re.replace_all(&css, "").into_owned();
    }

    let rule_re = match Regex::new(r"(?s)([^{}@]+?)\{([^{}]*)\}") {
        Ok(r) => r,
        Err(_) => return String::new(),
    };

    const ALLOWED_PROPS: &[&str] = &[
        "margin-left",
        "margin-right",
        "padding-left",
        "padding-right",
        "text-indent",
        "text-align",
        "font-weight",
        "font-style",
        "text-decoration",
        "list-style",
        "list-style-type",
        "vertical-align",
        "white-space",
        "text-transform",
        "letter-spacing",
    ];

    let mut out = String::new();
    for cap in rule_re.captures_iter(&css) {
        let raw_selectors = cap[1].trim();
        let raw_body = cap[2].trim();
        if raw_selectors.is_empty() || raw_body.is_empty() {
            continue;
        }

        let mut safe_decls: Vec<String> = Vec::new();
        for decl in raw_body.split(';') {
            let Some((prop_raw, val_raw)) = decl.split_once(':') else {
                continue;
            };
            let prop = prop_raw.trim().to_ascii_lowercase();
            let val = val_raw.trim();
            if val.is_empty() {
                continue;
            }
            let val_lower = val.to_ascii_lowercase();
            if val_lower.contains("url(")
                || val_lower.contains("expression(")
                || val_lower.contains("@import")
                || val_lower.contains("javascript:")
                || val_lower.contains("</style")
            {
                continue;
            }

            if prop == "margin" {
                let parts: Vec<&str> = val.split_whitespace().collect();
                let (mr, ml) = match parts.len() {
                    1 => (Some(parts[0]), Some(parts[0])),
                    2 => (Some(parts[1]), Some(parts[1])),
                    3 => (Some(parts[1]), Some(parts[1])),
                    4 => (Some(parts[1]), Some(parts[3])),
                    _ => (None, None),
                };
                if let Some(left) = ml {
                    if !matches!(left, "0" | "0px" | "0em" | "0pt" | "0rem") {
                        safe_decls.push(format!("margin-left: {left}"));
                    }
                }
                if let Some(right) = mr {
                    if !matches!(right, "0" | "0px" | "0em" | "0pt" | "0rem") {
                        safe_decls.push(format!("margin-right: {right}"));
                    }
                }
                continue;
            }

            if ALLOWED_PROPS.contains(&prop.as_str()) {
                safe_decls.push(format!("{prop}: {val}"));
            }
        }

        if safe_decls.is_empty() {
            continue;
        }

        let scoped_selectors: Vec<String> = raw_selectors
            .split(',')
            .filter_map(|sel| {
                let s = sel.trim();
                if s.is_empty()
                    || matches!(s.to_ascii_lowercase().as_str(), "html" | "body" | "*" | ":root")
                {
                    return None;
                }
                Some(format!(".epub-content {s}"))
            })
            .collect();

        if scoped_selectors.is_empty() {
            continue;
        }

        let rule = format!("{} {{ {}; }}\n", scoped_selectors.join(", "), safe_decls.join("; "));
        if out.len() + rule.len() > 64 * 1024 {
            break;
        }
        out.push_str(&rule);
    }

    out
}

fn extract_safe_scoped_css(
    raw_xhtml: &str,
    archive: &mut ZipArchive<File>,
    chapter_dir: &str,
) -> String {
    let mut combined = String::new();

    if let Ok(link_re) = Regex::new(r#"(?is)<link\b[^>]*>"#) {
        let href_re = Regex::new(r#"(?is)\bhref\s*=\s*["']([^"']+)["']"#).ok();
        let rel_re = Regex::new(r#"(?is)\brel\s*=\s*["']([^"']+)["']"#).ok();
        for m in link_re.find_iter(raw_xhtml) {
            let tag = m.as_str();
            let is_css_rel = rel_re
                .as_ref()
                .and_then(|r| r.captures(tag))
                .map(|c| c[1].to_ascii_lowercase().contains("stylesheet"))
                .unwrap_or(false);
            if let Some(href) = href_re
                .as_ref()
                .and_then(|r| r.captures(tag))
                .and_then(|c| c.get(1))
                .map(|m| m.as_str().trim())
            {
                if is_css_rel || href.to_ascii_lowercase().ends_with(".css") {
                    let zip_path = resolve_zip_path(chapter_dir, href);
                    if let Some(css_text) = read_zip_string(archive, &zip_path) {
                        combined.push_str(&css_text);
                        combined.push('\n');
                    }
                }
            }
        }
    }

    if let Ok(style_re) = Regex::new(r"(?is)<style\b[^>]*>(.*?)</style>") {
        for cap in style_re.captures_iter(raw_xhtml) {
            combined.push_str(&cap[1]);
            combined.push('\n');
        }
    }

    if combined.is_empty() {
        return String::new();
    }
    sanitize_and_scope_css(&combined)
}

fn extract_attr(attrs: &str, name: &str) -> Option<String> {
    let pattern = format!(r#"(?is)\b{name}\s*=\s*(?:"([^"]*)"|'([^']*)')"#);
    let re = Regex::new(&pattern).ok()?;
    let cap = re.captures(attrs)?;
    cap.get(1)
        .or_else(|| cap.get(2))
        .map(|m| m.as_str().trim().to_string())
}

fn looks_like_code_line(inner: &str, plain: &str) -> bool {
    if inner.matches("<span").count() >= 3 {
        return true;
    }
    let trimmed = plain.trim();
    if trimmed.is_empty() {
        return false;
    }
    trimmed.starts_with('{')
        || trimmed.starts_with('}')
        || trimmed.starts_with("//")
        || trimmed.ends_with('{')
        || trimmed.ends_with(';')
        || trimmed.contains(":=")
}

fn has_block_child(inner: &str) -> bool {
    let lower = inner.to_ascii_lowercase();
    ["<img", "<table", "<pre", "<h1", "<h2", "<h3", "<h4", "<hr", "<div", "<ul", "<ol", "<li"]
        .iter()
        .any(|tag| lower.contains(tag))
}

fn reflow_pdf_converted_html(body_html: &str) -> String {
    let mut html = body_html.to_string();
    if let Ok(spacer_re) =
        Regex::new(r"(?is)<p\b[^>]*>(?:\s|&nbsp;|&#160;|\u{00a0})*</p>")
    {
        html = spacer_re
            .replace_all(&html, r#"<div class="epub-reflow-break"></div>"#)
            .into_owned();
    }

    let p_re = match Regex::new(r"(?is)<p\b([^>]*)>(.*?)</p>") {
        Ok(r) => r,
        Err(_) => return format!(r#"<div class="epub-pdf-reflow">{html}</div>"#),
    };

    #[derive(Clone)]
    struct ParaBlock {
        attrs: String,
        class_name: String,
        id_attr: Option<String>,
        inner: String,
        plain: String,
    }

    enum Token {
        Raw(String),
        Para(ParaBlock),
    }

    let mut tokens: Vec<Token> = Vec::new();
    let mut last = 0;
    for cap in p_re.captures_iter(&html) {
        let m = cap.get(0).unwrap();
        if m.start() > last {
            let between = &html[last..m.start()];
            if !between.trim().is_empty() {
                tokens.push(Token::Raw(between.to_string()));
            }
        }
        let attrs = cap[1].to_string();
        let inner = cap[2].to_string();
        let class_name = extract_attr(&attrs, "class").unwrap_or_default();
        let id_attr = extract_attr(&attrs, "id");
        let plain = strip_xml_tags(&inner);
        tokens.push(Token::Para(ParaBlock {
            attrs,
            class_name,
            id_attr,
            inner,
            plain,
        }));
        last = m.end();
    }
    if last < html.len() {
        let tail = &html[last..];
        if !tail.trim().is_empty() {
            tokens.push(Token::Raw(tail.to_string()));
        }
    }

    let mut merged: Vec<Token> = Vec::with_capacity(tokens.len());
    for tok in tokens {
        match tok {
            Token::Raw(raw) => merged.push(Token::Raw(raw)),
            Token::Para(next_p) => {
                let can_merge = if let Some(Token::Para(prev_p)) = merged.last() {
                    let prev_trimmed = prev_p.plain.trim_end();
                    prev_p.class_name == next_p.class_name
                        && prev_trimmed.chars().count() >= 42
                        && !prev_trimmed.ends_with(':')
                        && !has_block_child(&prev_p.inner)
                        && !has_block_child(&next_p.inner)
                        && !looks_like_code_line(&prev_p.inner, &prev_p.plain)
                        && !looks_like_code_line(&next_p.inner, &next_p.plain)
                } else {
                    false
                };

                if can_merge {
                    if let Some(Token::Para(prev_p)) = merged.last_mut() {
                        let prev_trimmed = prev_p.plain.trim_end();
                        let join_hyphen = prev_trimmed.ends_with('-')
                            && prev_trimmed
                                .chars()
                                .rev()
                                .nth(1)
                                .map(|c| c.is_ascii_alphabetic())
                                .unwrap_or(false);

                        if !join_hyphen {
                            prev_p.inner.push(' ');
                        }
                        if let Some(ref anchor_id) = next_p.id_attr {
                            prev_p
                                .inner
                                .push_str(&format!(r#"<span id="{anchor_id}"></span>"#));
                        }
                        prev_p.inner.push_str(next_p.inner.trim_start());
                        prev_p.plain = strip_xml_tags(&prev_p.inner);
                        continue;
                    }
                }
                merged.push(Token::Para(next_p));
            }
        }
    }

    let mut out = String::from(r#"<div class="epub-pdf-reflow">"#);
    for tok in merged {
        match tok {
            Token::Raw(r) => {
                out.push_str(&r);
                out.push('\n');
            }
            Token::Para(p) => {
                out.push_str("<p");
                out.push_str(&p.attrs);
                out.push('>');
                out.push_str(&p.inner);
                out.push_str("</p>\n");
            }
        }
    }
    out.push_str("</div>");
    out
}

pub fn load_epub_chapter(
    path: &Path,
    doc_id: &str,
    spine_index: usize,
    asset_base_url: &str,
) -> Result<EpubChapter, FormatError> {
    let file = File::open(path)?;
    let mut archive = ZipArchive::new(file)?;
    let parsed = parse_opf(&mut archive)?;

    let idref = parsed
        .spine_ids
        .get(spine_index)
        .ok_or(FormatError::Unsupported)?;
    let item = parsed
        .manifest
        .get(idref)
        .ok_or(FormatError::Unsupported)?;

    let zip_entry = resolve_zip_path(&parsed.opf_dir, &item.href);
    let chapter_dir = zip_entry
        .rsplit_once('/')
        .map(|(d, _)| d)
        .unwrap_or("");

    let raw_xhtml = read_zip_string(&mut archive, &zip_entry).ok_or(FormatError::Unsupported)?;
    let is_pdf_reflow = raw_xhtml.contains("PDF Reflow conversion");
    let scoped_css = extract_safe_scoped_css(&raw_xhtml, &mut archive, chapter_dir);
    let mut html = sanitize_and_rewrite_html(&raw_xhtml, chapter_dir, doc_id, asset_base_url);

    let title_re = Regex::new(r"(?is)<h[1-3][^>]*>(.*?)</h[1-3]>").ok();
    let title = title_re
        .and_then(|re| re.captures(&html))
        .and_then(|cap| cap.get(1))
        .map(|m| strip_xml_tags(m.as_str()))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("Chapter {}", spine_index + 1));

    if is_pdf_reflow {
        html = reflow_pdf_converted_html(&html);
    }
    if !scoped_css.is_empty() {
        html = format!("<style>{scoped_css}</style>\n{html}");
    }

    Ok(EpubChapter {
        spine_index,
        title,
        html,
    })
}

pub fn read_epub_resource(path: &Path, entry_path: &str) -> Option<(Vec<u8>, &'static str)> {
    let cleaned = entry_path.trim_start_matches('/');
    if cleaned.is_empty() || cleaned.contains("..") || cleaned.contains('\\') {
        return None;
    }

    let file = File::open(path).ok()?;
    let mut archive = ZipArchive::new(file).ok()?;
    let bytes = read_zip_bytes(&mut archive, cleaned)?;

    let ext = cleaned
        .rsplit('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "css" => "text/css",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        _ => "application/octet-stream",
    };

    Some((bytes, mime))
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
        assert_eq!(meta.title, "Meditations on Rust");
        assert_eq!(meta.authors, "Marcus Aurelius");
        assert_eq!(meta.year, Some(2024));
        assert_eq!(meta.page_count, 1);
        assert!(meta.word_count >= 6);
        assert!(meta.text_body.contains("Calm reading on papyrus paper"));
        let cover = meta.cover.expect("cover extracted");
        assert_eq!(cover.extension, "png");
        assert_eq!(cover.bytes.len(), 8);

        let manifest = load_epub_manifest(&path).expect("load epub manifest");
        assert_eq!(manifest.spine.len(), 1);
        assert_eq!(manifest.toc.len(), 1);

        let chapter = load_epub_chapter(&path, "doc-123", 0, "http://papirust-epub.localhost")
            .expect("load chapter");
        assert_eq!(chapter.title, "Chapter One");
        assert!(chapter.html.contains("Calm reading on papyrus paper"));

        let (res_bytes, mime) =
            read_epub_resource(&path, "OEBPS/images/cover.png").expect("read resource");
        assert_eq!(mime, "image/png");
        assert_eq!(res_bytes.len(), 8);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn sanitizes_scripts_and_rewrites_relative_images() {
        let raw = r#"<html><body><h1>Title</h1><script>alert(1)</script><p onclick="evil()">Hi</p><img src="../images/fig1.png" /></body></html>"#;
        let out = sanitize_and_rewrite_html(
            raw,
            "OEBPS/text",
            "doc-9",
            "http://papirust-epub.localhost",
        );
        assert!(!out.contains("<script"));
        assert!(!out.contains("onclick"));
        assert!(out.contains("http://papirust-epub.localhost/doc-9/OEBPS/images/fig1.png"));
    }

    #[test]
    fn sanitize_and_scope_css_keeps_safe_layout_and_drops_theme_overrides() {
        let css = r#"
            @page { margin: 5pt; }
            body { color: #000; background: #fff; font-family: Arial; }
            .calibre18 { display: block; margin: 1em 0 1em 2em; font-style: italic; color: red; }
            .evil { background-image: url(https://evil.test/x.png); font-size: 99px; }
        "#;
        let scoped = sanitize_and_scope_css(css);
        assert!(scoped.contains(".epub-content .calibre18"));
        assert!(scoped.contains("margin-left: 2em"));
        assert!(scoped.contains("font-style: italic"));
        assert!(!scoped.contains("color:"));
        assert!(!scoped.contains("background"));
        assert!(!scoped.contains("font-family"));
        assert!(!scoped.contains("url("));
        assert!(!scoped.contains("@page"));
    }

    #[test]
    fn reflow_pdf_converted_html_merges_prose_and_preserves_code_and_anchors() {
        let body = r#"
<p class="calibre1">Over the years I moved from writing personal scripts in Go, to personal</p>
<p id="page_7" class="calibre1">projects, until I found myself working on a many-hundreds-of-thousands-</p>
<p class="calibre1">of-lines project professionally.</p>
<p class="calibre6">&nbsp;</p>
<p class="calibre11"><span class="calibre22">printSum</span> <span class="calibre22">:=</span> <span class="calibre22">func</span><span class="calibre22">() {</span></p>
<p class="calibre18"><span class="calibre22">defer</span> <span class="calibre22">wg</span><span class="calibre22">.</span><span class="calibre22">Done</span><span class="calibre22">()</span></p>
"#;
        let out = reflow_pdf_converted_html(body);
        assert!(out.contains(r#"<div class="epub-pdf-reflow">"#));
        assert!(out.contains(r#"<span id="page_7"></span>"#));
        assert!(out.contains("many-hundreds-of-thousands-of-lines project professionally."));
        assert!(out.contains(r#"<div class="epub-reflow-break"></div>"#));
        assert!(out.contains(r#"<p class="calibre11">"#));
        assert!(out.contains(r#"<p class="calibre18">"#));
    }
}
