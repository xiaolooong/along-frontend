import { request } from "@/lib/request";

/**
 * C 端账号接口。
 *
 * 登录 / 注册都带 `silent`：错误要显示在弹窗里，不能再弹一个全局 toast。
 */

/** 后端 UserLoginVO；Long 走全局序列化器，expiresIn / userId 都是字符串 */
export interface LoginResult {
  tokenName: string;
  tokenValue: string;
  expiresIn: string;
  userId: string;
}

/** 后端 UserVO 里前端用得上的字段 */
export interface UserProfile {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}

export const authApi = {
  /** 邮箱 + 密码登录 */
  login(email: string, password: string) {
    return request.post<LoginResult>(
      "/cms/user/login",
      { email, password },
      { silent: true },
    );
  },

  /** 邮箱注册；name 后端必填，前端取邮箱前缀兜底 */
  register(email: string, password: string, name: string) {
    return request.post<UserProfile>(
      "/cms/user/register",
      { email, password, name },
      { silent: true },
    );
  },

  /** 注销当前会话 */
  logout() {
    return request.post<void>("/cms/user/logout", undefined, { silent: true });
  },

  /** 当前登录用户资料（需带 token） */
  me() {
    return request.get<UserProfile>("/cms/user/me", { silent: true });
  },
};
