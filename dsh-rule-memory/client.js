window.__ModuleLoader__.load({
  id: 'dsh-rule-memory',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'ruleMemory'
    const STATE_URL = '/rule-memory/state'
    const RULES_URL = '/rule-memory/rules'
    const POLL_MS = 3_000

    const STATUS_KEYS = {
      candidate: 'statusCandidate',
      active: 'statusActive',
      paused: 'statusPaused',
      archived: 'statusArchived',
    }
    const SOURCE_KEYS = {
      manual: 'sourceManual',
      'auto-correction': 'sourceAutoCorrection',
      'auto-tool-failure': 'sourceAutoToolFailure',
    }
    const SEVERITY_KEYS = { normal: 'severityNormal', high: 'severityHigh' }
    const MODE_KEYS = { advisory: 'modeAdvisory', check: 'modeCheck' }
    const STATUS_ORDER = { candidate: 0, active: 1, paused: 2, archived: 3 }

    function sortRules(rules) {
      return [...rules].sort((left, right) => {
        const leftOrder = left.encoded !== null ? 4 : (STATUS_ORDER[left.status] ?? 5)
        const rightOrder = right.encoded !== null ? 4 : (STATUS_ORDER[right.status] ?? 5)
        return leftOrder - rightOrder
          || Number(right.needsEscalation) - Number(left.needsEscalation)
          || (right.occurrences ?? 0) - (left.occurrences ?? 0)
          || (Date.parse(right.updatedAt ?? '') || 0) - (Date.parse(left.updatedAt ?? '') || 0)
          || String(left.id).localeCompare(String(right.id))
      })
    }

    function EmptyStateIcon() {
      return h('svg', {
        width: 28,
        height: 28,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        h('rect', { x: 4, y: 3.5, width: 16, height: 17, rx: 3 }),
        h('path', { d: 'M8 8h8M8 12h6M8 16h5' }),
      )
    }

    const ZH = {
      title: '规则记忆',
      sectionTitle: '规则',
      subtitle: '从纠正中积累，由人审核启用。',
      tabAll: '全部',
      allNote: '全部规则按状态排序：候选在前，已固化规则最后。',
      emptyTitle: '还没有规则',
      emptyText: '用户纠正会自动变成候选；你也可以手动新建一条候选。',
      emptyFilterTitle: '这个筛选下没有规则',
      emptyFilterText: '换一个筛选看看，或者把全部规则显示出来。',
      clearFilter: '查看全部',
      detailsTitle: '说明',
      summaryCount: '{count} 条',
      summarySessions: '{count} 个会话',
      summaryOccurrences: '累计 {count} 次',
      summaryLatest: '最近 {time}',
      expand: '展开全文',
      collapse: '收起',
      viewOriginal: '查看原文',
      lastSeen: '最近出现 {time}',
      autoRefresh: '每 3 秒自动更新',
      refresh: '刷新',
      loading: '正在加载规则…',
      loadFailed: '无法读取规则：{message}',
      operationFailed: '操作失败：{message}',
      retry: '重试',
      statCandidates: '待审核候选',
      statCandidatesHint: '共 {occurrences} 次捕获',
      statActive: '生效规则',
      statActiveHint: '检索命中 {hits} 次',
      statEncoded: '已固化',
      statEncodedHint: '证据 {evidence} 条',
      newCandidate: '新增候选',
      cancel: '取消',
      createCandidate: '创建候选',
      candidatesHeading: '待审核候选',
      candidatesNote: '候选不会被注入提示词，也不会被检索；启用前请检查内容与适用范围。',
      activeHeading: '生效规则',
      activeNote: '通用规则进入提示词；带关键词或路径的规则按需检索。',
      encodedHeading: '已固化到检查',
      encodedNote: '已固化规则不再进入提示词或检索结果，证据保留用于追溯。',
      pausedHeading: '已暂停',
      pausedNote: '暂停的规则不会生效，可以随时恢复。',
      archivedHeading: '已归档',
      archivedNote: '归档规则不会生效；归档后才能删除。',
      noCandidates: '还没有待审核候选。用户纠正会自动出现在这里。',
      noActive: '还没有生效的规则。',
      noEncoded: '还没有固化到检查的规则。',
      noPaused: '没有暂停的规则。',
      noArchived: '没有归档的规则。',
      edit: '编辑',
      save: '保存',
      editTitle: '编辑规则',
      fieldTitle: '标题',
      fieldInstruction: '规则内容',
      fieldEvidence: '证据',
      fieldKeywords: '关键词',
      fieldPaths: '路径',
      fieldSeverity: '严重度',
      fieldMode: '用途',
      fieldCheckCommand: '检查命令（仅展示）',
      fieldTitlePlaceholder: '简短、可检索的规则标题',
      fieldInstructionPlaceholder: '写成下次能直接遵守的规则',
      fieldEvidencePlaceholder: '纠正、失败或日志依据',
      fieldKeywordsPlaceholder: '用逗号分隔，例如 pnpm, 测试',
      fieldPathsPlaceholder: '用逗号分隔，例如 package.json, test/',
      fieldCheckCommandPlaceholder: '可选；插件不会执行这条命令',
      keywordsHint: '任务描述包含任一关键词时匹配；不填则视为通用规则。',
      pathsHint: '路径子串匹配；不填关键词和路径时规则会一直进入提示词。',
      severityNormal: '普通',
      severityHigh: '高',
      modeAdvisory: '建议',
      modeCheck: '改动后核对',
      sourceManual: '手动',
      sourceAutoCorrection: '自动纠正',
      sourceAutoToolFailure: '自动工具失败',
      statusCandidate: '候选',
      statusActive: '生效',
      statusPaused: '暂停',
      statusArchived: '归档',
      occurrences: '出现 {count} 次',
      evidenceCount: '证据 {count} 条',
      activate: '启用',
      pause: '暂停',
      archive: '归档',
      restore: '恢复',
      remove: '删除',
      confirmRemove: '确认删除',
      removeHint: '删除后无法恢复。',
      markEncoded: '标记已固化',
      encodeRef: '检查位置',
      encodeRefPlaceholder: '例如 test/rules.test.js 或 lint 规则名',
      confirmEncoded: '确认固化',
      encodedBadge: '已固化',
      encodedRef: '检查：',
      clearEncoded: '取消固化',
      needsEscalation: '重复出现，建议升级为检查',
      generalRule: '通用规则',
      scopeKeywords: '关键词：',
      scopePaths: '路径：',
      latestEvidence: '最近证据：',
      storageNote: '规则、证据和计数保存在当前 profile 的 rule-memory/rules.json，跨会话共享。',
      memoryOnly: '当前没有 profile 存储目录，规则只保存在内存中，重启后会丢失。',
      stateError: '规则存储有异常：{message}',
      scopeNote: '规则只提供建议，不执行检查命令，也不阻断提交；真正生效依赖测试、lint 或 CI。',
      advisoryNote: '自动捕获只创建候选；启用、暂停、归档和固化由人决定。',
      statOccurrences: '累计 {count} 次',
      statHits: '命中 {count} 次',
      statEvidence: '证据 {count} 条',
      sessionCount: '来源会话 {count} 个',
      retiredBadge: '已退役（已固化）',
      hitCount: '命中 {count} 次',
      lastHit: '最近命中 {time}',
      neverHit: '尚无命中',
      feedbackSummary: '适用 {applicable} · 不适用 {notApplicable}',
      knowledgeTitle: '概念知识层（实验）',
      knowledgeHint: '概念和关系先作为候选；冲突只提示，不自动合并或启用。',
      conceptLabel: '概念名称',
      conceptAliases: '别名（逗号分隔）',
      addConcept: '提交概念候选',
      relationFrom: '起点',
      relationType: '关系类型',
      relationTo: '终点',
      addRelation: '提交关系候选',
      noConcepts: '还没有概念。',
      noConflict: '当前没有发现重复名称或 is-a 环。',
      conflictsTitle: '待治理冲突',
      mergeConcepts: '将来源归并到目标',
      activeKnowledge: '启用',
      archiveKnowledge: '归档',
    }

    const EN = {
      title: 'Rule memory',
      sectionTitle: 'Rules',
      subtitle: 'Learns from corrections; a person decides what is enabled.',
      tabAll: 'All',
      allNote: 'All rules, ordered by status: candidates first, encoded rules last.',
      emptyTitle: 'No rules yet',
      emptyText: 'User corrections become candidates automatically; you can also create a candidate manually.',
      emptyFilterTitle: 'No rules in this filter',
      emptyFilterText: 'Try another filter, or show every rule.',
      clearFilter: 'Show all',
      detailsTitle: 'About',
      summaryCount: '{count} rules',
      summarySessions: '{count} sessions',
      summaryOccurrences: '{count} occurrences',
      summaryLatest: 'Latest {time}',
      expand: 'Expand',
      collapse: 'Collapse',
      viewOriginal: 'View original',
      lastSeen: 'Last seen {time}',
      autoRefresh: 'Updates every 3s',
      refresh: 'Refresh',
      loading: 'Loading rules…',
      loadFailed: 'Could not read rules: {message}',
      operationFailed: 'Operation failed: {message}',
      retry: 'Retry',
      statCandidates: 'Pending candidates',
      statCandidatesHint: '{occurrences} captures',
      statActive: 'Active rules',
      statActiveHint: '{hits} retrieval hits',
      statEncoded: 'Encoded',
      statEncodedHint: '{evidence} evidence entries',
      newCandidate: 'New candidate',
      cancel: 'Cancel',
      createCandidate: 'Create candidate',
      candidatesHeading: 'Pending candidates',
      candidatesNote: 'Candidates are not injected or retrieved. Review the content and scope before enabling one.',
      activeHeading: 'Active rules',
      activeNote: 'General rules enter the prompt; keyword/path-scoped rules are retrieved on demand.',
      encodedHeading: 'Encoded as checks',
      encodedNote: 'Encoded rules are no longer prompted or retrieved; evidence stays for traceability.',
      pausedHeading: 'Paused',
      pausedNote: 'Paused rules are inactive and can be restored at any time.',
      archivedHeading: 'Archived',
      archivedNote: 'Archived rules are inactive and must be archived before deletion.',
      noCandidates: 'No pending candidates yet. User corrections will appear here automatically.',
      noActive: 'No active rules yet.',
      noEncoded: 'No rules are encoded as checks yet.',
      noPaused: 'No paused rules.',
      noArchived: 'No archived rules.',
      edit: 'Edit',
      save: 'Save',
      editTitle: 'Edit rule',
      fieldTitle: 'Title',
      fieldInstruction: 'Instruction',
      fieldEvidence: 'Evidence',
      fieldKeywords: 'Keywords',
      fieldPaths: 'Paths',
      fieldSeverity: 'Severity',
      fieldMode: 'Mode',
      fieldCheckCommand: 'Check command (display only)',
      fieldTitlePlaceholder: 'A short, searchable rule title',
      fieldInstructionPlaceholder: 'Write it so it can be followed directly next time',
      fieldEvidencePlaceholder: 'Correction, failure, or log that prompted the rule',
      fieldKeywordsPlaceholder: 'Comma separated, e.g. pnpm, test',
      fieldPathsPlaceholder: 'Comma separated, e.g. package.json, test/',
      fieldCheckCommandPlaceholder: 'Optional; the plugin never executes it',
      keywordsHint: 'Matches when the task description contains a keyword; leave empty for a general rule.',
      pathsHint: 'Substring path matching; a rule with neither keywords nor paths always enters the prompt.',
      severityNormal: 'Normal',
      severityHigh: 'High',
      modeAdvisory: 'Advisory',
      modeCheck: 'Post-change check',
      sourceManual: 'Manual',
      sourceAutoCorrection: 'Auto correction',
      sourceAutoToolFailure: 'Auto tool failure',
      statusCandidate: 'Candidate',
      statusActive: 'Active',
      statusPaused: 'Paused',
      statusArchived: 'Archived',
      occurrences: '{count} occurrences',
      evidenceCount: '{count} evidence entries',
      activate: 'Enable',
      pause: 'Pause',
      archive: 'Archive',
      restore: 'Restore',
      remove: 'Delete',
      confirmRemove: 'Confirm delete',
      removeHint: 'Deletion cannot be undone.',
      markEncoded: 'Mark encoded',
      encodeRef: 'Check location',
      encodeRefPlaceholder: 'e.g. test/rules.test.js or a lint rule name',
      confirmEncoded: 'Confirm encoded',
      encodedBadge: 'Encoded',
      encodedRef: 'Check:',
      clearEncoded: 'Clear encoded',
      needsEscalation: 'Repeated; consider encoding a check',
      generalRule: 'General rule',
      scopeKeywords: 'Keywords:',
      scopePaths: 'Paths:',
      latestEvidence: 'Latest evidence:',
      storageNote: 'Rules, evidence, and counts live in rule-memory/rules.json in this profile and are shared across sessions.',
      memoryOnly: 'No profile storage directory was found; rules live in memory and are lost on restart.',
      stateError: 'Rule storage reported an error: {message}',
      scopeNote: 'Rules are advisory: they never execute check commands or block commits. Real enforcement comes from tests, lint, or CI.',
      advisoryNote: 'Automatic capture only creates candidates; enabling, pausing, archiving, and encoding are human decisions.',
      statOccurrences: '{count} captures',
      statHits: '{count} hits',
      statEvidence: '{count} evidence entries',
      sessionCount: '{count} source sessions',
      retiredBadge: 'Retired (encoded)',
      hitCount: '{count} hits',
      lastHit: 'Last hit {time}',
      neverHit: 'No hits yet',
      feedbackSummary: 'Applicable {applicable} · Not applicable {notApplicable}',
      knowledgeTitle: 'Concept layer (experimental)',
      knowledgeHint: 'Concepts and relations start as candidates; conflicts are surfaced, never auto-merged or enabled.',
      conceptLabel: 'Concept label',
      conceptAliases: 'Aliases (comma-separated)',
      addConcept: 'Submit concept candidate',
      relationFrom: 'From',
      relationType: 'Relation type',
      relationTo: 'To',
      addRelation: 'Submit relation candidate',
      noConcepts: 'No concepts yet.',
      noConflict: 'No duplicate terms or is-a cycles detected.',
      conflictsTitle: 'Conflicts to review',
      mergeConcepts: 'Merge source into target',
      activeKnowledge: 'Activate',
      archiveKnowledge: 'Archive',
    }

    const CSS = `
.rm-root{--rm-line:0.5px solid var(--dsw-alias-border-l3);display:flex;flex-direction:column;gap:16px;width:100%;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.rm-toolbar{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.rm-toolbar-copy{min-width:0}
.rm-toolbar-title{margin:0;font-size:14px;line-height:22px;font-weight:500}
.rm-toolbar-hint{margin:2px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}
.rm-toolbar-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.rm-poll{font-size:11px;color:var(--dsw-alias-label-caption);white-space:nowrap}
.rm-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:var(--rm-line);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-card-fill);overflow:hidden}
.rm-stat{min-width:0;padding:12px 16px;border-right:var(--rm-line)}
.rm-stat:last-child{border-right:0}
.rm-stat-label{font-size:11px;color:var(--dsw-alias-label-caption)}
.rm-stat-value{margin-top:2px;font-size:20px;font-weight:600;line-height:24px;font-variant-numeric:tabular-nums}
.rm-stat-hint{margin-top:2px;font-size:11px;color:var(--dsw-alias-label-caption)}
.rm-alert{display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap;padding:10px 12px;border-radius:var(--dsw-radius-md);font-size:12.5px;line-height:18px;border:1px solid}
.rm-alert-error{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 25%,transparent)}
.rm-tabs{display:flex;align-items:center;gap:2px;flex-wrap:wrap;border-bottom:var(--rm-line)}
.rm-tab{appearance:none;display:inline-flex;align-items:center;gap:6px;border:0;border-radius:var(--dsw-radius-sm) var(--dsw-radius-sm) 0 0;padding:8px 10px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:18px;cursor:pointer;transition:background .15s ease,color .15s ease}
.rm-tab:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.rm-tab:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:-2px}
.rm-tab-active{color:var(--dsw-alias-label-primary);box-shadow:inset 0 -2px 0 var(--dsw-alias-brand-primary)}
.rm-tab-count{min-width:18px;padding:0 5px;border-radius:999px;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-tertiary);font-size:10.5px;line-height:16px;text-align:center;font-variant-numeric:tabular-nums}
.rm-tab-note{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.rm-list-head{display:flex;align-items:center;justify-content:space-between;gap:8px 16px;flex-wrap:wrap}
.rm-list-summary{display:flex;align-items:center;gap:4px 12px;flex-wrap:wrap;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.rm-list{display:flex;flex-direction:column;gap:2px;margin:0 -8px}
.rm-rule{padding:14px 8px;border:0;border-radius:var(--dsw-radius-xl)}
@media (hover:hover){.rm-rule:hover{background:var(--dsw-alias-interactive-bg-hover)}}
.rm-rule-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.rm-rule-title-wrap{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.rm-rule-title{margin:0;font-size:14px;line-height:20px;font-weight:500;overflow-wrap:anywhere}
.rm-rule-actions{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.rm-instruction{margin:6px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;overflow-wrap:anywhere}
.rm-instruction-clamped{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.rm-instruction-toggle{margin-top:4px;align-self:flex-start}
.rm-btn-link{height:auto;padding:0;border:0;border-radius:0;background:transparent;color:var(--dsw-alias-brand-text);font-size:12px;line-height:18px;font-weight:500;justify-content:flex-start}
.rm-btn-link:hover:not(:disabled){background:transparent;color:var(--dsw-alias-brand-text);text-decoration:underline}
.rm-rule-meta{display:flex;align-items:center;gap:4px 12px;flex-wrap:wrap;margin-top:8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.rm-rule-scope{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin-top:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.rm-scope-label{color:var(--dsw-alias-label-caption)}
.rm-chip{padding:1px 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;overflow-wrap:anywhere}
.rm-badge{display:inline-flex;align-items:center;gap:5px;padding:3px 8px 3px 7px;border-radius:999px;color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 13%,transparent);font-size:10.5px;line-height:1}
.rm-badge::before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor}
.rm-badge-neutral{color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}
.rm-badge-warn{color:var(--dsw-alias-state-warn-label);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent)}
.rm-evidence{display:flex;gap:6px;margin:10px 0 0;padding:8px 10px;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-3);font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.rm-evidence-label{flex:none;color:var(--dsw-alias-label-caption)}
.rm-code-line{margin:8px 0 0;font-size:11.5px;line-height:18px;color:var(--dsw-alias-label-caption);overflow-wrap:anywhere}
.rm-code-line code{font-family:var(--ds-font-family-code);font-size:11px;color:var(--dsw-alias-label-secondary)}
.rm-btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:32px;padding:0 12px;border:1px solid transparent;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:18px;font-weight:500;cursor:pointer;white-space:nowrap;transition:background .15s ease,color .15s ease,border-color .15s ease,transform .12s ease}
.rm-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.rm-btn:active:not(:disabled){transform:scale(.96)}
.rm-btn:disabled{opacity:.5;cursor:default}
.rm-btn-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}
.rm-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover);color:var(--dsw-alias-label-primary-foreground)}
.rm-btn-outline{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 6%,transparent);color:var(--dsw-alias-brand-text)}
.rm-btn-outline:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-text)}
.rm-btn-danger{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 28%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent);color:var(--dsw-alias-state-error-primary)}
.rm-btn-danger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 15%,transparent);color:var(--dsw-alias-state-error-primary)}
.rm-btn:focus-visible,.rm-tab:focus-visible,.rm-input:focus-visible,.rm-select:focus-visible,.rm-textarea:focus-visible,.rm-details summary:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
.rm-form-panel{padding:14px 16px;border:var(--rm-line);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill)}
.rm-knowledge{display:flex;flex-direction:column;gap:10px;padding:14px 16px;border:var(--rm-line);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill)}
.rm-knowledge .rm-form{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rm-knowledge input,.rm-knowledge select{min-width:120px;max-width:240px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:7px 9px;font:inherit}
.rm-form-inline{margin-top:12px;border:0;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-layer-3)}
.rm-form-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}
.rm-form-title{margin:0;font-size:14px;line-height:20px;font-weight:500}
.rm-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 12px}
.rm-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.rm-field-wide{grid-column:1/-1}
.rm-label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);font-weight:500}
.rm-input,.rm-select,.rm-textarea{appearance:none;width:100%;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);padding:7px 9px;font:inherit;font-size:13px;line-height:18px}
.rm-select{appearance:auto}
.rm-textarea{min-height:72px;resize:vertical;font-family:inherit}
.rm-select{color:var(--dsw-alias-label-primary)}
.rm-hint{margin:0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-caption)}
.rm-form-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:12px}
.rm-confirm-text{font-size:11.5px;line-height:18px;color:var(--dsw-alias-label-caption)}
.rm-empty-state{display:flex;flex-direction:column;align-items:center;gap:8px;padding:36px 16px;border:0.5px dashed var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-xl);text-align:center;animation:rm-empty-in .22s ease}
.rm-empty-icon{display:flex;align-items:center;justify-content:center;width:52px;height:52px;border-radius:16px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 13%,transparent);color:var(--dsw-alias-brand-text)}
.rm-empty-title{margin:0;font-size:14px;line-height:20px;font-weight:600}
.rm-empty-text{margin:0;max-width:300px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.rm-skeleton-card{display:flex;flex-direction:column;gap:16px;padding:16px;border:var(--rm-line);border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-card-fill)}
.rm-skeleton-row{display:flex;flex-direction:column;gap:8px}
.rm-skeleton-bar{height:12px;border-radius:6px;background:var(--dsw-alias-bg-skeleton);animation:rm-skeleton 1.6s ease-in-out infinite}
.rm-skeleton-bar-short{width:42%}
.rm-skeleton-bar-mid{width:70%}
.rm-details{padding-top:10px;border-top:var(--rm-line);font-size:12px;color:var(--dsw-alias-label-tertiary)}
.rm-details summary{cursor:pointer;user-select:none;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.rm-notes{display:flex;flex-direction:column;gap:4px;margin-top:8px}
.rm-note{margin:0;font-size:11px;line-height:17px}
@keyframes rm-skeleton{0%,100%{opacity:1}50%{opacity:.45}}
@keyframes rm-empty-in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
@media (max-width:560px){.rm-stats{grid-template-columns:1fr}.rm-stat{border-right:0;border-bottom:var(--rm-line)}.rm-stat:last-child{border-bottom:0}.rm-form-grid{grid-template-columns:1fr}.rm-toolbar-actions{width:100%;justify-content:flex-start}.rm-rule-actions{width:100%}}
@media (pointer:coarse){.rm-input,.rm-select,.rm-textarea{font-size:16px}}
@media (prefers-reduced-motion:reduce){.rm-btn,.rm-tab{transition:none}.rm-empty-state{animation:none}.rm-skeleton-bar{animation:none}}
`

    function errorMessage(failure) {
      return failure instanceof Error ? failure.message : String(failure)
    }

    async function readJson(response) {
      let payload
      try { payload = await response.json() } catch {}
      if (!response.ok) {
        const message = payload && typeof payload.message === 'string'
          ? payload.message
          : `HTTP ${response.status}`
        const code = payload && typeof payload.error === 'string' ? payload.error : ''
        throw new Error(code ? `${code}: ${message}` : message)
      }
      if (payload === undefined) throw new Error('response was not valid JSON')
      return payload
    }

    function splitList(value) {
      return String(value ?? '')
        .split(/[\n,，]+/)
        .map(item => item.trim())
        .filter(item => item.length > 0)
    }

    function clipText(value, max) {
      const text = String(value ?? '')
      return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`
    }

    function formatTime(value) {
      if (typeof value !== 'string' || value.length === 0) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return value
      try {
        return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
      } catch {
        return date.toLocaleString()
      }
    }

    function Stat({ label, value, hint }) {
      return h('div', { className: 'rm-stat' },
        h('div', { className: 'rm-stat-label' }, label),
        h('div', { className: 'rm-stat-value' }, value),
        h('div', { className: 'rm-stat-hint' }, hint),
      )
    }

    function RuleForm({ t, title: formTitle, initial, submitLabel, withEvidence, onSubmit, onCancel, inline = false, busy = false }) {
      const [title, setTitle] = useState(initial?.title ?? '')
      const [instruction, setInstruction] = useState(initial?.instruction ?? '')
      const [evidence, setEvidence] = useState('')
      const [keywords, setKeywords] = useState((initial?.keywords ?? []).join(', '))
      const [paths, setPaths] = useState((initial?.paths ?? []).join(', '))
      const [severity, setSeverity] = useState(initial?.severity ?? 'normal')
      const [mode, setMode] = useState(initial?.mode ?? 'advisory')
      const [checkCommand, setCheckCommand] = useState(initial?.checkCommand ?? '')

      const submit = (event) => {
        event.preventDefault()
        if (busy) return
        const payload = {
          title: title.trim(),
          instruction: instruction.trim(),
          keywords: splitList(keywords),
          paths: splitList(paths),
          severity,
          mode,
          checkCommand: checkCommand.trim(),
        }
        if (withEvidence && evidence.trim().length > 0) payload.evidence = evidence.trim()
        onSubmit(payload)
      }

      return h('form', {
        className: `rm-form-panel${inline ? ' rm-form-inline' : ''}`,
        onSubmit: submit,
      },
        formTitle
          ? h('div', { className: 'rm-form-head' },
            h('h4', { className: 'rm-form-title' }, formTitle),
            h('button', {
              type: 'button',
              className: 'rm-btn',
              disabled: busy,
              onClick: onCancel,
            }, t('cancel')),
          )
          : null,
        h('div', { className: 'rm-form-grid' },
          h('label', { className: 'rm-field rm-field-wide' },
            h('span', { className: 'rm-label' }, t('fieldTitle')),
            h('input', {
              className: 'rm-input',
              disabled: busy,
              value: title,
              placeholder: t('fieldTitlePlaceholder'),
              onChange: event => setTitle(event.target.value),
            }),
          ),
          h('label', { className: 'rm-field rm-field-wide' },
            h('span', { className: 'rm-label' }, t('fieldInstruction')),
            h('textarea', {
              className: 'rm-textarea',
              disabled: busy,
              value: instruction,
              rows: 3,
              placeholder: t('fieldInstructionPlaceholder'),
              onChange: event => setInstruction(event.target.value),
            }),
          ),
          withEvidence
            ? h('label', { className: 'rm-field rm-field-wide' },
              h('span', { className: 'rm-label' }, t('fieldEvidence')),
              h('textarea', {
                className: 'rm-textarea',
              disabled: busy,
                value: evidence,
                rows: 2,
                placeholder: t('fieldEvidencePlaceholder'),
                onChange: event => setEvidence(event.target.value),
              }),
            )
            : null,
          h('label', { className: 'rm-field' },
            h('span', { className: 'rm-label' }, t('fieldKeywords')),
            h('input', {
              className: 'rm-input',
              disabled: busy,
              value: keywords,
              placeholder: t('fieldKeywordsPlaceholder'),
              onChange: event => setKeywords(event.target.value),
            }),
            h('p', { className: 'rm-hint' }, t('keywordsHint')),
          ),
          h('label', { className: 'rm-field' },
            h('span', { className: 'rm-label' }, t('fieldPaths')),
            h('input', {
              className: 'rm-input',
              disabled: busy,
              value: paths,
              placeholder: t('fieldPathsPlaceholder'),
              onChange: event => setPaths(event.target.value),
            }),
            h('p', { className: 'rm-hint' }, t('pathsHint')),
          ),
          h('label', { className: 'rm-field' },
            h('span', { className: 'rm-label' }, t('fieldSeverity')),
            h('select', {
              className: 'rm-select',
              disabled: busy,
              value: severity,
              onChange: event => setSeverity(event.target.value),
            },
              h('option', { value: 'normal' }, t('severityNormal')),
              h('option', { value: 'high' }, t('severityHigh')),
            ),
          ),
          h('label', { className: 'rm-field' },
            h('span', { className: 'rm-label' }, t('fieldMode')),
            h('select', {
              className: 'rm-select',
              disabled: busy,
              value: mode,
              onChange: event => setMode(event.target.value),
            },
              h('option', { value: 'advisory' }, t('modeAdvisory')),
              h('option', { value: 'check' }, t('modeCheck')),
            ),
          ),
          h('label', { className: 'rm-field rm-field-wide' },
            h('span', { className: 'rm-label' }, t('fieldCheckCommand')),
            h('input', {
              className: 'rm-input',
              disabled: busy,
              value: checkCommand,
              placeholder: t('fieldCheckCommandPlaceholder'),
              onChange: event => setCheckCommand(event.target.value),
            }),
          ),
        ),
        h('div', { className: 'rm-form-actions' },
          h('button', {
            type: 'submit',
            className: 'rm-btn rm-btn-primary',
            disabled: busy || title.trim().length === 0 || instruction.trim().length === 0,
          }, submitLabel),
        ),
      )
    }

    function EncodeForm({ t, onSubmit, onCancel, busy = false }) {
      const [ref, setRef] = useState('')
      const submit = (event) => {
        event.preventDefault()
        if (busy || ref.trim().length === 0) return
        onSubmit(ref.trim())
      }
      return h('form', { className: 'rm-form-panel rm-form-inline', onSubmit: submit },
        h('div', { className: 'rm-form-head' },
          h('h4', { className: 'rm-form-title' }, t('markEncoded')),
          h('button', {
            type: 'button',
            className: 'rm-btn',
            disabled: busy,
            onClick: onCancel,
          }, t('cancel')),
        ),
        h('div', { className: 'rm-form-grid' },
          h('label', { className: 'rm-field rm-field-wide' },
            h('span', { className: 'rm-label' }, t('encodeRef')),
            h('input', {
              className: 'rm-input',
              disabled: busy,
              value: ref,
              placeholder: t('encodeRefPlaceholder'),
              onChange: event => setRef(event.target.value),
            }),
          ),
        ),
        h('div', { className: 'rm-form-actions' },
          h('button', {
            type: 'submit',
            className: 'rm-btn rm-btn-primary',
            disabled: busy || ref.trim().length === 0,
          }, t('confirmEncoded')),
        ),
      )
    }

    function RuleCard({
      t,
      rule,
      busy,
      editing,
      encoding,
      confirming,
      onEdit,
      onCancelEdit,
      onSaveEdit,
      onStatus,
      onStartEncode,
      onCancelEncode,
      onEncode,
      onClearEncoded,
      onAskRemove,
      onCancelRemove,
      onRemove,
    }) {
      const [expanded, setExpanded] = useState(false)
      const isAutoCapture = rule.source !== 'manual'
      const instructionIsLong = rule.instruction.length > 160 || rule.instruction.includes('\n')
      const showInstruction = !isAutoCapture || expanded
      const instructionClamped = !expanded && instructionIsLong
      const lastEvidence = rule.evidence.length > 0 ? rule.evidence[rule.evidence.length - 1] : null
      const evidenceRedundant = lastEvidence !== null && (
        rule.instruction.includes(lastEvidence.text) || lastEvidence.text.includes(rule.instruction)
      )
      const showEvidence = lastEvidence !== null && !evidenceRedundant && (rule.source === 'manual' || expanded)
      const sourceSessions = new Set(rule.evidence.map(entry => entry.sessionId).filter(Boolean))
      const actionButtons = []
      const aria = label => `${label} ${rule.title}`
      const removeControls = key => (confirming
        ? [
          h('span', { key: `${key}-hint`, className: 'rm-confirm-text' }, t('removeHint')),
          h('button', {
            key: `${key}-confirm`,
            type: 'button',
            className: 'rm-btn rm-btn-danger',
            disabled: busy,
            'aria-label': aria(t('confirmRemove')),
            onClick: () => onRemove(rule.id),
          }, t('confirmRemove')),
          h('button', {
            key: `${key}-cancel`,
            type: 'button',
            className: 'rm-btn',
            disabled: busy,
            onClick: onCancelRemove,
          }, t('cancel')),
        ]
        : [h('button', {
          key: `${key}-remove`,
          type: 'button',
          className: 'rm-btn rm-btn-danger',
          disabled: busy,
          'aria-label': aria(t('remove')),
          onClick: () => onAskRemove(rule.id),
        }, t('remove'))])

      if (rule.encoded !== null) {
        actionButtons.push(h('button', {
          key: 'unencode',
          type: 'button',
          className: 'rm-btn',
          disabled: busy,
          'aria-label': aria(t('clearEncoded')),
          onClick: () => onClearEncoded(rule.id),
        }, t('clearEncoded')))
        if (rule.status === 'archived') {
          actionButtons.push(
            h('button', {
              key: 'restore-encoded',
              type: 'button',
              className: 'rm-btn',
              disabled: busy,
              'aria-label': aria(t('restore')),
              onClick: () => onStatus(rule.id, 'paused'),
            }, t('restore')),
          )
          actionButtons.push(...removeControls('encoded'))
        } else {
          actionButtons.push(h('button', {
            key: 'archive-encoded',
            type: 'button',
            className: 'rm-btn',
            disabled: busy,
            'aria-label': aria(t('archive')),
            onClick: () => onStatus(rule.id, 'archived'),
          }, t('archive')))
        }
      } else if (rule.status === 'candidate') {
        actionButtons.push(
          h('button', {
            key: 'activate',
            type: 'button',
            className: 'rm-btn rm-btn-primary',
            disabled: busy,
            'aria-label': aria(t('activate')),
            onClick: () => onStatus(rule.id, 'active'),
          }, t('activate')),
          h('button', {
            key: 'archive',
            type: 'button',
            className: 'rm-btn',
            disabled: busy,
            'aria-label': aria(t('archive')),
            onClick: () => onStatus(rule.id, 'archived'),
          }, t('archive')),
        )
      } else if (rule.status === 'active') {
        actionButtons.push(
          h('button', {
            key: 'pause',
            type: 'button',
            className: 'rm-btn',
            disabled: busy,
            'aria-label': aria(t('pause')),
            onClick: () => onStatus(rule.id, 'paused'),
          }, t('pause')),
          h('button', {
            key: 'archive',
            type: 'button',
            className: 'rm-btn',
            disabled: busy,
            'aria-label': aria(t('archive')),
            onClick: () => onStatus(rule.id, 'archived'),
          }, t('archive')),
          h('button', {
            key: 'encode',
            type: 'button',
            className: 'rm-btn rm-btn-outline',
            disabled: busy,
            'aria-label': aria(t('markEncoded')),
            onClick: () => onStartEncode(rule.id),
          }, t('markEncoded')),
        )
      } else if (rule.status === 'paused') {
        actionButtons.push(
          h('button', {
            key: 'activate',
            type: 'button',
            className: 'rm-btn rm-btn-outline',
            disabled: busy,
            'aria-label': aria(t('activate')),
            onClick: () => onStatus(rule.id, 'active'),
          }, t('activate')),
          h('button', {
            key: 'archive',
            type: 'button',
            className: 'rm-btn',
            disabled: busy,
            'aria-label': aria(t('archive')),
            onClick: () => onStatus(rule.id, 'archived'),
          }, t('archive')),
        )
      } else if (rule.status === 'archived') {
        actionButtons.push(
          h('button', {
            key: 'restore',
            type: 'button',
            className: 'rm-btn',
            disabled: busy,
            'aria-label': aria(t('restore')),
            onClick: () => onStatus(rule.id, 'paused'),
          }, t('restore')),
        )
        actionButtons.push(...removeControls('archived'))
      }

      const statusClass = rule.status === 'active'
        ? 'rm-badge'
        : 'rm-badge rm-badge-neutral'
      const statusLabel = t(STATUS_KEYS[rule.status] ?? 'statusCandidate')

      return h('div', { className: 'rm-rule' },
        h('div', { className: 'rm-rule-head' },
          h('div', { className: 'rm-rule-title-wrap' },
            h('h4', { className: 'rm-rule-title' }, rule.title),
            h('span', { className: statusClass }, statusLabel),
            h('span', { className: rule.severity === 'high' ? 'rm-badge rm-badge-warn' : 'rm-badge rm-badge-neutral' },
              t(SEVERITY_KEYS[rule.severity] ?? 'severityNormal')),
            rule.encoded !== null
              ? h('span', { className: 'rm-badge' }, t('retiredBadge'))
              : null,
            rule.needsEscalation
              ? h('span', { className: 'rm-badge rm-badge-warn' }, t('needsEscalation'))
              : null,
          ),
          h('div', { className: 'rm-rule-actions' },
            h('button', {
              type: 'button',
              className: 'rm-btn',
              disabled: busy || editing,
              'aria-label': aria(t('edit')),
              onClick: () => onEdit(rule.id),
            }, t('edit')),
            ...actionButtons,
          ),
        ),
        showInstruction
          ? h('p', {
            className: `rm-instruction${instructionClamped ? ' rm-instruction-clamped' : ''}`,
          }, rule.instruction)
          : null,
        !isAutoCapture && instructionIsLong
          ? h('button', {
            type: 'button',
            className: 'rm-btn rm-btn-link rm-instruction-toggle',
            onClick: () => setExpanded(current => !current),
          }, t(expanded ? 'collapse' : 'expand'))
          : null,
        isAutoCapture
          ? h('button', {
            type: 'button',
            className: 'rm-btn rm-btn-link rm-instruction-toggle',
            onClick: () => setExpanded(current => !current),
          }, t(expanded ? 'collapse' : 'viewOriginal'))
          : null,
        h('div', { className: 'rm-rule-meta' },
          h('span', { className: 'rm-chip' }, t(MODE_KEYS[rule.mode] ?? 'modeAdvisory')),
          h('span', { className: 'rm-chip' }, t(SOURCE_KEYS[rule.source] ?? 'sourceManual')),
          rule.keywords.length === 0 && rule.paths.length === 0
            ? h('span', { className: 'rm-chip' }, t('generalRule'))
            : null,
          h('span', null, t('occurrences', { count: String(rule.occurrences) })),
          h('span', null, t('evidenceCount', { count: String(rule.evidence.length) })),
          h('span', null, t('lastSeen', { time: formatTime(rule.lastSeenAt) })),
          sourceSessions.size > 0
            ? h('span', null, t('sessionCount', { count: String(sourceSessions.size) }))
            : null,
          h('span', null, t('hitCount', { count: String(rule.hits) })),
          h('span', null, rule.lastHitAt
            ? t('lastHit', { time: formatTime(rule.lastHitAt) })
            : t('neverHit')),
          rule.feedback.applicable > 0 || rule.feedback.notApplicable > 0
            ? h('span', null, t('feedbackSummary', {
              applicable: String(rule.feedback.applicable),
              notApplicable: String(rule.feedback.notApplicable),
            }))
            : null,
        ),
        rule.keywords.length > 0 || rule.paths.length > 0
          ? h('div', { className: 'rm-rule-scope' },
            rule.keywords.length > 0
              ? h(React.Fragment, null,
                h('span', { className: 'rm-scope-label' }, t('scopeKeywords')),
                ...rule.keywords.map(keyword => h('span', { key: `k-${keyword}`, className: 'rm-chip' }, keyword)),
              )
              : null,
            rule.paths.length > 0
              ? h(React.Fragment, null,
                h('span', { className: 'rm-scope-label' }, t('scopePaths')),
                ...rule.paths.map(path => h('span', { key: `p-${path}`, className: 'rm-chip' }, path)),
              )
              : null,
          )
          : null,
        showEvidence
          ? h('div', { className: 'rm-evidence', title: lastEvidence.text },
            h('span', { className: 'rm-evidence-label' }, t('latestEvidence')),
            h('span', null, clipText(lastEvidence.text, 360)),
          )
          : null,
        rule.checkCommand.length > 0
          ? h('p', { className: 'rm-code-line' }, h('code', null, rule.checkCommand))
          : null,
        rule.encoded !== null
          ? h('p', { className: 'rm-code-line' },
            t('encodedRef'),
            ' ',
            h('code', null, rule.encoded.ref),
          )
          : null,
        editing
          ? h(RuleForm, {
            key: `edit-${rule.id}`,
            t,
            title: t('editTitle'),
            initial: rule,
            submitLabel: t('save'),
            withEvidence: false,
            onSubmit: payload => onSaveEdit(rule.id, payload),
            onCancel: onCancelEdit,
            inline: true,
            busy,
          })
          : null,
        encoding
          ? h(EncodeForm, {
            key: `encode-${rule.id}`,
            t,
            onSubmit: ref => onEncode(rule.id, ref),
            onCancel: onCancelEncode,
            busy,
          })
          : null,
      )
    }

    function RuleMemoryPage({ t }) {
      const [state, setState] = useState(null)
      const [loadError, setLoadError] = useState('')
      const [actionError, setActionError] = useState('')
      const [busy, setBusy] = useState('')
      const [showNew, setShowNew] = useState(false)
      const [filter, setFilter] = useState('all')
      const [editing, setEditing] = useState(null)
      const [encoding, setEncoding] = useState(null)
      const [confirming, setConfirming] = useState(null)
      const mountedRef = useRef(true)
      const seqRef = useRef(0)
      const alertRef = useRef(null)

      useEffect(() => {
        mountedRef.current = true
        return () => { mountedRef.current = false }
      }, [])

      const load = useCallback(async () => {
        const seq = ++seqRef.current
        try {
          const response = await fetch(STATE_URL, {
            headers: { accept: 'application/json' },
            credentials: 'same-origin',
            cache: 'no-store',
          })
          const next = await readJson(response)
          if (!mountedRef.current || seq !== seqRef.current) return
          setState(next)
          setLoadError('')
        } catch (failure) {
          if (!mountedRef.current || seq !== seqRef.current) return
          setLoadError(errorMessage(failure))
        }
      }, [])

      const runMutation = useCallback(async (url, method, body, busyKey) => {
        const seq = ++seqRef.current
        setBusy(busyKey)
        setActionError('')
        try {
          const headers = { accept: 'application/json' }
          const init = { method, headers, credentials: 'same-origin' }
          if (body !== undefined) {
            headers['content-type'] = 'application/json'
            init.body = JSON.stringify(body)
          }
          const response = await fetch(url, init)
          const next = await readJson(response)
          if (!mountedRef.current || seq !== seqRef.current) return false
          setState(next)
          setLoadError('')
          return true
        } catch (failure) {
          if (mountedRef.current && seq === seqRef.current) setActionError(errorMessage(failure))
          return false
        } finally {
          if (mountedRef.current && seq === seqRef.current) setBusy('')
        }
      }, [])

      useEffect(() => {
        void load()
      }, [load])

      useEffect(() => {
        if (busy !== '' || showNew || editing !== null || encoding !== null || confirming !== null) {
          return undefined
        }
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.hidden) return
          void load()
        }, POLL_MS)
        return () => clearInterval(timer)
      }, [busy, load, showNew, editing, encoding, confirming])

      useEffect(() => {
        if (confirming === null) return undefined
        const timer = setTimeout(() => setConfirming(null), 6_000)
        return () => clearTimeout(timer)
      }, [confirming])

      useEffect(() => {
        if (actionError === '') return
        const alert = alertRef.current
        if (!alert) return
        alert.scrollIntoView?.({ block: 'nearest' })
        alert.focus?.()
      }, [actionError])

      const refresh = () => {
        if (busy !== '') return
        void load()
      }

      const createRule = async (payload) => {
        if (busy !== '') return
        const ok = await runMutation(RULES_URL, 'POST', payload, 'create')
        if (ok) {
          setShowNew(false)
          setFilter('candidate')
        }
      }

      const submitConcept = async event => {
        event.preventDefault()
        const form = event.currentTarget
        const ok = await runMutation('/rule-memory/concepts', 'POST', {
          label: form.elements.label.value,
          aliases: form.elements.aliases.value.split(',').map(value => value.trim()).filter(Boolean),
        }, 'concept')
        if (ok) form.reset()
      }

      const submitRelation = event => {
        event.preventDefault()
        const form = event.currentTarget
        void runMutation('/rule-memory/relations', 'POST', {
          from: form.elements.from.value,
          type: form.elements.type.value,
          to: form.elements.to.value,
        }, 'relation')
      }

      const mergeConcepts = event => {
        event.preventDefault()
        const form = event.currentTarget
        void runMutation('/rule-memory/concepts/merge', 'POST', {
          sourceId: form.elements.source.value,
          targetId: form.elements.target.value,
        }, 'merge')
      }

      const saveEdit = async (id, payload) => {
        if (busy !== '') return
        const ok = await runMutation(`${RULES_URL}/${encodeURIComponent(id)}`, 'POST', payload, `edit:${id}`)
        if (ok) setEditing(null)
      }

      const setRuleStatus = (id, status) => {
        if (busy !== '') return
        setConfirming(null)
        setEncoding(null)
        void runMutation(
          `${RULES_URL}/${encodeURIComponent(id)}/status`,
          'POST',
          { status },
          `status:${id}`,
        )
      }

      const encodeRule = async (id, ref) => {
        if (busy !== '') return
        const ok = await runMutation(
          `${RULES_URL}/${encodeURIComponent(id)}/encoded`,
          'POST',
          { ref },
          `encode:${id}`,
        )
        if (ok) setEncoding(null)
      }

      const clearEncoded = (id) => {
        if (busy !== '') return
        void runMutation(
          `${RULES_URL}/${encodeURIComponent(id)}/encoded`,
          'POST',
          { ref: null },
          `unencode:${id}`,
        )
      }

      const removeRule = (id) => {
        if (busy !== '') return
        setConfirming(null)
        void runMutation(`${RULES_URL}/${encodeURIComponent(id)}`, 'DELETE', undefined, `delete:${id}`)
      }

      const toolbar = h('div', { className: 'rm-toolbar' },
        h('div', { className: 'rm-toolbar-copy' },
          h('h3', { className: 'rm-toolbar-title' }, t('sectionTitle')),
          h('p', { className: 'rm-toolbar-hint' }, t('subtitle')),
        ),
        h('div', { className: 'rm-toolbar-actions' },
          busy === '' ? h('span', { className: 'rm-poll' }, t('autoRefresh')) : null,
          h('button', {
            type: 'button',
            className: 'rm-btn',
            disabled: busy !== '',
            onClick: refresh,
          }, t('refresh')),
          showNew
            ? null
            : h('button', {
              type: 'button',
              className: 'rm-btn rm-btn-primary',
              disabled: busy !== '',
              onClick: () => setShowNew(true),
            }, t('newCandidate')),
        ),
      )

      const newCandidateForm = showNew
        ? h(RuleForm, {
          key: 'new-candidate',
          t,
          title: t('newCandidate'),
          initial: null,
          submitLabel: t('createCandidate'),
          withEvidence: true,
          onSubmit: createRule,
          onCancel: () => setShowNew(false),
          busy: busy !== '',
        })
        : null

      if (state === null) {
        return h('div', { className: 'rm-root' },
          h('style', { key: 'style' }, CSS),
          toolbar,
          newCandidateForm,
          loadError !== ''
            ? h('div', { className: 'rm-alert rm-alert-error', role: 'alert' },
              h('span', null, t('loadFailed', { message: loadError })),
              h('button', {
                type: 'button',
                className: 'rm-btn rm-btn-outline',
                disabled: busy !== '',
                onClick: refresh,
              }, t('retry')),
            )
            : h('div', { className: 'rm-skeleton-card', role: 'status', 'aria-label': t('loading') },
              [0, 1, 2].map(index => h('div', {
                key: `skeleton-${index}`,
                className: 'rm-skeleton-row',
                'aria-hidden': 'true',
              },
                h('div', { className: 'rm-skeleton-bar rm-skeleton-bar-short' }),
                h('div', { className: 'rm-skeleton-bar rm-skeleton-bar-mid' }),
              )),
            ),
        )
      }

      const rules = state.rules
      const candidates = rules.filter(rule => rule.status === 'candidate' && rule.encoded === null)
      const active = rules.filter(rule => rule.status === 'active' && rule.encoded === null)
      const encoded = rules.filter(rule => rule.encoded !== null)
      const paused = rules.filter(rule => rule.status === 'paused' && rule.encoded === null)
      const archived = rules.filter(rule => rule.status === 'archived' && rule.encoded === null)
      const groups = { all: rules, candidate: candidates, active, encoded, paused, archived }
      const handlers = {
        onEdit: id => setEditing(current => current === id ? null : id),
        onCancelEdit: () => setEditing(null),
        onSaveEdit: saveEdit,
        onStatus: setRuleStatus,
        onStartEncode: id => setEncoding(current => current === id ? null : id),
        onCancelEncode: () => setEncoding(null),
        onEncode: encodeRule,
        onClearEncoded: clearEncoded,
        onAskRemove: id => setConfirming(id),
        onCancelRemove: () => setConfirming(null),
        onRemove: removeRule,
      }
      const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0)
      const candidateOccurrences = sum(candidates, rule => rule.occurrences)
      const activeHits = sum(active, rule => rule.hits)
      const encodedEvidence = sum(encoded, rule => rule.evidence.length)
      const tabs = [
        { id: 'all', label: t('tabAll'), count: rules.length },
        { id: 'candidate', label: t('candidatesHeading'), count: candidates.length },
        { id: 'active', label: t('activeHeading'), count: active.length },
        { id: 'encoded', label: t('encodedHeading'), count: encoded.length },
        { id: 'paused', label: t('pausedHeading'), count: paused.length },
        { id: 'archived', label: t('archivedHeading'), count: archived.length },
      ]
      const visibleRules = sortRules(groups[filter] ?? [])
      const concepts = state.concepts ?? []
      const relations = state.relations ?? []
      const conflicts = state.conceptConflicts ?? []
      const conceptNames = new Map(concepts.map(concept => [concept.id, concept.label]))
      const conceptSection = h('section', { className: 'rm-knowledge', 'aria-labelledby': 'rm-knowledge-title' },
        h('h3', { id: 'rm-knowledge-title', className: 'rm-toolbar-title' }, t('knowledgeTitle')),
        h('p', { className: 'rm-note' }, t('knowledgeHint')),
        conflicts.length > 0
          ? h('div', { className: 'rm-alert rm-alert-error', role: 'status' },
            h('strong', null, t('conflictsTitle')),
            conflicts.map((conflict, index) => h('div', { key: `${conflict.type}-${index}` },
              conflict.type === 'duplicate-term'
                ? `${conflict.term}: ${conflict.ids.map(id => conceptNames.get(id) ?? id).join(' / ')}`
                : `is-a cycle: ${conflict.ids.join(', ')}`,
            )),
          )
          : h('p', { className: 'rm-note' }, t('noConflict')),
        h('form', { className: 'rm-form', onSubmit: submitConcept },
          h('label', { className: 'rm-field' }, h('span', null, t('conceptLabel')), h('input', { name: 'label', required: true, maxLength: 200 })),
          h('label', { className: 'rm-field' }, h('span', null, t('conceptAliases')), h('input', { name: 'aliases', maxLength: 2000 })),
          h('button', { className: 'rm-btn rm-btn-primary', type: 'submit', disabled: busy !== '' }, t('addConcept')),
        ),
        concepts.length === 0
          ? h('p', { className: 'rm-note' }, t('noConcepts'))
          : h('div', { className: 'rm-list' }, concepts.map(concept => h('div', { className: 'rm-rule', key: concept.id },
            h('strong', null, concept.label),
            concept.aliases.length > 0 ? h('span', { className: 'rm-note' }, ` · ${concept.aliases.join(', ')}`) : null,
            h('span', { className: 'rm-badge rm-badge-neutral' }, concept.status),
            concept.status !== 'active' ? h('button', { className: 'rm-btn', type: 'button', disabled: busy !== '', onClick: () => void runMutation(`/rule-memory/concepts/${encodeURIComponent(concept.id)}/status`, 'POST', { status: 'active' }, `concept:${concept.id}`) }, t('activeKnowledge')) : null,
            concept.status !== 'archived' ? h('button', { className: 'rm-btn', type: 'button', disabled: busy !== '', onClick: () => void runMutation(`/rule-memory/concepts/${encodeURIComponent(concept.id)}/status`, 'POST', { status: 'archived' }, `concept:${concept.id}`) }, t('archiveKnowledge')) : null,
          ))),
        concepts.length >= 2 ? h('form', { className: 'rm-form', onSubmit: mergeConcepts },
          h('select', { name: 'source', required: true }, concepts.map(item => h('option', { key: `source-${item.id}`, value: item.id }, item.label))),
          h('span', null, '→'),
          h('select', { name: 'target', required: true }, concepts.map(item => h('option', { key: `target-${item.id}`, value: item.id }, item.label))),
          h('button', { className: 'rm-btn', type: 'submit', disabled: busy !== '' }, t('mergeConcepts')),
        ) : null,
        concepts.length >= 2 ? h('form', { className: 'rm-form', onSubmit: submitRelation },
          h('select', { name: 'from', 'aria-label': t('relationFrom') }, concepts.map(item => h('option', { key: `from-${item.id}`, value: item.id }, item.label))),
          h('input', { name: 'type', required: true, defaultValue: 'is-a', 'aria-label': t('relationType') }),
          h('select', { name: 'to', 'aria-label': t('relationTo') }, concepts.map(item => h('option', { key: `to-${item.id}`, value: item.id }, item.label))),
          h('button', { className: 'rm-btn', type: 'submit', disabled: busy !== '' }, t('addRelation')),
        ) : null,
        relations.map(relation => h('div', { className: 'rm-rule', key: relation.id },
          `${conceptNames.get(relation.from) ?? relation.from} —${relation.type}→ ${conceptNames.get(relation.to) ?? relation.to}`,
          h('span', { className: 'rm-badge rm-badge-neutral' }, relation.status),
          relation.status !== 'active' ? h('button', { className: 'rm-btn', type: 'button', disabled: busy !== '', onClick: () => void runMutation(`/rule-memory/relations/${encodeURIComponent(relation.id)}/status`, 'POST', { status: 'active' }, `relation:${relation.id}`) }, t('activeKnowledge')) : null,
          relation.status !== 'archived' ? h('button', { className: 'rm-btn', type: 'button', disabled: busy !== '', onClick: () => void runMutation(`/rule-memory/relations/${encodeURIComponent(relation.id)}/status`, 'POST', { status: 'archived' }, `relation:${relation.id}`) }, t('archiveKnowledge')) : null,
        )),
      )
      const visibleSessions = new Set(
        visibleRules.flatMap(rule => rule.evidence.map(entry => entry.sessionId).filter(Boolean)),
      )
      const visibleOccurrences = sum(visibleRules, rule => rule.occurrences)
      const latestSeenAt = visibleRules
        .map(rule => rule.lastSeenAt)
        .filter(Boolean)
        .sort()
        .at(-1) ?? null
      const tabNotes = {
        all: t('allNote'),
        candidate: t('candidatesNote'),
        active: t('activeNote'),
        encoded: t('encodedNote'),
        paused: t('pausedNote'),
        archived: t('archivedNote'),
      }
      const hasRules = rules.length > 0
      const emptyState = visibleRules.length === 0
        ? h('div', { className: 'rm-empty-state', role: 'status', 'aria-live': 'polite' },
          h('div', { className: 'rm-empty-icon' }, h(EmptyStateIcon)),
          h('h3', { className: 'rm-empty-title' }, hasRules ? t('emptyFilterTitle') : t('emptyTitle')),
          h('p', { className: 'rm-empty-text' }, hasRules ? t('emptyFilterText') : t('emptyText')),
          h('button', {
            type: 'button',
            className: hasRules ? 'rm-btn rm-btn-outline' : 'rm-btn rm-btn-primary',
            disabled: busy !== '',
            onClick: hasRules ? () => setFilter('all') : () => setShowNew(true),
          }, hasRules ? t('clearFilter') : t('newCandidate')),
        )
        : null

      return h('div', { className: 'rm-root' },
        h('style', { key: 'style' }, CSS),
        toolbar,
        newCandidateForm,
        loadError !== ''
          ? h('div', { className: 'rm-alert rm-alert-error', role: 'alert' },
            h('span', null, t('loadFailed', { message: loadError })),
            h('button', {
              type: 'button',
              className: 'rm-btn',
              disabled: busy !== '',
              onClick: refresh,
            }, t('retry')),
          )
          : null,
        actionError !== ''
          ? h('div', {
            ref: alertRef,
            tabIndex: -1,
            className: 'rm-alert rm-alert-error',
            role: 'alert',
          },
            h('span', null, t('operationFailed', { message: actionError })),
          )
          : null,
        state.error
          ? h('div', { className: 'rm-alert rm-alert-error', role: 'alert' },
            h('span', null, t('stateError', { message: state.error })),
          )
          : null,
        h('div', { className: 'rm-stats' },
          h(Stat, {
            label: t('statCandidates'),
            value: String(candidates.length),
            hint: t('statCandidatesHint', { occurrences: String(candidateOccurrences) }),
          }),
          h(Stat, {
            label: t('statActive'),
            value: String(active.length),
            hint: t('statActiveHint', { hits: String(activeHits) }),
          }),
          h(Stat, {
            label: t('statEncoded'),
            value: String(encoded.length),
            hint: t('statEncodedHint', { evidence: String(encodedEvidence) }),
          }),
        ),
        conceptSection,
        h('div', { className: 'rm-tabs', role: 'tablist', 'aria-label': t('sectionTitle') },
          tabs.map(tab => h('button', {
            key: tab.id,
            id: `rm-tab-${tab.id}`,
            type: 'button',
            role: 'tab',
            'aria-selected': filter === tab.id,
            'aria-controls': 'rm-rule-panel',
            tabIndex: filter === tab.id ? 0 : -1,
            className: `rm-tab${filter === tab.id ? ' rm-tab-active' : ''}`,
            onClick: () => setFilter(tab.id),
            onKeyDown: event => {
              if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
              event.preventDefault()
              const current = tabs.findIndex(item => item.id === filter)
              const direction = event.key === 'ArrowRight' ? 1 : -1
              const nextIndex = (current + direction + tabs.length) % tabs.length
              const buttons = event.currentTarget.parentElement?.querySelectorAll('[role="tab"]')
              setFilter(tabs[nextIndex].id)
              buttons?.[nextIndex]?.focus?.()
            },
          },
            h('span', null, tab.label),
            h('span', { className: 'rm-tab-count' }, String(tab.count)),
          )),
        ),
        h('div', { className: 'rm-list-head' },
          h('p', { className: 'rm-tab-note' }, tabNotes[filter] ?? ''),
          visibleRules.length > 0
            ? h('div', { className: 'rm-list-summary' },
              h('span', null, t('summaryCount', { count: String(visibleRules.length) })),
              h('span', null, t('summarySessions', { count: String(visibleSessions.size) })),
              h('span', null, t('summaryOccurrences', { count: String(visibleOccurrences) })),
              latestSeenAt
                ? h('span', null, t('summaryLatest', { time: formatTime(latestSeenAt) }))
                : null,
            )
            : null,
        ),
        h('div', {
          id: 'rm-rule-panel',
          role: 'tabpanel',
          'aria-labelledby': `rm-tab-${filter}`,
        },
          emptyState ?? h('div', { className: 'rm-list' },
            visibleRules.map(rule => h(RuleCard, {
              key: rule.id,
              t,
              rule,
              busy: busy !== '',
              editing: editing === rule.id,
              encoding: encoding === rule.id,
              confirming: confirming === rule.id,
              ...handlers,
            })),
          ),
        ),
        h('details', { className: 'rm-details' },
          h('summary', null, t('detailsTitle')),
          h('div', { className: 'rm-notes' },
            h('p', { className: 'rm-note' }, t('scopeNote')),
            h('p', { className: 'rm-note' }, t('advisoryNote')),
            state.persistent === false
              ? h('p', { className: 'rm-note' }, t('memoryOnly'))
              : h('p', { className: 'rm-note' }, t('storageNote')),
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { zh: ZH, en: EN }),
          'dsh-rule-memory: locale dictionaries',
        )
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: 'dsh-rule-memory',
          locale: NS,
        }, RuleMemoryPage))
      },
    }
  },
})
