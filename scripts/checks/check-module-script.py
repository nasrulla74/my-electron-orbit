import ast
from pathlib import Path

path = Path("backend/odoo/addons/module-upgrade-checks.py")
tree = ast.parse(path.read_text(encoding="utf-8-sig"))

for node in ast.walk(tree):
    if isinstance(node, ast.Assign):
        if any(
            isinstance(target, ast.Name) and target.id == "script"
            for target in node.targets
        ):
            ast.parse(ast.literal_eval(node.value))
            print("Module preflight Python syntax: OK")
            break
else:
    raise RuntimeError("Embedded script was not found.")
