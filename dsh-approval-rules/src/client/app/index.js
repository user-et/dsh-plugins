// Source for the generated DSH client.js entrypoint.
window.__ModuleLoader__.load({
  id: 'dsh-approval-rules',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'approvalRules'
    const STATE_URL = '/approval-rules/state'
    const RULES_URL = '/approval-rules/rules'
    const CANDIDATES_URL = '/approval-rules/candidates'
    const PROMOTIONS_URL = '/approval-rules/promotions'
    const PROMOTED_URL = '/approval-rules/promoted'
    const POLL_MS = 3_000

    const ZH = {
      title: '自动放行规则',
      subtitle: '命中的审批请求由规则直接批准，其余请求仍交回人工。',
      autoRefresh: '每 3 秒自动更新',
      refresh: '刷新',
      loading: '正在加载规则…',
      loadFailed: '无法读取审批规则：{message}',
      operationFailed: '操作失败：{message}',
      retry: '重试',
      statEnabled: '已生效规则',
      statEnabledHint: '内置 {builtin} · 已归纳 {promoted}',
      statHits: '自动放行次数',
      statHitsHint: '累计命中规则次数',
      statLast: '最近命中',
      statLastHint: '最近一条自动放行记录',
      statLastHintEmpty: '尚无命中',
      rulesHeading: '规则',
      rulesNote: '修改立即生效',
      noRules: '没有可用的规则模板。',
      addRule: '添加',
      notAdded: '未添加',
      enabled: '已启用',
      disabled: '已停用',
      hits: '命中 {count} 次',
      lastHit: '最近 {time}',
      neverHit: '尚无命中',
      removeRule: '移除',
      confirmRemove: '确认移除',
      cancel: '取消',
      removeHint: '移除后不再自动放行，历史统计保留。',
      activityHeading: '最近自动放行',
      activityNote: '最近 {count} 条，最新在前',
      colTime: '时间',
      colRule: '规则',
      colCall: '调用',
      colResult: '结果',
      allowed: '已放行',
      emptyActivity: '还没有自动放行记录。命中后会显示在这里。',
      scopeNote: '只影响审批，不改变沙箱或权限模式；使用 Auto 权限 preset 的会话会完全交给 Auto review；审批策略为 never 时仍会直接拒绝。',
      storageNote: '规则、命中统计和放行记录保存在 {path}。',
      storagePathFallback: '当前 profile 的 DSH storages 目录',
      memoryOnly: '当前没有 profile 存储目录，规则与统计只保存在内存中，重启后会恢复默认。',
      stateError: '规则存储有异常：{message}',
      promotedHeading: '已归纳规则',
      builtinHeading: '内置模板',
      groupedTag: '已归纳',
      recommendationTitle: '推荐归纳为 {action} 规则',
      recommendationBody: '这组 {enabled}/{count} 条同类候选已启用（共出现 {seen} 次，已自动放行 {hits} 次），已达到 80% 启用门槛。归纳后，未来所有 {tool} 的 {action} 调用都会自动放行；组内候选（含未启用的）会归档并从下面隐藏。',
      recommendationButton: '归纳并启用',
      promotionConfirmHint: '确认后新增一条 {action} 规则并归档组内所有候选（含未启用项）；该动作的任意参数都会自动放行。',
      confirmGroup: '确认归纳',
      archivedCandidates: '已归档 {count} 条候选',
      allCandidatesArchived: '所有已观察到的候选都已归档（{count} 条）。',
      candidatesHeading: '高频审核请求',
      candidatesNote: '自动发现 · 仅 plugin_manager · 默认关闭 · 按出现次数排序',
      emptyCandidates: '还没有观察到需要人工审批的 plugin_manager 写操作；出现后会按次数自动列在这里。',
      seen: '遇到 {count} 次',
      lastSeen: '最近 {time}',
      argsLabel: '参数',
      noExtraArgs: '无额外参数',
      highRiskHint: '高风险：启用后，参数完全相同的调用会自动放行。',
      confirmEnable: '确认启用',
      'risk.low': '低风险',
      'risk.medium': '中风险',
      'risk.high': '高风险',
      'action.list_plugins': '列出已安装插件',
      'action.list_bundles': '列出插件包',
      'action.list_version_exemptions': '列出版本豁免',
      'action.set_plugin': '启停插件行',
      'action.set_bundle': '启停插件包',
      'action.install_bundle': '安装插件包',
      'action.remove_bundle': '卸载插件包',
      'action.set_version_exemption': '设置版本豁免',
      'actionDesc.list_plugins': '只读查询当前 profile 中已安装的插件，不改变启用状态。',
      'actionDesc.list_bundles': '只读查询插件包及其行，不安装、移除或切换插件。',
      'actionDesc.list_version_exemptions': '只读查询当前 profile 的 DSH 版本豁免记录。',
      'actionDesc.set_plugin': '启用或停用某个插件行的 Host 代码；profile 变更会持久保存。',
      'actionDesc.set_bundle': '在 profile 中启用或停用某个插件 bundle；配置会持久保存。',
      'actionDesc.install_bundle': '安装或升级插件包；会运行包管理器，并可能执行已批准的构建脚本。',
      'actionDesc.remove_bundle': '从 profile 卸载已安装的插件包；依赖它的插件可能受影响。',
      'actionDesc.set_version_exemption': '允许或撤销某个包版本的 DSH 兼容性豁免；可能引发崩溃或数据丢失。',
      'rule.plugin_manager.list_plugins': '列出已安装插件',
      'rule.plugin_manager.list_bundles': '列出插件包',
      'rule.plugin_manager.list_version_exemptions': '列出版本豁免',
      'ruleDesc.plugin_manager.list_plugins': '只读查询当前 profile 中已安装的插件，不改变启用状态。',
      'ruleDesc.plugin_manager.list_bundles': '只读查询插件包及其行，不安装、移除或切换插件。',
      'ruleDesc.plugin_manager.list_version_exemptions': '只读查询当前 profile 的 DSH 版本豁免记录。',
    }

    const EN = {
      title: 'Auto-approval rules',
      subtitle: 'Matching approval requests are granted directly by a rule; everything else still asks a person.',
      autoRefresh: 'Updates every 3s',
      refresh: 'Refresh',
      loading: 'Loading rules…',
      loadFailed: 'Could not read approval rules: {message}',
      operationFailed: 'Operation failed: {message}',
      retry: 'Retry',
      statEnabled: 'Active rules',
      statEnabledHint: 'Built-in {builtin} · grouped {promoted}',
      statHits: 'Auto-approved calls',
      statHitsHint: 'Total hits across rules',
      statLast: 'Latest hit',
      statLastHint: 'Most recent auto-approval',
      statLastHintEmpty: 'No hits yet',
      rulesHeading: 'Rules',
      rulesNote: 'Changes apply immediately',
      noRules: 'No rule templates are available.',
      addRule: 'Add',
      notAdded: 'Not added',
      enabled: 'Enabled',
      disabled: 'Disabled',
      hits: '{count} hits',
      lastHit: 'Last {time}',
      neverHit: 'No hits yet',
      removeRule: 'Remove',
      confirmRemove: 'Confirm remove',
      cancel: 'Cancel',
      removeHint: 'Removing stops auto-approval but keeps the history.',
      activityHeading: 'Recent auto-approvals',
      activityNote: '{count} most recent, newest first',
      colTime: 'Time',
      colRule: 'Rule',
      colCall: 'Call',
      colResult: 'Result',
      allowed: 'Allowed',
      emptyActivity: 'No auto-approvals yet. Hits will appear here.',
      scopeNote: 'Approval only: sandbox and permission modes are unchanged. Sessions on the Auto permission preset are left entirely to Auto review; sessions with the never policy still reject directly.',
      storageNote: 'Rules, hit counts, and approvals are stored at {path}.',
      storagePathFallback: 'this profile’s DSH storages directory',
      memoryOnly: 'No profile storage directory was found; rules and statistics live in memory and reset to defaults after restart.',
      stateError: 'Approval rule storage reported an error: {message}',
      promotedHeading: 'Grouped rules',
      builtinHeading: 'Built-in templates',
      groupedTag: 'Grouped',
      recommendationTitle: 'Recommended: group into a {action} rule',
      recommendationBody: '{enabled}/{count} matching candidates are enabled ({seen} sightings, {hits} auto-approvals), meeting the 80% enabled threshold. Grouping will auto-approve future {tool} {action} calls with any arguments; all candidates in the group, including disabled ones, will be archived and hidden below.',
      recommendationButton: 'Group and enable',
      promotionConfirmHint: 'Confirm to add one {action} rule and archive every candidate in the group, including disabled ones; any arguments of that action will be auto-approved.',
      confirmGroup: 'Confirm grouping',
      archivedCandidates: '{count} candidates archived',
      allCandidatesArchived: 'All observed candidates are archived ({count}).',
      candidatesHeading: 'Frequent approval requests',
      candidatesNote: 'Discovered automatically · plugin_manager only · off by default · sorted by frequency',
      emptyCandidates: 'No manual plugin_manager write requests have been observed yet; they will appear here automatically.',
      seen: 'Seen {count} times',
      lastSeen: 'Last {time}',
      argsLabel: 'Arguments',
      noExtraArgs: 'no extra arguments',
      highRiskHint: 'High risk: once enabled, calls with identical arguments will be auto-approved.',
      confirmEnable: 'Confirm enable',
      'risk.low': 'Low risk',
      'risk.medium': 'Medium risk',
      'risk.high': 'High risk',
      'action.list_plugins': 'List installed plugins',
      'action.list_bundles': 'List plugin bundles',
      'action.list_version_exemptions': 'List version exemptions',
      'action.set_plugin': 'Enable or disable a plugin row',
      'action.set_bundle': 'Enable or disable a plugin bundle',
      'action.install_bundle': 'Install a plugin bundle',
      'action.remove_bundle': 'Remove a plugin bundle',
      'action.set_version_exemption': 'Set a version exemption',
      'actionDesc.list_plugins': 'Read-only query of the plugins installed in this profile; it does not change enabled state.',
      'actionDesc.list_bundles': 'Read-only query of plugin bundles and their rows; it does not install, remove, or toggle plugins.',
      'actionDesc.list_version_exemptions': 'Read-only query of DSH version exemptions in this profile.',
      'actionDesc.set_plugin': 'Starts or stops the Host code of one plugin row; the profile change persists.',
      'actionDesc.set_bundle': 'Switches a plugin bundle on or off in the profile; the change persists.',
      'actionDesc.install_bundle': 'Installs or upgrades a bundle; this runs the package manager and may execute approved build scripts.',
      'actionDesc.remove_bundle': 'Removes an installed bundle from the profile; plugins that depend on it may be affected.',
      'actionDesc.set_version_exemption': 'Allows or revokes a DSH compatibility exemption for one package version; crashes or data loss are possible.',
      'rule.plugin_manager.list_plugins': 'List installed plugins',
      'rule.plugin_manager.list_bundles': 'List plugin bundles',
      'rule.plugin_manager.list_version_exemptions': 'List version exemptions',
      'ruleDesc.plugin_manager.list_plugins': 'Read-only query of the plugins installed in this profile; it does not change enabled state.',
      'ruleDesc.plugin_manager.list_bundles': 'Read-only query of plugin bundles and their rows; it does not install, remove, or toggle plugins.',
      'ruleDesc.plugin_manager.list_version_exemptions': 'Read-only query of DSH version exemptions in this profile.',
    }

    const CSS = `
.ar-root{display:flex;flex-direction:column;gap:14px;width:100%;color:var(--dsw-alias-label-primary);font-size:12px;line-height:1.5}
.ar-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.ar-title{margin:0;font-size:14px;font-weight:600;letter-spacing:.01em}
.ar-subtitle{margin:4px 0 0;font-size:12px;color:var(--dsw-alias-label-secondary)}
.ar-header-side{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ar-poll{font-size:11px;color:var(--dsw-alias-label-caption)}
.ar-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-card-fill);overflow:hidden}
.ar-stat{min-width:0;padding:12px 14px;border-right:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}
.ar-stat:last-child{border-right:0}
.ar-stat-label{font-size:11px;color:var(--dsw-alias-label-caption)}
.ar-stat-value{margin-top:3px;font-size:22px;font-weight:650;line-height:1.2;font-variant-numeric:tabular-nums}
.ar-stat-value-date{font-size:13px;font-weight:600;line-height:1.4;overflow-wrap:anywhere}
.ar-stat-hint{margin-top:2px;font-size:11px;color:var(--dsw-alias-label-caption)}
.ar-card{border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-card-fill);overflow:hidden}
.ar-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}
.ar-card-foot{padding:8px 14px;border-top:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);font-size:10.5px;color:var(--dsw-alias-label-caption)}
.ar-subhead{padding:8px 14px;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);background:color-mix(in srgb,var(--dsw-alias-label-primary) 3%,transparent);font-size:10.5px;font-weight:500;color:var(--dsw-alias-label-caption)}
.ar-recommend{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 5%,transparent)}
.ar-recommend-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.ar-recommend-title{margin:0;font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary)}
.ar-recommend-desc{margin:0;font-size:11px;line-height:1.45;color:var(--dsw-alias-label-caption)}
.ar-recommend-body{margin:0;font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary)}
.ar-recommend-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.ar-section-title{margin:0;font-size:12.5px;font-weight:600}
.ar-section-note{font-size:11px;color:var(--dsw-alias-label-caption);white-space:nowrap}
.ar-rule{display:flex;align-items:center;gap:12px;padding:12px 14px;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent);flex-wrap:wrap}
.ar-rule:last-child{border-bottom:0}
.ar-rule-main{flex:1 1 280px;min-width:0}
.ar-rule-title-row{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.ar-rule-title{font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary)}
.ar-chip{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;line-height:1.4;padding:1px 6px;border-radius:6px;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}
.ar-chip-grouped{font-family:inherit;color:var(--dsw-alias-brand-text);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 24%,transparent)}
.ar-rule-desc{margin:4px 0 0;font-size:11.5px;color:var(--dsw-alias-label-secondary)}
.ar-candidate-args{margin:4px 0 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:10.5px;line-height:1.45;color:var(--dsw-alias-label-caption);overflow-wrap:anywhere}
.ar-rule-stats{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px;font-size:11px;color:var(--dsw-alias-label-caption)}
.ar-bar{width:160px;max-width:100%;height:4px;margin-top:7px;border-radius:999px;overflow:hidden;background:color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent)}
.ar-bar-fill{display:block;height:100%;border-radius:inherit;background:var(--dsw-alias-brand-primary);transition:width .3s ease}
.ar-rule-side{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;margin-left:auto}
.ar-switch-state{font-size:11px;color:var(--dsw-alias-label-caption);transition:color .24s ease}
.ar-switch-state-on{color:var(--dsw-alias-label-primary)}
.ar-switch{position:relative;flex:0 0 auto;width:44px;height:26px;border:0;padding:0;border-radius:999px;cursor:pointer;background:color-mix(in srgb,var(--dsw-alias-label-primary) 14%,var(--dsw-alias-bg-base));transition:background .26s ease,transform .12s ease}
.ar-switch::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:var(--dsw-alias-switch-thumb);box-shadow:0 1px 3px color-mix(in srgb,var(--dsw-alias-label-primary) 30%,transparent);transition:transform .3s cubic-bezier(.34,1.56,.64,1),background .26s ease}
.ar-switch.ar-switch-on{background:var(--dsw-alias-brand-primary)}
.ar-switch.ar-switch-on::after{transform:translateX(18px)}
.ar-switch:active{transform:scale(.96)}
.ar-switch:focus-visible,.ar-btn:focus-visible{outline:2px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent);outline-offset:3px}
.ar-switch:disabled,.ar-btn:disabled{opacity:.55;cursor:default}
.ar-btn{appearance:none;font:inherit;font-size:11.5px;line-height:1.2;font-weight:500;border:1px solid transparent;border-radius:8px;padding:5px 10px;cursor:pointer;color:var(--dsw-alias-label-secondary);background:transparent;transition:background .15s ease,color .15s ease,transform .12s ease}
.ar-btn:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-label-primary)}
.ar-btn:active:not(:disabled){transform:scale(.96)}
.ar-btn-outline{color:var(--dsw-alias-brand-text);border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 6%,transparent)}
.ar-btn-outline:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);color:var(--dsw-alias-brand-text)}
.ar-btn-danger{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 9%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 28%,transparent)}
.ar-btn-danger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 15%,transparent);color:var(--dsw-alias-state-error-primary)}
.ar-muted{font-size:11px;color:var(--dsw-alias-label-caption)}
.ar-confirm-text{font-size:11px;color:var(--dsw-alias-label-caption);max-width:220px}
.ar-alert{display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap;padding:10px 12px;border-radius:10px;font-size:11.5px;line-height:1.5;border:1px solid}
.ar-alert-warn{color:var(--dsw-alias-state-warn-label);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 10%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 25%,transparent)}
.ar-alert-error{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 25%,transparent)}
.ar-loading{padding:26px 14px;text-align:center;font-size:12px;color:var(--dsw-alias-label-secondary)}
.ar-empty{padding:22px 14px;text-align:center;font-size:11.5px;color:var(--dsw-alias-label-caption)}
.ar-table-wrap{max-height:280px;overflow:auto}
.ar-table-wrap::-webkit-scrollbar{width:10px;height:10px}
.ar-table-wrap::-webkit-scrollbar-button{display:none;width:0;height:0}
.ar-table-wrap::-webkit-scrollbar-track{background:transparent;margin:5px}
.ar-table-wrap::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-primary) 30%,transparent);border:3px solid transparent;border-right-width:4px;background-clip:padding-box;border-radius:999px}
.ar-table-wrap::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 50%,transparent);background-clip:padding-box}
.ar-table-wrap::-webkit-scrollbar-corner{background:transparent}
@supports not selector(::-webkit-scrollbar){.ar-table-wrap{scrollbar-width:thin;scrollbar-color:var(--dsw-alias-label-caption) transparent}}
.ar-table{width:100%;border-collapse:separate;border-spacing:0}
.ar-table th,.ar-table td{padding:8px 14px;text-align:left;font-size:11.5px;line-height:1.3;white-space:nowrap}
.ar-table thead th{position:sticky;top:0;z-index:2;background:var(--dsw-alias-card-fill);color:var(--dsw-alias-label-caption);font-size:10.5px;font-weight:500;border-bottom:1px solid var(--dsw-alias-border-l2)}
.ar-table tbody td{border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent)}
.ar-table tbody tr:last-child td{border-bottom:0}
.ar-table tbody tr:hover td{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,transparent)}
.ar-badge{display:inline-flex;align-items:center;gap:5px;font-size:10.5px;line-height:1;padding:4px 8px 4px 7px;border-radius:999px;color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 13%,transparent)}
.ar-badge::before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor}
.ar-risk{display:inline-flex;align-items:center;gap:4px;font-size:10px;line-height:1;font-weight:500;padding:3px 7px;border-radius:999px;border:1px solid transparent;white-space:nowrap}
.ar-risk::before{content:"";width:5px;height:5px;border-radius:50%;background:currentColor}
.ar-risk-low{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 13%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 22%,transparent)}
.ar-risk-medium{color:var(--dsw-alias-state-warn-label);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 24%,transparent)}
.ar-risk-high{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 24%,transparent)}
.ar-notes{display:flex;flex-direction:column;gap:4px}
.ar-note{margin:0;font-size:10.5px;color:var(--dsw-alias-label-caption);line-height:1.55}
@media (max-width:560px){.ar-stats{grid-template-columns:1fr}.ar-stat{border-right:0;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}.ar-stat:last-child{border-bottom:0}.ar-rule-side{width:100%;margin-left:0;justify-content:flex-start}.ar-section-note{white-space:normal}.ar-bar{width:100%}}
@media (prefers-reduced-motion:reduce){.ar-switch,.ar-switch::after,.ar-switch-state,.ar-bar-fill,.ar-btn{transition:none}}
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

    function ruleDomId(id) {
      return `ar-rule-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`
    }

    function candidateDomId(id) {
      return `ar-candidate-${id.replace(/[^a-zA-Z0-9_-]/g, '-')}`
    }

    function truncateText(text, max) {
      return text.length > max ? `${text.slice(0, max - 1)}…` : text
    }

    function formatArgValue(value) {
      if (typeof value === 'string') return value
      try {
        const encoded = JSON.stringify(value)
        return encoded === undefined ? String(value) : encoded
      } catch {
        return String(value)
      }
    }

    function summarizeArgs(args) {
      if (typeof args !== 'object' || args === null || Array.isArray(args)) return ''
      const entries = Object.entries(args).filter(([key]) => key !== 'action')
      const parts = entries.slice(0, 3).map(([key, value]) =>
        `${key}=${truncateText(formatArgValue(value), 100)}`,
      )
      if (entries.length > 3) parts.push(`+${entries.length - 3}`)
      return parts.join(' · ')
    }

    function RiskBadge({ t, risk }) {
      const level = risk === 'low' || risk === 'medium' || risk === 'high' ? risk : 'high'
      return h('span', { className: `ar-risk ar-risk-${level}` }, t('risk.' + level))
    }

    function RuleRow({
      t,
      template,
      rule,
      maxHits,
      busy,
      confirming,
      onAdd,
      onToggle,
      onAskRemove,
      onCancelRemove,
      onRemove,
    }) {
      const added = rule !== undefined
      const labelId = ruleDomId(template.id)
      const title = t('rule.' + template.id)
      const description = t('ruleDesc.' + template.id)
      const width = added && rule.hits > 0 && maxHits > 0
        ? Math.max(2, Math.min(100, Math.round((rule.hits / maxHits) * 100)))
        : 0

      const controls = added
        ? h('div', { className: 'ar-rule-side' },
          confirming
            ? h(React.Fragment, null,
              h('span', { className: 'ar-confirm-text' }, t('removeHint')),
              h('button', {
                type: 'button',
                className: 'ar-btn ar-btn-danger',
                disabled: busy,
                onClick: () => onRemove(template.id),
              }, t('confirmRemove')),
              h('button', {
                type: 'button',
                className: 'ar-btn',
                disabled: busy,
                onClick: onCancelRemove,
              }, t('cancel')),
            )
            : h(React.Fragment, null,
              h('span', {
                className: `ar-switch-state${rule.enabled ? ' ar-switch-state-on' : ''}`,
                'aria-hidden': 'true',
              }, t(rule.enabled ? 'enabled' : 'disabled')),
              h('button', {
                type: 'button',
                role: 'switch',
                className: `ar-switch${rule.enabled ? ' ar-switch-on' : ''}`,
                'aria-checked': rule.enabled,
                'aria-labelledby': labelId,
                disabled: busy,
                onClick: () => onToggle(template.id, !rule.enabled),
              }),
              h('button', {
                type: 'button',
                className: 'ar-btn',
                disabled: busy,
                onClick: () => onAskRemove(template.id),
              }, t('removeRule')),
            ),
        )
        : h('div', { className: 'ar-rule-side' },
          h('span', { className: 'ar-muted' }, t('notAdded')),
          h('button', {
            type: 'button',
            className: 'ar-btn ar-btn-outline',
            disabled: busy,
            onClick: () => onAdd(template.id),
          }, t('addRule')),
        )

      return h('div', { className: 'ar-rule' },
        h('div', { className: 'ar-rule-main' },
          h('div', { className: 'ar-rule-title-row' },
            h('span', { id: labelId, className: 'ar-rule-title' }, title),
            h(RiskBadge, { t, risk: template.risk }),
            h('span', { className: 'ar-chip' }, template.tool),
            h('span', { className: 'ar-chip' }, template.action),
          ),
          h('p', { className: 'ar-rule-desc' }, description),
          added
            ? h(React.Fragment, null,
              h('div', { className: 'ar-rule-stats' },
                h('span', null, t('hits', { count: String(rule.hits) })),
                h('span', null, rule.lastHitAt
                  ? t('lastHit', { time: formatTime(rule.lastHitAt) })
                  : t('neverHit')),
              ),
              h('div', { className: 'ar-bar', 'aria-hidden': 'true' },
                h('span', { className: 'ar-bar-fill', style: { width: `${width}%` } }),
              ),
            )
            : null,
        ),
        controls,
      )
    }

    function PromotedRuleRow({ t, rule, maxHits, busy, onToggle }) {
      const labelId = ruleDomId(rule.id)
      const title = t('action.' + rule.action)
      const description = t('actionDesc.' + rule.action)
      const width = rule.hits > 0 && maxHits > 0
        ? Math.max(2, Math.min(100, Math.round((rule.hits / maxHits) * 100)))
        : 0

      return h('div', { className: 'ar-rule' },
        h('div', { className: 'ar-rule-main' },
          h('div', { className: 'ar-rule-title-row' },
            h('span', { id: labelId, className: 'ar-rule-title' }, title),
            h('span', { className: 'ar-chip ar-chip-grouped' }, t('groupedTag')),
            h(RiskBadge, { t, risk: rule.risk }),
            h('span', { className: 'ar-chip' }, rule.tool),
            h('span', { className: 'ar-chip' }, rule.action),
          ),
          h('p', { className: 'ar-rule-desc' }, description),
          h('div', { className: 'ar-rule-stats' },
            h('span', null, t('hits', { count: String(rule.hits) })),
            h('span', null, rule.lastHitAt
              ? t('lastHit', { time: formatTime(rule.lastHitAt) })
              : t('neverHit')),
          ),
          h('div', { className: 'ar-bar', 'aria-hidden': 'true' },
            h('span', { className: 'ar-bar-fill', style: { width: `${width}%` } }),
          ),
        ),
        h('div', { className: 'ar-rule-side' },
          h('span', {
            className: `ar-switch-state${rule.enabled ? ' ar-switch-state-on' : ''}`,
            'aria-hidden': 'true',
          }, t(rule.enabled ? 'enabled' : 'disabled')),
          h('button', {
            type: 'button',
            role: 'switch',
            className: `ar-switch${rule.enabled ? ' ar-switch-on' : ''}`,
            'aria-checked': rule.enabled,
            'aria-labelledby': labelId,
            disabled: busy,
            onClick: () => onToggle(rule.id, !rule.enabled),
          }),
        ),
      )
    }

    function PromotionRecommendation({ t, recommendation, busy, confirming, onAsk, onCancel, onConfirm }) {
      const actionLabel = t('action.' + recommendation.action)
      const actionDescription = t('actionDesc.' + recommendation.action)
      const key = `${recommendation.tool}:${recommendation.action}`
      const actions = confirming
        ? h(React.Fragment, null,
          h('span', { className: 'ar-confirm-text' },
            t('promotionConfirmHint', { action: actionLabel })),
          h('button', {
            type: 'button',
            className: 'ar-btn ar-btn-danger',
            disabled: busy,
            onClick: onConfirm,
          }, t('confirmGroup')),
          h('button', {
            type: 'button',
            className: 'ar-btn',
            disabled: busy,
            onClick: onCancel,
          }, t('cancel')),
        )
        : h('button', {
          type: 'button',
          className: 'ar-btn ar-btn-outline',
          disabled: busy,
          onClick: () => onAsk(key),
        }, t('recommendationButton'))

      return h('div', { className: 'ar-recommend' },
        h('div', { className: 'ar-recommend-head' },
          h('h4', { className: 'ar-recommend-title' },
            t('recommendationTitle', { action: actionLabel })),
          h(RiskBadge, { t, risk: recommendation.risk }),
          h('span', { className: 'ar-chip' }, recommendation.tool),
          h('span', { className: 'ar-chip' }, recommendation.action),
        ),
        h('p', { className: 'ar-recommend-desc' }, actionDescription),
        h('p', { className: 'ar-recommend-body' }, t('recommendationBody', {
          count: String(recommendation.candidateCount),
          enabled: String(recommendation.enabledCount),
          seen: String(recommendation.totalSeen),
          hits: String(recommendation.totalHits),
          tool: recommendation.tool,
          action: recommendation.action,
        })),
        h('div', { className: 'ar-recommend-actions' }, actions),
      )
    }

    function CandidateRow({
      t,
      candidate,
      maxCount,
      busy,
      confirming,
      onToggle,
      onAskEnable,
      onCancel,
      onConfirm,
    }) {
      const labelId = candidateDomId(candidate.id)
      const title = t('action.' + candidate.action)
      const description = t('actionDesc.' + candidate.action)
      const argsSummary = summarizeArgs(candidate.args)
      const width = candidate.count > 0 && maxCount > 0
        ? Math.max(2, Math.min(100, Math.round((candidate.count / maxCount) * 100)))
        : 0
      const highRisk = candidate.risk === 'high'

      const controls = h('div', { className: 'ar-rule-side' },
        confirming
          ? h(React.Fragment, null,
            h('span', { className: 'ar-confirm-text' }, t('highRiskHint')),
            h('button', {
              type: 'button',
              className: 'ar-btn ar-btn-danger',
              disabled: busy,
              onClick: onConfirm,
            }, t('confirmEnable')),
            h('button', {
              type: 'button',
              className: 'ar-btn',
              disabled: busy,
              onClick: onCancel,
            }, t('cancel')),
          )
          : h(React.Fragment, null,
            h('span', {
              className: `ar-switch-state${candidate.enabled ? ' ar-switch-state-on' : ''}`,
              'aria-hidden': 'true',
            }, t(candidate.enabled ? 'enabled' : 'disabled')),
            h('button', {
              type: 'button',
              role: 'switch',
              className: `ar-switch${candidate.enabled ? ' ar-switch-on' : ''}`,
              'aria-checked': candidate.enabled,
              'aria-labelledby': labelId,
              disabled: busy,
              onClick: () => {
                if (!candidate.enabled && highRisk) onAskEnable(candidate.id)
                else onToggle(candidate.id, !candidate.enabled)
              },
            }),
          ),
      )

      return h('div', { className: 'ar-rule' },
        h('div', { className: 'ar-rule-main' },
          h('div', { className: 'ar-rule-title-row' },
            h('span', { id: labelId, className: 'ar-rule-title' }, title),
            h(RiskBadge, { t, risk: candidate.risk }),
            h('span', { className: 'ar-chip' }, candidate.tool),
            h('span', { className: 'ar-chip' }, candidate.action),
          ),
          h('p', { className: 'ar-rule-desc' }, description),
          h('p', { className: 'ar-candidate-args' },
            `${t('argsLabel')}: ${argsSummary || t('noExtraArgs')}`),
          h('div', { className: 'ar-rule-stats' },
            h('span', null, t('seen', { count: String(candidate.count) })),
            h('span', null, t('lastSeen', { time: formatTime(candidate.lastAt) })),
            candidate.hits > 0
              ? h('span', null, t('hits', { count: String(candidate.hits) }))
              : null,
          ),
          h('div', { className: 'ar-bar', 'aria-hidden': 'true' },
            h('span', { className: 'ar-bar-fill', style: { width: `${width}%` } }),
          ),
        ),
        controls,
      )
    }

    function Stat({ label, value, hint, date = false }) {
      return h('div', { className: 'ar-stat' },
        h('div', { className: 'ar-stat-label' }, label),
        h('div', { className: `ar-stat-value${date ? ' ar-stat-value-date' : ''}` }, value),
        h('div', { className: 'ar-stat-hint' }, hint),
      )
    }

    function ApprovalRulesPage({ t }) {
      const [state, setState] = useState(null)
      const [loading, setLoading] = useState(true)
      const [loadError, setLoadError] = useState('')
      const [actionError, setActionError] = useState('')
      const [busy, setBusy] = useState('')
      const [confirming, setConfirming] = useState(null)
      const [confirmCandidate, setConfirmCandidate] = useState(null)
      const [confirmPromotion, setConfirmPromotion] = useState(null)
      const mountedRef = useRef(true)
      const seqRef = useRef(0)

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
        } finally {
          if (mountedRef.current && seq === seqRef.current) setLoading(false)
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
          if (!mountedRef.current || seq !== seqRef.current) return
          setState(next)
          setLoadError('')
          setConfirming(null)
          setConfirmCandidate(null)
          setConfirmPromotion(null)
        } catch (failure) {
          if (!mountedRef.current || seq !== seqRef.current) return
          setActionError(errorMessage(failure))
        } finally {
          if (mountedRef.current && seq === seqRef.current) setBusy('')
        }
      }, [])

      useEffect(() => {
        void load()
      }, [load])

      useEffect(() => {
        if (busy !== '') return undefined
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.hidden) return
          void load()
        }, POLL_MS)
        return () => clearInterval(timer)
      }, [busy, load])

      useEffect(() => {
        if (confirming === null) return undefined
        const timer = setTimeout(() => setConfirming(null), 6_000)
        return () => clearTimeout(timer)
      }, [confirming])

      useEffect(() => {
        if (confirmCandidate === null) return undefined
        const timer = setTimeout(() => setConfirmCandidate(null), 6_000)
        return () => clearTimeout(timer)
      }, [confirmCandidate])

      useEffect(() => {
        if (confirmPromotion === null) return undefined
        const timer = setTimeout(() => setConfirmPromotion(null), 6_000)
        return () => clearTimeout(timer)
      }, [confirmPromotion])

      const refresh = () => {
        if (busy !== '') return
        void load()
      }
      const addRule = (id) => {
        setConfirming(null)
        void runMutation(RULES_URL, 'POST', { template: id }, `add:${id}`)
      }
      const toggleRule = (id, enabled) => {
        setConfirming(null)
        void runMutation(
          `${RULES_URL}/${encodeURIComponent(id)}/enabled`,
          'POST',
          { enabled },
          `toggle:${id}`,
        )
      }
      const removeRule = (id) => {
        void runMutation(
          `${RULES_URL}/${encodeURIComponent(id)}`,
          'DELETE',
          undefined,
          `remove:${id}`,
        )
      }
      const toggleCandidate = (id, enabled) => {
        setConfirmCandidate(null)
        void runMutation(
          `${CANDIDATES_URL}/${encodeURIComponent(id)}/enabled`,
          'POST',
          { enabled },
          `candidate:${id}`,
        )
      }
      const groupAction = (tool, action) => {
        setConfirmPromotion(null)
        void runMutation(
          PROMOTIONS_URL,
          'POST',
          { tool, action },
          `promote:${tool}:${action}`,
        )
      }
      const togglePromoted = (id, enabled) => {
        setConfirmPromotion(null)
        void runMutation(
          `${PROMOTED_URL}/${encodeURIComponent(id)}/enabled`,
          'POST',
          { enabled },
          `promoted:${id}`,
        )
      }

      const content = [h('style', { key: 'style' }, CSS)]

      if (state === null) {
        content.push(h('div', { key: 'loading', className: 'ar-card' },
          loading
            ? h('div', { className: 'ar-loading', role: 'status' }, t('loading'))
            : h('div', { className: 'ar-alert ar-alert-error', role: 'alert' },
              h('span', null, t('loadFailed', { message: loadError || '—' })),
              h('button', { type: 'button', className: 'ar-btn', onClick: refresh }, t('retry')),
            ),
        ))
        return h('div', { className: 'ar-root' }, content)
      }

      const catalog = Array.isArray(state.catalog) ? state.catalog : []
      const rules = Array.isArray(state.rules) ? state.rules : []
      const promoted = Array.isArray(state.promoted) ? state.promoted : []
      const recommendations = Array.isArray(state.recommendations) ? state.recommendations : []
      const candidates = Array.isArray(state.candidates) ? state.candidates : []
      const activity = Array.isArray(state.activity) ? state.activity : []
      const archivedCandidateCount = Number.isInteger(state.archivedCandidateCount)
        ? state.archivedCandidateCount
        : 0
      const rulesById = new Map(rules.map(rule => [rule.id, rule]))
      const enabledCount = rules.filter(rule => rule.enabled).length
        + promoted.filter(rule => rule.enabled).length
      const maxHits = Math.max(
        0,
        ...rules.map(rule => rule.hits || 0),
        ...promoted.map(rule => rule.hits || 0),
      )
      const maxCandidateCount = Math.max(0, ...candidates.map(candidate => candidate.count || 0))
      const latestHit = activity[0]?.at
        ?? [...rules, ...promoted].map(rule => rule.lastHitAt).filter(Boolean).sort().at(-1)
        ?? null

      content.push(h('div', { key: 'header', className: 'ar-header' },
        h('div', null,
          h('h2', { className: 'ar-title' }, t('title')),
          h('p', { className: 'ar-subtitle' }, t('subtitle')),
        ),
        h('div', { className: 'ar-header-side' },
          h('span', { className: 'ar-poll' }, t('autoRefresh')),
          h('button', {
            type: 'button',
            className: 'ar-btn ar-btn-outline',
            disabled: busy !== '',
            onClick: refresh,
          }, t('refresh')),
        ),
      ))

      content.push(h('div', { key: 'stats', className: 'ar-stats' },
        h(Stat, {
          label: t('statEnabled'),
          value: String(enabledCount),
          hint: t('statEnabledHint', {
            builtin: String(catalog.length),
            promoted: String(promoted.length),
          }),
        }),
        h(Stat, {
          label: t('statHits'),
          value: String(state.totalHits ?? 0),
          hint: t('statHitsHint'),
        }),
        h(Stat, {
          label: t('statLast'),
          value: latestHit ? formatTime(latestHit) : '—',
          hint: latestHit ? t('statLastHint') : t('statLastHintEmpty'),
          date: true,
        }),
      ))

      if (state.error) {
        content.push(h('div', { key: 'state-error', className: 'ar-alert ar-alert-warn', role: 'alert' },
          t('stateError', { message: state.error }),
        ))
      }
      if (state.persistent === false) {
        content.push(h('div', { key: 'memory-only', className: 'ar-alert ar-alert-warn', role: 'alert' },
          t('memoryOnly'),
        ))
      }
      if (loadError) {
        content.push(h('div', { key: 'load-error', className: 'ar-alert ar-alert-error', role: 'alert' },
          h('span', null, t('loadFailed', { message: loadError })),
          h('button', { type: 'button', className: 'ar-btn', onClick: refresh }, t('retry')),
        ))
      }
      if (actionError) {
        content.push(h('div', { key: 'action-error', className: 'ar-alert ar-alert-error', role: 'alert' },
          t('operationFailed', { message: actionError }),
        ))
      }

      const rulesBody = []
      if (promoted.length > 0) {
        rulesBody.push(
          h('div', { key: 'promoted-head', className: 'ar-subhead' }, t('promotedHeading')),
          ...promoted.map(rule => h(PromotedRuleRow, {
            key: rule.id,
            t,
            rule,
            maxHits,
            busy: busy !== '',
            onToggle: togglePromoted,
          })),
        )
      }
      if (promoted.length > 0 && catalog.length > 0) {
        rulesBody.push(h('div', { key: 'builtin-head', className: 'ar-subhead' }, t('builtinHeading')))
      }
      if (catalog.length === 0) {
        if (promoted.length === 0) {
          rulesBody.push(h('div', { key: 'no-rules', className: 'ar-empty' }, t('noRules')))
        }
      } else {
        rulesBody.push(...catalog.map(template => h(RuleRow, {
          key: template.id,
          t,
          template,
          rule: rulesById.get(template.id),
          maxHits,
          busy: busy !== '',
          confirming: confirming === template.id,
          onAdd: addRule,
          onToggle: toggleRule,
          onAskRemove: setConfirming,
          onCancelRemove: () => setConfirming(null),
          onRemove: removeRule,
        })))
      }
      content.push(h('div', { key: 'rules', className: 'ar-card' },
        h('div', { className: 'ar-card-head' },
          h('h3', { className: 'ar-section-title' }, t('rulesHeading')),
          h('span', { className: 'ar-section-note' }, t('rulesNote')),
        ),
        rulesBody,
      ))

      const candidateBody = recommendations.map(recommendation => {
        const key = `${recommendation.tool}:${recommendation.action}`
        return h(PromotionRecommendation, {
          key: `recommendation:${key}`,
          t,
          recommendation,
          busy: busy !== '',
          confirming: confirmPromotion === key,
          onAsk: setConfirmPromotion,
          onCancel: () => setConfirmPromotion(null),
          onConfirm: () => groupAction(recommendation.tool, recommendation.action),
        })
      })
      if (candidates.length === 0) {
        if (archivedCandidateCount > 0) {
          candidateBody.push(h('div', { key: 'all-archived', className: 'ar-empty' },
            t('allCandidatesArchived', { count: String(archivedCandidateCount) })))
        } else {
          candidateBody.push(h('div', { key: 'no-candidates', className: 'ar-empty' }, t('emptyCandidates')))
        }
      } else {
        candidateBody.push(...candidates.map(candidate => h(CandidateRow, {
          key: candidate.id,
          t,
          candidate,
          maxCount: maxCandidateCount,
          busy: busy !== '',
          confirming: confirmCandidate === candidate.id,
          onToggle: toggleCandidate,
          onAskEnable: setConfirmCandidate,
          onCancel: () => setConfirmCandidate(null),
          onConfirm: () => toggleCandidate(candidate.id, true),
        })))
      }
      if (archivedCandidateCount > 0 && candidates.length > 0) {
        candidateBody.push(h('div', { key: 'archived-count', className: 'ar-card-foot' },
          t('archivedCandidates', { count: String(archivedCandidateCount) })))
      }
      content.push(h('div', { key: 'candidates', className: 'ar-card' },
        h('div', { className: 'ar-card-head' },
          h('h3', { className: 'ar-section-title' }, t('candidatesHeading')),
          h('span', { className: 'ar-section-note' }, t('candidatesNote')),
        ),
        candidateBody,
      ))

      content.push(h('div', { key: 'activity', className: 'ar-card' },
        h('div', { className: 'ar-card-head' },
          h('h3', { className: 'ar-section-title' }, t('activityHeading')),
          h('span', { className: 'ar-section-note' },
            t('activityNote', { count: String(activity.length) })),
        ),
        activity.length === 0
          ? h('div', { className: 'ar-empty' }, t('emptyActivity'))
          : h('div', { className: 'ar-table-wrap' },
            h('table', {
              className: 'ar-table',
              'aria-label': t('activityHeading'),
            },
              h('thead', null,
                h('tr', null,
                  h('th', { scope: 'col' }, t('colTime')),
                  h('th', { scope: 'col' }, t('colRule')),
                  h('th', { scope: 'col' }, t('colCall')),
                  h('th', { scope: 'col' }, t('colResult')),
                ),
              ),
              h('tbody', null,
                activity.map((entry, index) => {
                  const template = catalog.find(item => item.id === entry.ruleId)
                  const ruleLabel = template
                    ? t('rule.' + template.id)
                    : entry.action
                      ? t('action.' + entry.action)
                      : entry.ruleId
                  return h('tr', { key: `${entry.at}-${index}` },
                    h('td', null, formatTime(entry.at)),
                    h('td', null, ruleLabel),
                    h('td', null,
                      h('span', { className: 'ar-chip' }, entry.tool),
                      ' ',
                      h('span', { className: 'ar-chip' }, entry.action),
                    ),
                    h('td', null, h('span', { className: 'ar-badge' }, t('allowed'))),
                  )
                }),
              ),
            ),
          ),
      ))

      content.push(h('div', { key: 'notes', className: 'ar-notes' },
        h('p', { className: 'ar-note' }, t('scopeNote')),
        state.persistent === false
          ? null
          : h('p', { className: 'ar-note' },
            t('storageNote', { path: state.statePath ?? t('storagePathFallback') })),
      ))

      return h('div', { className: 'ar-root' }, content)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(NS, { zh: ZH, en: EN }),
          'dsh-approval-rules: locale dictionaries',
        )
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: 'dsh-approval-rules',
          locale: NS,
        }, ApprovalRulesPage))
      },
    }
  },
})
