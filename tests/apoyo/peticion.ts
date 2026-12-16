import { AsyncLocalStorage } from 'node:async_hooks';

const general = new Map<string, string>();
const propias = new AsyncLocalStorage<Map<string, string>>();

/** Las cookies de la petición en curso: las de `enOtroNavegador` o, si no, las generales. */
export const cookiesDePeticion = () => propias.getStore() ?? general;

/** Corre `fn` con sus propias cookies, para probar a dos personas trabajando al mismo tiempo. */
export const enOtroNavegador = <T>(fn: () => Promise<T>): Promise<T> => propias.run(new Map(), fn);
