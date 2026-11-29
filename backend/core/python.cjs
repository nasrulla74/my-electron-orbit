const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

function registerPython({
  app,
  ipcMain,
  dialog,
  auth,
  isTrustedRequest,
  getWindow
}) {
  const workingDirectory = path.join(
    app.getPath("userData"),
    "python-workspace"
  );

  fs.mkdirSync(workingDirectory, { recursive: true });

  const settingsPath = path.join(
    app.getPath("userData"),
    "python-settings.json"
  );

  let interpreter = "";
  let active = null;
  let selecting = false;

  try {
    const settings = JSON.parse(
      fs.readFileSync(settingsPath, "utf8")
    );

    if (typeof settings.interpreter === "string") {
      interpreter = settings.interpreter;
    }
  } catch {
    // Use the Windows Python launcher by default.
  }

  function requireUser() {
    const user = auth.current();

    if (!user) {
      throw new Error("Sign in to use Python.");
    }

    return user.id;
  }

  function killProcessTree(child) {
    if (!child?.pid) return;

    if (process.platform === "win32") {
      const systemRoot = process.env.SystemRoot || "C:\\Windows";

      const killer = spawn(
        path.join(systemRoot, "System32", "taskkill.exe"),
        ["/PID", String(child.pid), "/T", "/F"],
        {
          windowsHide: true,
          shell: false,
          stdio: "ignore"
        }
      );

      killer.on("error", () => {
        child.kill();
      });

      killer.on("exit", code => {
        if (code !== 0) child.kill();
      });
    } else {
      child.kill("SIGKILL");
    }
  }

  function stop(reason = "Stopped by user.") {
    if (!active) return false;

    if (!active.reason) {
      active.reason = reason;
    }

    killProcessTree(active.child);
    return true;
  }

  function handle(name, callback) {
    ipcMain.handle(`python:${name}`, async (event, input) => {
      if (!isTrustedRequest(event)) {
        return { error: "Untrusted request." };
      }

      try {
        const userId = requireUser();

        return {
          data: await callback(userId, input || {})
        };
      } catch (error) {
        return {
          error: error.message || "Python operation failed."
        };
      }
    });
  }

  handle("info", () => ({
    interpreter: interpreter || "Windows Python launcher: py -3",
    workingDirectory
  }));

  handle("chooseInterpreter", async userId => {
    if (active || selecting) {
      throw new Error("Stop the current operation first.");
    }

    selecting = true;

    try {
      const selection = await dialog.showOpenDialog(
        getWindow(),
        {
          title: "Select your Python interpreter",
          properties: ["openFile"],
          filters: [{
            name: "Python executable",
            extensions: ["exe"]
          }]
        }
      );

      if (selection.canceled) {
        return null;
      }

      if (auth.current()?.id !== userId) {
        throw new Error("Your session changed.");
      }

      const selected = selection.filePaths[0];

      if (!/^python(?:\d+(?:\.\d+)*)?\.exe$/i.test(
        path.basename(selected)
      )) {
        throw new Error(
          "Select python.exe, including one inside a virtual environment."
        );
      }

      fs.writeFileSync(
        settingsPath,
        JSON.stringify({ interpreter: selected }, null, 2)
      );

      interpreter = selected;

      return {
        interpreter,
        workingDirectory
      };
    } finally {
      selecting = false;
    }
  });

  handle("run", (userId, input) => {
    if (active || selecting) {
      throw new Error("A Python operation is already running.");
    }

    if (
      typeof input.code !== "string" ||
      !input.code.trim()
    ) {
      throw new Error("Write some Python code first.");
    }

    if (input.code.length > 200000) {
      throw new Error("Keep the script under 200,000 characters.");
    }

    const command = interpreter || "py";

    // "-" reads the script from stdin, avoiding Windows argument limits.
    const args = interpreter
      ? ["-u", "-"]
      : ["-3", "-u", "-"];

    return new Promise(resolve => {
      const started = Date.now();

      const child = spawn(command, args, {
        cwd: workingDirectory,
        windowsHide: true,
        shell: false,
        stdio: ["pipe", "pipe", "pipe"],
        env: {
          ...process.env,
          PYTHONIOENCODING: "utf-8",
          PYTHONUNBUFFERED: "1"
        }
      });

      const state = {
        child,
        userId,
        reason: ""
      };

      active = state;

      let stdout = "";
      let stderr = "";
      let bytes = 0;
      let finished = false;
      let spawnError = "";

      const outputLimit = 1024 * 1024;

      function collect(chunk, isError) {
        if (bytes >= outputLimit) return;

        const available = outputLimit - bytes;
        const accepted = chunk.subarray(0, available);

        bytes += accepted.length;

        if (isError) {
          stderr += accepted.toString("utf8");
        } else {
          stdout += accepted.toString("utf8");
        }

        if (chunk.length > available || bytes >= outputLimit) {
          state.reason = "Stopped: output exceeded 1 MB.";
          killProcessTree(child);
        }
      }

      child.stdout.on("data", chunk => collect(chunk, false));
      child.stderr.on("data", chunk => collect(chunk, true));

      child.on("error", error => {
        spawnError = error.code === "ENOENT"
          ? "Python was not found. Install Python or choose python.exe."
          : error.message;
      });

      // A process that exits early may close stdin before the write ends.
      child.stdin.on("error", () => {});
      child.stdin.end(input.code);

      const timeout = setTimeout(() => {
        state.reason = "Stopped: execution exceeded 60 seconds.";
        killProcessTree(child);
      }, 60000);

      child.on("close", (exitCode, signal) => {
        if (finished) return;
        finished = true;

        clearTimeout(timeout);

        if (active === state) {
          active = null;
        }

        resolve({
          stdout,
          stderr,
          exitCode,
          signal,
          message: spawnError || state.reason,
          durationMs: Date.now() - started
        });
      });
    });
  });

  handle("stop", () => ({
    stopped: stop()
  }));

  return { stop };
}

module.exports = { registerPython };