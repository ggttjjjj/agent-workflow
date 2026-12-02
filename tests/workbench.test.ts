import assert from 'node:assert/strict';
import test from 'node:test';
import {collectReview, delivered, repairRounds, validateConnection, type Run, type RunGraph} from '../src/client/workbench/model.ts';

const run: Run = {runId: 'run', workspaceId: 'ws', kind: 'execution', phase: 'merged_pending_review', status: 'running', round: 1, revision: 1, graphVersion: 'execution-default-1'};
const graph: RunGraph = {
    revision: 1, graphVersion: run.graphVersion, maxRoundsPerTopic: 3, agents: [], instances: [],
    nodes: [{id: 'planner', kind: 'planner'}, {id: 'A', kind: 'executor'}, {id: 'B', kind: 'executor'}, {id: 'merge', kind: 'merge'}, {id: 'review', kind: 'review'}, {id: 'deliver', kind: 'deliver'}],
    edges: [{from: 'review', to: 'planner', outcome: 'changes_requested'}, {from: 'A', to: 'B'}],
};

test('only completed and delivered is a delivery', () => {
    assert.equal(delivered({...run, status: 'completed'}), false);
    assert.equal(delivered({...run, phase: 'delivered'}), false);
    assert.equal(delivered({...run, phase: 'delivered', status: 'completed'}), true);
});

test('draft edges cannot form dependency cycles or bypass fixed gates', () => {
    assert.match(validateConnection(graph, 'A', 'B'), /已存在/);
    assert.match(validateConnection(graph, 'B', 'A'), /成环/);
    assert.match(validateConnection(graph, 'A', 'deliver'), /审查/);
    assert.equal(validateConnection(graph, 'B', 'merge'), '');
});

test('review retained into repair is not shown as the new round review', () => {
    const review = {verdict: 'failed', reviewedCommit: 'a', issues: ['条件未通过']};
    const next = {...run, phase: 'repairing', round: 2, review};
    const reviews = collectReview(next, graph, {});
    assert.deepEqual(reviews, {1: review});
    assert.deepEqual(repairRounds(next, graph, reviews), []);
    const planning = {...graph, instances: [{agentId: 'planner', id: 'run/exec/2/plan', role: '编排', task: '修复'}]};
    assert.deepEqual(repairRounds(next, planning, reviews), [{from: 1, to: 2, review}]);
    assert.equal(collectReview({...next, phase: 'merged_pending_review'}, planning, reviews), reviews);
    const inspected = {...planning, instances: [...planning.instances, {agentId: 'review', id: 'run/exec/2/inspection', role: '审查', task: '验证'}]};
    const passed = {verdict: 'passed', reviewedCommit: 'b'};
    assert.deepEqual(collectReview({...next, phase: 'merged_pending_review', review: passed}, inspected, reviews), {1: review, 2: passed});
});
