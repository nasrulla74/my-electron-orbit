const { DatabaseSync } = require("node:sqlite");
const {
  randomBytes,
  scrypt,
  timingSafeEqual
} = require("node:crypto");
const { promisify } = require("node:util");

const deriveKey = promisify(scrypt);

function createAuth(databasePath) {
  const db = new DatabaseSync(databasePath);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      salt TEXT NOT NULL,
      password_hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS session (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      user_id INTEGER NOT NULL REFERENCES users(id)
    );
  `);

  let busy = false;

  function current() {
    const row = db.prepare(`
      SELECT users.id, users.name, users.email
      FROM users
      JOIN session ON session.user_id = users.id
      WHERE session.id = 1
    `).get();

    return row ? { ...row } : null;
  }

  function saveSession(userId) {
    db.prepare(`
      INSERT OR REPLACE INTO session (id, user_id)
      VALUES (1, ?)
    `).run(userId);
  }

  async function authenticate(mode, input) {
    if (busy) {
      throw new Error("Please wait for the current request.");
    }

    busy = true;

    try {
      if (
        !input ||
        typeof input.email !== "string" ||
        typeof input.password !== "string"
      ) {
        throw new Error("Enter your email and password.");
      }

      const email = input.email.trim().toLowerCase();
      const password = input.password;

      if (
        email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ) {
        throw new Error("Enter a valid email address.");
      }

      if (!password || password.length > 1024) {
        throw new Error("Enter a password of 1–1024 characters.");
      }

      if (mode === "signup") {
        const name =
          typeof input.name === "string"
            ? input.name.trim()
            : "";

        if (!name || name.length > 80) {
          throw new Error("Enter a name of 1–80 characters.");
        }

        if (password.length < 8) {
          throw new Error("Use at least 8 characters for your password.");
        }

        const existing = db.prepare(
          "SELECT id FROM users WHERE email = ?"
        ).get(email);

        if (existing) {
          throw new Error("An account with this email already exists.");
        }

        const salt = randomBytes(16).toString("hex");
        const key = await deriveKey(password, salt, 64);

        const result = db.prepare(`
          INSERT INTO users (name, email, salt, password_hash)
          VALUES (?, ?, ?, ?)
        `).run(name, email, salt, key.toString("hex"));

        saveSession(Number(result.lastInsertRowid));
      } else {
        const user = db.prepare(
          "SELECT * FROM users WHERE email = ?"
        ).get(email);

        // Derive a key even if the account does not exist.
        const key = await deriveKey(
          password,
          user?.salt ?? "missing-account-salt",
          64
        );

        if (
          !user ||
          !timingSafeEqual(
            key,
            Buffer.from(user.password_hash, "hex")
          )
        ) {
          throw new Error("Incorrect email or password.");
        }

        saveSession(user.id);
      }

      return current();
    } finally {
      busy = false;
    }
  }

  return {
    current,

    signup(input) {
      return authenticate("signup", input);
    },

    login(input) {
      return authenticate("login", input);
    },

    logout() {
      db.prepare("DELETE FROM session").run();
      return null;
    },

    close() {
      db.close();
    }
  };
}

module.exports = { createAuth };