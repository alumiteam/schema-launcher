use crate::error::coded_error;
use crate::paths::contained_path;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use zip::ZipArchive;

pub const MAX_ARCHIVE_INDEX_BYTES: u64 = 40 * 1024 * 1024;

fn zip_format_err() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "invalid ZIP archive")
}

fn read_at_exact<R: Read + Seek>(input: &mut R, buf: &mut [u8], offset: u64) -> io::Result<()> {
    input.seek(SeekFrom::Start(offset))?;
    input.read_exact(buf)
}

fn read_zip_record<R: Read + Seek>(
    input: &mut R,
    buf: &mut [u8],
    offset: u64,
    expected_sig: u32,
) -> io::Result<()> {
    read_at_exact(input, buf, offset)?;
    if buf.len() < 4 || u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]) != expected_sig {
        return Err(zip_format_err());
    }
    Ok(())
}

fn le_u16(b: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([b[off], b[off + 1]])
}

fn le_u32(b: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

fn le_u64(b: &[u8], off: usize) -> u64 {
    u64::from_le_bytes([
        b[off],
        b[off + 1],
        b[off + 2],
        b[off + 3],
        b[off + 4],
        b[off + 5],
        b[off + 6],
        b[off + 7],
    ])
}

/// Count and validate the actual ZIP central directory headers before `ZipArchive`
/// allocates entries; an EOCD header alone can understate entry count.
pub fn preflight_zip_index<R: Read + Seek>(
    input: &mut R,
    size: u64,
    max_files: usize,
    max_index_bytes: u64,
) -> io::Result<()> {
    if size < 22 {
        return Err(zip_format_err());
    }
    let tail_size = size.min(65535 + 22) as usize;
    let mut tail = vec![0u8; tail_size];
    let tail_start = size - tail_size as u64;
    read_at_exact(input, &mut tail, tail_start)?;

    let mut offset = tail.len() - 22;
    loop {
        if le_u32(&tail, offset) == 0x06054b50 {
            let comment_len = le_u16(&tail, offset + 20) as usize;
            if offset + 22 + comment_len > tail.len() {
                return Err(zip_format_err());
            }
            let record = &tail[offset..offset + 22];
            let mut count = u64::from(le_u16(record, 10));
            let mut index_size = u64::from(le_u32(record, 12));
            let mut index_offset = u64::from(le_u32(record, 16));
            let mut index_end = tail_start + offset as u64;

            if le_u16(record, 4) != 0
                || le_u16(record, 6) != 0
                || u64::from(le_u16(record, 8)) != count
            {
                return Err(zip_format_err());
            }

            let use_zip64 = count == 0xffff
                || index_size == 0xffff
                || index_size == 0xffffffff
                || index_offset == 0xffffffff;
            let mut locator = [0u8; 20];
            if use_zip64
                && index_end >= 20
                && read_zip_record(input, &mut locator, index_end - 20, 0x07064b50).is_ok()
                && le_u32(&locator, 4) == 0
                && le_u32(&locator, 16) == 1
            {
                let zip64_offset = le_u64(&locator, 8);
                let mut zip64 = [0u8; 56];
                if zip64_offset > index_end - 20
                    || (index_end - 20 - zip64_offset) < zip64.len() as u64
                    || read_zip_record(input, &mut zip64, zip64_offset, 0x06064b50).is_err()
                {
                    return Err(zip_format_err());
                }
                if le_u64(&zip64, 4) != index_end - 20 - zip64_offset - 12
                    || le_u32(&zip64, 16) != 0
                    || le_u32(&zip64, 20) != 0
                    || le_u64(&zip64, 24) != le_u64(&zip64, 32)
                {
                    return Err(zip_format_err());
                }
                count = le_u64(&zip64, 32);
                index_size = le_u64(&zip64, 40);
                index_offset = le_u64(&zip64, 48);
                index_end = zip64_offset;
            }

            if count > max_files as u64
                || index_size > max_index_bytes
                || index_size > index_end
                || index_offset > index_end
            {
                return Err(zip_format_err());
            }

            let actual_offset = index_end - index_size;
            let mut sig = [0u8; 4];
            if index_offset < actual_offset
                && read_zip_record(input, &mut sig, index_offset, 0x02014b50).is_ok()
            {
                preflight_zip_directory(input, index_offset, index_size, count)?;
                if read_zip_record(input, &mut sig, actual_offset, 0x02014b50).is_err() {
                    return Ok(());
                }
            }
            return preflight_zip_directory(input, actual_offset, index_size, count);
        }
        if offset == 0 {
            break;
        }
        offset -= 1;
    }
    Err(zip_format_err())
}

fn preflight_zip_directory<R: Read + Seek>(
    input: &mut R,
    offset: u64,
    size: u64,
    count: u64,
) -> io::Result<()> {
    input.seek(SeekFrom::Start(offset))?;
    let mut header = [0u8; 46];
    let mut consumed: u64 = 0;
    let mut actual: u64 = 0;
    while consumed < size {
        actual += 1;
        if actual > count || (size - consumed) < header.len() as u64 {
            return Err(zip_format_err());
        }
        input.read_exact(&mut header)?;
        if le_u32(&header, 0) != 0x02014b50 || le_u16(&header, 34) != 0 {
            return Err(zip_format_err());
        }
        let variable = u64::from(le_u16(&header, 28))
            + u64::from(le_u16(&header, 30))
            + u64::from(le_u16(&header, 32));
        consumed += header.len() as u64;
        if variable > size - consumed {
            return Err(zip_format_err());
        }
        input.seek(SeekFrom::Current(variable as i64))?;
        consumed += variable;
    }
    let mut sig = [0u8; 4];
    if actual != count || read_zip_record(input, &mut sig, offset + size, 0x02014b50).is_ok() {
        return Err(zip_format_err());
    }
    Ok(())
}

pub fn open_bounded_zip(path: &Path, max_files: usize) -> io::Result<ZipArchive<File>> {
    let mut file = File::open(path)?;
    let meta = file.metadata()?;
    if !meta.file_type().is_file() {
        return Err(zip_format_err());
    }
    preflight_zip_index(
        &mut file,
        meta.len(),
        max_files,
        MAX_ARCHIVE_INDEX_BYTES,
    )?;
    file.seek(SeekFrom::Start(0))?;
    ZipArchive::new(file).map_err(|_| zip_format_err())
}

pub fn zip_entry_is_symlink<R: Read>(entry: &zip::read::ZipFile<'_, R>) -> bool {
    entry
        .unix_mode()
        .map(|m| (m & 0o170000) == 0o120000)
        .unwrap_or(false)
}

pub fn zip_entry_is_supported_file<R: Read>(entry: &zip::read::ZipFile<'_, R>) -> bool {
    if zip_entry_is_symlink(entry) {
        return false;
    }
    match entry.unix_mode().map(|m| m & 0o170000) {
        Some(0) | None => true,
        Some(0o100000) => !entry.is_dir(),
        Some(0o040000) => entry.is_dir(),
        Some(_) => false,
    }
}

pub fn java_runtime_entry_path(root: &Path, name: &str) -> Result<PathBuf, String> {
    let normalized = name.replace('\\', "/");
    let trimmed = normalized.trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(coded_error(
            "java.path",
            "Java runtime contains an unsafe file path",
            None,
        ));
    }
    for part in trimmed.split('/') {
        if part.is_empty()
            || part == "."
            || part == ".."
            || part.trim_end_matches(['.', ' ']) != part
            || part
                .bytes()
                .any(|b| b < 32 || matches!(b, b'<' | b'>' | b'"' | b'|' | b'?' | b'*' | b':'))
        {
            return Err(coded_error(
                "java.path",
                "Java runtime contains an unsafe file path",
                None,
            ));
        }
        let stem = part.split('.').next().unwrap_or("").to_ascii_uppercase();
        if is_windows_reserved_stem(&stem) {
            return Err(coded_error(
                "java.path",
                "Java runtime contains a reserved Windows file name",
                None,
            ));
        }
    }
    contained_path(root, trimmed)
}

fn is_windows_reserved_stem(stem: &str) -> bool {
    matches!(stem, "CON" | "PRN" | "AUX" | "NUL")
        || (stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && matches!(stem.as_bytes()[3], b'1'..=b'9'))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Write};
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn make_zip_bytes(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut writer = ZipWriter::new(&mut cursor);
            let options = SimpleFileOptions::default();
            for (name, body) in entries {
                writer.start_file(*name, options).unwrap();
                writer.write_all(body).unwrap();
            }
            writer.finish().unwrap();
        }
        cursor.into_inner()
    }

    #[test]
    fn test_zip_writer_comment() {
        let mut cursor = Cursor::new(Vec::new());
        {
            let mut writer = ZipWriter::new(&mut cursor);
            writer.set_raw_comment(b"test-comment".to_vec().into_boxed_slice());
            writer.finish().unwrap();
        }
        let bytes = cursor.into_inner();
        let archive = ZipArchive::new(Cursor::new(bytes)).unwrap();
        assert_eq!(archive.comment(), b"test-comment");
    }

    #[test]
    fn preflight_rejects_excessive_entries() {
        let bytes = make_zip_bytes(&[("a.txt", b"1"), ("b.txt", b"2"), ("c.txt", b"3")]);
        let size = bytes.len() as u64;
        let mut cur = Cursor::new(&bytes);
        assert!(preflight_zip_index(&mut cur, size, 2, MAX_ARCHIVE_INDEX_BYTES).is_err());

        let mut cur_ok = Cursor::new(&bytes);
        assert!(preflight_zip_index(&mut cur_ok, size, 3, MAX_ARCHIVE_INDEX_BYTES).is_ok());
    }

    #[test]
    fn java_runtime_entry_path_blocks_reserved_and_unsafe_names() {
        let root = std::env::temp_dir().join("schema-java-path-test");
        assert!(java_runtime_entry_path(&root, "jdk-21/bin/java.exe").is_ok());
        assert!(java_runtime_entry_path(&root, "jdk/CON/file.txt").is_err());
        assert!(java_runtime_entry_path(&root, "jdk/com1.txt").is_err());
        assert!(java_runtime_entry_path(&root, "jdk/bad.").is_err());
        assert!(java_runtime_entry_path(&root, "jdk/../escape").is_err());
        assert!(java_runtime_entry_path(&root, "jdk/bad|name").is_err());
    }
}
