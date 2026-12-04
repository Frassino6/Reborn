-- Database della redazione (Cloudflare D1), condiviso dai due Worker.
CREATE TABLE IF NOT EXISTS utenti (
  email TEXT PRIMARY KEY,
  aggiunto_il TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS registro (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quando TEXT NOT NULL,
  email TEXT NOT NULL,
  azione TEXT NOT NULL,
  dettagli TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS impostazioni (
  chiave TEXT PRIMARY KEY,
  valore TEXT NOT NULL
);
