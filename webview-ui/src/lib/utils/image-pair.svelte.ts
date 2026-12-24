import type { ImageSide } from '../image-diff-sides';
import { getVsCodeApi, type ExtensionMessage } from '../vscode-api';
import { onHostMessage } from './host-request';

export interface ImageInfo { width: number; height: number; bytes: number }

/** One side of the comparison, as read from its ref. */
export class LoadedImage {
  /** undefined while loading, null when that side has no image (added/deleted). */
  url = $state<string | null | undefined>(undefined);
  info = $state<ImageInfo | null>(null);
  private side: ImageSide | null = null;

  load(side: ImageSide): void {
    this.side = side;
    this.url = undefined;
    this.info = null;
    getVsCodeApi().postMessage({ type: 'getImageAtRef', payload: { ref: side.ref, path: side.path } });
  }

  /** Whether the answer is for this side: matched by ref and path, so a late
   *  one for another file or side is dropped. */
  isFor(ref: string, path: string): boolean {
    return this.side?.ref === ref && this.side.path === path;
  }

  show(base64: string | null, mimeType: string): void {
    this.url = base64 ? `data:${mimeType};base64,${base64}` : null;
    if (!base64 || !this.url) return;
    const url = this.url;
    const img = new Image();
    // The image may have been replaced while it decoded: its size is then stale.
    img.onload = () => {
      if (this.url === url) this.info = { width: img.naturalWidth, height: img.naturalHeight, bytes: Math.floor(base64.length * 3 / 4) };
    };
    img.src = url;
  }
}

/** The two versions of an image. */
export class ImagePair {
  readonly before = new LoadedImage();
  readonly after = new LoadedImage();

  load(before: ImageSide, after: ImageSide): void {
    this.before.load(before);
    this.after.load(after);
  }

  /** Take the host's answers until the returned cleanup runs. */
  listen(): () => void {
    return onHostMessage((msg: ExtensionMessage) => {
      if (msg.type !== 'imageData') return;
      const { ref, path, base64, mimeType } = msg.payload;
      const image = [this.before, this.after].find(i => i.isFor(ref, path));
      image?.show(base64, mimeType);
    });
  }
}
