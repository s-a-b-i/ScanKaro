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

export type Section = 'Scan' | 'Document' | 'PDF' | 'Image' | 'Music' | 'Video' | 'Download' | 'Utilities';

export type Tool = { key: string; label: string; desc: string; icon: string; section: Section; isNew?: boolean };

export const SECTIONS: { key: Section; title: string; icon: string; color: string }[] = [
  { key: 'Scan', title: 'Scan', icon: 'document_scanner', color: '#2563eb' },
  { key: 'PDF', title: 'PDF', icon: 'picture_as_pdf', color: '#e11d48' },
  { key: 'Document', title: 'Documents', icon: 'description', color: '#ea580c' },
  { key: 'Image', title: 'Photos', icon: 'image', color: '#16a34a' },
  { key: 'Music', title: 'Music', icon: 'music_note', color: '#0d9488' },
  { key: 'Video', title: 'Video', icon: 'movie', color: '#9333ea' },
  { key: 'Download', title: 'Download', icon: 'download', color: '#0284c7' },
  { key: 'Utilities', title: 'Utilities', icon: 'widgets', color: '#7c3aed' },
];

export const TOOLS: Tool[] = [
  // Scan
  { key: 'scanToPdf', label: 'Scan to PDF', desc: 'Turn photos of pages into a clean PDF', icon: 'document_scanner', section: 'Scan' },
  { key: 'idCards', label: 'ID cards', desc: 'Scan both sides of an ID card onto one page', icon: 'badge', section: 'Scan' },
  { key: 'book', label: 'Book', desc: 'Scan a book spread into two pages', icon: 'menu_book', section: 'Scan' },
  { key: 'whiteboard', label: 'Whiteboard', desc: 'Scan a whiteboard, glare and colour fixed', icon: 'developer_board', section: 'Scan' },
  { key: 'slides', label: 'Slides', desc: 'Capture screens and projected slides', icon: 'slideshow', section: 'Scan' },
  { key: 'timestamp', label: 'Timestamp', desc: 'Scan with the date and time stamped on', icon: 'schedule', section: 'Scan' },
  { key: 'receipt', label: 'Receipt', desc: 'Scan long receipts and bills', icon: 'receipt_long', section: 'Scan' },
  { key: 'scanCard', label: 'Scan card', desc: 'Scan a business card into a contact', icon: 'contact_page', section: 'Scan' },
  { key: 'qrScanner', label: 'QR scanner', desc: 'Scan QR codes and barcodes', icon: 'qr_code_scanner', section: 'Scan' },
  { key: 'translatePhoto', label: 'Translate photo', desc: 'Read and translate text in a photo', icon: 'translate', section: 'Scan' },

  // PDF
  { key: 'editPdf', label: 'Edit PDF', desc: 'Add text, draw, highlight, sign, cover text and manage pages', icon: 'edit_document', section: 'PDF', isNew: true },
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
  { key: 'openPdf', label: 'Open PDF', desc: 'Read any PDF on your phone', icon: 'chrome_reader_mode', section: 'PDF' },
  { key: 'importPdf', label: 'Import PDF', desc: 'Add a PDF to your documents', icon: 'upload_file', section: 'PDF' },
  { key: 'editInfo', label: 'Edit info', desc: 'Change a PDF’s title and author', icon: 'edit_note', section: 'PDF' },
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
  { key: 'importImages', label: 'Import images', desc: 'Make a document from photos in your gallery', icon: 'photo_library', section: 'Document' },
  { key: 'smartErase', label: 'Smart erase', desc: 'Remove marks and objects from a page', icon: 'auto_fix_normal', section: 'Document' },
  { key: 'erasePenMarks', label: 'Erase pen marks', desc: 'Remove handwriting from a printed page', icon: 'format_color_reset', section: 'Document' },
  { key: 'print', label: 'Print', desc: 'Print a document', icon: 'print', section: 'Document' },

  // Photos
  { key: 'enhance', label: 'Enhance', desc: 'Brighter, clearer, sharper photos', icon: 'auto_fix_high', section: 'Image' },
  { key: 'restorePhoto', label: 'Restore photo', desc: 'Fix old, faded and yellowed photos', icon: 'auto_awesome', section: 'Image' },
  { key: 'removeBackground', label: 'Remove background', desc: 'Cut out the subject of a photo', icon: 'content_cut', section: 'Image' },
  { key: 'crop', label: 'Crop', desc: 'Cut an image to a shape or ratio', icon: 'crop', section: 'Image' },
  { key: 'rotateAndFlip', label: 'Rotate & flip', desc: 'Turn or mirror images', icon: 'rotate_90_degrees_ccw', section: 'Image' },
  { key: 'resize', label: 'Resize', desc: 'Change image width and height', icon: 'photo_size_select_large', section: 'Image' },
  { key: 'compressImage', label: 'Compress image', desc: 'Make photos smaller in size', icon: 'compress', section: 'Image' },
  { key: 'optimize', label: 'Optimize', desc: 'Best size for the quality, automatically', icon: 'auto_awesome', section: 'Image' },
  { key: 'watermarkImage', label: 'Watermark image', desc: 'Add a text watermark to photos', icon: 'branding_watermark', section: 'Image' },
  { key: 'addText', label: 'Add text', desc: 'Write text on an image', icon: 'text_fields', section: 'Image' },
  { key: 'colorPicker', label: 'Color picker', desc: 'Get the colour of any point in a photo', icon: 'colorize', section: 'Image' },
  { key: 'idPhotoMaker', label: 'ID photo maker', desc: 'Passport and visa photos with a plain background, ready to print', icon: 'portrait', section: 'Image' },
  { key: 'toJpg', label: 'To JPG', desc: 'Convert images to JPG', icon: 'image', section: 'Image' },
  { key: 'toPng', label: 'To PNG', desc: 'Convert images to PNG', icon: 'image', section: 'Image' },
  { key: 'toWebp', label: 'To WebP', desc: 'Convert images to WebP, small and sharp', icon: 'image', section: 'Image' },
  { key: 'pngToJpg', label: 'PNG to JPG', desc: 'Convert PNG images to JPG', icon: 'swap_horiz', section: 'Image' },
  { key: 'jpgToPng', label: 'JPG to PNG', desc: 'Convert JPG images to PNG', icon: 'swap_horiz', section: 'Image' },

  // Music
  { key: 'songPlayer', label: 'Song player', desc: 'Play your songs with a queue, repeat and skip', icon: 'play_circle', section: 'Music' },
  { key: 'findSongs', label: 'Find songs', desc: 'Search for a song or artist and listen', icon: 'queue_music', section: 'Music' },
  { key: 'saveAsMp3', label: 'Save as MP3', desc: 'Keep a song on your phone to play offline', icon: 'library_music', section: 'Music' },
  { key: 'trimAudio', label: 'Trim audio', desc: 'Cut a song or recording to the part you want', icon: 'content_cut', section: 'Music' },
  { key: 'joinAudio', label: 'Join audio', desc: 'Put several audio files into one', icon: 'merge', section: 'Music' },
  { key: 'audioSpeed', label: 'Audio speed', desc: 'Play audio faster or slower and save it', icon: 'speed', section: 'Music' },
  { key: 'audioDetails', label: 'Audio details', desc: 'See length, format and quality', icon: 'info', section: 'Music' },

  // Video
  { key: 'videoPlayer', label: 'Video player', desc: 'Watch the videos on your phone', icon: 'smart_display', section: 'Video' },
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

  // Download
  { key: 'videoDownloader', label: 'Video downloader', desc: 'Paste a link and save the video', icon: 'download', section: 'Download' },
  { key: 'pickTheQuality', label: 'Pick the quality', desc: 'From 144p up to 4K, with the size shown first', icon: 'high_quality', section: 'Download' },
  { key: 'audioOnly', label: 'Audio only', desc: 'Save just the sound from a link', icon: 'music_note', section: 'Download' },
  { key: 'shareToDownload', label: 'Share to download', desc: 'Tap Share in another app and pick DoItAll', icon: 'share', section: 'Download' },
  { key: 'downloadsList', label: 'Downloads list', desc: 'Play, share or delete what you saved', icon: 'download_done', section: 'Download' },


  // Utilities
  { key: 'cardMaker', label: 'Card maker', desc: 'Design a business card', icon: 'badge', section: 'Utilities' },
  { key: 'createQr', label: 'Create QR', desc: 'Make a QR code for a link, Wi-Fi or text', icon: 'qr_code_2', section: 'Utilities' },
  { key: 'qrHistory', label: 'QR history', desc: 'Codes you scanned before', icon: 'history', section: 'Utilities' },
  { key: 'duplicates', label: 'Duplicates', desc: 'Find documents scanned twice', icon: 'filter_none', section: 'Utilities' },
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
  { q: 'Is it free?', a: 'Yes. Every tool on this site is free to use, with no account and no sign-up.' },
  { q: 'Are my files uploaded?', a: 'No. Files are opened and processed by your browser, on your device. Two things go online: the first time you use text recognition or the video tools, the browser downloads their engine; and if your browser has no built-in translator, the text you translate is sent to a translation service. The tool tells you when that happens.' },
  { q: 'Where do finished files go?', a: 'Each result can be downloaded straight away, and a copy is kept in My files, which lives only in this browser on this device. Clearing your browser data removes it.' },
  { q: 'Does it work on a phone?', a: 'Yes, in any modern mobile browser, on phones and tablets as well as computers. For live camera scanning and offline use, get the DoItAll app for Android.' },
  { q: 'Can I download videos from YouTube, Instagram or TikTok?', a: 'Yes. Paste the link into the Video downloader and pick the quality, or Audio only for MP3. It works for public posts on YouTube, Instagram, TikTok, Facebook, X, Vimeo and many more. Private posts, live streams and protected (DRM) videos can\'t be saved. The link is sent to the DoItAll download service, which fetches the video for you.' },
  { q: 'Are big files a problem?', a: 'PDFs and photos of any normal size are fine. Long or HD videos are slow, because video is processed on your device without a server, and very large files can run out of browser memory.' },
];

/** Tools offered under "Open with" in Files, by file kind (store.ts FileKind). */
export const OPEN_WITH: Record<string, string[]> = {
  pdf: ['openPdf', 'editPdf', 'sign', 'mergePdfs', 'splitPdf', 'extractPages', 'organizePages', 'rotatePdf', 'compressPdf', 'pageNumbers', 'watermarkPdf', 'pageSize', 'lockPdf', 'unlockPdf', 'pdfToImages', 'longImage', 'searchablePdf', 'extractText', 'translateDoc', 'toWord', 'toExcel', 'toPpt', 'erasePenMarks', 'print', 'editInfo', 'pdfDetails'],
  image: ['enhance', 'crop', 'rotateAndFlip', 'resize', 'compressImage', 'optimize', 'removeBackground', 'restorePhoto', 'imagesToPdf', 'extractText', 'translatePhoto', 'qrScanner', 'watermarkImage', 'addText', 'colorPicker', 'idPhotoMaker', 'smartErase', 'erasePenMarks', 'sign', 'toJpg', 'toPng', 'toWebp', 'print'],
  audio: ['songPlayer', 'trimAudio', 'joinAudio', 'audioSpeed', 'saveAsMp3', 'audioDetails'],
  video: ['videoPlayer', 'trimVideo', 'cutOutAPart', 'compressVideo', 'videoToAudio', 'saveAsMp3', 'videoToGif', 'rotateVideo', 'changeSpeed', 'changeResolution', 'videoThumbnail', 'joinVideos'],
  doc: ['wordToPdf', 'excelToPdf', 'pptToPdf'],
  other: [],
};


export const toolsIn = (s: Section) => TOOLS.filter((t) => t.section === s);
export const toolByKey = (key: string) => TOOLS.find((t) => t.key === key);
export const sectionOf = (key: string) => SECTIONS.find((s) => s.key === key);
