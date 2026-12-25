use std::sync::atomic::AtomicBool;

fn packet(pages: &[&[u8]]) -> Vec<u8> {
    let mut bytes = (pages.len() as u32).to_le_bytes().to_vec();
    for page in pages {
        bytes.extend((page.len() as u32).to_le_bytes());
        bytes.extend_from_slice(page);
    }
    bytes
}

// Synthetic pages, each with five rows of four measures and four notes per measure.
#[test]
fn automatic_mode_preserves_both_pages_for_each_notation() {
    let jianpu = include_bytes!("jianpu.png").as_slice();
    let staff = include_bytes!("staff.png").as_slice();
    for (page, numbered) in [(jianpu, true), (staff, false)] {
        let bytes = packet(&[page, page]);
        let result = choir_scan::scan(&bytes, "auto", true, &AtomicBool::new(false), |_, _, _| {})
            .expect("recognize two pages");
        assert_eq!(result.numbered, numbered);
        let (first, second) = result
            .xml
            .split_once(r#"new-page="yes""#)
            .expect("page break");
        assert_eq!(first.matches("<pitch>").count(), 80);
        assert_eq!(second.matches("<pitch>").count(), 80);
        assert!(result.missing_pages.is_empty());
        assert_eq!(result.xml.matches("<pitch>").count(), 160);
        assert_eq!(result.xml.matches("<measure ").count(), 40);
    }
}

#[test]
fn cancelled_job_stops_before_model_loading() {
    let bytes = packet(&[include_bytes!("jianpu.png")]);
    let result = choir_scan::scan(&bytes, "jianpu", true, &AtomicBool::new(true), |_, _, _| {});
    assert_eq!(result.err().as_deref(), Some("已取消"));
}

#[test]
fn numbered_octave_dots_shift_only_the_marked_notes() {
    // Each row starts with a low 1 and ends with a high 1 in C major.
    let bytes = packet(&[include_bytes!("octaves.png")]);
    let result = choir_scan::scan(&bytes, "auto", false, &AtomicBool::new(false), |_, _, _| {})
        .expect("recognize dotted notes");
    assert!(result.numbered);
    let octaves: Vec<_> = result
        .xml
        .split("<octave>")
        .skip(1)
        .map(|value| value.split_once("</octave>").unwrap().0)
        .collect();
    let mut row = ["4"; 16];
    row[0] = "3";
    row[15] = "5";
    assert_eq!(octaves, row.repeat(2));
}
