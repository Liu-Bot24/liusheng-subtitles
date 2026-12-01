"""Measure the tracked extension as loaded unpacked and as a reproducible DEFLATE-9 ZIP."""
import io
import json
import subprocess
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def git(*args):
    return subprocess.check_output(["git", *args])


def measure(revision):
    working = revision == "working"
    names = (git("ls-files", "-z", "extension") if working else
             git("ls-tree", "-rz", "--name-only", revision, "--", "extension"))
    paths = sorted(name.decode() for name in names.split(b"\0") if name)
    raw_bytes = js_lines = source_lines = 0
    stream = io.BytesIO()
    with ZipFile(stream, "w") as package:
        for name in paths:
            # --filters materializes the same checkout line endings as an unpacked extension.
            data = (Path(name).read_bytes() if working else
                    git("cat-file", "--filters", revision + ":" + name))
            relative = name.removeprefix("extension/")
            entry = ZipInfo(relative, date_time=(1980, 1, 1, 0, 0, 0))
            package.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
            raw_bytes += len(data)
            if "/vendor/" not in name:
                suffix = Path(name).suffix
                if suffix in {".js", ".mjs", ".css", ".html"}:
                    count = len(data.splitlines())
                    source_lines += count
                    if suffix in {".js", ".mjs"}:
                        js_lines += count
        wasm = package.getinfo("web-ffmpeg/vendor/@ffmpeg/core/ffmpeg-core.wasm")
    return dict(revision=revision, files=len(paths), raw_bytes=raw_bytes, zip_bytes=stream.tell(),
                wasm_raw=wasm.file_size, wasm_deflated=wasm.compress_size,
                authored_js_lines=js_lines, authored_js_html_css_lines=source_lines)


for arg in sys.argv[1:] or ["working"]:
    print(json.dumps(measure(arg)), flush=True)
