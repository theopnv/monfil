import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collect } from './metrics.mts';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'monfil-complexity-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function write(file: string, code: string): Promise<void> {
  await mkdir(path.dirname(path.join(root, file)), { recursive: true });
  await writeFile(path.join(root, file), code);
}

describe('collect', () => {
  it('scores the app and test functions, and skips vendored and generated code', async () => {
    // Arrange
    const code = 'export function pick(a: number) {\n  return a > 1 ? 1 : 2;\n}\n';
    await write('src/main/a.ts', code);
    await write('src/main/a.test.ts', code);
    await write('src/renderer/components/untitled-ui/base/b.tsx', code);
    await write('src/renderer/routeTree.gen.ts', code);
    await write('src/renderer/__screenshots__/c.test.tsx/shot.png', '');

    // Act
    const result = await collect(root);

    // Assert
    expect(result).toEqual([
      { file: 'src/main/a.test.ts', qualified_name: 'pick', line: 1, cognitive: 1, cyclomatic: 2, is_test: true },
      { file: 'src/main/a.ts', qualified_name: 'pick', line: 1, cognitive: 1, cyclomatic: 2, is_test: false },
    ]);
  });

  it('fails with the file and the line of a syntax error', async () => {
    // Arrange
    await write('src/a.ts', 'const a = 1;\nexport function (\n');

    // Act
    const result = collect(root);

    // Assert
    await expect(result).rejects.toThrow(/^src\/a\.ts:2:/);
  });
});
