import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixtures.ts';
import {positions} from '../src/client/graphLayout.ts';
import {writeChecks, unifiedReview} from '../src/server/acceptance.ts';

test('layout orders parallel tasks by parent and centers the join', () => {
    const plan = structuredClone(fixture);
    plan.pm.tasks = [
        ...['A','B','Y','X','J'].map((id,i) => ({...plan.pm.tasks[0], id, dependsOn: [[],[],['B'],['A'],['X','Y']][i]}))
    ];
    const layout = positions(plan);
    assert.ok(layout.A.y < layout.B.y && layout.X.y < layout.Y.y);
    assert.equal(layout.J.y, (layout.X.y + layout.Y.y) / 2);
    for (const task of plan.pm.tasks) for (const parent of task.dependsOn) assert.ok(layout[parent].x < layout[task.id].x);
});

test('task owner writes checks and reviewer must return exactly one evidenced verdict per check', async () => {
    const plan = structuredClone(fixture);
    const checks = await Promise.all(plan.pm.tasks.map(task => writeChecks(plan, task.id, async prompt => {
        assert.ok(prompt.startsWith(plan.agents.find(a => a.id === task.agentId)!.prompt));
        return {checks:[{condition:'验收标准',method:'检查操作与预期结果'}]};
    })));
    const all = checks.flat();
    const evidence = Object.fromEntries(plan.pm.tasks.map(t => [t.id, '交付记录']));
    const findings = all.map(c => ({checkId:c.id, verdict:'insufficient', reason:'缺少测试记录'}));
    await assert.rejects(unifiedReview(plan, all.slice(1), evidence), /缺少负责人/);
    await assert.rejects(unifiedReview(plan, all, {}), /缺少交付/);
    await assert.rejects(unifiedReview(plan, all, evidence, async () => ({findings:[...findings.slice(1),findings[1]]})), /不完整/);
    const review = await unifiedReview(plan, all, evidence, async () => ({findings}));
    assert.deepEqual(review.findings, findings);
});
