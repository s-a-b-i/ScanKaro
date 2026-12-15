import { lazy } from 'react';
import type { ComponentType } from 'react';
import type { ToolMap } from '../types';
import { EXT_BUILD } from '../../lib/build';

// Several tools live in one file each; this loads just the file a tool needs.
type Mod = Record<string, ComponentType<{ tool: import('../../data').Tool }>>;
const from = (load: () => Promise<Mod>, name: string) => lazy(() => load().then((m) => ({ default: m[name] })));
const text = () => import('./text') as unknown as Promise<Mod>;
const dev = () => import('./dev') as unknown as Promise<Mod>;
const web = () => import('./web') as unknown as Promise<Mod>;
const calc = () => import('./calc') as unknown as Promise<Mod>;
const imgx = () => import('./imgx') as unknown as Promise<Mod>;
const mt = () => import('./more-text') as unknown as Promise<Mod>;
const tm = () => import('./more-time') as unknown as Promise<Mod>;
const sp = () => import('./speed') as unknown as Promise<Mod>;
const mw = () => import('./more-web') as unknown as Promise<Mod>;

const tools: ToolMap = {
  textCounter: from(text, 'TextCounter'), readingTime: from(text, 'TextCounter'), caseConverter: from(text, 'CaseConverter'), textDiff: from(text, 'TextDiff'), findReplace: from(text, 'FindReplace'),
  textSorter: from(text, 'TextSorter'), duplicateLines: from(text, 'DuplicateLines'), whitespaceRemover: from(text, 'WhitespaceRemover'), textCleaner: from(text, 'TextCleaner'),
  textReverser: from(text, 'TextReverser'), loremIpsum: from(text, 'LoremIpsum'), numberToWords: from(text, 'NumberToWords'), encodingTool: from(text, 'EncodingTool'),
  jsonTool: from(dev, 'JsonTool'), jsonTypes: from(dev, 'JsonTypes'), hashGenerator: from(dev, 'HashGenerator'), regexTester: from(dev, 'RegexTester'), uuidGenerator: from(dev, 'UuidGenerator'),
  timestampConverter: from(dev, 'TimestampConverter'), cronGenerator: from(dev, 'CronGenerator'), cssFormatter: from(dev, 'CssFormatter'), cssGenerator: from(dev, 'CssGenerator'),
  flexboxGenerator: from(dev, 'FlexboxGenerator'), gridGenerator: from(dev, 'GridGenerator'), passwordGenerator: from(dev, 'PasswordGenerator'),
  socialSizes: from(web, 'SocialSizes'), socialCounter: from(web, 'SocialCounter'), youtubeTags: from(web, 'YoutubeTags'), metaTagGenerator: from(web, 'MetaTagGenerator'),
  robotsGenerator: from(web, 'RobotsGenerator'), keywordDensity: from(web, 'KeywordDensity'), colorConverter: from(web, 'ColorConverter'), paletteGenerator: from(web, 'PaletteGenerator'), contrastChecker: from(web, 'ContrastChecker'),
  unitConverter: from(calc, 'UnitConverter'), percentageCalculator: from(calc, 'PercentageCalculator'), dateCalculator: from(calc, 'DateCalculator'), ageCalculator: from(calc, 'AgeCalculator'),
  financialCalculator: from(calc, 'FinancialCalculator'), loanCalculator: from(calc, 'LoanCalculator'), mathCalculator: from(calc, 'MathCalculator'), statisticsCalculator: from(calc, 'StatisticsCalculator'),
  healthCalculator: from(calc, 'HealthCalculator'), romanNumerals: from(calc, 'RomanNumerals'), cookingConverter: from(calc, 'CookingConverter'), homeImprovement: from(calc, 'HomeImprovement'),
  gpaCalculator: from(calc, 'GpaCalculator'), zakatCalculator: from(calc, 'ZakatCalculator'), currencyConverter: from(calc, 'CurrencyConverter'), timeZoneConverter: from(calc, 'TimeZoneConverter'),
  pomodoroTimer: from(calc, 'PomodoroTimer'), countdownTimer: from(calc, 'CountdownTimer'),
  imageConverter: from(imgx, 'ImageConverter'), imageBase64: from(imgx, 'ImageBase64'), imageMetadata: from(imgx, 'ImageMetadata'), memeGenerator: from(imgx, 'MemeGenerator'),
};

Object.assign(tools, {
  markdownPreview: from(mt, 'MarkdownTool'), markdownToHtml: from(mt, 'MarkdownTool'), textToSlug: from(mt, 'TextToSlug'), readabilityScore: from(mt, 'ReadabilityScore'), morseCode: from(mt, 'MorseCode'), asciiArt: from(mt, 'AsciiArt'),
  anagramFinder: from(mt, 'AnagramTool'), palindromeChecker: from(mt, 'PalindromeChecker'), charFrequency: from(mt, 'CharFrequency'), jwtDecoder: from(mt, 'JwtDecoder'), htmlPreview: from(mt, 'HtmlPreview'),
  curlConverter: from(mt, 'CurlConverter'), harViewer: from(mt, 'HarViewer'), jsonSchema: from(mt, 'JsonSchemaValidator'), codeMinifier: from(mt, 'CodeMinifier'), hexViewer: from(mt, 'HexViewer'),
  unicodeConverter: from(mt, 'UnicodeConverter'), asciiTable: from(mt, 'AsciiTable'), cspGenerator: from(mt, 'CspGenerator'),
  removeHtmlTags: from(text, 'TextCleaner'), textToBinary: from(text, 'TextToBinary'),
  stopwatch: from(tm, 'Stopwatch'), worldClock: from(tm, 'WorldClock'), workHours: from(tm, 'WorkHours'), hijriConverter: from(tm, 'HijriConverter'), sleepCalculator: from(tm, 'SleepCalculator'),
  coverLetter: from(tm, 'CoverLetter'), availabilityFinder: from(tm, 'AvailabilityFinder'), cagrCalculator: from(tm, 'CagrCalculator'), stockProfit: from(tm, 'StockProfit'), stockAverage: from(tm, 'StockAverage'),
  debtSnowball: from(tm, 'DebtSnowball'), ibanValidator: from(tm, 'IbanValidator'), creditCardValidator: from(tm, 'CreditCardValidator'), typingTime: from(tm, 'TypingTimeCalculator'), numberBase: from(tm, 'NumberBase'),
  typingSpeedTest: from(tm, 'TypingSpeedTest'), clickSpeedTest: from(tm, 'ClickSpeedTest'), keyboardTester: from(tm, 'KeyboardTester'), diceRoller: from(tm, 'DiceRoller'), coinFlip: from(tm, 'CoinFlip'),
  spinnerWheel: from(tm, 'SpinnerWheel'), deadPixelTest: from(tm, 'DeadPixelTest'),
  serpPreview: from(mw, 'SerpPreview'), sitemapGenerator: from(mw, 'SitemapGenerator'), schemaGenerator: from(mw, 'SchemaGenerator'), cidrCalculator: from(mw, 'CidrCalculator'), extractDomains: from(mw, 'ExtractDomains'),
  barcodeGenerator: from(mw, 'BarcodeGenerator'), textToHandwriting: from(mw, 'TextToHandwriting'), faviconGenerator: from(mw, 'FaviconGenerator'), removePdfPages: from(mw, 'RemovePdfPages'), excelViewer: from(mw, 'ExcelViewer'), screenRecorder: from(mw, 'ScreenRecorder'),
});

tools.speedTest = from(sp, 'SpeedTest');

// Website only: these make a network request when you press their button.
if (!EXT_BUILD) Object.assign(tools, { passwordBreach: from(mt, 'PasswordBreach'), myIpInfo: from(mw, 'MyIpInfo') });

export default tools;
