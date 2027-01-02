export * as anim from './animation';
export { ikPoleTrack } from './animation';
export {
  bakeMaterial,
  bakeMaterialToStandard,
  bakeSceneMaterials,
  bakeTextures,
  needsTextureBake,
  type BakeMaterialContext,
  type BakedMaterials,
  type BakeTexturesOptions,
} from './bake';
export { generateModelCode } from './codegen';
export * as csg from './csg';
export {
  buildGLB,
  buildOBJ,
  EXPORT_EXTENSIONS,
  exportScene,
  isExportFormat,
  selectClips,
  type ExportEncoding,
  type ExportFormat,
  type SceneExport,
  type SceneExportOptions,
} from './exporters';
export * as geo from './geometry';
export * as mat from './materials';
export * as physics from './physics';
export * as rig from './rig';
export {
  addIKChain,
  applyIK,
  bakeIKClips,
  collectIKChains,
  getIKChains,
  resetIKChains,
  solveIKChain,
  type IkChain,
  type IkChainSpec,
} from './rig';
export {
  bakeClips,
  createSecondarySimulation,
  markBody,
  SecondarySimulation,
  type BakePhysicsOptions,
  type PhysicsBodyOptions,
  type SecondaryPhysicsOptions,
} from './physics';
export * as selfcheck from './selfcheck';
export {
  analyzeGeometry,
  isSelfCheckPassing,
  type SelfCheckCode,
  type SelfCheckIssue,
  type SelfCheckOptions,
  type SelfCheckReport,
  type SelfCheckSeverity,
  type SelfCheckSupport,
} from './selfcheck';
export { prepareScript } from './script';
export {
  Studio,
  type MaterialInfo,
  type SceneDescription,
  type SceneNodeInfo,
  type StudioContext,
} from './studio';
