/**
 * Approval answerer for narrow, deterministic safe operations.
 *
 * Approval requests deliberately do not carry tool arguments, so the
 * `tools/pre-execute` waterfall captures arguments by agent and call id first.
 * The `approval/request` waterfall can then auto-approve only the captured
 * calls whose exact template and action are enabled; everything else delegates
 * to the remaining answerers (the human approval UI). The approval service
 * still records its audit pair for every decision, and a `never` session
 * policy is enforced before this listener runs.
 *
 * Rule configuration, hit counters, and the recent approval log live in a
 * profile-local store. The browser panel and the authenticated management API
 * are mounted only when the Web server and connection services are present.
 *
 * @module dsh-approval-rules
 */

import { join } from 'node:path'
import { hasAutoApprovalRule } from '../domain/rules/rules.js'
import { ApprovalRuleStore } from '../infrastructure/rules/store.js'
import { createApprovalRulesHttpHandler } from './rules/http.js'

export const inject = ['approval', 'tools']

export function apply(ctx, config = {}) {
  const profileDir = ctx.get?.('profileContext')?.dir
  const storageDir = typeof config.storageDir === 'string' && config.storageDir.length > 0
    ? config.storageDir
    : typeof profileDir === 'string' && profileDir.length > 0
      ? join(profileDir, 'approval-rules')
      : undefined
  const store = new ApprovalRuleStore({ storageDir })

  // Official Auto review is the sole authority for a session that selected
  // its permission preset. Resolve the optional service at approval time so
  // activation order cannot hide it; a missing/unreadable preset service
  // fails closed to the remaining answerer instead of applying rules blindly.
  const usesAutoReview = (session) => {
    const permissionPresets = ctx.get?.('permissionPresets')
    if (permissionPresets === undefined) return false
    try {
      return permissionPresets.current(session) === 'auto'
    } catch {
      return true
    }
  }

  /** @type {WeakMap<object, Map<string, { name: string, arguments: unknown }>>} */
  const captured = new WeakMap()

  const bucketFor = (agent) => {
    let bucket = captured.get(agent)
    if (bucket === undefined) {
      bucket = new Map()
      captured.set(agent, bucket)
    }
    return bucket
  }

  ctx.effect(() => {
    const stopCapture = ctx.on('tools/pre-execute', (exec, next) => {
      if (exec.agent !== undefined && typeof exec.callId === 'string' && hasAutoApprovalRule(exec.name)) {
        bucketFor(exec.agent).set(exec.callId, { name: exec.name, arguments: exec.arguments })
      }
      return next()
    }, { prepend: true })

    const stopApproval = ctx.on('approval/request', (request, next) => {
      if (request.signal?.aborted) return next()
      if (typeof request.callId !== 'string') return next()

      const bucket = captured.get(request.agent)
      const call = bucket?.get(request.callId)
      if (call === undefined || call.name !== request.toolName) return next()
      if (usesAutoReview(request.agent.session)) return next()

      bucket.delete(request.callId)
      store.observeRequest(call.name, call.arguments)
      return store.authorize(call.name, call.arguments) !== undefined ? 'allowed-once' : next()
    }, { prepend: true })

    const stopResult = ctx.on('tools/result', (exec) => {
      if (exec.agent !== undefined && typeof exec.callId === 'string') {
        captured.get(exec.agent)?.delete(exec.callId)
      }
    })

    return () => {
      stopCapture?.()
      stopApproval?.()
      stopResult?.()
    }
  }, 'dsh-approval-rules: auto-approve configured read-only calls')

  // Optional Web surface: keep the approval rules working in headless profiles
  // that have no Web server or browser connection.
  ctx.inject(['webServer', 'connection'], (webCtx) => {
    webCtx.effect(() => {
      const handler = createApprovalRulesHttpHandler({
        store,
        connection: webCtx.connection,
        logger: ctx.logger,
      })
      const disposeRoute = webCtx.webServer.register({
        kind: 'prefix',
        path: '/approval-rules',
        auth: 'required',
        handler,
      })
      return () => disposeRoute?.()
    }, 'dsh-approval-rules: management route')
  })
}
