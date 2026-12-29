import type { Section } from '../data';

/** Website names, intros and featured tools for each category. */
export const SECTION_INFO: Record<Section, { name: string; short: string; blurb: string; featured: string[] }> = {
  PDF: {
    name: 'PDF tools',
    short: 'PDF',
    blurb: 'Edit, sign, merge, split, compress and protect PDFs without installing anything.',
    featured: ['editPdf', 'fillForm', 'createForm', 'mergePdfs'],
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
    featured: ['removeBackground', 'restorePhoto', 'compressImage', 'idPhotoMaker'],
  },
  Music: {
    name: 'Music & audio',
    short: 'Audio',
    blurb: 'Play your music, convert anything to MP3, and trim, join or speed up audio.',
    featured: ['findSongs', 'saveAsMp3', 'songPlayer', 'trimAudio'],
  },
  Video: {
    name: 'Video tools',
    short: 'Video',
    blurb: 'Download videos from a link, then trim, compress, rotate or join them, make GIFs and pull out the sound.',
    featured: ['profileDownloader', 'videoDownloader', 'trimVideo', 'compressVideo'],
  },
  Utilities: {
    name: 'Utilities',
    short: 'More',
    blurb: 'QR codes, business cards and a duplicate finder for your files.',
    featured: ['createQr', 'cardMaker', 'duplicates'],
  },
  Text: { name: 'Text tools', short: 'Text', blurb: 'Count, compare, clean, sort and convert text.', featured: ['textCounter', 'caseConverter', 'textDiff', 'findReplace'] },
  Developer: { name: 'Developer tools', short: 'Dev', blurb: 'JSON, hashes, regex, UUIDs, timestamps, cron and CSS helpers.', featured: ['jsonTool', 'encodingTool', 'regexTester', 'hashGenerator'] },
  Web: { name: 'Social and SEO', short: 'Web', blurb: 'Image sizes, character limits, meta tags, colors and contrast.', featured: ['socialSizes', 'metaTagGenerator', 'colorConverter', 'contrastChecker'] },
  Fun: { name: 'Fun and tests', short: 'Fun', blurb: 'Typing and click speed tests, dice, coin flip, spinner and screen checks.', featured: ['typingSpeedTest', 'clickSpeedTest', 'diceRoller', 'spinnerWheel'] },
  Calculators: { name: 'Calculators', short: 'Calc', blurb: 'Units, percentages, loans, dates, health and everyday sums.', featured: ['unitConverter', 'percentageCalculator', 'loanCalculator', 'mathCalculator'] },
};

/** Tabs of the "Popular tools" grid on the home page. */
export const POPULAR_TABS: { key: string; label: string; tools: string[] }[] = [
  {
    key: 'popular',
    label: 'Most used',
    tools: ['compressImage', 'pdfToImages', 'textCounter', 'resize', 'imageConverter', 'jsonTool', 'imagesToPdf', 'unitConverter', 'mergePdfs', 'compressPdf', 'caseConverter', 'crop'],
  },
  {
    key: 'pdf',
    label: 'PDF',
    tools: ['editPdf', 'fillForm', 'mergePdfs', 'splitPdf', 'compressPdf', 'sign', 'organizePages', 'pdfToImages', 'imagesToPdf', 'lockPdf', 'unlockPdf', 'watermarkPdf'],
  },
  {
    key: 'convert',
    label: 'Convert',
    tools: ['wordToPdf', 'toWord', 'excelToPdf', 'toExcel', 'pptToPdf', 'toPpt', 'imagesToPdf', 'pdfToImages', 'toJpg', 'toPng', 'toWebp', 'saveAsMp3'],
  },
  {
    key: 'photo',
    label: 'Photos',
    tools: ['removeBackground', 'restorePhoto', 'crop', 'resize', 'compressImage', 'idPhotoMaker', 'watermarkImage', 'addText', 'rotateAndFlip', 'toJpg', 'toPng', 'toWebp'],
  },
  {
    key: 'media',
    label: 'Video & audio',
    tools: ['findSongs', 'watchVideos', 'videoDownloader', 'trimVideo', 'compressVideo', 'videoToGif', 'videoToAudio', 'joinVideos', 'changeSpeed', 'saveAsMp3', 'trimAudio', 'songPlayer'],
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
