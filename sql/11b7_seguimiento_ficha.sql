-- Additive migration. Execute in D1 only before the authorized deployment.
CREATE TABLE IF NOT EXISTS seguimiento_ficha (
  codigo_hash TEXT PRIMARY KEY NOT NULL REFERENCES seguimiento_publico(codigo_hash),
  revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  ficha_json TEXT CHECK(ficha_json IS NULL OR (json_valid(ficha_json) AND length(ficha_json)<=1024))
);
CREATE TRIGGER IF NOT EXISTS seguimiento_ficha_revocar
AFTER UPDATE OF estado ON seguimiento_publico
WHEN NEW.estado IS NULL
BEGIN
  DELETE FROM seguimiento_ficha WHERE codigo_hash=NEW.codigo_hash;
END;
