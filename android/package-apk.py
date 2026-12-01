import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile


stage = Path(sys.argv[1])
native = stage / "arcore" / "jni"
dex_files = sorted(stage.glob("classes*.dex"))
libraries = sorted(native.glob("*/*.so"))
if not dex_files or not libraries:
    raise RuntimeError("Missing DEX or ARCore libraries")

with ZipFile(stage / "unsigned.apk") as resources, ZipFile(stage / "assembled.apk", "w") as apk:
    for entry in resources.infolist():
        apk.writestr(entry.filename, resources.read(entry), compress_type=entry.compress_type)
    for dex in dex_files:
        apk.write(dex, dex.name, compress_type=ZIP_DEFLATED)
    for library in libraries:
        apk.write(library, f"lib/{library.relative_to(native).as_posix()}", compress_type=ZIP_STORED)
