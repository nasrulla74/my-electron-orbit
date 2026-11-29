const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const {
  buildCreateScript
} = require("../../backend/odoo/instances/odoo-create.cjs");

const filename = path.join(
  os.tmpdir(),
  `orbit-python-check-${process.pid}.py`
);

const source = buildCreateScript({
  id: "00000000-0000-0000-0000-000000000000",
  name: "syntax-test",
  version: "16.0",
  digest: "odoo@sha256:" + "0".repeat(64),
  adminLogin: "syntax-test",
  adminPassword: "placeholder-only",
  masterPassword: "placeholder-only"
});

try {
  fs.writeFileSync(filename, source);

  // Compile only. The installer is NOT executed.
  const check = spawnSync(
    "py",
    [
      "-3",
      "-c",
      "import ast, pathlib, sys; " +
      "ast.parse(pathlib.Path(sys.argv[1]).read_text(encoding='utf-8')); " +
      "print('Embedded Python syntax: OK')",
      filename
    ],
    { stdio: "inherit" }
  );

  if (check.error) {
    console.error(check.error.message);
    console.error(
      "Python launcher unavailable. Replace 'py' with your Python executable."
    );
  }

  process.exitCode = check.status ?? 1;
} finally {
  fs.rmSync(filename, { force: true });
}