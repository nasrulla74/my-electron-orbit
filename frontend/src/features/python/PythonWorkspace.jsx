import React, { useEffect, useState } from "react";

import {
  Play,
  Square,
  Trash2,
  Settings2,
  BookPlus,
  Terminal,
  X
} from "lucide-react";

import "../../styles/python.css";

const starterCode = `# Welcome to your Python workspace.

import sys

print("Hello from Orbit!")
print(f"Python version: {sys.version.split()[0]}")

for number in range(1, 6):
    print(f"{number} squared = {number ** 2}")
`;

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

export default function PythonWorkspace() {
  const [code, setCode] = useState(starterCode);
  const [info, setInfo] = useState(null);
  const [running, setRunning] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [saveOpen, setSaveOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let mounted = true;

    request(window.orbit.python.info())
      .then(data => {
        if (mounted) setInfo(data);
      })
      .catch(error => {
        if (mounted) setError(error.message);
      });

    return () => {
      mounted = false;

      // Stop execution when leaving the workspace.
      window.orbit.python.stop().catch(() => {});
    };
  }, []);

  async function runCode() {
    if (running || choosing) return;

    setRunning(true);
    setResult(null);
    setError("");
    setNotice("");

    try {
      const data = await request(
        window.orbit.python.run(code)
      );

      setResult(data);
    } catch (error) {
      setError(error.message);
    } finally {
      setRunning(false);
    }
  }

  async function stopCode() {
    try {
      await request(window.orbit.python.stop());
    } catch (error) {
      setError(error.message);
    }
  }

  async function chooseInterpreter() {
    setChoosing(true);
    setError("");

    try {
      const data = await request(
        window.orbit.python.chooseInterpreter()
      );

      if (data) {
        setInfo(data);
        setNotice("Python interpreter updated.");
      }
    } catch (error) {
      setError(error.message);
    } finally {
      setChoosing(false);
    }
  }

  async function saveToLibrary(event) {
    event.preventDefault();
    setSaving(true);
    setError("");

    try {
      await request(
        window.orbit.library.create({
          type: "code",
          title,
          content: code,
          language: "Python",
          parentId: null
        })
      );

      setSaveOpen(false);
      setTitle("");
      setNotice("Code saved to your Library.");
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }

  function handleEditorKeyDown(event) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void runCode();
      return;
    }

    if (event.key !== "Tab") return;

    event.preventDefault();

    const editor = event.currentTarget;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;

    setCode(
      code.slice(0, start) +
      "    " +
      code.slice(end)
    );

    requestAnimationFrame(() => {
      editor.selectionStart = start + 4;
      editor.selectionEnd = start + 4;
    });
  }

  const lines = code.split("\n").length;

  return (
    <section className="python-workspace">
      <div className="py-toolbar">
        <div className="py-file-name">
          <Terminal size={19} />
          <span>workspace.py</span>
          <span className="py-language">Python</span>
        </div>

        <div className="py-actions">
          <button
            className="py-tool-button"
            title="Choose Python interpreter"
            aria-label="Choose Python interpreter"
            onClick={chooseInterpreter}
            disabled={running || choosing}
          >
            <Settings2 size={18} />
          </button>

          <button
            className="py-tool-button"
            title="Save code to Library"
            aria-label="Save code to Library"
            onClick={() => {
              setError("");
              setSaveOpen(true);
            }}
            disabled={running || !code.trim()}
          >
            <BookPlus size={18} />
          </button>

          {running ? (
            <button
              className="py-stop-button"
              onClick={stopCode}
            >
              <Square size={15} />
              Stop
            </button>
          ) : (
            <button
              className="py-run-button"
              onClick={runCode}
              disabled={choosing || !code.trim()}
              title="Run Python — Ctrl+Enter"
            >
              <Play size={15} />
              Run
            </button>
          )}
        </div>
      </div>

      {!saveOpen && error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {notice && (
        <div className="py-notice" role="status">
          {notice}
        </div>
      )}

      <div className="py-editor-panel">
        <textarea
          className="py-editor"
          value={code}
          onChange={event => setCode(event.target.value)}
          onKeyDown={handleEditorKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="Python code editor"
          maxLength={200000}
          readOnly={running}
        />

        <div className="py-editor-status">
          <span>
            {lines} {lines === 1 ? "line" : "lines"}
          </span>
          <span>UTF-8 · 4 spaces · Ctrl+Enter to run</span>
        </div>
      </div>

      <section className="py-output-panel">
        <div className="py-output-heading">
          <div>
            <Terminal size={16} />
            Output

            {running && (
              <span className="py-running">Running…</span>
            )}

            {!running && result && (
              <span className="py-exit-status">
                {result.exitCode === null
                  ? "Process ended"
                  : `Exit ${result.exitCode}`}
                {" · "}
                {(result.durationMs / 1000).toFixed(2)}s
              </span>
            )}
          </div>

          <button
            className="py-tool-button"
            aria-label="Clear output"
            title="Clear output"
            disabled={running}
            onClick={() => {
              setResult(null);
              setError("");
              setNotice("");
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>

        <div className="py-output-body" aria-live="polite">
          {running ? (
            <p className="py-muted">
              Executing your script. Output appears when it finishes.
            </p>
          ) : result ? (
            <>
              {result.stdout && (
                <pre className="py-stdout">
                  {result.stdout}
                </pre>
              )}

              {result.stderr && (
                <pre className="py-stderr">
                  {result.stderr}
                </pre>
              )}

              {result.message && (
                <p className="py-process-message">
                  {result.message}
                </p>
              )}

              {!result.stdout &&
                !result.stderr &&
                !result.message && (
                  <p className="py-muted">
                    Script finished without output.
                  </p>
                )}
            </>
          ) : (
            <p className="py-muted">
              Run your code to see output here.
            </p>
          )}
        </div>
      </section>

      <div className="py-environment">
        <div>
          <strong>Interpreter</strong>
          <span>{info?.interpreter || "Loading…"}</span>
        </div>

        <div>
          <strong>Working folder</strong>
          <span>{info?.workingDirectory || "Loading…"}</span>
        </div>

        <p>
          Scripts run locally. Files created with relative paths
          are saved in the working folder above.
          Leaving this screen stops execution.
        </p>
      </div>

      {saveOpen && (
        <div className="py-modal-backdrop">
          <section
            className="py-save-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="py-save-title"
          >
            <div className="py-modal-heading">
              <h2 id="py-save-title">Save to Library</h2>

              <button
                className="py-tool-button"
                aria-label="Close"
                onClick={() => {
                  setSaveOpen(false);
                  setError("");
                }}
                disabled={saving}
              >
                <X size={20} />
              </button>
            </div>

            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}

            <form onSubmit={saveToLibrary}>
              <label>
                Snippet title
                <input
                  autoFocus
                  value={title}
                  onChange={event => setTitle(event.target.value)}
                  placeholder="My Python script"
                  maxLength={160}
                  required
                  disabled={saving}
                />
              </label>

              <button className="primary" disabled={saving}>
                {saving ? "Saving…" : "Save snippet"}
                <BookPlus size={17} />
              </button>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}