import React, { useEffect, useState } from "react";

import {
  Folder,
  File,
  Image,
  StickyNote,
  Quote,
  Sparkles,
  Code2,
  LockKeyhole,
  Search,
  Plus,
  Upload,
  ArrowLeft,
  X,
  Trash2,
  Pencil,
  FolderOpen,
  Copy,
    ClipboardPaste
} from "lucide-react";

import "../../styles/library.css";

const types = {
  folder: { label: "Folder", icon: Folder },
  file: { label: "File", icon: File },
  photo: { label: "Photo", icon: Image },
  note: { label: "Note", icon: StickyNote },
  quote: { label: "Quote", icon: Quote },
  prompt: { label: "Prompt", icon: Sparkles },
  code: { label: "Code snippet", icon: Code2 },
  secret: { label: "Secret", icon: LockKeyhole }
};

const textTypes = ["note", "quote", "prompt", "code", "secret"];

async function request(promise) {
  const result = await promise;

  if (result.error) {
    throw new Error(result.error);
  }

  return result.data;
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function Library() {
  const [items, setItems] = useState([]);
  const [parentId, setParentId] = useState(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [menuOpen, setMenuOpen] = useState(false);
  const [editor, setEditor] = useState(null);
  const [viewer, setViewer] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [notice, setNotice] = useState("");

  async function reload() {
    const data = await request(window.orbit.library.list());
    setItems(data);
  }

  useEffect(() => {
    let mounted = true;

    window.orbit.library.list()
      .then(result => {
        if (result.error) throw new Error(result.error);
        if (mounted) setItems(result.data);
      })
      .catch(error => {
        if (mounted) setError(error.message);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const currentFolder = items.find(item => item.id === parentId);
  const folders = items.filter(item => item.type === "folder");

  const visibleItems = items.filter(item => {
    const sameFolder = item.parent_id === parentId;
    const matchesType = filter === "all" || item.type === filter;
    const matchesSearch = item.title
      .toLowerCase()
      .includes(search.toLowerCase());

    return sameFolder && matchesType && matchesSearch;
  });

  function folderPath(id) {
    const names = [];
    const visited = new Set();

    while (id && !visited.has(id)) {
      visited.add(id);

      const folder = items.find(item => item.id === id);
      if (!folder) break;

      names.unshift(folder.title);
      id = folder.parent_id;
    }

    return names.join(" / ");
  }

  function openFolder(id) {
    setParentId(id);
    setSearch("");
    setFilter("all");
    setError("");
  }

  function startCreate(type) {
    setMenuOpen(false);
    setError("");

    setEditor({
      type,
      title: "",
      content: "",
      language: "",
      parentId
    });
  }

  async function run(operation) {
    setBusy(true);
    setError("");

    try {
      await operation();
    } catch (error) {
      setError(error.message || "The operation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function importFiles(kind) {
    setMenuOpen(false);

    await run(async () => {
      await request(
        window.orbit.library.importFiles({ kind, parentId })
      );

      await reload();
    });
  }

  async function pastePhoto() {
  setMenuOpen(false);
  setNotice("");

  await run(async () => {
    await request(
      window.orbit.library.pastePhoto(parentId)
    );

    await reload();
    setNotice("Photo pasted into this folder.");
  });
}

async function copyPhoto(id) {
  setNotice("");

  await run(async () => {
    await request(
      window.orbit.library.copyPhoto(id)
    );

    setNotice("Photo copied to clipboard.");
  });
}

  async function openItem(item) {
    if (item.type === "folder") {
      openFolder(item.id);
      return;
    }

    await run(async () => {
      const full = await request(
        window.orbit.library.get(item.id)
      );

      setViewer(full);
    });
  }

  async function editItem(item) {
    await run(async () => {
      const full = await request(
        window.orbit.library.get(item.id)
      );

      setViewer(null);

      setEditor({
        ...full,
        parentId: full.parent_id
      });
    });
  }

  async function saveEditor(event) {
    event.preventDefault();

    await run(async () => {
      if (editor.id) {
        await request(window.orbit.library.update(editor));
      } else {
        await request(window.orbit.library.create(editor));
      }

      setEditor(null);
      await reload();
    });
  }

  async function deleteItem() {
    await run(async () => {
      await request(
        window.orbit.library.delete(deleteTarget.id)
      );

      setDeleteTarget(null);
      setViewer(null);
      await reload();
    });
  }

  function updateEditor(key, value) {
    setEditor(current => ({
      ...current,
      [key]: value
    }));
  }

  useEffect(() => {
  function handlePaste(event) {
    const target = event.target;

    const editingText =
      target instanceof HTMLElement &&
      (
        target.closest("input, textarea, select") ||
        target.isContentEditable
      );

    if (
      filter !== "photo" ||
      busy ||
      editor ||
      viewer ||
      deleteTarget ||
      editingText
    ) {
      return;
    }

    event.preventDefault();
    void pastePhoto();
  }

  window.addEventListener("paste", handlePaste);

  return () => {
    window.removeEventListener("paste", handlePaste);
  };
}, [filter, parentId, busy, editor, viewer, deleteTarget]);

  const errorBanner = error ? (
    <div className="error" role="alert">
      {error}
    </div>
  ) : null;

  return (
    <section className="library">
      <div className="lib-toolbar">

      {notice && (
  <div className="lib-notice" role="status">
    {notice}
  </div>
)}

      <div className="lib-search">
        <Search size={17} />

    <input
      placeholder="Search this folder…"
      value={search}
      onChange={event => setSearch(event.target.value)}
      aria-label="Search this folder"
    />
  </div>

  <div className="lib-add-wrap">
    <button
      className="lib-add-icon"
      disabled={busy}
      onClick={() => setMenuOpen(!menuOpen)}
      aria-label="Add to library"
      aria-expanded={menuOpen}
      title="Add to library"
    >
      <Plus size={22} />
    </button>

    {menuOpen && (
      <div className="lib-add-menu">
        <button onClick={() => importFiles("file")}>
          <Upload size={16} /> Add files
        </button>

        <button onClick={() => importFiles("photo")}>
          <Image size={16} /> Add photos
        </button>

        <button onClick={pastePhoto} disabled={busy}>
  <ClipboardPaste size={16} />
  Paste photo
</button>

        <div className="lib-menu-divider" />

        {["folder", ...textTypes].map(type => {
          const Icon = types[type].icon;

          return (
            <button
              key={type}
              onClick={() => startCreate(type)}
            >
              <Icon size={16} />
              New {types[type].label.toLowerCase()}
            </button>
          );
        })}
      </div>
    )}
  </div>
</div>

{!editor && !viewer && !deleteTarget && errorBanner}

{parentId && (
  <div className="lib-location lib-folder-path">
    <button
      className="lib-icon-button"
      title="Go to parent folder"
      onClick={() =>
        openFolder(currentFolder?.parent_id ?? null)
      }
    >
      <ArrowLeft size={17} />
    </button>

    <button
      className="lib-root-button"
      onClick={() => openFolder(null)}
    >
      Library
    </button>

    <span>/ {folderPath(parentId)}</span>
  </div>
)}

      {!editor && !viewer && !deleteTarget && errorBanner}

      <div className="lib-controls">
        <div className="lib-location">
          {parentId && (
            <button
              className="lib-icon-button"
              title="Go to parent folder"
              onClick={() =>
                openFolder(currentFolder?.parent_id ?? null)
              }
            >
              <ArrowLeft size={17} />
            </button>
          )}

          <button
            className="lib-root-button"
            onClick={() => openFolder(null)}
          >
            Library
          </button>

          {parentId && (
            <span>/ {folderPath(parentId)}</span>
          )}
        </div>


      </div>

      <div className="lib-filters">
        <button
          className={filter === "all" ? "selected" : ""}
          onClick={() => setFilter("all")}
        >
          All
        </button>

        {Object.entries(types).map(([type, definition]) => (
          <button
            key={type}
            className={filter === type ? "selected" : ""}
            onClick={() => setFilter(type)}
          >
            {definition.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="lib-empty">Loading your library…</div>
      ) : visibleItems.length === 0 ? (
        <div className="lib-empty">
          <FolderOpen size={40} />

          <h3>
            {search || filter !== "all"
              ? "No matching items"
              : "Room for your next idea"}
          </h3>

          <p>
            {search || filter !== "all"
              ? "Try another search or type."
              : "Add a file, create a folder, or save something worth keeping."}
          </p>
        </div>
      ) : (
        <div className="lib-grid">
          {visibleItems.map(item => {
            const Icon = types[item.type].icon;

            return (
              <article
                key={item.id}
                className={`lib-card lib-type-${item.type}`}
              >
                <button
                  className="lib-card-main"
                  onClick={() => openItem(item)}
                  disabled={busy}
                >
                  <div className="lib-card-top">
                    <span className="lib-item-icon">
                      <Icon size={23} />
                    </span>

                    <span className="lib-type-label">
                      {types[item.type].label}
                    </span>
                  </div>

                  <h3>{item.title}</h3>

                  <p>
                    {item.type === "secret"
                      ? "Encrypted • Click to reveal"
                      : item.type === "folder"
                        ? `${items.filter(
                            child => child.parent_id === item.id
                          ).length} items`
                        : ["file", "photo"].includes(item.type)
                          ? formatSize(item.size)
                          : item.type === "code" && item.language
                            ? item.language
                            : "Click to read"}
                  </p>
                </button>

                <div className="lib-card-bottom">
                  <span>
                    {new Date(item.updated_at).toLocaleDateString()}
                  </span>

                  <div>
                    <button
                      className="lib-icon-button"
                      aria-label={`Edit ${item.title}`}
                      onClick={() => editItem(item)}
                      disabled={busy}
                    >
                      <Pencil size={14} />
                    </button>

                    <button
                      className="lib-icon-button"
                      aria-label={`Delete ${item.title}`}
                      onClick={() => {
                        setError("");
                        setDeleteTarget(item);
                      }}
                      disabled={busy}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editor && (
        <div className="lib-modal-backdrop">
          <section
            className="lib-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lib-editor-heading"
          >
            <div className="lib-modal-heading">
              <h2 id="lib-editor-heading">
                {editor.id ? "Edit" : "New"} {types[editor.type].label}
              </h2>

              <button
                className="lib-icon-button"
                aria-label="Close editor"
                onClick={() => {
                  setEditor(null);
                  setError("");
                }}
                disabled={busy}
              >
                <X size={20} />
              </button>
            </div>

            {errorBanner}

            <form onSubmit={saveEditor}>
              <label>
                Title
                <input
                  autoFocus
                  value={editor.title}
                  onChange={event =>
                    updateEditor("title", event.target.value)
                  }
                  maxLength={160}
                  required
                  disabled={busy}
                />
              </label>

              <label>
                Folder
                <select
                  value={editor.parentId || ""}
                  onChange={event =>
                    updateEditor(
                      "parentId",
                      event.target.value || null
                    )
                  }
                  disabled={busy}
                >
                  <option value="">Library — root</option>

                  {folders
                    .filter(folder => folder.id !== editor.id)
                    .map(folder => (
                      <option key={folder.id} value={folder.id}>
                        {folderPath(folder.id)}
                      </option>
                    ))}
                </select>
              </label>

              {editor.type === "code" && (
                <label>
                  Language
                  <input
                    placeholder="Python, JavaScript, SQL…"
                    value={editor.language}
                    onChange={event =>
                      updateEditor("language", event.target.value)
                    }
                    maxLength={60}
                    disabled={busy}
                  />
                </label>
              )}

              {textTypes.includes(editor.type) && (
                <label>
                  {editor.type === "secret" ? "Secret value" : "Content"}

                  {editor.type === "secret" ? (
                    <input
                      type="password"
                      autoComplete="off"
                      value={editor.content}
                      onChange={event =>
                        updateEditor("content", event.target.value)
                      }
                      maxLength={200000}
                      disabled={busy}
                    />
                  ) : (
                    <textarea
                      className={
                        editor.type === "code" ? "lib-code" : ""
                      }
                      value={editor.content}
                      onChange={event =>
                        updateEditor("content", event.target.value)
                      }
                      placeholder="Write something worth keeping…"
                      maxLength={200000}
                      rows={10}
                      disabled={busy}
                    />
                  )}
                </label>
              )}

              {editor.type === "secret" && (
                <p className="lib-hint">
                  Encrypted using this Windows account.
                  Avoid sharing screenshots of revealed secrets.
                </p>
              )}

              <button className="primary" disabled={busy}>
                {busy ? "Saving…" : "Save item"}
              </button>
            </form>
          </section>
        </div>
      )}

      {viewer && (
        <div className="lib-modal-backdrop">
          <section
            className="lib-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lib-view-heading"
          >
            <div className="lib-modal-heading">
              <div>
                <span className="eyebrow">
                  {types[viewer.type].label.toUpperCase()}
                </span>

                <h2 id="lib-view-heading">{viewer.title}</h2>
              </div>

              <button
                className="lib-icon-button"
                aria-label="Close item"
                onClick={() => {
                  setViewer(null);
                  setError("");
                }}
                disabled={busy}
              >
                <X size={20} />
              </button>
            </div>

            {errorBanner}

            {viewer.type === "photo" && (
              <img
                className="lib-photo"
                src={viewer.photoUrl}
                alt={viewer.title}
              />
            )}

            {textTypes.includes(viewer.type) && (
              <pre
                className={
                  ["code", "secret"].includes(viewer.type)
                    ? "lib-view-content lib-code"
                    : "lib-view-content"
                }
              >
                {viewer.content || "Empty content"}
              </pre>
            )}

            {["file", "photo"].includes(viewer.type) && (
              <p className="lib-file-detail">
                {viewer.original_name} · {formatSize(viewer.size)}
              </p>
            )}

            <div className="lib-view-actions">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => editItem(viewer)}
              >
                <Pencil size={16} />
                Edit / move
              </button>

              {viewer.type === "photo" && (
  <button
    className="secondary"
    disabled={busy}
    onClick={() => copyPhoto(viewer.id)}
  >
    <Copy size={16} />
    Copy photo
  </button>
)}

              {["file", "photo"].includes(viewer.type) && (

                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => run(() =>
                    request(window.orbit.library.reveal(viewer.id))
                  )}
                >
                  <FolderOpen size={16} />
                  Show in Explorer
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {deleteTarget && (
        <div className="lib-modal-backdrop">
          <section
            className="lib-modal lib-delete-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lib-delete-heading"
          >
            <h2 id="lib-delete-heading">Delete this item?</h2>

            <p>
              “{deleteTarget.title}” will be permanently removed
              from your library.
              {["file", "photo"].includes(deleteTarget.type) &&
                " Your original file outside Orbit is unaffected."}
            </p>

            {errorBanner}

            <div className="lib-view-actions">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setDeleteTarget(null);
                  setError("");
                }}
              >
                Cancel
              </button>

              <button
                className="lib-danger-button"
                disabled={busy}
                onClick={deleteItem}
              >
                {busy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}