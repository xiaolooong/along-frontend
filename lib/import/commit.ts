import type { MapFeature } from "@/types/map-feature";
import type { MapLayer, MapSpace } from "@/types/map-space";
import type { MapStore, NewFeature } from "@/lib/store/types";
import { RequestError } from "@/lib/request";
import type {
  ImportCommitLayer,
  ImportCommitResult,
  ImportProgress,
  ParsedImport,
} from "./types";

const BATCH_SIZE = 500;

type CommitArgs = {
  store: MapStore;
  space: MapSpace;
  parsed: ParsedImport;
  onProgress?: (progress: ImportProgress) => void;
  shouldStop?: () => boolean;
};

/**
 * 把解析结果写到后端。
 *
 * 同一图层按 500 条切批串行发；不同图层可以并行。
 * 一批一个事务，批内全成功 / 全失败；前面成功的批次保留。
 */
export async function commitImport({
  store,
  space,
  parsed,
  onProgress,
  shouldStop,
}: CommitArgs): Promise<ImportCommitResult> {
  const result: ImportCommitResult = {
    layers: [],
    total: parsed.totalFeatures,
    written: 0,
    failures: [],
    stopped: false,
  };

  const report = (done: number) => {
    onProgress?.({ done, total: parsed.totalFeatures });
  };

  for (const plan of parsed.layers) {
    if (result.stopped || shouldStop?.()) {
      result.stopped = true;
      break;
    }

    const existing = plan.existingLayerId
      ? space.layers.find((layer) => layer.id === plan.existingLayerId)
      : undefined;

    let layer: MapLayer;
    let isNew = false;

    try {
      if (existing) {
        layer = existing;
      } else {
        layer = await store.createLayer(space.id, plan.name, plan.color);
        isNew = true;
      }
    } catch (error) {
      result.failures.push({
        layerName: plan.name,
        rows: plan.features.flatMap((feature) => feature.rows),
        message: messageOf(error, "新建图层失败"),
      });
      continue;
    }

    const created: MapFeature[] = [];

    for (let start = 0; start < plan.features.length; start += BATCH_SIZE) {
      if (result.stopped || shouldStop?.()) {
        result.stopped = true;
        break;
      }

      const batch = plan.features.slice(start, start + BATCH_SIZE);
      const features: NewFeature[] = batch.map((item) => item.feature);

      try {
        const saved = await store.createFeatures(layer.id, features);
        created.push(...saved);
        result.written += saved.length;
        report(result.written);
      } catch (error) {
        result.failures.push({
          layerName: plan.name,
          rows: batch.flatMap((item) => item.rows),
          message: messageOf(error, "批量写入失败"),
        });

        // 401 时继续写只会连着报错；停止并把已写入的批次保留给页面。
        if (error instanceof RequestError && error.code === 401) {
          result.stopped = true;
          break;
        }
      }
    }

    if (created.length > 0) {
      const imported: ImportCommitLayer = { layer, features: created, isNew };
      result.layers.push(imported);
    } else if (isNew) {
      // 新建图层但一条都没写进去：尽力清掉，避免留下空图层。
      try {
        await store.deleteLayer(layer.id);
      } catch {
        // 清理失败不覆盖原始错误；结果页仍能看到失败。
      }
    }
  }

  return result;
}

function messageOf(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message
    ? reason.message
    : fallback;
}
