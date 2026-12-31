-- madan01 候选专用。快照只追加。通过唯一约束与触发器一次性切换可见版本。
CREATE TABLE IF NOT EXISTS clubs(
 id TEXT PRIMARY KEY, label TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1)), created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS grants(
 club TEXT NOT NULL REFERENCES clubs(id), email TEXT NOT NULL, granted_at TEXT NOT NULL,
 PRIMARY KEY(club,email)
);
CREATE INDEX IF NOT EXISTS grants_by_email ON grants(email,club);
CREATE TABLE IF NOT EXISTS books(
 club TEXT NOT NULL REFERENCES clubs(id), revision INTEGER NOT NULL CHECK(revision>0),
 body TEXT NOT NULL, meta TEXT NOT NULL, published_at TEXT NOT NULL, actor TEXT NOT NULL,
 restored_from INTEGER, PRIMARY KEY(club,revision)
);
CREATE TRIGGER IF NOT EXISTS check_next BEFORE INSERT ON books
 WHEN NEW.revision <> (SELECT revision + 1 FROM clubs WHERE id=NEW.club)
 BEGIN SELECT RAISE(ABORT,'revision conflict'); END;
CREATE TRIGGER IF NOT EXISTS advance AFTER INSERT ON books
 BEGIN UPDATE clubs SET revision=NEW.revision WHERE id=NEW.club; END;
