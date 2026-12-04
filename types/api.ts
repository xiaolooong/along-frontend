/**
 * 后端统一响应包裹：{ code, message, data }
 *
 * 与 along-manage-frontend 的 types/api.ts 保持同一份契约，
 * 两个前端共用一套后端，拆包规则必须一致。
 */
export interface ApiResponse<T = unknown> {
  /** 业务码：200 成功；其它为业务错误。HTTP 状态码恒为 200，不要用状态码判断成败 */
  code: number;
  /** 提示文案，失败时用于展示 */
  message: string;
  data: T;
}
