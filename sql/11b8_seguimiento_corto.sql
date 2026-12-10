-- Additive, idempotent migration. Keep reservations including revoked orders.
CREATE TABLE IF NOT EXISTS seguimiento_alias (
  alias TEXT PRIMARY KEY NOT NULL CHECK(length(alias)=6 AND alias NOT GLOB '*[^23456789ABCDEFGHJKLMNPQRSTUVWXYZ]*'),
  codigo_hash TEXT NOT NULL UNIQUE REFERENCES seguimiento_publico(codigo_hash)
);
