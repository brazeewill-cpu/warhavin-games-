#!/usr/bin/env python3
"""Compare a local Maven OSV ZIP with resolved build coordinates and the Android lockfile.

Usage: python3 scripts/audit-android.py Maven.zip gradle.txt android/app/gradle.lockfile
Supply one exact group:artifact:version per line in gradle.txt, taken from the
resolved buildscript classpath. Download the public Maven/all.zip independently.
No network or extraction is performed. Use --check to fail on advisory matches.
"""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
import zipfile

URL = "https://osv-vulnerabilities.storage.googleapis.com/Maven/all.zip"


def digest(path):
    h = sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def version_key(label):
    # Only forms observed in applicable Maven records are supported. Unknown
    # qualifiers fail the audit so they can be evaluated before a clean report.
    match = re.fullmatch(
        r"(\d+(?:\.\d+)*)(?:[.-](final|alpha|beta|rc|android|jre)(?:-?(\d+))?)?",
        label.lower(),
    )
    if not match:
        raise ValueError(f"Review unsupported Maven version {label!r}")
    numbers, qualifier, suffix = match.groups()
    fields = [int(n) for n in numbers.split(".")]
    while fields and fields[-1] == 0:
        fields.pop()
    rank = {"alpha": -3, "beta": -2, "rc": -1, None: 0, "final": 0, "android": 1, "jre": 2}
    return tuple(fields), rank[qualifier], int(suffix or "0")


def covers(range_info, version):
    # This dataset uses inclusive introductions and exclusive fixed bounds.
    events = range_info["events"]
    if range_info["type"] != "ECOSYSTEM" or len(events) != 2 or (
        set(events[0]) != {"introduced"} or set(events[1]) != {"fixed"}
    ):
        raise ValueError(f"Review unsupported OSV interval {range_info!r}")
    start = events[0]["introduced"]
    end = events[1]["fixed"]
    lower, upper = version_key(start), version_key(end)
    if lower >= upper:
        raise ValueError(f"Invalid OSV interval {range_info!r}")
    return lower <= version_key(version) < upper


def coordinates(inventory, lockfile):
    build = inventory.read_text().splitlines()
    if not build or len(build) != len(set(build)):
        raise ValueError("Expected unique build coordinates")
    runtime, tests = set(), set()
    for line in lockfile.read_text().splitlines():
        if not line or line.startswith(("#", "empty=")):
            continue
        coordinate, configs = line.split("=")
        if "debugRuntimeClasspath" in configs.split(","):
            runtime.add(coordinate)
        if "debugUnitTestRuntimeClasspath" in configs.split(","):
            tests.add(coordinate)
    scopes = {"build": set(build), "runtime": runtime, "unitTest": tests - runtime}
    for name, entries in scopes.items():
        if not entries or not all(re.fullmatch(r"[^:\s]+:[^:\s]+:[^:\s]+", e) for e in entries):
            raise ValueError(f"Missing or malformed {name} inventory")
    return scopes


def scan(snapshot, inventory, lockfile):
    scopes = coordinates(inventory, lockfile)
    applicable = defaultdict(list)
    for scope, entries in scopes.items():
        for coordinate in entries:
            name, version = coordinate.rsplit(":", 1)
            applicable[name].append((scope, version))
    matches = {scope: {} for scope in scopes}
    inspected = {scope: set() for scope in scopes}
    info = dict(url=URL, sha256=digest(snapshot), records=0, withdrawn=0,
                latestPublished="", latestModified="")
    if snapshot.stat().st_size > 256 * 1024**2:
        raise ValueError("Review compressed OSV archive size")
    with zipfile.ZipFile(snapshot) as archive:
        if not archive.infolist() or sum(f.file_size for f in archive.infolist()) > 512 * 1024**2:
            raise ValueError("Review OSV archive size")
        for member in archive.infolist():
            if member.file_size > 8 * 1024**2:
                raise ValueError("Review oversized advisory")
            advisory = json.loads(archive.read(member))
            if not advisory.get("id"):
                raise ValueError("Missing advisory identifier")
            info["records"] += 1
            info["latestPublished"] = max(info["latestPublished"], advisory.get("published", ""))
            info["latestModified"] = max(info["latestModified"], advisory.get("modified", ""))
            if advisory.get("withdrawn"):
                info["withdrawn"] += 1
                continue
            for affected in advisory.get("affected", []):
                package = affected.get("package", {})
                if package.get("ecosystem") != "Maven":
                    continue
                name = package["name"]
                for scope, version in applicable.get(name, ()):
                    identifier = advisory["id"]
                    inspected[scope].add(identifier)
                    exact = version in affected.get("versions", [])
                    intervals = [r for r in affected.get("ranges", []) if covers(r, version)]
                    if not affected.get("versions") and not affected.get("ranges"):
                        raise ValueError(f"Review unbounded record {identifier}")
                    if not exact and not intervals:
                        continue
                    coordinate = f"{name}:{version}"
                    result = matches[scope].setdefault((identifier, coordinate), dict(
                        id=identifier, coordinate=coordinate, aliases=advisory.get("aliases", []),
                        exact=False, fixed=[],
                    ))
                    result["exact"] |= exact
                    result["fixed"] = sorted(set(result["fixed"]).union(
                        r["events"][1]["fixed"] for r in intervals
                    ))
    if not any(inspected.values()):
        raise ValueError("No relevant Maven records found. Check snapshot and inventory.")
    results = {}
    for scope, entries in scopes.items():
        findings = [matches[scope][key] for key in sorted(matches[scope])]
        results[scope] = dict(coordinates=sorted(entries), recordsCompared=len(inspected[scope]),
                              findings=findings, advisories=len({r["id"] for r in findings}))
    return dict(snapshot=info, lockfileSha256=digest(lockfile), inventorySha256=digest(inventory),
                method="Explicit affected versions and Maven ecosystem intervals. Withdrawn records excluded.",
                scope="Buildscript classpath, debug runtime lock entries including metadata, and additional unit test runtime lock entries.",
                limits="Package/version matches do not establish reachability. The OSV Maven snapshot excludes unreported issues and separate toolchain, operating system and WebView risks.",
                scopes=results)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for name in ("snapshot", "inventory", "lockfile"):
        cli.add_argument(name, type=Path)
    cli.add_argument("--check", action="store_true")
    args = cli.parse_args()
    report = scan(args.snapshot, args.inventory, args.lockfile)
    print(json.dumps(report, indent=2, sort_keys=True))
    if args.check and any(s["findings"] for s in report["scopes"].values()):
        raise SystemExit(1)
