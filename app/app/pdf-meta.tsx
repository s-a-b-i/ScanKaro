/**
 * PDF properties: title, author, dates, producer, pages and sizes, version, security and
 * permissions (utils/pdfMeta.ts). Tap a value to copy it. Locked PDFs still show their
 * security; their document info appears after entering the password.
 */
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { FileCard, InfoGroup, InfoRow, Notice, PasswordField } from '../components/tools/doc/DocParts';
import { useToast } from '../components/Toast';
import { ActionButton, Busy, guard, Section, ToolIntro, ToolShell } from '../components/tools/ToolKit';
import { pickPdfs } from '../utils/pdf';
import { PdfMeta, readPdfMeta } from '../utils/pdfMeta';
import { formatSize } from '../utils/toolFiles';

const fmtDate = (d: Date | null) =>
  d ? d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

function rowsOf(m: PdfMeta): { title: string; rows: [string, string][] }[] {
  const groups: { title: string; rows: [string, string][] }[] = [];
  if (!m.infoLocked) {
    groups.push({
      title: 'Document',
      rows: [
        ['Title', m.title],
        ['Author', m.author],
        ['Subject', m.subject],
        ['Keywords', m.keywords],
        ['Created', fmtDate(m.created)],
        ['Modified', fmtDate(m.modified)],
        ['Made with', m.creator],
        ['PDF producer', m.producer],
      ],
    });
  }
  groups.push({
    title: 'File',
    rows: [
      ['File name', m.fileName],
      ['File size', `${formatSize(m.fileSize)} (${m.fileSize.toLocaleString()} bytes)`],
      ['Pages', m.pages == null ? '' : String(m.pages)],
      ['Page size', m.pageSizes.map((p) => (m.pageSizes.length > 1 ? `${p.label} × ${p.count}` : p.label)).join('\n')],
      ['PDF version', m.version],
      ...(!m.infoLocked
        ? ([
            ['Tagged (accessible)', m.tagged ? 'Yes' : 'No'],
            ['Form fields', m.hasForm ? 'Yes' : 'No'],
          ] as [string, string][])
        : []),
      ['Fast web view', m.fastWebView ? 'Yes' : 'No'],
    ],
  });
  const sec: [string, string][] = [['Encrypted', m.encrypted ? 'Yes' : 'No']];
  if (m.otherSecurity) sec.push(['Protection', m.otherSecurity]);
  if (m.security) {
    sec.push(['Encryption', `${m.security.method} (revision ${m.security.revision})`]);
    sec.push(['Open password', m.needsPassword ? 'Required' : 'Not required']);
    const denied = m.permissions.filter((p) => !p.allowed).map((p) => p.label);
    sec.push(['Not allowed', denied.join('\n') || 'Nothing restricted']);
  }
  groups.push({ title: 'Security', rows: sec });
  return groups;
}

export default function PdfMetaScreen() {
  const toast = useToast();
  const [file, setFile] = useState<{ uri: string; name: string } | null>(null);
  const [meta, setMeta] = useState<PdfMeta | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<Busy>(null);

  const load = async (picked: { uri: string; name: string }, pw?: string) => {
    setBusy({ message: 'Reading the PDF…' });
    try {
      setMeta(await readPdfMeta(picked.uri, picked.name, pw));
    } finally {
      setBusy(null);
    }
  };

  const pick = () =>
    guard(async () => {
      const [picked] = await pickPdfs(false);
      if (!picked) return;
      setFile(picked);
      setMeta(null);
      setPassword('');
      await load(picked);
    }, 'Could not read the PDF');

  const unlockInfo = () =>
    guard(async () => {
      if (file && password) await load(file, password);
    }, 'Could not open the PDF');

  const copyAll = async () => {
    if (!meta) return;
    const text = rowsOf(meta)
      .map((g) => `${g.title}\n${g.rows.map(([k, v]) => `${k}: ${v.replace(/\n/g, ', ') || '—'}`).join('\n')}`)
      .join('\n\n');
    await Clipboard.setStringAsync(text);
    toast.show('All properties copied');
  };

  return (
    <ToolShell title="PDF properties" busy={busy}>
      {!file ? (
        <ToolIntro icon="info-outline" title="See what's inside a PDF" text="Title, author, dates, the app that made it, page sizes, PDF version and security, even for locked PDFs.">
          <ActionButton label="Choose a PDF" icon="folder-open" onPress={() => void pick()} />
        </ToolIntro>
      ) : (
        <View>
          <FileCard name={file.name} size={meta?.fileSize} icon="picture-as-pdf" onChange={() => void pick()} />
          {meta ? (
            <View>
              {meta.infoLocked && meta.needsPassword ? (
                <Section title="Locked" hint="Enter the PDF's password to see its title, author and dates. The file is not changed.">
                  <PasswordField value={password} onChange={setPassword} placeholder="PDF password" onSubmit={() => void unlockInfo()} />
                  <View className="mt-3">
                    <ActionButton kind="secondary" icon="lock-open" label="Show details" disabled={!password} onPress={() => void unlockInfo()} />
                  </View>
                </Section>
              ) : null}
              {meta.infoLocked && !meta.needsPassword ? <Notice text="This PDF's document details can't be read." /> : null}
              {rowsOf(meta).map((g) => (
                <Section key={g.title} title={g.title}>
                  <InfoGroup>
                    {g.rows.map(([label, value], i) => (
                      <InfoRow key={label} label={label} value={value} last={i === g.rows.length - 1} />
                    ))}
                  </InfoGroup>
                </Section>
              ))}
              <Text className="mt-3 text-center font-inter text-[12.5px] text-on-surface-variant">Tap a value to copy it.</Text>
              <View className="mt-4">
                <ActionButton kind="secondary" icon="content-copy" label="Copy all" onPress={() => void copyAll()} />
              </View>
            </View>
          ) : null}
        </View>
      )}
    </ToolShell>
  );
}
