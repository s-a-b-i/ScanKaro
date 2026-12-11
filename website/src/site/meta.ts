import type { Section } from '../data';

/** Website names, intros and featured tools for each category. */
export const SECTION_INFO: Record<Section, { name: string; short: string; blurb: string; featured: string[] }> = {
  PDF: {
    name: 'PDF tools',
    short: 'PDF',
    blurb: 'Edit, sign, merge, split, compress and protect PDFs without installing anything.',
    featured: ['editPdf', 'mergePdfs', 'compressPdf', 'sign'],
  },
  Scan: {
    name: 'Scan',
    short: 'Scan',
    blurb: 'Upload photos of pages, IDs, receipts, books or whiteboards and get straight, clean scans.',
    featured: ['scanToPdf', 'idCards', 'receipt', 'qrScanner'],
  },
  Document: {
    name: 'Documents',
    short: 'Docs',
    blurb: 'Copy text out of scans, translate pages, and convert between PDF, Word, Excel and PowerPoint.',
    featured: ['extractText', 'wordToPdf', 'toWord', 'translateDoc'],
  },
  Image: {
    name: 'Photo tools',
    short: 'Photos',
    blurb: 'Enhance, crop, resize and compress photos, remove backgrounds and make passport photos.',
    featured: ['removeBackground', 'enhance', 'compressImage', 'idPhotoMaker'],
  },
  Music: {
    name: 'Music & audio',
    short: 'Audio',
    blurb: 'Play your music, convert anything to MP3, and trim, join or speed up audio.',
    featured: ['saveAsMp3', 'songPlayer', 'trimAudio', 'joinAudio'],
  },
  Video: {
    name: 'Video tools',
    short: 'Video',
    blurb: 'Trim, compress, rotate and join videos, make GIFs and pull out the sound.',
    featured: ['trimVideo', 'compressVideo', 'videoToGif', 'videoToAudio'],
  },
  Download: {
    name: 'Downloader',
    short: 'Download',
    blurb: 'Save videos and audio from YouTube, Instagram, TikTok, Facebook, X and more, in the quality you choose.',
    featured: ['videoDownloader', 'audioOnly', 'pickTheQuality', 'downloadsList'],
  },
  Utilities: {
    name: 'Utilities',
    short: 'More',
    blurb: 'QR codes, business cards and a duplicate finder for your files.',
    featured: ['createQr', 'cardMaker', 'qrHistory', 'duplicates'],
  },
};

/** Tabs of the "Popular tools" grid on the home page. */
export const POPULAR_TABS: { key: string; label: string; tools: string[] }[] = [
  {
    key: 'popular',
    label: 'Most used',
    tools: ['mergePdfs', 'compressPdf', 'editPdf', 'sign', 'removeBackground', 'extractText', 'wordToPdf', 'saveAsMp3', 'scanToPdf', 'compressImage', 'trimVideo', 'pdfToImages'],
  },
  {
    key: 'pdf',
    label: 'PDF',
    tools: ['editPdf', 'mergePdfs', 'splitPdf', 'compressPdf', 'sign', 'organizePages', 'pdfToImages', 'imagesToPdf', 'lockPdf', 'unlockPdf', 'watermarkPdf', 'pageNumbers'],
  },
  {
    key: 'convert',
    label: 'Convert',
    tools: ['wordToPdf', 'toWord', 'excelToPdf', 'toExcel', 'pptToPdf', 'toPpt', 'imagesToPdf', 'pdfToImages', 'toJpg', 'toPng', 'toWebp', 'saveAsMp3'],
  },
  {
    key: 'photo',
    label: 'Photos',
    tools: ['removeBackground', 'enhance', 'restorePhoto', 'crop', 'resize', 'compressImage', 'optimize', 'idPhotoMaker', 'watermarkImage', 'addText', 'colorPicker', 'rotateAndFlip'],
  },
  {
    key: 'media',
    label: 'Video & audio',
    tools: ['trimVideo', 'compressVideo', 'videoToGif', 'videoToAudio', 'joinVideos', 'changeSpeed', 'saveAsMp3', 'trimAudio', 'joinAudio', 'songPlayer', 'videoDownloader', 'audioOnly'],
  },
  {
    key: 'scan',
    label: 'Scan & text',
    tools: ['scanToPdf', 'idCards', 'receipt', 'book', 'whiteboard', 'scanCard', 'qrScanner', 'createQr', 'extractText', 'translatePhoto', 'searchablePdf', 'erasePenMarks'],
  },
];

export const NAV: { section: Section; label: string }[] = [
  { section: 'PDF', label: 'PDF' },
  { section: 'Scan', label: 'Scan' },
  { section: 'Image', label: 'Photos' },
  { section: 'Video', label: 'Video' },
  { section: 'Music', label: 'Audio' },
];
