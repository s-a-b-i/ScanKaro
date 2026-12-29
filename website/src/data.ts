// Everything the site says about the app lives here, so a new release only needs this file changed.
// The tool list covers every DoItAll feature: document, PDF and photo tools, plus music, video, downloads and ID photos.

export const APP = {
  name: 'DoItAll',
  version: '1.0.0',
  releaseDate: 'December 2026',
  packageId: 'com.extbeacon.doitall',
  playStoreUrl: 'https://play.google.com/store/apps/details?id=com.extbeacon.doitall',
  privacyPolicyUrl: 'https://gist.github.com/extbeacon/ff89f3f21d71f284e60f7d65cacf056d',
};

import { EXT_BUILD } from './lib/build';

export type Section = 'Scan' | 'Document' | 'PDF' | 'Image' | 'Music' | 'Video' | 'Utilities' | 'Text' | 'Developer' | 'Web' | 'Calculators' | 'Fun';

export type Tool = { key: string; label: string; desc: string; icon: string; section: Section; isNew?: boolean };

/** Website-only tools (players, downloaders): left out of the extension build. */
const web = (t: Tool[]): Tool[] => (EXT_BUILD ? [] : t);

export const SECTIONS: { key: Section; title: string; icon: string; color: string }[] = [
  { key: 'Scan', title: 'Scan', icon: 'document_scanner', color: '#2563eb' },
  { key: 'PDF', title: 'PDF', icon: 'picture_as_pdf', color: '#e11d48' },
  { key: 'Document', title: 'Documents', icon: 'description', color: '#ea580c' },
  { key: 'Image', title: 'Photos', icon: 'image', color: '#16a34a' },
  { key: 'Music', title: 'Music', icon: 'music_note', color: '#0d9488' },
  { key: 'Video', title: 'Video', icon: 'movie', color: '#9333ea' },
  { key: 'Utilities', title: 'Utilities', icon: 'widgets', color: '#64748b' },
  { key: 'Text', title: 'Text', icon: 'text_fields', color: '#0284c7' },
  { key: 'Developer', title: 'Developer', icon: 'code', color: '#4f46e5' },
  { key: 'Web', title: 'Social and SEO', icon: 'travel_explore', color: '#db2777' },
  { key: 'Calculators', title: 'Calculators', icon: 'calculate', color: '#d97706' },
  { key: 'Fun', title: 'Fun and tests', icon: 'sports_esports', color: '#0891b2' },
];

export const TOOLS: Tool[] = [
  // Scan
  { key: 'scanToPdf', label: 'Scan to PDF', desc: 'Turn photos of pages into a clean PDF', icon: 'document_scanner', section: 'Scan' },
  { key: 'idCards', label: 'ID cards', desc: 'Scan both sides of an ID card onto one page', icon: 'badge', section: 'Scan' },
  { key: 'book', label: 'Book', desc: 'Scan a book spread into two pages', icon: 'menu_book', section: 'Scan' },
  { key: 'whiteboard', label: 'Whiteboard', desc: 'Scan a whiteboard, glare and colour fixed', icon: 'developer_board', section: 'Scan' },
  { key: 'slides', label: 'Slides', desc: 'Capture screens and projected slides', icon: 'slideshow', section: 'Scan' },
  { key: 'receipt', label: 'Receipt', desc: 'Scan long receipts and bills', icon: 'receipt_long', section: 'Scan' },
  { key: 'scanCard', label: 'Scan card', desc: 'Scan a business card into a contact', icon: 'contact_page', section: 'Scan' },
  { key: 'qrScanner', label: 'QR scanner', desc: 'Scan QR codes and barcodes', icon: 'qr_code_scanner', section: 'Scan' },
  { key: 'translatePhoto', label: 'Translate photo', desc: 'Read and translate text in a photo', icon: 'translate', section: 'Scan' },

  // PDF
  { key: 'editPdf', label: 'Edit PDF', desc: 'Add text, draw, highlight, sign, cover text and manage pages', icon: 'edit_document', section: 'PDF' },
  { key: 'fillForm', label: 'Fill PDF form', desc: 'Type into a fillable PDF and save it, still fillable', icon: 'edit_note', section: 'PDF', isNew: true },
  { key: 'createForm', label: 'Create fillable PDF', desc: 'Draw text boxes, checkboxes and dropdowns on a PDF', icon: 'dynamic_form', section: 'PDF', isNew: true },
  { key: 'imagesToPdf', label: 'Images to PDF', desc: 'Put one or many images into a PDF', icon: 'picture_as_pdf', section: 'PDF' },
  { key: 'mergePdfs', label: 'Merge PDFs', desc: 'Join several PDFs into one', icon: 'call_merge', section: 'PDF' },
  { key: 'splitPdf', label: 'Split PDF', desc: 'Split a PDF into separate files', icon: 'call_split', section: 'PDF' },
  { key: 'extractPages', label: 'Extract pages', desc: 'Save chosen pages as a new PDF', icon: 'content_cut', section: 'PDF' },
  { key: 'organizePages', label: 'Organize pages', desc: 'Reorder, move and delete pages', icon: 'swap_vert', section: 'PDF' },
  { key: 'rotatePdf', label: 'Rotate PDF', desc: 'Turn the pages of a PDF', icon: 'rotate_right', section: 'PDF' },
  { key: 'compressPdf', label: 'Compress PDF', desc: 'Make a PDF smaller to send', icon: 'compress', section: 'PDF' },
  { key: 'pageNumbers', label: 'Page numbers', desc: 'Number the pages of a PDF', icon: 'format_list_numbered', section: 'PDF' },
  { key: 'pageSize', label: 'Page size', desc: 'Change pages to A4, Letter and more', icon: 'aspect_ratio', section: 'PDF' },
  { key: 'watermarkPdf', label: 'Watermark PDF', desc: 'Stamp text across every page', icon: 'branding_watermark', section: 'PDF' },
  { key: 'sign', label: 'Sign', desc: 'Add your signature to a document', icon: 'gesture', section: 'PDF' },
  { key: 'lockPdf', label: 'Lock PDF', desc: 'Protect a PDF with a password', icon: 'lock', section: 'PDF' },
  { key: 'unlockPdf', label: 'Unlock PDF', desc: 'Remove the password from your own PDF', icon: 'lock_open', section: 'PDF' },
  { key: 'pdfToImages', label: 'PDF to images', desc: 'Save each page as an image', icon: 'collections', section: 'PDF' },
  { key: 'longImage', label: 'Long image', desc: 'Stitch all pages into one tall image', icon: 'view_day', section: 'PDF' },
  { key: 'searchablePdf', label: 'Searchable PDF', desc: 'Make the text in a scanned PDF searchable', icon: 'manage_search', section: 'PDF' },
  { key: 'pdfDetails', label: 'PDF details', desc: 'See pages, sizes, dates and producer', icon: 'info', section: 'PDF' },

  // Documents
  { key: 'extractText', label: 'Extract text', desc: 'Copy the text out of a scanned document', icon: 'text_snippet', section: 'Document' },
  { key: 'translateDoc', label: 'Translate doc', desc: 'Translate a scanned document', icon: 'g_translate', section: 'Document' },
  { key: 'toWord', label: 'To Word', desc: 'Turn a scanned document into a Word file', icon: 'description', section: 'Document' },
  { key: 'toExcel', label: 'To Excel', desc: 'Turn tables in a document into a spreadsheet', icon: 'table_chart', section: 'Document' },
  { key: 'toPpt', label: 'To PPT', desc: 'Turn document pages into PowerPoint slides', icon: 'slideshow', section: 'Document' },
  { key: 'wordToPdf', label: 'Word to PDF', desc: 'Convert a .docx file to PDF', icon: 'description', section: 'Document' },
  { key: 'excelToPdf', label: 'Excel to PDF', desc: 'Convert a .xlsx spreadsheet to PDF', icon: 'table_chart', section: 'Document' },
  { key: 'pptToPdf', label: 'PPT to PDF', desc: 'Convert a .pptx presentation to PDF', icon: 'slideshow', section: 'Document' },
  { key: 'smartErase', label: 'Smart erase', desc: 'Remove marks and objects from a page', icon: 'ink_eraser', section: 'Document' },
  { key: 'erasePenMarks', label: 'Erase pen marks', desc: 'Remove handwriting from a printed page', icon: 'format_color_reset', section: 'Document' },

  // Photos
  { key: 'restorePhoto', label: 'Restore photo', desc: 'Fix old, faded and yellowed photos', icon: 'history', section: 'Image' },
  ...web([{ key: 'removeBackground', label: 'Remove background', desc: 'Cut out the subject of a photo', icon: 'content_cut', section: 'Image' }]),
  { key: 'crop', label: 'Crop', desc: 'Cut an image to a shape or ratio', icon: 'crop', section: 'Image' },
  { key: 'rotateAndFlip', label: 'Rotate & flip', desc: 'Turn or mirror images', icon: 'rotate_90_degrees_ccw', section: 'Image' },
  { key: 'resize', label: 'Resize', desc: 'Change image width and height', icon: 'photo_size_select_large', section: 'Image' },
  { key: 'compressImage', label: 'Compress image', desc: 'Make photos smaller in size', icon: 'compress', section: 'Image' },
  { key: 'watermarkImage', label: 'Watermark image', desc: 'Add a text watermark to photos', icon: 'branding_watermark', section: 'Image' },
  { key: 'addText', label: 'Add text', desc: 'Write text on an image', icon: 'text_fields', section: 'Image' },
  ...web([{ key: 'idPhotoMaker', label: 'ID photo maker', desc: 'Passport and visa photos with a plain background, ready to print', icon: 'portrait', section: 'Image' }]),
  { key: 'toJpg', label: 'To JPG', desc: 'Convert images to JPG', icon: 'image', section: 'Image' },
  { key: 'toPng', label: 'To PNG', desc: 'Convert images to PNG', icon: 'image', section: 'Image' },
  { key: 'toWebp', label: 'To WebP', desc: 'Convert images to WebP, small and sharp', icon: 'image', section: 'Image' },

  // Music
  ...web([{ key: 'findSongs', label: 'Find songs', desc: 'Search any song, see the artwork, play it and save as MP3', icon: 'search', section: 'Music', isNew: true }]),
  ...web([{ key: 'songPlayer', label: 'Song player', desc: 'Play your songs with a queue, repeat and skip', icon: 'play_circle', section: 'Music' }]),
  { key: 'saveAsMp3', label: 'Save as MP3', desc: 'Keep a song on your phone to play offline', icon: 'library_music', section: 'Music' },
  { key: 'trimAudio', label: 'Trim audio', desc: 'Cut a song or recording to the part you want', icon: 'content_cut', section: 'Music' },
  { key: 'joinAudio', label: 'Join audio', desc: 'Put several audio files into one', icon: 'merge', section: 'Music' },
  { key: 'audioSpeed', label: 'Audio speed', desc: 'Play audio faster or slower and save it', icon: 'speed', section: 'Music' },

  // Video
  ...web([{ key: 'watchVideos', label: 'Watch videos', desc: 'Search or paste a link and watch in a proper player', icon: 'smart_display', section: 'Video', isNew: true }]),
  ...web([{ key: 'videoPlayer', label: 'Video player', desc: 'Play videos from your files with speed, loop and full screen', icon: 'play_circle', section: 'Video' }]),
  { key: 'videoToAudio', label: 'Video to audio', desc: 'Save the sound of a video as M4A', icon: 'audio_file', section: 'Video' },
  { key: 'compressVideo', label: 'Compress video', desc: 'Make a video smaller to send', icon: 'compress', section: 'Video' },
  { key: 'trimVideo', label: 'Trim video', desc: 'Keep only the part you want', icon: 'content_cut', section: 'Video' },
  { key: 'cutOutAPart', label: 'Cut out a part', desc: 'Remove a section from the middle', icon: 'cut', section: 'Video' },
  { key: 'joinVideos', label: 'Join videos', desc: 'Put several videos into one', icon: 'video_library', section: 'Video' },
  { key: 'videoToGif', label: 'Video to GIF', desc: 'Turn a clip into a GIF', icon: 'gif_box', section: 'Video' },
  { key: 'rotateVideo', label: 'Rotate video', desc: 'Turn a video the right way up', icon: 'rotate_right', section: 'Video' },
  { key: 'changeSpeed', label: 'Change speed', desc: 'Slow motion or fast forward', icon: 'slow_motion_video', section: 'Video' },
  { key: 'changeResolution', label: 'Change resolution', desc: 'Save a video at 1080p, 720p or smaller', icon: 'hd', section: 'Video' },
  { key: 'videoThumbnail', label: 'Video thumbnail', desc: 'Save any frame as a picture', icon: 'photo_camera', section: 'Video' },

  ...web([{ key: 'profileDownloader', label: 'Profile video downloader', desc: 'Find the videos of a TikTok or YouTube profile and save them', icon: 'groups', section: 'Video', isNew: true }]),
  ...web([{ key: 'videoDownloader', label: 'Video downloader', desc: 'Paste a link and save the video', icon: 'download', section: 'Video' }]),


  // Utilities
  { key: 'cardMaker', label: 'Card maker', desc: 'Design a business card', icon: 'badge', section: 'Utilities' },
  { key: 'createQr', label: 'Create QR', desc: 'Make a QR code for a link, Wi-Fi or text', icon: 'qr_code_2', section: 'Utilities' },
  ...web([{ key: 'duplicates', label: 'Duplicates', desc: 'Find documents scanned twice', icon: 'filter_none', section: 'Utilities' }]),

  // Image extras
  { key: 'imageConverter', label: 'Image converter', desc: 'Change JPG, PNG and WebP into each other', icon: 'transform', section: 'Image' },
  { key: 'colorPicker', label: 'Image color picker', desc: 'Click a photo to get its colors', icon: 'colorize', section: 'Image' },
  { key: 'imageBase64', label: 'Image to Base64', desc: 'Turn an image into text, or text back into an image', icon: 'data_object', section: 'Image' },
  { key: 'imageMetadata', label: 'Image metadata viewer', desc: 'Camera, date, size and GPS of a photo', icon: 'info', section: 'Image' },
  { key: 'memeGenerator', label: 'Meme generator', desc: 'Put top and bottom text on a picture', icon: 'mood', section: 'Image' },

  // Text
  { key: 'textCounter', label: 'Text counter', desc: 'Words, characters, sentences and reading time', icon: 'pin', section: 'Text' },
  { key: 'caseConverter', label: 'Case converter', desc: 'UPPER, lower, Title, camelCase, snake_case and more', icon: 'text_format', section: 'Text' },
  { key: 'textDiff', label: 'Text diff', desc: 'See what changed between two texts', icon: 'difference', section: 'Text' },
  { key: 'findReplace', label: 'Find and replace', desc: 'Replace words or patterns in a text', icon: 'find_replace', section: 'Text' },
  { key: 'textSorter', label: 'Text sorter', desc: 'Sort, shuffle and reverse lines', icon: 'sort_by_alpha', section: 'Text' },
  { key: 'duplicateLines', label: 'Duplicate line remover', desc: 'Keep each line once', icon: 'playlist_remove', section: 'Text' },
  { key: 'whitespaceRemover', label: 'Whitespace remover', desc: 'Trim, collapse and remove spaces and empty lines', icon: 'space_bar', section: 'Text' },
  { key: 'textCleaner', label: 'Text cleaner', desc: 'Strip HTML, links, emoji and odd characters', icon: 'cleaning_services', section: 'Text' },
  { key: 'textReverser', label: 'Text reverser', desc: 'Reverse a text, its words or its lines', icon: 'swap_horiz', section: 'Text' },
  { key: 'loremIpsum', label: 'Lorem ipsum generator', desc: 'Placeholder paragraphs, sentences or words', icon: 'notes', section: 'Text' },
  { key: 'readingTime', label: 'Reading time calculator', desc: 'How long a text takes to read or say', icon: 'auto_stories', section: 'Text' },
  { key: 'numberToWords', label: 'Number to words', desc: 'Write numbers out for cheques and invoices', icon: 'looks_one', section: 'Text' },

  // Developer
  { key: 'jsonTool', label: 'JSON tool', desc: 'Format, validate, minify and convert JSON', icon: 'data_object', section: 'Developer' },
  { key: 'jsonTypes', label: 'JSON to TypeScript', desc: 'Make interfaces from a JSON sample', icon: 'schema', section: 'Developer' },
  { key: 'encodingTool', label: 'Encoder and decoder', desc: 'Base64, URL, HTML entities, hex and more', icon: 'lock_open', section: 'Developer' },
  { key: 'hashGenerator', label: 'Hash generator', desc: 'MD5, SHA-1, SHA-256 and more, for text or files', icon: 'fingerprint', section: 'Developer' },
  { key: 'regexTester', label: 'Regex tester', desc: 'Try a pattern and see the matches live', icon: 'regular_expression', section: 'Developer' },
  { key: 'uuidGenerator', label: 'UUID generator', desc: 'Random v4 and time-ordered v7 IDs', icon: 'key', section: 'Developer' },
  { key: 'timestampConverter', label: 'Timestamp converter', desc: 'Unix time to dates and back', icon: 'schedule', section: 'Developer' },
  { key: 'cronGenerator', label: 'Cron expression generator', desc: 'Build a schedule and see its next runs', icon: 'event_repeat', section: 'Developer' },
  { key: 'cssFormatter', label: 'CSS formatter', desc: 'Beautify or minify CSS', icon: 'css', section: 'Developer' },
  { key: 'cssGenerator', label: 'CSS generator', desc: 'Box shadows, rounded corners and gradients', icon: 'style', section: 'Developer' },
  { key: 'flexboxGenerator', label: 'Flexbox generator', desc: 'Set the options and copy the CSS', icon: 'view_week', section: 'Developer' },
  { key: 'gridGenerator', label: 'CSS grid generator', desc: 'Columns, rows and gaps with a live preview', icon: 'grid_view', section: 'Developer' },
  { key: 'passwordGenerator', label: 'Password generator', desc: 'Strong passwords and passphrases', icon: 'password', section: 'Developer' },

  // Social and SEO
  { key: 'socialSizes', label: 'Social media image sizes', desc: 'The right size for every network', icon: 'aspect_ratio', section: 'Web' },
  { key: 'socialCounter', label: 'Social character counter', desc: 'Limits for X, Instagram, LinkedIn, YouTube and SEO', icon: 'abc', section: 'Web' },
  { key: 'youtubeTags', label: 'YouTube tag generator', desc: 'Tag ideas that fit the 500 character limit', icon: 'sell', section: 'Web' },
  { key: 'metaTagGenerator', label: 'Meta tag generator', desc: 'Title, description, Open Graph and Twitter tags', icon: 'travel_explore', section: 'Web' },
  { key: 'robotsGenerator', label: 'Robots.txt generator', desc: 'Allow or block crawlers, add your sitemap', icon: 'smart_toy', section: 'Web' },
  { key: 'keywordDensity', label: 'Keyword density checker', desc: 'The words and phrases a text uses most', icon: 'bar_chart', section: 'Web' },
  { key: 'colorConverter', label: 'Color converter', desc: 'HEX, RGB, HSL, HSV and CMYK', icon: 'colorize', section: 'Web' },
  { key: 'paletteGenerator', label: 'Color palette generator', desc: 'Harmonious colors from one base color', icon: 'palette', section: 'Web' },
  { key: 'contrastChecker', label: 'Contrast checker', desc: 'Check text and background against WCAG', icon: 'contrast', section: 'Web' },

  { key: 'speedTest', label: 'Internet speed test', desc: 'Download, upload and ping of your connection', icon: 'speed', section: 'Utilities' },

  // Calculators
  { key: 'unitConverter', label: 'Unit converter', desc: 'Length, weight, volume, area, speed, temperature and more', icon: 'straighten', section: 'Calculators' },
  { key: 'percentageCalculator', label: 'Percentage calculator', desc: 'Percent of, percent change, add and subtract', icon: 'percent', section: 'Calculators' },
  { key: 'dateCalculator', label: 'Date calculator', desc: 'Days between dates, add days, working days', icon: 'date_range', section: 'Calculators' },
  { key: 'ageCalculator', label: 'Age calculator', desc: 'Exact age and days to the next birthday', icon: 'cake', section: 'Calculators' },
  { key: 'financialCalculator', label: 'Financial calculator', desc: 'Compound interest, ROI, discount and tax', icon: 'trending_up', section: 'Calculators' },
  { key: 'loanCalculator', label: 'Loan and mortgage calculator', desc: 'Monthly payment and the full schedule', icon: 'account_balance', section: 'Calculators' },
  { key: 'mathCalculator', label: 'Math calculator', desc: 'Scientific calculator with history', icon: 'calculate', section: 'Calculators' },
  { key: 'statisticsCalculator', label: 'Statistics calculator', desc: 'Mean, median, mode, deviation and quartiles', icon: 'analytics', section: 'Calculators' },
  { key: 'healthCalculator', label: 'Health calculator', desc: 'BMI, calories and healthy weight', icon: 'monitor_heart', section: 'Calculators' },
  { key: 'romanNumerals', label: 'Roman numeral converter', desc: 'Numbers to Roman numerals and back', icon: 'format_list_numbered', section: 'Calculators' },
  { key: 'cookingConverter', label: 'Cooking converter', desc: 'Cups, grams, spoons and oven temperatures', icon: 'skillet', section: 'Calculators' },
  { key: 'homeImprovement', label: 'Home improvement calculator', desc: 'Paint, tiles and flooring for a room', icon: 'home_repair_service', section: 'Calculators' },
  { key: 'gpaCalculator', label: 'GPA calculator', desc: 'Your grade point average', icon: 'school', section: 'Calculators' },
  { key: 'zakatCalculator', label: 'Zakat calculator', desc: 'Work out zakat on your savings and gold', icon: 'volunteer_activism', section: 'Calculators' },
  { key: 'currencyConverter', label: 'Currency converter', desc: 'Live exchange rates for 160 currencies', icon: 'currency_exchange', section: 'Calculators' },
  { key: 'timeZoneConverter', label: 'Time zone converter', desc: 'Compare times across the world', icon: 'public', section: 'Calculators' },
  { key: 'pomodoroTimer', label: 'Pomodoro timer', desc: 'Focus sessions with short and long breaks', icon: 'timer', section: 'Calculators' },
  { key: 'countdownTimer', label: 'Countdown timer', desc: 'Count down to a date or run a timer', icon: 'hourglass_top', section: 'Calculators' },

  // More tools
  { key: 'markdownPreview', label: 'Markdown preview', desc: 'Write Markdown and see it rendered', icon: 'markdown', section: 'Text' },
  { key: 'markdownToHtml', label: 'Markdown to HTML', desc: 'Turn Markdown into HTML code', icon: 'html', section: 'Text' },
  { key: 'textToSlug', label: 'Text to slug', desc: 'Clean URL slugs from titles', icon: 'link', section: 'Text' },
  { key: 'removeHtmlTags', label: 'Remove HTML tags', desc: 'Strip tags and keep the text', icon: 'code_off', section: 'Text' },
  { key: 'readabilityScore', label: 'Readability score checker', desc: 'Flesch score and grade level of your writing', icon: 'auto_stories', section: 'Text' },
  { key: 'textToBinary', label: 'Text to binary', desc: 'Text to binary and back', icon: 'memory', section: 'Text' },
  { key: 'morseCode', label: 'Morse code translator', desc: 'Text to Morse with sound, and back', icon: 'graphic_eq', section: 'Text' },
  { key: 'asciiArt', label: 'ASCII art generator', desc: 'Big block letters from text', icon: 'text_fields', section: 'Text' },
  { key: 'anagramFinder', label: 'Anagram finder', desc: 'Check anagrams or list all arrangements', icon: 'shuffle', section: 'Text' },
  { key: 'palindromeChecker', label: 'Palindrome checker', desc: 'Does it read the same both ways?', icon: 'repeat', section: 'Text' },
  { key: 'charFrequency', label: 'Character frequency analyzer', desc: 'How often each character appears', icon: 'bar_chart', section: 'Text' },
  { key: 'coverLetter', label: 'Cover letter generator', desc: 'Fill in the blanks and get a letter', icon: 'mail', section: 'Text' },
  { key: 'jwtDecoder', label: 'JWT decoder', desc: 'Read the header and payload of a token', icon: 'vpn_key', section: 'Developer' },
  { key: 'htmlPreview', label: 'HTML preview', desc: 'Write HTML and see it live', icon: 'preview', section: 'Developer' },
  { key: 'curlConverter', label: 'cURL converter', desc: 'cURL to fetch, Axios, Python or PHP', icon: 'terminal', section: 'Developer' },
  { key: 'harViewer', label: 'HAR file viewer', desc: 'Look through a recorded network log', icon: 'lan', section: 'Developer' },
  { key: 'jsonSchema', label: 'JSON Schema validator', desc: 'Check JSON against a schema', icon: 'rule', section: 'Developer' },
  { key: 'codeMinifier', label: 'Code minifier', desc: 'Minify CSS, HTML, JSON and simple JavaScript', icon: 'compress', section: 'Developer' },
  { key: 'hexViewer', label: 'Hex viewer', desc: 'See the bytes of any file', icon: 'hexagon', section: 'Developer' },
  { key: 'unicodeConverter', label: 'Unicode converter', desc: 'Code points, UTF-8 bytes and escapes', icon: 'translate', section: 'Developer' },
  { key: 'asciiTable', label: 'ASCII table', desc: 'Every ASCII code with its meaning', icon: 'table_chart', section: 'Developer' },
  { key: 'cspGenerator', label: 'CSP header generator', desc: 'Build a Content-Security-Policy', icon: 'security', section: 'Developer' },
  ...web([{ key: 'passwordBreach', label: 'Password breach checker', desc: 'See if a password appeared in a leak', icon: 'shield', section: 'Developer' }]),
  { key: 'serpPreview', label: 'Google SERP preview', desc: 'How your page looks in search results', icon: 'search', section: 'Web' },
  { key: 'sitemapGenerator', label: 'Sitemap generator', desc: 'Make sitemap.xml from a list of pages', icon: 'account_tree', section: 'Web' },
  { key: 'schemaGenerator', label: 'Schema markup generator', desc: 'JSON-LD for articles, products, FAQs and more', icon: 'data_object', section: 'Web' },
  { key: 'cidrCalculator', label: 'CIDR and subnet calculator', desc: 'Network, range and hosts for an IP block', icon: 'lan', section: 'Web' },
  { key: 'extractDomains', label: 'Extract domains and links', desc: 'Pull domains, links or emails out of text', icon: 'dns', section: 'Web' },
  ...web([{ key: 'myIpInfo', label: 'My IP and browser info', desc: 'Your address, browser, screen and connection', icon: 'travel_explore', section: 'Web' }]),
  { key: 'barcodeGenerator', label: 'Barcode generator', desc: 'Code 128 and EAN-13 barcodes as PNG', icon: 'barcode', section: 'Image' },
  { key: 'textToHandwriting', label: 'Text to handwriting', desc: 'Make handwritten-looking pages', icon: 'draw', section: 'Image' },
  { key: 'faviconGenerator', label: 'Favicon generator', desc: 'All icon sizes and the HTML from one image', icon: 'star', section: 'Image' },
  { key: 'removePdfPages', label: 'Remove PDF pages', desc: 'Delete the pages you do not want', icon: 'delete', section: 'PDF' },
  { key: 'excelViewer', label: 'Excel and CSV viewer', desc: 'Open a spreadsheet and save sheets as CSV', icon: 'table_view', section: 'Document' },
  { key: 'screenRecorder', label: 'Screen recorder', desc: 'Record your screen, a window or a tab', icon: 'screen_record', section: 'Video' },
  { key: 'stopwatch', label: 'Stopwatch', desc: 'With laps', icon: 'timer', section: 'Calculators' },
  { key: 'worldClock', label: 'World clock', desc: 'The time in cities around the world', icon: 'schedule', section: 'Calculators' },
  { key: 'workHours', label: 'Work hours calculator', desc: 'Weekly hours and pay from start and end times', icon: 'work_history', section: 'Calculators' },
  { key: 'hijriConverter', label: 'Hijri and Gregorian converter', desc: 'Convert dates between the two calendars', icon: 'calendar_month', section: 'Calculators' },
  { key: 'sleepCalculator', label: 'Sleep time calculator', desc: 'When to sleep or wake in 90 minute cycles', icon: 'bedtime', section: 'Calculators' },
  { key: 'availabilityFinder', label: 'Availability finder', desc: 'Find the time everyone is free', icon: 'event_available', section: 'Calculators' },
  { key: 'cagrCalculator', label: 'CAGR calculator', desc: 'Yearly growth rate of an investment', icon: 'trending_up', section: 'Calculators' },
  { key: 'stockProfit', label: 'Stock profit calculator', desc: 'Profit, return and break-even of a trade', icon: 'show_chart', section: 'Calculators' },
  { key: 'stockAverage', label: 'Stock average calculator', desc: 'Average price across several buys', icon: 'stacked_line_chart', section: 'Calculators' },
  { key: 'debtSnowball', label: 'Debt snowball calculator', desc: 'A plan to pay off several debts', icon: 'account_balance_wallet', section: 'Calculators' },
  { key: 'ibanValidator', label: 'IBAN validator', desc: 'Check an IBAN for typing mistakes', icon: 'credit_card', section: 'Calculators' },
  { key: 'creditCardValidator', label: 'Credit card validator', desc: 'Luhn check and card type', icon: 'credit_score', section: 'Calculators' },
  { key: 'typingTime', label: 'Typing time calculator', desc: 'How long a text takes to type', icon: 'keyboard', section: 'Calculators' },
  { key: 'numberBase', label: 'Number base converter', desc: 'Binary, octal, decimal, hex and more', icon: 'pin', section: 'Calculators' },
  { key: 'typingSpeedTest', label: 'Typing speed test', desc: 'Your words per minute and accuracy', icon: 'keyboard', section: 'Fun' },
  { key: 'clickSpeedTest', label: 'Click speed test', desc: 'Clicks per second', icon: 'mouse', section: 'Fun' },
  { key: 'keyboardTester', label: 'Keyboard key tester', desc: 'See which keys your keyboard sends', icon: 'keyboard_alt', section: 'Fun' },
  { key: 'diceRoller', label: 'Dice roller', desc: 'Roll one or many dice', icon: 'casino', section: 'Fun' },
  { key: 'coinFlip', label: 'Coin flip', desc: 'Heads or tails', icon: 'monetization_on', section: 'Fun' },
  { key: 'spinnerWheel', label: 'Spinner wheel', desc: 'Spin to choose from your list', icon: 'autorenew', section: 'Fun' },
  { key: 'deadPixelTest', label: 'Dead pixel test', desc: 'Check your screen with solid colors', icon: 'monitor', section: 'Fun' },
];

export const SCAN_MODES = [
  { title: 'ID cards', text: 'Front and back on one page, ready to print or send.', img: 'shots/id-card.jpg' },
  { title: 'Books', text: 'One shot of a spread becomes two clean pages.', img: 'shots/book.jpg' },
  { title: 'Receipts', text: 'Long bills and receipts, kept whole and readable.', img: 'shots/receipt.jpg' },
  { title: 'Whiteboards', text: 'Glare taken out and the colours made clear.', img: 'shots/whiteboard.jpg' },
  { title: 'Slides', text: 'Screens and projected slides, squared up.', img: 'shots/slides.jpg' },
  { title: 'Business cards', text: 'Scan a card and save it as a contact.', img: 'shots/business-card.jpg' },
];

export const FAQ: { q: string; a: string }[] = [
  { q: 'Is it free?', a: 'Every tool on this site is free to use, with no account and no sign-up.' },
  { q: 'Are my files uploaded?', a: 'Files are opened and processed by your browser, on your device. Two things go online: the first time you use text recognition or the video tools, the browser downloads their engine; and if your browser has no built-in translator, the text you translate is sent to a translation service. The tool tells you when that happens.' },
  { q: 'Where do finished files go?', a: 'Each result can be downloaded straight away, and a copy is kept in My files, which lives only in this browser on this device. Clearing your browser data removes it.' },
  { q: 'Does it work on a phone?', a: 'It works in any modern mobile browser, on phones and tablets as well as computers. For live camera scanning and offline use, get the DoItAll app for Android.' },
  { q: 'Can I download videos from YouTube, Instagram or TikTok?', a: 'Paste the link into the Video downloader and pick the quality, or Audio only for MP3. It works for public posts on YouTube, Instagram, TikTok, Facebook, X, Vimeo and many more. Private posts, live streams and protected (DRM) videos can\'t be saved. The link is sent to the DoItAll download service, which fetches the video for you.' },
  { q: 'Are big files a problem?', a: 'PDFs and photos of any normal size are fine. Long or HD videos are slow, because video is processed on your device without a server, and very large files can run out of browser memory.' },
];

/** Tools offered under "Open with" in Files, by file kind (store.ts FileKind). */
export const OPEN_WITH: Record<string, string[]> = {
  pdf: ['fillForm', 'editPdf', 'sign', 'mergePdfs', 'splitPdf', 'extractPages', 'organizePages', 'rotatePdf', 'compressPdf', 'pageNumbers', 'watermarkPdf', 'pageSize', 'lockPdf', 'unlockPdf', 'pdfToImages', 'longImage', 'searchablePdf', 'extractText', 'translateDoc', 'toWord', 'toExcel', 'toPpt', 'erasePenMarks', 'pdfDetails'],
  image: ['crop', 'rotateAndFlip', 'resize', 'compressImage', 'removeBackground', 'restorePhoto', 'imagesToPdf', 'extractText', 'translatePhoto', 'qrScanner', 'watermarkImage', 'addText', 'idPhotoMaker', 'smartErase', 'erasePenMarks', 'sign', 'toJpg', 'toPng', 'toWebp'],
  audio: ['songPlayer', 'trimAudio', 'joinAudio', 'audioSpeed', 'saveAsMp3'],
  video: ['trimVideo', 'cutOutAPart', 'compressVideo', 'videoToAudio', 'saveAsMp3', 'videoToGif', 'rotateVideo', 'changeSpeed', 'changeResolution', 'videoThumbnail', 'joinVideos'],
  doc: ['wordToPdf', 'excelToPdf', 'pptToPdf'],
  other: [],
};


export const toolsIn = (s: Section) => TOOLS.filter((t) => t.section === s);
/** The tools shown first on the extension's main screen, most used first. */
export const POPULAR = ['speedTest', 'compressImage', 'pdfToImages', 'textCounter', 'resize', 'imageConverter', 'jsonTool', 'imagesToPdf', 'unitConverter', 'mergePdfs', 'compressPdf', 'caseConverter', 'crop', 'passwordGenerator'];

export const toolByKey = (key: string) => TOOLS.find((t) => t.key === key);
export const sectionOf = (key: string) => SECTIONS.find((s) => s.key === key);
