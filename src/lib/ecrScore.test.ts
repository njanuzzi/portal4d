import { describe, expect, it } from 'vitest';
import { computeEcrScores as computeEcrScoresFrontend } from './ecrScore';
// Importa direto o módulo da Edge Function (Deno) — é TypeScript puro, sem
// APIs específicas de runtime, então o Vitest/Node consegue carregá-lo igual
// a qualquer outro módulo. Isso é o que garante que os dois lados não
// divergem (ver comentário em supabase/functions/_shared/ecrScore.ts).
import { computeEcrScores as computeEcrScoresEdge } from '../../supabase/functions/_shared/ecrScore';

function answersFromList(values: number[]): Record<string, number> {
  return Object.fromEntries(values.map((v, i) => [String(i + 1), v]));
}

describe('computeEcrScores', () => {
  it('inverte os itens reversos de Evitação (caso real reportado)', () => {
    // Respostas na ordem dos itens 1 a 10.
    const answers = answersFromList([6, 3, 3, 5, 5, 5, 5, 5, 3, 5]);
    const scores = computeEcrScoresFrontend(answers);

    const ansiedade = scores.find((s) => s.key === 'ansiedade')!;
    const evitacao = scores.find((s) => s.key === 'evitacao')!;

    expect(ansiedade.sum).toBe(23);
    expect(ansiedade.average).toBeCloseTo(4.6, 5);
    expect(evitacao.sum).toBe(18);
    expect(evitacao.average).toBeCloseTo(3.6, 5);
  });

  it('todas as respostas = 1: Ansiedade 5, Evitação 23 (3 reversos virando 7 + 2 diretos em 1)', () => {
    const answers = answersFromList(new Array(10).fill(1));
    const scores = computeEcrScoresFrontend(answers);

    expect(scores.find((s) => s.key === 'ansiedade')!.sum).toBe(5);
    // 3 itens reversos (1,3,7): 8 - 1 = 7 cada -> 3*7 = 21. 2 itens diretos (5,9): 1 cada -> 2*1 = 2. Total 23.
    expect(scores.find((s) => s.key === 'evitacao')!.sum).toBe(23);
  });

  it('todas as respostas = 7: Ansiedade 35, Evitação 17 (3 reversos virando 1 + 2 diretos em 7)', () => {
    const answers = answersFromList(new Array(10).fill(7));
    const scores = computeEcrScoresFrontend(answers);

    expect(scores.find((s) => s.key === 'ansiedade')!.sum).toBe(35);
    // 3 itens reversos (1,3,7): 8 - 7 = 1 cada -> 3*1 = 3. 2 itens diretos (5,9): 7 cada -> 2*7 = 14. Total 17.
    expect(scores.find((s) => s.key === 'evitacao')!.sum).toBe(17);
  });

  it('respostas incompletas: lança erro explícito, nunca soma parcial calada', () => {
    const answers = answersFromList([6, 3, 3, 5, 5, 5, 5, 5, 3]); // falta o item 10
    expect(() => computeEcrScoresFrontend(answers)).toThrow(/questão 10/);
  });

  it('objeto de respostas vazio também lança erro', () => {
    expect(() => computeEcrScoresFrontend({})).toThrow();
  });

  describe('paridade frontend x edge function', () => {
    const cases: Record<string, number>[] = [
      answersFromList([6, 3, 3, 5, 5, 5, 5, 5, 3, 5]),
      answersFromList(new Array(10).fill(1)),
      answersFromList(new Array(10).fill(7)),
      answersFromList([1, 7, 2, 6, 3, 5, 4, 4, 5, 3]),
      answersFromList([7, 1, 7, 1, 7, 1, 7, 1, 7, 1]),
    ];

    it.each(cases)('produz a mesma saída dos dois módulos pra %j', (answers) => {
      expect(computeEcrScoresFrontend(answers)).toEqual(computeEcrScoresEdge(answers));
    });

    it('os dois módulos lançam erro da mesma forma quando falta resposta', () => {
      const incomplete = answersFromList([6, 3, 3, 5, 5, 5, 5, 5, 3]);
      expect(() => computeEcrScoresFrontend(incomplete)).toThrow();
      expect(() => computeEcrScoresEdge(incomplete)).toThrow();
    });
  });
});
