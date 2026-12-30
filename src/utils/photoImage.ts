/** Pixels as in ImageData: four bytes per pixel, red, green, blue, alpha. */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Leaves only the letters of a photographed table, black on white.
 *
 * Table borders make Tesseract skip or misread the words next to them. They
 * are connected with each other and therefore form one very large dark shape,
 * just like the desk around the paper, while every letter is a small one.
 */
export function keepOnlyText({ data, width, height }: Pixels): void {
  const size = width * height;
  const gray = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    gray[i] =
      0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2];
  }

  // Sums over all pixels above and to the left, for quick local averages.
  // They may overflow, the differences below stay correct.
  const stride = width + 1;
  const sums = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1] + row;
    }
  }

  const mean = (left: number, top: number, right: number, bottom: number) => {
    const x0 = Math.max(0, left);
    const y0 = Math.max(0, top);
    const x1 = Math.min(width, right + 1);
    const y1 = Math.min(height, bottom + 1);
    const sum =
      (sums[y1 * stride + x1] -
        sums[y0 * stride + x1] -
        sums[y1 * stride + x0] +
        sums[y0 * stride + x0]) >>>
      0;
    return sum / ((x1 - x0) * (y1 - y0));
  };

  const longSide = Math.max(width, height);
  const r = Math.round(longSide / 80);
  const paper = new Uint8Array(size);
  const dark = new Uint8Array(size);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // At the edge of a shadow one side is as dark as the pixel itself.
      const darkest = Math.min(
        mean(x - r, y - r, x, y),
        mean(x, y - r, x + r, y),
        mean(x - r, y, x, y + r),
        mean(x, y, x + r, y + r),
      );
      paper[i] = mean(x - r, y - r, x + r, y + r);
      dark[i] = gray[i] < darkest * 0.9 && gray[i] < darkest - 15 ? 1 : 0;
    }
  }

  const maxLetter = longSide / 20;
  const minPixels = (longSide / 1500) ** 2;
  const text = new Uint8Array(size);
  const shape = new Int32Array(size);
  /** Calls `each` for the pixel at index i and its eight neighbours. */
  const withNeighbours = (i: number, each: (neighbour: number) => void) => {
    const x = i % width;
    const y = (i - x) / width;
    for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
        each(ny * width + nx);
      }
    }
  };
  for (let start = 0; start < size; start++) {
    if (!dark[start]) continue;
    let count = 0;
    let x0 = width;
    let x1 = 0;
    let y0 = height;
    let y1 = 0;
    const add = (i: number) => {
      if (!dark[i]) return;
      dark[i] = 0;
      shape[count++] = i;
    };
    add(start);
    for (let n = 0; n < count; n++) {
      const x = shape[n] % width;
      const y = (shape[n] - x) / width;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      withNeighbours(shape[n], add);
    }
    if (Math.max(x1 - x0, y1 - y0) > maxLetter || count < minPixels) continue;
    // One pixel more on each side keeps the soft edges of the letters.
    for (let n = 0; n < count; n++) {
      withNeighbours(shape[n], (i) => {
        text[i] = 1;
      });
    }
  }

  for (let i = 0; i < size; i++) {
    const value = text[i] ? Math.min(255, (255 * gray[i]) / paper[i]) : 255;
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = value;
    data[4 * i + 3] = 255;
  }
}

/** Draws a photo at a size that suits Tesseract and removes the table. */
export async function preparePhoto(file: Blob): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    // An <img> applies the rotation that phones store in the file.
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error('Das Foto lässt sich nicht öffnen. Speichern Sie es als JPG oder PNG.');
    });
    const longSide = Math.max(image.naturalWidth, image.naturalHeight);
    const scale =
      longSide < 2400 ? Math.min(3, 2400 / longSide) : Math.min(1, 3200 / longSide);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Das Foto konnte nicht verarbeitet werden.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    keepOnlyText(pixels);
    context.putImageData(pixels, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}
