"""Package only the generic browser build. The receipt belongs to its sender."""
import argparse
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "docs" / "Handoff.zip"
PAGE = ROOT / "dist" / "handoff.html"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    data = PAGE.read_bytes()
    if not args.check:
        info = ZipInfo(PAGE.name, (2026, 1, 1, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        with ZipFile(ARCHIVE, "w") as out:
            out.writestr(info, data, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(ARCHIVE) as archive:
        if archive.namelist() != [PAGE.name] or archive.read(PAGE.name) != data:
            raise SystemExit("Run npm run build and python tools/archive.py to rebuild the public page.")
    print(ARCHIVE.name, ARCHIVE.stat().st_size, "bytes,", PAGE.name, len(data), "bytes")


if __name__ == "__main__":
    main()
