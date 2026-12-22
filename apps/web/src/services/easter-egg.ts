import { normalize } from '@portfolio/shared';

// The three languages together, as in `contact.ts`. Only a message that is nothing but a test
// counts: "teste de API" and "testes automatizados" are real questions.
const TEST =
  /^((alo|oi|ola|som|hello|hi|hey|hola) )*((isso |isto )?e (so |apenas )?um |(this is |just )+a |(esto )?es (solo )?una )?(teste|testando|test|testing|prueba|probando)( (teste|testando|test|testing|prueba|probando|som|1|2|3|123|um|dois|tres|one|two|three|uno|dos))*$/;

export const isTest = (message: string) => TEST.test(normalize(message));

let told = 0;
/** One joke after the other, so insisting pays off. */
export const nextJoke = (jokes: readonly string[]): string => jokes[told++ % jokes.length] ?? '';
