import { CLIENT_FEATURES, CLIENT_NAMESPACE, PANEL_ID } from '../shared/index.js'
import { TASK_FEATURE_ID, TASK_TABS } from '../features/tasks/index.js'
import { WORKER_FEATURE_ID, WORKER_TABS } from '../features/workers/index.js'

/**
 * Client source composition metadata. The public client.js remains the DSH
 * loader artifact; this module keeps feature ownership explicit for source
 * tooling and structural checks without changing the browser loader contract.
 */
export const clusterClientComposition = Object.freeze({
  namespace: CLIENT_NAMESPACE,
  panelId: PANEL_ID,
  features: Object.freeze({
    [TASK_FEATURE_ID]: Object.freeze({ tabs: TASK_TABS }),
    [WORKER_FEATURE_ID]: Object.freeze({ tabs: WORKER_TABS }),
  }),
  featureOrder: CLIENT_FEATURES,
})
