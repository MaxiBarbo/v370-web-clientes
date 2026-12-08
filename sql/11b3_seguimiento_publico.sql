-- Apply only in an explicitly authorized D1 deployment, not by local installer.
CREATE TABLE IF NOT EXISTS seguimiento_publico (
  codigo_hash TEXT PRIMARY KEY NOT NULL CHECK(length(codigo_hash)=64 AND codigo_hash NOT GLOB '*[^0-9a-f]*'),
  estado TEXT CHECK(estado IS NULL OR estado IN ('Pendiente','Diagnóstico','Presupuestado','Reparación','Listo para retirar','Entregado','Cancelado')),
  revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 9007199254740991),
  actualizado_en TEXT NOT NULL
);
