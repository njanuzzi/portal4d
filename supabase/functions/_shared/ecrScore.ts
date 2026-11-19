// Cópia intencional de src/lib/ecrScore.ts.
//
// Não foi possível importar um único arquivo físico dos dois lados: o
// frontend é empacotado pelo Vite a partir de src/, e as Edge Functions são
// isoladas pelo Supabase CLI dentro de supabase/functions/ (import relativo
// pra fora dessa árvore não é um padrão suportado de forma confiável no
// deploy). Por isso o conteúdo é duplicado aqui, byte a byte na lógica — e
// há um teste de paridade em src/lib/ecrScore.test.ts que roda os dois
// módulos lado a lado e falha se divergirem. Se revisar este instrumento,
// atualize os dois arquivos juntos.

export interface ECRSubscale {
  key: string;
  label: string;
  questionNumbers: number[];
}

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
 * de chamar.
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
