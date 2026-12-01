import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanTitle, MAX_PLAN_TITLE, requirementAnalysis, validatePlan} from '../src/shared/domain.ts';
import {fixture} from './fixtures.ts';

test('cleanTitle trims, collapses whitespace and enforces the code-point limit', () => {
    assert.equal(cleanTitle('  客户   门户  '), '客户 门户');
    assert.equal(cleanTitle('\n月度 规划\t'), '月度 规划');
    for (const bad of ['', '   ', undefined, null, 42, 'a'.repeat(MAX_PLAN_TITLE + 1)]) {
        assert.equal(cleanTitle(bad), '');
    }
    assert.equal(cleanTitle('字'.repeat(MAX_PLAN_TITLE)), '字'.repeat(MAX_PLAN_TITLE));
    assert.equal(cleanTitle('😀'.repeat(MAX_PLAN_TITLE)), '😀'.repeat(MAX_PLAN_TITLE));
});

test("valid structure, cycle, dangling assignment and coverage are distinguished", () => {
  assert.deepEqual(
    validatePlan(fixture, { version: 1, text: "x", images: [] }),
    [],
  );
  const p = structuredClone(fixture);
  p.pm.tasks[0].dependsOn = ["T4"];
  p.pm.tasks[1].agentId = "missing";
  p.pm.criteria.push({ id: "C3", text: "uncovered" });
  const es = validatePlan(p, { version: 1, text: "x", images: [] });
  assert.ok(es.some((e) => e.path === "edges"));
  assert.ok(es.some((e) => e.message.includes("Agent")));
  assert.ok(es.some((e) => e.level === "coverage"));
});

test('the editor rejects changes to the requirement baseline but permits additions', () => {
    const requirement = {version: 1, text: '需求', images: [], analysis: requirementAnalysis(fixture.pm)};
    for (const field of ['goal', 'audience', 'deliverables', 'constraints', 'exclusions'] as const) {
        const plan = structuredClone(fixture);
        if (field === 'goal' || field === 'audience') plan.pm[field] = 'changed';
        else plan.pm[field] = [];
        assert.ok(validatePlan(plan, requirement).some(finding => finding.level === 'error'), field);
    }
    const plan = structuredClone(fixture);
    plan.pm.constraints.push('本地部署');
    assert.deepEqual(validatePlan(plan, requirement), []);
});
