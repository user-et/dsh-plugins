window.__ModuleLoader__.load({
  id: 'dsh-agent-soul',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React
    const { NS, API, MODULE_ALIASES, MODULE_META, LIVE2D_MODEL, LIVE2D_STAGE_TIMEOUT, LIVE2D_NOTICE, PAGES } = AgentSoulClientConstants
    const { createNavigationFeature, createMemoryFeature, createCapabilityFeature, createIdentityFeature, createStateFeature, createMindFeature, createBodyFeature } = AgentSoulClientFeatures

    const ZH = {
      panel: 'Agent Soul', title: 'Agent Soul', subtitle: 'Soul 状态与待处理事项', overview: '总览', identity: '灵性体', state: '以太体', mind: '心智体', star: '星光体', memory: '记忆体', body: '肉身体', settings: '设置', rules: '规则', constraints: '约束', governanceRules: '治理规则', knowledge: '知识', ontology: '本体', skills: '技能', pageNavigation: '侧边栏导航', overviewSummary: '待审摘要',
      refresh: '刷新状态', loading: '正在读取模块状态…', retry: '重试', loadError: '无法读取 Agent Soul 状态', actionError: '操作失败：', modules: '六模块架构', enabled: '运行中', disabled: '已停用', unavailable: '不可用', energy: '精力', mood: '心情', tone: '当前语气', persistent: '持久存储', yes: '是', no: '否',
      runtimeGroup: '运行核心', runtimeGroupHint: '决定 Agent 当前如何表达和保持状态。', governanceGroup: '治理与记忆', governanceGroupHint: '候选规则与约束需要人工确认；记忆体暂未启用。', deliveryGroup: '能力与载体', deliveryGroupHint: '连接原生能力入口和可视化载体。', moduleSettings: '模块启停', memoryBoundary: '记忆保存已发生的项目背景与进度，不会自动升级为规则或约束。', memoryText: '记忆内容', saveMemory: '保存记忆', revokeMemory: '撤销记忆', noMemory: '当前没有会话记忆。', memoryRevoked: '已撤销',
      identityRole: '身份、人设与表达', identityUnavailable: '身份配置暂不可用。', stateRole: '精力、心情与运行状态', capabilityRole: '原生 Skill；MCP 尚未接入', mindRole: '规则、约束与治理', memoryRole: '会话记忆', bodyRole: 'Live2D 载体与呈现', bodyOverlay: '呈现方式', bodyOverlayValue: '独立 shell.overlay 浮层', bodyModel: '示例模型', bodyModelValue: 'Hiyori · 本地内置模型', bodyConfigNote: '当前可查看呈现方式与模型来源并启停肉身模块；浮层位置、缩放等配置尚未开放。',
      live2dTitle: 'Live2D 形象', live2dMove: '移动 Live2D 形象', live2dMoveHint: '按住拖动，或使用方向键移动', live2dPause: '暂停 Live2D', live2dResume: '恢复 Live2D', live2dHide: '隐藏 Live2D', live2dShow: '显示 Live2D', live2dCreditNotice: 'Live2D sample model credit and license notice', live2dLoading: '正在载入 Live2D…', live2dError: 'Live2D 载入失败', live2dRetry: '重试载入', extractionMode: '手动 / 每日提炼', extractSelected: '提炼选中证据', selectEvidence: '选择证据', noGovernanceRules: '当前没有治理规则。', governanceRuleNote: '审核通过后写入 AGENTS.md；检查由项目外部执行。', createGovernanceRule: '提交治理规则', checkRef: '检查引用（可选）', newGovernanceRule: '新建治理规则', close: '关闭', extracted: '已提炼', pendingExtraction: '待提炼', writtenToAgents: '已写入 AGENTS.md', confirmRevokeDelete: '确认撤销 AGENTS.md 中的规则块并删除此项？',
      sessionEvidence: '会话证据', agentsFiles: 'AGENTS.md 治理文件', concepts: '概念', relations: '关系', noSessionEvidence: '没有可展示的会话证据。', noAgentsFiles: '没有读取到 AGENTS.md。', noConcepts: '没有概念记录。', noGovernanceConstraints: '当前没有约束记录；新的约束仍以 AGENTS.md 为治理真源。', relationExplanation: '关系描述两个概念之间的联系。例如：“文件写入” —受限于→ “工作区路径”。这是用途示例，不是实际记录。', noRelations: '当前没有概念关系记录。', constraintStageNote: '候选不会自动生效；审核通过后写入对应 AGENTS.md 才会生效。', constraintText: '约束内容', constraintPending: '待生效', migrateConstraint: '写入 AGENTS.md',
      candidate: '待审核', active: '已启用', confirmed: '已确认', confirm: '确认', paused: '已暂停', archived: '已归档', review: '审核', approve: '启用', archive: '归档', remove: '删除', cancel: '取消', confirmArchive: '确认归档此项？', confirmRemove: '确认永久删除此项？', markEncoded: '标记已固化', checkRef: '固化检查', titleField: '标题', instruction: '规则内容', keywords: '任务关键词', paths: '路径范围', evidence: '依据', submit: '提交候选', createRule: '提交规则候选', noRules: '当前没有规则。', currentWorkspace: '当前工作区', knowledgeLayerNote: '概念与关系是已确认的语义知识层；会作为参考数据参与检索，但不直接执行，也不替代治理规则。', conceptTypes: '概念类型', relationTypes: '关系类型', addConceptType: '添加概念类型', addRelationType: '添加关系类型', typeId: '类型 ID', typeLabel: '显示名称', typeDescription: '说明', relationFromTypes: '起点类型（逗号分隔，留空任意）', relationToTypes: '终点类型（逗号分隔，留空任意）', ontologyNote: '本体定义可接受的概念类型和关系类型；概念/关系实例需要符合这些约束。', ontologyCandidateNote: '待审核类型来自提炼器提议；确认前不会用于实例校验。',
      readOnlySkills: '此处只展示 Skill 摘要；Skill 正文由 DSH 原生 Skill 系统管理。', projectSkills: '项目 Skill', newSkill: '新建 Skill', chooseWorkspace: '选择工作区', noWorkspaces: '没有已注册工作区。', noProjectSkills: '没有项目 Skill。', skillName: 'Skill 名称', skillContent: 'Skill 内容', saveSkill: '保存 Skill', editSkill: '编辑', deleteSkill: '删除', chooseScope: '展示范围', global: '全局', workspace: '工作区', noSkills: '此范围没有 Skill。', mcpPlaceholder: 'MCP 能力尚未接入此模块。',
      evidenceOccurrences: '次来源', deleteEvidence: '删除整组', confirmEvidenceDelete: '确定删除这组证据？', evidenceSources: '来源记录', sourceMissing: '来源缺失', session: '会话', count: '条', page: '页', previous: '上一页', next: '下一页', sourceEvidenceDeleted: '来源证据已删除',
    }
    const EN = Object.fromEntries(Object.keys(ZH).map(key => [key, key]))

    const CSS = `
.as-root{--ui-bg:var(--dsw-alias-bg-base,#fff);--ui-surface:var(--dsw-alias-bg-layer-1,#fff);--ui-surface-2:var(--dsw-alias-bg-layer-2,#f1f3f6);--ui-border:var(--dsw-alias-border-l1,#e5e7eb);--ui-text:var(--dsw-alias-label-primary,#1f2937);--ui-text-dim:var(--dsw-alias-label-secondary,#6b7280);--ui-brand:var(--dsw-alias-brand-primary,#3b82f6);--ui-ok:var(--dsw-alias-state-success-primary,#16a34a);--ui-warn:var(--dsw-alias-state-warn-primary,#d97706);--ui-danger:var(--dsw-alias-state-error-primary,#dc2626);height:100%;min-height:0;overflow:hidden;display:flex;flex-direction:column;color:var(--ui-text)}
.as-header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid var(--ui-border)}
.as-header h1{margin:0;font-size:18px}.as-header p{margin:3px 0 0;color:var(--ui-text-dim);font-size:12px}
.as-panel-content{flex:1;min-height:0;overflow-y:auto;padding:18px}
.as-wrap{display:grid;grid-template-columns:96px minmax(0,1fr);column-gap:14px;min-width:0}
.as-sidebar-nav{width:96px;flex:0 0 auto;display:flex;flex-direction:column;gap:2px;padding:16px 10px 16px 0;border-right:1px solid var(--ui-border)}
.as-nav-item{font-size:11px;color:var(--ui-text-dim);padding:5px 8px;border:0;border-radius:6px;background:transparent;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .15s ease,color .15s ease}
.as-nav-item:hover{background:var(--ui-surface-2);color:var(--ui-text)}
.as-nav-item[aria-current="location"]{background:color-mix(in srgb,var(--ui-brand) 9%,transparent);color:var(--ui-brand);font-weight:600}
.as-content{min-width:0;padding-top:2px}.as-content h2{margin:0 0 12px;font-size:16px}.as-section{margin:0 0 16px;padding:14px;border:1px solid var(--ui-border);border-radius:8px}.as-section h3{margin:0 0 8px;font-size:14px}
.as-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px}.as-module,.as-row,.as-memory-record{min-width:0;padding:10px;border:1px solid var(--ui-border);border-radius:7px;background:var(--ui-bg)}.as-note,.as-meta{display:block;margin:5px 0 0;color:var(--ui-text-dim);font-size:12px;line-height:1.55}.as-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.as-button{min-height:30px;padding:6px 10px;border:1px solid var(--ui-border);border-radius:6px;background:var(--ui-surface-2);color:var(--ui-text);font:inherit;font-size:12px;cursor:pointer}.as-button:disabled{opacity:.55;cursor:not-allowed}.as-button-secondary{background:transparent}.as-button-danger{color:var(--ui-danger,var(--ui-text))}.as-error{color:var(--ui-danger,var(--ui-text))}
 .as-form{display:grid;gap:10px;margin:10px 0}.as-field{display:grid;gap:5px;min-width:0;color:var(--ui-text-dim);font-size:12px}.as-field input,.as-field textarea,.as-field select{box-sizing:border-box;width:100%;min-width:0;padding:8px 9px;border:1px solid var(--ui-border);border-radius:4px;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:13px}.as-field textarea{min-height:72px;resize:vertical}.as-memory-list{display:grid;gap:8px;padding:0;list-style:none}.as-memory-record p{white-space:pre-wrap}.as-confirm{padding:8px;border:1px solid var(--ui-border);border-radius:6px}.as-live2d-credit{font-size:10px;color:var(--ui-text-dim)}.as-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
 .as-form{display:grid;gap:10px;margin:10px 0}.as-field{display:grid;gap:5px;min-width:0;color:var(--ui-text-dim);font-size:12px}.as-field input,.as-field textarea,.as-field select{box-sizing:border-box;width:100%;min-width:0;padding:8px 9px;border:1px solid var(--ui-border);border-radius:4px;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:13px}.as-field textarea{min-height:72px;resize:vertical}.as-memory-list{display:grid;gap:8px;padding:0;list-style:none}.as-memory-record p{white-space:pre-wrap}.as-confirm{padding:8px;border:1px solid var(--ui-border);border-radius:6px}.as-page-heading,.as-section-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}.as-eyebrow{color:var(--ui-text-dim);font-size:10px;letter-spacing:.06em;text-transform:uppercase}.as-badge{display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:999px;background:var(--ui-surface-2);color:var(--ui-text-dim);font-size:10px;white-space:nowrap}.as-badge-pending{background:#fff7ed;color:var(--ui-warn)}.as-subnav{display:flex;gap:2px;overflow-x:auto;margin:0 0 12px;padding-bottom:4px;border-bottom:1px solid var(--ui-border)}.as-tab{border:0;border-radius:6px;padding:5px 8px;background:transparent;color:var(--ui-text-dim);font-size:11px;white-space:nowrap}.as-tab:hover{background:var(--ui-surface-2);color:var(--ui-text)}.as-tab.active{background:color-mix(in srgb,var(--ui-brand) 10%,transparent);color:var(--ui-brand);font-weight:600}.as-mind-panel{display:none}.as-mind-panel.active{display:block}.as-live2d{--ui-bg:var(--dsw-alias-bg-base,#fff);--ui-surface:var(--dsw-alias-bg-layer-1,#fff);--ui-surface-2:var(--dsw-alias-bg-layer-2,#f1f3f6);--ui-border:var(--dsw-alias-border-l1,#e5e7eb);--ui-text:var(--dsw-alias-label-primary,#1f2937);--ui-text-dim:var(--dsw-alias-label-secondary,#6b7280);--ui-brand:var(--dsw-alias-brand-primary,#3b82f6);position:fixed;box-sizing:border-box;width:192px;height:340px;overflow:hidden;pointer-events:none}.as-live2d canvas{position:absolute;inset:0;display:block;width:100%;height:100%;pointer-events:none}.as-live2d-control{position:absolute;top:6px;z-index:1;min-height:24px;padding:4px 6px;border:1px solid var(--ui-border);border-radius:5px;background:var(--ui-surface-2);color:var(--ui-text);font:inherit;font-size:10px;cursor:pointer;pointer-events:auto}.as-live2d-control:hover{background:var(--ui-surface)}.as-live2d-control:focus-visible{outline:2px solid var(--ui-brand);outline-offset:1px}.as-live2d-move{left:6px}.as-live2d-hide{right:6px}.as-live2d-retry{left:50%;bottom:28px;top:auto;transform:translateX(-50%)}.as-live2d-credit{position:absolute;left:6px;right:6px;bottom:4px;margin:0;pointer-events:none;font-size:10px;color:var(--ui-text-dim)}.as-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@media(max-height:420px) and (min-width:761px){.as-wrap{grid-template-columns:84px minmax(0,1fr)}.as-sidebar-nav{width:84px;padding-right:8px}.as-nav-item{font-size:10px;padding:4px 7px}}
@media(max-width:760px){.as-wrap{display:block}.as-sidebar-nav{width:auto;flex-direction:row;overflow-x:auto;padding:6px 0;border-right:0;border-bottom:1px solid var(--ui-border)}.as-nav-item{flex:0 0 auto}.as-content{padding-top:14px}}
@media(prefers-reduced-motion:reduce){.as-nav-item{transition:none}}

/* Agent Soul v2 management panel (scoped to .as-root) */
.as-root{--ui-bg:var(--dsw-alias-bg-base,#f7f8fa);--ui-surface:var(--dsw-alias-bg-layer-1,#fff);--ui-surface-2:var(--dsw-alias-bg-layer-2,#f1f3f6);--ui-border:var(--dsw-alias-border-l1,#e5e7eb);--ui-text:var(--dsw-alias-label-primary,#1f2937);--ui-text-dim:var(--dsw-alias-label-secondary,#6b7280);--ui-brand:var(--dsw-alias-brand-primary,#1d4ed8);--ui-ok:var(--dsw-alias-state-success-primary,#16a34a);--ui-warn:var(--dsw-alias-state-warn-primary,#d97706);--ui-danger:var(--dsw-alias-state-error-primary,#dc2626);height:100%;min-height:0;overflow:hidden;display:flex;flex-direction:column;background:var(--ui-bg);color:var(--ui-text);font-family:"Segoe UI",system-ui,-apple-system,"Microsoft YaHei",sans-serif}
.as-root *{box-sizing:border-box}.as-root button{font:inherit;cursor:pointer}.as-root button:focus-visible{outline:2px solid var(--ui-brand);outline-offset:2px}
.as-root .topbar{height:62px;padding:0 28px;display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--ui-surface);border-bottom:1px solid var(--ui-border);flex:0 0 auto}
.as-root .brand{display:flex;align-items:center;gap:11px}.as-root .mark{width:32px;height:32px;display:grid;place-items:center;border:1px solid #dbe3ec;border-radius:9px;background:linear-gradient(145deg,#fff,#edf5fb);color:var(--ui-brand);font-size:17px}.as-root .topbar h1{margin:0;font-size:16px}.as-root .brand p{margin:2px 0 0;color:var(--ui-text-dim);font-size:11px}.as-root .top-actions{display:flex;align-items:center;gap:9px}.as-root .pill,.as-root .badge{display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:999px;font-size:10px;white-space:nowrap}.as-root .pill{border:1px solid #bbf7d0;background:#f0fdf4;color:#15803d}.as-root .badge{background:var(--ui-surface-2);color:var(--ui-text-dim)}.as-root .badge.ok{background:#f0fdf4;color:var(--ui-ok)}.as-root .badge.pending{background:#fff7ed;color:var(--ui-warn)}.as-root .badge.off{background:#fef2f2;color:var(--ui-danger)}.as-root .ghost{border:1px solid var(--ui-border);border-radius:7px;background:var(--ui-surface);color:var(--ui-text-dim);padding:7px 10px;font-size:11px}.as-root .ghost:hover{background:var(--ui-surface-2);color:var(--ui-text)}
.as-root .layout{display:flex;gap:14px;min-width:0;min-height:0;flex:1;padding:22px 28px 28px;overflow:hidden}.as-root .sidebar{width:96px;flex:0 0 auto;display:flex;flex-direction:column;gap:2px;padding-right:10px;border-right:1px solid var(--ui-border);overflow-y:auto}.as-root .group{margin:2px 8px 4px;color:var(--ui-text-dim);font-size:10px;font-weight:500;line-height:1.4;letter-spacing:.06em;white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis}.as-root .group:not(:first-child){margin-top:12px;padding-top:10px;border-top:1px solid var(--ui-border)}.as-root .nav{min-height:34px;border:0;border-radius:7px;padding:7px 8px;background:transparent;color:var(--ui-text-dim);text-align:left;font-size:13px;line-height:1.35;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:background .15s ease,color .15s ease}.as-root .nav:hover{background:var(--ui-surface-2);color:var(--ui-text)}.as-root .nav[aria-current="location"]{background:color-mix(in srgb,var(--ui-brand) 12%,transparent);box-shadow:inset 2px 0 0 var(--ui-brand);color:var(--ui-brand);font-weight:650}.as-root .as-panel-content{flex:1;min-width:0;min-height:0;overflow-y:auto;max-width:1080px;padding-right:4px}
.as-root .page{display:block;animation:as-in .16s ease}@keyframes as-in{from{opacity:.35;transform:translateY(3px)}to{opacity:1;transform:none}}.as-root .heading{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;margin-bottom:16px}.as-root .eyebrow{margin-bottom:5px;color:var(--ui-brand);font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase}.as-root .heading h2{margin:0;font-size:22px;letter-spacing:-.02em}.as-root .heading p{margin:5px 0 0;color:var(--ui-text-dim);font-size:12px}.as-root .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.as-root .card{min-width:0;padding:16px;border:1px solid var(--ui-border);border-radius:11px;background:var(--ui-surface);box-shadow:0 5px 16px rgba(31,41,55,.035)}.as-root .card h3{margin:0;font-size:13px}.as-root .card p{margin:7px 0 0;color:var(--ui-text-dim);font-size:11px;line-height:1.6}.as-root .wide{grid-column:span 2}.as-root .card-top{display:flex;align-items:center;justify-content:space-between;gap:10px}.as-root .metric{margin-top:13px;font-size:22px;font-weight:650}.as-root .metric small{margin-left:5px;color:var(--ui-text-dim);font-size:10px;font-weight:400}.as-root .list{display:grid;gap:8px;margin-top:13px}.as-root .row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 11px;border:1px solid var(--ui-border);border-radius:8px}.as-root .row>div{min-width:0;flex:1}.as-root .row strong{display:block;font-size:12px}.as-root .row span{display:block;margin-top:3px;color:var(--ui-text-dim);font-size:11px;line-height:1.5}
.as-root .subnav{display:flex;gap:3px;margin-bottom:12px;padding:4px;border:1px solid var(--ui-border);border-radius:9px;background:var(--ui-surface);overflow:auto}.as-root .subnav button{border:0;border-radius:6px;padding:7px 10px;background:transparent;color:var(--ui-text-dim);font-size:11px;white-space:nowrap}.as-root .subnav button.active{background:color-mix(in srgb,var(--ui-brand) 10%,transparent);color:var(--ui-brand);font-weight:600}.as-root .mind-panel{display:none}.as-root .mind-panel.active{display:block}.as-root .table-wrap{max-height:calc(100vh - 260px);overflow:auto;border:1px solid var(--ui-border);border-radius:9px}.as-root table{width:100%;border-collapse:separate;border-spacing:0;font-size:12px}.as-root th,.as-root td{padding:11px 12px;border-bottom:1px solid var(--ui-border);text-align:left;white-space:nowrap}.as-root th{position:sticky;top:0;background:var(--ui-surface-2);color:var(--ui-text-dim);font-size:11px;font-weight:600}.as-root tbody tr:hover{background:color-mix(in srgb,var(--ui-brand) 8%,var(--ui-surface))}.as-root .empty{padding:28px;border:1px dashed #cbd5e1;border-radius:10px;background:#fbfcfe;text-align:center}.as-root .empty strong{display:block;font-size:13px}.as-root .empty p{max-width:460px;margin:7px auto 0;color:var(--ui-text-dim);font-size:11px;line-height:1.6}
.as-root .flow{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px}.as-root .flow .card{min-height:126px}.as-root .flow .card:not(:last-child){position:relative}.as-root .flow .card:not(:last-child)::after{content:"→";position:absolute;right:-15px;top:50px;color:#9ca3af}.as-root .step{color:var(--ui-brand);font-size:10px;font-weight:700}.as-root .graph{height:210px;position:relative;border:1px dashed #bfdbfe;border-radius:10px;background:radial-gradient(circle at 50% 50%,#eff6ff,transparent 57%),#fbfdff}.as-root .node{position:absolute;display:grid;place-items:center;width:74px;height:42px;border:1px solid #93c5fd;border-radius:99px;background:#fff;color:var(--ui-brand);font-size:10px;box-shadow:0 5px 16px rgba(59,130,246,.12)}.as-root .node::after{content:"";position:absolute;z-index:-1;width:90px;height:1px;background:#93c5fd;transform:rotate(25deg)}.as-root .node.a{left:10%;top:22%}.as-root .node.b{left:42%;top:12%}.as-root .node.c{right:9%;top:28%}.as-root .node.d{left:30%;bottom:15%}.as-root .node.e{right:29%;bottom:12%}.as-root .graph-note{position:absolute;right:12px;bottom:10px;color:var(--ui-text-dim);font-size:10px}
.as-root .skills-scope{display:flex;gap:5px}.as-root .scope{border:1px solid var(--ui-border);border-radius:6px;padding:6px 9px;background:var(--ui-surface);color:var(--ui-text-dim);font-size:10px}.as-root .scope.active{border-color:#bfdbfe;background:#eff6ff;color:var(--ui-brand);font-weight:600}.as-root .setting{display:flex;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid var(--ui-border)}.as-root .setting:last-child{border-bottom:0}.as-root .setting strong{display:block;font-size:12px}.as-root .setting span{display:block;margin-top:4px;color:var(--ui-text-dim);font-size:10px}.as-root .switch{position:relative;width:34px;height:19px;border:0;border-radius:99px;background:#cbd5e1}.as-root .switch::after{content:"";position:absolute;top:3px;left:3px;width:13px;height:13px;border-radius:50%;background:#fff;transition:transform .15s ease}.as-root .switch.on{background:var(--ui-brand)}.as-root .switch.on::after{transform:translateX(15px)}
.as-root .as-form{display:grid;gap:10px;margin:10px 0}.as-root .as-field{display:grid;gap:5px;min-width:0;color:var(--ui-text-dim);font-size:11px}.as-root .as-field input,.as-root .as-field textarea,.as-root .as-field select{box-sizing:border-box;width:100%;min-width:0;padding:8px 9px;border:1px solid var(--ui-border);border-radius:6px;color:var(--ui-text);background:var(--ui-bg);font:inherit;font-size:12px}.as-root .as-field textarea{min-height:72px;resize:vertical}.as-root .as-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.as-root .as-button{min-height:30px;padding:6px 10px;border:1px solid var(--ui-border);border-radius:6px;background:var(--ui-surface-2);color:var(--ui-text);font:inherit;font-size:11px;cursor:pointer}.as-root .as-button:disabled{opacity:.55;cursor:not-allowed}.as-root .as-button-secondary{background:transparent}.as-root .as-button-danger{color:var(--ui-danger)}.as-root .as-note,.as-root .as-meta{display:block;margin:5px 0 0;color:var(--ui-text-dim);font-size:11px;line-height:1.55}.as-root .as-error{color:var(--ui-danger)}.as-root .as-confirm{padding:8px;border:1px solid var(--ui-border);border-radius:6px;background:var(--ui-surface)}.as-root .as-confirm.show{border-color:var(--ui-brand)}.as-root .as-skill-list{display:grid;gap:8px;margin-top:10px}.as-root .as-skill{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 11px;border:1px solid var(--ui-border);border-radius:8px}.as-root .as-memory-list{display:grid;gap:8px;padding:0;list-style:none}.as-root .as-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}.as-root .as-panel-content::-webkit-scrollbar{width:10px}.as-root .as-panel-content::-webkit-scrollbar-thumb{border:3px solid transparent;border-radius:9px;background:color-mix(in srgb,var(--ui-text) 30%,transparent);background-clip:padding-box}
.as-root .as-evidence-expanded td{background:var(--ui-surface-2);white-space:normal;padding:14px 16px;border-bottom:1px solid var(--ui-border)}.as-root .as-evidence-expanded-inner{display:grid;grid-template-columns:minmax(0,1fr) minmax(180px,260px);gap:18px;align-items:start}.as-root .as-evidence-expanded-text{white-space:pre-wrap;word-break:break-word;color:var(--ui-text);font-size:12px;line-height:1.65}.as-root .as-evidence-expanded-meta{display:grid;gap:5px;min-width:0;color:var(--ui-text-dim);font-size:11px;line-height:1.55;word-break:break-word}.as-root .as-agents-preview{display:grid;gap:8px}.as-root .as-agents-head{display:grid;gap:3px;min-width:0}.as-root .as-agents-head .as-meta{margin-top:0;word-break:break-word}.as-root .as-agents-missing{padding:14px;border:1px dashed var(--ui-border);border-radius:7px;color:var(--ui-text-dim)}.as-root .as-agents-missing strong{display:block;margin-bottom:4px;color:var(--ui-text);font-size:12px}.as-root .as-agents-content{margin:8px 0 0;padding:10px;max-height:min(480px,55vh);overflow:auto;white-space:pre-wrap;word-break:break-word;border:1px solid var(--ui-border);border-radius:7px;background:var(--ui-surface-2);color:var(--ui-text);font:12px/1.6 ui-monospace,SFMono-Regular,Consolas,monospace}
@media(max-width:760px){.as-root .topbar{padding:0 16px}.as-root .layout{padding:16px;gap:10px}.as-root .sidebar{width:84px;padding-right:8px}.as-root .nav{font-size:12px;padding:6px 7px}.as-root .group:not(:first-child){margin-top:10px;padding-top:8px}.as-root .grid,.as-root .flow,.as-root .as-evidence-expanded-inner{grid-template-columns:1fr}.as-root .wide{grid-column:auto}.as-root .flow .card:not(:last-child)::after{content:"↓";right:auto;top:auto;bottom:-18px;left:50%}}@media(prefers-reduced-motion:reduce){.as-root *{animation:none!important;transition:none!important}}
.as-root .as-panel-content{max-width:1120px}.as-root .heading h2{font-size:24px}.as-root .heading p{font-size:12px;line-height:1.6}.as-root .subnav button{padding:8px 12px;font-size:12px}.as-root .card{padding:18px}.as-root .card h3{font-size:14px}.as-root .card p{font-size:12px}.as-root .as-button{min-height:34px;padding:8px 12px;border-radius:7px;font-size:12px}.as-root .as-button-primary{background:var(--ui-brand);border-color:var(--ui-brand);color:#fff}.as-root .as-button-primary:hover{filter:brightness(.96)}.as-root .as-button-secondary:hover{background:var(--ui-surface-2)}.as-root .as-button-danger{border-color:color-mix(in srgb,var(--ui-danger) 35%,var(--ui-border))}.as-root .as-field{font-size:12px;gap:6px}.as-root .as-field input,.as-root .as-field textarea,.as-root .as-field select{padding:9px 10px;border-radius:7px;font-size:13px}
.as-root .as-section-actions{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px}.as-root .as-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}.as-root .as-field-full{grid-column:1/-1}.as-root .as-form-actions{display:flex;justify-content:flex-end;align-items:center;gap:8px;padding-top:4px}.as-root .as-governance-rule-form textarea{min-height:88px}.as-root .as-rule-content-textarea{min-height:160px}.as-root .as-skill-editor textarea{min-height:320px}
.as-root .as-rule-list{display:grid;gap:10px}.as-root .as-rule-row{display:flex;align-items:flex-start;justify-content:space-between;gap:18px;padding:14px 16px;border:1px solid var(--ui-border);border-radius:10px;background:var(--ui-bg)}.as-root .as-rule-body{flex:1;min-width:0}.as-root .as-rule-top{display:flex;align-items:center;flex-wrap:wrap;gap:10px}.as-root .as-rule-title{font-size:13px;line-height:1.4}.as-root .as-rule-text{margin:7px 0 0;color:var(--ui-text);font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}.as-root .as-rule-meta{display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:9px;color:var(--ui-text-dim);font-size:11px}.as-root .as-rule-actions{flex:0 0 auto;justify-content:flex-end}
.as-root .as-evidence-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 12px}.as-root .as-evidence-toolbar .as-meta{margin:0}.as-root .as-evidence-table{table-layout:fixed}.as-root .as-evidence-table th:nth-child(1),.as-root .as-evidence-table td:nth-child(1){width:46px}.as-root .as-evidence-table th:nth-child(3),.as-root .as-evidence-table td:nth-child(3){width:120px}.as-root .as-evidence-table th:nth-child(4),.as-root .as-evidence-table td:nth-child(4){width:84px}.as-root .as-evidence-table th:nth-child(5),.as-root .as-evidence-table td:nth-child(5){width:88px}.as-root .as-evidence-table th:nth-child(6),.as-root .as-evidence-table td:nth-child(6){width:72px}.as-root .as-evidence-table td.as-evidence-summary{white-space:normal;line-height:1.5;overflow-wrap:anywhere}.as-root .as-evidence-table td.as-evidence-source{overflow:hidden;text-overflow:ellipsis}
.as-root .as-drawer-layer{position:fixed;inset:0;z-index:40;pointer-events:none}.as-root .as-drawer-layer.open{pointer-events:auto}.as-root .as-drawer-scrim{position:absolute;inset:0;background:color-mix(in srgb,var(--ui-bg) 46%,transparent);-webkit-backdrop-filter:blur(1px);backdrop-filter:blur(1px);opacity:0;transition:opacity .26s ease}.as-root .as-drawer-layer.open .as-drawer-scrim{opacity:1}.as-root .as-side-drawer{position:absolute;top:0;right:0;bottom:0;width:560px;max-width:92vw;display:flex;flex-direction:column;background:var(--ui-surface);border-left:1px solid var(--ui-border);box-shadow:-18px 0 44px color-mix(in srgb,#000 13%,transparent);transform:translateX(102%);transition:transform .32s cubic-bezier(.22,.8,.26,1);outline:none}.as-root .as-drawer-layer.open .as-side-drawer{transform:none}.as-root .as-drawer-head{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px;border-bottom:1px solid color-mix(in srgb,var(--ui-border) 70%,transparent)}.as-root .as-drawer-head h3{margin:3px 0 0;font-size:16px}.as-root .as-drawer-close{width:30px;height:30px;border:0;border-radius:8px;background:transparent;color:var(--ui-text-dim);font-size:14px;display:grid;place-items:center}.as-root .as-drawer-close:hover{background:var(--ui-surface-2)}.as-root .as-drawer-body{flex:1;min-height:0;padding:18px;overflow:auto}.as-root .as-drawer-body .as-form{margin:0}.as-root .as-drawer-body::-webkit-scrollbar{width:10px;height:10px}.as-root .as-drawer-body::-webkit-scrollbar-button{display:none;width:0;height:0}.as-root .as-drawer-body::-webkit-scrollbar-thumb{border:3px solid transparent;border-right-width:4px;border-radius:999px;background:color-mix(in srgb,var(--ui-text) 30%,transparent);background-clip:padding-box}.as-root .as-drawer-body::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--ui-text) 50%,transparent);background-clip:padding-box}@supports not selector(::-webkit-scrollbar){.as-root .as-drawer-body{scrollbar-width:thin;scrollbar-color:var(--ui-text-dim) transparent}}
.as-root .as-confirm-layer{position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;padding:24px}.as-root .as-confirm-layer.show{display:flex}.as-root .as-confirm-scrim{position:absolute;inset:0;background:color-mix(in srgb,var(--ui-bg) 54%,transparent);-webkit-backdrop-filter:blur(1px);backdrop-filter:blur(1px)}.as-root .as-confirm-modal{position:relative;width:min(380px,100%);padding:18px;border:1px solid var(--ui-border);border-radius:12px;background:var(--ui-surface);box-shadow:0 18px 44px color-mix(in srgb,#000 16%,transparent)}.as-root .as-confirm-modal h3{margin:0;font-size:14px}.as-root .as-confirm-modal p{margin:8px 0 0;color:var(--ui-text-dim);font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}.as-root .as-confirm-modal .as-actions{justify-content:flex-end;margin-top:16px}
.as-root .topbar{padding:0 32px}.as-root .layout{gap:22px;padding:24px 32px 32px}.as-root .sidebar{width:200px;padding-right:14px;gap:4px}.as-root .group{margin:4px 10px 6px;font-size:11px;font-weight:600;letter-spacing:.04em}.as-root .group:not(:first-child){margin-top:16px;padding-top:12px}.as-root .nav{display:flex;align-items:center;gap:10px;min-height:40px;padding:9px 10px;border-radius:8px}.as-root .nav-icon{width:17px;height:17px;flex:0 0 auto}.as-root .nav-label{min-width:0;overflow:hidden;text-overflow:ellipsis}.as-root .as-content-narrow{max-width:840px}.as-root .heading{margin-bottom:20px;align-items:flex-end}
.as-root .as-module-strip{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}.as-root .as-module-chip{display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border:1px solid var(--ui-border);border-radius:999px;background:var(--ui-surface);font-size:11px;color:var(--ui-text-dim)}.as-root .as-module-chip.off{opacity:.55}.as-root .as-module-dot{width:6px;height:6px;border-radius:50%;background:var(--ui-ok)}.as-root .as-module-chip.off .as-module-dot{background:var(--ui-text-dim)}.as-root .as-module-chip .as-meta{margin:0;font-size:10px}.as-root .as-card-link{margin-top:14px}.as-root .as-recent-card{margin-top:14px}.as-root .as-activity-list{display:grid;gap:8px;margin-top:12px}.as-root .as-activity-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--ui-border);border-radius:8px}.as-root .as-activity-row .as-meta{margin:0}.as-root .as-activity-row .as-meta:last-child{margin-left:auto}
.as-root .as-profile-name{margin-top:12px;font-size:18px;font-weight:650;line-height:1.35}.as-root .as-profile-description{margin:10px 0 0;color:var(--ui-text);font-size:14px;line-height:1.7}.as-root .as-kv-list{display:grid;gap:10px;margin-top:14px}.as-root .as-kv{display:flex;justify-content:space-between;gap:16px;font-size:12px;color:var(--ui-text-dim)}.as-root .as-kv b{color:var(--ui-text);font-weight:600;text-align:right}.as-root .as-meter{height:8px;margin-top:14px;border-radius:999px;background:var(--ui-surface-2);overflow:hidden}.as-root .as-meter>span{display:block;height:100%;border-radius:inherit;background:var(--ui-brand)}
.as-root .as-notice{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:14px;padding:10px 14px;border:1px solid var(--ui-border);border-radius:9px;background:var(--ui-surface);color:var(--ui-text-dim)}.as-root .as-notice strong{color:var(--ui-text);font-size:12px}.as-root .as-notice .as-meta{margin:0;flex:1;min-width:160px}.as-root .as-settings-group + .as-settings-group{margin-top:10px;padding-top:10px;border-top:1px solid var(--ui-border)}.as-root .as-settings-group-title{margin:4px 0 0;color:var(--ui-text-dim);font-size:11px;font-weight:600;letter-spacing:.05em}.as-root .as-settings-card .setting{padding:14px 0}.as-root .as-section-gap{margin-top:14px}
.as-root .as-body-stage{display:grid;place-items:center;min-height:220px;margin-top:14px;border:1px solid var(--ui-border);border-radius:10px;background:radial-gradient(circle at 50% 35%,color-mix(in srgb,var(--ui-brand) 12%,transparent),transparent 42%),var(--ui-surface-2)}.as-root .as-body-avatar{width:105px;height:145px;display:grid;place-items:center;border:1px solid color-mix(in srgb,var(--ui-brand) 35%,var(--ui-border));border-radius:52% 52% 42% 42%;color:var(--ui-brand);background:linear-gradient(145deg,var(--ui-surface),color-mix(in srgb,var(--ui-brand) 12%,var(--ui-surface)));font-size:34px;box-shadow:0 12px 32px color-mix(in srgb,var(--ui-brand) 12%,transparent)}.as-root .as-unavailable-card{max-width:100%;border-style:dashed}
@media(max-width:1000px){.as-root .topbar{padding:0 22px}.as-root .layout{gap:16px;padding:20px 22px 26px}.as-root .sidebar{width:72px;padding-right:8px}.as-root .group{height:1px;margin:8px 10px;padding:0;border:0;border-top:1px solid var(--ui-border);font-size:0;color:transparent;overflow:hidden}.as-root .group:first-child{display:none}.as-root .nav{justify-content:center;padding:10px 8px}.as-root .nav-label{display:none}.as-root .nav-icon{width:18px;height:18px}}
@media(max-width:760px){.as-root .topbar{padding:0 16px}.as-root .layout{display:block;padding:16px}.as-root .sidebar{width:auto;flex-direction:row;gap:4px;padding:6px 0;margin-bottom:14px;border-right:0;border-bottom:1px solid var(--ui-border);overflow-x:auto}.as-root .group{display:none}.as-root .nav{flex:0 0 auto;justify-content:flex-start;padding:8px 10px;min-height:36px}.as-root .nav-label{display:inline}.as-root .as-content-narrow{max-width:none}.as-root .as-form-grid{grid-template-columns:1fr}.as-root .as-rule-row{flex-direction:column;align-items:stretch}.as-root .as-rule-actions{justify-content:flex-end}.as-root .as-side-drawer{width:100%;max-width:none}.as-root .as-evidence-table{table-layout:auto}.as-root .as-evidence-table .as-evidence-source,.as-root .as-evidence-table .as-evidence-scope{display:none}}
`

    const pageEntries = PAGES.map(id => ({ id, label: id }))
    const moduleKeys = MODULE_META.map(([id]) => id)
    const moduleApiId = id => MODULE_ALIASES[id] || id
    const finiteText = (value, max) => typeof value === 'string' ? value.slice(0, max) : ''
    const formatDate = value => typeof value === 'string' ? value : ''

    function makeRequest() {
      return async (path, options = {}) => {
        const response = await fetch(path, { ...options, credentials: 'same-origin', signal: options.signal || new AbortController().signal })
        if (!response.ok) {
          let detail = ''
          try {
            const payload = await response.json()
            if (payload && typeof payload.error === 'string') detail = payload.error.slice(0, 200)
          } catch {}
          const base = `${response.status} ${response.statusText || ''}`.trim()
          throw new Error(detail ? `${base}: ${detail}` : base)
        }
        return response.json()
      }
    }

    function Panel({ t }) {
      const [activePage, setActivePage] = useState('overview')
      const [data, setData] = useState(null)
      const [governanceRules, setGovernanceRules] = useState([])
      const [mindEvidence, setMindEvidence] = useState([])
      const [busy, setBusy] = useState(false)
      const [loadError, setLoadError] = useState('')
      const [actionError, setActionError] = useState('')
      const [workspaceFilter, setWorkspaceFilter] = useState('global')
      const [skillWorkspaceId, setSkillWorkspaceId] = useState('global')
      const [governanceScope, setGovernanceScope] = useState('global')
      const [governanceWorkspaceId, setGovernanceWorkspaceId] = useState('')
      const [evidencePage, setEvidencePage] = useState(0)
      useState(false)
      useState(false)
      const [skillScope, setSkillScope] = useState('all')
      const [contentTab, setContentTab] = useState('overview')
      const [confirm, setConfirm] = useState(null)
      const [projectWorkspaceId, setProjectWorkspaceId] = useState('')
      const [managedSkills, setManagedSkills] = useState([])
      const [skillDraft, setSkillDraft] = useState({ name: '', content: '', file: '' })
      const [governanceRuleTitle, setGovernanceRuleTitle] = useState('')
      const [governanceRuleText, setGovernanceRuleText] = useState('')
      const [governanceRuleEvidenceText, setGovernanceRuleEvidenceText] = useState('')
      const [governanceRuleCheckRef, setGovernanceRuleCheckRef] = useState('')
      const [workspaces, setWorkspaces] = useState([])
      const [globalSkills, setGlobalSkills] = useState([])
      const [agentsDocuments, setAgentsDocuments] = useState(null)
      const [selectedEvidenceIds, setSelectedEvidenceIds] = useState([])
      const [expandedEvidenceId, setExpandedEvidenceId] = useState(null)
      const [selectedAgentsDocument, setSelectedAgentsDocument] = useState('')
      const [governanceDrawerOpen, setGovernanceDrawerOpen] = useState(false)
      const governanceDrawerRef = useRef(null)
      const request = useCallback(makeRequest(), [])
      const refreshRevision = useRef(0)
      const live2dRevision = useRef(0)

      const refresh = useCallback(async () => {
        const revision = ++refreshRevision.current
        setLoadError('')
        try {
          const [status, mindState] = await Promise.all([
            request(`${API}/status`), request(`${API}/mind/state`),
          ])
          if (revision !== refreshRevision.current) return
          setData(status)
          setGovernanceRules(Array.isArray(mindState?.governanceRules) ? mindState.governanceRules : Array.isArray(status?.mind?.governanceRules) ? status.mind.governanceRules : [])
          setMindEvidence(Array.isArray(mindState?.evidence) ? mindState.evidence : Array.isArray(status?.mind?.evidence) ? status.mind.evidence : [])
        } catch (error) {
          if (revision === refreshRevision.current) setLoadError(error?.message || t('loadError'))
        }
      }, [request, t])
      useEffect(() => { void refresh() }, [refresh])
      const resolvedPage = PAGES.includes(activePage) ? activePage : 'overview'
      const workspaceOptions = workspaces.length
        ? workspaces
        : Array.isArray(data?.constraints?.workspaces)
          ? data.constraints.workspaces
          : Array.isArray(data?.skills?.workspaces)
            ? data.skills.workspaces
            : []
      const skillWorkspaces = workspaceOptions
      const activeSkillWorkspaceId = projectWorkspaceId || skillWorkspaces[0]?.id || ''
      useEffect(() => {
        if (resolvedPage !== 'star') return
        if (!activeSkillWorkspaceId) { setManagedSkills([]); return }
        let mounted = true
        void request(`${API}/skills?workspaceId=${encodeURIComponent(activeSkillWorkspaceId)}`).then(result => {
          if (mounted) setManagedSkills(Array.isArray(result.skills) ? result.skills : [])
        }).catch(() => { if (mounted) setManagedSkills([]) })
        return () => { mounted = false }
      }, [resolvedPage, request, activeSkillWorkspaceId])
      useEffect(() => {
        if (resolvedPage !== 'star' && resolvedPage !== 'mind') return
        let mounted = true
        void request(`${API}/workspaces`).then(result => {
          if (!mounted) return
          setWorkspaces(Array.isArray(result?.workspaces) ? result.workspaces : [])
        }).catch(() => { if (mounted) setWorkspaces([]) })
        return () => { mounted = false }
      }, [resolvedPage, request])
      useEffect(() => {
        if (resolvedPage !== 'star') return
        let mounted = true
        void request(`${API}/skills`).then(result => {
          if (!mounted) return
          setGlobalSkills(Array.isArray(result?.skills) ? result.skills : [])
        }).catch(() => { if (mounted) setGlobalSkills([]) })
        return () => { mounted = false }
      }, [resolvedPage, request])
      useEffect(() => {
        if (resolvedPage !== 'mind') return
        let mounted = true
        const loadAgents = async () => {
          const workspaceList = workspaces.length
            ? workspaces
            : Array.isArray(data?.constraints?.workspaces)
              ? data.constraints.workspaces
              : Array.isArray(data?.skills?.workspaces)
                ? data.skills.workspaces
                : []
          try {
            const globalResult = await request(`${API}/agents?scope=global`)
            const workspaceDocuments = []
            for (const workspace of workspaceList) {
              try {
                const result = await request(`${API}/agents?scope=workspace&workspaceId=${encodeURIComponent(workspace.id)}`)
                if (result?.document) workspaceDocuments.push({ ...result.document, title: workspace.title || workspace.id })
              } catch {}
            }
            if (mounted) setAgentsDocuments({ global: globalResult?.document || null, workspaces: workspaceDocuments })
          } catch {
            if (mounted) setAgentsDocuments({ global: null, workspaces: [] })
          }
        }
        void loadAgents()
        return () => { mounted = false }
      }, [resolvedPage, request, workspaces, data])
      useEffect(() => {
        if (typeof window === 'undefined') return
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          if (confirm) { setConfirm(null); return }
          if (governanceDrawerOpen) setGovernanceDrawerOpen(false)
          if (skillDraft.name) setSkillDraft({ name: '', content: '', file: '' })
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [confirm, governanceDrawerOpen, skillDraft])
      useEffect(() => {
        if (!governanceDrawerOpen || typeof document === 'undefined') return
        const previous = document.activeElement
        governanceDrawerRef.current?.focus?.()
        return () => { if (typeof previous?.focus === 'function') previous.focus() }
      }, [governanceDrawerOpen])
      const mutate = useCallback(async (path, body, method = 'POST') => {
        setBusy(true)
        setActionError('')
        try {
          await request(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
          await refresh()
          return true
        } catch (error) {
          setActionError(`${t('actionError')} ${error?.message || ''}`)
          return false
        } finally { setBusy(false) }
      }, [refresh, request, t])

      const toggleModule = async id => {
        const moduleId = moduleApiId(id)
        const current = Boolean(data?.modules?.[moduleId] ?? data?.modules?.[id])
        const revision = ++live2dRevision.current
        try {
          const result = await request(`${API}/modules/${moduleId}`, { method: 'POST', body: JSON.stringify({ enabled: !current }) })
          setData(previous => ({ ...(previous || {}), ...(result || {}), modules: { ...(previous?.modules || {}), ...(result?.modules || {}), [moduleId]: !current } }))
          if (id === 'body') window.__AgentSoulLive2DEnabled?.(!current)
          await refresh()
          if (revision !== live2dRevision.current && id === 'body') return
        } catch (error) { setActionError(`${t('actionError')} ${error?.message || ''}`) }
      }

      const extractEvidence = async evidenceIds => {
        if (!Array.isArray(evidenceIds) || evidenceIds.length === 0) return
        setBusy(true)
        setActionError('')
        try {
          const evidenceItems = (Array.isArray(mindEvidence) ? mindEvidence : []).filter(Boolean)
          const groups = new Map()
          for (const item of evidenceItems) {
            if (!evidenceIds.includes(item.id)) continue
            const scope = item.scope === 'workspace' ? 'workspace' : 'global'
            if (scope === 'workspace' && !item.workspaceId) continue
            const key = scope === 'workspace' ? `workspace:${item.workspaceId}` : 'global'
            if (!groups.has(key)) groups.set(key, { scope, ...(scope === 'workspace' ? { workspaceId: item.workspaceId } : {}), evidenceIds: [] })
            groups.get(key).evidenceIds.push(item.id)
          }
          if (!groups.size) throw new Error('extraction-evidence-unavailable')
          for (const group of groups.values()) {
            await request(`${API}/mind/extraction`, {
              method: 'POST',
              body: JSON.stringify({ action: 'extract', confirmed: true, ...group }),
            })
          }
          setSelectedEvidenceIds([])
          await refresh()
        } catch (error) {
          setActionError(`${t('actionError')} ${error?.message || ''}`)
        } finally {
          setBusy(false)
        }
      }

      const nav = createNavigationFeature({ h, pages: pageEntries, activePage, onNavigate: page => { setActivePage(page); setContentTab(page) }, t })
      const goTo = page => { setActivePage(page); setContentTab(page) }
      const overview = () => {
        const mind = data?.mind || {}
        const ruleList = Array.isArray(governanceRules) ? governanceRules : Array.isArray(mind.governanceRules) ? mind.governanceRules : []
        const evidence = Array.isArray(mindEvidence) && mindEvidence.length ? mindEvidence : Array.isArray(mind.evidence) ? mind.evidence : []
        const concepts = Array.isArray(mind.concepts) ? mind.concepts : []
        const relations = Array.isArray(mind.relations) ? mind.relations : []
        const candidateCount = ruleList.filter(item => item.status === 'candidate').length
        const loaded = data ? moduleKeys.filter(id => data?.modules?.[moduleApiId(id)] !== false).length : 0
        const emotion = data?.state || data?.emotion || {}
        const globalSkillCount = Array.isArray(globalSkills) && globalSkills.length
          ? globalSkills.length
          : Array.isArray(data?.skills?.global)
            ? data.skills.global.length
            : 0
        const workspaceSkillCount = Array.isArray(managedSkills) && managedSkills.length
          ? managedSkills.length
          : (data?.skills?.workspaces || []).reduce((sum, group) => sum + (Array.isArray(group.skills) ? group.skills.length : 0), 0)
        const moduleLabels = { identity: t('identity'), state: t('state'), capability: t('star'), mind: t('mind'), memory: t('memory'), body: t('body') }
        const activityKinds = { evidence: '证据', governanceRule: '治理规则', concept: '概念', relation: '关系' }
        const recent = [
          ...evidence.map(item => ({ id: item.id, kind: 'evidence', at: item.createdAt, status: item.extracted ? 'extracted' : 'retained' })),
          ...ruleList.map(item => ({ id: item.id, kind: 'governanceRule', at: item.createdAt, status: item.status })),
          ...concepts.map(item => ({ id: item.id, kind: 'concept', at: item.createdAt, status: item.status })),
          ...relations.map(item => ({ id: item.id, kind: 'relation', at: item.createdAt, status: item.status })),
        ].filter(item => item.at).sort((left, right) => String(right.at).localeCompare(String(left.at))).slice(0, 4)
        return h('section', { className: 'as-content' }, [
          h('div', { key: 'heading', className: 'heading' }, [
            h('div', { key: 'title' }, [h('div', { key: 'eyebrow', className: 'eyebrow' }, 'Overview'), h('h2', { key: 'h2' }, '运行总览'), h('p', { key: 'p' }, '六个 capability、Mind 流转和 Memory 边界。')]),
            h('span', { key: 'loaded', className: `badge ${loaded === moduleKeys.length ? 'ok' : 'pending'}` }, `${loaded} / ${moduleKeys.length} 模块已加载`),
          ]),
          h('div', { key: 'modules', className: 'as-module-strip', role: 'list', 'aria-label': '模块状态' }, moduleKeys.map(id => {
            const enabled = data?.modules?.[moduleApiId(id)] !== false
            return h('span', { key: id, className: `as-module-chip${enabled ? '' : ' off'}`, role: 'listitem' }, [
              h('span', { key: 'dot', className: 'as-module-dot' }),
              h('span', { key: 'label' }, moduleLabels[id] || id),
              h('span', { key: 'state', className: 'as-meta' }, enabled ? t('enabled') : t('disabled')),
            ])
          })),
          h('div', { key: 'grid', className: 'grid' }, [
            h('div', { key: 'mind', className: 'card' }, [
              h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, 'Mind 治理'), h('span', { key: 'badge', className: 'badge pending' }, '待审核')]),
              h('div', { key: 'metric', className: 'metric' }, [String(candidateCount), h('small', { key: 'unit' }, '个候选')]),
              h('p', { key: 'detail' }, `证据 ${evidence.length} · 治理规则 ${ruleList.length} · 概念 ${concepts.length} · 关系候选 ${relations.filter(item => item.status === 'candidate').length}`),
              h('button', { key: 'action', type: 'button', className: 'ghost as-card-link', onClick: () => goTo('mind') }, '查看治理规则'),
            ]),
            h('div', { key: 'state', className: 'card' }, [
              h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, 'Agent 状态'), h('span', { key: 'badge', className: 'badge ok' }, '运行正常')]),
              h('div', { key: 'metric', className: 'metric' }, [String(emotion.energy ?? '—'), h('small', { key: 'unit' }, '精力')]),
              h('p', { key: 'detail' }, `${t('energy')} ${emotion.energy ?? '—'} · ${t('mood')} ${emotion.mood ?? '—'} · ${t('tone')} ${emotion.tone ?? '—'} · ${t('persistent')}: ${data?.persistent ? t('yes') : t('no')}`),
              h('button', { key: 'action', type: 'button', className: 'ghost as-card-link', onClick: () => goTo('state') }, '查看以太体'),
            ]),
            h('div', { key: 'skills', className: 'card' }, [
              h('div', { key: 'top', className: 'card-top' }, [h('h3', { key: 'title' }, 'Skills'), h('span', { key: 'badge', className: 'badge ok' }, '可用')]),
              h('div', { key: 'metric', className: 'metric' }, [String(globalSkillCount + workspaceSkillCount), h('small', { key: 'unit' }, '全局 + workspace')]),
              h('p', { key: 'detail' }, '全局只读，workspace 受保护编辑。'),
              h('button', { key: 'action', type: 'button', className: 'ghost as-card-link', onClick: () => goTo('star') }, '查看星光体'),
            ]),
          ]),
          h('div', { key: 'recent', className: 'card as-recent-card' }, [
            h('h3', { key: 'title' }, '最近流转'),
            recent.length
              ? h('div', { key: 'list', className: 'as-activity-list' }, recent.map(item => h('div', { key: `${item.kind}-${item.id}`, className: 'as-activity-row' }, [
                h('span', { key: 'kind', className: 'badge' }, activityKinds[item.kind] || item.kind),
                h('span', { key: 'meta', className: 'as-meta' }, formatDate(item.at).slice(0, 16)),
                h('span', { key: 'status', className: 'as-meta' }, t(item.status === 'candidate' ? 'candidate' : item.status === 'archived' ? 'archived' : item.status === 'extracted' ? 'extracted' : 'pendingExtraction')),
              ]))) : h('p', { key: 'empty', className: 'as-note' }, '暂无最近流转。'),
          ]),
        ])
      }

      const currentPage = resolvedPage === 'overview' ? overview() : resolvedPage === 'settings' ? createCapabilityFeature.settings({ h, data, moduleKeys, moduleApiId, t, busy, toggleModule }) : resolvedPage === 'identity' ? createIdentityFeature({ h, data, t }) : resolvedPage === 'state' ? createStateFeature({ h, data, t, onRefresh: () => void refresh() }) : resolvedPage === 'mind' ? createMindFeature({ h, request, API, data, governanceRules, evidence: mindEvidence, workspaces: workspaceOptions, agentsDocuments, selectedAgentsDocument, setSelectedAgentsDocument, selectedEvidenceIds, setSelectedEvidenceIds, expandedEvidenceId, setExpandedEvidenceId, extractEvidence, governanceRuleTitle, setGovernanceRuleTitle, governanceRuleText, setGovernanceRuleText, governanceRuleEvidenceText, setGovernanceRuleEvidenceText, governanceRuleCheckRef, setGovernanceRuleCheckRef, governanceScope, setGovernanceScope, governanceWorkspaceId, setGovernanceWorkspaceId, governanceDrawerOpen, setGovernanceDrawerOpen, governanceDrawerRef, t, busy, mutate, confirm, setConfirm, evidencePage, setEvidencePage, contentTab, setContentTab }) : resolvedPage === 'star' ? createCapabilityFeature.skills({ h, data, workspaces: workspaceOptions, globalSkills, t, busy, request, skillScope, setSkillScope, skillWorkspaceId, setSkillWorkspaceId, projectWorkspaceId, setProjectWorkspaceId, managedSkills, setManagedSkills, skillDraft, setSkillDraft, api: API, setBusy }) : resolvedPage === 'memory' ? createMemoryFeature({ h, t, data }) : createBodyFeature.page({ h, t, data, busy, toggleModule })

      return h('div', { className: 'as-root' }, [
        h('style', { key: 'style' }, CSS),
        h('header', { key: 'header', className: 'topbar' }, [
          h('div', { key: 'brand', className: 'brand' }, [
            h('div', { key: 'mark', className: 'mark' }, '✦'),
            h('div', { key: 'title' }, [h('h1', { key: 'name' }, t('title')), h('p', { key: 'subtitle' }, 'Agent capability governance workspace')]),
          ]),
          h('div', { key: 'actions', className: 'top-actions' }, [
            h('span', { key: 'status', className: 'pill' }, loadError ? '● 异常' : '● 运行正常'),
            h('button', { key: 'refresh', type: 'button', className: 'ghost', 'aria-label': t('refresh'), onClick: () => void refresh() }, t('refresh')),
          ]),
        ]),
        h('main', { key: 'layout', className: 'layout' }, [
          nav,
          h('section', { key: 'viewport', className: 'as-panel-content' }, [
            loadError ? h('p', { key: 'load-error', role: 'alert', className: 'as-error' }, `${t('loadError')}: ${loadError}`) : null,
            actionError ? h('p', { key: 'action-error', role: 'alert', className: 'as-error' }, actionError) : null,
            h('article', { key: 'page', id: 'as-panel', className: 'page active' }, currentPage),
          ]),
        ]),
      ])
    }

    function Live2DOverlay({ t }) {
      const [enabled, setEnabled] = useState(null)
      const [visible, setVisible] = useState(true)
      const [status, setStatus] = useState('idle')
      useState(null)
      const [position, setPosition] = useState(() => ({
        x: Math.max(8, window.innerWidth - 192 - 16),
        y: Math.max(8, window.innerHeight - 360 - 16),
      }))
      const [retryKey, setRetryKey] = useState(0)
      const stage = useRef(null)
      const canvas = useRef(null)
      const renderer = useRef(null)
      const requestRef = useRef(0)
      const drag = useRef(null)
      const clampPosition = (x, y) => {
        const bounds = stage.current?.getBoundingClientRect?.()
        const width = bounds?.width || stage.current?.offsetWidth || (visible ? 192 : 82)
        const height = bounds?.height || stage.current?.offsetHeight || (visible ? 360 : 38)
        return { x: Math.max(8, Math.min(x, window.innerWidth - width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - height - 8)) }
      }
      const move = (dx, dy) => setPosition(current => clampPosition(current.x + dx, current.y + dy))
      const onPointerDown = event => {
        if (event.button !== undefined && event.button !== 0) return
        event.preventDefault?.()
        event.stopPropagation?.()
        event.currentTarget?.focus?.({ preventScroll: true })
        try { event.currentTarget?.setPointerCapture?.(event.pointerId) } catch {}
        drag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: position.x, originY: position.y }
      }
      const onPointerMove = event => {
        const current = drag.current
        if (!current || current.pointerId !== event.pointerId) return
        event.preventDefault?.()
        setPosition(clampPosition(current.originX + event.clientX - current.startX, current.originY + event.clientY - current.startY))
      }
      const stopDrag = event => {
        const current = drag.current
        if (!current || current.pointerId !== event.pointerId) return
        drag.current = null
        try { event.currentTarget?.releasePointerCapture?.(current.pointerId) } catch {}
      }
      useEffect(() => {
        let cancelled = false
        void fetch(`${API}/status`, { credentials: 'same-origin', signal: new AbortController().signal }).then(response => response.json()).then(value => { if (!cancelled) setEnabled(Boolean(value?.modules?.live2d ?? value?.modules?.body)) }).catch(() => { if (!cancelled) setEnabled(false) })
        return () => { cancelled = true }
      }, [])
      useEffect(() => {
        const resize = () => setPosition(current => clampPosition(current.x, current.y))
        resize()
        window.addEventListener('resize', resize)
        return () => window.removeEventListener('resize', resize)
      }, [])
      useEffect(() => {
        if (!enabled || !visible || !canvas.current) return
        let disposed = false
        const revision = ++requestRef.current
        const instance = AgentSoulLive2DRenderer.createLive2DRenderer({ canvas: canvas.current, model: LIVE2D_MODEL })
        renderer.current = instance
        setStatus('loading')
        const timeout = window.setTimeout(() => { if (!disposed && revision === requestRef.current) { setStatus('error'); instance.destroy?.() } }, LIVE2D_STAGE_TIMEOUT)
        Promise.resolve(instance.initialize?.()).then(async () => {
          let lastError
          for (let attempt = 0; attempt < 3; attempt += 1) {
            if (disposed) return
            try {
              await instance.loadModel?.(LIVE2D_MODEL)
              return
            } catch (error) {
              lastError = error
            }
          }
          throw lastError
        }).then(() => {
          window.clearTimeout(timeout)
          if (!disposed) setStatus('ready')
          else instance.destroy?.()
        }).catch(() => { window.clearTimeout(timeout); if (!disposed) setStatus('error'); instance.destroy?.() })
        return () => { disposed = true; window.clearTimeout(timeout); instance.destroy?.(); if (renderer.current === instance) renderer.current = null }
      }, [enabled, visible, retryKey])
      if (!enabled) return null
      const overlayVars = {
        '--ui-bg': 'var(--dsw-alias-bg-base,#fff)',
        '--ui-surface': 'var(--dsw-alias-bg-layer-1,#fff)',
        '--ui-surface-2': 'var(--dsw-alias-bg-layer-2,#f1f3f6)',
        '--ui-border': 'var(--dsw-alias-border-l1,#e5e7eb)',
        '--ui-text': 'var(--dsw-alias-label-primary,#1f2937)',
        '--ui-text-dim': 'var(--dsw-alias-label-secondary,#6b7280)',
        '--ui-brand': 'var(--dsw-alias-brand-primary,#3b82f6)',
      }
      const controlStyle = { position: 'absolute', top: '6px', zIndex: 1, minHeight: '24px', padding: '4px 6px', border: '1px solid var(--ui-border)', borderRadius: '5px', background: 'var(--ui-surface-2)', color: 'var(--ui-text)', font: 'inherit', fontSize: '10px', cursor: 'pointer', pointerEvents: 'auto' }
      const srOnlyStyle = { position: 'absolute', width: '1px', height: '1px', padding: 0, margin: '-1px', overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', border: 0 }
      if (!visible) {
        return h('div', { className: 'as-live2d as-live2d-hidden', ref: stage, style: { ...overlayVars, position: 'fixed', left: `${position.x}px`, top: `${position.y}px`, zIndex: 1000, width: 'auto', height: 'auto', pointerEvents: 'none' }, role: 'group', 'aria-label': t('live2dTitle') }, [
          h('button', { key: 'show', type: 'button', className: 'as-live2d-control as-live2d-show', style: { ...controlStyle, position: 'relative', top: 'auto', left: 'auto' }, 'aria-label': t('live2dShow'), onClick: () => { setVisible(true); setStatus('idle') } }, t('live2dShow')),
        ])
      }
      return h('div', { className: 'as-live2d', ref: stage, style: { ...overlayVars, position: 'fixed', left: `${position.x}px`, top: `${position.y}px`, zIndex: 1000, width: '192px', height: '360px', boxSizing: 'border-box', overflow: 'hidden', borderRadius: '12px', pointerEvents: 'none', background: 'color-mix(in srgb,var(--ui-surface) 88%,transparent)', border: '1px solid var(--ui-border)', boxShadow: '0 8px 24px rgba(0,0,0,.14)' }, role: 'group', 'aria-label': t('live2dTitle') }, [
        h('div', { key: 'canvas-wrap', style: { position: 'absolute', left: 0, right: 0, top: '30px', bottom: '40px', overflow: 'hidden', pointerEvents: 'none' } }, [
          h('canvas', { key: 'canvas', ref: canvas, style: { position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%', pointerEvents: 'none' }, role: 'img', 'aria-label': t('live2dTitle') }),
        ]),
        h('button', { key: 'move', type: 'button', className: 'as-live2d-control as-live2d-move', style: { ...controlStyle, left: '6px', cursor: 'grab', touchAction: 'none' }, title: t('live2dMoveHint'), 'aria-label': t('live2dMove'), 'aria-describedby': 'as-live2d-move-hint', onPointerDown, onPointerMove, onPointerUp: stopDrag, onPointerCancel: stopDrag, onLostPointerCapture: stopDrag, onKeyDown: event => { const directions = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }; if (directions[event.key]) { event.preventDefault(); move(...directions[event.key]) } } }, t('live2dMove')),
        h('span', { key: 'hint', id: 'as-live2d-move-hint', className: 'as-sr-only', style: srOnlyStyle }, t('live2dMoveHint')),
        h('button', { key: 'visibility', type: 'button', className: 'as-live2d-control as-live2d-hide', style: { ...controlStyle, right: '6px' }, 'aria-label': t(visible ? 'live2dHide' : 'live2dShow'), onClick: () => { setVisible(value => !value); setStatus('idle') } }, t(visible ? 'live2dHide' : 'live2dShow')),
        status === 'error' ? h('button', { key: 'retry', type: 'button', className: 'as-live2d-control as-live2d-retry', style: { ...controlStyle, left: '50%', top: 'auto', bottom: '44px', transform: 'translateX(-50%)' }, 'aria-label': t('live2dRetry'), onClick: () => { setStatus('idle'); setRetryKey(value => value + 1) } }, t('live2dRetry')) : null,
        h('p', { key: 'credit', className: 'as-live2d-credit', style: { position: 'absolute', left: '5px', right: '5px', bottom: '3px', margin: 0, pointerEvents: 'none', fontSize: '8px', lineHeight: '1.15', color: 'var(--ui-text-dim)', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical' } }, t('live2dCreditNotice')),
      ])
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-agent-soul: locale dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'agent-soul', locale: NS }, props => h(Panel, { ...props, t })))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'agent-soul', order: 6, label: () => t('panel'), locale: NS }, props => h('svg', {
          width: props?.size || 24,
          height: props?.size || 24,
          viewBox: '0 0 36 36',
          fill: 'none',
          role: 'img',
          'aria-hidden': true,
          focusable: false,
        }, [
          h('path', { key: 'hex', d: 'M18 5.5 29 12v12L18 30.5 7 24V12L18 5.5Z', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linejoin': 'round' }),
          h('circle', { key: 'core', cx: 18, cy: 18, r: 5, fill: 'currentColor', opacity: .9 }),
          h('path', { key: 'rays', d: 'M18 7v6m9.5 0-5.2 3M27.5 23l-5.2-3M18 29v-6m-9.5 0 5.2-3M8.5 13l5.2 3', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', opacity: .72 }),
        ])))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'agent-soul-live2d', locale: NS }, props => h(Live2DOverlay, { ...props, t })))
      },
    }
  },
})
