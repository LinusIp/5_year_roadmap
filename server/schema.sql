-- The Atlas API's D1 schema (server/d1-store.ts also creates it on first use).
CREATE TABLE IF NOT EXISTS objects (
  uid TEXT NOT NULL, sha TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL,
  bytes INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (uid, sha));
CREATE TABLE IF NOT EXISTS refs (uid TEXT NOT NULL, branch TEXT NOT NULL, sha TEXT NOT NULL, PRIMARY KEY (uid, branch));
CREATE TABLE IF NOT EXISTS usage (uid TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (uid, day));
