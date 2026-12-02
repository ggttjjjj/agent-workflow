import {useLayoutEffect, useRef, useState, type FormEvent} from 'react';
import Icon from '../components/Icon';
import {active, nodeNames, phases, type Question, type Snapshot} from './model';

export type ChatRecord = {id: string; kind: 'request' | 'question' | 'answer'; text: string; speaker: string};
export function roleOf(snap: Snapshot | undefined, id: string | undefined) {
    return snap?.graph.agents.find(a => a.id === id)?.role ?? (id && (nodeNames[id] ?? id)) ?? '工作流';
}
export function BusinessReply({q, busy, onAnswer}: {q: Question; busy: boolean; onAnswer: (q: Question, value: string) => void}) {
    const [text, setText] = useState('');
    return <form className="wb-reply" onSubmit={e => {e.preventDefault(); if (text.trim() && !busy) onAnswer(q, text);}}>
        <textarea rows={2} aria-label="业务答复" value={text} onChange={e => setText(e.target.value)} placeholder="只回答这条问题…"/>
        <button className="wb-primary" type="submit" disabled={busy || !text.trim()}>发送答复</button>
    </form>;
}
export function Approval({q, busy, onDecision}: {q: Question; busy: boolean; onDecision: (q: Question, allow: boolean) => void}) {
    const shell = q.requestedScope === 'native_shell' || q.command !== undefined;
    const fields = [['调用 ID', q.callId ?? q.id], ['发起角色 / 任务', q.agentId ?? q.taskId], ['命令', q.command], ['执行目录', q.cwd], ['来源 URL', q.url], ['目标路径', q.path], ['申请理由', q.reason]];
    return <section className="wb-approval" aria-label="逐次工具授权">
        <span className="wb-kicker">TOOL REQUEST / 单次授权</span><h4>{shell ? '原生 Shell' : q.url ? '依赖下载' : '工具申请'}</h4>
        <p>{q.question}</p>
        <dl>{fields.flatMap(([key, value]) => value !== undefined ? [<div key={key}><dt>{key}</dt><dd><pre>{value}</pre></dd></div>] : [])}</dl>
        {shell && <p className="wb-warning">原生 Shell 没有沙箱。命令以服务进程用户运行，可访问工作区外的文件和网络。</p>}
        <div className="wb-actions"><button type="button" disabled={busy} onClick={() => onDecision(q, false)}>拒绝本次</button><button type="button" className="wb-approve" disabled={busy} onClick={() => onDecision(q, true)}>批准本次</button></div>
    </section>;
}
export default function Discussion({snap, records, workspace, busy, onStart, onAnswer, onDecision, auto, setAuto, text, setText}: {
    snap?: Snapshot; records: ChatRecord[]; workspace: boolean; busy: boolean; auto: boolean; setAuto: (auto: boolean) => void;
    text: string; setText: (text: string) => void; onStart: (e: FormEvent) => void;
    onAnswer: (q: Question, value: string) => void; onDecision: (q: Question, allow: boolean) => void;
}) {
    const stream = useRef<HTMLDivElement>(null), stick = useRef(true);
    const run = snap?.run;
    const questions = snap?.questions ?? [];
    const messages = [...records, ...questions.filter(q => q.kind === 'business' && !records.some(r => r.id === q.id)).map(q => ({id: q.id, kind: 'question' as const, text: q.question, speaker: roleOf(snap, q.agentId)}))];
    const last = messages.at(-1)?.id;
    const pendingKey = questions.map(q => q.id).join('|');
    useLayoutEffect(() => { if (stick.current && stream.current) stream.current.scrollTop = stream.current.scrollHeight; }, [last, run?.phase, run?.round, pendingKey]);
    const people = snap?.graph.agents ?? [];
    return <>
        <section className="wb-discussion" aria-label="需求讨论群聊">
            <header className="wb-pane-head"><div className="wb-square"><Icon name="menu" size={19}/></div><div><h2>需求讨论室</h2><p>{run ? `${people.length} 个角色 · 规格迭代 ${run.round}` : '从一句话，到可验收的正式规格'}</p></div><span className="wb-chip">{run ? '运行视图' : '未启动'}</span></header>
            <div className="wb-stream" ref={stream} onScroll={e => {const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;}}>
                {!run && <div className="wb-empty"><div className="wb-empty-symbol"><Icon name="sparkles" size={29}/></div><span className="wb-kicker">REQUIREMENTS / 01</span><h2>先把问题说清楚。</h2><p>描述你要解决的问题、约束与验收预期。主持人会在必要时提问，并组织讨论和独立审查。</p></div>}
                {run && <><div className="wb-system"><span>{phases[run.phase] ?? run.phase} · 第 {run.round} 轮</span></div><p className="wb-stream-note">当前服务仅返回阶段与待答问题，不提供公开发言、点名和议题总结。此页只保留本次查看期间实际收到的问题与已提交的答复。</p></>}
                {messages.map(m => <article key={m.id} className={`wb-bubble-row ${m.kind === 'question' ? '' : 'mine'}`}>
                    <span className="wb-avatar" aria-hidden="true" data-color={avatarColor(m.speaker)}>{Array.from(m.speaker)[0]}</span>
                    <div><div className="wb-bubble-label">{m.speaker} <small>{m.kind === 'request' ? '原始需求' : m.kind === 'answer' ? '已提交答复' : '向你提问'}</small></div><p>{m.text}</p></div>
                </article>)}
            </div>
            {!run ? <form className="wb-composer" onSubmit={onStart}>
                <label htmlFor="requirements">需求描述</label><textarea id="requirements" rows={4} placeholder="例如：我需要一个排班工具，支持按周轮换、冲突提示和 CSV 导出。" value={text} onChange={e => setText(e.target.value)} required/>
                <div className="wb-composer-bottom"><label className="wb-checkbox"><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)}/> 审查通过后自动交接</label><button className="wb-primary" type="submit" disabled={!workspace || busy || !text.trim()}>启动需求分析 <span aria-hidden="true">↗</span></button></div>
                {!workspace && <small>先在左侧绑定本地工作区，并在服务端终端确认。</small>}
            </form> : <div className="wb-composer wb-question-list" aria-label="当前待答问题">
                {questions.map(q => q.kind === 'business' ? <section key={q.id}><h4>{roleOf(snap, q.agentId)} · 回复此问题</h4><p>{q.question}</p><BusinessReply q={q} busy={busy} onAnswer={onAnswer}/></section>
                    : <Approval key={q.id} q={q} busy={busy} onDecision={onDecision}/>)}
                {!questions.length && <p>{active(run) ? '没有待答问题。需要澄清或裁决时，回复框会在对应问题下出现。' : '本次运行不再接收回复。'}</p>}
            </div>}
        </section>
    </>;
}
function avatarColor(label: string) { return [...label].reduce((a, c) => (a + c.codePointAt(0)!) % 4, 0); }
