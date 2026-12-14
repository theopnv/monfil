import type { Rule } from 'eslint';
import type { FunctionNode } from '../complexity/naming.mts';
import { scoreFunction, type Scores } from '../complexity/score.mts';

function complexityRule(name: keyof Scores): Rule.RuleModule {
  return {
    meta: {
      type: 'suggestion',
      schema: [{ type: 'integer', minimum: 0 }],
      defaultOptions: [0],
      messages: { above: 'The {{name}} complexity of this function is {{score}}, and the limit is {{limit}}. Split the function.' },
    },
    create(context) {
      const limit = context.options[0] as number;
      const check = (node: Rule.Node) => {
        const score = scoreFunction(node as unknown as FunctionNode)[name];
        if (score > limit) {
          context.report({ node, messageId: 'above', data: { name, score: String(score), limit: String(limit) } });
        }
      };
      return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check };
    },
  };
}

export const cognitiveComplexityRule = complexityRule('cognitive');
export const cyclomaticComplexityRule = complexityRule('cyclomatic');
