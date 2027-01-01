#!/usr/bin/env python3
"""Compare two osv-scanner JSON outputs; report EXISTING / NEW / REMOVED.

Identity (stable, version-agnostic for the same advisory on the same package):
  ecosystem | package_name | osv_id

Exit codes:
  0 — no NEW vulnerabilities
  1 — one or more NEW vulnerabilities
  2 — usage / parse error
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


def _load(path: Path) -> dict[str, Any]:
    try:
        with path.open() as f:
            return json.load(f)
    except FileNotFoundError:
        # Empty / missing scan output → treat as no findings
        return {"results": []}
    except json.JSONDecodeError as e:
        print(f"ERROR: invalid JSON in {path}: {e}", file=sys.stderr)
        sys.exit(2)


def _findings(data: dict[str, Any]) -> dict[str, dict[str, str]]:
    """Map identity → display fields."""
    out: dict[str, dict[str, str]] = {}
    for result in data.get("results") or []:
        source = (result.get("source") or {}).get("path") or "?"
        for pkg_entry in result.get("packages") or []:
            pkg = pkg_entry.get("package") or {}
            name = pkg.get("name") or "?"
            version = pkg.get("version") or "?"
            ecosystem = pkg.get("ecosystem") or "?"
            for vuln in pkg_entry.get("vulnerabilities") or []:
                vid = vuln.get("id") or "?"
                key = f"{ecosystem}|{name}|{vid}"
                # Prefer first seen; keep a representative version for display
                if key not in out:
                    fixed: list[str] = []
                    for aff in vuln.get("affected") or []:
                        for rnge in aff.get("ranges") or []:
                            for ev in rnge.get("events") or []:
                                if "fixed" in ev:
                                    fixed.append(ev["fixed"])
                    db = vuln.get("database_specific") or {}
                    sev = db.get("severity") or ""
                    scores = []
                    for s in vuln.get("severity") or []:
                        if s.get("score"):
                            scores.append(f"{s.get('type', '?')}={s['score']}")
                    out[key] = {
                        "id": vid,
                        "ecosystem": ecosystem,
                        "package": name,
                        "version": version,
                        "source": source,
                        "severity": sev or (",".join(scores) if scores else "unknown"),
                        "fixed": ",".join(sorted(set(fixed))) if fixed else "",
                    }
    return out


def main() -> None:
    if len(sys.argv) != 3:
        print(f"Usage: {sys.argv[0]} <base.json> <head.json>", file=sys.stderr)
        sys.exit(2)

    base = _findings(_load(Path(sys.argv[1])))
    head = _findings(_load(Path(sys.argv[2])))

    base_keys = set(base)
    head_keys = set(head)

    existing = sorted(base_keys & head_keys)
    new = sorted(head_keys - base_keys)
    removed = sorted(base_keys - head_keys)

    def _row(item: dict[str, str]) -> str:
        fixed = f" fixed={item['fixed']}" if item["fixed"] else ""
        return (
            f"  {item['id']}  {item['ecosystem']}:{item['package']}@"
            f"{item['version']}  severity={item['severity']}{fixed}"
            f"  source={item['source']}"
        )

    print(f"EXISTING: {len(existing)}")
    for k in existing:
        print(_row(head[k]))

    print(f"NEW: {len(new)}")
    for k in new:
        print(_row(head[k]))

    print(f"REMOVED: {len(removed)}")
    for k in removed:
        print(_row(base[k]))

    if new:
        print(f"\nFAIL: {len(new)} new vulnerability/vulnerabilities introduced")
        sys.exit(1)

    print("\nPASS: no new vulnerabilities")
    sys.exit(0)


if __name__ == "__main__":
    main()
