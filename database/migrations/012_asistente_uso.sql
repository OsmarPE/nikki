-- ============================================================
-- Preguntas hechas al asistente por día (de México), para el tope diario
-- que controla el gasto. Ver lib/asistente-uso.ts. No guarda el texto de
-- las preguntas.
-- Idempotente: se puede volver a correr.
-- ============================================================

CREATE TABLE IF NOT EXISTS asistente_uso (
  dia       DATE NOT NULL,
  preguntas INT  NOT NULL DEFAULT 1,
  PRIMARY KEY (dia)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
