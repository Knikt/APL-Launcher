#!/usr/bin/env python3
"""Overlay the local Brazilian app artwork on the latest Tizen 7+ release WGT."""

import argparse
import hashlib
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
API_URL = "https://api.github.com/repos/Knikt/APL-Launcher/releases/latest"
CUSTOM_KEYS = ("globoplay", "recordplus", "sbtplus")
TILE_PATHS = tuple(f"images/apps/{key}-tile.png" for key in CUSTOM_KEYS)
SIGNATURES = {"author-signature.xml", "signature1.xml"}
KEYS_FILE = ROOT / "launcher/js/keys.local.js"


def is_signature(name):
    return (
        name == "author-signature.xml"
        or re.fullmatch(r"signature\d+\.xml", name) is not None
    )


def fetch_latest_release():
    release = json.loads(download(API_URL, accept="application/vnd.github+json"))

    asset = next(
        (
            item
            for item in release.get("assets", [])
            if item.get("name", "").startswith("apl-launcher-full-v")
            and item.get("name", "").endswith(".wgt")
        ),
        None,
    )
    if not asset:
        raise SystemExit("Latest release has no full Tizen 7+ WGT asset")

    url = asset["browser_download_url"]
    if not url.startswith("https://github.com/Knikt/APL-Launcher/releases/download/"):
        raise SystemExit("Latest release returned an unexpected WGT download URL")
    package = download(url)
    if len(package) != asset["size"]:
        raise SystemExit("Downloaded WGT size does not match the GitHub release")
    return package, release["tag_name"]


def download(url, accept=None):
    command = [
        "curl",
        "--fail",
        "--location",
        "--silent",
        "--show-error",
        "--retry",
        "2",
        "--connect-timeout",
        "15",
        "--max-time",
        "180",
        "--user-agent",
        "APL-Launcher-package-patcher",
    ]
    if accept:
        command.extend(["--header", f"Accept: {accept}"])
    command.append(url)
    try:
        result = subprocess.run(
            command, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=190
        )
    except FileNotFoundError as error:
        raise SystemExit("curl is required to download the latest GitHub release") from error
    except subprocess.TimeoutExpired as error:
        raise SystemExit(f"Download timed out: {url}") from error
    except subprocess.CalledProcessError as error:
        detail = error.stderr.decode("utf-8", errors="replace").strip()
        raise SystemExit(f"Download failed: {detail}") from error
    return result.stdout


def parse_assignment(text, variable, opening):
    closing = "]" if opening == "[" else "}"
    pattern = re.compile(
        rf"(window\.{re.escape(variable)}\s*=\s*)"
        rf"({re.escape(opening)}[\s\S]*{re.escape(closing)})"
        rf"(\s*;\s*)\Z"
    )
    match = pattern.search(text)
    if not match:
        raise SystemExit(f"Could not find window.{variable} JSON assignment")
    try:
        value = json.loads(match.group(2))
    except json.JSONDecodeError as error:
        raise SystemExit(f"window.{variable} is not valid JSON: {error}") from error
    return match, value


def serialize_assignment(text, match, value):
    encoded = json.dumps(value, ensure_ascii=False, indent=2)
    return text[: match.start(2)] + encoded + text[match.end(2) :]


def preloaded_array(text):
    match = re.search(r"\bvar\s+PRELOADED\s*=\s*(\[[^\]]*\])\s*;", text, re.S)
    if not match:
        raise SystemExit("Could not find the PRELOADED app ID list")
    literals = re.findall(r'"(?:\\.|[^"\\])*"', match.group(1))
    try:
        values = [json.loads(literal) for literal in literals]
    except json.JSONDecodeError as error:
        raise SystemExit(f"Invalid PRELOADED app ID: {error}") from error
    return match, values


def patch_preloaded(latest_text, local_text):
    latest_match, latest_ids = preloaded_array(latest_text)
    _, local_ids = preloaded_array(local_text)
    merged = latest_ids + [app_id for app_id in local_ids if app_id not in latest_ids]
    replacement = "var PRELOADED = " + json.dumps(merged, ensure_ascii=False) + ";"
    return latest_text[: latest_match.start()] + replacement + latest_text[latest_match.end() :]


def patch_catalog(latest_text, local_text):
    latest_match, latest_catalog = parse_assignment(latest_text, "APL_CATALOG", "[")
    _, local_catalog = parse_assignment(local_text, "APL_CATALOG", "[")
    custom = {item.get("key"): item for item in local_catalog if item.get("key") in CUSTOM_KEYS}
    missing = set(CUSTOM_KEYS) - set(custom)
    if missing:
        raise SystemExit(f"Local catalog is missing custom apps: {', '.join(sorted(missing))}")

    latest_by_key = {item.get("key"): item for item in latest_catalog}
    merged = [custom[key] for key in CUSTOM_KEYS]
    merged.extend(item for item in latest_catalog if item.get("key") not in custom)
    for key in CUSTOM_KEYS:
        tile = custom[key].get("tile")
        if tile != f"images/apps/{key}-tile.png":
            raise SystemExit(f"Unexpected tile path for {key}: {tile}")

    # Keep upstream entries not customized locally, and replace only these three keys.
    if len(latest_by_key) != len(latest_catalog):
        raise SystemExit("Latest package catalog has duplicate app keys")
    return serialize_assignment(latest_text, latest_match, merged)


def patch_metadata(build_text, version_text):
    build_match, build = parse_assignment(build_text, "APL_BUILD", "{")
    manifest = json.loads(version_text)
    if not isinstance(build.get("images"), list) or not isinstance(
        manifest.get("images"), list
    ):
        raise SystemExit("Package metadata has no images list")
    build["images"] = sorted(set(build["images"]).union(TILE_PATHS))
    manifest["images"] = sorted(set(manifest["images"]).union(TILE_PATHS))
    return serialize_assignment(build_text, build_match, build), json.dumps(
        manifest, ensure_ascii=False, indent=1
    ) + "\n"


def local_keys():
    if not KEYS_FILE.is_file():
        return None
    content = KEYS_FILE.read_text(encoding="utf-8")
    if "window.APL_KEYS" not in content:
        raise SystemExit(f"{KEYS_FILE} does not define window.APL_KEYS")
    for name in ("tmdb", "youtube"):
        pattern = rf'(?m)^\s*{name}\s*:\s*"[^"]+"\s*,?\s*$'
        if not re.search(pattern, content):
            raise SystemExit(f"{KEYS_FILE} must contain a non-empty {name} key")
    return content.encode("utf-8")


def patch_package(package, tag, output_dir, source_path=None):
    local_apps = (ROOT / "launcher/js/apps.js").read_text(encoding="utf-8")
    local_catalog = (ROOT / "launcher/js/catalog.js").read_text(encoding="utf-8")
    keys = local_keys()
    tile_files = {
        f"res/wgt/{path}": (ROOT / "launcher" / path).read_bytes()
        for path in TILE_PATHS
    }
    replacements = {
        "res/wgt/js/apps.js": None,
        "res/wgt/js/catalog.js": None,
        "res/wgt/js/build.js": None,
        "res/wgt/version.json": None,
        "res/wgt/js/keys.local.js": keys,
        **tile_files,
    }
    with zipfile.ZipFile(io.BytesIO(package), "r") as original:
        if original.testzip():
            raise SystemExit("Downloaded WGT failed its ZIP CRC check")
        original_names = set(original.namelist())
        required = set(replacements) - set(tile_files)
        missing = required - original_names
        if missing:
            raise SystemExit(f"Latest WGT is missing expected files: {sorted(missing)}")
        if not SIGNATURES.issubset(original_names):
            raise SystemExit("Latest WGT is missing its expected Tizen signature files")

        apps_path = "res/wgt/js/apps.js"
        catalog_path = "res/wgt/js/catalog.js"
        build_path = "res/wgt/js/build.js"
        version_path = "res/wgt/version.json"
        replacements[apps_path] = patch_preloaded(
            original.read(apps_path).decode("utf-8"), local_apps
        ).encode("utf-8")
        replacements[catalog_path] = patch_catalog(
            original.read(catalog_path).decode("utf-8"), local_catalog
        ).encode("utf-8")
        build_text = original.read(build_path).decode("utf-8")
        version_text = original.read(version_path).decode("utf-8")
        build_text, version_text = patch_metadata(build_text, version_text)
        replacements[build_path] = build_text.encode("utf-8")
        replacements[version_path] = version_text.encode("utf-8")

        version_data = json.loads(version_text)
        package_version = version_data.get("version")
        release_version = tag[1:] if tag.startswith("v") else tag
        if not package_version or release_version != package_version:
            raise SystemExit(
                f"Release tag {tag} does not match WGT version {package_version}"
            )
        output = output_dir / f"apl-launcher-full-v{package_version}-patched-unsigned.wgt"
        output.parent.mkdir(parents=True, exist_ok=True)
        if source_path and output.resolve() == source_path.resolve():
            raise SystemExit("Output path cannot overwrite the source WGT")

        written = set()
        with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as patched:
            for info in original.infolist():
                if is_signature(info.filename):
                    continue
                data = replacements.get(info.filename)
                if data is None:
                    data = original.read(info.filename)
                else:
                    written.add(info.filename)
                patched.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
            for name in set(replacements) - written:
                info = zipfile.ZipInfo(name)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o100644 << 16
                patched.writestr(
                    info,
                    replacements[name],
                    compress_type=zipfile.ZIP_DEFLATED,
                    compresslevel=9,
                )

    with zipfile.ZipFile(output, "r") as result:
        if result.testzip():
            raise SystemExit("Patched WGT failed its ZIP CRC check")
        names = set(result.namelist())
        if any(is_signature(name) for name in names):
            raise SystemExit("Old Tizen signatures remain in the patched WGT")
        for name, data in replacements.items():
            if data is not None and result.read(name) != data:
                raise SystemExit(f"Patched WGT entry differs: {name}")

    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    print(f"Created {output}")
    print(f"SHA-256: {digest}")
    if keys:
        print("Included local TMDB and YouTube keys from the ignored keys.local.js file.")
    else:
        print("No local keys.local.js found; upstream key defaults were kept.")
    print("Unsigned: sign this WGT for your TV with Apps2Samsung before installing.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--source",
        type=Path,
        help="use a downloaded full WGT instead of fetching the latest release",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=ROOT / "dist",
        help="directory for the patched WGT (default: dist)",
    )
    args = parser.parse_args()

    if args.source:
        source = args.source.resolve()
        try:
            package = source.read_bytes()
            with zipfile.ZipFile(io.BytesIO(package), "r") as archive:
                version = json.loads(archive.read("res/wgt/version.json"))["version"]
        except (OSError, zipfile.BadZipFile, json.JSONDecodeError, KeyError) as error:
            raise SystemExit(f"Could not load a valid full WGT: {error}") from error
        tag = f"v{version}"
    else:
        package, tag = fetch_latest_release()

    patch_package(
        package,
        tag,
        args.output_dir.resolve(),
        args.source.resolve() if args.source else None,
    )


if __name__ == "__main__":
    main()
