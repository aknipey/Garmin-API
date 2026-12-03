"""Command line: python -m app.cli {status,sync,probe,reparse,import-fit,recompute}"""
from __future__ import annotations

import argparse
import json

from . import db
from .analytics import pipeline
from .ingest import garmin


def main() -> None:
    ap = argparse.ArgumentParser(prog="pacelab")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("status", help="show Garmin sync + data status")
    sy = sub.add_parser("sync", help="pull data from the Garmin Personal API")
    sy.add_argument("--full", action="store_true", help="re-fetch the entire history")
    sy.add_argument("--no-files", action="store_true", help="skip downloading activity FIT files")
    sub.add_parser("probe", help="print the structure (keys/types only) of each Personal API response")
    sub.add_parser("reparse", help="re-parse every stored raw Garmin payload")
    fi = sub.add_parser("import-fit", help="import .fit files / a Garmin data-export folder or zip")
    fi.add_argument("path")
    sub.add_parser("recompute", help="recompute all derived metrics")
    args = ap.parse_args()

    with db.session() as conn:
        if args.cmd == "status":
            print(json.dumps(garmin.status(conn), indent=2, default=str))
            return
        if args.cmd == "probe":
            print(json.dumps(garmin.probe(conn), indent=2))
            return
        if args.cmd == "sync":
            print(garmin.sync(conn, full=args.full, with_files=not args.no_files))
        elif args.cmd == "reparse":
            print(f"Re-parsed {garmin.reparse_all(conn)} records")
        elif args.cmd == "import-fit":
            from .ingest import fit
            print(f"Imported {fit.import_path(conn, args.path)} activities")
        n = pipeline.recompute_all(conn, full=args.cmd == "recompute")
        print(f"Metrics up to date for {n} activities")


if __name__ == "__main__":
    main()
