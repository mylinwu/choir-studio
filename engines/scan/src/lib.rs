//! Offline raster OMR shared by the mobile and desktop shells.
//! PDF pages are rendered by the existing MuPDF worker. Only PNGs cross this boundary.
use dolce_model::toxml::score_doc_to_music_xml;
use dolce_omr::{Doc, Kind, Opts, Recognition};
use dolce_omr_core::ocr::{
    cache::{CachedOcr, OcrCache},
    tract::TractInfer,
    Ocr,
};
use dolce_omr_core::progress::Hook;
use std::sync::atomic::AtomicBool;

pub struct Output {
    pub xml: String,
    pub numbered: bool,
    pub missing_pages: Vec<usize>,
    pub default_meter: bool,
}

pub fn scan(
    packet: &[u8],
    mode: &str,
    mobile: bool,
    cancel: &AtomicBool,
    progress: impl Fn(usize, usize, &str) + Sync,
) -> Result<Output, String> {
    let kind = match mode {
        "auto" => Kind::Auto,
        "jianpu" => Kind::Jianpu,
        "staff" => Kind::Staff,
        _ => return Err("未知谱种".into()),
    };
    let count = packet.first_chunk::<4>().ok_or("无法读取页数")?;
    let limit = if mobile { 12 } else { 40 };
    if !(1..=limit).contains(&u32::from_le_bytes(*count)) {
        return Err(format!("请导入 1 至 {limit} 页谱面"));
    }
    let files = dolce_omr::split_files(packet)?;
    let mut max_width = 0u64;
    let mut height_ends = Vec::with_capacity(files.len());
    let mut total_height = 0u64;
    for bytes in &files {
        if bytes.len() < 24 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("无法读取谱面图片".into());
        }
        let width = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
        let height = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
        max_width = max_width.max(u64::from(width));
        total_height += u64::from(height);
        height_ends.push(total_height);
    }
    // Dolce left-aligns pages on one white canvas before identifying numbered rows.
    let pixel_limit = if mobile { 24_000_000 } else { 80_000_000 };
    if max_width.saturating_mul(total_height) > pixel_limit {
        return Err("谱面过大，请分段导入".into());
    }
    let doc = Doc::open_many(files)?;
    let report = |s: dolce_omr::Step| progress(s.done, s.total, s.stage);
    let hook = Hook {
        on: Some(&report),
        cancel: Some(cancel),
    };
    hook.step(0, 1, "load")?;
    let infer = TractInfer::new(
        include_bytes!("../ocr/ch_PP-OCRv6_small_rec_infer.onnx"),
        include_bytes!("../ocr/ch_PP-OCRv4_det_infer.onnx"),
    )?;
    let ocr = Ocr::new(Box::new(infer), include_str!("../ocr/ppocrv6_dict.txt"));
    let cached = CachedOcr::new(Some(ocr), OcrCache::memory());
    let options = Opts {
        kind,
        ..Default::default()
    };
    match dolce_omr::recognize(&doc, &cached, &options, &hook)? {
        Recognition::Staff { session, pages } => Ok(Output {
            xml: dolce_omr_core::todoc::staff::score_to_music_xml(&session.song().score),
            numbered: false,
            missing_pages: (0..doc.page_count())
                .filter(|p| !pages.contains(p))
                .map(|p| p + 1)
                .collect(),
            default_meter: false,
        }),
        Recognition::Jianpu { score, binary } => {
            // Row coordinates are in the uniformly resized, stacked bitmap.
            let mut covered = vec![false; height_ends.len()];
            let mut note_pages = Vec::new();
            for row in &score.rows {
                if row.nums.is_empty() {
                    continue;
                }
                let y = (row.top_y + row.bottom_y) * 0.5 * total_height as f64 / binary.h as f64;
                let index = height_ends.partition_point(|end| *end as f64 <= y);
                note_pages.extend(std::iter::repeat_n(index, row.nums.len()));
                if let Some(page) = covered.get_mut(index) {
                    *page = true;
                }
            }
            let mut model = dolce_omr_core::todoc::jianpu::recognized_to_doc(&score);
            // Map recognized digits back to measures even when a system spans several voices.
            use dolce_model::doc::Element;
            let page_by_id: std::collections::HashMap<_, _> = model
                .num_of
                .iter()
                .map(|&(id, index)| (id, note_pages[index]))
                .collect();
            for part in &mut model.doc.songs[0].parts {
                let mut previous = None;
                for measure in &mut part.measures {
                    let page = measure.elements.iter().find_map(|element| match element {
                        Element::Chord(chord) => page_by_id.get(&chord.id).copied(),
                        _ => None,
                    });
                    if let Some(page) = page {
                        if previous.is_some_and(|last| last != page) {
                            measure.print.get_or_insert_with(Default::default).new_page =
                                Some(true);
                        }
                        previous = Some(page);
                    }
                }
            }
            let xml = score_doc_to_music_xml(&model.doc, None, &Default::default())
                .map_err(|e| format!("简谱转换失败：{}", e.key))?;
            Ok(Output {
                xml,
                numbered: true,
                missing_pages: covered
                    .iter()
                    .enumerate()
                    .filter_map(|(i, found)| (!found).then_some(i + 1))
                    .collect(),
                default_meter: !score.meter_read,
            })
        }
    }
}
