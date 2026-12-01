from pathlib import Path
import stat
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

stage, launcher_dir, output = map(Path, sys.argv[1:])
command = launcher_dir / "Start Forma 3D - macOS.command"
files = [(command, command.name), (launcher_dir / "mac-server.mjs", "mac-server.mjs")]
files.extend((p, p.relative_to(stage).as_posix()) for p in sorted((stage / "site").rglob("*")) if p.is_file())
with ZipFile(output, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
    for source, name in files:
        entry = ZipInfo("Forma 3D - macOS/" + name)
        entry.create_system = 3
        entry.external_attr = (stat.S_IFREG | (0o755 if source == command else 0o644)) << 16
        entry.compress_type = ZIP_DEFLATED
        payload = source.read_bytes()
        if source == command:
            payload = payload.replace(b"\r\n", b"\n")
        archive.writestr(entry, payload)
