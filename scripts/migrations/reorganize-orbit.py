import argparse
import ast
from datetime import datetime
import json
import os
from pathlib import Path
import re
import shutil
import uuid

parser = argparse.ArgumentParser()
parser.add_argument("--apply", action="store_true")
args = parser.parse_args()

root = Path.cwd().resolve()
package = json.loads(
    (root / "package.json").read_text(encoding="utf-8-sig")
)

if package.get("main") != "electron/main.cjs":
    raise SystemExit(
        "Expected original layout; project may already be reorganized."
    )

groups = json.loads(
    Path(__file__).with_name("reorganize-map.json").read_text()
)

moves = {}

for folder, names in groups.items():
    for name in names.split():
        prefix = (
            "electron/" if folder.startswith("backend/")
            else "src/" if folder.startswith("frontend/")
            else ""
        )
        old = prefix + name

        if not (root / old).is_file():
            raise SystemExit("Missing source: " + old)

        moves[old] = folder + "/" + name

for folder in ("electron", "src"):
    for path in (root / folder).rglob("*"):
        if not path.is_file():
            continue

        old = path.relative_to(root).as_posix()

        if old not in moves:
            if path.suffix in (".bak", ".pyc"):
                moves[old] = "archive/legacy/" + old
            else:
                raise SystemExit("Unmapped file: " + old)

for name in ("reorganize-orbit.py", "reorganize-map.json"):
    if (root / name).is_file():
        moves[name] = "scripts/migrations/" + name

for old, new in moves.items():
    if (root / old).is_symlink() or (root / new).exists():
        raise SystemExit(
            "Unexpected link or existing destination: " + new
        )

    if any(
        parent.is_symlink()
        for parent in (root / new).parents
        if parent != root
    ):
        raise SystemExit(
            "Unexpected destination directory link: " + new
        )

if len({value.casefold() for value in moves.values()}) != len(moves):
    raise SystemExit("Destination name collision.")


def relative(target, directory):
    value = os.path.relpath(target, directory).replace("\\", "/")
    return value if value.startswith(".") else "./" + value


def rewrite(old, new, data):
    if (
        new.startswith("archive/")
        or Path(old).suffix not in (".cjs", ".jsx")
    ):
        return data

    text = data.decode("utf-8-sig")
    pattern = (
        r"(\brequire\s*\(\s*|\bfrom\s+|\bimport\s*)"
        r"""(['"])(\.[^'"\r\n]+)\2"""
    )

    def imported(match):
        target = (
            root / Path(old).parent / match[3]
        ).resolve()

        try:
            key = target.relative_to(root).as_posix()
        except ValueError:
            return match[0]

        if key not in moves:
            return match[0]

        return (
            match[1] + match[2]
            + relative(root / moves[key], root / Path(new).parent)
            + match[2]
        )

    text = re.sub(pattern, imported, text)

    if old.startswith("electron/"):
        workers = {
            Path(key).name: value
            for key, value in moves.items()
            if key.startswith("electron/") and key.endswith(".py")
        }

        def worker(match):
            if match[2] not in workers:
                return match[0]

            return (
                match[1]
                + relative(
                    root / workers[match[2]],
                    root / Path(new).parent
                )
                + match[1]
            )

        text = re.sub(
            r"""(['"])([\w.-]+\.py)\1""",
            worker,
            text
        )

    if old == "electron/main.cjs":
        text = text.replace(
            "../dist/index.html",
            "../../dist/index.html"
        )

    return text.encode("utf-8")


contents = {
    new: rewrite(old, new, (root / old).read_bytes())
    for old, new in moves.items()
}

check = moves["check-module-script.py"]
contents[check] = contents[check].replace(
    b"electron/module-upgrade-checks.py",
    moves["electron/module-upgrade-checks.py"].encode()
)

package["main"] = moves["electron/main.cjs"]
contents["package.json"] = (
    json.dumps(package, indent=2) + "\n"
).encode()

contents["index.html"] = (
    (root / "index.html").read_bytes()
    .replace(b"/src/main.jsx", b"/frontend/src/main.jsx")
)

for name, data in contents.items():
    if name.endswith(".py") and not name.startswith("archive/"):
        ast.parse(data.decode("utf-8-sig"), filename=name)

for old, new in sorted(moves.items()):
    print(old + " -> " + new)

if not args.apply:
    print("\nPreview only. Run with --apply after closing Orbit.")
    raise SystemExit(0)

backup = root / "_restructure-backups" / (
    datetime.now().strftime("%Y%m%d-%H%M%S")
    + "-" + uuid.uuid4().hex[:8]
)

originals = set(moves) | {"package.json", "index.html"}

for name in originals:
    target = backup / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(root / name, target)

(backup / "moves.json").write_text(
    json.dumps(moves, indent=2)
)

try:
    for name, data in contents.items():
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)

        temporary = target.with_name(
            target.name + ".restructure-tmp"
        )
        temporary.write_bytes(data)
        os.replace(temporary, target)

    for old in moves:
        (root / old).unlink()

except BaseException:
    for name in contents:
        target = root / name
        target.with_name(
            target.name + ".restructure-tmp"
        ).unlink(missing_ok=True)

    for new in moves.values():
        (root / new).unlink(missing_ok=True)

    for name in originals:
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(backup / name, root / name)

    raise

for folder in ("electron", "src"):
    directories = sorted(
        (root / folder).rglob("*"),
        key=lambda path: len(path.parts),
        reverse=True
    )

    for directory in directories:
        if directory.is_dir() and not any(directory.iterdir()):
            directory.rmdir()

    location = root / folder
    if location.exists() and not any(location.iterdir()):
        location.rmdir()

print("\nMigration complete. Backup: " + str(backup))
print("Next: npm run build, then npm run dev.")
