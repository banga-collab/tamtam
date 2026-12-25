/**
 * Reads barcodes from the camera picture in browsers without a built-in reader (iPad, Firefox, Chrome on Windows).
 * A label is rarely held straight, and a full picture hides the ends of the code: each call looks at the centre first,
 * then at one wider or turned view. The next call tries the next view.
 */
const VIEWS: [crop: number, turn: number][] = [[0.75, 0], [0.5, 7], [0.5, -7], [1, 0], [0.5, 14], [0.5, -14], [0.75, 7], [0.75, -7]];

export async function createCameraReader(): Promise<(video: HTMLVideoElement) => string | undefined> {
  const { BarcodeFormat, BinaryBitmap, DecodeHintType, HTMLCanvasElementLuminanceSource, HybridBinarizer, MultiFormatReader } = await import("@zxing/library");
  const reader = new MultiFormatReader();
  reader.setHints(new Map<number, unknown>([
    [DecodeHintType.TRY_HARDER, true],
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.ITF, BarcodeFormat.CODE_39]],
  ]));
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  const look = (video: HTMLVideoElement, crop: number, turn: number) => {
    const w = video.videoWidth, h = video.videoHeight;
    canvas.width = Math.round(w * crop);
    canvas.height = Math.round(h * crop);
    g.translate(canvas.width / 2, canvas.height / 2);
    g.rotate((turn * Math.PI) / 180);
    g.drawImage(video, -w / 2, -h / 2);
    try { return reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)))).getText(); } catch { return undefined; } // no code in this view
  };
  let next = 0;
  return (video) => {
    if (!video.videoWidth) return undefined;
    const first = look(video, 0.5, 0);
    if (first) return first;
    const [crop, turn] = VIEWS[next++ % VIEWS.length];
    return look(video, crop, turn);
  };
}
