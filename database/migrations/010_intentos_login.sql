-- ============================================================
-- Intentos de inicio de sesión, para frenar a quien prueba contraseñas.
--
-- Una fila por correo + IP y otra por correo con ip = '' (la suma de
-- todas las IP). Ver lib/intentos-login.ts. No es dato de negocio: se
-- puede vaciar cuando sea para desbloquear a todos.
-- Idempotente: se puede volver a correr.
-- ============================================================

CREATE TABLE IF NOT EXISTS intentos_login (
  email    VARCHAR(255) NOT NULL,
  ip       VARCHAR(64)  NOT NULL DEFAULT '',
  intentos INT          NOT NULL DEFAULT 1,
  inicio   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (email, ip)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
