# SPDX-License-Identifier: MPL-2.0
"""Build installable test archives with only extension runtime assets."""
import argparse
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist"


def assets():
    yield from ("LICENSE", "NOTICE", "background.js", "sidepanel.html", "sidepanel.js")
    for folder in ("components", "fonts", "icons", "lib", "styles", "vendor"):
        for path in sorted((ROOT / folder).rglob("*")):
            relative = path.relative_to(ROOT)
            if path.is_symlink():
                raise ValueError(f"Unexpected symlink: {relative}")
            if path.is_file() and not any(p.startswith(".") for p in relative.parts):
                if path.suffix in {".js", ".css", ".html", ".png", ".svg", ".woff2", ".wasm", ".LICENSE"} or path.name == "LICENCE":
                    yield relative.as_posix()


def firefox_manifest(m):
    del m["minimum_chrome_version"], m["key"], m["sandbox"], m["content_security_policy"]["sandbox"]
    m["permissions"].remove("sidePanel")
    m["sidebar_action"] = {
        "default_panel": m.pop("side_panel")["default_path"],
        "default_title": m["name"],
        "open_at_install": False,
    }
    m["background"] = {"scripts": [m["background"]["service_worker"]]}
    m["browser_specific_settings"] = {"gecko": {"id": "dude-mumblekin@quant-terminal.local"}}


def package(browser):
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    firefox = browser == "firefox"
    if firefox:
        firefox_manifest(manifest)
    suffix = "xpi" if firefox else "zip"
    OUT.mkdir(exist_ok=True)
    target = OUT / f"dude-mumblekin-{manifest['version']}-{browser}.{suffix}"
    with NamedTemporaryFile(dir=OUT, delete=False) as tmp:
        path = Path(tmp.name)
    try:
        with ZipFile(path, "w", ZIP_DEFLATED, compresslevel=9) as archive:
            archive.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False))
            for name in assets():
                if firefox and name == "lib/tools/sandbox-frame.html":
                    continue
                data = (ROOT / name).read_bytes()
                if firefox and name.endswith(".js") and not name.startswith("vendor/"):
                    # Firefox's browser namespace exposes promise-based WebExtension APIs.
                    if name != "background.js" and b"chrome." in data:
                        data = b"const chrome = globalThis.browser;\n" + data
                archive.writestr(name, data)
        with ZipFile(path) as archive:
            required = {"LICENSE", "NOTICE", "icons/lucide.svg", "manifest.json", "sidepanel.html", "sidepanel.js", "background.js",
                        "vendor/wllama/wllama.wasm", *manifest["icons"].values(),
                        *manifest.get("sandbox", {}).get("pages", [])}
            missing = required.difference(archive.namelist())
            if missing or archive.testzip():
                raise ValueError(f"Broken archive or missing files: {missing}")
        path.chmod(0o644)
        path.replace(target)
        print(target)
    finally:
        if path.exists():
            path.unlink()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("browser", choices=("chrome", "firefox"))
    package(parser.parse_args().browser)
