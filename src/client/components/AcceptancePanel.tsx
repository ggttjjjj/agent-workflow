import {useState} from 'react';
import type {Revision, Workflow} from '../../shared/domain';
import {api} from '../api';

export default function AcceptancePanel({workflow, revision, draftChanged, onUpdate}: {
    workflow: Workflow; revision: Revision; draftChanged: boolean; onUpdate: (workflow: Workflow) => void
}) {
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [materials, setMaterials] = useState<Record<string, string>>(revision.review?.evidence || {});
    const checks = revision.checks || [];
    const disabled = !!busy || draftChanged || revision.plan.requirementVersion !== workflow.requirement.version;
    const tasks = revision.plan.pm.tasks;
    async function request(action: 'checks' | 'review', taskId?: string) {
        setBusy(taskId || 'review'); setError('');
        try {
            const updated = await api<Workflow>(`/workflows/${workflow.id}/acceptance/${action}`, 'POST', {
                revisionId: revision.id, expectedVersion: workflow.version, taskId,
                evidence: action === 'review' ? materials : undefined
            });
            onUpdate(updated);
        } catch (e) { setError((e as Error).message); }
        finally { setBusy(''); }
    }
    return <section><h3>子任务验收与统一审查 · r{revision.number}</h3>
        {draftChanged && <p className="warning">请保存当前草稿后再生成验收条件。</p>}
        {tasks.map(task => <article className="task-section" key={task.id}>
            <h4>{task.id} · {task.title}</h4>
            <button disabled={disabled} onClick={() => void request('checks', task.id)}>
                {busy === task.id ? '正在编写…' : '由负责 Agent 编写验收条件'}
            </button>
            <ul>{checks.filter(c => c.taskId === task.id).map(c => <li key={c.id}>
                <strong>{c.condition}</strong> · {c.method}
            </li>)}</ul>
            <label className="field">交付材料或测试记录<textarea rows={2} value={materials[task.id] || ''}
                disabled={!!busy} onChange={e => setMaterials({...materials, [task.id]: e.target.value})}/></label>
        </article>)}
        <button disabled={disabled || !tasks.every(t => checks.some(c => c.taskId === t.id) && materials[t.id]?.trim())}
            onClick={() => void request('review')}>{busy === 'review' ? '审查中…' : '提交独立审查 Agent 统一验收'}</button>
        {error && <p role="alert" className="error">{error}</p>}
        {revision.review && <section><h4>已保存的审查结果 · {new Date(revision.review.reviewedAt).toLocaleString()}</h4>
            <p>{revision.review.findings.every(f => f.verdict === 'pass') ? '全部条件通过' : '尚有未通过或证据不足的条件'}</p>
            <ul>{revision.review.findings.map(f => <li key={f.checkId}>{f.checkId} · {checks.find(c => c.id === f.checkId)?.condition}
                <strong> · {{pass: '通过', fail: '未通过', insufficient: '证据不足'}[f.verdict]}</strong> · {f.reason}</li>)}</ul>
            <details><summary>本次审查使用的材料</summary>{tasks.map(t => <p key={t.id}>{t.title} · {revision.review!.evidence[t.id]}</p>)}</details>
        </section>}
    </section>;
}
