// 프론트엔드·백엔드 공통 계약은 백엔드의 shared/api-types.ts 하나만 쓴다 (REQ-005).
// 타입만 가져오므로 빌드 결과물에는 아무것도 포함되지 않는다.
export type * from '../../../shared/api-types';
