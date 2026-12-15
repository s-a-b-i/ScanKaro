/**
 * Searchable PDF: adds an invisible text layer from on-device OCR to each scanned page, so the
 * PDF can be searched and its text copied (utils/pdfOcr.ts). Pages keep their original look.
 */
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { FileCard, Notice, PdfFirstPage } from '../components/tools/doc/DocParts';
import { ActionButton, Busy, guard, ResultActions, Section, Segmented, ToolIntro, ToolShell } from '../components/tools/ToolKit';
import { pickPdfs } from '../utils/pdf';
import { makeSearchablePdf, SEARCHABLE_PDF_LANGUAGES, SearchableResult } from '../utils/pdfOcr';
import { sizeOf } from '../utils/toolFiles';

export default function PdfOcrScreen() {
  const [file, setFile] = useState<{ uri: string; name: string; size: number } | null>(null);
  const [language, setLanguage] = useState(SEARCHABLE_PDF_LANGUAGES[0]?.code ?? 'en');
  const [busy, setBusy] = useState<Busy>(null);
  const [result, setResult] = useState<SearchableResult | null>(null);
  const cancel = useRef({ current: false });

  const pick = () =>
    guard(async () => {
      const [picked] = await pickPdfs(false);
      if (!picked) return;
      setResult(null);
      setFile({ ...picked, size: sizeOf(picked.uri) });
    }, 'Could not open the PDF');

  const run = () =>
    guard(async () => {
      if (!file) return;
      const lang = SEARCHABLE_PDF_LANGUAGES.find((l) => l.code === language) ?? SEARCHABLE_PDF_LANGUAGES[0];
      const token = { current: false };
      cancel.current = token;
      const onCancel = () => {
        token.current = true;
        setBusy({ message: 'Stopping after this page…', progress: null });
      };
      setBusy({ message: 'Reading pages…', progress: 0, onCancel });
      try {
        const out = await makeSearchablePdf(file.uri, lang, {
          name: file.name,
          cancel: token,
          onProgress: (done, total) => {
            if (!token.current) setBusy({ message: `Reading page ${Math.min(done + 1, total)} of ${total}…`, progress: done / total, onCancel });
          },
        });
        setResult(out);
      } finally {
        setBusy(null);
      }
    }, 'Could not make the PDF searchable');

  const reset = () => {
    setFile(null);
    setResult(null);
  };

  return (
    <ToolShell
      title="Searchable PDF"
      busy={busy}
      footer={file && !result ? <ActionButton label="Make searchable" icon="text-fields" onPress={() => void run()} /> : undefined}
    >
      {!file ? (
        <ToolIntro
          icon="text-fields"
          title="Make a PDF searchable"
          text="Reads the text on scanned pages and adds it invisibly, so you can search, select and copy it. The pages look exactly the same."
        >
          <ActionButton label="Choose a PDF" icon="folder-open" onPress={() => void pick()} />
          <Notice text="Text is read on your phone; nothing is uploaded." />
        </ToolIntro>
      ) : (
        <View>
          <FileCard name={file.name} size={file.size} icon="picture-as-pdf" onChange={() => void pick()} />
          {!result ? (
            <View>
              <Section title="Language of the text" hint="Hindi, Urdu and Arabic can't be added to a searchable PDF yet.">
                <Segmented options={SEARCHABLE_PDF_LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} value={language} onChange={setLanguage} />
              </Section>
              <Notice text="Pages that already have selectable text are left as they are. Scanned photos are read at full quality; other pages are read from a rendered image, so very small print may be missed." />
            </View>
          ) : (
            <View>
              <Notice
                tone="good"
                icon="check"
                text={`Text added to ${result.ocrPages} of ${result.pages} ${result.pages === 1 ? 'page' : 'pages'} (${result.words} words).${
                  result.textPages ? ` ${result.textPages} already had text.` : ''
                }`}
              />
              {result.ocrPages === 0 ? <Notice tone="warn" icon="warning" text="No text was found on the scanned pages." /> : null}
              <PdfFirstPage uri={result.uri} />
              <Text className="mt-2 text-center font-inter text-[13px] text-on-surface-variant">Looks the same, but now its text can be searched and copied.</Text>
              <ResultActions files={[{ uri: result.uri, name: result.name, mimeType: 'application/pdf', size: result.size }]} origin="pdf-ocr" onDone={reset} />
            </View>
          )}
        </View>
      )}
    </ToolShell>
  );
}
