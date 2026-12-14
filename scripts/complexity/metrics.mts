import { glob, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse, TSError } from '@typescript-eslint/typescript-estree';
import { headCommit } from '../devanalytics/git.mts';
import { nameFunctions } from './naming.mts';
import { scoreFunction } from './score.mts';

export interface FunctionRecord {
  file: string;
  qualified_name: string;
  line: number;
  cyclomatic: number;
  cognitive: number;
  is_test: boolean;
}

export interface Snapshot {
  sha: string;
  date: string;
  functions: FunctionRecord[];
}

const SOURCE_FILES = 'src/**/*.{ts,tsx}';
const IGNORED = ['src/renderer/components/untitled-ui/**', 'src/renderer/routeTree.gen.ts'];
const TEST_FILE = /\.test\.tsx?$/;

async function listFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  for await (const entry of glob(SOURCE_FILES, { cwd: root, withFileTypes: true })) {
    // Vitest names a screenshot folder after its test file.
    if (entry.isFile()) {
      files.push(path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
    }
  }
  return files.filter((file) => !IGNORED.some((pattern) => path.posix.matchesGlob(file, pattern)));
}

function parseFile(file: string, code: string) {
  try {
    return parse(code, { loc: true, range: true, jsx: file.endsWith('.tsx') });
  } catch (error) {
    if (error instanceof TSError) {
      throw new Error(`${file}:${error.location.start.line}: ${error.message}`, { cause: error });
    }
    throw error;
  }
}

async function fileRecords(file: string, root: string): Promise<FunctionRecord[]> {
  const program = parseFile(file, await readFile(path.join(root, file), 'utf8'));
  return nameFunctions(program).map(({ node, qualifiedName, start }) => ({
    file,
    qualified_name: qualifiedName,
    line: start.line,
    ...scoreFunction(node),
    is_test: TEST_FILE.test(file),
  }));
}

/** Measures every function in the `src/` tree of `root`. */
export async function collect(root: string): Promise<FunctionRecord[]> {
  const perFile = await Promise.all((await listFiles(root)).map((file) => fileRecords(file, root)));
  return perFile.flat().sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line
    || a.qualified_name.localeCompare(b.qualified_name));
}

export async function snapshot(root: string): Promise<Snapshot> {
  return { ...headCommit(root), functions: await collect(root) };
}
