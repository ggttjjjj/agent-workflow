# 后端工作流调用参考

本文说明如何在上层定义工作流、推进运行和恢复待答问题。公开类型以[宿主模块入口](../src/server/workflow/index.ts)为准。这里的运行 ID 属于宿主调用；一个业务运行可包含多次宿主调用。业务运行的 HTTP 接口、阶段与产物见[双工作流接口与前端交接](run-api.md)。

## 1. 定义并运行一张图

`Graph` 通过 `entry` 选择入口。每个节点用 `accept` 校验业务输入，用具名 `outcome` 选择 `routes`；Agent 的 `read` 负责解析和校验最终文本。`next.target.input` 只传映射得到的 JSON，不继承上游对话。`end` 结束底层运行，不代表发布正式产物。

`WorkflowHost` 接收 `RunStore` 和模型客户端。以下示例使用上层提供的 `runStore`，密钥、完整请求地址和模型名来自上层配置。单元测试可以改为注入假的模型客户端和存储。

```ts
import { createDeepSeekClient, WorkflowHost, type Graph, type Outcome } from '../src/server/workflow/index.ts';

const flow: Graph = {
  version: 'clarify-v1', entry: 'clarify',
  nodes: {
    clarify: {
      kind: 'agent', tools: ['ask_user'],
      prompt: '缺少必要信息时调用 ask_user。最终仅返回 JSON：{"outcome":"ready","brief":"…"} 或 {"outcome":"stop"}。',
      accept: input => typeof input === 'string' && input.trim().length > 0,
      read(text): Outcome {
        const value = JSON.parse(text);
        if (value?.outcome === 'stop') return { outcome: 'stop' };
        if (value?.outcome === 'ready' && typeof value.brief === 'string' && value.brief.trim()) {
          return { outcome: 'ready', brief: value.brief };
        }
        throw new Error('无效澄清结果');
      },
      routes: {
        stop: { kind: 'end' },
        ready: { kind: 'next', target: { to: 'summary', input: ({ brief }) => brief } },
      },
    },
    summary: {
      kind: 'control', accept: input => typeof input === 'string',
      run: brief => ({ outcome: 'done', brief }),
      routes: { done: { kind: 'end' } },
    },
  },
};

const model = createDeepSeekClient({ endpoint, apiKey, model: modelName });
const host = new WorkflowHost(runStore, model);
const { id } = await host.start(flow, '整理活动需求');
const state = await host.advance(id);
```

`start` 只保存初始记录，`advance` 才调度，返回等待态或终态。同一运行的并发 `advance` 共用一次推进。启动时复制节点、工具清单和连线；校验、映射和控制回调必须是确定性的纯函数，不能读取可变模板或自行执行外部写入。编辑图或回调行为时使用新版本，并为既有运行保留原版本。

## 2. 回答、恢复与取消

`questions(id)` 只返回活动运行中已提交且未回答的业务问题，不包含外部工具请求；上层按 `id` 展示和提交，可在其他分支仍推进时查询。`answer` 保存答案，不发起模型调用；同一问题只接受第一个成功提交的答案。工具批次中，答案可乱序提交，原节点在全部答案落盘后才续接。`wait` 控制节点也使用这套问答接口，其 `question` 定义问题，`read` 从原输入与答案产生节点结果。

```ts
const [item] = host.questions(id);
if (item) {
  await host.answer(id, item.id, '周六下午');
  await host.advance(id);
}

// 进程重启后，使用原版本图与同一持久存储；旧宿主不再推进该运行。
const recovered = new WorkflowHost(runStore, model);
const snapshot = await recovered.restore(flow, id);
if (snapshot.status === 'running') await recovered.advance(id);
// 等待态可继续用 recovered.questions / recovered.answer / recovered.advance。
```

`cancel(id)` 提交取消后发出中止信号，迟到模型结果和答案不能推进运行。写入失败时，`advance` 拒绝且不启动依赖未提交结果的后继；同一宿主可以再次调用 `advance`，不会重发已取得结果的模型请求。重启后若只找到请求已启动的记录、找不到结果，`restore` 标记 `interrupted`，不自动重发；上层可提示重新请求可能重复计费，并由用户决定是否启动新运行。

## 3. 并行与动态 Agent

`fork.branches` 为每路提供连线和输入映射；分支完成时用 `arrive`，不能直接 `end`。所有分支到达后，`join.input` 按派发顺序接收结果并计算汇合节点输入；未到达的分支不阻挡其他分支执行。`dispatch.select` 从结果生成 `{ id, input }` 列表，只调度本轮存在且未删除的执行 Agent，汇合规则与 `fork` 相同。

`manage_agent(create)` 接受 `{ action: 'create', template, prompt, tools, scope }`，其中 `template` 指向 `Graph.dynamic` 中由上层定义的输入、结果和路由契约。`tools` 必须显式提供且是创建者权限的子集。`scope: 'execution'` 的实例登记后仍须由 `dispatch` 派发；`scope: 'artifact'` 仅供上层读取 `RunSnapshot.agents` 并组装产物，不可派发。`manage_agent(delete)` 接受 `{ action: 'delete', id }`，只允许删除调用节点在本轮创建、无活动调用或汇合引用的实例。宿主保留历史；对同一节点调用重复提交相同工具请求会重放原结果。

## 4. 存储与调用边界

`RunStore.save(snapshot)` 原子提交该运行的整份快照：初始 `revision` 为 `0`，后续递增。它只在提交成功后返回；拒绝代表未提交。如果底层返回不确定结果，由适配器先核对写入是否生效。`load(id)` 返回最近一次完整快照。每个运行只由一个宿主推进；调用方负责运行访问授权、持久存储、快照数据保护和正式产物发布。快照可能含提示词、模型思考上下文和用户答案，不直接作为前端响应。

`createDeepSeekClient` 的 `onText` 是可选累积文本预览，不是已提交结果；最终 `Completion` 才返回回复或完整工具批次。`CompletionError.kind` 区分 `cancelled`、`transport` 和 `invalid-response`。宿主不在解析流时执行工具；它在取得完整工具批次后检查节点白名单并解析参数。内建工具由宿主校验；外部工具的业务参数和操作权限由受信适配器校验（见 §5）。

## 5. 外部工具请求

`start(graph, input, id?)` 可接收业务层分配的唯一调用 ID，从而在重启后按同一版本恢复。文件、原生 Shell 和依赖下载声明在工具表中，但宿主不直接执行它们；调用记录提交后，受信适配器通过 `externalRequests(id)` 取得工具名和参数，校验后用 `answer` 回填实际结果。`questions(id)` 与外部工具请求分离；HTTP 层不得把浏览器传入的值直接作为工具执行结果。应用授权与恢复边界见[双工作流接口](run-api.md)。
