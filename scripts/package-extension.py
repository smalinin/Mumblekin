# SPDX-License-Identifier: MPL-2.0
"""Build installable test archives with only extension runtime assets."""
import argparse
import hashlib
import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist"


# Verify the vendored distribution and collect only the requested dependency tree.
def python_assets():
    root = ROOT / "vendor" / "pyodide"
    checksums = {
        "pyodide.mjs": "1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70",
        "pyodide.asm.mjs": "22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972",
        "pyodide.asm.wasm": "e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329",
        "python_stdlib.zip": "2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28",
        "pyodide-lock.json": "5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010"
    }
    for name in ("Pyodide.LICENSE", "Python.LICENSE"):
        yield "vendor/pyodide/" + name
    lock = root / "pyodide-lock.json"
    if hashlib.sha256(lock.read_bytes()).hexdigest() != checksums[lock.name]:
        raise ValueError("Unexpected Pyodide lock file")
    index = json.loads(lock.read_bytes())["packages"]
    pending = ["numpy", "pandas", "matplotlib"]
    while pending:
        package = index[pending.pop()]
        name = package["file_name"]
        if name not in checksums:
            checksums[name] = package["sha256"]
            pending.extend(package["depends"])
    for name, digest in checksums.items():
        path = root / name
        if path.is_symlink() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected Python asset: {name}")
        yield "vendor/pyodide/" + name


def assets(firefox):
    if not firefox:
        yield from python_assets()
    yield from ("LICENSE", "NOTICE", "background.js", "sidepanel.html", "sidepanel.js")
    for folder in ("components", "fonts", "icons", "lib", "styles", "vendor"):
        for path in sorted((ROOT / folder).rglob("*")):
            relative = path.relative_to(ROOT)
            if path.is_symlink():
                raise ValueError(f"Unexpected symlink: {relative}")
            if path.is_file() and not any(p.startswith(".") for p in relative.parts):
                if relative.parts[:2] == ("vendor", "pyodide"):
                    continue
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
            for name in assets(firefox):
                if firefox and name in {"lib/tools/sandbox-frame.html", "lib/tools/python-frame.html"}:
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
