var AgentSoulClientConstants = Object.freeze({
  NS: 'agentSoul',
  API: '/agent-soul',
  MODULE_ALIASES: Object.freeze({ capability: 'skills', mind: 'rules', memory: null, body: 'live2d' }),
  MODULE_META: Object.freeze([
    Object.freeze(['identity', 'identityRole']), Object.freeze(['state', 'stateRole']), Object.freeze(['capability', 'capabilityRole']),
    Object.freeze(['mind', 'mindRole']), Object.freeze(['memory', 'memoryRole']), Object.freeze(['body', 'bodyRole']),
  ]),
  LIVE2D_MODEL: 'https://raw.githubusercontent.com/Live2D/CubismWebSamples/b1de66b0b1f1cb881d95fb6158622aeb6a2827bd/Samples/Resources/Hiyori/Hiyori.model3.json',
  LIVE2D_STAGE_TIMEOUT: 15000,
  LIVE2D_NOTICE: 'This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.',
  PAGES: Object.freeze(['overview', 'identity', 'state', 'mind', 'star', 'memory', 'body', 'settings']),
})
