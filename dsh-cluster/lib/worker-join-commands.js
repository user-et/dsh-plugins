/** DSH slash commands for configuring a worker without the browser panel. */
import { clearWorkerJoin, writeWorkerJoin } from './worker-join-file.js'

function commandResult(kind, text) {
  return { kind, text }
}

export function createWorkerJoinCommandDefinitions(options = {}) {
  const profileDir = options.profileDir
  const isLocalControl = typeof options.isLocalControl === 'function' ? options.isLocalControl : () => false
  const storageUnavailable = () => commandResult('error', '当前 profile 没有可用的存储目录，无法配置 worker 入群。')

  return [
    {
      name: 'cluster-join',
      description: '使用 join 码把本节点接入 DSH 集群',
      input: { hint: '<join 码>' },
      recordInput: false,
      handler: ({ rawInput } = {}) => {
        if (typeof profileDir !== 'string' || profileDir.length === 0) return storageUnavailable()
        const code = typeof rawInput === 'string' ? rawInput.trim() : ''
        if (code.length === 0) return commandResult('error', '用法：/cluster-join <join 码>')
        if (isLocalControl()) {
          return commandResult('error', '此节点正在运行本地控制面；请先停用 cluster-meta / cluster-scheduler，或使用 Web 入群页面。')
        }
        try {
          writeWorkerJoin(profileDir, code)
        } catch (error) {
          if (error instanceof TypeError) return commandResult('error', 'join 码无效。')
          return commandResult('error', '保存 worker 入群配置失败。')
        }
        return commandResult('success', '已保存 worker 入群配置，请重启 DSH。重启后本地控制面角色会自动跳过。')
      },
    },
    {
      name: 'cluster-leave',
      description: '移除本节点的 worker 入群配置',
      recordInput: false,
      handler: () => {
        if (typeof profileDir !== 'string' || profileDir.length === 0) return storageUnavailable()
        clearWorkerJoin(profileDir)
        return commandResult('success', '已移除 worker 入群配置，请重启 DSH。')
      },
    },
  ]
}

export function registerWorkerJoinCommands(ctx, options = {}) {
  if (typeof ctx.inject !== 'function') return
  const definitions = createWorkerJoinCommandDefinitions(options)
  ctx.inject(['commands'], commandCtx => {
    for (const definition of definitions) {
      commandCtx.effect(
        () => commandCtx.commands.register(definition),
        `dsh-cluster-worker: ${definition.name} command`,
      )
    }
  })
}
