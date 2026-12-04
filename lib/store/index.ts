import { clearSession, getSession, isLoggedIn } from "@/lib/auth";
import { RequestError } from "@/lib/request";
import type { MapSpace } from "@/types/map-space";
import {
  claimLocalDraft,
  clearLocalDraft,
  commitLocalDraft,
  createLocalStore,
  readLocalDraft,
  releaseLocalDraft,
} from "./local-store";
import { createRemoteStore } from "./remote-store";
import { toNewFeature, type MapStore } from "./types";

/**
 * 仓储选择：游客用本地，登录后用数据库。
 *
 * 登录态只有一个来源 —— lib/auth.ts 里的 token。没有 token 就绝不会碰 /api/map，
 * 所以「未登录的数据不可能进库」是由调用链保证的，而不是靠后端放行。
 */

/** 迁移统计，页面用来提示「已导入 N 个空间」 */
export interface MigrationResult {
  spaces: number;
  layers: number;
  features: number;
}

export interface ResolvedStore {
  store: MapStore;
  /** 本次是否发生了游客数据导入；没导入为 null */
  migrated: MigrationResult | null;
  /** 导入失败的原因；失败时本地数据保留、不清空 */
  migrationError: unknown;
}

/** 导入指纹：同一份草稿 + 同一个账号只导一次，防止页面重载 / 多标签页重复导入 */
const MARK_KEY = "along.map.migrated.v1";

interface MigratedMark {
  /** 账号标识：优先 userId，没有就退化成 token */
  identity: string;
  /** 草稿内容指纹 */
  hash: string;
  at: number;
}

/** djb2，够用且不引依赖 */
function draftHash(spaces: MapSpace[]): string {
  const text = JSON.stringify(spaces);
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0;
  }
  return `${text.length}-${(hash >>> 0).toString(36)}`;
}

function readMark(): MigratedMark | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MARK_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<MigratedMark> | null;
    if (!value || typeof value.identity !== "string" || typeof value.hash !== "string") {
      return null;
    }
    return { identity: value.identity, hash: value.hash, at: value.at ?? 0 };
  } catch {
    return null;
  }
}

function writeMark(mark: MigratedMark): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(MARK_KEY, JSON.stringify(mark));
  } catch {
    // 写不进去只会导致下次再判一次，不影响正确性
  }
}

/**
 * 跨上下文互斥：Web Locks 是同源的，能让两个标签页 / 两次文档加载排成队。
 * 不支持时退化成直接执行（此时仍有 claimLocalDraft + 指纹兜底）。
 */
function withMigrationLock<T>(task: () => Promise<T>): Promise<T> {
  const locks =
    typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks || typeof locks.request !== "function") {
    return task();
  }
  return locks.request("along.map.migrate", task) as Promise<T>;
}

/**
 * 把本地草稿按「空间 → 图层 → 要素」的顺序写进数据库。
 *
 * 只在登录后调用一次。三层防护，缺一不可：
 *   1. Web Locks —— 跨标签页排队，同一时刻只有一个上下文在导；
 *   2. 指纹 —— 同一份草稿给同一个账号只导一次，挡住页面重载；
 *   3. claimLocalDraft —— 原子取走草稿，失败时还能还回去。
 *
 * 中途失败会回滚这次已经建出来的空间，并把草稿还回本地，保证下次能重试、
 * 也不会出现重复数据。
 */
async function migrateGuestDraft(remote: MapStore): Promise<MigrationResult | null> {
  return withMigrationLock(() => runMigration(remote));
}

async function runMigration(remote: MapStore): Promise<MigrationResult | null> {
  const draft = readLocalDraft();
  if (draft.length === 0) return null;

  const session = getSession();
  const identity = session?.userId ?? session?.tokenValue ?? "anonymous";
  const hash = draftHash(draft);

  // 这份草稿已经给这个账号导过一次了：本地这份是残留（页面重载、另一标签页种回来的），直接清掉
  const mark = readMark();
  if (mark && mark.identity === identity && mark.hash === hash) {
    clearLocalDraft();
    return null;
  }

  // 原子取走：并发调用（StrictMode 双次 effect、两个标签页）只有一个能拿到
  const claimed = await claimLocalDraft();
  if (!claimed) return null;

  const createdSpaceIds: string[] = [];
  let layers = 0;
  let features = 0;

  try {
    for (const space of claimed) {
      const createdSpace = await remote.createSpace(space.name);
      createdSpaceIds.push(createdSpace.id);

      for (const layer of space.layers) {
        const createdLayer = await remote.createLayer(
          createdSpace.id,
          layer.name,
          layer.color,
        );
        layers += 1;

        // 本地把图层隐藏了，导入后也要保持隐藏
        if (!layer.visible) {
          await remote.setLayerVisible(createdLayer.id, false);
        }

        for (const feature of layer.features) {
          await remote.createFeature(createdLayer.id, toNewFeature(feature));
          features += 1;
        }
      }
    }
  } catch (error) {
    // 回滚：删掉这次已经建出来的空间（后端是级联逻辑删除），避免重复导入
    let rolledBack = true;
    for (const id of createdSpaceIds) {
      try {
        await remote.deleteSpace(id);
      } catch {
        // 尽力而为，回滚失败也不该盖掉原始错误
        rolledBack = false;
      }
    }
    if (rolledBack) {
      // 干净回滚：草稿还回去，下次进来可以重试
      releaseLocalDraft(claimed);
    } else {
      // 回滚没删干净，库里已经留下这次建的空间。此时再把草稿还回去，
      // 下次重试就会导出第二份 —— 宁可接受这次不完整，也不制造重复。
      commitLocalDraft();
    }
    throw error;
  }

  commitLocalDraft();
  writeMark({ identity, hash, at: Date.now() });
  return { spaces: claimed.length, layers, features };
}

/**
 * 决定这次页面用哪个仓储。
 *
 * - 无 token：本地，直接返回；
 * - 有 token：先尝试把本地草稿导进数据库，再返回远程仓储；
 * - token 已失效（401）：清掉会话，退回本地，用户不会看到一片空白。
 */
export async function resolveStore(): Promise<ResolvedStore> {
  if (!isLoggedIn()) {
    return { store: createLocalStore(), migrated: null, migrationError: null };
  }

  const remote = createRemoteStore();

  try {
    const migrated = await migrateGuestDraft(remote);
    return { store: remote, migrated, migrationError: null };
  } catch (error) {
    if (error instanceof RequestError && error.code === 401) {
      clearSession();
      return { store: createLocalStore(), migrated: null, migrationError: null };
    }
    // 其它错误（网络、后端 5xx）：不清本地、也不降级到本地写，
    // 否则用户在线上的改动会被悄悄写进浏览器缓存，反而更难发现。
    return { store: remote, migrated: null, migrationError: error };
  }
}
