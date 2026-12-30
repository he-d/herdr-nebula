import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PREFIX, EVENTS, INSTALLED_NAME, labelChanges, needsLabels, apply, withHook, withoutHook, validTerminal } from '../hooks/claude-subagents.mjs';

test('a sub-agent starting labels the terminal with when and what; stopping takes the label off', () => {
  assert.deepEqual(labelChanges({ hook_event_name: 'SubagentStart', agent_id: 'a1b2-c3', agent_type: 'Explore' }, {}, 1234),
    [`${PREFIX}a1b2-c3=1234:Explore`]);
  assert.deepEqual(labelChanges({ hook_event_name: 'SubagentStart', agent_id: 'x' }, {}, 5), [`${PREFIX}x=5:agent`]);
  assert.deepEqual(labelChanges({ hook_event_name: 'SubagentStop', agent_id: 'a1b2-c3' }), [`${PREFIX}a1b2-c3=`]);
  // Anything that isn't a plain id or type is left out, so a label can't carry another one.
  assert.deepEqual(labelChanges({ hook_event_name: 'SubagentStart', agent_id: 'a b=c\nd', agent_type: 'x=y' }, {}, 1), [`${PREFIX}abcd=1:xy`]);
  assert.deepEqual(labelChanges({ hook_event_name: 'SubagentStart' }), [], 'no id, nothing to label');
  assert.deepEqual(labelChanges({ hook_event_name: 'PreToolUse', agent_id: 'x' }), []);
});

test('a fresh session drops what is left over; a compaction keeps it', () => {
  const labels = { [`${PREFIX}a`]: '1:Explore', [`${PREFIX}b`]: '2:Plan', 'herdr.space': 'sp1' };
  for (const source of ['startup', 'resume', 'clear', 'fork']) {
    assert.ok(needsLabels({ hook_event_name: 'SessionStart', source }));
    assert.deepEqual(labelChanges({ hook_event_name: 'SessionStart', source }, labels), [`${PREFIX}a=`, `${PREFIX}b=`], source);
  }
  assert.ok(!needsLabels({ hook_event_name: 'SessionStart', source: 'compact' }));
  assert.deepEqual(labelChanges({ hook_event_name: 'SessionStart', source: 'compact' }, labels), []);
});

test('at the end of a turn, only as many stay as Claude says still run, the newest', () => {
  const labels = { [`${PREFIX}old`]: '100:a', [`${PREFIX}new`]: '300:b', [`${PREFIX}mid`]: '200:c', 'where': 'x' };
  const stop = (tasks) => ({ hook_event_name: 'Stop', background_tasks: tasks });
  assert.deepEqual(labelChanges(stop([{ type: 'subagent' }]), labels), [`${PREFIX}old=`, `${PREFIX}mid=`]);
  assert.deepEqual(labelChanges(stop([{ type: 'subagent' }, { type: 'teammate' }, { type: 'shell' }]), labels), [`${PREFIX}old=`]);
  assert.deepEqual(labelChanges(stop([]), labels).length, 3);
  assert.deepEqual(labelChanges(stop(Array(5).fill({ type: 'subagent' })), labels), []);
  assert.ok(!needsLabels({ hook_event_name: 'Stop' }), 'without the list, nothing is guessed');
  assert.deepEqual(labelChanges({ hook_event_name: 'Stop' }, labels), []);
});

test('the hook asks hc only for what it needs, on its own terminal', async () => {
  const calls = [];
  const hc = async (args) => { calls.push(args); return args[0] === 'get' ? JSON.stringify({ labels: { [`${PREFIX}gone`]: '1:x' } }) : ''; };
  assert.equal(await apply({ hook_event_name: 'SubagentStart', agent_id: 'q1' }, {}, hc), 'no-terminal');
  assert.equal(await apply({ hook_event_name: 'SubagentStart', agent_id: 'q1' }, { HC_TERMINAL_ID: 't5;rm' }, hc), 'no-terminal');
  assert.equal(await apply({ hook_event_name: 'PostToolUse' }, { HC_TERMINAL_ID: 't5' }, hc), 'skipped');
  assert.equal(calls.length, 0);
  assert.equal(await apply({ hook_event_name: 'SubagentStart', agent_id: 'q1', agent_type: 'Explore' }, { HC_TERMINAL_ID: 't5' }, hc), 'labelled 1');
  assert.deepEqual(calls.at(-1).slice(0, 2), ['label', 't5']);
  assert.match(calls.at(-1)[2], new RegExp(`^${PREFIX.replace('.', '\\.')}q1=\\d+:Explore$`));
  calls.length = 0;
  assert.equal(await apply({ hook_event_name: 'SessionStart', source: 'startup' }, { HC_TERMINAL_ID: 't5' }, hc), 'labelled 1');
  assert.deepEqual(calls, [['get', 't5', '--json'], ['label', 't5', `${PREFIX}gone=`]]);
  calls.length = 0;
  assert.equal(await apply({ hook_event_name: 'Stop', background_tasks: [{ type: 'subagent' }] }, { HC_TERMINAL_ID: 't5' }, hc), 'nothing');
  assert.deepEqual(calls, [['get', 't5', '--json']]);
  assert.ok(validTerminal('t5') && validTerminal('build.t12') && !validTerminal('') && !validTerminal('t 5'));
});

test('install adds it once to each event and keeps the other hooks; uninstall takes only it out', () => {
  const settings = { model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'other' }] }], SessionStart: [{ hooks: [{ type: 'command', command: 'node "/h/nebula-claude-resume.mjs"' }] }] } };
  const command = `node "/home/a/.claude/hooks/${INSTALLED_NAME}"`;
  const once = withHook(settings, command);
  const twice = withHook(once, command);
  assert.deepEqual(twice, once, 'installing again changes nothing');
  for (const event of EVENTS) assert.equal(once.hooks[event].flatMap((m) => m.hooks).filter((h) => h.command === command).length, 1, event);
  assert.equal(once.hooks.Stop[0].hooks[0].command, 'other');
  assert.equal(once.hooks.SessionStart[0].hooks[0].command, 'node "/h/nebula-claude-resume.mjs"');
  assert.equal(once.model, 'x');
  assert.deepEqual(withoutHook(once), settings);
  assert.deepEqual(withoutHook(withHook({}, command)), {});
});
