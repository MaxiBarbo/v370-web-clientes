-- Apply only after explicit authorization; no raw client IP is stored.
CREATE TABLE IF NOT EXISTS seguimiento_limites (
  clave TEXT PRIMARY KEY NOT NULL CHECK(length(clave)=64 AND clave NOT GLOB '*[^0-9a-f]*'),
  ventana INTEGER NOT NULL CHECK(typeof(ventana)='integer' AND ventana>=0),
  intentos INTEGER NOT NULL CHECK(typeof(intentos)='integer' AND intentos BETWEEN 1 AND 15)
);
CREATE INDEX IF NOT EXISTS seguimiento_limites_ventana ON seguimiento_limites(ventana);
