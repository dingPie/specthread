import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { linkSkill, skillLayout } from '../commands/skills.ts';
import { withTempDir as withDir } from './project-fixture.ts';

const paths = (dir: string) => ({ cwd: dir, link: '.claude/skills/demo', target: '.agents/skills/demo' });

test('스킬 폴더가 하나면 그 폴더에, 여럿이면 .agents/skills 에 원본을 두고 나머지는 링크한다', () => {
  assert.equal(skillLayout([]), null);
  assert.deepEqual(skillLayout(['.claude/skills']), { source: '.claude/skills', links: [] });
  assert.deepEqual(skillLayout(['.agents/skills', '.agents/skills']), { source: '.agents/skills', links: [] });
  assert.deepEqual(skillLayout(['.claude/skills', '.agents/skills']), {
    source: '.agents/skills',
    links: ['.claude/skills'],
  });
});

test('링크가 없으면 상대 링크를 만들고, 이미 원본을 가리키면 그대로 둔다', () => {
  withDir((dir) => {
    mkdirSync(join(dir, '.agents/skills/demo'), { recursive: true });
    writeFileSync(join(dir, '.agents/skills/demo/SKILL.md'), 'body');

    assert.equal(linkSkill({ ...paths(dir), force: false }), 'linked');
    assert.equal(readlinkSync(join(dir, '.claude/skills/demo')), '../../.agents/skills/demo');
    assert.equal(readFileSync(join(dir, '.claude/skills/demo/SKILL.md'), 'utf8'), 'body');
    assert.equal(linkSkill({ ...paths(dir), force: true }), 'unchanged');
  });
});

test('실제 폴더는 --force 이고 SKILL.md 만 있을 때만 링크로 바꾼다', () => {
  withDir((dir) => {
    const real = join(dir, '.claude/skills/demo');
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, 'SKILL.md'), 'old');
    assert.equal(linkSkill({ ...paths(dir), force: false }), 'needs-force');

    writeFileSync(join(real, 'notes.md'), 'mine');
    assert.equal(linkSkill({ ...paths(dir), force: true }), 'has-extra');

    rmSync(join(real, 'notes.md'));
    assert.equal(linkSkill({ ...paths(dir), force: true }), 'replaced');
    assert.ok(lstatSync(real).isSymbolicLink());
  });
});

test('다른 곳을 가리키는 링크는 두고, Windows 에서는 복사하게 한다', () => {
  withDir((dir) => {
    mkdirSync(join(dir, '.claude/skills'), { recursive: true });
    symlinkSync('../../elsewhere', join(dir, '.claude/skills/demo'));

    assert.equal(linkSkill({ ...paths(dir), force: true }), 'foreign');
    assert.equal(linkSkill({ ...paths(dir), force: true, platform: 'win32' }), 'copy');
  });
});
