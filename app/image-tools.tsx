/**
 * Image tools. One route, the tool chosen by `?tool=`:
 * toJpg, toPng, toWebp, pngToJpg, jpgToPng, compress, optimize, resize, crop, rotate,
 * enhance, bgRemove, watermark, addText, colorPicker.
 */
import { useLocalSearchParams } from 'expo-router';

import { AddTextTool } from '../components/tools/image/AddTextTool';
import { BatchKey, BatchTool } from '../components/tools/image/BatchTool';
import { BgRemoveTool } from '../components/tools/image/BgRemoveTool';
import { ColorPickerTool } from '../components/tools/image/ColorPickerTool';
import { CropTool } from '../components/tools/image/CropTool';
import { EnhanceTool } from '../components/tools/image/EnhanceTool';
import { WatermarkTool } from '../components/tools/image/WatermarkTool';
import { IconName, ToolIntro, ToolShell } from '../components/tools/ToolKit';

export type ImageToolKey = BatchKey | 'crop' | 'enhance' | 'bgRemove' | 'watermark' | 'addText' | 'colorPicker';

type Meta = { title: string; icon: IconName; introTitle: string; intro: string };

export const IMAGE_TOOLS: Record<ImageToolKey, Meta> = {
  toJpg: { title: 'Convert to JPG', icon: 'image', introTitle: 'Images to JPG', intro: 'Turn PNG, WebP, HEIC and other images into JPG. Transparent areas become white. Pick many at once.' },
  toPng: { title: 'Convert to PNG', icon: 'image', introTitle: 'Images to PNG', intro: 'Save images as lossless PNG. Pick many at once.' },
  toWebp: { title: 'Convert to WebP', icon: 'image', introTitle: 'Images to WebP', intro: 'WebP files are small and keep transparency. Pick many at once.' },
  pngToJpg: { title: 'PNG to JPG', icon: 'image', introTitle: 'PNG to JPG', intro: 'Choose PNG images. Transparent areas are filled with white, not black.' },
  jpgToPng: { title: 'JPG to PNG', icon: 'image', introTitle: 'JPG to PNG', intro: 'Choose JPG images to save them as lossless PNG.' },
  compress: { title: 'Compress images', icon: 'compress', introTitle: 'Make images smaller', intro: 'Pick a quality and, if you like, a smaller size. You will see how much space you save.' },
  optimize: { title: 'Image optimizer', icon: 'auto-awesome', introTitle: 'Optimise in one tap', intro: 'Picks the right size, format and quality for you: sharp to the eye, much smaller on disk.' },
  resize: { title: 'Resize images', icon: 'photo-size-select-large', introTitle: 'Resize images', intro: 'By percentage or to an exact width and height. Works on many images at once.' },
  crop: { title: 'Crop image', icon: 'crop', introTitle: 'Crop an image', intro: 'Drag the corners and edges, or choose a shape like square or 16:9.' },
  rotate: { title: 'Rotate & flip', icon: 'rotate-right', introTitle: 'Rotate and flip', intro: 'Turn images left or right, upside down, or mirror them. The same turn applies to every image you pick.' },
  enhance: { title: 'Enhance photo', icon: 'auto-fix-high', introTitle: 'Make photos look better', intro: 'Fixes dull, faded or yellowed colours and sharpens. Scan filters are here too, for pages.' },
  bgRemove: { title: 'Remove background', icon: 'content-cut', introTitle: 'Remove the background', intro: 'The subject is found on your phone. Keep it on transparency, white or any colour.' },
  watermark: { title: 'Watermark', icon: 'branding-watermark', introTitle: 'Add a watermark', intro: 'Put your name or © on one or many images: in a corner, centred, or tiled across.' },
  addText: { title: 'Add text', icon: 'text-fields', introTitle: 'Add text to an image', intro: 'Type, choose a size and colour, then drag the text where you want it.' },
  colorPicker: { title: 'Colour picker', icon: 'colorize', introTitle: 'Pick colours from an image', intro: 'Touch any spot to read its exact colour as HEX, RGB and HSL.' },
};

const BATCH: BatchKey[] = ['toJpg', 'toPng', 'toWebp', 'pngToJpg', 'jpgToPng', 'compress', 'optimize', 'resize', 'rotate'];

export default function ImageToolsScreen() {
  const { tool } = useLocalSearchParams<{ tool?: string }>();
  const key = tool as ImageToolKey | undefined;
  const meta = key ? IMAGE_TOOLS[key] : undefined;

  if (!key || !meta) {
    return (
      <ToolShell title="Image tools">
        <ToolIntro icon="image" title="Tool not found" text="This image tool does not exist. Go back and choose another." />
      </ToolShell>
    );
  }

  if ((BATCH as string[]).includes(key)) return <BatchTool key={key} tool={key as BatchKey} {...meta} />;
  switch (key) {
    case 'crop':
      return <CropTool {...meta} />;
    case 'enhance':
      return <EnhanceTool {...meta} />;
    case 'bgRemove':
      return <BgRemoveTool {...meta} />;
    case 'watermark':
      return <WatermarkTool {...meta} />;
    case 'addText':
      return <AddTextTool {...meta} />;
    case 'colorPicker':
      return <ColorPickerTool {...meta} />;
    default:
      return null;
  }
}
