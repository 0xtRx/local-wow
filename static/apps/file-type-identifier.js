// File Type Identifier: reads the magic bytes in the browser, nothing is uploaded.
(() => {
  const { T, esc, size } = window.LWX;
  const root = document.getElementById("app-root");
  root.innerHTML = `<div class="x-stack"><div class="card-panel"><div class="ft-dz"></div><p class="hint-line" style="margin-top:12px">${T("Nothing is uploaded: only the first bytes are read in your browser.")}</p></div><div class="ft-out x-stack"></div></div>`;
  const $ = s => root.querySelector(s);
  const asc = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
  const hex = (b, o, s) => s.split(" ").every((h, i) => h === "??" || b[o + i] === parseInt(h, 16));
  // [test(bytes, text), name, mime, extensions, kind]
  const SIG = [
    [b => hex(b, 0, "89 50 4E 47 0D 0A 1A 0A"), "PNG image", "image/png", ["png"], "Image"],
    [b => hex(b, 0, "FF D8 FF"), "JPEG image", "image/jpeg", ["jpg", "jpeg", "jfif"], "Image"],
    [b => asc(b, 0, 6) === "GIF87a" || asc(b, 0, 6) === "GIF89a", "GIF image", "image/gif", ["gif"], "Image"],
    [b => asc(b, 0, 4) === "RIFF" && asc(b, 8, 4) === "WEBP", "WebP image", "image/webp", ["webp"], "Image"],
    [b => asc(b, 0, 4) === "RIFF" && asc(b, 8, 4) === "WAVE", "WAV audio", "audio/wav", ["wav"], "Audio"],
    [b => asc(b, 0, 4) === "RIFF" && asc(b, 8, 4) === "AVI ", "AVI video", "video/x-msvideo", ["avi"], "Video"],
    [b => asc(b, 0, 2) === "BM" && b.length > 26, "BMP image", "image/bmp", ["bmp"], "Image"],
    [b => hex(b, 0, "49 49 2A 00") && asc(b, 8, 2) === "CR", "Canon RAW (CR2)", "image/x-canon-cr2", ["cr2"], "Image"],
    [b => hex(b, 0, "49 49 2A 00") || hex(b, 0, "4D 4D 00 2A"), "TIFF image (or camera RAW)", "image/tiff", ["tif", "tiff", "nef", "arw", "dng"], "Image"],
    [b => hex(b, 0, "00 00 01 00"), "Windows icon", "image/x-icon", ["ico"], "Image"],
    [b => asc(b, 0, 4) === "8BPS", "Photoshop document", "image/vnd.adobe.photoshop", ["psd"], "Image"],
    [b => asc(b, 0, 4) === "icns", "macOS icon", "image/icns", ["icns"], "Image"],
    [b => hex(b, 0, "FF 0A") || hex(b, 0, "00 00 00 0C 4A 58 4C 20"), "JPEG XL image", "image/jxl", ["jxl"], "Image"],
    [b => asc(b, 0, 5) === "%PDF-", "PDF document", "application/pdf", ["pdf"], "Document"],
    [b => asc(b, 0, 5) === "{\\rtf", "Rich Text document", "application/rtf", ["rtf"], "Document"],
    [b => hex(b, 0, "D0 CF 11 E0 A1 B1 1A E1"), "Microsoft Office 97-2003 / MSI / Outlook (OLE)", "application/x-ole-storage", ["doc", "xls", "ppt", "msg", "msi", "vsd"], "Document"],
    [(b, t, z) => z && z.includes("word/"), "Word document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ["docx"], "Document"],
    [(b, t, z) => z && z.includes("xl/"), "Excel workbook", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ["xlsx", "xlsm"], "Document"],
    [(b, t, z) => z && z.includes("ppt/"), "PowerPoint presentation", "application/vnd.openxmlformats-officedocument.presentationml.presentation", ["pptx"], "Document"],
    [(b, t, z) => z && z.includes("visio/"), "Visio drawing", "application/vnd.ms-visio.drawing", ["vsdx"], "Document"],
    [b => asc(b, 30, 8) === "mimetype" && asc(b, 38, 20) === "application/epub+zip", "EPUB e-book", "application/epub+zip", ["epub"], "Document"],
    [b => asc(b, 30, 8) === "mimetype" && asc(b, 38, 39).startsWith("application/vnd.oasis.opendocument"), "OpenDocument file", "application/vnd.oasis.opendocument", ["odt", "ods", "odp", "odg"], "Document"],
    [(b, t, z) => z && z.includes("AndroidManifest.xml"), "Android app", "application/vnd.android.package-archive", ["apk"], "Program"],
    [(b, t, z) => z && z.includes("META-INF/MANIFEST.MF"), "Java archive", "application/java-archive", ["jar", "war"], "Program"],
    [b => hex(b, 0, "50 4B 03 04") || hex(b, 0, "50 4B 05 06"), "ZIP archive", "application/zip", ["zip", "cbz"], "Archive"],
    [b => asc(b, 0, 6) === "Rar!\x1A\x07", "RAR archive", "application/vnd.rar", ["rar"], "Archive"],
    [b => hex(b, 0, "37 7A BC AF 27 1C"), "7-Zip archive", "application/x-7z-compressed", ["7z"], "Archive"],
    [b => hex(b, 0, "1F 8B"), "Gzip compressed", "application/gzip", ["gz", "tgz"], "Archive"],
    [b => asc(b, 0, 3) === "BZh", "Bzip2 compressed", "application/x-bzip2", ["bz2", "tbz2"], "Archive"],
    [b => hex(b, 0, "FD 37 7A 58 5A 00"), "XZ compressed", "application/x-xz", ["xz", "txz"], "Archive"],
    [b => hex(b, 0, "28 B5 2F FD"), "Zstandard compressed", "application/zstd", ["zst"], "Archive"],
    [b => asc(b, 257, 5) === "ustar", "TAR archive", "application/x-tar", ["tar"], "Archive"],
    [b => asc(b, 0, 4) === "MSCF", "Windows cabinet", "application/vnd.ms-cab-compressed", ["cab"], "Archive"],
    [b => asc(b, 0, 7) === "!<arch>", "Debian package / ar archive", "application/vnd.debian.binary-package", ["deb", "a"], "Archive"],
    [b => hex(b, 0, "ED AB EE DB"), "RPM package", "application/x-rpm", ["rpm"], "Archive"],
    [b => asc(b, 32769, 5) === "CD001", "ISO disc image", "application/x-iso9660-image", ["iso"], "Disk image"],
    [b => asc(b, 0, 4) === "QFI\xFB", "QEMU disk image (qcow2)", "application/x-qemu-disk", ["qcow2"], "Disk image"],
    [b => asc(b, 0, 8) === "vhdxfile", "Hyper-V disk (VHDX)", "application/x-vhdx", ["vhdx"], "Disk image"],
    [b => asc(b, 0, 4) === "KDMV", "VMware disk (VMDK)", "application/x-vmdk", ["vmdk"], "Disk image"],
    [b => asc(b, 0, 3) === "ID3" || (b[0] === 0xFF && (b[1] & 0xE6) === 0xE2), "MP3 audio", "audio/mpeg", ["mp3"], "Audio"],
    [b => asc(b, 0, 4) === "fLaC", "FLAC audio", "audio/flac", ["flac"], "Audio"],
    [b => asc(b, 0, 4) === "OggS" && asc(b, 28, 8) === "OpusHead", "Opus audio", "audio/opus", ["opus", "ogg"], "Audio"],
    [b => asc(b, 0, 4) === "OggS" && asc(b, 29, 6) === "theora", "Ogg video", "video/ogg", ["ogv"], "Video"],
    [b => asc(b, 0, 4) === "OggS", "Ogg Vorbis audio", "audio/ogg", ["ogg", "oga"], "Audio"],
    [b => asc(b, 0, 4) === "MThd", "MIDI music", "audio/midi", ["mid", "midi"], "Audio"],
    [b => asc(b, 0, 4) === "FORM" && asc(b, 8, 4) === "AIFF", "AIFF audio", "audio/aiff", ["aif", "aiff"], "Audio"],
    [b => hex(b, 0, "FF F1") || hex(b, 0, "FF F9"), "AAC audio (ADTS)", "audio/aac", ["aac"], "Audio"],
    [b => asc(b, 4, 4) === "ftyp" && /heic|heix|hevc|mif1|msf1/.test(asc(b, 8, 4)), "HEIC/HEIF image", "image/heic", ["heic", "heif"], "Image"],
    [b => asc(b, 4, 4) === "ftyp" && /avif|avis/.test(asc(b, 8, 4)), "AVIF image", "image/avif", ["avif"], "Image"],
    [b => asc(b, 4, 4) === "ftyp" && /M4A |M4B /.test(asc(b, 8, 4)), "MPEG-4 audio", "audio/mp4", ["m4a", "m4b"], "Audio"],
    [b => asc(b, 4, 4) === "ftyp" && asc(b, 8, 2) === "qt", "QuickTime video", "video/quicktime", ["mov"], "Video"],
    [b => asc(b, 4, 4) === "ftyp" && /3gp/.test(asc(b, 8, 4)), "3GP video", "video/3gpp", ["3gp"], "Video"],
    [b => asc(b, 4, 4) === "ftyp", "MP4 video", "video/mp4", ["mp4", "m4v"], "Video"],
    [b => hex(b, 0, "1A 45 DF A3") && asc(b, 0, 64).includes("webm"), "WebM video", "video/webm", ["webm"], "Video"],
    [b => hex(b, 0, "1A 45 DF A3"), "Matroska video", "video/x-matroska", ["mkv", "mka"], "Video"],
    [b => asc(b, 0, 3) === "FLV", "Flash video", "video/x-flv", ["flv"], "Video"],
    [b => hex(b, 0, "30 26 B2 75 8E 66 CF 11"), "Windows Media (ASF)", "video/x-ms-asf", ["wmv", "wma", "asf"], "Video"],
    [b => hex(b, 0, "00 00 01 BA") || hex(b, 0, "47") && b[188] === 0x47, "MPEG video stream", "video/mpeg", ["mpg", "ts", "m2ts"], "Video"],
    [b => asc(b, 0, 4) === "wOFF", "WOFF web font", "font/woff", ["woff"], "Font"],
    [b => asc(b, 0, 4) === "wOF2", "WOFF2 web font", "font/woff2", ["woff2"], "Font"],
    [b => hex(b, 0, "00 01 00 00 00"), "TrueType font", "font/ttf", ["ttf"], "Font"],
    [b => asc(b, 0, 4) === "OTTO", "OpenType font", "font/otf", ["otf"], "Font"],
    [b => asc(b, 0, 2) === "MZ", "Windows program or library", "application/vnd.microsoft.portable-executable", ["exe", "dll", "sys", "scr"], "Program"],
    [b => hex(b, 0, "7F 45 4C 46"), "Linux program (ELF)", "application/x-elf", ["", "so", "bin"], "Program"],
    [b => hex(b, 0, "CF FA ED FE") || hex(b, 0, "CA FE BA BE") && b[7] < 20, "macOS program (Mach-O)", "application/x-mach-binary", ["", "dylib"], "Program"],
    [b => hex(b, 0, "CA FE BA BE"), "Java class", "application/java-vm", ["class"], "Program"],
    [b => hex(b, 0, "00 61 73 6D"), "WebAssembly", "application/wasm", ["wasm"], "Program"],
    [b => hex(b, 0, "4C 00 00 00 01 14 02 00"), "Windows shortcut", "application/x-ms-shortcut", ["lnk"], "Other"],
    [b => asc(b, 0, 16) === "SQLite format 3\0", "SQLite database", "application/vnd.sqlite3", ["db", "sqlite", "sqlite3"], "Data"],
    [b => asc(b, 0, 4) === "PAR1", "Parquet data", "application/vnd.apache.parquet", ["parquet"], "Data"],
    [(b, t) => /^-----BEGIN (CERTIFICATE|.*PRIVATE KEY|PUBLIC KEY|CERTIFICATE REQUEST)-----/.test(t), "PEM certificate or key", "application/x-pem-file", ["pem", "crt", "key", "csr"], "Security"],
    [(b, t) => /^ssh-(rsa|ed25519|dss) |^ecdsa-sha2/.test(t), "SSH public key", "text/plain", ["pub"], "Security"],
    [(b, t) => /^#!.*\b(bash|sh|zsh)\b/.test(t), "Shell script", "text/x-shellscript", ["sh"], "Text"],
    [(b, t) => /^#!.*\bpython/.test(t), "Python script", "text/x-python", ["py"], "Text"],
    [(b, t) => /^\s*<svg[\s>]|^\s*<\?xml[^>]*>\s*(<!--.*?-->\s*)*<svg/s.test(t), "SVG image", "image/svg+xml", ["svg"], "Image"],
    [(b, t) => /^\s*(<!doctype html|<html)/i.test(t), "HTML page", "text/html", ["html", "htm"], "Text"],
    [(b, t) => /^\s*<\?xml/.test(t), "XML document", "application/xml", ["xml"], "Text"],
    [(b, t) => /^\s*[[{]/.test(t) && (() => { try { JSON.parse(t); return true; } catch { return t.length >= 4000 && /^\s*[[{]\s*"/.test(t); } })(), "JSON data", "application/json", ["json"], "Text"],
    [(b, t) => /^BEGIN:VCARD/i.test(t), "vCard contact", "text/vcard", ["vcf"], "Text"],
    [(b, t) => /^BEGIN:VCALENDAR/i.test(t), "Calendar (iCalendar)", "text/calendar", ["ics"], "Text"],
    [(b, t) => /^(From |Received: |Return-Path: |MIME-Version: )/m.test(t.slice(0, 500)) && /^Subject: /m.test(t), "Email message", "message/rfc822", ["eml"], "Text"],
  ];
  function isText(b) {
    if (!b.length) return true;
    let bad = 0;
    for (let i = 0; i < Math.min(b.length, 4096); i++) { const c = b[i]; if (c === 0) return false; if (c < 9 || (c > 13 && c < 32)) bad++; }
    return bad / Math.min(b.length, 4096) < 0.02;
  }
  function entropy(b) {
    const f = new Array(256).fill(0); b.forEach(x => f[x]++);
    return f.reduce((h, c) => c ? h - c / b.length * Math.log2(c / b.length) : h, 0);
  }
  const hexdump = b => [...Array(Math.ceil(Math.min(64, b.length) / 16))].map((_, r) => { const row = b.subarray(r * 16, r * 16 + 16);
    return `${(r * 16).toString(16).padStart(4, "0")}  ${[...row].map(x => x.toString(16).padStart(2, "0")).join(" ").padEnd(48)}  ${[...row].map(x => x >= 32 && x < 127 ? String.fromCharCode(x) : ".").join("")}`; }).join("\n");
  async function identify(file) {
    const head = new Uint8Array(await file.slice(0, 40000).arrayBuffer());
    let zipNames = null;
    if (hex(head, 0, "50 4B 03 04")) {
      const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 600000)).arrayBuffer());
      zipNames = new TextDecoder("latin1").decode(tail) + new TextDecoder("latin1").decode(head);
    }
    const text = isText(head) ? new TextDecoder().decode(head.subarray(0, 8000)) : "";
    const hit = SIG.find(([test]) => { try { return test(head, text, zipNames); } catch { return false; } });
    const ext = file.name.includes(".") ? file.name.split(".").pop().toLowerCase() : "";
    let name, mime, exts, kind;
    if (hit) [, name, mime, exts, kind] = hit;
    else if (text) { name = "Plain text"; mime = "text/plain"; exts = ["txt", "csv", "log", "md", "ini", "conf", "yml", "yaml", "js", "css", "py", "sql", "srt", "vtt", "env"]; kind = "Text"; }
    else { name = "Unknown binary data"; mime = "application/octet-stream"; exts = []; kind = "Other"; }
    const match = !exts.length ? null : exts.includes(ext);
    const ent = entropy(head.subarray(0, 16384));
    return `<div class="card-panel x-stack"><div class="x-row"><b style="flex:1;word-break:break-all">${esc(file.name)}</b><span class="x-faint">${size(file.size)}</span></div>
      <div class="x-stats"><div class="x-stat"><b>${esc(T(name))}</b><span>${esc(T(kind))}</span></div><div class="x-stat"><b class="x-mono" style="font-size:15px">${esc(mime)}</b><span>MIME</span></div>
      <div class="x-stat"><b>${exts.filter(Boolean).map(e => "." + e).join(" ") || "–"}</b><span>${T("Usual extension")}</span></div></div>
      ${match === false ? `<div class="x-note warn">${T("The extension .{e} does not match the content. This file is really: {n}.", { e: esc(ext || "–"), n: esc(T(name)) })}</div>` : match ? `<div class="x-row"><span class="x-badge ok">✓ ${T("Extension matches the content")}</span></div>` : ""}
      ${!hit && !text && ent > 7.9 ? `<div class="x-note">${T("The data looks random. It is probably encrypted or compressed.")}</div>` : ""}
      <details><summary class="x-muted">${T("First bytes")} · ${T("entropy")} ${ent.toFixed(2)} / 8</summary><pre class="code-out">${esc(hexdump(head))}</pre></details></div>`;
  }
  window.ImgKit.dropzone($(".ft-dz"), { multiple: true, accept: "*/*", title: T("Drop any files"), button: T("Choose files"), onFiles: async files => {
    $(".ft-out").innerHTML = (await Promise.all(files.slice(0, 50).map(identify))).join("");
  } });
})();
