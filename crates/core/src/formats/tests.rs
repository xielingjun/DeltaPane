use super::*;
use std::fs;
use std::io::Write;

// Single-file classic ZIP fixtures. The parser does not use this writer.
fn fixture(name: &str, body: &[u8], deflate: bool) -> Vec<u8> {
    let payload = if deflate {
        let mut encoder =
            flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
        encoder.write_all(body).unwrap();
        encoder.finish().unwrap()
    } else {
        body.to_vec()
    };
    let mut local = vec![0u8; 30];
    local[..4].copy_from_slice(b"PK\x03\x04");
    local[4] = 20;
    local[8] = if deflate { 8 } else { 0 };
    local[14..18].copy_from_slice(&crc32fast::hash(body).to_le_bytes());
    local[18..22].copy_from_slice(&(payload.len() as u32).to_le_bytes());
    local[22..26].copy_from_slice(&(body.len() as u32).to_le_bytes());
    local[26..28].copy_from_slice(&(name.len() as u16).to_le_bytes());
    let mut central = vec![0u8; 46];
    central[..4].copy_from_slice(b"PK\x01\x02");
    central[4] = 20;
    central[6..32].copy_from_slice(&local[4..30]);
    local.extend(name.as_bytes());
    local.extend(payload);
    central.extend(name.as_bytes());
    let mut end = vec![0u8; 22];
    end[..4].copy_from_slice(b"PK\x05\x06");
    end[8] = 1;
    end[10] = 1;
    end[12..16].copy_from_slice(&(central.len() as u32).to_le_bytes());
    end[16..20].copy_from_slice(&(local.len() as u32).to_le_bytes());
    [local, central, end].concat()
}
#[test]
fn compare_inflated_content_and_recheck_snapshot() {
    let root = tempfile::tempdir().unwrap();
    let file = root.path().join("中文.zip");
    let name = "../永不落盘.txt";
    let bytes = "数据 = 42\r\n".as_bytes();
    let packed = fixture(name, bytes, true);
    fs::write(&file, &packed).unwrap();
    let source = read(&file, "zip", None, None).unwrap();
    let expected = source["hash"].as_str();
    assert_eq!(
        source["entries"][0]["hash"],
        blake3::hash(bytes).to_hex().as_str()
    );
    assert_eq!(
        read(&file, "zip", Some(name), expected).unwrap()["text"],
        "数据 = 42\r\n"
    );
    assert_eq!(
        read(&file, "zip", Some(name), None).unwrap_err(),
        "FILE_CHANGED"
    );
    fs::write(&file, fixture(name, bytes, false)).unwrap();
    assert_eq!(
        read(&file, "zip", None, None).unwrap()["entries"],
        source["entries"]
    );
    assert_eq!(
        read(&file, "zip", Some(name), expected).unwrap_err(),
        "FILE_CHANGED"
    );
    assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
}
#[test]
fn reject_invalid_crc_lied_size_and_encrypted_members() {
    let mut raw = fixture("test", b"body", false);
    raw[34] ^= 1;
    assert_eq!(archive::entries(&raw).unwrap_err(), "FORMAT_ZIP");
    let mut raw = fixture("test", &vec![1u8; 10000], true);
    let central = raw.len() - 22 - 46 - 4;
    for inflated in [1u32, 10001, 100_000_000] {
        raw[22..26].copy_from_slice(&inflated.to_le_bytes());
        raw[central + 24..central + 28].copy_from_slice(&inflated.to_le_bytes());
        assert!(archive::entries(&raw).is_err());
    }
    raw[central + 8] = 1;
    assert_eq!(archive::entries(&raw).unwrap_err(), "FORMAT_ZIP_TYPE");
}
#[test]
fn empty_archive_member_truncation_and_xml_entities() {
    let raw = fixture("empty", b"", true);
    let entries = archive::entries(&raw).unwrap();
    assert_eq!(entries[0]["size"], 0);
    for n in 0..raw.len() {
        assert!(archive::entries(&raw[..n]).is_err())
    }
    let raw = fixture("xl/workbook.xml", b"<!DOCTYPE sheet><sheet/>", true);
    assert_eq!(archive::workbook(&raw).unwrap_err(), "FORMAT_XLSX");
    let raw = fixture("binary", &[0, 2, 3], true);
    assert_eq!(
        archive::text_entry(&raw, "binary").unwrap_err(),
        "FORMAT_TEXT"
    );
}
#[test]
fn raster_dimensions_and_type_are_checked_before_transfer() {
    // Minimal IHDR for a 32 by 32 image. Actual decoding is tested in WebView.
    let raw = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR\0\0\0 \0\0\0 \x08\x06\0\0\0\0\0\0\0";
    let image = picture::load(raw).unwrap();
    assert_eq!(image["w"], 32);
    assert_eq!(image["h"], 32);
    assert_eq!(picture::load(b"<svg></svg>").unwrap_err(), "FORMAT_IMAGE");
    let mut over = raw.to_vec();
    over[16] = 0xff;
    assert_eq!(picture::load(&over).unwrap_err(), "FORMAT_LIMIT");
}
#[test]
fn delimited_encoding_size_and_untrusted_paths() {
    let root = tempfile::tempdir().unwrap();
    let file = root.path().join("表格.csv");
    let encoded = encoding_rs::GB18030.encode("列名,中文\r\n").0;
    fs::write(&file, encoded).unwrap();
    assert_eq!(
        read(&file, "table", None, None).unwrap()["text"],
        "列名,中文\r\n"
    );
    #[cfg(unix)]
    {
        let link = root.path().join("link.csv");
        std::os::unix::fs::symlink(&file, &link).unwrap();
        assert_eq!(read(&link, "table", None, None).unwrap_err(), "FILE_LINK");
    }
    fs::File::create(&file)
        .unwrap()
        .set_len(8 * MIB as u64 + 1)
        .unwrap();
    assert_eq!(
        read(&file, "table", None, None).unwrap_err(),
        "FORMAT_LIMIT"
    );
}
