/**
 * 地图截图：把容器里的 canvas 逐层合成一张图。
 *
 * 为什么不用 html2canvas / @amap/screenshot：
 * 它们的做法是把整块 DOM 重绘一遍，解析 CSS 颜色时会遇到 `oklch()` / `lab()`
 * 直接抛 "unsupported color function"，而本站主题（HeroUI + Tailwind v4）
 * 大量使用 oklch，等于必挂。地图内容本来就在 canvas 里，逐层 drawImage
 * 反而更准：既不会带上顶栏、面板这些 DOM 浮层，也不受主题变量影响。
 *
 * 前提：WebGL 画布必须开 preserveDrawingBuffer，见 lib/amap/loader 的
 * enableCanvasCapture()——否则读到的是一张空白。
 */

/** 合成后的画布；没有任何图层画出来时抛错，交给调用方提示 */
export function composeMapCanvas(container: HTMLElement): HTMLCanvasElement {
  const layers = Array.from(container.querySelectorAll("canvas"));
  if (!layers.length) throw new Error("地图还没画出来");

  const box = container.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) throw new Error("地图区域尺寸为 0");

  // 上限 2 倍：高分屏够清晰，又不至于导出几十 MB
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(box.width * dpr));
  out.height = Math.max(1, Math.round(box.height * dpr));

  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("浏览器不支持 canvas 导出");
  ctx.scale(dpr, dpr);

  let drawn = 0;
  for (const layer of layers) {
    const rect = layer.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;

    const style = getComputedStyle(layer);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number(style.opacity) === 0
    ) {
      continue;
    }

    try {
      // 按视觉尺寸落位：高德会把 canvas 位图放大到设备像素，
      // 直接用 rect 尺寸绘制，正好和容器对齐
      ctx.drawImage(
        layer,
        rect.left - box.left,
        rect.top - box.top,
        rect.width,
        rect.height,
      );
      drawn += 1;
    } catch {
      // 某一层读不出来（跨域污染）就跳过，别让整张失败
    }
  }

  if (!drawn) throw new Error("没有可导出的图层");

  // 高德的 logo 与版权号是 DOM 层（不是 canvas），合成时天然丢失。
  // 图片形式的 logo 跨域会把画布打污，drawImage 后 toBlob 直接抛安全错误，
  // 所以这里只补一行版权文字，位置与高德原生的右下角一致。
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.font = "11px -apple-system, 'Segoe UI', 'PingFang SC', sans-serif";
  ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
  ctx.fillText("© 高德地图", box.width - 6, box.height - 4);

  return out;
}

/** 导出 PNG 并触发浏览器下载 */
export async function downloadMapPng(container: HTMLElement, filename: string) {
  const canvas = composeMapCanvas(container);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) throw new Error("导出失败");

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // 立刻 revoke 在部分浏览器会打断下载，留一秒
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
