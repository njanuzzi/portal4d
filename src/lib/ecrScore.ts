export interface ECRSubscale {
  key: string;
  label: string;
  questionNumbers: number[];
}

// Mesmo mapeamento usado em supabase/functions/_shared/ecrScore.ts — mantenha
// os dois em sincronia se este instrumento for revisado (há um teste de
// paridade em src/lib/ecrScore.test.ts que falha se os dois divergirem). Sem
// escala global — o instrumento só reporta as duas subescalas separadamente.
export const ECR_SUBSCALES: ECRSubscale[] = [
  { key: 'ansiedade', label: 'Ansiedade', questionNumbers: [2, 4, 6, 8, 10] },
  { key: 'evitacao', label: 'Evitação', questionNumbers: [1, 3, 5, 7, 9] },
];

// Itens de Evitação redigidos no sentido do apego seguro/proximidade (sentido
// oposto ao da subescala) — entram no cálculo invertidos (8 - resposta),
// senão o escore de Evitação fica inflado. Os itens 5 e 9 já são redigidos no
// sentido de evitação e entram diretos. Ansiedade não tem itens reversos.
export const ECR_REVERSED_QUESTIONS = new Set([1, 3, 7]);

export interface ECRSubscaleScore extends ECRSubscale {
  sum: number;
  average: number;
}

/**
 * Lança erro se faltar resposta pra algum item da escala — nunca soma
 * parcial calada (um escore de ECR-R com item faltando não é um escore
 * válido). Quem chama deve garantir que o preenchimento está completo antes
 * de chamar (ex.: checar status !== 'in_progress').
 */
export function computeEcrScores(answers: Record<string, number>): ECRSubscaleScore[] {
  return ECR_SUBSCALES.map((s) => {
    const sum = s.questionNumbers.reduce((total, qn) => {
      const raw = answers[String(qn)];
      if (raw == null) {
        throw new Error(`ECR-R: resposta ausente para a questão ${qn}`);
      }
      const value = ECR_REVERSED_QUESTIONS.has(qn) ? 8 - raw : raw;
      return total + value;
    }, 0);
    return { ...s, sum, average: sum / s.questionNumbers.length };
  });
}
