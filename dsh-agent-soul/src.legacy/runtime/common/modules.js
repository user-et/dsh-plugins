// Compatibility export for the public runtime boundary. Canonical vocabulary lives
// in ./vocabulary so legacy aliases cannot become a second source of truth.
export {
  MODULE_IDS,
  LEGACY_MODULE_IDS,
  resolveModuleId,
  createModuleConfig,
  createModuleAccessors,
  isModuleId,
  projectModules,
} from './vocabulary/index.js'
