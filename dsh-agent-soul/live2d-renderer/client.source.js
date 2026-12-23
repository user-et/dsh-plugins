import { createLive2DRenderer } from '@charivo/render-live2d'

window.__ModuleLoader__.load({
  id: 'dsh-agent-soul-live2d-renderer',
  factory() {
    return { apply() {}, createLive2DRenderer }
  },
})
