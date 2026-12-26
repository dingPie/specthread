import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { hasTidyHook, installTidyHook } from '../commands/hooks.ts';
import { withTempDir as withDir } from './project-fixture.ts';

interface JsonFile {
  dir: string;
  path: string;
  value: unknown;
}

const writeJson = ({ dir, path, value }: JsonFile) => {
  const fullPath = join(dir, path);
  const text = JSON.stringify(value);

  const parent = dirname(fullPath);

  mkdirSync(parent, { recursive: true });
  writeFileSync(fullPath, text);
};

const readJson = (dir: string, path: string) => {
  const text = readFileSync(join(dir, path), 'utf8');

  return JSON.parse(text);
};

const own = (tool: string) => ({ type: 'command', command: `npx specthread tidy --hook ${tool}` });

test('claude 는 편집 후 훅과 Stop 훅을 더하고, 다시 실행하면 바꾸지 않는다', () => {
  withDir((dir) => {
    assert.equal(installTidyHook(dir, 'claude'), 'added');
    assert.deepEqual(readJson(dir, '.claude/settings.json').hooks, {
      PostToolUse: [{ matcher: 'Edit|Write|MultiEdit', hooks: [own('claude')] }],
      Stop: [{ hooks: [own('claude')] }],
    });

    assert.equal(installTidyHook(dir, 'claude'), 'unchanged');
    assert.equal(hasTidyHook(dir, 'claude'), true);
    assert.equal(hasTidyHook(dir, 'codex'), false);
  });
});

test('0.4.0 의 Antigravity 편집 후 훅은 현재 matcher 로 바꾸고 Stop 을 더하며, enabled 와 다른 훅 이름은 둔다', () => {
  withDir((dir) => {
    const other = { Stop: [{ type: 'command', command: 'echo hi' }] };
    const old = { matcher: 'write_to_file|replace_file_content|multi_replace_file_content', hooks: [own('antigravity')] };
    writeJson({
      dir,
      path: '.agents/hooks.json',
      value: { other, 'specthread-tidy': { enabled: false, PostToolUse: [old] } },
    });

    assert.equal(installTidyHook(dir, 'antigravity'), 'updated');

    const hooks = readJson(dir, '.agents/hooks.json');
    const ours = hooks['specthread-tidy'];
    assert.deepEqual(hooks.other, other);
    assert.equal(ours.enabled, false);
    assert.ok(ours.PostToolUse[0].matcher.includes('edit_file'));
    assert.deepEqual(ours.Stop, [own('antigravity')]);
  });
});

test('다른 훅 사이의 specthread 항목은 같은 위치에서 바꾸고, 중복은 지운다', () => {
  withDir((dir) => {
    const user = (command: string) => ({ matcher: 'Bash', hooks: [{ type: 'command', command }] });
    const stale = { matcher: 'apply_patch', hooks: [own('codex')] };
    writeJson({
      dir,
      path: '.codex/hooks.json',
      value: { hooks: { PostToolUse: [user('first'), stale, user('last'), stale] } },
    });

    assert.equal(installTidyHook(dir, 'codex'), 'updated');
    assert.deepEqual(readJson(dir, '.codex/hooks.json').hooks.PostToolUse, [
      user('first'),
      { matcher: 'apply_patch|Edit|Write', hooks: [own('codex')] },
      user('last'),
    ]);
  });
});

test('고쳐 쓴 명령이나 다른 처리기와 섞인 specthread 항목이 있으면 파일을 수정하지 않는다', () => {
  withDir((dir) => {
    const editedCommand = { type: 'command', command: 'pnpm exec specthread tidy --hook codex' };
    const edited = { hooks: { PostToolUse: [{ matcher: 'apply_patch', hooks: [editedCommand] }] } };
    writeJson({ dir, path: '.codex/hooks.json', value: edited });

    assert.equal(installTidyHook(dir, 'codex'), 'custom');
    assert.deepEqual(readJson(dir, '.codex/hooks.json'), edited);
    assert.equal(hasTidyHook(dir, 'codex'), true);

    const mixedHandlers = [own('claude'), { type: 'command', command: 'echo' }];
    const mixed = { hooks: { PostToolUse: [{ matcher: 'Edit', hooks: mixedHandlers }] } };
    writeJson({ dir, path: '.claude/settings.json', value: mixed });

    assert.equal(installTidyHook(dir, 'claude'), 'custom');
    assert.deepEqual(readJson(dir, '.claude/settings.json'), mixed);
  });
});

test('이벤트 모양이 다르면 파일을 수정하지 않는다', () => {
  withDir((dir) => {
    writeJson({ dir, path: '.claude/settings.json', value: { hooks: { Stop: 'x' } } });
    assert.equal(installTidyHook(dir, 'claude'), 'invalid');
  });
});

test('처리기가 빈 사용자 항목은 specthread 항목으로 보지 않는다', () => {
  withDir((dir) => {
    const empty = { matcher: 'Bash', hooks: [] };
    writeJson({ dir, path: '.claude/settings.json', value: { hooks: { PostToolUse: [empty] } } });

    installTidyHook(dir, 'claude');
    const list = readJson(dir, '.claude/settings.json').hooks.PostToolUse;
    assert.deepEqual(list[0], empty);
    assert.equal(list.length, 2);
  });
});
