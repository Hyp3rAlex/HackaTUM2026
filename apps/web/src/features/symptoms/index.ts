export { SymptomAtlas, type SymptomAtlasProps } from './SymptomAtlas';
export {
  REGIONS,
  canExamine,
  childRegions,
  getRegion,
  isRegionId,
  regionAncestry,
  regionLabel,
  type AnatomicalRegion,
  type AnatomicalRegionId,
  type CameraTarget,
  type Laterality,
  type RegionView,
  type Side,
} from './regions';
export { DESCRIPTORS, buildQuestion, getDescriptor, hasClosedQuestion, type DescriptorGroup, type DescriptorId, type QuestionKind, type SymptomDescriptor } from './descriptors';
export {
  createObservation,
  loadObservations,
  observationToText,
  observationsReducer,
  observationsToText,
  type ObservationAction,
  type ObservationSource,
  type Severity,
  type SocratesDetails,
  type SymptomObservation,
} from './observations';
