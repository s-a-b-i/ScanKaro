/**
 * Word, Excel or PowerPoint to PDF, on the phone (utils/officeToPdf.ts). Route param `from`:
 * word | excel | ppt. The layout is a close approximation of Office's own PDF, not identical.
 */
import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { FileCard, Notice, PdfFirstPage } from '../components/tools/doc/DocParts';
import { ActionButton, Busy, guard, IconName, ResultActions, Section, Segmented, ToolIntro, ToolShell } from '../components/tools/ToolKit';
import { ConvertedPdf, excelToPdf, pptToPdf, wordToPdf } from '../utils/officeToPdf';
import { extOf } from '../utils/toolFiles';

type Kind = 'word' | 'excel' | 'ppt';

const KINDS: Record<
  Kind,
  { label: string; app: string; ext: string; icon: IconName; mimes: string[]; intro: string }
> = {
  word: {
    label: 'Word',
    app: 'Word',
    ext: 'docx',
    icon: 'description',
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'],
    intro: 'Turns a Word document (.docx) into a PDF: headings, text styles, lists, tables and pictures.',
  },
  excel: {
    label: 'Excel',
    app: 'Excel',
    ext: 'xlsx',
    icon: 'grid-on',
    mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'],
    intro: 'Turns every sheet of an Excel workbook (.xlsx) into PDF pages, with its formatting, merged cells and number formats.',
  },
  ppt: {
    label: 'PowerPoint',
    app: 'PowerPoint',
    ext: 'pptx',
    icon: 'slideshow',
    mimes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint'],
    intro: 'Turns a PowerPoint presentation (.pptx) into a PDF with one page per slide: text, pictures, shapes and tables.',
  },
};

type Picked = { uri: string; name: string; size?: number };

export default function ConvertToPdfScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ from?: string }>();
  const [kind, setKind] = useState<Kind>(params.from === 'excel' || params.from === 'ppt' ? params.from : 'word');
  const [file, setFile] = useState<Picked | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [gridlines, setGridlines] = useState<'on' | 'off'>('on');
  const [result, setResult] = useState<ConvertedPdf | null>(null);
  const info = KINDS[kind];

  const pick = () =>
    guard(async () => {
      const res = await DocumentPicker.getDocumentAsync({
        // Some file managers report Office files as generic binaries; the converter checks the content.
        type: [...info.mimes, 'application/octet-stream'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      const asset = res.canceled ? undefined : res.assets[0];
      if (!asset) return;
      const ext = extOf(asset.name ?? '');
      const legacy = { word: 'doc', excel: 'xls', ppt: 'ppt' }[kind];
      if (ext === legacy) {
        throw new Error(
          `“${asset.name}” is an older .${legacy} file, which can’t be converted here. Open it in ${info.app} or Google's apps, save it as .${info.ext}, and try again.`,
        );
      }
      setResult(null);
      setFile({ uri: asset.uri, name: asset.name ?? `Document.${info.ext}`, size: asset.size });
    }, 'Could not open the file');

  const convert = () =>
    guard(async () => {
      if (!file) return;
      const progress = (fraction: number, label: string) => setBusy({ message: label, progress: fraction });
      setBusy({ message: 'Starting…', progress: 0 });
      try {
        const out =
          kind === 'word'
            ? await wordToPdf(file.uri, file.name, progress)
            : kind === 'excel'
              ? await excelToPdf(file.uri, file.name, { gridlines: gridlines === 'on' }, progress)
              : await pptToPdf(file.uri, file.name, progress);
        setResult(out);
      } finally {
        setBusy(null);
      }
    }, 'Could not convert');

  const reset = () => {
    setFile(null);
    setResult(null);
  };

  const switchKind = (k: Kind) => {
    setKind(k);
    reset();
  };

  return (
    <ToolShell
      title={`${info.label} to PDF`}
      busy={busy}
      footer={
        file && !result ? <ActionButton label="Convert to PDF" icon="picture-as-pdf" onPress={() => void convert()} /> : undefined
      }
    >
      {!file ? (
        <ToolIntro icon={info.icon} title={`${info.label} to PDF`} text={info.intro}>
          <ActionButton label={`Choose a .${info.ext} file`} icon="folder-open" onPress={() => void pick()} />
          <View className="mt-2 items-center">
            <Segmented
              options={[
                { value: 'word', label: 'Word' },
                { value: 'excel', label: 'Excel' },
                { value: 'ppt', label: 'PowerPoint' },
              ]}
              value={kind}
              onChange={switchKind}
            />
          </View>
          <Notice text="Made on your phone, nothing is uploaded. The PDF is a close match to Office's layout, not an exact copy: fonts your phone doesn't have are replaced, and lines or pages can break in slightly different places." />
        </ToolIntro>
      ) : (
        <View>
          <FileCard name={file.name} size={file.size} icon={info.icon} detail={`${info.label} file`} onChange={() => void pick()} />

          {kind === 'excel' && !result ? (
            <Section title="Gridlines" hint="Light lines between cells, so tables are easy to read. Borders set in the workbook are always kept.">
              <Segmented
                options={[
                  { value: 'on', label: 'Show' },
                  { value: 'off', label: 'Hide' },
                ]}
                value={gridlines}
                onChange={setGridlines}
              />
            </Section>
          ) : null}

          {!result ? (
            <Notice
              text={
                kind === 'word'
                  ? 'Headers, footers, charts and comments are not included.'
                  : kind === 'excel'
                    ? 'Charts and pictures inside sheets are not included. Hidden sheets, rows and columns are left out, as when printing.'
                    : 'Charts, animations and speaker notes are not included. Hidden slides are skipped.'
              }
            />
          ) : (
            <View>
              <PdfFirstPage uri={result.uri} />
              <Text className="mt-3 text-center font-inter text-[14px] text-on-surface-variant">
                {result.pages} {result.pages === 1 ? 'page' : 'pages'}
              </Text>
              {result.notes.map((n) => (
                <Notice key={n} text={n} tone="warn" icon="warning" />
              ))}
              <ResultActions
                files={[{ uri: result.uri, name: result.name, mimeType: 'application/pdf', size: result.size }]}
                origin="convert-to-pdf"
                onDone={reset}
              />
              <View className="mt-3">
                <ActionButton
                  kind="secondary"
                  icon="visibility"
                  label="Open PDF"
                  onPress={() => router.push({ pathname: '/pdf-viewer', params: { uri: result.uri, name: result.name } })}
                />
              </View>
            </View>
          )}
        </View>
      )}
    </ToolShell>
  );
}
