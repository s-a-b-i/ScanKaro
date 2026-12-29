// Tool search used by the website, the extension's workbench and popup, and the address bar.
//
// What you type is matched against what a tool DOES: the words of its name, a few everyday words for it (aliases, like
// "combine" for merge) and the start of its description. It never matches on the name of a category, so "tools" or "pdf"
// does not list every tool in a section, and every word you type has to be found. Better matches come first.

/** Everyday words people use for what a tool does. Keyed by tool key. */
const ALIASES: Record<string, string> = {
  compressImage: 'shrink reduce smaller size optimize photo picture jpg png',
  compressPdf: 'shrink reduce smaller size optimize',
  resize: 'scale dimensions width height smaller bigger photo picture',
  crop: 'cut trim photo picture',
  imageConverter: 'jpg jpeg png webp convert format change',
  toJpg: 'jpeg convert', toPng: 'convert', toWebp: 'convert',
  mergePdfs: 'combine join together',
  splitPdf: 'separate divide break pages',
  extractPages: 'separate pick select pages',
  removePdfPages: 'delete pages',
  organizePages: 'reorder rearrange move delete pages',
  rotatePdf: 'turn sideways',
  lockPdf: 'password protect encrypt secure',
  unlockPdf: 'remove password decrypt',
  imagesToPdf: 'jpg png photos make pdf',
  pdfToImages: 'jpg png convert save pages',
  editPdf: 'write text annotate sign highlight',
  fillForm: 'type form fillable',
  createForm: 'make form fillable boxes checkbox',
  sign: 'signature',
  textCounter: 'word count characters length',
  readingTime: 'how long read',
  caseConverter: 'uppercase lowercase capital title camel snake',
  textDiff: 'compare difference changes',
  findReplace: 'search substitute regex',
  textSorter: 'alphabetical order shuffle',
  duplicateLines: 'remove unique repeated',
  whitespaceRemover: 'spaces trim blank empty',
  textCleaner: 'strip clean html emoji',
  loremIpsum: 'placeholder dummy filler',
  numberToWords: 'spell cheque check amount',
  encodingTool: 'base64 url encode decode html entities hex binary',
  textToBinary: 'ones zeros',
  jsonTool: 'format validate minify prettify beautify csv yaml',
  jsonTypes: 'typescript interface',
  hashGenerator: 'md5 sha checksum',
  regexTester: 'regular expression pattern',
  uuidGenerator: 'guid random id',
  timestampConverter: 'unix epoch date time',
  cronGenerator: 'schedule job',
  cssFormatter: 'beautify minify style',
  passwordGenerator: 'random strong secure',
  passwordBreach: 'leaked pwned hacked',
  socialSizes: 'instagram facebook youtube twitter linkedin dimensions',
  metaTagGenerator: 'seo title description open graph',
  colorConverter: 'hex rgb hsl',
  paletteGenerator: 'scheme colors harmony',
  contrastChecker: 'accessibility wcag readable',
  unitConverter: 'length weight temperature volume area speed',
  percentageCalculator: 'percent discount increase',
  dateCalculator: 'days between add subtract',
  ageCalculator: 'birthday how old',
  loanCalculator: 'mortgage emi payment interest',
  financialCalculator: 'compound interest savings',
  mathCalculator: 'scientific',
  healthCalculator: 'bmi calories weight',
  currencyConverter: 'exchange rate money dollar euro',
  timeZoneConverter: 'world time clock',
  speedTest: 'internet bandwidth download upload ping wifi',
  barcodeGenerator: 'ean code128',
  createQr: 'qr code link wifi',
  faviconGenerator: 'icon website',
  screenRecorder: 'record screen capture video',
  excelViewer: 'xlsx csv spreadsheet open',
  videoToAudio: 'mp3 extract sound',
  saveAsMp3: 'convert audio song video',
  profileDownloader: 'tiktok instagram youtube channel account user all videos bulk batch',
  videoDownloader: 'save link tiktok instagram youtube facebook twitter reel',
  trimVideo: 'cut shorten clip',
  trimAudio: 'cut shorten song',
  compressVideo: 'shrink reduce smaller size',
  videoToGif: 'animated',
  extractText: 'ocr read scan photo pdf image',
  translateDoc: 'language',
  translatePhoto: 'language ocr',
  scanToPdf: 'camera document scanner',
  removeBackground: 'transparent cut out',
  restorePhoto: 'old fix faded enhance',
  cardMaker: 'business visiting card',
  idPhotoMaker: 'passport visa',
};

const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'and', 'or', 'for', 'my', 'me', 'into', 'in', 'on', 'with', 'from', 'how', 'do', 'i', 'can', 'it', 'is']);
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);

type Item = { key: string; label: string; desc: string };
const cache = new WeakMap<object, { label: string[]; alias: string[]; desc: string[]; all: string }>();
const index = (t: Item) => {
  let x = cache.get(t);
  if (!x) {
    const label = words(t.label);
    x = { label, alias: words(ALIASES[t.key] ?? ''), desc: words(t.desc), all: norm(t.label) };
    cache.set(t, x);
  }
  return x;
};

/** Points for one typed word: its best match in the name, the aliases or the description; 0 if it matches none. */
function wordScore(w: string, x: ReturnType<typeof index>) {
  if (x.label.includes(w)) return 10;
  if (x.label.some((l) => l.startsWith(w))) return 8;
  if (x.alias.includes(w)) return 6;
  if (x.alias.some((l) => l.startsWith(w))) return 5;
  if (x.desc.includes(w)) return 3;
  if (x.desc.some((l) => l.startsWith(w)) && w.length >= 3) return 2;
  return 0;
}

/** The tools that fit what was typed, best first. */
export function searchTools<T extends Item>(tools: T[], query: string, limit = 8): T[] {
  let q = words(query);
  const meaningful = q.filter((w) => !STOP.has(w));
  if (meaningful.length) q = meaningful;
  if (!q.length) return [];
  const out: { t: T; s: number }[] = [];
  for (const t of tools) {
    const x = index(t);
    let total = 0;
    let ok = true;
    for (const w of q) {
      const s = wordScore(w, x);
      if (!s) { ok = false; break; }
      total += s;
    }
    if (!ok) continue;
    const phrase = q.join(' ');
    if (x.all === phrase) total += 30;
    else if (x.all.startsWith(phrase)) total += 12;
    else if (x.all.includes(phrase)) total += 6;
    out.push({ t, s: total - x.label.length * 0.1 });
  }
  return out.sort((a, b) => b.s - a.s).slice(0, limit).map((r) => r.t);
}
