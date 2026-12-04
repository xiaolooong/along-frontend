"use client";

/**
 * C 端登录态。
 *
 * 后端 `/cms/user/login` 返回 `{ tokenName, tokenValue, expiresIn, userId }`，
 * 这里把三样都落在 localStorage；请求层读 tokenName / tokenValue 注入请求头。
 *
 * 登录入口在顶栏右侧的 LoginDialog：提交成功后调一次 `setSession(...)`，
 * 页面便从浏览器本地切到数据库，并把本地草稿导进去（见 lib/store/index.ts）。
 */

const STORAGE_KEY = "along.auth.v1";

export interface AuthSession {
  /** 请求头名称，后端下发的 tokenName；缺省 satoken */
  tokenName: string;
  /** 请求头取值 */
  tokenValue: string;
  /** 过期时间戳（毫秒）；null 表示不按时间判，只靠后端 401 */
  expiresAt: number | null;
  /** 登录用户 id，仅用于展示，不参与鉴权 */
  userId: string | null;
  /** 昵称，顶栏展示用；登录后由 /cms/user/me 回填 */
  name: string | null;
  /** 登录邮箱，顶栏与账号菜单展示用 */
  email: string | null;
}

/** 登录成功后传进来的原始信息，字段名对齐后端 UserLoginVO */
export interface SessionInput {
  tokenName?: string;
  tokenValue: string;
  /**
   * 有效期（秒）。后端 Long 走全局序列化器，实际返回的是字符串 "2592000"，
   * 所以这里两种都收，用 Number() 归一。
   */
  expiresIn?: number | string | null;
  userId?: string | number | null;
  name?: string | null;
  email?: string | null;
}

type Listener = () => void;

const listeners = new Set<Listener>();

/** undefined 表示还没读过；null 表示读过但没有会话 */
let cached: AuthSession | null | undefined;

function readStorage(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<AuthSession> | null;
    if (!value || typeof value.tokenValue !== "string" || !value.tokenValue) {
      return null;
    }
    return {
      tokenName:
        typeof value.tokenName === "string" && value.tokenName
          ? value.tokenName
          : "satoken",
      tokenValue: value.tokenValue,
      expiresAt: typeof value.expiresAt === "number" ? value.expiresAt : null,
      userId: typeof value.userId === "string" ? value.userId : null,
      name: typeof value.name === "string" ? value.name : null,
      email: typeof value.email === "string" ? value.email : null,
    };
  } catch {
    return null;
  }
}

function snapshot(): AuthSession | null {
  if (cached === undefined) cached = readStorage();
  return cached;
}

function emit() {
  for (const listener of listeners) listener();
}

/** 当前会话；未登录返回 null */
export function getSession(): AuthSession | null {
  return snapshot();
}

/** 是否已登录：有 token 且没过期（过期时间未知时交给后端 401 判定） */
export function isLoggedIn(): boolean {
  const session = snapshot();
  if (!session) return false;
  if (session.expiresAt !== null && session.expiresAt <= Date.now()) return false;
  return true;
}

/** 登录成功后写入会话 */
export function setSession(input: SessionInput): void {
  // 后端把 Long 序列化成字符串，先归一成数字再算过期时间
  const expiresIn = Number(input.expiresIn);
  const session: AuthSession = {
    tokenName: input.tokenName || "satoken",
    tokenValue: input.tokenValue,
    expiresAt:
      Number.isFinite(expiresIn) && expiresIn > 0
        ? Date.now() + expiresIn * 1000
        : null,
    userId: input.userId === null || input.userId === undefined ? null : String(input.userId),
    name: input.name ?? null,
    email: input.email ?? null,
  };

  cached = session;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // 隐私模式写不进去也不影响本次会话（内存里有）
  }
  emit();
}

/**
 * 回填账号资料（昵称 / 邮箱）。
 *
 * 登录接口只下发 token，昵称要另外调 /cms/user/me；拿到后写回会话，
 * 刷新页面时顶栏才能直接显示，不用再请求一次。
 */
export function patchSessionProfile(profile: {
  name?: string | null;
  email?: string | null;
}): void {
  const session = snapshot();
  if (!session) return;

  cached = {
    ...session,
    name: profile.name ?? session.name,
    email: profile.email ?? session.email,
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cached));
  } catch {
    // 忽略
  }
  emit();
}

/** 退出登录 / token 失效时清空 */
export function clearSession(): void {
  if (cached === null) return;
  cached = null;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 忽略
  }
  emit();
}

/** 订阅登录态变化，返回取消订阅函数 */
export function subscribeSession(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// 另一个标签页登录 / 退出时同步过来
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    cached = undefined;
    emit();
  });
}
