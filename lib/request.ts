"use client";

import axios, { type AxiosRequestConfig } from "axios";
import type { ApiResponse } from "@/types/api";
import { clearSession, getSession } from "./auth";
import { showMessage } from "./toast";

/**
 * 用户端统一请求层。
 *
 * 对外形态与 along-manage-frontend 的 lib/request.ts 完全一致：
 *   request.get<T>(url) / post<T>(url, data) / put / patch / delete
 * 调用方拿到的是「拆过包的 data」，失败统一 reject 一个 RequestError，
 * 并且默认已经弹过提示，不想弹就传 { silent: true }。
 *
 * 内部用 axios：AxiosRequestConfig 的 signal / timeout / validateStatus 足够覆盖
 * 取消、超时、非 2xx 三种情况，不需要自己拼 AbortController。
 * 只有一处需要留意——axios 走 XHR，GET 可能命中浏览器缓存，
 * 所以显式带上 no-cache 头，等价于 fetch 的 cache: "no-store"。
 */

/** 后端地址前缀。默认走 Next 的 rewrite 代理（见 next.config.ts），浏览器不直连后端 */
const BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api";

/** 请求超时（毫秒） */
const TIMEOUT = 15000;

/** 后端约定的成功业务码；R.ok() 用的是 200，0 是为兼容别的服务留的 */
const SUCCESS_CODES: readonly number[] = [200, 0];

/** 相同文案在该时间窗口内只弹一次，避免并发请求集体失败时提示刷屏 */
const TOAST_DEDUPE_WINDOW = 2000;
const recentToasts = new Map<string, number>();

/** HTTP 状态码对应的用户可读文案 */
const HTTP_ERROR_MESSAGE: Record<number, string> = {
  400: "请求参数有误",
  401: "登录状态已失效，请重新登录",
  403: "没有权限执行该操作",
  404: "请求的资源不存在",
  408: "请求超时",
  429: "操作过于频繁，请稍后重试",
  500: "服务器内部错误",
  502: "网关异常",
  503: "服务暂不可用",
  504: "网关超时",
};

/** 每个请求可单独配置的选项 */
export interface RequestOptions {
  /** 为 true 时失败不自动弹提示；Promise 仍会 reject，由调用方自己处理 */
  silent?: boolean;
  /** 外部取消信号（组件卸载、切换空间时取消上一个请求） */
  signal?: AbortSignal;
  /** 覆盖默认超时时间 */
  timeout?: number;
}

/**
 * 请求层统一抛出的错误类型。
 *
 * 调用方 catch 到的永远是同一种结构，不用区分「网络错误」「HTTP 错误」
 * 「后端业务码错误」，并且可以配合 instanceof 做判断。
 */
export class RequestError extends Error {
  /** 业务错误码；HTTP 层错误时为状态码，网络异常/取消时为 0 */
  code: number;
  /** 原始响应或原始错误，排查问题时用 */
  raw: unknown;

  constructor(message: string, code: number, raw?: unknown) {
    super(message);
    this.name = "RequestError";
    this.code = code;
    this.raw = raw;
  }
}

function showErrorToast(message: string, description?: string) {
  const now = Date.now();
  const last = recentToasts.get(message);
  if (last !== undefined && now - last < TOAST_DEDUPE_WINDOW) return;

  recentToasts.set(message, now);
  showMessage("error", message, description);

  // 顺手清掉过期记录，否则这个 Map 会一直增长
  for (const [key, at] of recentToasts) {
    if (now - at >= TOAST_DEDUPE_WINDOW) recentToasts.delete(key);
  }
}

function isApiResponse(value: unknown): value is ApiResponse<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof (value as { code: unknown }).code === "number"
  );
}

/**
 * axios 会按 Content-Type 自动解析 JSON；但后端异常时可能返回纯文本或 HTML，
 * 这类响应要按「非标准响应」处理，所以字符串再尝试解析一次，失败就是 null。
 */
function normalizeBody(raw: unknown): unknown {
  if (typeof raw !== "string") return raw ?? null;
  if (!raw) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

/** 全局唯一的 axios 实例，超时和 baseURL 在这里定一次 */
const client = axios.create({
  baseURL: BASE_URL,
  timeout: TIMEOUT,
});

async function send<T>(
  method: string,
  url: string,
  data?: unknown,
  options: RequestOptions = {},
): Promise<T> {
  const { silent = false, timeout = TIMEOUT } = options;

  const headers: Record<string, string> = {
    // 地图数据随时会变，显式要求浏览器不要命中缓存（等价于 fetch 的 cache: "no-store"）
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
  };
  // 只有带 body 的请求才声明 JSON，GET 带上会让部分网关多一次预检
  if (data !== undefined) headers["Content-Type"] = "application/json";

  // 已登录就把后端下发的 token 挂上；tokenName 由登录接口给出，缺省 satoken
  const session = getSession();
  if (session?.tokenValue) headers[session.tokenName] = session.tokenValue;

  const config: AxiosRequestConfig = {
    method,
    url,
    data,
    headers,
    timeout,
    signal: options.signal,
    // 不让 axios 自己抛 HTTP 异常，四种情况的判断集中在下面一处
    validateStatus: () => true,
  };

  try {
    const response = await client.request<unknown>(config);
    const body = normalizeBody(response.data);

    // 情况一：后端返回了非 2xx（正常业务错误不会走这里，HTTP 恒为 200）
    if (response.status < 200 || response.status >= 300) {
      // token 过期/被踢：清掉本地会话，下次进页面会退回游客态（本地草稿）
      if (response.status === 401) clearSession();
      const message =
        HTTP_ERROR_MESSAGE[response.status] ?? `请求失败（${response.status}）`;
      if (!silent) showErrorToast(message);
      throw new RequestError(message, response.status, body ?? response);
    }

    // 情况二：不是 { code, message, data } 约定（文件流、纯文本等），原样返回
    if (!isApiResponse(body)) {
      return body as T;
    }

    // 情况三：业务成功，统一拆包
    if (SUCCESS_CODES.includes(body.code)) {
      return body.data as T;
    }

    // 情况四：业务失败。C 端现在有登录态了：401 同时清会话，
    // 页面下次加载会退回本地仓储；未登录的游客本来就不会发这些请求
    if (body.code === 401) clearSession();
    const message = body.message || "请求失败";
    if (!silent) showErrorToast(message);
    throw new RequestError(message, body.code, body);
  } catch (error) {
    // 上一段主动抛的 RequestError 原样透传，不要被下面误判成网络错误
    if (error instanceof RequestError) throw error;

    // 调用方主动取消（切换空间、组件卸载），不算错误，也不弹提示
    if (options.signal?.aborted || axios.isCancel(error)) {
      throw new RequestError("请求已取消", 0, error);
    }

    // axios 自己的超时：XHR 下是 ECONNABORTED，开了 clarifyTimeoutError 会是 ETIMEDOUT
    const code = axios.isAxiosError(error) ? error.code : undefined;
    if (code === "ECONNABORTED" || code === "ETIMEDOUT") {
      const message = "请求超时，请稍后重试";
      if (!silent) showErrorToast(message);
      throw new RequestError(message, 0, error);
    }

    const message = "网络异常，请检查网络后重试";
    if (!silent) showErrorToast(message);
    throw new RequestError(message, 0, error);
  }
}

/**
 * 统一请求方法。
 *
 * 返回类型就是业务数据的类型——`request.get<MapSpace[]>('/map/spaces')` 直接得到
 * `Promise<MapSpace[]>`，不需要再取 `.data`，也不需要 `as` 断言。
 *
 * @example
 * const spaces = await request.get<MapSpace[]>('/map/spaces')
 * await request.post('/map/layers', { spaceId: 1, name: '图层一' })
 * await request.delete('/map/features/3', { silent: true })
 */
export const request = {
  get<T>(url: string, options?: RequestOptions) {
    return send<T>("GET", url, undefined, options);
  },
  post<T, D = unknown>(url: string, data?: D, options?: RequestOptions) {
    return send<T>("POST", url, data, options);
  },
  put<T, D = unknown>(url: string, data?: D, options?: RequestOptions) {
    return send<T>("PUT", url, data, options);
  },
  patch<T, D = unknown>(url: string, data?: D, options?: RequestOptions) {
    return send<T>("PATCH", url, data, options);
  },
  delete<T>(url: string, options?: RequestOptions) {
    return send<T>("DELETE", url, undefined, options);
  },
};

export default request;
