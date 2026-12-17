// Los usan el navegador y el servidor.
export const MAX_PREGUNTA = 1000;
export const MAX_RESPUESTA = 8000;
/** Mensajes que se mandan como contexto, contando la pregunta nueva. Impar: empieza y termina con la persona. */
export const MAX_MENSAJES = 9;
export const MAX_CITA = 200;

/** Lo que manda /api/asistente mientras responde: un JSON por renglón. */
export type EventoAsistente =
  | { tipo: 'paso'; texto: string }      // qué dato se está consultando
  | { tipo: 'texto'; texto: string }     // siguiente pedazo de la respuesta
  | { tipo: 'borrar' }                   // lo escrito era un comentario previo a consultar, no la respuesta
  | { tipo: 'fin'; consultas: string[]; sugerencias: string[] }
  | { tipo: 'error'; texto: string };
