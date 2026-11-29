const { DatabaseSync } = require("node:sqlite");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");

function registerLibrary({
  app,
  ipcMain,
  dialog,
  shell,
  safeStorage,
  auth,
  clipboard,
  isTrustedRequest,
  getWindow
}) {
  const databasePath = path.join(
    app.getPath("userData"),
    "orbit.sqlite"
  );

  const filesDirectory = path.join(
    app.getPath("userData"),
    "library-files"
  );

  const db = new DatabaseSync(databasePath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS library_items (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      parent_id TEXT REFERENCES library_items(id),
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT '',
      stored_name TEXT NOT NULL DEFAULT '',
      original_name TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS library_owner_parent
    ON library_items(user_id, parent_id);
  `);

  const textTypes = new Set([
    "note",
    "quote",
    "prompt",
    "code",
    "secret"
  ]);

  let mutating = false;

  function requireUser() {
    const user = auth.current();

    if (!user) {
      throw new Error("Sign in to use your library.");
    }

    return user.id;
  }

  function getOwned(userId, id) {
    if (typeof id !== "string") {
      throw new Error("Invalid item.");
    }

    const item = db.prepare(`
      SELECT *
      FROM library_items
      WHERE id = ? AND user_id = ?
    `).get(id, userId);

    if (!item) {
      throw new Error("Item not found.");
    }

    return item;
  }

  function validateParent(userId, parentId) {
    if (parentId === null || parentId === undefined) {
      return null;
    }

    const parent = getOwned(userId, parentId);

    if (parent.type !== "folder") {
      throw new Error("Choose a folder.");
    }

    return parent.id;
  }

  function validateTitle(value) {
    if (typeof value !== "string") {
      throw new Error("Enter a title.");
    }

    const title = value.trim();

    if (!title || title.length > 160) {
      throw new Error("Use a title of 1–160 characters.");
    }

    return title;
  }

  function encodeContent(type, value) {
    if (typeof value !== "string" || value.length > 200000) {
      throw new Error("Content must be under 200,000 characters.");
    }

    if (type !== "secret") {
      return value;
    }

    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error(
        "Secure storage is unavailable. The secret was not saved."
      );
    }

    return safeStorage.encryptString(value).toString("base64");
  }

  function decodeContent(item) {
    if (item.type !== "secret") {
      return item.content;
    }

    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error("Secure storage is unavailable.");
    }

    try {
      return safeStorage.decryptString(
        Buffer.from(item.content, "base64")
      );
    } catch {
      throw new Error(
        "This secret could not be decrypted by this Windows account."
      );
    }
  }

  function metadata(item) {
    return {
      id: item.id,
      parent_id: item.parent_id,
      type: item.type,
      title: item.title,
      language: item.language,
      original_name: item.original_name,
      size: item.size,
      created_at: item.created_at,
      updated_at: item.updated_at
    };
  }

  function insertItem({
    userId,
    parentId,
    type,
    title,
    content = "",
    language = "",
    storedName = "",
    originalName = "",
    size = 0
  }) {
    const id = randomUUID();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO library_items (
        id, user_id, parent_id, type, title, content,
        language, stored_name, original_name, size,
        created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      userId,
      parentId,
      type,
      title,
      content,
      language,
      storedName,
      originalName,
      size,
      now,
      now
    );

    return id;
  }

  function handle(name, callback, mutation = false) {
    ipcMain.handle(`library:${name}`, async (event, input) => {
      if (!isTrustedRequest(event)) {
        return { error: "Untrusted request." };
      }

      let locked = false;

      try {
        if (mutation) {
          if (mutating) {
            throw new Error("Please wait for the current operation.");
          }

          mutating = true;
          locked = true;
        }

        const userId = requireUser();
        const data = await callback(userId, input || {});

        return { data };
      } catch (error) {
        return {
          error: error.message || "Library operation failed."
        };
      } finally {
        if (locked) {
          mutating = false;
        }
      }
    });
  }

  handle("list", (userId) => {
    const rows = db.prepare(`
      SELECT *
      FROM library_items
      WHERE user_id = ?
      ORDER BY
        CASE WHEN type = 'folder' THEN 0 ELSE 1 END,
        title COLLATE NOCASE
    `).all(userId);

    // Content, including encrypted secrets, is omitted from lists.
    return rows.map(metadata);
  });

  handle("get", async (userId, input) => {
    const item = getOwned(userId, input.id);
    const result = {
      ...metadata(item),
      content: decodeContent(item)
    };

    if (item.type === "photo") {
      const extension = path.extname(item.original_name).toLowerCase();

      const mimeTypes = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".bmp": "image/bmp"
      };

      const mime = mimeTypes[extension];

      if (!mime) {
        throw new Error("Unsupported photo format.");
      }

      const bytes = await fs.readFile(
        path.join(filesDirectory, item.stored_name)
      );

      result.photoUrl =
        `data:${mime};base64,${bytes.toString("base64")}`;
    }

    return result;
  });

  handle("create", (userId, input) => {
    const type = input.type;

    if (type !== "folder" && !textTypes.has(type)) {
      throw new Error("Unsupported item type.");
    }

    const parentId = validateParent(userId, input.parentId);
    const title = validateTitle(input.title);

    const language =
      typeof input.language === "string"
        ? input.language.slice(0, 60)
        : "";

    return insertItem({
      userId,
      parentId,
      type,
      title,
      content:
        type === "folder"
          ? ""
          : encodeContent(type, input.content ?? ""),
      language: type === "code" ? language : ""
    });
  }, true);

  handle("update", (userId, input) => {
    const item = getOwned(userId, input.id);

    const title = validateTitle(input.title);
    const parentId = validateParent(userId, input.parentId);

    // Prevent moving a folder into itself or one of its descendants.
    if (item.type === "folder") {
      let cursor = parentId;
      const visited = new Set();

      while (cursor) {
        if (cursor === item.id || visited.has(cursor)) {
          throw new Error("A folder cannot contain itself.");
        }

        visited.add(cursor);
        cursor = getOwned(userId, cursor).parent_id;
      }
    }

    const content = textTypes.has(item.type)
      ? encodeContent(item.type, input.content ?? "")
      : item.content;

    const language =
      item.type === "code" && typeof input.language === "string"
        ? input.language.slice(0, 60)
        : item.language;

    db.prepare(`
      UPDATE library_items
      SET title = ?, parent_id = ?, content = ?,
          language = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      title,
      parentId,
      content,
      language,
      new Date().toISOString(),
      item.id,
      userId
    );

    return null;
  }, true);

  handle("import", async (userId, input) => {
    const parentId = validateParent(userId, input.parentId);
    const photo = input.kind === "photo";

    const options = {
      title: photo ? "Add photos to Library" : "Add files to Library",
      properties: ["openFile", "multiSelections"]
    };

    if (photo) {
      options.filters = [{
        name: "Photos",
        extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"]
      }];
    }

    const selection = await dialog.showOpenDialog(
      getWindow(),
      options
    );

    if (selection.canceled) {
      return { count: 0 };
    }

    await fs.mkdir(filesDirectory, { recursive: true });

    // Validate the full selection before copying.
    const entries = [];

    for (const filePath of selection.filePaths) {
      const stat = await fs.stat(filePath);
      const limit = photo ? 15 * 1024 * 1024 : 100 * 1024 * 1024;

      if (!stat.isFile()) {
        throw new Error("Select regular files.");
      }

      if (stat.size > limit) {
        throw new Error(
          `${path.basename(filePath)} exceeds the ${
            photo ? "15 MB photo" : "100 MB file"
          } limit.`
        );
      }

      if (
        photo &&
        !/\.(png|jpe?g|webp|gif|bmp)$/i.test(filePath)
      ) {
        throw new Error("Select a supported photo format.");
      }

      entries.push({
        filePath,
        size: stat.size,
        originalName: path.basename(filePath)
      });
    }

    const copiedPaths = [];
    let transactionStarted = false;

    try {
      const prepared = [];

      for (const entry of entries) {
        // Store under generated names, never renderer-provided paths.
        const storedName = randomUUID();
        const destination = path.join(filesDirectory, storedName);

        await fs.copyFile(entry.filePath, destination);
        copiedPaths.push(destination);

        prepared.push({ ...entry, storedName });
      }

      // A sign-out during the native picker must cancel the import.
      if (auth.current()?.id !== userId) {
        throw new Error("Your session changed. Import canceled.");
      }

      validateParent(userId, parentId);

      db.exec("BEGIN");
      transactionStarted = true;

      for (const entry of prepared) {
        insertItem({
          userId,
          parentId,
          type: photo ? "photo" : "file",
          title: entry.originalName,
          storedName: entry.storedName,
          originalName: entry.originalName,
          size: entry.size
        });
      }

      db.exec("COMMIT");
      transactionStarted = false;

      return { count: prepared.length };
    } catch (error) {
      if (transactionStarted) {
        db.exec("ROLLBACK");
      }

      await Promise.all(
        copiedPaths.map(filePath =>
          fs.unlink(filePath).catch(() => {})
        )
      );

      throw error;
    }
  }, true);

  handle("reveal", async (userId, input) => {
    const item = getOwned(userId, input.id);

    if (!["file", "photo"].includes(item.type)) {
      throw new Error("This item has no attached file.");
    }

    const filePath = path.join(filesDirectory, item.stored_name);
    await fs.access(filePath);

    shell.showItemInFolder(filePath);

    return null;
  });

  handle("delete", async (userId, input) => {
    const item = getOwned(userId, input.id);

    if (item.type === "folder") {
      const child = db.prepare(`
        SELECT id
        FROM library_items
        WHERE parent_id = ?
        LIMIT 1
      `).get(item.id);

      if (child) {
        throw new Error(
          "Move or delete the folder’s contents before deleting it."
        );
      }
    }

    if (item.stored_name) {
      try {
        await fs.unlink(
          path.join(filesDirectory, item.stored_name)
        );
      } catch (error) {
        if (error.code !== "ENOENT") {
          throw error;
        }
      }
    }

    db.prepare(`
      DELETE FROM library_items
      WHERE id = ? AND user_id = ?
    `).run(item.id, userId);

    return null;
  }, true);

   handle("pastePhoto", async (userId, input) => {
  const parentId = validateParent(userId, input.parentId);
  const image = clipboard.readImage();

  if (image.isEmpty()) {
    throw new Error(
      "No photo found in the clipboard. Copy an image first."
    );
  }

  const bytes = image.toPNG();

  if (!bytes.length || bytes.length > 15 * 1024 * 1024) {
    throw new Error("The pasted photo must be under 15 MB.");
  }

  await fs.mkdir(filesDirectory, { recursive: true });

  const storedName = randomUUID();
  const destination = path.join(filesDirectory, storedName);
  const timestamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-");

  const title = `Pasted photo ${timestamp}.png`;

  try {
    await fs.writeFile(destination, bytes, { flag: "wx" });

    if (auth.current()?.id !== userId) {
      throw new Error("Your session changed. Paste canceled.");
    }

    validateParent(userId, parentId);

    return insertItem({
      userId,
      parentId,
      type: "photo",
      title,
      storedName,
      originalName: title,
      size: bytes.length
    });
  } catch (error) {
    await fs.unlink(destination).catch(() => {});
    throw error;
  }
}, true);

handle("copyPhoto", async (userId, input) => {
  const item = getOwned(userId, input.id);

  if (item.type !== "photo") {
    throw new Error("Select a photo to copy.");
  }

  const { nativeImage } = require("electron");

  const bytes = await fs.readFile(
    path.join(filesDirectory, item.stored_name)
  );

  const image = nativeImage.createFromBuffer(bytes);

  if (image.isEmpty()) {
    throw new Error("This photo could not be copied.");
  }

  if (auth.current()?.id !== userId) {
    throw new Error("Your session changed. Copy canceled.");
  }

  clipboard.writeImage(image);

  return null;
});

  return {
    close() {
      db.close();
    }
  };
}

module.exports = { registerLibrary };