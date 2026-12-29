window.__ModuleLoader__.load({
  id: 'dsh-cluster',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'cluster'
    const PANEL_ID = 'cluster'
    const WORKER_PANEL_ID = 'cluster-worker'
    const PAGE_SIZE = 10
    const PAGE_BASE = typeof document !== 'undefined' && typeof document.baseURI === 'string'
      ? document.baseURI
      : undefined
    const apiUrl = path => {
      if (PAGE_BASE === undefined) return path
      try {
        return new URL(path.replace(/^\/+/, ''), PAGE_BASE).href
      } catch {
        return path
      }
    }

    const ZH = {
      panel: '集群',
      workerPanel: 'Worker',
      workerPageSubtitle: '把本机 DSH 接入集群，或查看当前 worker 连接状态。',
      workerConnectionTitle: '连接到控制端',
      workerConnectionConfiguredTitle: 'Worker 连接',
      workerNodeStatus: '节点状态',
      workerRoleLabel: '本机角色',
      workerRoleControl: '控制端',
      workerRoleWorker: 'Worker',
      workerRoleUnconfigured: '未连接',
      workerNodeNameLabel: '节点名',
      workerNodeNameAuto: '自动生成并持久化',
      title: '分布式 Agent 集群',
      subtitle: '单调度器 + 多 worker；任务队列、调度决策、租约与会话摘要集中可见',
      refresh: '刷新',
      collapse: '收起',
      expand: '展开',
      actions: '操作',
      drain: '排空',
      resume: '恢复在线',
      revokeNodeToken: '撤销 token',
      deleteNode: '删除节点',
      deleteNodeConfirm: '删除离线节点 {node}？这会撤销它的节点 token，并从控制台隐藏。',
      connected: '实时连接',
      disconnected: '未连接',
      loading: '加载中…',
      loadError: '无法读取集群快照',
      retry: '重试',
      uiErrorTitle: '集群面板出现异常',
      uiErrorBody: '错误已隔离，其他 DSH 界面仍可使用。',
      empty: '暂无数据',
      nodes: '节点',
      node: '节点',
      status: '状态',
      capabilities: '能力',
      load: '负载',
      heartbeat: '心跳',
      leases: '租约',
      tasks: '任务队列',
      scheduling: '调度视图',
      task: '任务',
      taskDetail: '任务详情',
      sessions: '会话摘要',
      session: '会话',
      sessionDetail: '会话详情',
      owner: '归属节点',
      attempt: '尝试',
      epoch: '租约纪元',
      prompt: '指令',
      summary: '结果摘要',
      error: '错误',
      timeline: '时间线',
      artifacts: '产物',
      createdAt: '创建于',
      updatedAt: '更新于',
      finishedAt: '完成于',
      expiresAt: '到期时间',
      time: '时间',
      waitingReason: '等待原因',
      approvals: '审批点',
      noApprovals: '没有待审批事项',
      tailscale: 'Tailscale 连接',
      tailscaleDisabled: 'Tailscale 入口未启用',
      tailscaleDisabledHint: '点击启用。默认使用容器内 Tailscale Funnel；需要 Tailscale 账号并授权 Funnel。',
      tailscaleEnable: '启用 Tailscale 入口',
      tailscaleDisable: '停用 Tailscale 入口',
      tailscaleLockedHint: 'tailscale.enabled 已在配置中固定；移除该配置后可在面板切换。',
      tailscaleToggleError: '切换 Tailscale 失败：',
      tailscaleStarting: '正在启动 Tailscale…',
      tailscaleServing: '正在建立 Tailscale Funnel…',
      tailscaleListening: 'Tailscale 入口已就绪',
      tailscaleNotInstalled: '未检测到 Tailscale CLI（宿主机直连模式）。请先安装并登录 Tailscale。',
      tailscaleNotRunning: 'Tailscale 未连接或未登录。',
      tailscaleNeedsLogin: '需要登录 Tailscale。',
      tailscaleLoginHint: '打开 Tailscale 登录页完成授权；页面会自动刷新状态。',
      tailscaleOpenLogin: '打开 Tailscale 登录页',
      tailscaleSetupHint: '还需要在 Tailscale 中完成额外授权：',
      tailscaleOpenSetup: '打开 Tailscale 授权页',
      tailscaleFunnelSetup: '需要完成 Tailscale Funnel 授权。',
      tailscaleFunnelModeHint: '容器内 Funnel 模式：控制端不需要在宿主机安装 Tailscale，worker 通过公开的 ts.net HTTPS 地址和 token 连接。',
      tailscaleComponentMissing: '未找到 Tailscale Funnel sidecar 组件；请确认插件依赖已安装。',
      tailscaleFunnelError: 'Tailscale Funnel 启动失败。',
      tailscaleSidecarExited: 'Tailscale Funnel sidecar 已退出。',
      tailscaleNoIp: 'Tailscale 已运行，但没有 IPv4 地址。',
      tailscaleCliError: 'Tailscale 命令执行失败。',
      tailscaleBindError: 'Tailscale 入口监听失败。',
      tailscaleRefresh: '重新检测',
      tailscaleGenerateInvite: '生成 worker 邀请',
      tailscaleInviteHint: '在 worker 的 Plugins → dsh-cluster 页面粘贴 join 并重启；也可写入 cluster-worker.config.join。',
      tailscaleInviteWarning: 'join 含节点级 token；只发给可信节点，可在节点列表撤销。',
      tailscaleInviteError: '生成邀请失败：',
      tailscaleRefreshError: '刷新失败：',
      tailscaleLoadError: '读取 Tailscale 状态失败：',
      tailscaleSchedulerUrl: '调度地址',
      tailscaleJoin: 'join 码',
      tailscaleCopy: '复制 join',
      tailscaleCopied: '已复制',
      joinTitle: '作为 worker 加入集群',
      joinDescription: '把控制端生成的 join 码粘贴到这里。保存后重启 DSH：本机将自动切换为 worker，本地 meta/scheduler/panel 不再启动。',
      joinSubmit: '保存并准备重启',
      joinSubmitting: '保存中…',
      joinRestart: '配置已保存。请重启 DSH 使 worker 模式生效。',
      joinRestartHint: '这是角色切换：重启后本地控制面会停用，cluster-worker 再用 join 码连接控制端。',
      joinConfigured: '本机已配置为 worker',
      joinConfiguredDescription: '本机已保存 worker 连接配置。重启 DSH 后生效；当前调度地址见右侧状态卡。',
      joinNotConfigured: '未配置为 worker',
      joinLeave: '移除 worker 配置',
      joinLeaving: '移除中…',
      joinLeft: '已移除 worker 配置。请重启 DSH 恢复本机角色。',
      joinControlWarning: '这个节点当前在运行本地控制面（meta/scheduler/panel）。加入集群后，重启将停用它们，本机只作为 worker。',
      joinConfirmControl: '我确认把这个节点转为 worker',
      joinTailscaleHint: '需要能访问控制端；控制端走 Funnel 时通常不需要本机安装 Tailscale。',
      joinNodeIdHint: '节点名会自动生成；重启后可在控制端面板看到它。',
      workerConfigTitle: '本机 Worker 配置',
      workerConfigHint: '保存后由 DSH 重新加载 cluster-worker；这些设置只影响当前 DSH 实例。',
      workerConfigScopeHint: '这里的配置属于当前页面所在的 worker；远端 worker 要在它自己的 Worker 页修改。',
      workerConfigAllowedRoots: '允许的工作区（allowedRoots）',
      workerConfigAllowedRootsHint: '每行一个绝对路径。任务只能派发到这些路径下。',
      workerConfigMaxTasks: '最大并发任务数',
      workerConfigApprovalPolicy: '审批策略',
      workerConfigApprovalAsk: '询问',
      workerConfigApprovalNever: '不询问',
      workerConfigAgentPreset: 'Agent preset',
      workerConfigAgentPresetHint: '留空使用 DSH 默认 preset。',
      workerConfigProvider: 'Provider',
      workerConfigModel: 'Model',
      workerConfigModelHint: 'Provider 和 Model 必须成对填写；留空使用 DSH 默认模型。',
      workerConfigSave: '保存配置',
      workerConfigSaving: '正在保存…',
      workerConfigSavedState: '已保存',
      workerConfigNoChanges: '无改动',
      workerConfigDirty: '有改动',
      workerConfigSaveFailed: '保存失败',
      workerConfigSaved: '配置已保存；cluster-worker 正在重新加载。',
      workerConfigSaveError: '保存配置失败：',
      workerConfigLoadError: '无法读取 worker 配置：',
      workerReportNow: '立即上报',
      workerReporting: '正在上报…',
      workerReported: '已上报一次',
      workerReportInProgress: '已有上报在进行中',
      workerReportError: '上报失败：',
      pageTokenSection: '页面代理登录',
      pageTokenHint: '页面代理打开节点 DSH 页面时使用；通常会自动获取，失败时可以手动重试。',
      refreshPageToken: '重新获取页面登录 token',
      pageTokenRefreshing: '正在获取…',
      pageTokenRefreshed: '已获取页面登录 token',
      pageTokenMissing: '仍未获取到页面登录 token',
      pageTokenError: '获取页面登录 token 失败：',
      joinLoadError: '读取连接状态失败：',
      joinActionError: '操作失败：',
      joinUnavailable: 'worker 角色没有运行，无法读取连接状态。请先在 Plugins 里启用 cluster-worker。',
      approve: '批准',
      reject: '拒绝',
      followUp: '追加指令',
      followUpPrompt: '在此会话中继续…',
      followUpSubmit: '追加',
      followUpSubmitting: '追加中…',
      followUpError: '追加失败：',
      actionError: '操作失败：',
      cancel: '取消',
      canceling: '取消中…',
      tool: '工具',
      callId: '调用 ID',
      decisions: '调度决策',
      chosen: '选中节点',
      candidates: '候选节点',
      filteredOut: '过滤原因',
      scores: '评分',
      reason: '选中理由',
      activeLeases: '活跃租约',
      approvalNote: '需要审批的工具调用会在这里等待批准或拒绝；取消任务、任务完成或租约过期时自动关闭。',
      newCommand: '新建任务',
      newSession: '新会话',
      target: '执行位置',
      autoWorker: '自动选择 worker',
      workspace: '工作区',
      defaultWorkspace: '默认工作区（由 worker 决定）',
      noWorkspaceReported: '该 worker 未上报工作区，将使用默认工作区',
      autoTargetHint: '自动：调度器选择在线 worker，并使用它的默认工作区；故障时可能重派。',
      targetWorkerHint: '已指定 worker：该会话固定到这个 worker 和工作区；worker 离线时任务等待。',
      workspaceGroupingHint: '工作区来自 worker 的 allowedRoots；只有会话 cwd 与 DSH workspace 路径完全一致时，会话才会归入该 workspace 分组。',
      advancedOptions: '模型 / 高级选项',
      submit: '发送任务',
      submitting: '提交中…',
      commandPrompt: '要执行的指令…',
      cwd: '工作目录（可选，绝对路径）',
      provider: 'Provider（可选）',
      model: '模型（可选）',
      submitError: '提交失败：',
      providerModelPaired: 'Provider 与模型需要同时填写',
      openSession: '查看会话',
      openTask: '查看任务',
      previousPage: '上一页',
      nextPage: '下一页',
      pageInfo: '第 {page} / {pages} 页',
      pagination: '分页',
      workbenches: '工作区',
      workbenchTitle: 'Worker 工作区与会话',
      selectWorker: '选择 worker',
      ungrouped: '未分组',
      history: '历史',
      noHistory: '该会话没有上报历史（可能是较旧会话或超出上报范围）',
      reportedAt: '上报于',
      noInventory: '没有 worker 上报工作区或会话',
      noWorkspaceSessions: '该工作区没有会话',
      newTaskHere: '在此工作区新建任务',
      continueSession: '继续此会话',
      continuePrompt: '在此会话中继续…',
      continueError: '继续失败：',
      continueNote: '会作为新的集群任务运行在所选 worker 上，并继续这个 DSH 会话。',
      historyLimited: '历史只包含 worker 最近上报的有限条数。',
      historyRoleUser: '用户',
      historyRoleAssistant: '助手',
      historyRoleTool: '工具',
      historyRoleContext: '上下文',
      missingCwd: '无法确定该会话的工作区路径',
      notAllowedRoot: '该路径不在 worker 的 allowedRoots 中，不能从这里派发或继续任务。',
      live: '实时',
      persisted: '已持久化',
      workbenchTruncated: '会话较多，只上报了前部分。',
      subagentsHidden: '已隐藏 {count} 个子智能体会话（它们是独立的 DSH session，不是顶层会话）',
      workerWorkbench: 'Worker 工作台',
      openWorkerWorkbench: '工作台',
      openWorkerPage: 'DSH 页面',
      openWorkerPageNewTab: '新标签页打开',
      openWorkerPagePopup: '弹出小窗',
      workerPageFrameHint: '如果当前站点禁止 iframe 嵌入，请用“新标签页打开”或“弹出小窗”。',
      workerPageWindow: 'Worker DSH 页面',
      workerPageProxyUnavailable: 'worker 页面代理尚未连接',
      workerPageTokenUnavailable: 'worker 还没有上报页面登录 token；请更新并重启 worker。',
      workerPageHint: '通过控制端代理打开 worker 的原生 DSH 页面；浏览器不需要安装 Tailscale。',
      loadFullHistory: '加载完整历史',
      fullHistoryRequested: '已请求完整历史',
      fullHistoryNotice: '显示完整历史（最多 1000 条）',
      autoRefresh: '自动刷新',
      closeWindow: '关闭',
      continueSubmitted: '已创建任务，可在集群面板的任务列表查看。',
      refreshHistory: '刷新历史',
      historyRequested: '已请求刷新历史',
      historyRequestError: '刷新历史失败：',
      openWorkerPageAccess: '打开 worker DSH',
      workerPageAccessHint: '在新标签页打开 worker 的完整 DSH 页面；需要你的浏览器能访问该 worker 的 Tailscale tailnet，并登录 DSH。',
      workerPageConfig: '该 worker 未提供页面入口；配置 pageAccess 后可从这里打开完整页面。',
      workerPageError: 'Worker 页面不可用：',
      loginWorkerTailscale: '登录 worker Tailscale',
      workerPageLoginHint: '该 worker 的 Serve sidecar 首次需要登录 Tailscale；在新标签页完成登录后，这里会出现完整页面入口。',
      noNodes: '还没有节点',
      noTasks: '还没有任务',
      noDecisions: '还没有调度决策',
      noLeases: '没有活跃租约',
      noEvents: '还没有事件',
      noArtifacts: '还没有产物',
      kind: '类型',
      name: '名称',
      size: '大小',
      models: '模型',
      tools: '工具',
      tags: '标签',
      workspaces: '工作区',
      hardware: '硬件',
      id: 'ID',
      queueDepth: '队列',
      cpu: 'CPU',
      memory: '内存',
      activeTasks: '活动任务',
      queuedTasks: '排队任务',
      succeededTasks: '已完成',
      failedTasks: '失败',
      status_online: '在线',
      status_offline: '离线',
      status_draining: '排空中',
      status_queued: '排队',
      status_dispatched: '已派发',
      status_running: '执行中',
      status_succeeded: '成功',
      status_failed: '失败',
      status_retrying: '重试中',
      status_pending: '待执行',
      status_completed: '完成',
      status_unassigned: '未归属',
      status_waiting_approval: '等待审批',
      status_active: '活跃',
      status_expired: '已过期',
      status_released: '已释放',
      status_cancelled: '已取消',
      status_approved: '已批准',
      status_rejected: '已拒绝',
    }

    const EN = {
      panel: 'Cluster',
      workerPanel: 'Worker',
      workerPageSubtitle: 'Connect this DSH to the cluster or inspect its worker connection.',
      workerConnectionTitle: 'Connect to the control node',
      workerConnectionConfiguredTitle: 'Worker connection',
      workerNodeStatus: 'Node status',
      workerRoleLabel: 'Local role',
      workerRoleControl: 'Control',
      workerRoleWorker: 'Worker',
      workerRoleUnconfigured: 'Not connected',
      workerNodeNameLabel: 'Node name',
      workerNodeNameAuto: 'Generated and persisted automatically',
      title: 'Distributed agent cluster',
      subtitle: 'One scheduler, many workers; tasks, dispatch decisions, leases and session summaries in one view',
      refresh: 'Refresh',
      collapse: 'Collapse',
      expand: 'Expand',
      actions: 'Actions',
      drain: 'Drain',
      resume: 'Resume',
      revokeNodeToken: 'Revoke token',
      deleteNode: 'Delete node',
      deleteNodeConfirm: 'Delete offline node {node}? This revokes its node token and hides it from the console.',
      connected: 'Live',
      disconnected: 'Offline',
      loading: 'Loading…',
      loadError: 'Could not load the cluster snapshot',
      retry: 'Retry',
      uiErrorTitle: 'Cluster panel error',
      uiErrorBody: 'The error was isolated; the rest of the DSH interface remains usable.',
      empty: 'Nothing yet',
      nodes: 'Nodes',
      node: 'Node',
      status: 'Status',
      capabilities: 'Capabilities',
      load: 'Load',
      heartbeat: 'Heartbeat',
      leases: 'Leases',
      tasks: 'Task queue',
      scheduling: 'Scheduling',
      task: 'Task',
      taskDetail: 'Task detail',
      sessions: 'Session summaries',
      session: 'Session',
      sessionDetail: 'Session detail',
      owner: 'Owner node',
      attempt: 'Attempt',
      epoch: 'Lease epoch',
      prompt: 'Prompt',
      summary: 'Result summary',
      error: 'Error',
      timeline: 'Timeline',
      artifacts: 'Artifacts',
      createdAt: 'Created',
      updatedAt: 'Updated',
      finishedAt: 'Finished',
      expiresAt: 'Expires',
      time: 'Time',
      waitingReason: 'Waiting reason',
      approvals: 'Approvals',
      noApprovals: 'No pending approvals',
      tailscale: 'Tailscale connection',
      tailscaleDisabled: 'Tailscale ingress is disabled',
      tailscaleDisabledHint: 'Use the button to enable it. The default is the in-container Tailscale Funnel; it needs a Tailscale account and Funnel authorization.',
      tailscaleEnable: 'Enable Tailscale ingress',
      tailscaleDisable: 'Disable Tailscale ingress',
      tailscaleLockedHint: 'tailscale.enabled is pinned by config; remove it from the config to control this from the panel.',
      tailscaleToggleError: 'Could not toggle Tailscale: ',
      tailscaleStarting: 'Starting Tailscale…',
      tailscaleServing: 'Establishing Tailscale Funnel…',
      tailscaleListening: 'Tailscale ingress is ready',
      tailscaleNotInstalled: 'Tailscale CLI was not found (host direct mode). Install and sign in to Tailscale first.',
      tailscaleNotRunning: 'Tailscale is not connected or not signed in.',
      tailscaleNeedsLogin: 'Tailscale sign-in is required.',
      tailscaleLoginHint: 'Open the Tailscale login page and authorize; this status refreshes automatically.',
      tailscaleOpenLogin: 'Open Tailscale login page',
      tailscaleSetupHint: 'Tailscale still needs an additional authorization:',
      tailscaleOpenSetup: 'Open Tailscale authorization page',
      tailscaleFunnelSetup: 'Tailscale Funnel authorization is required.',
      tailscaleFunnelModeHint: 'In-container Funnel mode: the control host does not need Tailscale installed; workers connect to a public ts.net HTTPS endpoint with a token.',
      tailscaleComponentMissing: 'The Tailscale Funnel sidecar component was not found; check that the plugin dependencies are installed.',
      tailscaleFunnelError: 'Tailscale Funnel failed to start.',
      tailscaleSidecarExited: 'The Tailscale Funnel sidecar exited.',
      tailscaleNoIp: 'Tailscale is running but has no IPv4 address.',
      tailscaleCliError: 'Tailscale command failed.',
      tailscaleBindError: 'Tailscale ingress could not bind.',
      tailscaleRefresh: 'Re-check',
      tailscaleGenerateInvite: 'Generate worker invite',
      tailscaleInviteHint: 'Paste the join value in the worker’s Plugins → dsh-cluster page and restart; it can also go in cluster-worker.config.join.',
      tailscaleInviteWarning: 'The join value contains a per-node token; share it only with trusted nodes and revoke it from the node list.',
      tailscaleInviteError: 'Could not generate invite: ',
      tailscaleRefreshError: 'Could not refresh: ',
      tailscaleLoadError: 'Could not read Tailscale status: ',
      tailscaleSchedulerUrl: 'Scheduler URL',
      tailscaleJoin: 'join code',
      tailscaleCopy: 'Copy join',
      tailscaleCopied: 'Copied',
      joinTitle: 'Join as a worker',
      joinDescription: 'Paste the join code generated by the control node. After saving, restart DSH: this node switches to worker mode and its local meta/scheduler/panel roles stop starting.',
      joinSubmit: 'Save and prepare restart',
      joinSubmitting: 'Saving…',
      joinRestart: 'Saved. Restart DSH to activate worker mode.',
      joinRestartHint: 'This is a role switch: restarting disables the local control plane, then cluster-worker connects with the join code.',
      joinConfigured: 'This node is configured as a worker',
      joinConfiguredDescription: 'Worker connection settings are saved. Restart DSH to activate them; the current scheduler address is in the status card.',
      joinNotConfigured: 'Not configured as a worker',
      joinLeave: 'Remove worker configuration',
      joinLeaving: 'Removing…',
      joinLeft: 'Worker configuration removed. Restart DSH to restore local roles.',
      joinControlWarning: 'This node is currently running a local control plane (meta/scheduler/panel). After joining, restarting disables those roles and runs this node as a worker only.',
      joinConfirmControl: 'I understand and want to turn this node into a worker',
      joinTailscaleHint: 'This node must be able to reach the control node; Funnel mode normally does not require local Tailscale.',
      joinNodeIdHint: 'A node name is generated automatically and appears on the control panel after restart.',
      workerConfigTitle: 'Local worker configuration',
      workerConfigHint: 'Saving reloads cluster-worker through DSH; these settings apply only to this DSH instance.',
      workerConfigScopeHint: 'These settings belong to the worker serving this page; edit a remote worker on its own Worker page.',
      workerConfigAllowedRoots: 'Allowed roots (allowedRoots)',
      workerConfigAllowedRootsHint: 'One absolute path per line. Tasks can only be dispatched under these paths.',
      workerConfigMaxTasks: 'Maximum concurrent tasks',
      workerConfigApprovalPolicy: 'Approval policy',
      workerConfigApprovalAsk: 'Ask',
      workerConfigApprovalNever: 'Never ask',
      workerConfigAgentPreset: 'Agent preset',
      workerConfigAgentPresetHint: 'Leave empty to use the DSH default preset.',
      workerConfigProvider: 'Provider',
      workerConfigModel: 'Model',
      workerConfigModelHint: 'Provider and model must be supplied together; leave both empty to use the DSH default model.',
      workerConfigSave: 'Save configuration',
      workerConfigSaving: 'Saving…',
      workerConfigSavedState: 'Saved',
      workerConfigNoChanges: 'No changes',
      workerConfigDirty: 'Unsaved changes',
      workerConfigSaveFailed: 'Save failed',
      workerConfigSaved: 'Configuration saved; cluster-worker is reloading.',
      workerConfigSaveError: 'Could not save worker configuration: ',
      workerConfigLoadError: 'Could not read worker configuration: ',
      workerReportNow: 'Report now',
      workerReporting: 'Reporting…',
      workerReported: 'Reported once',
      workerReportInProgress: 'A report is already in progress',
      workerReportError: 'Could not report: ',
      pageTokenSection: 'Page proxy login',
      pageTokenHint: 'Used when the page proxy opens this node DSH page. It is captured automatically; retry here if it fails.',
      refreshPageToken: 'Refresh page login token',
      pageTokenRefreshing: 'Refreshing…',
      pageTokenRefreshed: 'Page login token captured',
      pageTokenMissing: 'Page login token is still unavailable',
      pageTokenError: 'Could not refresh the page login token: ',
      joinLoadError: 'Could not read connection state: ',
      joinActionError: 'Action failed: ',
      joinUnavailable: 'The worker role is not running, so connection state is unavailable. Enable cluster-worker in Plugins first.',
      approve: 'Approve',
      reject: 'Reject',
      followUp: 'Follow-up command',
      followUpPrompt: 'Continue this session…',
      followUpSubmit: 'Send',
      followUpSubmitting: 'Sending…',
      followUpError: 'Follow-up failed: ',
      actionError: 'Action failed: ',
      cancel: 'Cancel',
      canceling: 'Cancelling…',
      tool: 'Tool',
      callId: 'Call ID',
      decisions: 'Dispatch decisions',
      chosen: 'Chosen node',
      candidates: 'Candidates',
      filteredOut: 'Filtered out',
      scores: 'Scores',
      reason: 'Reason',
      activeLeases: 'Active leases',
      approvalNote: 'Tool calls that need approval wait here for approval or rejection; they close automatically on task cancellation, completion, or lease expiry.',
      newCommand: 'New task',
      newSession: 'New session',
      target: 'Run target',
      autoWorker: 'Auto-select worker',
      workspace: 'Workspace',
      defaultWorkspace: 'Default workspace (chosen by worker)',
      noWorkspaceReported: 'This worker has not reported workspaces; its default workspace will be used',
      autoTargetHint: 'Auto: the scheduler picks an online worker and uses its default workspace; the task may be reassigned on failure.',
      targetWorkerHint: 'Pinned: this session stays on the selected worker and workspace; tasks wait while it is offline.',
      workspaceGroupingHint: 'Workspaces come from the worker allowedRoots; the DSH session is grouped only when its cwd exactly matches a DSH workspace path.',
      advancedOptions: 'Model / advanced',
      submit: 'Send task',
      submitting: 'Submitting…',
      commandPrompt: 'Prompt to execute…',
      cwd: 'Working directory (optional, absolute)',
      provider: 'Provider (optional)',
      model: 'Model (optional)',
      submitError: 'Submit failed: ',
      providerModelPaired: 'Provider and model must be supplied together',
      openSession: 'Open session',
      openTask: 'Open task',
      previousPage: 'Previous',
      nextPage: 'Next',
      pageInfo: 'Page {page} / {pages}',
      pagination: 'Pagination',
      workbenches: 'Workspaces',
      workbenchTitle: 'Worker workspaces and sessions',
      selectWorker: 'Select worker',
      ungrouped: 'Ungrouped',
      history: 'History',
      noHistory: 'No history was reported for this session (it may be older or outside the report window).',
      reportedAt: 'Reported',
      noInventory: 'No worker has reported workspaces or sessions',
      noWorkspaceSessions: 'No sessions in this workspace',
      newTaskHere: 'New task in this workspace',
      continueSession: 'Continue this session',
      continuePrompt: 'Continue this session…',
      continueError: 'Continue failed: ',
      continueNote: 'Runs as a new cluster task on the selected worker and continues this DSH session.',
      historyLimited: 'History contains only the limited recent messages reported by the worker.',
      historyRoleUser: 'User',
      historyRoleAssistant: 'Assistant',
      historyRoleTool: 'Tool',
      historyRoleContext: 'Context',
      missingCwd: 'The workspace path for this session is unavailable',
      notAllowedRoot: 'This path is outside the worker allowedRoots, so tasks cannot be dispatched or continued here.',
      live: 'live',
      persisted: 'persisted',
      workbenchTruncated: 'Too many sessions; only the first portion was reported.',
      subagentsHidden: 'Hidden {count} subagent sessions (they are separate DSH sessions, not top-level sessions)',
      workerWorkbench: 'Worker workbench',
      openWorkerWorkbench: 'Workbench',
      openWorkerPage: 'DSH page',
      openWorkerPageNewTab: 'Open in new tab',
      openWorkerPagePopup: 'Open as popup',
      workerPageFrameHint: 'If this site blocks iframe embedding, use Open in new tab or Open as popup.',
      workerPageWindow: 'Worker DSH page',
      workerPageProxyUnavailable: 'The worker page proxy is not connected yet',
      workerPageTokenUnavailable: 'The worker has not reported its page login token yet; update and restart the worker.',
      workerPageHint: 'Opens the worker native DSH page through the control-side proxy; the browser needs no Tailscale.',
      loadFullHistory: 'Load full history',
      fullHistoryRequested: 'Full history requested',
      fullHistoryNotice: 'Showing full history (up to 1000 messages)',
      autoRefresh: 'Auto refresh',
      closeWindow: 'Close',
      continueSubmitted: 'Task created; open the cluster panel task list to follow it.',
      refreshHistory: 'Refresh history',
      historyRequested: 'History refresh requested',
      historyRequestError: 'History refresh failed: ',
      openWorkerPageAccess: 'Open worker DSH',
      workerPageAccessHint: 'Opens the full worker DSH page in a new tab; your browser must be on the worker Tailscale tailnet and signed in to DSH.',
      workerPageConfig: 'This worker has no page endpoint configured; configure pageAccess to open the full page here.',
      workerPageError: 'Worker page unavailable: ',
      loginWorkerTailscale: 'Login worker Tailscale',
      workerPageLoginHint: 'The worker Serve sidecar needs its first Tailscale login; after signing in in a new tab, the full page link appears here.',
      noNodes: 'No nodes yet',
      noTasks: 'No tasks yet',
      noDecisions: 'No dispatch decisions yet',
      noLeases: 'No active leases',
      noEvents: 'No events yet',
      noArtifacts: 'No artifacts yet',
      kind: 'Kind',
      name: 'Name',
      size: 'Size',
      models: 'Models',
      tools: 'Tools',
      tags: 'Tags',
      workspaces: 'Workspaces',
      hardware: 'Hardware',
      id: 'ID',
      queueDepth: 'Queue',
      cpu: 'CPU',
      memory: 'Memory',
      activeTasks: 'Active tasks',
      queuedTasks: 'Queued tasks',
      succeededTasks: 'Succeeded',
      failedTasks: 'Failed',
      status_online: 'Online',
      status_offline: 'Offline',
      status_draining: 'Draining',
      status_queued: 'Queued',
      status_dispatched: 'Dispatched',
      status_running: 'Running',
      status_succeeded: 'Succeeded',
      status_failed: 'Failed',
      status_retrying: 'Retrying',
      status_pending: 'Pending',
      status_completed: 'Completed',
      status_unassigned: 'Unassigned',
      status_waiting_approval: 'Waiting for approval',
      status_active: 'Active',
      status_expired: 'Expired',
      status_released: 'Released',
      status_cancelled: 'Cancelled',
      status_approved: 'Approved',
      status_rejected: 'Rejected',
    }

    const STATUS_TONE = {
      online: 'good',
      succeeded: 'good',
      completed: 'good',
      active: 'good',
      approved: 'good',
      failed: 'bad',
      rejected: 'bad',
      offline: 'bad',
      error: 'bad',
      expired: 'bad',
      cancelled: 'muted',
      queued: 'warn',
      dispatched: 'warn',
      running: 'warn',
      retrying: 'warn',
      pending: 'warn',
      draining: 'warn',
      waiting_approval: 'warn',
      released: 'muted',
      unassigned: 'muted',
    }

    const STYLES = `
      .dc-page { height: 100%; overflow: auto; box-sizing: border-box; padding: calc(20px + var(--dsh-frame-top-clearance, 0px)) 24px 48px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
      .dc-page * { box-sizing: border-box; }
      .dc-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
      .dc-title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; }
      .dc-subtitle { margin: 4px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .dc-header-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .dc-button { font: inherit; font-size: 12px; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); cursor: pointer; }
      .dc-button:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dc-button--primary { background: var(--dsw-alias-state-business-primary); border-color: transparent; color: var(--dsw-alias-label-primary-foreground); }
      .dc-button:disabled { opacity: 0.55; cursor: default; }
      .dc-live { font-size: 11px; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l2); padding: 3px 8px; border-radius: 999px; }
      .dc-live--on { color: var(--dsw-alias-state-success-primary); }
      .dc-live--off { color: var(--dsw-alias-state-warn-primary); }
      .dc-error { border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-bg-layer-1); padding: 10px 12px; border-radius: 10px; margin-bottom: 12px; white-space: pre-wrap; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
      .dc-card { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); border-radius: 12px; padding: 14px 16px; margin-bottom: 14px; }
      .dc-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; }
      .dc-card-head h2 { margin: 0; font-size: 14px; font-weight: 600; }
      .dc-muted { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
      .dc-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }
      .dc-stat { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); border-radius: 12px; padding: 12px 14px; }
      .dc-stat-label { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
      .dc-stat-value { font-size: 20px; font-weight: 600; margin-top: 4px; }
      .dc-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--dsw-alias-border-l2); margin-bottom: 14px; }
      .dc-tab { background: none; border: none; font: inherit; font-size: 13px; padding: 8px 12px; color: var(--dsw-alias-label-secondary); cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -1px; }
      .dc-tab--active { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-state-business-primary); font-weight: 600; }
      .dc-table-wrap { overflow-x: auto; }
      .dc-table { width: 100%; border-collapse: collapse; font-size: 12px; }
      .dc-table th { text-align: left; font-weight: 500; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); padding: 6px 8px; border-bottom: 1px solid var(--dsw-alias-border-l2); white-space: nowrap; }
      .dc-table td { padding: 7px 8px; border-bottom: 1px solid var(--dsw-alias-border-l1); vertical-align: top; }
      .dc-table tr:last-child td { border-bottom: none; }
      .dc-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; }
      .dc-pill { display: inline-flex; align-items: center; border: 1px solid currentColor; border-radius: 999px; padding: 1px 7px; font-size: 10.5px; line-height: 1.5; white-space: nowrap; }
      .dc-pill--good { color: var(--dsw-alias-state-success-primary); }
      .dc-pill--bad { color: var(--dsw-alias-state-error-primary); }
      .dc-pill--warn { color: var(--dsw-alias-state-warn-primary); }
      .dc-pill--info { color: var(--dsw-alias-state-business-primary); }
      .dc-pill--muted { color: var(--dsw-alias-label-tertiary); }
      .dc-caps { display: flex; flex-direction: column; gap: 2px; }
      .dc-task-row { width: 100%; display: flex; align-items: flex-start; gap: 10px; text-align: left; background: transparent; border: none; border-bottom: 1px solid var(--dsw-alias-border-l1); padding: 9px 2px; color: inherit; font: inherit; cursor: pointer; }
      .dc-task-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .dc-task-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .dc-task-prompt { font-size: 12.5px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
      .dc-task-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
      .dc-task-waiting { color: var(--dsw-alias-state-warn-primary); }
      .dc-detail { margin: 4px 0 14px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-base); }
      .dc-detail h3 { margin: 12px 0 6px; font-size: 12.5px; }
      .dc-detail h3:first-child { margin-top: 0; }
      .dc-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 6px 16px; }
      .dc-field { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
      .dc-field-label { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
      .dc-field-value { font-size: 12px; overflow-wrap: anywhere; }
      .dc-pre { margin: 6px 0; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); white-space: pre-wrap; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11.5px; max-height: 260px; overflow: auto; }
      .dc-event { display: grid; grid-template-columns: 74px minmax(110px, 150px) 1fr; gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 11.5px; }
      .dc-event:last-child { border-bottom: none; }
      .dc-event-time { color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
      .dc-event-type { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
      .dc-event-text { color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; white-space: pre-wrap; }
      .dc-event-text--error { color: var(--dsw-alias-state-error-primary); }
      .dc-events { max-height: 320px; overflow: auto; }
      .dc-link-button { background: none; border: none; padding: 0; color: var(--dsw-alias-link); font: inherit; cursor: pointer; text-align: left; text-decoration: underline; overflow-wrap: anywhere; }
      .dc-link-button:hover { color: var(--dsw-alias-state-business-primary); }
      .dc-artifacts { display: flex; flex-direction: column; gap: 4px; }
      .dc-artifact { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; font-size: 11.5px; }
      .dc-artifact a { color: var(--dsw-alias-link); }
      .dc-form { display: flex; flex-direction: column; gap: 8px; }
      .dc-form textarea, .dc-form input, .dc-form select { width: 100%; font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 8px 10px; resize: vertical; }
      .dc-form select { padding: 7px 8px; }
      .dc-form textarea { min-height: 68px; }
      .dc-form textarea:focus, .dc-form input:focus, .dc-form select:focus { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
      .dc-composer-prompt { min-height: 92px !important; max-height: 220px; resize: none !important; overflow: hidden; line-height: 1.55; }
      .dc-composer-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
      .dc-composer-field { display: flex; flex-direction: column; gap: 3px; flex: 1 1 210px; min-width: 0; color: var(--dsw-alias-label-tertiary); font-size: 10.5px; }
      .dc-composer-field > span { font-size: 10.5px; }
      .dc-composer-submit { margin-left: auto; }
      .dc-composer-hint { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 1.55; }
      .dc-advanced { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 6px 8px; }
      .dc-advanced > summary { cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
      .dc-advanced[open] > summary { margin-bottom: 8px; }
      .dc-pager { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
      .dc-pager > .dc-muted { margin-right: auto; }
      .dc-pager .dc-button { padding: 4px 8px; font-size: 11px; }
      .dc-workbench { display: grid; grid-template-columns: minmax(160px, 0.55fr) minmax(230px, 1fr) minmax(300px, 1.35fr); gap: 10px; }
      .dc-workbench-pane { min-width: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 10px; background: var(--dsw-alias-bg-base); }
      .dc-workbench-pane h3 { margin: 0 0 8px; font-size: 12px; }
      .dc-workbench-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
      .dc-workbench-head label { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-tertiary); font-size: 11px; }
      .dc-workbench-head select { max-width: 240px; font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 5px 7px; }
      .dc-workbench-list { display: flex; flex-direction: column; gap: 3px; max-height: 360px; overflow: auto; }
      .dc-workbench-option { width: 100%; text-align: left; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); padding: 7px 8px; font: inherit; font-size: 12px; cursor: pointer; }
      .dc-workbench-option:hover { background: var(--dsw-alias-bg-layer-1); }
      .dc-workbench-option[aria-pressed="true"] { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l2); }
      .dc-workbench-option small { display: block; color: var(--dsw-alias-label-tertiary); font-size: 10.5px; overflow-wrap: anywhere; margin-top: 2px; }
      .dc-workbench-option .dc-workbench-meta { display: flex; flex-wrap: wrap; gap: 4px 8px; margin-top: 3px; color: var(--dsw-alias-label-tertiary); font-size: 10.5px; }
      .dc-history { display: flex; flex-direction: column; gap: 8px; max-height: 320px; overflow: auto; margin-bottom: 10px; }
      .dc-history-msg { border-left: 2px solid var(--dsw-alias-border-l2); padding: 3px 8px; }
      .dc-history-msg--user { border-color: var(--dsw-alias-state-business-primary); }
      .dc-history-msg--assistant { border-color: var(--dsw-alias-state-success-primary, var(--dsw-alias-border-l2)); }
      .dc-history-msg--tool { border-color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-border-l2)); }
      .dc-history-msg--context { border-color: var(--dsw-alias-label-tertiary); }
      .dc-history-role { display: flex; justify-content: space-between; gap: 8px; color: var(--dsw-alias-label-tertiary); font-size: 10.5px; margin-bottom: 2px; }
      .dc-history-actions { display: flex; align-items: center; gap: 8px; flex: none; }
      .dc-history-time { color: var(--dsw-alias-label-tertiary); }
      .dc-history-toggle { border: none; background: none; padding: 0; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 10.5px; cursor: pointer; }
      .dc-history-toggle:hover { color: var(--dsw-alias-label-primary); }
      .dc-history-preview { display: block; width: 100%; border: none; background: none; padding: 1px 0; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11.5px; line-height: 1.55; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
      .dc-history-preview:hover { color: var(--dsw-alias-label-primary); }
      .dc-history-text { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 11.5px; line-height: 1.55; }
      .dc-workbench-empty { color: var(--dsw-alias-label-tertiary); font-size: 12px; padding: 6px 2px; }
      .dc-float-window { position: fixed; right: 24px; bottom: 24px; z-index: 9999; width: min(760px, calc(100vw - 32px)); height: min(640px, calc(100vh - 96px)); min-width: 360px; min-height: 300px; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-base); box-shadow: 0 16px 48px rgba(0, 0, 0, 0.28); resize: both; }
      .dc-float-window.dc-page-window { width: min(1080px, calc(100vw - 32px)); height: min(760px, calc(100vh - 96px)); }
      .dc-page-body { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0; }
      .dc-page-frame { flex: 1; width: 100%; height: 100%; min-height: 0; border: 0; display: block; background: #fff; }
      .dc-page-hint { padding: 7px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-tertiary); font-size: 11px; }
      .dc-float-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
      .dc-float-titles { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
      .dc-float-close { padding: 3px 8px; font-size: 11px; }
      .dc-float-body { flex: 1; min-height: 0; overflow: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
      .dc-float-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .dc-float-select { min-width: 160px; max-width: 100%; flex: 1; font: inherit; font-size: 12px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 5px 7px; }
      .dc-float-check { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
      .dc-float-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 11.5px; }
      .dc-float-history { min-width: 0; }
      .dc-float-window .dc-history { max-height: none; }
      .dc-float-continue { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; font-size: 12px; }
      .dc-float-continue > summary { cursor: pointer; color: var(--dsw-alias-label-secondary); }
      .dc-float-continue .dc-form { margin-top: 8px; }
      .dc-form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; }
      .dc-form-actions { display: flex; align-items: center; gap: 10px; justify-content: flex-start; }
      .dc-form-error { color: var(--dsw-alias-state-error-primary); font-size: 11.5px; overflow-wrap: anywhere; }
      .dc-decision { padding: 8px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .dc-decision:last-child { border-bottom: none; }
      .dc-decision-head { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; font-size: 12px; }
      .dc-decision-row { margin-top: 4px; font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
      .dc-empty { padding: 10px 2px; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
      .dc-session-row { padding: 9px 2px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
      .dc-session-row:last-child { border-bottom: none; }
      .dc-session-head { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
      @media (max-width: 980px) {
        .dc-workbench { grid-template-columns: 1fr; }
      }
      @media (max-width: 720px) {
        .dc-float-window { right: 8px; bottom: 8px; width: calc(100vw - 16px); height: min(80vh, 640px); }
        .dc-float-window.dc-page-window { width: calc(100vw - 16px); height: min(86vh, 760px); }
        .dc-page { padding: calc(14px + var(--dsh-frame-top-clearance, 0px)) 12px 36px; }
        .dc-event { grid-template-columns: 64px 1fr; }
        .dc-event-type, .dc-event-text { grid-column: 1 / -1; }
      }
    `

    const JOIN_STYLES = `
      .dc-worker-page { max-width: 1120px; margin: 0 auto; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.5; }
      .dc-worker-page * { box-sizing: border-box; }
      .dc-worker-hero { display: flex; align-items: center; gap: 12px; margin-bottom: 22px; }
      .dc-worker-hero-icon { display: grid; place-items: center; flex: none; width: 42px; height: 42px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-state-business-primary); }
      .dc-worker-hero-text { min-width: 0; flex: 1; }
      .dc-worker-hero .dc-title { margin: 0; font-size: 22px; line-height: 1.25; }
      .dc-worker-hero .dc-subtitle { margin: 4px 0 0; }
      .dc-worker-hero-status { margin-left: auto; }
      .dc-worker-layout { display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(250px, 0.7fr); gap: 16px; align-items: start; }
      .dc-worker-main { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
      .dc-worker-side { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
      .dc-worker-card { border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); padding: 20px; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04); }
      .dc-worker-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
      .dc-worker-card-head h2, .dc-worker-card > h2 { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
      .dc-worker-side .dc-worker-card { padding: 16px; }
      .dc-worker-side .dc-worker-card > h2 { margin-bottom: 10px; font-size: 13px; }
      .dc-worker-section { display: flex; flex-direction: column; gap: 12px; }
      .dc-worker-check { display: flex; gap: 9px; align-items: flex-start; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; cursor: pointer; }
      .dc-worker-check input { flex: none; width: 16px; height: 16px; margin: 1px 0 0; padding: 0; accent-color: var(--dsw-alias-state-business-primary); cursor: pointer; }
      .dc-worker-warning { border: 1px solid var(--dsw-alias-state-warn-primary); border-radius: 10px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 10px 12px; font-size: 12px; line-height: 1.55; }
      .dc-worker-join-input { min-height: 104px !important; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; line-height: 1.55; }
      .dc-worker-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
      .dc-worker-actions .dc-button { min-height: 32px; }
      .dc-worker-rows { display: flex; flex-direction: column; gap: 10px; }
      .dc-worker-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); }
      .dc-worker-row:first-child { padding-top: 0; border-top: 0; }
      .dc-worker-row-label { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
      .dc-worker-row-value { color: var(--dsw-alias-label-primary); font-size: 12px; text-align: right; overflow-wrap: anywhere; }
      .dc-worker-config-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
      .dc-worker-config-field > span { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .dc-worker-config-hint { color: var(--dsw-alias-label-tertiary); font-size: 11.5px; line-height: 1.5; }
      .dc-worker-config-roots { min-height: 78px !important; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; line-height: 1.55; }
      .dc-worker-save-state { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-tertiary); font-size: 11.5px; white-space: nowrap; }
      .dc-worker-save-state--dirty { color: var(--dsw-alias-label-secondary); }
      .dc-worker-save-state--saving { color: var(--dsw-alias-state-business-primary); }
      .dc-worker-save-state--saved { color: var(--dsw-alias-state-success-primary); }
      .dc-worker-save-state--error { color: var(--dsw-alias-state-error-primary); }
      .dc-worker-save-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
      .dc-worker-save-spinner { width: 12px; height: 12px; box-sizing: border-box; border: 2px solid color-mix(in srgb, currentColor 25%, transparent); border-top-color: currentColor; border-radius: 50%; animation: dc-worker-save-spin 0.8s linear infinite; }
      .dc-worker-save-check { width: 14px; height: 14px; }
      @keyframes dc-worker-save-spin { to { transform: rotate(360deg); } }
      .dc-worker-token-card .dc-muted { margin-bottom: 12px; }
      .dc-worker-remove { color: var(--dsw-alias-state-error-primary); }
      @media (max-width: 920px) {
        .dc-worker-layout { grid-template-columns: 1fr; }
        .dc-worker-hero { align-items: flex-start; flex-wrap: wrap; }
        .dc-worker-hero-status { margin-left: 54px; }
      }
    `

    function shortText(value, max = 140) {
      if (typeof value !== 'string') return ''
      const compact = value.replace(/\s+/g, ' ').trim()
      return compact.length > max ? `${compact.slice(0, max)}…` : compact
    }

    function isInjectedHistoryText(text) {
      return /<(system-reminder|available_skills|skill_content|skill_instructions)\b/i.test(text)
    }

    function HistoryMessage({ t, message }) {
      const text = typeof message?.text === 'string' ? message.text : ''
      const contextInjection = message?.role === 'user' && isInjectedHistoryText(text)
      const [open, setOpen] = useState(message?.role !== 'tool' && !contextInjection && text.length <= 360)
      const role = contextInjection
        ? 'context'
        : message?.role === 'assistant'
          ? 'assistant'
          : message?.role === 'tool'
            ? 'tool'
            : 'user'
      const roleLabel = t(role === 'context'
        ? 'historyRoleContext'
        : role === 'assistant'
          ? 'historyRoleAssistant'
          : role === 'tool'
            ? 'historyRoleTool'
            : 'historyRoleUser')
      return h('div', {
        className: `dc-history-msg dc-history-msg--${role}${open ? ' dc-history-msg--open' : ''}`,
      }, [
        h('div', { key: 'role', className: 'dc-history-role' }, [
          h('span', { key: 'name' }, roleLabel),
          h('span', { key: 'actions', className: 'dc-history-actions' }, [
            h('span', { key: 'time', className: 'dc-history-time' }, formatTime(message?.time)),
            h('button', {
              key: 'toggle',
              type: 'button',
              className: 'dc-history-toggle',
              'aria-expanded': open,
              onClick: () => setOpen(value => !value),
            }, open ? t('collapse') : t('expand')),
          ]),
        ]),
        open
          ? h('div', { key: 'text', className: 'dc-history-text' }, text)
          : h('button', {
            key: 'preview',
            type: 'button',
            className: 'dc-history-preview',
            onClick: () => setOpen(true),
          }, shortText(text, 140)),
      ])
    }

    function formatTime(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—'
      return new Date(ms).toLocaleString()
    }

    function formatClock(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—'
      return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    }

    function formatAge(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—'
      const total = Math.max(0, Math.floor(ms / 1000))
      if (total < 60) return `${total}s`
      if (total < 3600) return `${Math.floor(total / 60)}m ${total % 60}s`
      if (total < 86400) return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`
      return `${Math.floor(total / 86400)}d ${Math.floor((total % 86400) / 3600)}h`
    }

    function formatBytes(value) {
      const bytes = Number(value)
      if (!Number.isFinite(bytes) || bytes < 0) return '—'
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    }

    function formatPercent(value) {
      const number = Number(value)
      return Number.isFinite(number) ? `${Math.round(number * 100)}%` : '0%'
    }

    function formatFiltered(items) {
      if (!Array.isArray(items) || items.length === 0) return '—'
      return items.map(item => `${item.node_id}: ${(item.reasons || []).join('/')}`).join('; ')
    }

    function formatScores(scores) {
      const entries = Object.entries(scores || {})
      if (entries.length === 0) return '—'
      return entries.map(([nodeId, value]) => {
        const number = Number(value?.score ?? 0)
        return `${nodeId} ${Number.isFinite(number) ? number.toFixed(3) : '—'}`
      }).join(', ')
    }

    function taskDisplayStatus(task) {
      return task?.cancelled_at ? 'cancelled' : task?.status
    }

    function hardwareSummary(hardware) {
      if (!hardware || typeof hardware !== 'object') return '—'
      const parts = []
      const platform = [hardware.platform, hardware.arch].filter(Boolean).join('/')
      if (platform !== '') parts.push(platform)
      const cpus = Number(hardware.cpus)
      if (Number.isFinite(cpus) && cpus > 0) parts.push(`${cpus} CPU`)
      const memory = Number(hardware.memory_bytes ?? hardware.memoryBytes)
      if (Number.isFinite(memory) && memory > 0) parts.push(formatBytes(memory))
      if (parts.length === 0) return shortText(JSON.stringify(hardware), 80)
      return parts.join(' · ')
    }

    function eventSummary(event) {
      const payload = event?.payload ?? {}
      switch (event?.type) {
        case 'session/summary':
          if (payload.kind === 'assistant' || payload.kind === 'error') return payload.text ?? ''
          if (payload.kind === 'tool') return [payload.toolName, payload.callId].filter(Boolean).join(' · ')
          return JSON.stringify(payload)
        case 'task/queued':
          return payload.task_id ?? ''
        case 'task/dispatched':
          return [payload.node_id ? `→ ${payload.node_id}` : '', payload.lease_epoch !== undefined ? `epoch ${payload.lease_epoch}` : ''].filter(Boolean).join(' · ')
        case 'task/running':
          return [payload.node_id, payload.lease_epoch !== undefined ? `epoch ${payload.lease_epoch}` : ''].filter(Boolean).join(' · ')
        case 'task/succeeded':
          return payload.summary ?? ''
        case 'task/failed':
          return payload.error ?? payload.summary ?? ''
        case 'task/cancelled':
          return payload.reason ?? payload.error ?? ''
        case 'task/cancel-requested':
          return payload.reason ?? ''
        case 'task/retrying':
          return [payload.attempt !== undefined ? `attempt ${payload.attempt}` : '', payload.reason].filter(Boolean).join(' · ')
        case 'task/retried':
          return [payload.attempt !== undefined ? `attempt ${payload.attempt}` : '', payload.reason].filter(Boolean).join(' · ')
        case 'task/waiting':
          return [payload.reason, payload.filtered_out?.length ? `${payload.filtered_out.length} filtered` : ''].filter(Boolean).join(' · ')
        case 'approval/requested':
          return [payload.tool_name, payload.approval_id].filter(Boolean).join(' · ')
        case 'approval/decided':
          return [payload.decision, payload.tool_name].filter(Boolean).join(' · ')
        case 'approval/cancelled':
          return [payload.status, payload.reason].filter(Boolean).join(' · ')
        case 'artifact/created':
          return [payload.kind, payload.name, payload.size !== undefined ? formatBytes(payload.size) : ''].filter(Boolean).join(' · ')
        case 'node/registered':
          return payload.node_id ?? ''
        case 'node/online':
          return payload.node_id ?? ''
        case 'node/offline':
          return payload.node_id ?? ''
        case 'node/status':
          return `${payload.node_id ?? ''} → ${payload.status ?? ''}`
        default:
          try { return JSON.stringify(payload) } catch { return '' }
      }
    }

    function Pill({ t, status, label }) {
      return h('span', { className: `dc-pill dc-pill--${STATUS_TONE[status] ?? 'muted'}` }, label ?? t(`status_${status}`))
    }

    function field(key, label, value) {
      return h('div', { key, className: 'dc-field' }, [
        h('span', { key: 'label', className: 'dc-field-label' }, label),
        h('span', { key: 'value', className: 'dc-field-value' }, value),
      ])
    }

    function EventList({ t, events }) {
      if (!Array.isArray(events) || events.length === 0) return h('div', { className: 'dc-empty' }, t('noEvents'))
      return h('div', { className: 'dc-events' }, events.map(event => {
        const isError = event.type === 'task/failed' || event.payload?.kind === 'error'
        return h('div', { className: 'dc-event', key: event.event_id }, [
          h('span', { key: 'time', className: 'dc-event-time' }, formatClock(event.created_at)),
          h('span', { key: 'type', className: 'dc-event-type dc-mono' }, event.type),
          h('span', { key: 'text', className: isError ? 'dc-event-text dc-event-text--error' : 'dc-event-text' }, shortText(eventSummary(event), 1200)),
        ])
      }))
    }

    function ArtifactList({ t, artifacts }) {
      if (!Array.isArray(artifacts) || artifacts.length === 0) return h('div', { className: 'dc-empty' }, t('noArtifacts'))
      return h('div', { className: 'dc-artifacts' }, artifacts.map(artifact => h('div', { className: 'dc-artifact', key: artifact.artifact_id }, [
        h('a', {
          key: 'link',
          href: apiUrl(`/cluster/artifacts/${encodeURIComponent(artifact.artifact_id)}`),
          target: '_blank',
          rel: 'noreferrer',
        }, artifact.name ?? artifact.artifact_id),
        h('span', { key: 'kind', className: 'dc-muted' }, artifact.kind),
        h('span', { key: 'size', className: 'dc-muted' }, formatBytes(artifact.size)),
      ])))
    }

    function DecisionItem({ t, decision }) {
      return h('div', { className: 'dc-decision' }, [
        h('div', { key: 'head', className: 'dc-decision-head' }, [
          h('span', { key: 'chosen', className: 'dc-mono' }, `${t('chosen')}: ${decision.chosen_node}`),
          h('span', { key: 'epoch', className: 'dc-muted' }, `${t('epoch')} ${decision.lease_epoch}`),
          h('span', { key: 'time', className: 'dc-muted' }, formatTime(decision.decided_at)),
        ]),
        h('div', { key: 'candidates', className: 'dc-decision-row' }, `${t('candidates')}: ${(decision.candidates || []).join(', ') || '—'}`),
        h('div', { key: 'filtered', className: 'dc-decision-row' }, `${t('filteredOut')}: ${formatFiltered(decision.filtered_out)}`),
        h('div', { key: 'scores', className: 'dc-decision-row' }, `${t('scores')}: ${formatScores(decision.scores)}`),
        h('div', { key: 'reason', className: 'dc-decision-row' }, `${t('reason')}: ${decision.reason}`),
      ])
    }

    function WaitingDetails({ t, waiting }) {
      return h('div', { className: 'dc-decision' }, [
        h('div', { key: 'reason', className: 'dc-decision-row' }, `${t('reason')}: ${waiting.reason ?? '—'}`),
        h('div', { key: 'candidates', className: 'dc-decision-row' }, `${t('candidates')}: ${(waiting.candidates || []).join(', ') || '—'}`),
        h('div', { key: 'filtered', className: 'dc-decision-row' }, `${t('filteredOut')}: ${formatFiltered(waiting.filtered_out)}`),
        h('div', { key: 'scores', className: 'dc-decision-row' }, `${t('scores')}: ${formatScores(waiting.scores)}`),
      ])
    }

    function ApprovalItem({ t, approval, onDecision, busy, showActions = true }) {
      const canDecide = showActions && approval.status === 'pending' && typeof onDecision === 'function'
      const pillStatus = approval.status === 'pending' ? 'waiting_approval' : approval.status
      return h('div', { className: 'dc-decision' }, [
        h('div', { key: 'head', className: 'dc-decision-head' }, [
          h(Pill, { key: 'status', t, status: pillStatus }),
          h('span', { key: 'tool', className: 'dc-mono' }, `${t('tool')}: ${approval.tool_name ?? '—'}`),
          h('span', { key: 'time', className: 'dc-muted' }, formatTime(approval.created_at)),
        ]),
        h('div', { key: 'refs', className: 'dc-decision-row' }, [
          `${t('task')}: ${approval.task_id}`,
          `${t('session')}: ${approval.session_id ?? '—'}`,
        ].join(' · ')),
        approval.call_id ? h('div', { key: 'call', className: 'dc-decision-row dc-mono' }, `${t('callId')}: ${approval.call_id}`) : null,
        approval.reason ? h('div', { key: 'reason', className: 'dc-decision-row' }, `${t('reason')}: ${approval.reason}`) : null,
        approval.decided_at ? h('div', { key: 'decided', className: 'dc-decision-row' }, `${t('finishedAt')}: ${formatTime(approval.decided_at)}`) : null,
        canDecide ? h('div', { key: 'actions', className: 'dc-form-actions' }, [
          h('button', {
            key: 'approve',
            type: 'button',
            className: 'dc-button dc-button--primary',
            disabled: busy,
            onClick: () => onDecision(approval.approval_id, 'approved'),
          }, t('approve')),
          h('button', {
            key: 'reject',
            type: 'button',
            className: 'dc-button',
            disabled: busy,
            onClick: () => onDecision(approval.approval_id, 'rejected'),
          }, t('reject')),
        ]) : null,
      ].filter(Boolean))
    }

    function ApprovalList({ t, approvals, onDecision, busy, showActions = true }) {
      if (!Array.isArray(approvals) || approvals.length === 0) {
        return h('div', { className: 'dc-empty' }, t('noApprovals'))
      }
      return h('div', null, approvals.map(approval => h(ApprovalItem, {
        key: approval.approval_id,
        t,
        approval,
        onDecision,
        busy,
        showActions,
      })))
    }

    function TaskDetail({ t, detail, loading, error, onOpenSession, onCancel, onRetry, onDecisionApproval, busy }) {
      if (error) return h('div', { className: 'dc-form-error', role: 'alert' }, error)
      if (loading && !detail) return h('div', { className: 'dc-empty' }, t('loading'))
      if (!detail) return null
      const { task, decisions, leases, artifacts, events, approvals = [] } = detail
      const canCancel = ['queued', 'dispatched', 'running', 'retrying'].includes(task.status) && task.cancel_requested_at === null
      const canRetry = task.status === 'failed'
      const cancelling = task.status === 'running' && task.cancel_requested_at !== null
      const actionButtons = [
        canCancel ? h('button', {
          key: 'cancel',
          type: 'button',
          className: 'dc-button',
          disabled: busy,
          onClick: () => onCancel(task.task_id),
        }, t('cancel')) : null,
        cancelling ? h('span', { key: 'cancelling', className: 'dc-muted' }, t('canceling')) : null,
        canRetry ? h('button', {
          key: 'retry',
          type: 'button',
          className: 'dc-button dc-button--primary',
          disabled: busy,
          onClick: () => onRetry(task.task_id),
        }, t('retry')) : null,
      ].filter(Boolean)
      return h('div', null, [
        h('h3', { key: 'title' }, t('taskDetail')),
        h('div', { key: 'fields', className: 'dc-grid' }, [
          field('id', t('id'), h('span', { className: 'dc-mono' }, task.task_id)),
          field('status', t('status'), h(Pill, { t, status: taskDisplayStatus(task) })),
          field('session', t('session'), h('button', {
            type: 'button',
            className: 'dc-link-button',
            onClick: () => onOpenSession(task.session_id),
          }, task.session_id)),
          field('owner', t('owner'), task.target_node ?? '—'),
          field('target', t('target'), task.spec?.targetNode ?? '—'),
          field('workspace', t('workspace'), task.spec?.cwd ?? '—'),
          field('attempt', t('attempt'), String(task.attempt)),
          field('epoch', t('epoch'), String(task.lease_epoch)),
          field('created', t('createdAt'), formatTime(task.created_at)),
          field('finished', t('finishedAt'), formatTime(task.finished_at)),
        ]),
        actionButtons.length > 0 ? h('div', { key: 'actions', className: 'dc-form-actions' }, actionButtons) : null,
        h('div', { key: 'prompt', className: 'dc-field' }, [
          h('span', { key: 'label', className: 'dc-field-label' }, t('prompt')),
          h('pre', { key: 'value', className: 'dc-pre' }, task.spec?.prompt ?? ''),
        ]),
        task.waiting ? h('div', { key: 'waiting' }, [
          h('h3', { key: 'title' }, t('waitingReason')),
          h(WaitingDetails, { key: 'details', t, waiting: task.waiting }),
        ]) : null,
        task.result_summary ? h('div', { key: 'summary', className: 'dc-field' }, [
          h('span', { key: 'label', className: 'dc-field-label' }, t('summary')),
          h('pre', { key: 'value', className: 'dc-pre' }, task.result_summary),
        ]) : null,
        task.error ? h('div', { key: 'error', className: 'dc-field' }, [
          h('span', { key: 'label', className: 'dc-field-label' }, t('error')),
          h('pre', { key: 'value', className: 'dc-pre' }, task.error),
        ]) : null,
        approvals.length > 0 ? h('div', { key: 'approvals' }, [
          h('h3', { key: 'title' }, t('approvals')),
          h(ApprovalList, { key: 'list', t, approvals, onDecision: onDecisionApproval, busy }),
        ]) : null,
        h('h3', { key: 'decisions-title' }, t('decisions')),
        decisions.length === 0
          ? h('div', { key: 'decisions-empty', className: 'dc-empty' }, t('noDecisions'))
          : h('div', { key: 'decisions' }, decisions.map(decision => h(DecisionItem, { key: decision.decision_id, t, decision }))),
        h('h3', { key: 'leases-title' }, t('leases')),
        leases.length === 0
          ? h('div', { key: 'leases-empty', className: 'dc-empty' }, t('noLeases'))
          : h('div', { key: 'leases', className: 'dc-table-wrap' }, h('table', { className: 'dc-table' }, [
            h('thead', { key: 'head' }, h('tr', null, [t('epoch'), t('node'), t('status'), t('expiresAt')].map((label, index) => h('th', { key: index }, label)))),
            h('tbody', { key: 'body' }, leases.map(lease => h('tr', { key: lease.lease_epoch }, [
              h('td', { key: 'epoch', className: 'dc-mono' }, String(lease.lease_epoch)),
              h('td', { key: 'node', className: 'dc-mono' }, lease.node_id),
              h('td', { key: 'status' }, h(Pill, { t, status: lease.status })),
              h('td', { key: 'expires' }, formatTime(lease.expires_at)),
            ]))),
          ])),
        h('h3', { key: 'timeline-title' }, t('timeline')),
        h(EventList, { key: 'timeline', t, events }),
        h('h3', { key: 'artifacts-title' }, t('artifacts')),
        h(ArtifactList, { key: 'artifacts', t, artifacts }),
      ])
    }

    function SessionDetail({ t, detail, loading, error, onOpenTask, onFollowUp, onDecisionApproval, busy }) {
      const [followUp, setFollowUp] = useState('')
      const [followUpError, setFollowUpError] = useState(null)
      const [followUpBusy, setFollowUpBusy] = useState(false)
      if (error) return h('div', { className: 'dc-form-error', role: 'alert' }, error)
      if (loading && !detail) return h('div', { className: 'dc-empty' }, t('loading'))
      if (!detail) return null
      const { session, tasks, events, artifacts, approvals = [] } = detail
      const submitFollowUp = async event => {
        event.preventDefault()
        const prompt = followUp.trim()
        if (prompt === '' || followUpBusy) return
        setFollowUpBusy(true)
        setFollowUpError(null)
        try {
          const previous = tasks[tasks.length - 1]?.spec
          await onFollowUp(session.session_id, prompt, previous)
          setFollowUp('')
        } catch (caught) {
          setFollowUpError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setFollowUpBusy(false)
        }
      }
      return h('div', null, [
        h('h3', { key: 'title' }, t('sessionDetail')),
        h('div', { key: 'fields', className: 'dc-grid' }, [
          field('id', t('id'), h('span', { className: 'dc-mono' }, session.session_id)),
          field('status', t('status'), h(Pill, { t, status: session.status })),
          field('owner', t('owner'), session.owner_node ?? '—'),
          field('epoch', t('epoch'), String(session.lease_epoch)),
          field('created', t('createdAt'), formatTime(session.created_at)),
          field('updated', t('updatedAt'), formatTime(session.updated_at)),
        ]),
        h('h3', { key: 'tasks-title' }, t('tasks')),
        tasks.length === 0
          ? h('div', { key: 'tasks-empty', className: 'dc-empty' }, t('noTasks'))
          : h('div', { key: 'tasks' }, tasks.map(task => h('div', { key: task.task_id, className: 'dc-artifact' }, [
            h(Pill, { key: 'pill', t, status: taskDisplayStatus(task) }),
            h('button', {
              key: 'open',
              type: 'button',
              className: 'dc-link-button',
              onClick: () => onOpenTask(task.task_id),
            }, `${task.task_id} · ${shortText(task.spec?.prompt ?? '', 100)}`),
          ]))),
        approvals.length > 0 ? h('div', { key: 'approvals' }, [
          h('h3', { key: 'title' }, t('approvals')),
          h(ApprovalList, { key: 'list', t, approvals, onDecision: onDecisionApproval, busy }),
        ]) : null,
        h('h3', { key: 'followup-title' }, t('followUp')),
        h('form', { key: 'followup', className: 'dc-form', onSubmit: submitFollowUp }, [
          h('textarea', {
            key: 'prompt',
            value: followUp,
            onChange: event => setFollowUp(event.target.value),
            placeholder: t('followUpPrompt'),
            'aria-label': t('followUp'),
          }),
          h('div', { key: 'actions', className: 'dc-form-actions' }, h('button', {
            key: 'submit',
            type: 'submit',
            className: 'dc-button dc-button--primary',
            disabled: followUpBusy || followUp.trim() === '',
          }, followUpBusy ? t('followUpSubmitting') : t('followUpSubmit'))),
          followUpError ? h('div', { key: 'error', className: 'dc-form-error', role: 'alert' }, `${t('followUpError')}${followUpError}`) : null,
        ]),
        h('h3', { key: 'timeline-title' }, t('timeline')),
        h(EventList, { key: 'timeline', t, events }),
        h('h3', { key: 'artifacts-title' }, t('artifacts')),
        h(ArtifactList, { key: 'artifacts', t, artifacts }),
      ])
    }

    function NodesTable({ t, snapshot, onSetNodeStatus, onRevokeNode, onOpenWorker, onOpenWorkerPage, onDeleteNode, busy }) {
      if (snapshot.nodes.length === 0) return h('div', { className: 'dc-empty' }, t('noNodes'))
      const headers = [t('node'), t('status'), t('capabilities'), t('load'), t('heartbeat'), t('leases'), t('actions')]
      const capabilityLine = (key, label, values) => {
        const list = Array.isArray(values) ? values : []
        return h('span', { key, title: list.join(', ') || '—' }, `${label} (${list.length}): ${shortText(list.join(', '), 70) || '—'}`)
      }
      return h('div', { className: 'dc-table-wrap' }, h('table', { className: 'dc-table' }, [
        h('thead', { key: 'head' }, h('tr', null, headers.map((label, index) => h('th', { key: index }, label)))),
        h('tbody', { key: 'body' }, snapshot.nodes.map(node => {
          const caps = node.capabilities || {}
          const load = node.load || {}
          const canToggle = node.status === 'online' || node.status === 'draining'
          const nextStatus = node.status === 'online' ? 'draining' : 'online'
          const inventory = (Array.isArray(snapshot.node_inventories) ? snapshot.node_inventories : [])
            .find(item => item.node_id === node.node_id)
          const pageReady = inventory?.page_proxy === true
          const canDelete = node.status === 'offline' && (node.active_leases ?? 0) === 0
          return h('tr', { key: node.node_id }, [
            h('td', { key: 'id', className: 'dc-mono' }, node.node_id),
            h('td', { key: 'status' }, h(Pill, { t, status: node.status })),
            h('td', { key: 'caps' }, h('div', { className: 'dc-caps' }, [
              capabilityLine('models', t('models'), caps.models),
              capabilityLine('tools', t('tools'), caps.tools),
              capabilityLine('tags', t('tags'), caps.tags),
              capabilityLine('roots', t('workspaces'), caps.roots),
              h('span', { key: 'hardware', title: JSON.stringify(caps.hardware || {}) }, `${t('hardware')}: ${hardwareSummary(caps.hardware)}`),
            ])),
            h('td', { key: 'load' }, h('div', { className: 'dc-caps' }, [
              h('span', { key: 'queue' }, `${t('queueDepth')} ${load.queueDepth ?? 0}`),
              h('span', { key: 'cpu' }, `${t('cpu')} ${formatPercent(load.cpu)}`),
              h('span', { key: 'memory' }, `${t('memory')} ${formatPercent(load.memory)}`),
            ])),
            h('td', { key: 'heartbeat' }, formatAge(snapshot.now - node.last_heartbeat)),
            h('td', { key: 'leases' }, `${node.active_leases ?? 0} / ${node.max_tasks}`),
            h('td', { key: 'actions' }, h('div', { className: 'dc-form-actions' }, [
              canToggle ? h('button', {
                key: 'status',
                type: 'button',
                className: 'dc-button',
                disabled: busy,
                onClick: () => onSetNodeStatus(node.node_id, nextStatus),
              }, nextStatus === 'draining' ? t('drain') : t('resume')) : null,
              h('button', {
                key: 'revoke',
                type: 'button',
                className: 'dc-button',
                disabled: busy,
                title: t('revokeNodeToken'),
                onClick: () => onRevokeNode(node.node_id),
              }, t('revokeNodeToken')),
              h('button', {
                key: 'workbench',
                type: 'button',
                className: 'dc-button',
                onClick: () => onOpenWorker(node.node_id),
              }, t('openWorkerWorkbench')),
              canDelete ? h('button', {
                key: 'delete',
                type: 'button',
                className: 'dc-button',
                disabled: busy,
                onClick: () => onDeleteNode(node.node_id),
              }, t('deleteNode')) : null,
              h('button', {
                key: 'page',
                type: 'button',
                className: 'dc-button',
                disabled: busy || !pageReady,
                title: pageReady ? undefined : t('workerPageProxyUnavailable'),
                onClick: () => onOpenWorkerPage(node.node_id),
              }, t('openWorkerPage')),
            ].filter(Boolean))),
          ])
        })),
      ]))
    }

    function ActiveLeasesTable({ t, snapshot, onOpenTask, leases = snapshot.active_leases || [] }) {
      if (leases.length === 0) return h('div', { className: 'dc-empty' }, t('noLeases'))
      return h('div', { className: 'dc-table-wrap' }, h('table', { className: 'dc-table' }, [
        h('thead', { key: 'head' }, h('tr', null, [t('task'), t('node'), t('epoch'), t('expiresAt')].map((label, index) => h('th', { key: index }, label)))),
        h('tbody', { key: 'body' }, leases.map(lease => h('tr', { key: `${lease.task_id}:${lease.lease_epoch}` }, [
          h('td', { key: 'task' }, h('button', {
            type: 'button', className: 'dc-link-button dc-mono', onClick: () => onOpenTask(lease.task_id),
          }, lease.task_id)),
          h('td', { key: 'node', className: 'dc-mono' }, lease.node_id),
          h('td', { key: 'epoch', className: 'dc-mono' }, String(lease.lease_epoch)),
          h('td', { key: 'expires' }, formatAge(lease.expires_at - snapshot.now)),
        ]))),
      ]))
    }

    function Pager({ t, page, total, onPage }) {
      const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
      if (total <= PAGE_SIZE) return null
      return h('div', { className: 'dc-pager', role: 'navigation', 'aria-label': t('pagination') }, [
        h('span', { key: 'info', className: 'dc-muted' }, t('pageInfo', { page: page + 1, pages })),
        h('button', {
          key: 'prev',
          type: 'button',
          className: 'dc-button',
          disabled: page <= 0,
          onClick: () => onPage(Math.max(0, page - 1)),
        }, t('previousPage')),
        h('button', {
          key: 'next',
          type: 'button',
          className: 'dc-button',
          disabled: page >= pages - 1,
          onClick: () => onPage(Math.min(pages - 1, page + 1)),
        }, t('nextPage')),
      ])
    }

    function CommandForm({ t, form, setForm, nodes = [], submitting, error, onSubmit, open, onToggle }) {
      const update = key => event => setForm(previous => ({ ...previous, [key]: event.target.value }))
      const updateTarget = event => {
        const targetNode = event.target.value
        setForm(previous => ({ ...previous, targetNode, cwd: '' }))
      }
      const promptRef = useRef(null)
      const resizePrompt = () => {
        const element = promptRef.current
        if (element === null) return
        element.style.height = 'auto'
        element.style.height = `${Math.min(Math.max(element.scrollHeight, 92), 220)}px`
      }
      useEffect(resizePrompt, [form.prompt, open])
      const selectedTarget = nodes.find(node => node.node_id === form.targetNode)
      const roots = Array.isArray(selectedTarget?.capabilities?.roots) ? selectedTarget.capabilities.roots : []
      const targetHint = selectedTarget
        ? (roots.length === 0 ? `${t('targetWorkerHint')} ${t('noWorkspaceReported')}` : t('targetWorkerHint'))
        : t('autoTargetHint')

      return h('div', { className: 'dc-card' }, [
        h('div', { key: 'head', className: 'dc-card-head' }, [
          h('h2', { key: 'title' }, [
            t('newCommand'),
            ' ',
            h('span', { key: 'new-session', className: 'dc-pill dc-pill--info' }, t('newSession')),
          ]),
          h('button', {
            key: 'toggle',
            type: 'button',
            className: 'dc-button',
            'aria-expanded': open,
            'aria-controls': 'cluster-command-form',
            onClick: onToggle,
          }, open ? t('collapse') : t('expand')),
        ]),
        open ? h('form', { key: 'form', id: 'cluster-command-form', className: 'dc-form', onSubmit }, [
          h('textarea', {
            key: 'prompt',
            ref: promptRef,
            className: 'dc-composer-prompt',
            value: form.prompt,
            onChange: update('prompt'),
            onInput: resizePrompt,
            placeholder: t('commandPrompt'),
            'aria-label': t('prompt'),
            rows: 2,
          }),
          h('div', { key: 'composer-bar', className: 'dc-composer-bar' }, [
            h('label', { key: 'target', className: 'dc-composer-field' }, [
              h('span', { key: 'label' }, t('target')),
              h('select', {
                value: form.targetNode ?? '',
                onChange: updateTarget,
                'aria-label': t('target'),
              }, [
                h('option', { key: 'auto', value: '' }, t('autoWorker')),
                ...nodes.map(node => h('option', {
                  key: node.node_id,
                  value: node.node_id,
                }, node.status === 'online' ? node.node_id : `${node.node_id} · ${t(`status_${node.status}`)}`)),
              ]),
            ]),
            selectedTarget ? h('label', { key: 'workspace', className: 'dc-composer-field' }, [
              h('span', { key: 'label' }, t('workspace')),
              h('select', {
                value: roots.includes(form.cwd) ? form.cwd : '',
                onChange: update('cwd'),
                disabled: roots.length === 0,
                'aria-label': t('workspace'),
              }, roots.length === 0
                ? [h('option', { key: 'none', value: '' }, t('noWorkspaceReported'))]
                : [
                  h('option', { key: 'default', value: '' }, t('defaultWorkspace')),
                  ...roots.map(root => h('option', { key: root, value: root }, root)),
                ]),
            ]) : null,
            h('button', {
              key: 'submit',
              type: 'submit',
              className: 'dc-button dc-button--primary dc-composer-submit',
              disabled: submitting || form.prompt.trim() === '',
            }, submitting ? t('submitting') : t('submit')),
          ]),
          h('div', { key: 'hint', className: 'dc-composer-hint' }, targetHint),
          selectedTarget ? h('div', { key: 'workspace-hint', className: 'dc-composer-hint' }, t('workspaceGroupingHint')) : null,
          h('details', { key: 'advanced', className: 'dc-advanced' }, [
            h('summary', { key: 'summary' }, t('advancedOptions')),
            h('div', { key: 'models', className: 'dc-form-row' }, [
              h('input', {
                key: 'provider',
                value: form.provider,
                onChange: update('provider'),
                placeholder: t('provider'),
                'aria-label': t('provider'),
              }),
              h('input', {
                key: 'model',
                value: form.model,
                onChange: update('model'),
                placeholder: t('model'),
                'aria-label': t('model'),
              }),
            ]),
          ]),
          error ? h('div', { key: 'error', className: 'dc-form-error', role: 'alert' }, `${t('submitError')}${error}`) : null,
        ]) : null,
      ])
    }

    function TailscaleCard({ t, status, invite, error, busy, copied, onToggle, onInvite, onCopy }) {
      const reasonText = {
        disabled: t('tailscaleDisabled'),
        starting: t('tailscaleStarting'),
        serving: t('tailscaleServing'),
        listening: t('tailscaleListening'),
        'not-installed': t('tailscaleNotInstalled'),
        'needs-login': t('tailscaleNeedsLogin'),
        'not-running': t('tailscaleNotRunning'),
        'no-ipv4': t('tailscaleNoIp'),
        'cli-error': t('tailscaleCliError'),
        'bind-failed': t('tailscaleBindError'),
        'component-missing': t('tailscaleComponentMissing'),
        'funnel-setup': t('tailscaleFunnelSetup'),
        'sidecar-exited': t('tailscaleSidecarExited'),
        'sidecar-error': t('tailscaleFunnelError'),
        'local-server-error': t('tailscaleFunnelError'),
        'handler-missing': t('tailscaleFunnelError'),
        'state-directory-missing': t('tailscaleFunnelError'),
        'control-channel-failed': t('tailscaleFunnelError'),
      }[status.reason] ?? status.error ?? t('tailscaleFunnelError')
      const listening = status.reason === 'listening' && typeof status.ingress?.schedulerUrl === 'string'
      return h('div', { className: 'dc-field' }, [
        h('div', { key: 'message', className: 'dc-field-value' }, reasonText),
        status.mode === 'funnel'
          ? h('div', { key: 'mode-hint', className: 'dc-muted' }, t('tailscaleFunnelModeHint'))
          : null,
        status.loginUrl
          ? h('div', { key: 'login', className: 'dc-field' }, [
            h('div', { key: 'hint', className: 'dc-muted' }, t('tailscaleLoginHint')),
            h('a', { key: 'open', href: status.loginUrl, target: '_blank', rel: 'noreferrer', className: 'dc-button' }, t('tailscaleOpenLogin')),
          ])
          : null,
        status.setupUrl
          ? h('div', { key: 'setup', className: 'dc-field' }, [
            h('div', { key: 'hint', className: 'dc-muted' }, t('tailscaleSetupHint')),
            h('a', { key: 'open', href: status.setupUrl, target: '_blank', rel: 'noreferrer', className: 'dc-button' }, t('tailscaleOpenSetup')),
          ])
          : null,
        !status.locked && status.reason === 'disabled'
          ? h('div', { key: 'enabled-hint', className: 'dc-muted' }, t('tailscaleDisabledHint'))
          : null,
        status.locked
          ? h('div', { key: 'locked-hint', className: 'dc-muted' }, t('tailscaleLockedHint'))
          : null,
        !status.locked ? h('div', { key: 'toggle-actions', className: 'dc-form-actions' }, h('button', {
          key: 'toggle',
          type: 'button',
          className: status.enabled ? 'dc-button' : 'dc-button dc-button--primary',
          disabled: busy,
          onClick: () => onToggle(!status.enabled),
        }, status.enabled ? t('tailscaleDisable') : t('tailscaleEnable'))) : null,
        status.reason !== 'listening' && status.error
          ? h('div', { key: 'detail', className: 'dc-form-error' }, status.error)
          : null,
        listening ? h('div', { key: 'url', className: 'dc-field' }, [
          h('span', { key: 'label', className: 'dc-field-label' }, t('tailscaleSchedulerUrl')),
          h('pre', { key: 'value', className: 'dc-pre' }, status.ingress.schedulerUrl),
        ]) : null,
        listening ? h('div', { key: 'actions', className: 'dc-form-actions' }, [
          h('button', {
            key: 'invite',
            type: 'button',
            className: 'dc-button dc-button--primary',
            disabled: busy,
            onClick: onInvite,
          }, t('tailscaleGenerateInvite')),
        ]) : null,
        invite?.join ? h('div', { key: 'invite' }, [
          h('span', { key: 'code-label', className: 'dc-field-label' }, t('tailscaleJoin')),
          h('pre', { key: 'code', className: 'dc-pre' }, invite.join),
          h('div', { key: 'invite-actions', className: 'dc-form-actions' }, h('button', {
            key: 'copy',
            type: 'button',
            className: 'dc-button',
            disabled: busy,
            onClick: onCopy,
          }, copied ? t('tailscaleCopied') : t('tailscaleCopy'))),
          h('div', { key: 'invite-hint', className: 'dc-muted' }, t('tailscaleInviteHint')),
          h('div', { key: 'invite-warning', className: 'dc-form-error' }, t('tailscaleInviteWarning')),
        ]) : null,
        error ? h('div', { key: 'error', className: 'dc-form-error', role: 'alert' }, error) : null,
      ].filter(Boolean))
    }

    const UNGROUPED_WORKSPACE = '__ungrouped__'

    function WorkbenchView({ t, snapshot, onNewTask, onContinue, onRefreshHistory }) {
      const inventories = Array.isArray(snapshot.node_inventories) ? snapshot.node_inventories : []
      const [workerId, setWorkerId] = useState(null)
      const [workspaceId, setWorkspaceId] = useState(null)
      const [sessionId, setSessionId] = useState(null)
      const [sessionPage, setSessionPage] = useState(0)
      const [prompt, setPrompt] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [refreshBusy, setRefreshBusy] = useState(false)
      const [refreshNotice, setRefreshNotice] = useState(null)

      if (inventories.length === 0) {
        return h('section', { className: 'dc-card' }, [
          h('h2', { key: 'title' }, t('workbenchTitle')),
          h('div', { key: 'empty', className: 'dc-empty' }, t('noInventory')),
        ])
      }

      const activeWorker = inventories.find(inventory => inventory.node_id === workerId) ?? inventories[0]
      const workspaces = Array.isArray(activeWorker.workspaces) ? activeWorker.workspaces : []
      const sessions = Array.isArray(activeWorker.sessions) ? activeWorker.sessions : []
      const knownWorkspaces = new Set(workspaces.map(workspace => workspace.id))
      const workspaceAvailable = workspaceId === UNGROUPED_WORKSPACE || workspaces.some(workspace => workspace.id === workspaceId)
      const activeWorkspaceId = workspaceId !== null && workspaceAvailable
        ? workspaceId
        : (workspaces[0]?.id ?? UNGROUPED_WORKSPACE)
      const activeWorkspace = workspaces.find(workspace => workspace.id === activeWorkspaceId) ?? null
      const ungroupedSessions = sessions.filter(session => session.workspace_id == null || !knownWorkspaces.has(session.workspace_id))
      const workspaceSessions = activeWorkspaceId === UNGROUPED_WORKSPACE
        ? ungroupedSessions
        : sessions.filter(session => session.workspace_id === activeWorkspaceId)
      const pages = Math.max(1, Math.ceil(workspaceSessions.length / PAGE_SIZE))
      const currentPage = Math.min(sessionPage, pages - 1)
      const visibleSessions = workspaceSessions.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
      const activeSession = workspaceSessions.find(session => session.session_id === sessionId)
        ?? visibleSessions[0]
        ?? null
      const sessionCwd = activeSession?.cwd ?? activeWorkspace?.path ?? null
      const newTaskCwd = activeWorkspace === null ? activeSession?.cwd ?? null : activeWorkspace.path
      const newTaskAllowed = activeWorkspace === null ? activeSession?.allowed !== false : activeWorkspace.allowed !== false
      const continueAllowed = activeSession !== null && activeSession.allowed !== false
      const history = Array.isArray(activeSession?.history) ? activeSession.history : null
      const pageUrl = typeof activeWorker.page_url === 'string' ? activeWorker.page_url : null
      const pageError = typeof activeWorker.page_error === 'string' ? activeWorker.page_error : null
      const pageLoginUrl = typeof activeWorker.page_login_url === 'string' ? activeWorker.page_login_url : null

      const changeWorker = event => {
        setWorkerId(event.target.value)
        setWorkspaceId(null)
        setSessionId(null)
        setSessionPage(0)
        setPrompt('')
        setError(null)
        setRefreshNotice(null)
      }
      const changeWorkspace = nextId => {
        setWorkspaceId(nextId)
        setSessionId(null)
        setSessionPage(0)
        setPrompt('')
        setError(null)
        setRefreshNotice(null)
      }
      const refreshHistory = async (full = false) => {
        if (refreshBusy || activeSession === null) return
        setRefreshBusy(true)
        setRefreshNotice(null)
        try {
          await onRefreshHistory({
            nodeId: activeWorker.node_id,
            sessionId: activeSession.session_id,
            full: full === true,
          })
          setRefreshNotice({ kind: 'ok', text: t(full ? 'fullHistoryRequested' : 'historyRequested') })
        } catch (caught) {
          setRefreshNotice({ kind: 'error', text: `${t('historyRequestError')}${caught instanceof Error ? caught.message : String(caught)}` })
        } finally {
          setRefreshBusy(false)
        }
      }
      const submitContinue = async event => {
        event.preventDefault()
        if (busy || activeSession === null) return
        const text = prompt.trim()
        if (text === '') return
        if (typeof sessionCwd !== 'string' || sessionCwd.length === 0) {
          setError(t('missingCwd'))
          return
        }
        setBusy(true)
        setError(null)
        try {
          await onContinue({
            nodeId: activeWorker.node_id,
            cwd: sessionCwd,
            sessionId: activeSession.session_id,
            prompt: text,
          })
          setPrompt('')
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setBusy(false)
        }
      }

      return h('section', { className: 'dc-card' }, [
        h('div', { key: 'head', className: 'dc-card-head' }, [
          h('h2', { key: 'title' }, t('workbenchTitle')),
          h('span', { key: 'reported', className: 'dc-muted' }, `${t('reportedAt')} ${formatTime(activeWorker.received_at)}`),
          h('button', {
            key: 'page',
            type: 'button',
            className: 'dc-button',
            disabled: activeWorker.page_proxy !== true,
            title: activeWorker.page_proxy === true ? undefined : t('workerPageProxyUnavailable'),
            onClick: () => workerFloat.open(activeWorker.node_id, 'page'),
          }, t('openWorkerPage')),
        ]),
        h('div', { key: 'worker-row', className: 'dc-workbench-head' }, [
          h('label', { key: 'worker', className: 'dc-workbench-head' }, [
            t('selectWorker'),
            h('select', {
              value: activeWorker.node_id,
              onChange: changeWorker,
              'aria-label': t('selectWorker'),
            }, inventories.map(inventory => h('option', { key: inventory.node_id, value: inventory.node_id }, inventory.node_id))),
          ]),
          activeWorker.truncated
            ? h('span', { key: 'truncated', className: 'dc-muted' }, t('workbenchTruncated'))
            : null,
          (activeWorker.subagent_total ?? 0) > 0
            ? h('span', { key: 'subagents', className: 'dc-muted' }, t('subagentsHidden', { count: activeWorker.subagent_total }))
            : null,
          pageUrl === null
            ? (pageLoginUrl === null
              ? null
              : h('a', {
                key: 'page-login',
                href: pageLoginUrl,
                target: '_blank',
                rel: 'noreferrer noopener',
                className: 'dc-button',
              }, t('loginWorkerTailscale')))
            : h('a', {
              key: 'page',
              href: pageUrl,
              target: '_blank',
              rel: 'noreferrer noopener',
              className: 'dc-button',
            }, t('openWorkerPageAccess')),
        ]),
        pageUrl !== null
          ? h('div', { key: 'page-hint', className: 'dc-muted' }, t('workerPageAccessHint'))
          : pageLoginUrl !== null
            ? h('div', { key: 'page-login-hint', className: 'dc-muted' }, t('workerPageLoginHint'))
            : pageError !== null
              ? h('div', { key: 'page-error', className: 'dc-muted' }, `${t('workerPageError')}${pageError}`)
              : activeWorker.page_mode === 'off'
                ? h('div', { key: 'page-off', className: 'dc-muted' }, t('workerPageConfig'))
                : null,
        h('div', { key: 'grid', className: 'dc-workbench' }, [
          h('aside', { key: 'workspaces', className: 'dc-workbench-pane' }, [
            h('h3', { key: 'title' }, t('workspaces')),
            h('div', { key: 'list', className: 'dc-workbench-list' }, [
              ...workspaces.map(workspace => h('button', {
                key: workspace.id,
                type: 'button',
                className: 'dc-workbench-option',
                'aria-pressed': activeWorkspaceId === workspace.id,
                onClick: () => changeWorkspace(workspace.id),
              }, [
                h('span', { key: 'title' }, workspace.title || workspace.id),
                h('small', { key: 'path' }, workspace.path || '—'),
                h('span', { key: 'count', className: 'dc-workbench-meta' }, `${t('sessions')}: ${sessions.filter(session => session.workspace_id === workspace.id).length}${workspace.allowed === false ? ` · ${t('notAllowedRoot')}` : ''}`),
              ])),
              h('button', {
                key: UNGROUPED_WORKSPACE,
                type: 'button',
                className: 'dc-workbench-option',
                'aria-pressed': activeWorkspaceId === UNGROUPED_WORKSPACE,
                onClick: () => changeWorkspace(UNGROUPED_WORKSPACE),
              }, [
                h('span', { key: 'title' }, t('ungrouped')),
                h('span', { key: 'count', className: 'dc-workbench-meta' }, `${t('sessions')}: ${ungroupedSessions.length}`),
              ]),
            ]),
          ]),
          h('section', { key: 'sessions', className: 'dc-workbench-pane' }, [
            h('h3', { key: 'title' }, t('sessions')),
            workspaceSessions.length === 0
              ? h('div', { key: 'empty', className: 'dc-workbench-empty' }, t('noWorkspaceSessions'))
              : h('div', { key: 'list', className: 'dc-workbench-list' }, visibleSessions.map(session => h('button', {
                key: session.session_id,
                type: 'button',
                className: 'dc-workbench-option',
                'aria-pressed': activeSession?.session_id === session.session_id,
                onClick: () => { setSessionId(session.session_id); setError(null); setRefreshNotice(null) },
              }, [
                h('span', { key: 'title' }, session.title || session.session_id),
                h('small', { key: 'cwd' }, session.cwd || '—'),
                h('span', { key: 'meta', className: 'dc-workbench-meta' }, [
                  h('span', { key: 'id', className: 'dc-mono' }, session.session_id),
                  session.live ? h('span', { key: 'live' }, t('live')) : null,
                  session.persisted ? h('span', { key: 'persisted' }, t('persisted')) : null,
                ].filter(Boolean)),
              ]))),
            h(Pager, {
              key: 'pager',
              t,
              page: currentPage,
              total: workspaceSessions.length,
              onPage: page => {
                setSessionPage(page)
                setSessionId(null)
                setRefreshNotice(null)
              },
            }),
          ]),
          h('section', { key: 'history', className: 'dc-workbench-pane' }, [
            h('div', { key: 'history-head', className: 'dc-card-head' }, [
              h('h3', { key: 'title' }, t('history')),
              activeSession === null
                ? null
                : h('button', {
                  key: 'refresh',
                  type: 'button',
                  className: 'dc-button',
                  disabled: refreshBusy,
                  onClick: () => { void refreshHistory(activeSession.history_full === true) },
                }, t('refreshHistory')),
                activeSession === null
                  ? null
                  : h('button', {
                    key: 'full',
                    type: 'button',
                    className: 'dc-button',
                    disabled: refreshBusy,
                    onClick: () => { void refreshHistory(true) },
                  }, t('loadFullHistory')),
            ]),
            activeSession === null
              ? h('div', { key: 'empty', className: 'dc-workbench-empty' }, t('noWorkspaceSessions'))
              : h('div', { key: 'content' }, [
                h('div', { key: 'session', className: 'dc-muted' }, `${activeSession.title || activeSession.session_id} · ${sessionCwd ?? '—'}`),
                h('div', { key: 'notice', className: 'dc-muted' }, activeSession.history_full === true ? t('fullHistoryNotice') : t('historyLimited')),
                refreshNotice === null
                  ? null
                  : h('div', {
                    key: 'refresh-notice',
                    className: refreshNotice.kind === 'error' ? 'dc-form-error' : 'dc-muted',
                    role: refreshNotice.kind === 'error' ? 'alert' : undefined,
                  }, refreshNotice.text),
                history === null
                  ? h('div', { key: 'no-history', className: 'dc-workbench-empty' }, t('noHistory'))
                  : h('div', { key: 'history', className: 'dc-history' }, history.length === 0
                    ? h('div', { key: 'empty', className: 'dc-workbench-empty' }, t('noHistory'))
                    : history.map((message, index) => h(HistoryMessage, {
                      key: `${message.role}-${message.seq ?? index}-${index}`,
                      t,
                      message,
                    }))),
                h('div', { key: 'new-actions', className: 'dc-form-actions' }, [
                  h('button', {
                    key: 'new-task',
                    type: 'button',
                    className: 'dc-button',
                    disabled: busy || !newTaskAllowed || typeof newTaskCwd !== 'string' || newTaskCwd.length === 0,
                    onClick: () => onNewTask(activeWorker.node_id, newTaskCwd),
                  }, t('newTaskHere')),
                ]),
                h('form', { key: 'continue', className: 'dc-form', onSubmit: submitContinue }, [
                  h('textarea', {
                    key: 'prompt',
                    value: prompt,
                    onChange: event => setPrompt(event.target.value),
                    placeholder: t('continuePrompt'),
                    'aria-label': t('continuePrompt'),
                  }),
                  h('div', { key: 'actions', className: 'dc-form-actions' }, [
                    h('button', {
                      key: 'submit',
                      type: 'submit',
                      className: 'dc-button dc-button--primary',
                      disabled: busy || !continueAllowed || prompt.trim() === '' || typeof sessionCwd !== 'string' || sessionCwd.length === 0,
                    }, busy ? t('submitting') : t('continueSession')),
                  ]),
                  h('div', { key: 'note', className: 'dc-muted' }, t('continueNote')),
                  !continueAllowed || !newTaskAllowed ? h('div', { key: 'allowed-note', className: 'dc-muted' }, t('notAllowedRoot')) : null,
                  error ? h('div', { key: 'error', className: 'dc-form-error', role: 'alert' }, `${t('continueError')}${error}`) : null,
                ]),
              ]),
          ]),
        ]),
      ])
    }

    function WorkerMiniWindow({ t, snapshot, nodeId, onClose, onRefreshHistory, onContinue }) {
      const [sessionId, setSessionId] = useState(null)
      const [autoRefresh, setAutoRefresh] = useState(true)
      const [refreshBusy, setRefreshBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [prompt, setPrompt] = useState('')
      const [continueBusy, setContinueBusy] = useState(false)
      const [continueError, setContinueError] = useState(null)
      const [continueNotice, setContinueNotice] = useState(null)

      const inventory = (Array.isArray(snapshot?.node_inventories) ? snapshot.node_inventories : [])
        .find(item => item.node_id === nodeId)
      const sessions = Array.isArray(inventory?.sessions) ? inventory.sessions : []
      const workspaces = Array.isArray(inventory?.workspaces) ? inventory.workspaces : []
      const activeSession = sessions.find(session => session.session_id === sessionId) ?? sessions[0] ?? null
      const workspace = workspaces.find(item => item.id === activeSession?.workspace_id) ?? null
      const sessionCwd = activeSession?.cwd ?? workspace?.path ?? null
      const continueAllowed = activeSession !== null
        && activeSession.allowed !== false
        && typeof sessionCwd === 'string'
        && sessionCwd.length > 0
      const history = Array.isArray(activeSession?.history) ? activeSession.history : null
      const historyFull = activeSession?.history_full === true
      const workspaceById = new Map(workspaces.map(item => [item.id, item]))

      useEffect(() => {
        if (!autoRefresh || activeSession === null) return undefined
        const timer = setInterval(() => {
          void onRefreshHistory({
            nodeId,
            sessionId: activeSession.session_id,
            full: activeSession.history_full === true,
          }).catch(() => {})
        }, 10_000)
        return () => clearInterval(timer)
      }, [autoRefresh, activeSession?.session_id, activeSession?.history_full, nodeId])

      const requestHistory = async full => {
        if (activeSession === null || refreshBusy) return
        setRefreshBusy(true)
        setNotice(null)
        try {
          await onRefreshHistory({
            nodeId,
            sessionId: activeSession.session_id,
            full: full === true,
          })
          setNotice({ kind: 'ok', text: t(full ? 'fullHistoryRequested' : 'historyRequested') })
        } catch (caught) {
          setNotice({ kind: 'error', text: `${t('historyRequestError')}${caught instanceof Error ? caught.message : String(caught)}` })
        } finally {
          setRefreshBusy(false)
        }
      }

      const submitContinue = async event => {
        event.preventDefault()
        if (continueBusy || activeSession === null) return
        const text = prompt.trim()
        if (text === '' || !continueAllowed) return
        setContinueBusy(true)
        setContinueError(null)
        setContinueNotice(null)
        try {
          await onContinue({
            nodeId,
            cwd: sessionCwd,
            sessionId: activeSession.session_id,
            prompt: text,
          })
          setPrompt('')
          setContinueNotice(t('continueSubmitted'))
        } catch (caught) {
          setContinueError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setContinueBusy(false)
        }
      }

      const historyMessages = history === null || history.length === 0
        ? h('div', { key: 'empty', className: 'dc-workbench-empty' }, t('noHistory'))
        : h('div', { key: 'history', className: 'dc-history' }, history.map((message, index) => h(HistoryMessage, {
          key: `${message.role}-${message.seq ?? index}-${index}`,
          t,
          message,
        })))

      return h('div', {
        className: 'dc-float-window',
        role: 'dialog',
        'aria-label': `${t('workerWorkbench')} · ${nodeId}`,
        'aria-modal': false,
      }, [
        h('div', { key: 'head', className: 'dc-float-head' }, [
          h('div', { key: 'titles', className: 'dc-float-titles' }, [
            h('strong', { key: 'title' }, t('workerWorkbench')),
            h('span', { key: 'node', className: 'dc-mono dc-muted' }, nodeId),
          ]),
          h('button', {
            key: 'close',
            type: 'button',
            className: 'dc-button dc-float-close',
            'aria-label': t('closeWindow'),
            onClick: onClose,
          }, t('closeWindow')),
        ]),
        inventory === undefined
          ? h('div', { key: 'empty', className: 'dc-float-body' }, [
            h('div', { key: 'empty-text', className: 'dc-empty' }, t('noInventory')),
          ])
          : activeSession === null
            ? h('div', { key: 'empty', className: 'dc-float-body' }, [
              h('div', { key: 'empty-text', className: 'dc-empty' }, t('noWorkspaceSessions')),
            ])
            : h('div', { key: 'body', className: 'dc-float-body' }, [
            h('div', { key: 'toolbar', className: 'dc-float-toolbar' }, [
              h('select', {
                key: 'session',
                value: activeSession.session_id,
                className: 'dc-float-select',
                'aria-label': t('sessions'),
                onChange: event => {
                  setSessionId(event.target.value)
                  setNotice(null)
                  setContinueError(null)
                  setContinueNotice(null)
                },
              }, sessions.map(session => {
                const ws = session.workspace_id === null ? null : workspaceById.get(session.workspace_id)
                const label = `${ws?.title ?? t('ungrouped')} · ${session.title || session.session_id}`
                return h('option', { key: session.session_id, value: session.session_id }, label)
              })),
              h('button', {
                key: 'refresh',
                type: 'button',
                className: 'dc-button',
                disabled: refreshBusy,
                onClick: () => { void requestHistory(historyFull) },
              }, t('refreshHistory')),
              h('button', {
                key: 'full',
                type: 'button',
                className: 'dc-button',
                disabled: refreshBusy,
                onClick: () => { void requestHistory(true) },
              }, t('loadFullHistory')),
              h('label', { key: 'auto', className: 'dc-float-check' }, [
                h('input', {
                  type: 'checkbox',
                  checked: autoRefresh,
                  onChange: event => setAutoRefresh(event.target.checked),
                }),
                t('autoRefresh'),
              ]),
            ]),
            h('div', { key: 'metadata', className: 'dc-float-meta' }, [
              h('strong', { key: 'title' }, activeSession.title || activeSession.session_id),
              h('span', { key: 'id', className: 'dc-mono dc-muted' }, activeSession.session_id),
              h('span', { key: 'cwd', className: 'dc-muted' }, sessionCwd || '—'),
              activeSession.live ? h('span', { key: 'live', className: 'dc-pill dc-pill--good' }, t('live')) : null,
              activeSession.persisted ? h('span', { key: 'persisted', className: 'dc-pill dc-pill--muted' }, t('persisted')) : null,
            ].filter(Boolean)),
            h('div', { key: 'history-meta', className: 'dc-muted' }, historyFull ? t('fullHistoryNotice') : t('historyLimited')),
            (inventory?.subagent_total ?? 0) > 0
              ? h('div', { key: 'subagents', className: 'dc-muted' }, t('subagentsHidden', { count: inventory.subagent_total }))
              : null,
            notice === null
              ? null
              : h('div', {
                key: 'notice',
                className: notice.kind === 'error' ? 'dc-form-error' : 'dc-muted',
                role: notice.kind === 'error' ? 'alert' : undefined,
              }, notice.text),
            h('div', { key: 'history', className: 'dc-float-history' }, historyMessages),
            h('details', { key: 'continue', className: 'dc-float-continue' }, [
              h('summary', { key: 'summary' }, t('continueSession')),
              continueAllowed
                ? h('form', { key: 'form', className: 'dc-form', onSubmit: submitContinue }, [
                  h('textarea', {
                    key: 'prompt',
                    value: prompt,
                    onChange: event => setPrompt(event.target.value),
                    placeholder: t('continuePrompt'),
                    'aria-label': t('continuePrompt'),
                  }),
                  h('div', { key: 'actions', className: 'dc-form-actions' }, [
                    h('button', {
                      key: 'submit',
                      type: 'submit',
                      className: 'dc-button dc-button--primary',
                      disabled: continueBusy || prompt.trim() === '',
                    }, continueBusy ? t('submitting') : t('continueSession')),
                  ]),
                  h('div', { key: 'note', className: 'dc-muted' }, t('continueNote')),
                  continueNotice ? h('div', { key: 'continue-ok', className: 'dc-muted', role: 'status' }, continueNotice) : null,
                  continueError ? h('div', { key: 'error', className: 'dc-form-error', role: 'alert' }, `${t('continueError')}${continueError}`) : null,
                ])
                : h('div', { key: 'not-allowed', className: 'dc-muted' }, t('notAllowedRoot')),
            ]),
          ]),
      ])
    }

    const workerFloat = {
      nodeId: null,
      mode: 'workbench',
      listeners: new Set(),
      open(nodeId, mode = 'workbench') {
        this.nodeId = nodeId
        this.mode = mode
        for (const listener of this.listeners) listener({ nodeId, mode })
      },
      close() { this.open(null, 'workbench') },
      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },
    }

    function WorkerPageWindow({ t, snapshot, nodeId, onClose }) {
      const inventory = (Array.isArray(snapshot?.node_inventories) ? snapshot.node_inventories : [])
        .find(item => item.node_id === nodeId)
      const token = typeof inventory?.page_proxy_token === 'string' && inventory.page_proxy_token.length > 0
        ? inventory.page_proxy_token
        : null
      const connected = inventory?.page_proxy === true
      const configuredOrigin = typeof snapshot?.page_origin === 'string' && snapshot.page_origin.length > 0
        ? snapshot.page_origin
        : null
      const base = configuredOrigin !== null
        ? new URL(`/cluster-page/${encodeURIComponent(nodeId)}/`, configuredOrigin).href
        : typeof document !== 'undefined' && typeof document.baseURI === 'string'
          ? new URL(`cluster-page/${encodeURIComponent(nodeId)}/`, document.baseURI).href
          : `/cluster-page/${encodeURIComponent(nodeId)}/`
      const src = token === null ? base : `${base}?token=${encodeURIComponent(token)}`
      return h('div', {
        className: 'dc-float-window dc-page-window',
        role: 'dialog',
        'aria-label': `${t('workerPageWindow')} · ${nodeId}`,
        'aria-modal': false,
      }, [
        h('div', { key: 'head', className: 'dc-float-head' }, [
          h('div', { key: 'titles', className: 'dc-float-titles' }, [
            h('strong', { key: 'title' }, t('workerPageWindow')),
            h('span', { key: 'node', className: 'dc-mono dc-muted' }, nodeId),
          ]),
          h('a', {
            key: 'new-tab',
            href: src,
            target: '_blank',
            rel: 'noreferrer noopener',
            className: 'dc-button dc-float-close',
            onClick: () => { if (typeof window !== 'undefined') window.setTimeout(onClose, 0) },
          }, t('openWorkerPageNewTab')),
          h('button', {
            key: 'popup',
            type: 'button',
            className: 'dc-button dc-float-close',
            onClick: () => {
              if (typeof window !== 'undefined' && typeof window.open === 'function') {
                const opened = window.open(src, 'dsh-cluster-worker-page', 'popup=yes,width=1100,height=800')
                if (opened !== null) onClose()
              }
            },
          }, t('openWorkerPagePopup')),
          h('button', {
            key: 'close',
            type: 'button',
            className: 'dc-button dc-float-close',
            'aria-label': t('closeWindow'),
            onClick: onClose,
          }, t('closeWindow')),
        ]),
        h('div', { key: 'body', className: 'dc-page-body' }, connected
          ? (token === null
            ? h('div', { key: 'token-empty', className: 'dc-empty' }, t('workerPageTokenUnavailable'))
            : [
              h('div', { key: 'hint', className: 'dc-page-hint' }, t('workerPageHint')),
              h('div', { key: 'frame-hint', className: 'dc-page-hint' }, t('workerPageFrameHint')),
              h('iframe', {
                key: 'frame',
                title: `${t('workerPageWindow')} · ${nodeId}`,
                className: 'dc-page-frame',
                src,
              }),
            ])
          : h('div', { key: 'empty', className: 'dc-empty' }, t('workerPageProxyUnavailable'))),
      ])
    }

    function WorkerFloatHost({ t }) {
      const [target, setTarget] = useState({ nodeId: workerFloat.nodeId, mode: workerFloat.mode })
      const [snapshot, setSnapshot] = useState(null)
      useEffect(() => workerFloat.subscribe(setTarget), [])
      useEffect(() => {
        if (target.nodeId === null) {
          setSnapshot(null)
          return undefined
        }
        let disposed = false
        const load = async () => {
          try {
            const url = apiUrl(target.mode === 'page' ? '/cluster/snapshot?inventory=summary' : '/cluster/snapshot')
            const response = await fetch(url, { headers: { accept: 'application/json' } })
            let body = null
            try { body = await response.json() } catch {}
            if (!response.ok) throw new Error(body?.message ?? body?.error ?? `HTTP ${response.status}`)
            if (!disposed) setSnapshot(body)
          } catch {}
        }
        void load()
        const timer = setInterval(() => { void load() }, target.mode === 'page' ? 2_000 : 5_000)
        return () => {
          disposed = true
          clearInterval(timer)
        }
      }, [target.nodeId, target.mode])

      const requestHistory = async ({ nodeId: targetNodeId, sessionId, full = false }) => {
        const response = await fetch(apiUrl('/cluster/history'), {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ node_id: targetNodeId, session_id: sessionId, full: full === true }),
        })
        let body = null
        try { body = await response.json() } catch {}
        if (!response.ok) throw new Error(body?.message ?? body?.error ?? `HTTP ${response.status}`)
        return body
      }

      const continueSession = async ({ nodeId: targetNodeId, cwd, sessionId, prompt }) => {
        const response = await fetch(apiUrl('/cluster/commands'), {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            prompt,
            targetNode: targetNodeId,
            cwd,
            resumeDshSessionId: sessionId,
          }),
        })
        let body = null
        try { body = await response.json() } catch {}
        if (!response.ok) throw new Error(body?.message ?? body?.error ?? `HTTP ${response.status}`)
        return body
      }

      if (target.nodeId === null) return null
      if (target.mode === 'page') {
        return h(WorkerPageWindow, {
          key: `page:${target.nodeId}`,
          t,
          snapshot: snapshot ?? {},
          nodeId: target.nodeId,
          onClose: () => workerFloat.close(),
        })
      }
      return h(WorkerMiniWindow, {
        key: target.nodeId,
        t,
        snapshot: snapshot ?? {},
        nodeId: target.nodeId,
        onClose: () => workerFloat.close(),
        onRefreshHistory: requestHistory,
        onContinue: continueSession,
      })
    }

    const retainedView = {
      form: { prompt: '', cwd: '', targetNode: '', provider: '', model: '' },
      formOpen: true,
      tab: 'scheduler',
    }

    function ClusterPanel({ t }) {
      const [snapshot, setSnapshot] = useState(null)
      const [error, setError] = useState(null)
      const [connected, setConnected] = useState(false)
      const [tab, setTabState] = useState(retainedView.tab)
      const [taskPage, setTaskPage] = useState(0)
      const [decisionPage, setDecisionPage] = useState(0)
      const [sessionPage, setSessionPage] = useState(0)
      const [leasePage, setLeasePage] = useState(0)
      const [expandedTask, setExpandedTask] = useState(null)
      const [expandedSession, setExpandedSession] = useState(null)
      const [taskDetail, setTaskDetail] = useState(null)
      const [sessionDetail, setSessionDetail] = useState(null)
      const [detailLoading, setDetailLoading] = useState(false)
      const [detailError, setDetailError] = useState(null)
      const [detailReload, setDetailReload] = useState(0)
      const [form, setFormState] = useState(() => ({ ...retainedView.form }))
      const [formOpen, setFormOpenState] = useState(retainedView.formOpen)
      const [submitting, setSubmitting] = useState(false)
      const [formError, setFormError] = useState(null)
      const [actionError, setActionError] = useState(null)
      const [actionPending, setActionPending] = useState(null)
      const [tailscale, setTailscale] = useState(null)
      const [tailscaleInvite, setTailscaleInvite] = useState(null)
      const [tailscaleError, setTailscaleError] = useState(null)
      const [tailscaleBusy, setTailscaleBusy] = useState(false)
      const [tailscaleCopied, setTailscaleCopied] = useState(false)
      const tailscaleCopiedTimerRef = useRef(null)
      const mountedRef = useRef(true)
      const snapshotRequestRef = useRef(0)
      const tRef = useRef(t)
      tRef.current = t

      const setTab = nextValue => {
        const next = typeof nextValue === 'function' ? nextValue(retainedView.tab) : nextValue
        retainedView.tab = next
        setTabState(next)
      }
      const setForm = nextValue => {
        const next = typeof nextValue === 'function' ? nextValue(retainedView.form) : nextValue
        retainedView.form = next
        setFormState(next)
      }
      const setFormOpen = nextValue => {
        const next = typeof nextValue === 'function' ? nextValue(retainedView.formOpen) : nextValue
        retainedView.formOpen = next
        setFormOpenState(next)
      }

      const loadSnapshot = useCallback(async () => {
        const requestId = snapshotRequestRef.current + 1
        snapshotRequestRef.current = requestId
        try {
          const url = retainedView.tab === 'workbenches'
            ? apiUrl('/cluster/snapshot')
            : apiUrl('/cluster/snapshot?inventory=summary')
          const response = await fetch(url, { headers: { accept: 'application/json' } })
          let body = null
          try { body = await response.json() } catch {}
          if (!response.ok) throw new Error(body?.message ?? body?.error ?? `HTTP ${response.status}`)
          if (!mountedRef.current || requestId !== snapshotRequestRef.current) return null
          setSnapshot(body)
          setError(null)
          return body
        } catch (caught) {
          if (!mountedRef.current || requestId !== snapshotRequestRef.current) return null
          setError(caught instanceof Error ? caught.message : String(caught))
          return null
        }
      }, [])

      const previousTabRef = useRef(tab)
      useEffect(() => {
        if (previousTabRef.current === tab) return
        previousTabRef.current = tab
        void loadSnapshot()
      }, [tab, loadSnapshot])

      const loadTailscaleStatus = useCallback(async () => {
        try {
          const response = await fetch(apiUrl('/cluster/tailscale/status'), { headers: { accept: 'application/json' } })
          if (response.status === 404) {
            if (mountedRef.current) setTailscale(null)
            return null
          }
          let payload = null
          try { payload = await response.json() } catch {}
          if (!response.ok) throw new Error(payload?.message ?? payload?.error ?? `HTTP ${response.status}`)
          if (mountedRef.current) {
            setTailscale(payload)
            setTailscaleError(null)
          }
          return payload
        } catch (caught) {
          if (mountedRef.current) {
            setTailscaleError(`${tRef.current('tailscaleLoadError')}${caught instanceof Error ? caught.message : String(caught)}`)
          }
          return null
        }
      }, [])

      useEffect(() => {
        mountedRef.current = true
        let disposed = false
        let source = null
        let retryTimer = null
        let reconnectTimer = null
        let refreshTimer = null
        const scheduleRefresh = () => {
          if (disposed || refreshTimer !== null) return
          refreshTimer = setTimeout(() => {
            refreshTimer = null
            if (!disposed) void loadSnapshot()
          }, 120)
        }
        const open = async () => {
          const first = await loadSnapshot()
          if (disposed) return
          if (!first) {
            retryTimer = setTimeout(() => {
              retryTimer = null
              if (!disposed) void open()
            }, 3000)
            return
          }
          let nextSource
          try {
            nextSource = new EventSource(apiUrl(`/cluster/events/stream?after=${encodeURIComponent(first.cursor)}`), { withCredentials: true })
          } catch {
            setConnected(false)
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null
              if (!disposed) void open()
            }, 3000)
            return
          }
          source = nextSource
          nextSource.onopen = () => { if (!disposed && source === nextSource) setConnected(true) }
          nextSource.onerror = () => {
            if (disposed || source !== nextSource) return
            setConnected(false)
            if (nextSource.readyState === 2) {
              nextSource.close()
              source = null
              if (reconnectTimer === null) {
                reconnectTimer = setTimeout(() => {
                  reconnectTimer = null
                  if (!disposed) void open()
                }, 3000)
              }
            }
          }
          nextSource.onmessage = () => {
            if (disposed || source !== nextSource) return
            setConnected(true)
            scheduleRefresh()
          }
        }
        void open()
        const poll = setInterval(() => { if (!disposed) void loadSnapshot() }, 5000)
        return () => {
          disposed = true
          mountedRef.current = false
          if (source) source.close()
          clearTimeout(retryTimer)
          clearTimeout(reconnectTimer)
          clearTimeout(refreshTimer)
          clearInterval(poll)
          if (tailscaleCopiedTimerRef.current !== null) {
            clearTimeout(tailscaleCopiedTimerRef.current)
            tailscaleCopiedTimerRef.current = null
          }
        }
      }, [loadSnapshot])

      useEffect(() => {
        void loadTailscaleStatus()
      }, [loadTailscaleStatus])

      useEffect(() => {
        if (tailscale?.state !== 'starting') return undefined
        const timer = setInterval(() => { void loadTailscaleStatus() }, 1500)
        return () => clearInterval(timer)
      }, [tailscale?.state, loadTailscaleStatus])

      useEffect(() => {
        setDetailError(null)
        if (expandedTask === null) return undefined
        let cancelled = false
        setDetailLoading(true)
        const url = apiUrl(`/cluster/tasks/${encodeURIComponent(expandedTask)}`)
        void fetch(url, { headers: { accept: 'application/json' } })
          .then(async response => {
            let body = null
            try { body = await response.json() } catch {}
            if (!response.ok) throw new Error(body?.message ?? body?.error ?? `HTTP ${response.status}`)
            return body
          })
          .then(body => {
            if (cancelled) return
            setTaskDetail(body)
            setDetailLoading(false)
          })
          .catch(caught => {
            if (cancelled) return
            setDetailError(caught instanceof Error ? caught.message : String(caught))
            setDetailLoading(false)
          })
        return () => { cancelled = true }
      }, [expandedTask, snapshot?.cursor, detailReload])

      useEffect(() => {
        setDetailError(null)
        if (expandedSession === null) return undefined
        let cancelled = false
        setDetailLoading(true)
        const url = apiUrl(`/cluster/sessions/${encodeURIComponent(expandedSession)}`)
        void fetch(url, { headers: { accept: 'application/json' } })
          .then(async response => {
            let body = null
            try { body = await response.json() } catch {}
            if (!response.ok) throw new Error(body?.message ?? body?.error ?? `HTTP ${response.status}`)
            return body
          })
          .then(body => {
            if (cancelled) return
            setSessionDetail(body)
            setDetailLoading(false)
          })
          .catch(caught => {
            if (cancelled) return
            setDetailError(caught instanceof Error ? caught.message : String(caught))
            setDetailLoading(false)
          })
        return () => { cancelled = true }
      }, [expandedSession, snapshot?.cursor, detailReload])

      const openTask = taskId => {
        setTab('scheduler')
        setExpandedSession(null)
        setSessionDetail(null)
        if (expandedTask !== taskId) setTaskDetail(null)
        setExpandedTask(taskId)
        setDetailError(null)
        setDetailReload(value => value + 1)
      }

      const toggleTask = taskId => {
        setExpandedSession(null)
        setSessionDetail(null)
        setExpandedTask(current => current === taskId ? null : taskId)
        setTaskDetail(null)
        setDetailError(null)
      }

      const openSession = sessionId => {
        setTab('sessions')
        setExpandedTask(null)
        setTaskDetail(null)
        if (expandedSession !== sessionId) setSessionDetail(null)
        setExpandedSession(sessionId)
        setDetailError(null)
        setDetailReload(value => value + 1)
      }

      const toggleSession = sessionId => {
        setExpandedTask(null)
        setTaskDetail(null)
        setExpandedSession(current => current === sessionId ? null : sessionId)
        setSessionDetail(null)
        setDetailError(null)
      }

      const submitCommand = async event => {
        event.preventDefault()
        setFormError(null)
        const prompt = form.prompt.trim()
        if (prompt === '') return
        const provider = form.provider.trim()
        const model = form.model.trim()
        if ((provider === '') !== (model === '')) {
          setFormError(t('providerModelPaired'))
          return
        }
        const body = { prompt }
        const targetNode = form.targetNode.trim()
        if (targetNode !== '') body.targetNode = targetNode
        const cwd = form.cwd.trim()
        if (cwd !== '') body.cwd = cwd
        if (provider !== '') {
          body.provider = provider
          body.model = model
        }
        setSubmitting(true)
        try {
          const response = await fetch(apiUrl('/cluster/commands'), {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify(body),
          })
          let payload = null
          try { payload = await response.json() } catch {}
          if (!response.ok) throw new Error(payload?.message ?? payload?.error ?? `HTTP ${response.status}`)
          setForm(previous => ({ ...previous, prompt: '' }))
          await loadSnapshot()
          setTab('scheduler')
          setExpandedSession(null)
          setSessionDetail(null)
          setTaskPage(0)
          setExpandedTask(payload.task_id)
          setTaskDetail(null)
          setDetailError(null)
        } catch (caught) {
          setFormError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setSubmitting(false)
        }
      }

      const readJsonResponse = async response => {
        let payload = null
        try { payload = await response.json() } catch {}
        if (!response.ok) throw new Error(payload?.message ?? payload?.error ?? `HTTP ${response.status}`)
        return payload
      }

      const refreshTailscale = async () => {
        setTailscaleBusy(true)
        setTailscaleError(null)
        try {
          const response = await fetch(apiUrl('/cluster/tailscale/refresh'), {
            method: 'POST',
            headers: { accept: 'application/json' },
          })
          let payload = null
          try { payload = await response.json() } catch {}
          if (!response.ok) throw new Error(payload?.message ?? payload?.error ?? `HTTP ${response.status}`)
          setTailscale(payload)
          setTailscaleInvite(null)
        } catch (caught) {
          setTailscaleError(`${t('tailscaleRefreshError')}${caught instanceof Error ? caught.message : String(caught)}`)
        } finally {
          setTailscaleBusy(false)
        }
      }

      const setTailscaleEnabled = async enabled => {
        setTailscaleBusy(true)
        setTailscaleError(null)
        try {
          const response = await fetch(apiUrl('/cluster/tailscale/config'), {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ enabled }),
          })
          let payload = null
          try { payload = await response.json() } catch {}
          if (!response.ok) throw new Error(payload?.message ?? payload?.error ?? `HTTP ${response.status}`)
          setTailscale(payload)
          setTailscaleInvite(null)
          setTailscaleCopied(false)
        } catch (caught) {
          setTailscaleError(`${t('tailscaleToggleError')}${caught instanceof Error ? caught.message : String(caught)}`)
        } finally {
          setTailscaleBusy(false)
        }
      }

      const generateTailscaleInvite = async () => {
        setTailscaleBusy(true)
        setTailscaleError(null)
        try {
          const response = await fetch(apiUrl('/cluster/tailscale/invite'), {
            method: 'POST',
            headers: { accept: 'application/json' },
          })
          let payload = null
          try { payload = await response.json() } catch {}
          if (!response.ok) throw new Error(payload?.message ?? payload?.error ?? `HTTP ${response.status}`)
          setTailscaleInvite(payload)
          setTailscaleCopied(false)
        } catch (caught) {
          setTailscaleError(`${t('tailscaleInviteError')}${caught instanceof Error ? caught.message : String(caught)}`)
        } finally {
          setTailscaleBusy(false)
        }
      }

      const copyTailscaleInvite = async () => {
        const text = tailscaleInvite?.join
        if (typeof text !== 'string' || text.length === 0) return
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text)
            setTailscaleCopied(true)
            if (tailscaleCopiedTimerRef.current !== null) clearTimeout(tailscaleCopiedTimerRef.current)
            tailscaleCopiedTimerRef.current = setTimeout(() => {
              tailscaleCopiedTimerRef.current = null
              setTailscaleCopied(false)
            }, 1_600)
          }
        } catch {}
      }

      const runTaskAction = async (taskId, action) => {
        setActionError(null)
        setActionPending(`task:${taskId}:${action}`)
        try {
          const response = await fetch(apiUrl(`/cluster/tasks/${encodeURIComponent(taskId)}/${action}`), {
            method: 'POST',
            headers: { accept: 'application/json' },
          })
          await readJsonResponse(response)
          await loadSnapshot()
        } catch (caught) {
          setActionError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setActionPending(null)
        }
      }

      const setNodeStatus = async (nodeId, status) => {
        setActionError(null)
        setActionPending(`node:${nodeId}`)
        try {
          const response = await fetch(apiUrl(`/cluster/nodes/${encodeURIComponent(nodeId)}/status`), {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ status }),
          })
          await readJsonResponse(response)
          await loadSnapshot()
        } catch (caught) {
          setActionError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setActionPending(null)
        }
      }

      const revokeNode = async nodeId => {
        setActionError(null)
        setActionPending(`node:${nodeId}`)
        try {
          const response = await fetch(apiUrl(`/cluster/nodes/${encodeURIComponent(nodeId)}/revoke`), {
            method: 'POST',
            headers: { accept: 'application/json' },
          })
          await readJsonResponse(response)
          await loadSnapshot()
        } catch (caught) {
          setActionError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setActionPending(null)
        }
      }

      const deleteNode = async nodeId => {
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          const confirmed = window.confirm(t('deleteNodeConfirm', { node: nodeId }))
          if (!confirmed) return
        }
        setActionError(null)
        setActionPending(`node:${nodeId}`)
        try {
          const response = await fetch(apiUrl(`/cluster/nodes/${encodeURIComponent(nodeId)}`), {
            method: 'DELETE',
            headers: { accept: 'application/json' },
          })
          await readJsonResponse(response)
          if (workerFloat.nodeId === nodeId) workerFloat.close()
          await loadSnapshot()
        } catch (caught) {
          setActionError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setActionPending(null)
        }
      }

      const decideApproval = async (approvalId, decision) => {
        setActionError(null)
        setActionPending(`approval:${approvalId}`)
        try {
          const response = await fetch(apiUrl(`/cluster/approvals/${encodeURIComponent(approvalId)}/decision`), {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ decision }),
          })
          await readJsonResponse(response)
          await loadSnapshot()
        } catch (caught) {
          setActionError(caught instanceof Error ? caught.message : String(caught))
        } finally {
          setActionPending(null)
        }
      }

      const submitFollowUp = async (sessionId, prompt, previousSpec) => {
        const body = { session_id: sessionId, prompt }
        if (previousSpec && typeof previousSpec === 'object') {
          if (typeof previousSpec.targetNode === 'string' && previousSpec.targetNode !== '') body.targetNode = previousSpec.targetNode
          if (typeof previousSpec.cwd === 'string' && previousSpec.cwd !== '') body.cwd = previousSpec.cwd
          if (typeof previousSpec.provider === 'string' && previousSpec.provider !== ''
            && typeof previousSpec.model === 'string' && previousSpec.model !== '') {
            body.provider = previousSpec.provider
            body.model = previousSpec.model
          }
          if (previousSpec.required && typeof previousSpec.required === 'object') {
            body.required = previousSpec.required
          }
        }
        const response = await fetch(apiUrl('/cluster/commands'), {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(body),
        })
        await readJsonResponse(response)
        setActionError(null)
        await loadSnapshot()
      }

      const submitInventoryContinue = async ({ nodeId, cwd, sessionId, prompt }) => {
        const response = await fetch(apiUrl('/cluster/commands'), {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            prompt,
            targetNode: nodeId,
            cwd,
            resumeDshSessionId: sessionId,
          }),
        })
        const payload = await readJsonResponse(response)
        setActionError(null)
        await loadSnapshot()
        setTab('scheduler')
        setTaskPage(0)
        setExpandedSession(null)
        setSessionDetail(null)
        setExpandedTask(payload?.task_id ?? null)
        setTaskDetail(null)
        setDetailError(null)
      }

      const requestSessionHistory = async ({ nodeId, sessionId, full = false }) => {
        const response = await fetch(apiUrl('/cluster/history'), {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ node_id: nodeId, session_id: sessionId, full: full === true }),
        })
        return readJsonResponse(response)
      }

      const prepareNewTask = (nodeId, cwd) => {
        setForm(previous => ({ ...previous, targetNode: nodeId, cwd }))
        setFormOpen(true)
        setFormError(null)
        setTab('scheduler')
      }

      const pageStyle = h('style', { key: 'styles' }, STYLES)
      const header = h('header', { key: 'header', className: 'dc-header' }, [
        h('div', { key: 'titles' }, [
          h('h1', { key: 'title', className: 'dc-title' }, t('title')),
          h('p', { key: 'subtitle', className: 'dc-subtitle' }, t('subtitle')),
        ]),
        h('div', { key: 'actions', className: 'dc-header-actions' }, [
          h('span', {
            key: 'live',
            className: connected ? 'dc-live dc-live--on' : 'dc-live dc-live--off',
            'aria-live': 'polite',
          }, connected ? t('connected') : t('disconnected')),
          h('button', { key: 'refresh', type: 'button', className: 'dc-button', onClick: () => { void loadSnapshot() } }, t('refresh')),
        ]),
      ])
      const errorMessages = []
      if (error) errorMessages.push(h('span', { key: 'load' }, `${t('loadError')}: ${error}`))
      if (actionError) errorMessages.push(h('span', { key: 'action' }, `${t('actionError')}${actionError}`))
      const errorBar = errorMessages.length > 0 ? h('div', { key: 'error', className: 'dc-error', role: 'alert' }, [
        ...errorMessages,
        error ? h('button', {
          key: 'retry',
          type: 'button',
          className: 'dc-button',
          onClick: () => { void loadSnapshot() },
        }, t('retry')) : null,
      ]) : null

      if (snapshot === null) {
        return h('div', { className: 'dc-page' }, [
          pageStyle,
          header,
          errorBar,
          error ? null : h('div', { key: 'loading', className: 'dc-card dc-empty' }, t('loading')),
        ])
      }

      const summary = snapshot.summary || {}
      const summaryCards = h('div', { key: 'summary', className: 'dc-summary' }, [
        h('div', { key: 'nodes', className: 'dc-stat' }, [
          h('div', { key: 'label', className: 'dc-stat-label' }, t('nodes')),
          h('div', { key: 'value', className: 'dc-stat-value' }, `${summary.nodes_online ?? 0} / ${summary.nodes_total ?? 0}`),
        ]),
        h('div', { key: 'active', className: 'dc-stat' }, [
          h('div', { key: 'label', className: 'dc-stat-label' }, t('activeTasks')),
          h('div', { key: 'value', className: 'dc-stat-value' }, String(summary.active_tasks ?? 0)),
        ]),
        h('div', { key: 'queued', className: 'dc-stat' }, [
          h('div', { key: 'label', className: 'dc-stat-label' }, t('queuedTasks')),
          h('div', { key: 'value', className: 'dc-stat-value' }, String(summary.queued_tasks ?? 0)),
        ]),
        h('div', { key: 'succeeded', className: 'dc-stat' }, [
          h('div', { key: 'label', className: 'dc-stat-label' }, t('succeededTasks')),
          h('div', { key: 'value', className: 'dc-stat-value' }, String(summary.succeeded_tasks ?? 0)),
        ]),
        h('div', { key: 'failed', className: 'dc-stat' }, [
          h('div', { key: 'label', className: 'dc-stat-label' }, t('failedTasks')),
          h('div', { key: 'value', className: 'dc-stat-value' }, String(summary.failed_tasks ?? 0)),
        ]),
      ])

      const commandForm = h(CommandForm, {
        key: 'command',
        t,
        form,
        setForm,
        nodes: snapshot.nodes,
        submitting,
        error: formError,
        onSubmit: submitCommand,
        open: formOpen,
        onToggle: () => setFormOpen(value => !value),
      })
      const actionBusy = actionPending !== null

      const tabs = h('div', { key: 'tabs', className: 'dc-tabs', role: 'group' }, [
        h('button', {
          key: 'scheduler',
          type: 'button',
          'aria-pressed': tab === 'scheduler',
          className: tab === 'scheduler' ? 'dc-tab dc-tab--active' : 'dc-tab',
          onClick: () => setTab('scheduler'),
        }, t('scheduling')),
        h('button', {
          key: 'sessions',
          type: 'button',
          'aria-pressed': tab === 'sessions',
          className: tab === 'sessions' ? 'dc-tab dc-tab--active' : 'dc-tab',
          onClick: () => setTab('sessions'),
        }, t('sessions')),
        h('button', {
          key: 'workbenches',
          type: 'button',
          'aria-pressed': tab === 'workbenches',
          className: tab === 'workbenches' ? 'dc-tab dc-tab--active' : 'dc-tab',
          onClick: () => setTab('workbenches'),
        }, t('workbenches')),
      ])

      let content
      if (tab === 'scheduler') {
        const taskList = snapshot.tasks || []
        const taskPages = Math.max(1, Math.ceil(taskList.length / PAGE_SIZE))
        const taskCurrentPage = Math.min(taskPage, taskPages - 1)
        const visibleTasks = taskList.slice(taskCurrentPage * PAGE_SIZE, (taskCurrentPage + 1) * PAGE_SIZE)
        const decisionList = snapshot.decisions || []
        const decisionPages = Math.max(1, Math.ceil(decisionList.length / PAGE_SIZE))
        const decisionCurrentPage = Math.min(decisionPage, decisionPages - 1)
        const visibleDecisions = decisionList.slice(decisionCurrentPage * PAGE_SIZE, (decisionCurrentPage + 1) * PAGE_SIZE)
        const leaseList = snapshot.active_leases || []
        const leasePages = Math.max(1, Math.ceil(leaseList.length / PAGE_SIZE))
        const leaseCurrentPage = Math.min(leasePage, leasePages - 1)
        const visibleLeases = leaseList.slice(leaseCurrentPage * PAGE_SIZE, (leaseCurrentPage + 1) * PAGE_SIZE)
        const taskRows = visibleTasks.map(task => h('div', { key: task.task_id }, [
          h('button', {
            key: 'row',
            type: 'button',
            className: 'dc-task-row',
            'aria-expanded': expandedTask === task.task_id,
            onClick: () => toggleTask(task.task_id),
          }, [
            h(Pill, { key: 'pill', t, status: taskDisplayStatus(task) }),
            h('span', { key: 'main', className: 'dc-task-main' }, [
              h('span', { key: 'prompt', className: 'dc-task-prompt', title: task.spec?.prompt }, shortText(task.spec?.prompt ?? '', 160)),
              h('span', { key: 'meta', className: 'dc-task-meta' }, [
                h('span', { key: 'id', className: 'dc-mono' }, task.task_id),
                h('span', { key: 'session' }, `${t('session')}: ${task.session_id}`),
                h('span', { key: 'owner' }, `${t('owner')}: ${task.target_node ?? '—'}`),
                task.spec?.targetNode ? h('span', { key: 'target' }, `${t('target')}: ${task.spec.targetNode}`) : null,
                h('span', { key: 'attempt' }, `${t('attempt')} ${task.attempt}`),
                h('span', { key: 'epoch' }, `${t('epoch')} ${task.lease_epoch}`),
                task.finished_at ? h('span', { key: 'finished' }, `${t('finishedAt')}: ${formatTime(task.finished_at)}`) : null,
                task.waiting ? h('span', {
                  key: 'waiting',
                  className: 'dc-task-waiting',
                  title: task.waiting.reason,
                }, `${t('waitingReason')}: ${shortText(task.waiting.reason, 80)}`) : null,
              ]),
            ]),
          ]),
          expandedTask === task.task_id
            ? h('div', { key: 'detail', className: 'dc-detail' }, h(TaskDetail, {
              t,
              detail: taskDetail,
              loading: detailLoading,
              error: detailError,
              onOpenSession: openSession,
              onCancel: taskId => { void runTaskAction(taskId, 'cancel') },
              onRetry: taskId => { void runTaskAction(taskId, 'retry') },
              onDecisionApproval: (approvalId, decision) => { void decideApproval(approvalId, decision) },
              busy: actionBusy,
            }))
            : null,
        ]))
        content = h('div', { key: 'scheduler' }, [
          h('section', { key: 'nodes', className: 'dc-card' }, [
            h('div', { key: 'head', className: 'dc-card-head' }, [
              h('h2', { key: 'title' }, t('nodes')),
              h('span', { key: 'count', className: 'dc-muted' }, String(snapshot.nodes.length)),
            ]),
            h(NodesTable, {
              key: 'table',
              t,
              snapshot,
              onSetNodeStatus: (nodeId, status) => { void setNodeStatus(nodeId, status) },
              onRevokeNode: nodeId => { void revokeNode(nodeId) },
              onOpenWorker: nodeId => workerFloat.open(nodeId),
              onOpenWorkerPage: nodeId => workerFloat.open(nodeId, 'page'),
              onDeleteNode: nodeId => { void deleteNode(nodeId) },
              busy: actionBusy,
            }),
          ]),
          tailscale === null ? null : h('section', { key: 'tailscale', className: 'dc-card' }, [
            h('div', { key: 'head', className: 'dc-card-head' }, [
              h('h2', { key: 'title' }, t('tailscale')),
              h('button', {
                key: 'refresh',
                type: 'button',
                className: 'dc-button',
                disabled: tailscaleBusy,
                onClick: () => { void refreshTailscale() },
              }, t('tailscaleRefresh')),
            ]),
            h(TailscaleCard, {
              key: 'body',
              t,
              status: tailscale,
              invite: tailscaleInvite,
              error: tailscaleError,
              busy: tailscaleBusy,
              copied: tailscaleCopied,
              onToggle: enabled => { void setTailscaleEnabled(enabled) },
              onInvite: () => { void generateTailscaleInvite() },
              onCopy: () => { void copyTailscaleInvite() },
            }),
          ]),
          h('section', { key: 'tasks', className: 'dc-card' }, [
            h('div', { key: 'head', className: 'dc-card-head' }, [
              h('h2', { key: 'title' }, t('tasks')),
              h('span', { key: 'count', className: 'dc-muted' }, String(snapshot.tasks.length)),
            ]),
            taskRows.length === 0 ? h('div', { key: 'empty', className: 'dc-empty' }, t('noTasks')) : h('div', { key: 'list' }, taskRows),
            h(Pager, {
              key: 'pager',
              t,
              page: taskCurrentPage,
              total: taskList.length,
              onPage: page => {
                setTaskPage(page)
                setExpandedTask(null)
              },
            }),
          ]),
          h('section', { key: 'approvals', className: 'dc-card' }, [
            h('div', { key: 'head', className: 'dc-card-head' }, [
              h('h2', { key: 'title' }, t('approvals')),
              h('span', { key: 'count', className: 'dc-muted' }, String((snapshot.pending_approvals || []).length)),
            ]),
            h(ApprovalList, {
              key: 'list',
              t,
              approvals: snapshot.pending_approvals || [],
              onDecision: (approvalId, decision) => { void decideApproval(approvalId, decision) },
              busy: actionBusy,
            }),
          ]),
          h('section', { key: 'decisions', className: 'dc-card' }, [
            h('div', { key: 'head', className: 'dc-card-head' }, [
              h('h2', { key: 'title' }, t('decisions')),
              h('span', { key: 'count', className: 'dc-muted' }, String(snapshot.decisions.length)),
            ]),
            decisionList.length === 0
              ? h('div', { key: 'empty', className: 'dc-empty' }, t('noDecisions'))
              : h('div', { key: 'list' }, visibleDecisions.map(decision => h(DecisionItem, { key: decision.decision_id, t, decision }))),
            h(Pager, {
              key: 'pager',
              t,
              page: decisionCurrentPage,
              total: decisionList.length,
              onPage: setDecisionPage,
            }),
          ]),
          h('section', { key: 'leases', className: 'dc-card' }, [
            h('div', { key: 'head', className: 'dc-card-head' }, [
              h('h2', { key: 'title' }, t('activeLeases')),
              h('span', { key: 'count', className: 'dc-muted' }, String((snapshot.active_leases || []).length)),
            ]),
            h(ActiveLeasesTable, { key: 'table', t, snapshot, leases: visibleLeases, onOpenTask: openTask }),
            h(Pager, {
              key: 'pager',
              t,
              page: leaseCurrentPage,
              total: leaseList.length,
              onPage: setLeasePage,
            }),
            h('div', { key: 'note', className: 'dc-muted' }, t('approvalNote')),
          ]),
        ])
      } else if (tab === 'sessions') {
        const sessions = snapshot.sessions || []
        const sessionPages = Math.max(1, Math.ceil(sessions.length / PAGE_SIZE))
        const sessionCurrentPage = Math.min(sessionPage, sessionPages - 1)
        const visibleSessions = sessions.slice(sessionCurrentPage * PAGE_SIZE, (sessionCurrentPage + 1) * PAGE_SIZE)
        content = h('section', { key: 'sessions', className: 'dc-card' }, [
          h('div', { key: 'head', className: 'dc-card-head' }, [
            h('h2', { key: 'title' }, t('sessions')),
            h('span', { key: 'count', className: 'dc-muted' }, String(sessions.length)),
          ]),
          sessions.length === 0
            ? h('div', { key: 'empty', className: 'dc-empty' }, t('empty'))
            : h('div', { key: 'list' }, visibleSessions.map(session => h('div', { key: session.session_id, className: 'dc-session-row' }, [
              h('button', {
                key: 'row',
                type: 'button',
                className: 'dc-task-row',
                'aria-expanded': expandedSession === session.session_id,
                onClick: () => toggleSession(session.session_id),
              }, [
                h(Pill, { key: 'pill', t, status: session.status }),
                h('span', { key: 'main', className: 'dc-task-main' }, [
                  h('span', { key: 'title', className: 'dc-task-prompt' }, shortText(session.title || session.session_id, 140)),
                  h('span', { key: 'meta', className: 'dc-task-meta' }, [
                    h('span', { key: 'id', className: 'dc-mono' }, session.session_id),
                    h('span', { key: 'owner' }, `${t('owner')}: ${session.owner_node ?? '—'}`),
                    h('span', { key: 'epoch' }, `${t('epoch')} ${session.lease_epoch}`),
                    h('span', { key: 'updated' }, `${t('updatedAt')}: ${formatTime(session.updated_at)}`),
                  ]),
                ]),
              ]),
              expandedSession === session.session_id
                ? h('div', { key: 'detail', className: 'dc-detail' }, h(SessionDetail, {
                  t,
                  detail: sessionDetail,
                  loading: detailLoading,
                  error: detailError,
                  onOpenTask: openTask,
                  onFollowUp: submitFollowUp,
                  onDecisionApproval: (approvalId, decision) => { void decideApproval(approvalId, decision) },
                  busy: actionBusy,
                }))
                : null,
            ]))),
          h(Pager, {
            key: 'pager',
            t,
            page: sessionCurrentPage,
            total: sessions.length,
            onPage: page => {
              setSessionPage(page)
              setExpandedSession(null)
              setSessionDetail(null)
            },
          }),
        ])
      } else {
        content = h(WorkbenchView, {
          key: 'workbenches',
          t,
          snapshot,
          onNewTask: prepareNewTask,
          onContinue: submitInventoryContinue,
          onRefreshHistory: requestSessionHistory,
        })
      }

      return h('div', { className: 'dc-page' }, [
        pageStyle,
        header,
        errorBar,
        summaryCards,
        commandForm,
        tabs,
        content,
      ])
    }

    function WorkerJoinPage({ t }) {
      const [state, setState] = useState(null)
      const [join, setJoin] = useState('')
      const [confirmControl, setConfirmControl] = useState(false)
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [tokenBusy, setTokenBusy] = useState(false)
      const [tokenNotice, setTokenNotice] = useState(null)
      const [error, setError] = useState(null)
      const [notice, setNotice] = useState(null)
      const mountedRef = useRef(true)
      const [config, setConfig] = useState(null)
      const [configForm, setConfigForm] = useState({
        allowedRoots: '',
        maxTasks: '2',
        approvalPolicy: 'ask',
        agentPreset: '',
        provider: '',
        model: '',
      })
      const [configBaseline, setConfigBaseline] = useState(null)
      const [configError, setConfigError] = useState(null)
      const [configNotice, setConfigNotice] = useState(null)
      const [saveStatus, setSaveStatus] = useState('idle')
      const [reportBusy, setReportBusy] = useState(false)
      const [reportError, setReportError] = useState(null)
      const [reportNotice, setReportNotice] = useState(null)
      const saveTimerRef = useRef(null)

      const request = async (path, options = {}) => {
        const headers = { accept: 'application/json', ...(options.body === undefined ? {} : { 'content-type': 'application/json' }), ...(options.headers ?? {}) }
        const response = await fetch(apiUrl(path), { ...options, headers })
        let payload = null
        try { payload = await response.json() } catch {}
        if (!response.ok) {
          const error = new Error(response.status === 404
            ? t('joinUnavailable')
            : (payload?.message ?? payload?.error ?? `HTTP ${response.status}`))
          error.status = response.status
          throw error
        }
        return payload
      }

      const formFromConfig = payload => ({
        allowedRoots: Array.isArray(payload?.allowedRoots) ? payload.allowedRoots.join('\n') : '',
        maxTasks: String(payload?.maxTasks ?? 2),
        approvalPolicy: payload?.approvalPolicy === 'never' ? 'never' : 'ask',
        agentPreset: typeof payload?.agentPreset === 'string' ? payload.agentPreset : '',
        provider: typeof payload?.provider === 'string' ? payload.provider : '',
        model: typeof payload?.model === 'string' ? payload.model : '',
      })

      const loadConfig = async () => {
        try {
          const payload = await request('/cluster-worker-config')
          const values = formFromConfig(payload?.config)
          if (!mountedRef.current) return
          setConfig(payload?.config ?? null)
          setConfigForm(values)
          setConfigBaseline(JSON.stringify(values))
          setSaveStatus('idle')
          setConfigError(null)
        } catch (caught) {
          if (!mountedRef.current) return
          if (caught?.status === 404) {
            setConfig(null)
            setConfigBaseline(null)
          } else {
            setConfigError(`${t('workerConfigLoadError')}${caught instanceof Error ? caught.message : String(caught)}`)
          }
        }
      }

      const load = async () => {
        setLoading(true)
        setError(null)
        try {
          const payload = await request('/cluster-connect/state')
          if (mountedRef.current) setState(payload)
        } catch (caught) {
          if (mountedRef.current) setError(`${t('joinLoadError')}${caught instanceof Error ? caught.message : String(caught)}`)
        } finally {
          if (mountedRef.current) setLoading(false)
        }
      }

      useEffect(() => {
        mountedRef.current = true
        void load()
        void loadConfig()
        return () => {
          mountedRef.current = false
          if (saveTimerRef.current !== null) {
            clearTimeout(saveTimerRef.current)
            saveTimerRef.current = null
          }
        }
      }, [])

      const submit = async event => {
        event.preventDefault()
        if (busy || join.trim() === '' || (state?.localControl === true && !confirmControl)) return
        setBusy(true)
        setError(null)
        setNotice(null)
        setTokenNotice(null)
        try {
          const payload = await request('/cluster-connect/join', {
            method: 'POST',
            body: JSON.stringify({ join: join.trim(), confirmControl }),
          })
          setState(payload)
          setJoin('')
          setConfirmControl(false)
          if (payload.restartRequired) setNotice(t('joinRestart'))
        } catch (caught) {
          setError(`${t('joinActionError')}${caught instanceof Error ? caught.message : String(caught)}`)
        } finally {
          setBusy(false)
        }
      }

      const leave = async () => {
        if (busy) return
        setBusy(true)
        setError(null)
        setNotice(null)
        setTokenNotice(null)
        try {
          const payload = await request('/cluster-connect/leave', { method: 'POST', body: '{}' })
          setState(payload)
          setNotice(t('joinLeft'))
        } catch (caught) {
          setError(`${t('joinActionError')}${caught instanceof Error ? caught.message : String(caught)}`)
        } finally {
          setBusy(false)
        }
      }

      const refreshToken = async () => {
        if (tokenBusy) return
        setTokenBusy(true)
        setError(null)
        setTokenNotice(null)
        try {
          const payload = await request('/cluster-connect/page-token', { method: 'POST', body: '{}' })
          setTokenNotice(payload.hasToken === true ? t('pageTokenRefreshed') : t('pageTokenMissing'))
        } catch (caught) {
          setError(`${t('pageTokenError')}${caught instanceof Error ? caught.message : String(caught)}`)
        } finally {
          setTokenBusy(false)
        }
      }

      const configDirty = configBaseline !== null && JSON.stringify(configForm) !== configBaseline
      const saveState = saveStatus === 'saving'
        ? 'saving'
        : saveStatus === 'saved'
          ? 'saved'
          : saveStatus === 'error'
            ? 'error'
            : configDirty
              ? 'dirty'
              : 'idle'
      const saveLabel = saveState === 'saving'
        ? t('workerConfigSaving')
        : saveState === 'saved'
          ? t('workerConfigSavedState')
          : saveState === 'error'
            ? t('workerConfigSaveFailed')
            : configDirty
              ? t('workerConfigDirty')
              : t('workerConfigNoChanges')

      const updateConfig = (field, value) => {
        if (saveTimerRef.current !== null) {
          clearTimeout(saveTimerRef.current)
          saveTimerRef.current = null
        }
        if (saveStatus !== 'saving') setSaveStatus('idle')
        setConfigForm(current => ({ ...current, [field]: value }))
      }

      const saveConfig = async event => {
        event.preventDefault()
        if (config === null || saveStatus === 'saving') return
        setSaveStatus('saving')
        setConfigError(null)
        setConfigNotice(null)
        const payload = {
          allowedRoots: configForm.allowedRoots.split(/\r?\n/).map(value => value.trim()).filter(Boolean),
          maxTasks: Number(configForm.maxTasks),
          approvalPolicy: configForm.approvalPolicy,
          agentPreset: configForm.agentPreset.trim(),
          provider: configForm.provider.trim(),
          model: configForm.model.trim(),
        }
        try {
          const result = await request('/cluster-worker-config', {
            method: 'POST',
            body: JSON.stringify(payload),
          })
          if (!mountedRef.current) return
          const next = result?.config ?? payload
          const values = formFromConfig(next)
          setConfig(next)
          setConfigForm(values)
          setConfigBaseline(JSON.stringify(values))
          setSaveStatus('saved')
          setConfigNotice(t('workerConfigSaved'))
          if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current)
          saveTimerRef.current = setTimeout(() => {
            saveTimerRef.current = null
            if (mountedRef.current) setSaveStatus('idle')
          }, 2000)
          setTimeout(() => {
            if (mountedRef.current) void load()
          }, 900)
        } catch (caught) {
          if (!mountedRef.current) return
          setSaveStatus('error')
          setConfigError(`${t('workerConfigSaveError')}${caught instanceof Error ? caught.message : String(caught)}`)
        }
      }

      const reportOnce = async () => {
        if (reportBusy) return
        setReportBusy(true)
        setReportError(null)
        setReportNotice(null)
        try {
          const payload = await request('/cluster-connect/report', { method: 'POST', body: '{}' })
          if (mountedRef.current) setReportNotice(payload?.in_progress === true ? t('workerReportInProgress') : t('workerReported'))
        } catch (caught) {
          if (mountedRef.current) setReportError(`${t('workerReportError')}${caught instanceof Error ? caught.message : String(caught)}`)
        } finally {
          if (mountedRef.current) setReportBusy(false)
        }
      }

      const body = []
      if (loading && state === null) {
        body.push(h('div', { key: 'loading', className: 'dc-empty' }, t('loading')))
      } else if (state === null) {
        body.push(h('div', { key: 'load-error', className: 'dc-form-error', role: 'alert' }, error ?? t('joinUnavailable')))
        body.push(h('div', { key: 'load-actions', className: 'dc-form-actions' }, h('button', {
          key: 'retry',
          type: 'button',
          className: 'dc-button',
          onClick: () => { void load() },
        }, t('retry'))))
      } else {
        body.push(h('div', { key: 'description', className: 'dc-muted' }, state.configured ? t('joinConfiguredDescription') : t('joinDescription')))
        if (!state.configured) {
          body.push(h('div', { key: 'tailscale', className: 'dc-muted' }, t('joinTailscaleHint')))
        }
        if (state.localControl) {
          body.push(h('div', { key: 'control-warning', className: 'dc-worker-warning', role: 'alert' }, t('joinControlWarning')))
        }
        if (state.hasFile && state.error) {
          body.push(h('div', { key: 'file-error', className: 'dc-form-error', role: 'alert' }, state.error))
        }
        if (state.configured) {
          body.push(h('div', { key: 'configured', className: 'dc-worker-section' }, [
            h('div', { key: 'actions', className: 'dc-worker-actions' }, h('button', {
              key: 'leave',
              type: 'button',
              className: 'dc-button dc-worker-remove',
              disabled: busy,
              onClick: () => { void leave() },
            }, busy ? t('joinLeaving') : t('joinLeave'))),
          ].filter(Boolean)))
        } else {
          body.push(h('form', { key: 'join-form', className: 'dc-form dc-worker-section', onSubmit: submit }, [
            h('textarea', {
              key: 'join',
              value: join,
              onChange: event => setJoin(event.target.value),
              placeholder: 'dshcluster1....',
              'aria-label': t('tailscaleJoin'),
              rows: 4,
              className: 'dc-worker-join-input',
            }),
            state.localControl ? h('label', { key: 'confirm', className: 'dc-worker-check' }, [
              h('input', {
                key: 'checkbox',
                type: 'checkbox',
                checked: confirmControl,
                onChange: event => setConfirmControl(event.target.checked),
              }),
              h('span', { key: 'text' }, t('joinConfirmControl')),
            ]) : null,
            h('div', { key: 'actions', className: 'dc-worker-actions' }, h('button', {
              key: 'submit',
              type: 'submit',
              className: 'dc-button dc-button--primary',
              disabled: busy || join.trim() === '' || (state.localControl && !confirmControl),
            }, busy ? t('joinSubmitting') : t('joinSubmit'))),
          ].filter(Boolean)))
        }
        if (notice) body.push(h('div', { key: 'notice', className: 'dc-pill dc-pill--info' }, notice))
        if (notice) body.push(h('div', { key: 'notice-hint', className: 'dc-muted' }, t('joinRestartHint')))
      }
      if (error && state !== null) body.push(h('div', { key: 'action-error', className: 'dc-form-error', role: 'alert' }, error))

      const roleLabel = state === null
        ? null
        : state.localControl
          ? t('workerRoleControl')
          : state.workerMode
            ? t('workerRoleWorker')
            : t('workerRoleUnconfigured')
      const side = state === null
        ? []
        : [
          h('section', { key: 'node-status', className: 'dc-worker-card' }, [
            h('h2', { key: 'title' }, t('workerNodeStatus')),
            h('div', { key: 'rows', className: 'dc-worker-rows' }, [
              h('div', { key: 'role', className: 'dc-worker-row' }, [
                h('span', { key: 'label', className: 'dc-worker-row-label' }, t('workerRoleLabel')),
                h('span', { key: 'value', className: 'dc-worker-row-value' }, roleLabel),
              ]),
              h('div', { key: 'node-name', className: 'dc-worker-row' }, [
                h('span', { key: 'label', className: 'dc-worker-row-label' }, t('workerNodeNameLabel')),
                h('span', { key: 'value', className: 'dc-worker-row-value' }, t('workerNodeNameAuto')),
              ]),
              state.schedulerUrl
                ? h('div', { key: 'scheduler', className: 'dc-worker-row' }, [
                  h('span', { key: 'label', className: 'dc-worker-row-label' }, t('tailscaleSchedulerUrl')),
                  h('span', { key: 'value', className: 'dc-worker-row-value' }, state.schedulerUrl),
                ])
                : null,
            ].filter(Boolean)),
          ]),
          h('section', { key: 'page-token', className: 'dc-worker-card dc-worker-token-card' }, [
            h('h2', { key: 'title' }, t('pageTokenSection')),
            h('div', { key: 'hint', className: 'dc-muted' }, t('pageTokenHint')),
            h('div', { key: 'actions', className: 'dc-worker-actions' }, h('button', {
              key: 'refresh-token',
              type: 'button',
              className: 'dc-button',
              disabled: tokenBusy,
              onClick: () => { void refreshToken() },
            }, tokenBusy ? t('pageTokenRefreshing') : t('refreshPageToken'))),
            tokenNotice ? h('div', { key: 'token-notice', className: 'dc-muted' }, tokenNotice) : null,
          ].filter(Boolean)),
        ]

      const saveIcon = saveState === 'saving'
        ? h('span', { key: 'icon', className: 'dc-worker-save-spinner', 'aria-hidden': 'true' })
        : saveState === 'saved'
          ? h('svg', { key: 'icon', className: 'dc-worker-save-check', viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': 'true' }, h('path', {
            d: 'M5.5 12.5l4.2 4.1 8.8-9.6',
            stroke: 'currentColor',
            strokeWidth: 2.6,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          }))
          : h('span', { key: 'icon', className: 'dc-worker-save-dot', 'aria-hidden': 'true' })
      const configCard = config === null
        ? null
        : h('section', { key: 'worker-config', className: 'dc-worker-card' }, [
          h('div', { key: 'head', className: 'dc-worker-card-head' }, [
            h('h2', { key: 'title' }, t('workerConfigTitle')),
            h('span', {
              key: 'state',
              className: `dc-worker-save-state dc-worker-save-state--${saveState}`,
              role: 'status',
              'aria-live': 'polite',
            }, [saveIcon, h('span', { key: 'label' }, saveLabel)]),
          ]),
          h('form', { key: 'form', className: 'dc-form dc-worker-section', onSubmit: saveConfig }, [
            h('div', { key: 'hint', className: 'dc-muted' }, t('workerConfigHint')),
            h('div', { key: 'scope', className: 'dc-worker-config-hint' }, t('workerConfigScopeHint')),
            h('label', { key: 'roots', className: 'dc-worker-config-field' }, [
              h('span', { key: 'label' }, t('workerConfigAllowedRoots')),
              h('textarea', {
                key: 'input',
                value: configForm.allowedRoots,
                onChange: event => updateConfig('allowedRoots', event.target.value),
                rows: 3,
                className: 'dc-worker-config-roots',
                spellCheck: false,
                'aria-label': t('workerConfigAllowedRoots'),
              }),
              h('span', { key: 'hint', className: 'dc-worker-config-hint' }, t('workerConfigAllowedRootsHint')),
            ]),
            h('div', { key: 'row', className: 'dc-form-row' }, [
              h('label', { key: 'max', className: 'dc-worker-config-field' }, [
                h('span', { key: 'label' }, t('workerConfigMaxTasks')),
                h('input', {
                  key: 'input',
                  type: 'number',
                  min: 1,
                  max: 64,
                  step: 1,
                  value: configForm.maxTasks,
                  onChange: event => updateConfig('maxTasks', event.target.value),
                  'aria-label': t('workerConfigMaxTasks'),
                }),
              ]),
              h('label', { key: 'approval', className: 'dc-worker-config-field' }, [
                h('span', { key: 'label' }, t('workerConfigApprovalPolicy')),
                h('select', {
                  key: 'input',
                  value: configForm.approvalPolicy,
                  onChange: event => updateConfig('approvalPolicy', event.target.value),
                  'aria-label': t('workerConfigApprovalPolicy'),
                }, [
                  h('option', { key: 'ask', value: 'ask' }, t('workerConfigApprovalAsk')),
                  h('option', { key: 'never', value: 'never' }, t('workerConfigApprovalNever')),
                ]),
              ]),
            ]),
            h('label', { key: 'preset', className: 'dc-worker-config-field' }, [
              h('span', { key: 'label' }, t('workerConfigAgentPreset')),
              h('input', {
                key: 'input',
                type: 'text',
                value: configForm.agentPreset,
                onChange: event => updateConfig('agentPreset', event.target.value),
                placeholder: 'default',
                'aria-label': t('workerConfigAgentPreset'),
              }),
              h('span', { key: 'hint', className: 'dc-worker-config-hint' }, t('workerConfigAgentPresetHint')),
            ]),
            h('div', { key: 'models', className: 'dc-form-row' }, [
              h('label', { key: 'provider', className: 'dc-worker-config-field' }, [
                h('span', { key: 'label' }, t('workerConfigProvider')),
                h('input', {
                  key: 'input',
                  type: 'text',
                  value: configForm.provider,
                  onChange: event => updateConfig('provider', event.target.value),
                  'aria-label': t('workerConfigProvider'),
                }),
              ]),
              h('label', { key: 'model', className: 'dc-worker-config-field' }, [
                h('span', { key: 'label' }, t('workerConfigModel')),
                h('input', {
                  key: 'input',
                  type: 'text',
                  value: configForm.model,
                  onChange: event => updateConfig('model', event.target.value),
                  'aria-label': t('workerConfigModel'),
                }),
              ]),
            ]),
            h('div', { key: 'model-hint', className: 'dc-worker-config-hint' }, t('workerConfigModelHint')),
            h('div', { key: 'actions', className: 'dc-worker-actions' }, [
              h('button', {
                key: 'save',
                type: 'submit',
                className: 'dc-button dc-button--primary',
                disabled: saveStatus === 'saving' || !configDirty,
              }, saveStatus === 'saving' ? t('workerConfigSaving') : t('workerConfigSave')),
              h('button', {
                key: 'report',
                type: 'button',
                className: 'dc-button',
                disabled: reportBusy,
                onClick: () => { void reportOnce() },
              }, reportBusy ? t('workerReporting') : t('workerReportNow')),
            ]),
            configError ? h('div', { key: 'config-error', className: 'dc-form-error', role: 'alert' }, configError) : null,
            configNotice ? h('div', { key: 'config-notice', className: 'dc-muted' }, configNotice) : null,
            reportError ? h('div', { key: 'report-error', className: 'dc-form-error', role: 'alert' }, reportError) : null,
            reportNotice ? h('div', { key: 'report-notice', className: 'dc-muted' }, reportNotice) : null,
          ].filter(Boolean)),
        ])

      return h('div', { className: 'dc-page dc-worker-page' }, [
        h('style', { key: 'styles' }, STYLES + JOIN_STYLES),
        h('header', { key: 'hero', className: 'dc-worker-hero' }, [
          h('div', { key: 'icon', className: 'dc-worker-hero-icon' }, h(ClusterIcon, { size: 20 })),
          h('div', { key: 'text', className: 'dc-worker-hero-text' }, [
            h('h1', { key: 'title', className: 'dc-title' }, t('workerPanel')),
            h('p', { key: 'subtitle', className: 'dc-subtitle' }, t('workerPageSubtitle')),
          ]),
          state === null ? null : h('span', {
            key: 'status',
            className: `dc-pill dc-worker-hero-status ${state.configured ? 'dc-pill--good' : 'dc-pill--muted'}`,
          }, state.configured ? t('joinConfigured') : t('joinNotConfigured')),
        ].filter(Boolean)),
        h('div', { key: 'layout', className: 'dc-worker-layout' }, [
          h('div', { key: 'main', className: 'dc-worker-main' }, [
            h('section', { key: 'join', className: 'dc-worker-card' }, [
              h('div', { key: 'head', className: 'dc-worker-card-head' }, [
                h('h2', { key: 'title' }, state?.configured ? t('workerConnectionConfiguredTitle') : t('workerConnectionTitle')),
              ]),
              h('div', { key: 'body', className: 'dc-worker-section' }, body),
            ]),
            configCard,
          ].filter(Boolean)),
          ...side,
        ]),
      ])
    }

    class UiErrorBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error, info) {
        console.error('dsh-cluster: UI error', error, info)
      }

      render() {
        if (this.state.error == null) return this.props.children
        const t = this.props.t
        const label = typeof t === 'function' ? t('uiErrorTitle') : 'dsh-cluster panel error'
        const body = typeof t === 'function' ? t('uiErrorBody') : 'The error was isolated.'
        const retry = typeof t === 'function' ? t('retry') : 'Retry'
        return h('div', { className: 'dc-card dc-form-error', role: 'alert' }, [
          h('strong', { key: 'title' }, label),
          h('div', { key: 'message' }, String(this.state.error?.message ?? this.state.error)),
          h('div', { key: 'body', className: 'dc-muted' }, body),
          h('button', {
            key: 'retry',
            type: 'button',
            className: 'dc-button',
            onClick: () => this.setState({ error: null }),
          }, retry),
        ])
      }
    }

    function SafeClusterPanel(props) {
      return h(UiErrorBoundary, { t: props.t }, h(ClusterPanel, props))
    }

    function SafeWorkerJoinPage(props) {
      return h(UiErrorBoundary, { t: props.t }, h(WorkerJoinPage, props))
    }

    function SafeWorkerFloatHost(props) {
      return h(UiErrorBoundary, { t: props.t }, h(WorkerFloatHost, props))
    }

    function ClusterIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      }, [
        h('circle', { key: 'a', cx: 12, cy: 5, r: 2.2 }),
        h('circle', { key: 'b', cx: 5, cy: 18, r: 2.2 }),
        h('circle', { key: 'c', cx: 19, cy: 18, r: 2.2 }),
        h('path', { key: 'd', d: 'M10.9 7 6.2 16M13.1 7l4.7 9M7.2 18h9.6' }),
      ])
    }

    return {
      inject: ['slots', 'locale'],
      async apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-cluster: locale dictionaries')
        const t = ctx.locale.bind(NS)
        let workerMode = false
        let workerApiAvailable = false
        try {
          const response = await fetch(apiUrl('/cluster-connect/state'), {
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (response.ok) {
            const state = await response.json()
            workerMode = state?.workerMode === true
            workerApiAvailable = true
          }
        } catch {}

        if (workerApiAvailable) {
          ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: WORKER_PANEL_ID,
            locale: NS,
          }, SafeWorkerJoinPage))
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: WORKER_PANEL_ID,
            order: 6,
            label: () => t('workerPanel'),
            locale: NS,
          }, ClusterIcon))
        }

        if (workerMode) return
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, SafeClusterPanel))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 5,
          label: () => t('panel'),
          locale: NS,
        }, ClusterIcon))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'cluster.workerFloat',
          locale: NS,
        }, SafeWorkerFloatHost))
      },
    }
  },
})
